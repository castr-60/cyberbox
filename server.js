'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const domain = require('./dist/domain');
const accounts = require('./dist/demo-accounts');
const { createAssistant } = require('./assistant');
const { openStorage } = require('./storage');
const { createMail } = require('./mail');
const { createGoogleAuth } = require('./google');
const { complaintConfig, registerComplaint, complaintInbox, recordReply, deliverComplaintCopy } = require('./complaints');

const assistantKey = process.env.OPENAI_API_KEY?.trim();
const askAssistant = createAssistant(assistantKey);

const demo = process.argv.includes('--demo');
const mail = demo ? null : createMail(process.env);
const complaintBook = complaintConfig(process.env, Boolean(mail), demo);
const google = demo ? null : createGoogleAuth(process.env);
const creatingStaff = process.argv[2] === 'crear-personal';
const root = path.join(__dirname, 'dist');
const dataDir = process.env.CYBERBOX_DATA_DIR || path.join(__dirname, 'data');
const secure = process.env.CYBERBOX_SECURE_COOKIE === '1';
const port = Number(process.env.PORT || 3000);
const host = process.env.CYBERBOX_HOST || '127.0.0.1';
const maxAge = 10 * 60 * 60;
const attempts = new Map();
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
};
const makeId = () => crypto.randomUUID();

function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}

const dummy = passwordHash('unavailable-account');

function userValues(name, email, password) {
  const normalized = { name: String(name || '').trim(), email: String(email || '').trim().toLowerCase(), password };
  if (normalized.name.length < 2 || normalized.name.length > 80 || normalized.email.length > 180 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email) ||
      typeof password !== 'string' || password.length < 10 || password.length > 128) {
    throw new domain.RuleError('Revisa tu nombre, tu correo y una contraseña de 10 a 128 caracteres.');
  }
  return normalized;
}

function createUser(db, name, email, password, role = 'client') {
  const values = userValues(name, email, password);
  if (db.users.some(user => user.email === values.email)) throw new domain.RuleError('Ya existe una cuenta con ese correo.', 409);
  const user = { id: makeId(), name: values.name, email: values.email, role, ...passwordHash(values.password) };
  db.users.push(user);
  return user;
}

async function createStaff(database) {
  const [, , , role, email, name] = process.argv;
  if (!['admin', 'reception', 'kitchen'].includes(role) || !email || !name) {
    throw new Error('Usa npm run staff:create -- <admin|reception|kitchen> <correo> "<nombre>". Pasa la contraseña por entrada estándar.');
  }
  const password = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  const user = await database.transaction(db => createUser(db, name, email, password, role));
  console.log('Cuenta creada para ' + user.email + ' (' + domain.roles[role] + ').');
}

function seedDemo(database) {
  return database.transaction(db => {
    for (const { password, ...account } of accounts) {
      const existing = db.users.find(user => user.id === account.id);
      if (existing) {
        if (account.role === 'client') {
          if (!existing.firstName || !existing.lastName) Object.assign(existing, domain.profileValues(account));
          existing.mobile ||= account.mobile;
        }
      } else db.users.push({ ...account, ...passwordHash(password) });
    }
    domain.upgradeState(db, true);
  });
}

async function beginRegistration(input, database) {
  const { password, ...profile } = domain.registrationValues(input);
  if (!demo && !mail) {
    throw new domain.RuleError('El servidor todavía no puede enviar correos de verificación.', 503);
  }
  const code = String(crypto.randomInt(100000, 1_000_000));
  const now = Date.now();
  const { salt: codeSalt, hash: codeHash } = passwordHash(code);
  const ticket = {
    ...profile, ...passwordHash(password), id: makeId(),
    codeSalt, codeHash, attempts: 0, createdAt: now, expiresAt: now + 10 * 60_000, demo,
  };
  await database.transaction(state => domain.beginRegistration(state, ticket, now));
  try {
    if (!demo) await mail.verification(ticket.email, code);
  } catch {
    await database.transaction(state => {
      state.registrations = state.registrations.filter(item => item.id !== ticket.id);
    });
    throw new domain.RuleError('No se pudo enviar el código. Revisa el correo e inténtalo de nuevo.', 502);
  }
  return { verification: { id: ticket.id, email: ticket.email, ...(demo ? { demoCode: code } : {}) } };
}

async function verifyRegistration(input, database) {
  const result = await database.transaction(state => domain.finishRegistration(state, input, (ticket, code) => {
    const digest = passwordHash(code, ticket.codeSalt).hash;
    return crypto.timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(ticket.codeHash, 'hex'));
  }, makeId, Date.now()));
  if (result.error) throw new domain.RuleError(result.error, result.status);
  return result.user;
}

function cookieToken(req) {
  return req.headers.cookie?.split(';').map(value => value.trim())
    .find(value => value.startsWith('cb_session='))?.slice('cb_session='.length);
}

function tokenHash(token) {
  return token && /^[0-9a-f]{64}$/.test(token) ? crypto.createHash('sha256').update(token).digest('hex') : null;
}

async function currentUser(req, db, database) {
  const hash = tokenHash(cookieToken(req));
  if (!hash) return null;
  const userId = await database.getSession(hash);
  return db.users.find(user => user.id === userId) || null;
}

async function setSession(req, res, user, database) {
  const token = user ? crypto.randomBytes(32).toString('hex') : '';
  const next = user ? { tokenHash: tokenHash(token), userId: user.id, expiresAt: Date.now() + maxAge * 1000 } : null;
  await database.replaceSession(tokenHash(cookieToken(req)), next);
  res.appendHeader('Set-Cookie', 'cb_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (user ? maxAge : 0) + (secure ? '; Secure' : ''));
}

function sessionView(user) {
  return {
    mode: demo ? 'demo-server' : 'server',
    user: domain.publicUser(user) || null,
    accounts: demo ? accounts : [],
    assistantAI: user?.role === 'client' && Boolean(assistantKey),
    googleAuth: Boolean(google),
  };
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 16 * 1024) throw new domain.RuleError('La solicitud es demasiado grande.', 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new domain.RuleError('La solicitud no es válida.');
  }
}

function rateLimit(req) {
  const key = req.socket.remoteAddress;
  const now = Date.now();
  const previous = attempts.get(key);
  const attempt = previous?.until > now ? previous : { count: 0, until: now + 5 * 60 * 1000 };
  if (++attempt.count > 25) throw new domain.RuleError('Demasiados intentos. Vuelve a probar en unos minutos.', 429);
  attempts.set(key, attempt);
}

async function handleApi(req, res, action, database) {
  const origin = req.headers.origin;
  const allowedOrigin = process.env.CYBERBOX_ORIGIN || (secure ? 'https://' : 'http://') + req.headers.host;
  if (req.method !== 'POST' || (origin && origin !== allowedOrigin) || req.headers['sec-fetch-site'] === 'cross-site' ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new domain.RuleError('Solicitud no permitida.', 403);
  }
  const input = await readBody(req);
  if (action === 'complaint-config') return json(res, 200, complaintBook);
  if (action === 'submit-complaint') {
    if (complaintBook.mode !== 'active') throw new domain.RuleError('El formulario en línea todavía no está habilitado.', 503);
    rateLimit(req);
    return json(res, 201, await database.transaction(state => registerComplaint(state, input, complaintBook, new Date())));
  }
  if (action === 'logout') {
    await setSession(req, res, null, database);
    return json(res, 200, sessionView(null));
  }
  if (action === 'register') {
    rateLimit(req);
    return json(res, 202, await beginRegistration(input, database));
  }
  if (action === 'verify-registration') {
    rateLimit(req);
    const user = await verifyRegistration(input, database);
    await setSession(req, res, user, database);
    return json(res, 201, sessionView(user));
  }
  const db = await database.read();
  if (action === 'login') {
    rateLimit(req);
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const password = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
    const user = db.users.find(u => u.email === email);
    const known = user?.salt && user.hash ? user : dummy;
    const hash = passwordHash(password, known.salt).hash;
    const match = crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(known.hash, 'hex'));
    if (known === dummy || !match) throw new domain.RuleError('El correo o la contraseña no coinciden.', 401);
    await setSession(req, res, user, database);
    return json(res, 200, sessionView(user));
  }

  const actor = await currentUser(req, db, database);
  if (action === 'session') return json(res, 200, sessionView(actor));
  if (!actor) throw new domain.RuleError('Inicia sesión para continuar.', 401);
  if (action === 'complaint-inbox' || action === 'complaint-reply') {
    if (actor.role !== 'admin') throw new domain.RuleError('Solo Administración puede gestionar el Libro de Reclamaciones.', 403);
    if (action === 'complaint-inbox') return json(res, 200, complaintInbox(db));
    await database.transaction(state => recordReply(state, input, new Date()));
    return json(res, 200, {});
  }
  if (action === 'assistant') {
    if (actor.role !== 'client') throw new domain.RuleError('Este asistente está disponible en el panel de cliente.', 403);
    return json(res, 200, await askAssistant(actor.id, input.message, db.products));
  }

  if (['view', 'availability', 'box-status', 'receipt', 'verify-qr', 'find-customer', 'identify-order-customer', 'box-day', 'statistics'].includes(action)) {
    return json(res, 200, domain.execute(db, actor, action, input, makeId, new Date(), demo));
  }
  return json(res, 200, await database.transaction(state => domain.execute(state, actor, action, input, makeId, new Date(), demo)));
}

function redirect(res, location) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end();
}

async function handleGoogle(req, res, url, database) {
  if (!google || req.method !== 'GET') throw new domain.RuleError('Acceso con Google no disponible.', 404);
  if (url.pathname === '/api/google/start') {
    rateLimit(req);
    const { cookie, location } = google.start();
    res.appendHeader('Set-Cookie', cookie);
    return redirect(res, location);
  }
  res.appendHeader('Set-Cookie', google.expires);
  if (url.searchParams.get('error') === 'access_denied') return redirect(res, '/#iniciar-sesion?google=cancelled');
  try {
    const profile = await google.profile(url.searchParams, req.headers.cookie);
    const user = await database.transaction(state => domain.googleClient(state, profile, makeId));
    await setSession(req, res, user, database);
  } catch (error) {
    if (error.code === 'CLIENT_ACTIVATION_REQUIRED') return redirect(res, '/#crear-cuenta?google=activate');
    return redirect(res, '/#iniciar-sesion?google=error');
  }
  redirect(res, '/#panel');
}

function canSendNotice(order, now) {
  const notice = order.readyNotice;
  return ['ready', 'delivered'].includes(order.status) && notice?.status === 'pending' && notice.nextAt <= now;
}

async function deliverOrderNotices(database) {
  const now = Date.now();
  if (!(await database.read()).orders.some(order => canSendNotice(order, now))) return;
  const delivery = await database.transaction(state => {
    const order = state.orders.find(item => canSendNotice(item, now));
    if (!order) return null;
    const owner = state.users.find(user => user.id === order.owner);
    if (!owner?.emailVerified) {
      order.readyNotice.status = 'unavailable';
      return null;
    }
    const notice = order.readyNotice;
    notice.attempts += 1;
    notice.nextAt = now + 120_000;
    return { id: order.id, code: order.code, email: owner.email, attempt: notice.attempts,
      box: state.bookings.find(booking => booking.id === order.bookingId)?.box };
  });
  if (!delivery) return;
  let sent = false;
  try {
    await mail.orderReady(delivery);
    sent = true;
  } catch (error) {
    console.error('No se pudo enviar un aviso de confitería.', error.code || error.name);
  }
  await database.transaction(state => {
    const notice = state.orders.find(order => order.id === delivery.id)?.readyNotice;
    if (!notice || notice.status !== 'pending' || notice.attempts !== delivery.attempt) return;
    if (sent) notice.status = 'sent';
    else if (notice.attempts >= 3) notice.status = 'failed';
    else notice.nextAt = Date.now() + 30_000 * notice.attempts;
  });
}

function mediaRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header || '');
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Number(match[2]);
    return suffix && size ? { start: Math.max(0, size - suffix), end: size - 1 } : false;
  }

  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : false;
}

function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new domain.RuleError('Método no permitido.', 405);
  const pathname = decodeURIComponent(url.pathname);
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  const extension = path.extname(file);
  if (!file.startsWith(root + path.sep) || !Object.hasOwn(types, extension) ||
      (!demo && ['demo-accounts.js', 'local-demo.js'].includes(path.basename(file)))) {
    throw new domain.RuleError('Archivo no encontrado.', 404);
  }
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) throw new domain.RuleError('Archivo no encontrado.', 404);

  const headers = {
    'Content-Type': types[extension],
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'Content-Length': info.size,
  };
  const range = extension === '.mp4' && req.method === 'GET' && !req.headers['if-range']
    ? mediaRange(req.headers.range, info.size)
    : null;
  if (extension === '.mp4') headers['Accept-Ranges'] = 'bytes';
  if (range === false) {
    headers['Content-Range'] = 'bytes */' + info.size;
    headers['Content-Length'] = 0;
    res.writeHead(416, headers);
    return res.end();
  }
  if (range) {
    headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + info.size;
    headers['Content-Length'] = range.end - range.start + 1;
  }
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, range || undefined);
  stream.on('error', error => res.destroy(error));
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function startServer(database) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/google/start' || url.pathname === '/api/google/callback') {
        return await handleGoogle(req, res, url, database);
      }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url.pathname.slice(5), database);
      handleStatic(req, res, url);
    } catch (error) {
      if (error instanceof domain.RuleError) json(res, error.status, { error: error.message, code: error.code });
      else {
        console.error('Falló la solicitud.', error.code || error.name);
        json(res, 500, { error: 'CyberBox no pudo completar la solicitud.' });
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  console.log('CyberBox ' + (demo ? '(demo) ' : '') + 'en http://' + host + ':' + server.address().port + ' · ' + database.name);

  const cleanup = setInterval(async () => {
    const now = Date.now();
    for (const [key, record] of attempts) if (record.until < now) attempts.delete(key);
    try {
      await database.purgeSessions();
    } catch (error) {
      console.error('No se pudieron limpiar las sesiones vencidas.', error.code || error.name);
    }
  }, 60_000).unref();

  let sending;
  const notifications = mail && setInterval(() => {
    if (!sending) sending = Promise.allSettled([deliverOrderNotices(database), deliverComplaintCopy(database, mail)])
      .then(results => results.filter(item => item.status === 'rejected').forEach(item =>
        console.error('No se pudo procesar un correo pendiente.', item.reason?.code || item.reason?.name)))
      .finally(() => { sending = null; });
  }, 3000).unref();
  const stop = () => {
    clearInterval(cleanup);
    clearInterval(notifications);
    server.close(async () => {
      try {
        await sending;
        await database.close();
      } catch (error) {
        console.error('No se pudo cerrar la base.', error.code || error.name);
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

async function main() {
  const database = await openStorage({ databaseUrl: process.env.DATABASE_URL?.trim(), dataDir, demo });
  try {
    if (creatingStaff) await createStaff(database);
    else {
      if (demo) await seedDemo(database);
      await startServer(database);
      return;
    }
  } catch (error) {
    await database.close();
    throw error;
  }
  await database.close();
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
