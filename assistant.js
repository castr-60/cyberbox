'use strict';

const { boxTypes, plans, menu, RuleError, productLabel } = require('./dist/domain');

function createAssistant(apiKey, request = globalThis.fetch) {
  let minute = -1;
  let total = 0;
  const perClient = new Map();
  const prices = Object.values(plans).map(plan => plan.name + ' S/' +
    ((plan.fixed || plan.hourly) / 100) + (plan.fixed ? ' por 3 horas' : ' por hora')).join(', ');
  const instructions = [
    'Eres el asistente de CyberBox, una demostración de boxes privados con PS5 en La Molina, Lima.',
    'Responde en español sencillo, en hasta tres frases, sin formato Markdown y solo sobre CyberBox.',
    'Usa solo los hechos del proyecto incluidos aquí. Nunca inventes una reserva, disponibilidad, confirmación de pago, dirección o evento.',
    'La dirección definitiva está por confirmar. Se proyectan ' +
      boxTypes.map(type => type.count + ' ' + type.name + ' para hasta ' + type.capacity + ' jugadores por box').join(', ') + '.',
    'Cada box privado tendrá PlayStation 5, pantalla, mandos, asientos cómodos y aire acondicionado. El horario general es de 10:00 a 22:00 y la duración es de 1 a 3 horas.',
    'Tarifas por box: ' + prices + '. Cyber Saver funciona de lunes a jueves de 10:00 a 15:00.',
    'Los snacks y las bebidas envasados son opcionales y se cobran por separado. El menú incluido es un dato de consulta.',
    'El cliente indica cuántas personas jugarán, elige plan, fecha y hora, selecciona en el mapa un box con capacidad suficiente, registra a los jugadores y revisa el importe antes de confirmar.',
    'General reúne reservas y pedidos. Reservas muestra cada turno y Confitería muestra los pedidos. El sistema puede avisar por correo verificado cuando el pedido esté listo.',
    'Los datos de cuenta no están disponibles para ti. No solicites nombres, DNI ni celulares.',
    'Se puede pagar en recepción o simular el pago en línea. No se cobra por internet. Los cambios y anulaciones se consultan con recepción.',
    'Si preguntan algo ajeno a CyberBox o sobre información faltante, indica de forma breve cómo encontrar información en el panel.',
  ].join(' ');

  return async function answer(clientId, message, catalog = menu) {
    if (!apiKey) throw new RuleError('La IA no está configurada en este servidor.', 503);
    if (typeof message !== 'string' || !message.trim() || message.length > 240) {
      throw new RuleError('Escribe una pregunta de hasta 240 caracteres.');
    }
    if (/@|(?:\d[\s().-]*){7,}|\b(?:B|P|C)-\d+\b|https?:\/\//i.test(message)) {
      throw new RuleError('Usa el panel para consultar tus datos. Formula al asistente una pregunta general.');
    }
    const current = Math.floor(Date.now() / 60000);
    if (current !== minute) {
      minute = current;
      total = 0;
      perClient.clear();
    }
    const count = perClient.get(clientId) || 0;
    if (count >= 8 || total >= 30) throw new RuleError('El asistente está ocupado. Intenta de nuevo en un minuto.', 429);
    perClient.set(clientId, count + 1);
    total += 1;

    const items = catalog.filter(item => !item.removed && item.stock !== 0).slice(0, 25)
      .map(item => ({ producto: productLabel(item), soles: item.price / 100 }));
    try {
      const response = await request('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({
          model: 'gpt-4.1-mini',
          instructions: instructions + ' Menú disponible al consultar: ' + JSON.stringify(items),
          input: message.trim(),
          max_output_tokens: 180,
          store: false,
        }),
        signal: AbortSignal.timeout(8500),
      });
      if (!response.ok) throw new Error('Upstream response failed');
      const data = await response.json();
      const text = (data.output || []).filter(item => item.type === 'message')
        .flatMap(item => item.content || [])
        .filter(item => item.type === 'output_text')
        .map(item => item.text)
        .join(' ')
        .trim();
      if (!text) throw new Error('Empty assistant response');
      return { answer: text.slice(0, 1200) };
    } catch {
      throw new RuleError('La IA no está disponible en este momento.', 502);
    }
  };
}

module.exports = { createAssistant };
