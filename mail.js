'use strict';

function createMail(config) {
  if (!config.SMTP_HOST || !config.SMTP_FROM) return null;
  const port = Number(config.SMTP_PORT || 587);
  const transport = require('nodemailer').createTransport({
    host: config.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: config.SMTP_USER || config.SMTP_PASS ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });

  async function send(email, subject, text, messageId) {
    const result = await transport.sendMail({
      from: config.SMTP_FROM,
      to: email,
      subject, text, messageId,
    });
    if (!result.accepted?.length) throw new Error('El servidor de correo rechazó el destinatario.');
  }
  return {
    verification: (email, code) => send(email, 'Tu código de CyberBox',
      'Tu código de verificación para CyberBox es ' + code
        + '. Vence en 10 minutos. Si no solicitaste una cuenta, puedes ignorar este mensaje.'),
    orderReady: ({ email, code, id, box }) => send(email, 'Tu pedido ' + code + ' de CyberBox está listo',
      'Tu pedido ' + code + ' está listo. ' + (box ? 'Está asociado a ' + box + '. Consulta con Confitería para la entrega.'
        : 'Puedes recogerlo en el mostrador de Confitería.') + '\n\nCyberBox',
      '<cyberbox-order-' + id + '@cyberbox.invalid>'),
    complaintCopy: (email, number, text, id) => send({ address: email }, 'CyberBox · Hoja de reclamación ' + number,
      text, '<cyberbox-complaint-' + id + '@cyberbox.invalid>'),
  };
}

module.exports = { createMail };
