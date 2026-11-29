'use strict';

const { RuleError, limaClock } = require('./dist/domain');
const emailPattern = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function complaintConfig(env, emailEnabled, demo) {
  if (demo) return { mode: 'demo', legalName: 'CyberBox · ejemplo', ruc: '', address: 'Lima (ejemplo)' };
  const legalName = env.CYBERBOX_LEGAL_NAME?.trim();
  const ruc = env.CYBERBOX_RUC?.trim();
  const address = env.CYBERBOX_LEGAL_ADDRESS?.trim();
  const privacyEmail = env.CYBERBOX_PRIVACY_EMAIL?.trim();
  if (!(emailEnabled && legalName && /^\d{11}$/.test(ruc) && address && emailPattern.test(privacyEmail))) return { mode: 'disabled' };
  return { mode: 'active', legalName, ruc, address, privacyEmail };
}

function sheetValues(input, config) {
  const value = (key, maximum, required = true) => {
    const text = typeof input[key] === 'string' ? input[key].trim() : '';
    if ((!text && required) || text.length > maximum) throw new RuleError('Revisa los campos de la hoja de reclamación.');
    return text;
  };
  const requestId = value('requestId', 80);
  if (!/^[\w-]{16,80}$/.test(requestId)) throw new RuleError('Vuelve a abrir el formulario.');
  const kind = value('kind', 12);
  const purchase = value('purchase', 10);
  const docType = value('docType', 10);
  const document = value('document', 20);
  const phone = value('phone', 24);
  const email = value('email', 180).toLowerCase();
  const channel = value('channel', 10);
  const amount = value('amount', 12, false);
  if (!['Reclamo', 'Queja'].includes(kind) || !['Producto', 'Servicio'].includes(purchase) ||
      !['DNI', 'CE', 'Pasaporte'].includes(docType) ||
      !(docType === 'DNI' ? /^\d{8}$/.test(document) : /^[a-z0-9-]{4,20}$/i.test(document)) ||
      !/^[+\d(). -]{7,24}$/.test(phone) || !emailPattern.test(email) ||
      !['email', 'post'].includes(channel) || (amount && !/^\d{1,8}(\.\d{1,2})?$/.test(amount))) {
    throw new RuleError('Revisa el documento, el contacto, el monto y la forma de respuesta.');
  }
  return {
    requestId, kind, purchase, docType, document, phone, email, channel, amount,
    name: value('name', 120), home: value('home', 240), product: value('product', 240),
    detail: value('detail', 2400), request: value('request', 1600),
    representative: input.minor === true ? value('representative', 120) : '',
    copy: input.copy === true, provider: config,
  };
}

function registerComplaint(state, input, config, now) {
  const values = sheetValues(input, config);
  const { requestId, ...details } = values;
  state.complaints ||= [];
  const previous = state.complaints.find(sheet => sheet.requestId === requestId);
  if (previous) {
    if (Object.entries(details).some(([key, value]) => key !== 'provider' && previous[key] !== value)) {
      throw new RuleError('Esta solicitud ya se registró. Abre una nueva hoja si necesitas hacer otro registro.', 409);
    }
    return receipt(previous);
  }
  const record = {
    ...details, requestId, number: state.complaints.length + 1, date: limaClock(now).date,
    copyStatus: details.copy ? 'pending' : 'none', copyAttempts: 0, nextCopy: now.getTime(),
  };
  state.complaints.push(record);
  return receipt(record);
}

function receipt(record) {
  return { number: record.number, date: record.date, copyStatus: record.copyStatus, provider: record.provider };
}

function complaintInbox(state) {
  return (state.complaints || []).slice().reverse().map(({ requestId, nextCopy, copyAttempts, ...sheet }) => sheet);
}

function recordReply(state, input, now) {
  const sheet = (state.complaints || []).find(record => record.number === input.number);
  if (!sheet) throw new RuleError('No se encontró la hoja de reclamación.', 404);
  if (sheet.reply) throw new RuleError('La respuesta ya fue registrada.', 409);
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const date = input.date;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T12:00:00Z') : null;
  const validDate = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  if (!text || text.length > 2400 || !validDate || date < sheet.date || date > limaClock(now).date) {
    throw new RuleError('Registra una respuesta y una fecha de envío válida.');
  }
  sheet.reply = { date, text };
}

function mailText(sheet) {
  const { provider } = sheet;
  return [
    'HOJA DE RECLAMACIÓN ' + sheet.number, 'Fecha: ' + sheet.date,
    provider.legalName + ' · RUC ' + provider.ruc + ' · ' + provider.address,
    'Consumidor: ' + sheet.name + ' · ' + sheet.docType + ' ' + sheet.document,
    'Domicilio: ' + sheet.home, 'Teléfono: ' + sheet.phone + ' · Correo: ' + sheet.email,
    sheet.representative && 'Padre, madre o representante: ' + sheet.representative,
    sheet.purchase + ': ' + sheet.product, sheet.amount && 'Monto reclamado: S/ ' + sheet.amount,
    sheet.kind + ': ' + sheet.detail, 'Pedido del consumidor: ' + sheet.request,
    'Respuesta por ' + (sheet.channel === 'email' ? 'correo electrónico' : 'carta al domicilio') + '.',
    'Acciones del proveedor: Pendiente de respuesta.',
    'CyberBox dispone de hasta 15 días hábiles improrrogables para responder.',
  ].filter(Boolean).join('\n\n');
}

async function deliverComplaintCopy(database, mail, now = Date.now()) {
  const pending = sheet => sheet.copyStatus === 'pending' && sheet.nextCopy <= now;
  if (!(await database.read()).complaints?.some(pending)) return;
  const delivery = await database.transaction(state => {
    const sheet = state.complaints.find(pending);
    if (!sheet) return null;
    sheet.copyAttempts++;
    sheet.nextCopy = now + 120_000;
    return sheet;
  });
  if (!delivery) return;
  let delivered = false;
  try {
    await mail.complaintCopy(delivery.email, delivery.number, mailText(delivery), delivery.requestId);
    delivered = true;
  } catch (error) {
    console.error('No se pudo enviar la copia de una hoja de reclamación.', error.code || error.name);
  }
  await database.transaction(state => {
    const sheet = state.complaints.find(record => record.number === delivery.number);
    if (sheet.copyStatus !== 'pending' || sheet.copyAttempts !== delivery.copyAttempts) return;
    if (delivered) sheet.copyStatus = 'sent';
    else if (sheet.copyAttempts >= 3) sheet.copyStatus = 'failed';
    else sheet.nextCopy = Date.now() + 30_000 * sheet.copyAttempts;
  });
}

module.exports = { complaintConfig, registerComplaint, complaintInbox, recordReply, deliverComplaintCopy };
