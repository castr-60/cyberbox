(function (root) {
  'use strict';

  const boxTypes = [
    { name: 'Duo', capacity: 2, count: 2 },
    { name: 'Squad', capacity: 4, count: 3 },
    { name: 'Party', capacity: 6, count: 1 },
  ];
  const maxPlayers = Math.max(...boxTypes.map(type => type.capacity));
  const boxName = number => 'Box ' + number;
  const boxNumber = box => Number(/^Box ([1-9]\d*)$/.exec(box)?.[1]);
  const boxesByType = boxTypes.flatMap(type => Array(type.count).fill(type));
  const boxes = boxesByType.map((_, index) => boxName(index + 1));
  const boxZones = [{ name: 'Zona A', boxes: boxes.slice(0, 3) }, { name: 'Zona B', boxes: boxes.slice(3) }];
  const boxType = box => boxesByType[boxNumber(box) - 1];
  const fitsBox = (box, players) => (boxType(box)?.capacity ?? 0) >= players;
  const opensAt = 10;
  const lastStart = (plan, hours) => (plan === 'valle' ? 15 : 22) - hours;
  const plans = {
    valle: { name: 'Cyber Saver', hourly: 2000 },
    base: { name: 'Cyber Classic', hourly: 3000 },
    pack: { name: 'Squad Pack', fixed: 8000 },
  };
  const menu = [
    { id: 'cancha', name: 'Cancha salada', price: 700 },
    { id: 'papas', name: 'Papas fritas', price: 1200 },
    { id: 'gaseosa', name: 'Gaseosa', price: 600 },
    { id: 'agua', name: 'Agua sin gas', price: 400 },
  ];
  const roles = { client: 'Cliente', admin: 'Administración', reception: 'Recepción', kitchen: 'Confitería' };
  const phases = ['received', 'preparing', 'ready', 'delivered'];

  class RuleError extends Error {
    constructor(message, status = 400, code) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  function requireRule(condition, message, status, code) {
    if (!condition) throw new RuleError(message, status, code);
  }

  const emailProviders = new Set(['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com']);
  const maxPerProduct = 10;

  function nextCustomerId(users) {
    const last = users.reduce((max, user) => Math.max(max, Number(user.customerId?.slice(2)) || 0), 0);
    return 'C-' + String(last + 1).padStart(4, '0');
  }

  function upgradeState(state, demo = false) {
    state.products ||= menu.map(product => ({ ...product, stock: demo ? 20 : 0 }));
    state.registrations ||= [];
    state.stockChanges ||= [];
    state.boxDays ||= {};
    state.complaints ||= [];
    let next = null;
    for (const user of state.users) {
      if (user.role !== 'client' || user.customerId) continue;
      next ||= Number(nextCustomerId(state.users).slice(2));
      user.customerId = 'C-' + String(next++).padStart(4, '0');
    }
    return state;
  }

  function emptyState(demo = false) {
    return upgradeState({ users: [], bookings: [], orders: [] }, demo);
  }

  const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  const nameLike = value => value.length <= 50 && /^[\p{L}\p{M}][\p{L}\p{M} .'’\-]*$/u.test(value);

  function profileValues(input) {
    const firstName = clean(input.firstName);
    const lastName = clean(input.lastName);
    requireRule(nameLike(firstName) && nameLike(lastName), 'Escribe tu primer nombre y tu primer apellido.');
    return { firstName, lastName, name: firstName + ' ' + lastName };
  }

  function mobileValue(value) {
    const match = /^(?:\+51)?(9\d{8})$/.exec(clean(value).replace(/[\s()-]/g, ''));
    requireRule(match, 'Escribe un celular peruano de 9 dígitos que empiece por 9.');
    return '+51' + match[1];
  }

  function attendeeValues(input, players) {
    requireRule(Array.isArray(input) && input.length === players, 'Ingresa los datos de los ' + players + ' jugadores.');
    const seen = new Set();
    return Array.from(input, (person, index) => {
      const firstName = clean(person?.firstName);
      const lastName = clean(person?.lastName);
      const dni = typeof person?.dni === 'string' ? person.dni.trim() : '';
      requireRule(nameLike(firstName) && nameLike(lastName) && /^\d{8}$/.test(dni),
        'Revisa los nombres, apellidos y DNI de 8 dígitos del jugador ' + (index + 1) + '.');
      requireRule(!seen.has(dni), 'Cada jugador debe tener un DNI distinto.');
      seen.add(dni);
      return { firstName, lastName, dni };
    });
  }

  function emailValue(value) {
    const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
    requireRule(email.length <= 180 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Escribe un correo electrónico válido.');
    requireRule(emailProviders.has(email.split('@')[1]), 'Usa un correo @gmail.com, @hotmail.com, @outlook.com o @yahoo.com.');
    return email;
  }

  function dniValue(value) {
    const dni = typeof value === 'string' ? value.trim() : '';
    requireRule(/^\d{8}$/.test(dni), 'Escribe un DNI de 8 dígitos.');
    return dni;
  }

  function registrationValues(input) {
    const profile = profileValues(input);
    const email = emailValue(input.email);
    const claimDni = input.claimDni ? dniValue(input.claimDni) : '';
    const password = input.password;
    requireRule(typeof password === 'string' && password.length >= 10 && password.length <= 128,
      'Usa una contraseña de 10 a 128 caracteres.');
    return { ...profile, mobile: mobileValue(input.mobile), email, password, ...(claimDni ? { claimDni } : {}) };
  }

  function beginRegistration(state, ticket, now) {
    requireRule(!state.users.some(user => user.email === ticket.email && !user.registrationPending),
      'Ya existe una cuenta con ese correo.', 409);
    state.registrations = state.registrations.filter(item => item.expiresAt > now);
    const recent = state.registrations.find(item => item.email === ticket.email);
    requireRule(!recent || now - recent.createdAt >= 60_000, 'Espera un minuto para solicitar otro código.', 429);
    state.registrations = state.registrations.filter(item => item.email !== ticket.email);
    state.registrations.push(ticket);
  }

  function finishRegistration(state, input, matches, makeId, now) {
    const index = state.registrations.findIndex(item => item.id === input.id);
    const ticket = state.registrations[index];
    const remove = () => state.registrations.splice(index, 1);
    const invalid = 'El código venció o ya se usó. Vuelve a iniciar el registro.';
    if (!ticket) return { error: invalid };
    if (ticket.expiresAt <= now) {
      remove();
      return { error: invalid };
    }
    if (typeof input.code !== 'string' || !/^\d{6}$/.test(input.code) || !matches(ticket, input.code)) {
      ticket.attempts += 1;
      if (ticket.attempts >= 5) {
        remove();
        return { error: 'Se agotaron los intentos. Vuelve a iniciar el registro.' };
      }
      return { error: 'El código no coincide.' };
    }
    remove();
    const existing = state.users.find(user => user.email === ticket.email);
    if (existing && !existing.registrationPending) return { error: 'Ya existe una cuenta con ese correo.', status: 409 };
    if ((existing || ticket.claimDni) && (!existing?.dni || existing.dni !== ticket.claimDni)) {
      return { error: 'Para recuperar el historial, vuelve a registrarte con el mismo correo y DNI usados en Recepción.', status: 409 };
    }
    const { email, mobile, name, firstName, lastName, salt, hash } = ticket;
    const account = { email, mobile, name, firstName, lastName, salt, hash, emailVerified: !ticket.demo };
    if (existing) {
      Object.assign(existing, account);
      delete existing.registrationPending;
      return { user: existing };
    }
    const user = {
      id: makeId(), customerId: nextCustomerId(state.users), role: 'client',
      ...account,
    };
    state.users.push(user);
    return { user };
  }

  function googleClient(state, profile, makeId) {
    const sub = typeof profile?.sub === 'string' ? profile.sub : '';
    const email = typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : '';
    requireRule(/^[\w-]{1,255}$/.test(sub) && email.length <= 180 && /^[^\s@]+@gmail\.com$/.test(email) &&
      profile.email_verified === true, 'Usa una cuenta de Gmail verificada.', 403);
    const linked = state.users.find(user => user.googleSub === sub);
    if (linked) {
      requireRule(linked.role === 'client' && linked.email === email, 'No se pudo acceder con esta cuenta.', 403);
      return linked;
    }
    const existing = state.users.find(user => user.email === email);
    if (existing) {
      requireRule(!existing.registrationPending,
        'Activa primero el perfil creado en Recepción.', 409, 'CLIENT_ACTIVATION_REQUIRED');
      requireRule(existing.role === 'client' && existing.emailVerified && !existing.googleSub,
        'No se pudo vincular esta cuenta de Gmail.', 403);
      existing.googleSub = sub;
      return existing;
    }
    const firstName = clean(profile.given_name);
    const lastName = clean(profile.family_name);
    const identity = nameLike(firstName) && nameLike(lastName) ? { firstName, lastName, name: firstName + ' ' + lastName }
      : { name: 'Cliente de CyberBox' };
    const user = { id: makeId(), customerId: nextCustomerId(state.users), role: 'client',
      email, emailVerified: true, googleSub: sub, ...identity };
    state.users.push(user);
    return user;
  }

  function customerIdentity(user) {
    return user && { customerId: user.customerId, firstName: user.firstName, lastName: user.lastName, name: user.name };
  }

  function findBookingCustomer(state, reference) {
    const value = clean(reference).toLowerCase();
    const user = value && state.users.find(item => item.role === 'client' &&
      (item.email === value || item.customerId?.toLowerCase() === value || item.dni === value));
    requireRule(user, 'No encontramos al cliente. Revisa el dato o elige «Registrar cliente sin cuenta».', 404, 'CLIENT_NOT_FOUND');
    return user;
  }

  function registerDeskCustomer(state, input, makeId) {
    const dni = dniValue(input.dni);
    const email = emailValue(input.email);
    const profile = profileValues(input);
    const mobile = mobileValue(input.mobile);
    const existing = state.users.find(user => user.dni === dni);
    if (existing) {
      requireRule(existing.role === 'client' && existing.email === email && sameCustomerName(existing, profile),
        'Ese DNI ya está registrado con otro correo. Revisa los datos antes de continuar.', 409);
      return customerIdentity(existing);
    }
    const account = state.users.find(user => user.email === email);
    if (account) {
      requireRule(account.role === 'client' && account.emailVerified && !account.dni &&
        sameCustomerName(account, profile) && account.mobile === mobile,
      'Ese correo ya está registrado. Verifica el nombre, documento y celular del titular.', 409);
      account.dni = dni;
      return customerIdentity(account);
    }
    const user = {
      ...profile, mobile, dni, email, emailVerified: false, registrationPending: true,
      id: makeId(), customerId: nextCustomerId(state.users), role: 'client',
    };
    state.users.push(user);
    return customerIdentity(user);
  }

  function sameCustomerName(user, profile) {
    return user.firstName?.toLowerCase() === profile.firstName.toLowerCase() &&
      user.lastName?.toLowerCase() === profile.lastName.toLowerCase();
  }

  function requireProfile(user) {
    requireRule(user?.firstName && user.lastName && user.mobile,
      'El cliente debe completar su primer nombre, primer apellido y celular.', 409, 'PROFILE_REQUIRED');
    return customerIdentity(user);
  }

  function canManageProducts(actor) {
    return ['admin', 'kitchen'].includes(actor.role);
  }

  function stockValue(value) {
    return typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim())) ? Number(value) : NaN;
  }

  const productLabel = item => item.brand ? item.name + ' · ' + item.brand : item.name;

  function newProduct(state, input, makeId) {
    const name = clean(input.name);
    const brand = clean(input.brand);
    requireRule(name.length >= 2 && name.length <= 80, 'Escribe un nombre de producto de 2 a 80 caracteres.');
    requireRule((input.brand == null || typeof input.brand === 'string') && brand.length <= 60,
      'Escribe una marca de hasta 60 caracteres o deja el campo vacío.');
    const compare = value => value.normalize('NFC').toLocaleLowerCase('es-PE');
    const normalizedName = compare(name);
    const normalizedBrand = compare(brand);
    requireRule(!state.products.some(item => !item.removed && compare(item.name) === normalizedName && compare(clean(item.brand)) === normalizedBrand),
      'Ya existe un producto con ese nombre y esa marca.', 409);
    const amount = typeof input.price === 'string' || typeof input.price === 'number' ? String(input.price).trim() : '';
    requireRule(/^\d+(?:[.,]\d{1,2})?$/.test(amount), 'Ingresa un precio en soles con hasta dos decimales.');
    const price = Math.round(Number(amount.replace(',', '.')) * 100);
    requireRule(Number.isSafeInteger(price * maxPerProduct) && price > 0, 'El precio del producto debe ser mayor que cero y válido.');
    const stock = stockValue(input.stock);
    requireRule(Number.isSafeInteger(stock) && stock >= 0, 'Ingresa un stock de cero o más unidades enteras.');
    const product = { id: makeId(), name, ...(brand ? { brand } : {}), price, stock };
    state.products.push(product);
    return product;
  }

  function restock(state, input) {
    const product = state.products.find(item => item.id === input.id);
    requireRule(product && !product.removed, 'No se encontró el producto.', 404);
    requireRule(typeof input.requestId === 'string' && input.requestId.length >= 16 && input.requestId.length <= 80,
      'Vuelve a revisar la reposición.');
    if (state.stockChanges.some(change => change.productId === product.id && change.requestId === input.requestId)) return product;
    const quantity = stockValue(input.quantity);
    requireRule(Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(product.stock + quantity),
      'Ingresa una cantidad válida de unidades para reponer.');
    product.stock += quantity;
    state.stockChanges.push({ productId: product.id, requestId: input.requestId });
    return product;
  }

  function adjustStock(state, lines, multiplier) {
    for (const line of lines) {
      const product = state.products.find(item => item.id === line.id);
      if (product) {
        const stock = product.stock + line.count * multiplier;
        requireRule(Number.isSafeInteger(stock) && stock >= 0, 'Revisa las existencias del producto.');
        product.stock = stock;
      }
    }
  }

  function removeProduct(state, input) {
    requireRule(input.confirmed === true, 'Confirma la eliminación del producto.');
    const product = state.products.find(item => item.id === input.id);
    requireRule(product, 'No se encontró el producto.', 404);
    product.removed = true;
    return { id: product.id, name: product.name, brand: product.brand };
  }

  function limaClock(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return { date: fields.year + '-' + fields.month + '-' + fields.day, minutes: 60 * Number(fields.hour) + Number(fields.minute) };
  }

  function parseDate(date) {
    const safeFormat = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
    requireRule(safeFormat, 'Elige una fecha válida.');
    const parsed = new Date(date + 'T12:00:00Z');
    requireRule(!isNaN(parsed) && parsed.toISOString().slice(0, 10) === date, 'Elige una fecha válida.');
    return parsed;
  }

  function boxDay(state, date, now) {
    parseDate(date);
    requireRule(date >= limaClock(now).date, 'Esa fecha ya pasó. Elige hoy o una fecha futura.', 409, 'SLOT_PAST');
    const day = state.boxDays[date];
    return day ? { ...day, boxes: day.boxes.filter(box => boxes.includes(box)) } : { boxes: [], revision: 0 };
  }

  function publishBoxes(state, input, now) {
    const current = boxDay(state, input.date, now);
    requireRule(input.revision === current.revision, 'La disponibilidad cambió. Consulta de nuevo la fecha antes de guardar.', 409);
    requireRule(Array.isArray(input.boxes) && input.boxes.length <= boxes.length && input.boxes.every(box => boxes.includes(box)),
      'Selecciona boxes válidos del mapa.');
    const enabled = boxes.filter(box => input.boxes.includes(box));
    const conflicts = boxes.filter(box => !enabled.includes(box) && state.bookings.some(booking =>
      booking.date === input.date && booking.box === box && acceptsOrder(booking, now)));
    requireRule(!conflicts.length, 'Estos boxes tienen turnos vigentes: ' + conflicts.join(', ') +
      '. Cambia o anula esos turnos antes de retirarlos.', 409);
    const day = { boxes: enabled, revision: current.revision + 1 };
    state.boxDays[input.date] = day;
    return day;
  }

  function slotSettings(details) {
    const date = String(details.date || '');
    const parsed = parseDate(date);
    const plan = details.plan;
    const hours = Number(details.hours);
    requireRule(Object.hasOwn(plans, plan), 'Selecciona una tarifa.');
    requireRule(Number.isInteger(hours) && hours >= 1 && hours <= 3, 'Selecciona de una a tres horas.');
    requireRule(plan !== 'pack' || hours === 3, 'Squad Pack dura tres horas.');
    const weekday = parsed.getUTCDay();
    requireRule(plan !== 'valle' || (weekday >= 1 && weekday <= 4), 'Cyber Saver está disponible de lunes a jueves.');
    const players = Number(details.players ?? 1);
    requireRule(Number.isInteger(players) && players >= 1 && players <= maxPlayers, 'Selecciona de uno a seis jugadores.');
    return { date, plan, hours, players, lastHour: lastStart(plan, hours) };
  }

  function availability(state, details, now, ignoreId) {
    const settings = slotSettings(details);
    const clock = limaClock(now);
    const day = boxDay(state, settings.date, now);
    const requested = details.start === undefined ? null : Number(details.start);
    if (requested !== null) {
      requireRule(Number.isInteger(requested) && requested >= opensAt && requested <= settings.lastHour,
        'Elige una hora válida para ese plan y duración.', 409, 'SLOT_UNAVAILABLE');
      requireRule(settings.date !== clock.date || requested * 60 > clock.minutes,
        'Ese horario ya pasó. Consulta otro turno.', 409, 'SLOT_PAST');
    }
    requireRule(day.revision > 0, 'La disponibilidad de esa fecha aún no se ha publicado. Consulta otra fecha.', 409, 'DAY_NOT_PUBLISHED');
    requireRule(day.boxes.length > 0, 'No hay servicio de boxes en esa fecha. Elige otra fecha.', 409, 'DAY_CLOSED');
    const suitable = day.boxes.filter(box => fitsBox(box, settings.players));
    const occupied = state.bookings.filter(b => b.id !== ignoreId && b.date === settings.date && b.status === 'confirmed');
    const slots = [];
    for (let hour = requested ?? opensAt; hour <= (requested ?? settings.lastHour); hour += 1) {
      if (settings.date === clock.date && hour * 60 <= clock.minutes) continue;
      const availableBoxes = suitable.filter(box => !occupied.some(b =>
        b.box === box && hour < b.start + b.hours && hour + settings.hours > b.start));
      if (requested !== null) slots.push({ start: hour, boxes: availableBoxes, enabled: day.boxes });
      else if (availableBoxes.length) slots.push({ start: hour, boxes: availableBoxes });
    }
    return slots;
  }

  function checkSlot(state, settings, start, box, now, ignoreId) {
    requireRule(boxes.includes(box), 'Elige uno de los boxes del plano actual.', 409, 'SLOT_UNAVAILABLE');
    requireRule(fitsBox(box, settings.players), 'Este box admite hasta ' + (boxType(box)?.capacity || 0) +
      ' jugadores. Elige un box con capacidad para tu grupo.', 409, 'SLOT_UNAVAILABLE');
    const [available] = availability(state, { ...settings, start }, now, ignoreId);
    requireRule(available.boxes.includes(box), 'Ese box no está disponible para el horario elegido. Elige otro box u otro turno.',
      409, 'SLOT_UNAVAILABLE');
  }

  function basket(quantities, catalog = menu, showStock = true) {
    requireRule(quantities && typeof quantities === 'object' && !Array.isArray(quantities), 'Revisa las cantidades de tu pedido.');
    const lines = [];
    for (const [id, count] of Object.entries(quantities)) {
      requireRule(Number.isInteger(count) && count >= 0 && count <= maxPerProduct, 'Elige de 0 a 10 unidades por producto.');
      if (!count) continue;
      const product = catalog.find(item => item.id === id);
      requireRule(product && !product.removed, 'Un producto ya no está disponible. Revisa el menú.', 409, 'STOCK_UNAVAILABLE');
      requireRule(product.available !== false && (product.stock === undefined || product.stock >= count),
        showStock && product.stock !== undefined
          ? 'Solo quedan ' + product.stock + ' unidades de ' + productLabel(product) + '. Revisa tu pedido.'
          : 'La cantidad solicitada de ' + productLabel(product) + ' no está disponible. Reduce la cantidad o elige otro producto.',
        409, 'STOCK_UNAVAILABLE');
      const { name, brand, price } = product;
      lines.push({ id, name, ...(brand ? { brand } : {}), price, count });
    }
    requireRule(Number.isSafeInteger(foodTotal(lines)), 'El total del pedido es demasiado alto.');
    return lines;
  }

  const foodTotal = lines => lines.reduce((sum, item) => sum + item.price * item.count, 0);

  function boxTotal(plan, hours) {
    const offer = plans[plan];
    return offer.fixed || offer.hourly * Number(hours);
  }

  function payment(method, now, demo) {
    requireRule(method === 'onsite' || (demo && method === 'demo'), 'Selecciona un método de pago disponible.');
    return method === 'demo' ? { method, status: 'simulated', paidAt: now.toISOString() } : { method, status: 'pending' };
  }

  const paid = item => ['recorded', 'simulated'].includes(item.payment?.status);
  const boxLocation = box => boxZones.find(zone => zone.boxes.includes(box))?.name ||
    (boxNumber(box) <= 10 ? 'Zona A (plano anterior)' : 'Zona B (plano anterior)');
  const igvRate = 18;
  function taxBreakdown(total) {
    const denominator = BigInt(100 + igvRate);
    const base = Number((BigInt(total) * 100n + denominator / 2n) / denominator);
    return { rate: igvRate, base, tax: total - base };
  }

  function statistics(state, input, now, demo) {
    const date = input.date || limaClock(now).date;
    const anchor = parseDate(date);
    const period = input.period || 'week';
    requireRule(['day', 'week', 'month', 'year'].includes(period), 'Elige un período válido.');
    requireRule(date <= limaClock(now).date, 'Elige hoy o una fecha pasada.');
    const dayKey = value => value.toISOString().slice(0, 10);
    const offset = (from, days) => new Date(from.getTime() + days * 86_400_000);
    const year = anchor.getUTCFullYear();
    const month = anchor.getUTCMonth();
    const firstOfMonth = new Date(Date.UTC(year, month, 1, 12));
    let dates;
    if (period === 'year') dates = Array.from({ length: 12 }, (_, index) => dayKey(new Date(Date.UTC(year, index, 1, 12))));
    else if (period === 'month') {
      const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      dates = Array.from({ length: days }, (_, index) => dayKey(offset(firstOfMonth, index)));
    } else if (period === 'week') {
      const monday = offset(anchor, -((anchor.getUTCDay() + 6) % 7));
      dates = Array.from({ length: 7 }, (_, index) => dayKey(offset(monday, index)));
    } else dates = [date];

    const hours = Array.from({ length: 24 }, (_, hour) => hour);
    const series = (period === 'day' ? hours : dates).map(key => ({ key, bookings: 0, orders: 0 }));
    const buckets = new Map(series.map(bucket => [period === 'year' ? bucket.key.slice(0, 7) : bucket.key, bucket]));
    function bucketFor(timestamp) {
      const instant = new Date(timestamp);
      if (!timestamp || !Number.isFinite(instant.getTime())) return;
      const clock = limaClock(instant);
      if (period === 'day') return clock.date === date ? buckets.get(Math.floor(clock.minutes / 60)) : undefined;
      return buckets.get(period === 'year' ? clock.date.slice(0, 7) : clock.date);
    }
    const planCounts = Object.fromEntries(Object.keys(plans).map(plan => [plan, 0]));
    const visits = hours.map(hour => ({ hour, people: 0 }));
    for (const booking of state.bookings) {
      const bucket = bucketFor(booking.created);
      if (bucket) bucket.bookings++;
      if (booking.status !== 'confirmed') continue;
      if ((booking.payment?.status === 'recorded' || (demo && paid(booking))) &&
          bucketFor(booking.payment.paidAt || booking.created)) planCounts[booking.plan]++;
      const { startAt } = turnTiming(booking);
      if (startAt <= now.getTime() && bucketFor(startAt)) visits[booking.start].people += booking.players;
    }
    for (const order of state.orders) {
      const bucket = bucketFor(order.created);
      if (bucket) bucket.orders++;
    }
    return { period, date, series, planCounts, visits: visits.slice(opensAt, 22), demo };
  }

  function isReception(actor) {
    return actor.role === 'reception' || actor.role === 'admin';
  }

  function bookingFor(state, actor, id) {
    const item = state.bookings.find(b => b.id === id && (isReception(actor) || b.owner === actor.id));
    requireRule(item, 'No se encontró la reserva.', 404);
    return item;
  }

  function publicUser(user) {
    return user && { id: user.id, email: user.email, role: user.role, mobile: user.mobile, ...customerIdentity(user) };
  }

  function publicBooking(booking) {
    const { attendees, ...details } = booking;
    return { ...details, attendees: (attendees || []).map(({ firstName, lastName, dni }) =>
      ({ firstName, lastName, documentEnding: dni.slice(-4) })) };
  }

  function turnTiming(item) {
    const hour = String(item.start).padStart(2, '0');
    const startAt = Date.parse(item.date + 'T' + hour + ':00:00-05:00');
    return { startAt, endAt: startAt + item.hours * 3_600_000 };
  }

  function receiptFor(state, actor, input) {
    if (input.kind === 'booking' || input.kind === 'booking-detail') {
      const booking = bookingFor(state, actor, input.id);
      const detail = input.kind === 'booking-detail';
      requireRule(detail || paid(booking), 'El comprobante con QR estará disponible cuando se confirme el pago.', 409);
      const snacks = state.orders.find(order => order.bookingId === booking.id && order.included);
      return {
        kind: input.kind,
        code: booking.code, created: booking.created, date: booking.date, start: booking.start,
        hours: booking.hours, box: booking.box, players: booking.players, plan: plans[booking.plan].name,
        location: boxLocation(booking.box), boxType: boxType(booking.box)?.name,
        customer: booking.client || customerIdentity(state.users.find(user => user.id === booking.owner)),
        lines: snacks?.lines || [], status: booking.status,
        ...(detail ? { orderCode: snacks?.code } :
          { rent: booking.rent, amount: booking.amount, payment: booking.payment, qr: 'CBX:' + booking.id }),
      };
    }
    requireRule(input.kind === 'order', 'Selecciona un comprobante válido.');
    const order = state.orders.find(item => item.id === input.id &&
      (canCollectOrder(actor, item) || (actor.role === 'client' && item.owner === actor.id)));
    requireRule(order && !order.included, 'No se encontró un pedido con pago independiente.', 404);
    requireRule(paid(order), 'El comprobante estará disponible cuando se confirme el pago.', 409);
    const booking = state.bookings.find(item => item.id === order.bookingId);
    const owner = state.users.find(user => user.id === order.owner);
    return {
      kind: 'order', code: order.code, created: order.created, amount: order.amount,
      lines: order.lines, payment: order.payment, status: order.status,
      customer: order.client || customerIdentity(owner), documentEnding: owner?.dni?.slice(-4),
      place: booking && { box: booking.box, code: booking.code },
    };
  }

  function verifyReservation(state, actor, code, now, demo) {
    requireRule(isReception(actor), 'Solo recepción y administración pueden verificar una reserva.', 403);
    const id = typeof code === 'string' ? code.trim().replace(/^CBX:/i, '') : '';
    requireRule(/^[a-z0-9-]{16,80}$/i.test(id), 'Escanea o copia el código de un comprobante CyberBox.');
    const booking = bookingFor(state, actor, id);
    const { startAt, endAt } = turnTiming(booking);
    const status = booking.status === 'cancelled' ? 'cancelled' : now.getTime() >= endAt ? 'ended'
      : !(booking.payment?.status === 'recorded' || (demo && paid(booking))) ? 'unpaid'
        : now.getTime() < startAt ? 'upcoming' : 'active';
    return {
      valid: ['upcoming', 'active'].includes(status), status, code: booking.code,
      box: booking.box, date: booking.date, start: booking.start, hours: booking.hours,
      needsRelocation: ['upcoming', 'active', 'unpaid'].includes(status) && !fitsBox(booking.box, booking.players),
      customer: booking.client || customerIdentity(state.users.find(user => user.id === booking.owner)),
      payment: booking.payment,
    };
  }

  function orderPlace(booking) {
    const { code, box, date, start } = booking;
    return { code, box, date, start };
  }

  function canRegisterOrder(actor) {
    return actor.role === 'kitchen' || actor.role === 'admin';
  }

  function canCollectOrder(actor, order) {
    return actor.role === 'admin' || (actor.role === 'kitchen' && order.source === 'kitchen');
  }

  function acceptsOrder(booking, now) {
    return booking?.status === 'confirmed' && turnTiming(booking).endAt > now.getTime();
  }

  function boxOrders(state, now) {
    const bookings = new Map(state.bookings.filter(booking => acceptsOrder(booking, now)).map(booking => [booking.id, booking]));
    return state.orders.filter(order => {
      const booking = bookings.get(order.bookingId);
      return booking && order.status !== 'cancelled';
    }).map(({ code, status, lines, bookingId }) => ({
      code, status, lines: lines.map(({ name, brand, count }) => ({ name, ...(brand ? { brand } : {}), count })),
      place: orderPlace(bookings.get(bookingId)),
    }));
  }

  function boxStatus(state, actor, now) {
    const date = limaClock(now).date;
    const staff = actor.role !== 'client';
    const turns = state.bookings.filter(item => boxes.includes(item.box) && acceptsOrder(item, now) && item.date === date &&
      (staff || item.owner === actor.id)).map(item => {
      const { startAt, endAt } = turnTiming(item);
      const registered = Date.parse(item.created);
      const countdownAt = Math.max(startAt, Number.isFinite(registered) ? registered + 10 * 60_000 : startAt);
      return { box: item.box, startAt, endAt, countdownAt };
    });
    const day = state.boxDays[date];
    return { serverTime: now.getTime(), boxes, turns, ...(staff ? {
      orders: boxOrders(state, now).filter(order => boxes.includes(order.place.box)),
      enabled: (day?.boxes || []).filter(box => boxes.includes(box)), dayPublished: Boolean(day),
    } : {}) };
  }

  function view(state, actor, now) {
    const { role, id } = actor;
    const canSeeBookings = isReception(actor);
    const canSeeOrders = role === 'kitchen' || role === 'admin';
    const bookings = state.bookings.filter(b => canSeeBookings || (role === 'client' && b.owner === id))
      .map(b => {
        const { mobile, ...owner } = publicUser(state.users.find(u => u.id === b.owner)) || {};
        return { ...publicBooking(b), customer: { ...owner, ...b.client } };
      });
    const orders = state.orders.filter(o => canSeeOrders || (role === 'client' && o.owner === id))
      .map(o => {
        const customer = state.users.find(u => u.id === o.owner);
        const reservation = state.bookings.find(b => b.id === o.bookingId);
        return {
          id: o.id, code: o.code, lines: o.lines, amount: o.amount, bookingId: o.bookingId, source: o.source,
          included: o.included, status: o.status, payment: o.payment, created: o.created, readyNotice: o.readyNotice?.status,
          customer: o.client || customerIdentity(customer), customerName: o.client?.name || customer?.name, place: reservation && orderPlace(reservation),
        };
      });
    const listed = state.products.filter(product => !product.removed);
    const products = role === 'client' ? listed.map(({ id, name, brand, price, stock }) =>
      ({ id, name, ...(brand ? { brand } : {}), price, available: stock > 0 })) : listed;
    return {
      user: publicUser(actor), bookings, orders, products,
      ...(canRegisterOrder(actor) ? { orderBookings: state.bookings
        .filter(booking => acceptsOrder(booking, now))
        .map(booking => ({ id: booking.id, ...orderPlace(booking) })) } : {}),
      boxStatus: boxStatus(state, actor, now),
    };
  }

  function orderRecord(state, owner, identity, lines, pay, bookingId, included, source, now, makeId) {
    const item = {
      id: makeId(), code: 'P-' + (state.orders.length + 1), owner, client: identity, stockReserved: true, lines, amount: foodTotal(lines),
      payment: { ...pay }, bookingId, included, source, created: now.toISOString(), status: 'received',
    };
    adjustStock(state, lines, -1);
    state.orders.push(item);
    return item;
  }

  function syncBookingPayments(state, booking) {
    for (const order of state.orders) {
      if (order.bookingId === booking.id && order.included) order.payment = { ...booking.payment };
    }
  }

  function execute(state, actor, action, values, makeId, now = new Date(), demo = false) {
    const input = values || {};
    const role = actor.role;
    const reception = isReception(actor);
    const client = role === 'client';
    switch (action) {
      case 'view':
        return view(state, actor, now);
      case 'receipt':
        return receiptFor(state, actor, input);
      case 'verify-qr':
        return verifyReservation(state, actor, input.code, now, demo);
      case 'box-status':
        requireRule(reception || client || role === 'kitchen', 'Tu cuenta no tiene acceso al mapa de boxes.', 403);
        return boxStatus(state, actor, now);
      case 'profile': {
        requireRule(client, 'Solo los clientes pueden completar esta identificación.', 403);
        const user = state.users.find(item => item.id === actor.id);
        Object.assign(user, profileValues(input), { mobile: mobileValue(input.mobile) });
        return publicUser(user);
      }
      case 'create-product':
      case 'remove-product':
      case 'restock': {
        requireRule(canManageProducts(actor), 'Solo confitería y administración pueden gestionar el inventario.', 403);
        if (action === 'remove-product') return removeProduct(state, input);
        return action === 'create-product' ? newProduct(state, input, makeId) : restock(state, input);
      }
      case 'availability': {
        requireRule(reception || client, 'Tu cuenta no puede consultar turnos.', 403);
        let details = input;
        if (input.ignoreId) {
          requireRule(reception, 'Solo recepción puede modificar turnos.', 403);
          const booking = bookingFor(state, actor, input.ignoreId);
          requireRule(acceptsOrder(booking, now), 'Ese turno ya terminó o fue anulado.', 409);
          details = { ...input, players: booking.players };
        }
        return availability(state, details, now, input.ignoreId);
      }
      case 'box-day':
      case 'publish-boxes':
        requireRule(reception, 'Solo Recepción y Administración pueden publicar la disponibilidad.', 403);
        return action === 'box-day' ? boxDay(state, input.date, now) : publishBoxes(state, input, now);
      case 'statistics':
        requireRule(role === 'admin', 'Solo Administración tiene acceso a las estadísticas.', 403);
        return statistics(state, input, now, demo);
      case 'find-customer':
        requireRule(reception, 'Solo Recepción y Administración pueden registrar o buscar un cliente por DNI.', 403);
        return customerIdentity(findBookingCustomer(state, input.reference));
      case 'register-desk-customer':
        requireRule(reception || role === 'kitchen', 'Tu cuenta no puede registrar clientes.', 403);
        return registerDeskCustomer(state, input, makeId);
      case 'identify-order-customer': {
        requireRule(canRegisterOrder(actor), 'Solo Confitería y Administración pueden identificar al titular del pedido.', 403);
        const profile = profileValues(input);
        const customer = findBookingCustomer(state, dniValue(input.dni));
        requireRule(sameCustomerName(customer, profile), 'El nombre y apellido no coinciden con el DNI registrado.', 409);
        return customerIdentity(customer);
      }
      case 'book': {
        requireRule(client || reception, 'Tu cuenta no puede crear reservas.', 403);
        const owner = client ? state.users.find(user => user.id === actor.id) : findBookingCustomer(state, input.email);
        requireRule(owner, 'No encontramos al cliente.', 404);
        const previous = state.bookings.find(b => b.owner === owner.id && b.requestId === input.requestId);
        if (previous) return { booking: publicBooking(previous), order: state.orders.find(o => o.bookingId === previous.id && o.included) };
        requireRule(typeof input.requestId === 'string' && input.requestId.length >= 16 && input.requestId.length <= 80, 'Vuelve a revisar la reserva.');
        const identity = requireProfile(owner);
        const settings = slotSettings(input);
        requireRule(input.players != null, 'Selecciona cuántos jugadores asistirán.');
        const attendees = attendeeValues(input.attendees, settings.players);
        const start = Number(input.start);
        checkSlot(state, settings, start, input.box, now);
        const lines = basket(input.items || {}, state.products, !client);
        const pay = payment(input.method, now, demo);
        const rent = boxTotal(settings.plan, settings.hours);
        const food = foodTotal(lines);
        requireRule(Number.isSafeInteger(rent + food), 'El total de la reserva es demasiado alto.');
        const { date, plan, hours, players } = settings;
        const booking = {
          id: makeId(), code: 'B-' + (state.bookings.length + 1), requestId: input.requestId,
          date, plan, hours, start, box: input.box, players, attendees, owner: owner.id, client: identity, status: 'confirmed',
          rent, food, amount: rent + food, payment: pay, created: now.toISOString(),
        };
        state.bookings.push(booking);
        const order = lines.length ? orderRecord(state, owner.id, identity, lines, pay, booking.id, true, client ? 'client' : 'reception', now, makeId) : null;
        return { booking: publicBooking(booking), order };
      }
      case 'move': {
        requireRule(reception, 'Solo recepción o administración puede cambiar turnos.', 403);
        const booking = bookingFor(state, actor, input.id);
        requireRule(acceptsOrder(booking, now), 'Ese turno ya terminó o fue anulado.', 409);
        const settings = slotSettings({ ...booking, date: input.date });
        const start = Number(input.start);
        checkSlot(state, settings, start, input.box, now, booking.id);
        Object.assign(booking, { date: settings.date, start, box: input.box });
        return publicBooking(booking);
      }
      case 'cancel': {
        requireRule(reception, 'Solo recepción o administración puede anular turnos.', 403);
        const booking = bookingFor(state, actor, input.id);
        requireRule(booking.status === 'confirmed', 'El turno ya está anulado.');
        booking.status = 'cancelled';
        if (booking.payment.status === 'pending') booking.payment.status = 'void';
        for (const order of state.orders) {
          if (order.bookingId === booking.id && !['delivered', 'cancelled'].includes(order.status)) {
            if (order.status === 'received' && order.stockReserved) adjustStock(state, order.lines, 1);
            order.status = 'cancelled';
            if (order.payment.status === 'pending') order.payment.status = 'void';
          }
        }
        return publicBooking(booking);
      }
      case 'payment-booking': {
        requireRule(reception, 'Solo recepción o administración puede registrar este cobro.', 403);
        const booking = bookingFor(state, actor, input.id);
        requireRule(booking.status === 'confirmed' && booking.payment.status === 'pending', 'Este cobro ya fue registrado o no está pendiente.');
        booking.payment.status = 'recorded';
        booking.payment.paidAt = now.toISOString();
        syncBookingPayments(state, booking);
        return publicBooking(booking);
      }
      case 'order':
      case 'register-order': {
        const staff = action === 'register-order';
        requireRule(staff ? canRegisterOrder(actor) : client || reception, 'Tu cuenta no puede generar pedidos.', 403);
        requireRule(typeof input.requestId === 'string' && input.requestId.length >= 16 && input.requestId.length <= 80, 'Vuelve a revisar el pedido.');
        let linked = null;
        if (staff) {
          const previous = state.orders.find(o => o.registeredBy === actor.id && o.requestId === input.requestId);
          if (previous) return previous;
          if (input.bookingId !== 'counter') {
            linked = state.bookings.find(booking => booking.id === input.bookingId);
            requireRule(acceptsOrder(linked, now), 'Selecciona una reserva vigente o elige mostrador.', 409, 'ORDER_BOOKING_UNAVAILABLE');
          }
        } else {
          linked = input.bookingId ? bookingFor(state, actor, input.bookingId) : null;
          requireRule(client || linked, 'Selecciona la reserva del cliente.');
          requireRule(!linked || acceptsOrder(linked, now), 'Selecciona una reserva vigente.');
        }
        const customer = staff && !linked ? findBookingCustomer(state, input.customerId) : null;
        requireRule(!(staff && !linked) || (customer.dni && customer.customerId === input.customerId),
          'Identifica al titular del pedido de mostrador por DNI e ID.', 409);
        const owner = linked ? linked.owner : staff ? customer.id : actor.id;
        const previous = !staff && state.orders.find(o => !o.registeredBy && o.owner === owner && o.requestId === input.requestId);
        if (previous) return previous;
        const lines = basket(input.items || {}, state.products, !client);
        requireRule(lines.length, 'Añade al menos un snack o bebida.');
        const identity = owner ? requireProfile(state.users.find(user => user.id === owner)) : null;
        const source = staff ? 'kitchen' : client ? 'client' : 'reception';
        const pay = staff && input.paymentReceived === true
          ? { method: 'onsite', status: 'recorded', paidAt: now.toISOString() } : payment(staff ? 'onsite' : input.method, now, demo);
        const record = orderRecord(state, owner, identity, lines, pay, linked?.id || null, false, source, now, makeId);
        record.requestId = input.requestId;
        if (staff) record.registeredBy = actor.id;
        return record;
      }
      case 'order-next':
      case 'payment-order': {
        requireRule(role === 'admin' || role === 'kitchen', 'Tu cuenta no tiene acceso a confitería.', 403);
        const order = state.orders.find(o => o.id === input.id);
        requireRule(order, 'No se encontró el pedido.', 404);
        if (action === 'payment-order') {
          requireRule(canCollectOrder(actor, order) && !order.included && order.status !== 'cancelled' && order.payment.status === 'pending', 'El cobro no está pendiente o corresponde a la reserva.', 403);
          order.payment.status = 'recorded';
          order.payment.paidAt = now.toISOString();
        } else {
          const next = phases[phases.indexOf(order.status) + 1];
          requireRule(next && order.status !== 'cancelled' && input.status === next, 'El estado ya cambió. Actualiza la bandeja.', 409);
          order.status = next;
          if (next === 'ready' && order.owner) {
            const owner = state.users.find(user => user.id === order.owner);
            order.readyNotice = { status: demo ? 'simulated' : owner?.emailVerified ? 'pending' : 'unavailable',
              attempts: 0, nextAt: now.getTime() };
          }
        }
        return order;
      }
      default:
        throw new RuleError('Acción desconocida.', 404);
    }
  }

  const api = {
    boxes, opensAt, lastStart, plans, menu, roles, maxPerProduct, RuleError, limaClock, basket, foodTotal, boxTotal, productLabel,
    boxTypes, boxType, boxZones, boxName, boxNumber, fitsBox, maxPlayers, boxLocation, turnTiming, paid, taxBreakdown,
    upgradeState, emptyState, profileValues, attendeeValues, registrationValues, beginRegistration, finishRegistration,
    publicUser, googleClient, execute,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CyberDomain = api;
})(globalThis);
