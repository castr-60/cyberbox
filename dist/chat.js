(() => {
  'use strict';

  const toggle = document.getElementById('chat-toggle');
  const panel = document.getElementById('chat-panel');
  const close = document.getElementById('chat-close');
  const log = document.getElementById('chat-log');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const quickReplies = document.getElementById('chat-topics');
  const modeLabel = document.getElementById('chat-mode');
  const privacy = document.getElementById('chat-privacy');
  const sendButton = form.querySelector('button[type="submit"]');
  const home = document.createComment('Ubicación del chat flotante');
  panel.before(home);
  const guestGreeting = log.firstElementChild.textContent;
  let accountId;
  let clientMode = false;
  let aiEnabled = false;
  let nextBooking = null;
  let lastOrder = null;
  let catalog = null;
  let pending = null;

  const topics = {
    tarifas: {
      question: '¿Cuánto cuesta un box?',
      keywords: /\b(precio\w*|tarifa\w*|cuesta|costo\w*|cuanto (sale|pago)|cobran|soles|oferta\w*|ahorro|saver|classic|pack)\b/,
      answer: 'Los precios son por box. Cyber Saver cuesta S/20 por hora, Cyber Classic S/30 por hora y el Squad Pack S/80 por 3 horas. Si son cuatro, pueden dividir el total entre todos.',
      link: ['#tarifas', 'Ver tarifas']
    },
    horarios: {
      keywords: /\b(horario\w*|hora\w*|abren|cierran|abre|cierra|domingo|sabado|feriado|viernes|lunes)\b/,
      answer: 'El horario de la demo es de 10:00 a 22:00. Para Cyber Saver, la sesión debe quedar dentro de las 10:00 a 15:00, de lunes a jueves.',
      link: ['#reservar', 'Ver horarios de prueba']
    },
    capacidad: {
      question: '¿Cómo organizo una partida con amigos?',
      keywords: /\b(capacidad|cuantos|cuantas|jugadores|personas|amigos|grupos|cinco|seis)\b/,
      answer: 'Pueden jugar hasta cuatro por box. Elijan un horario y revisen cuánto le toca a cada uno. Con el Squad Pack, cuatro amigos pueden jugar tres horas por S/20 cada uno.',
      link: ['#reservar', 'Calcular mi partida']
    },
    reserva: {
      question: '¿Cómo reservo?',
      keywords: /\b(reserv\w*|disponib\w*|agend\w*|whatsapp|contact\w*|registro|confirm\w*|llamar)\b/,
      answer: 'Inicia sesión, elige la fecha y un box disponible. Añade snacks si quieres y revisa el total. Puedes dejar el pago pendiente en recepción o simularlo en línea.',
      link: ['#reservar', 'Ir a la reserva']
    },
    ubicacion: {
      question: '¿Dónde queda CyberBox?',
      keywords: /\b(donde|direccion|ubic\w*|llegar|molina|sede|local|fontana)\b/,
      answer: 'La zona propuesta es La Molina, Lima, cerca de la Av. La Fontana y la Av. Javier Prado Este. Es una ubicación referencial del proyecto.',
      link: ['#ubicacion', 'Ver la zona']
    },
    instalacion: {
      keywords: /\b(instal\w*|android|iphone|ipad|ios|apple|descarg\w*|pantalla de inicio|app)\b/,
      answer: 'En Android, abre CyberBox en Chrome y usa la opción Instalar. En iPhone, en Safari, toca Compartir y elige Añadir a pantalla de inicio.',
      link: ['#instalar', 'Ver cómo instalar']
    },
    snacks: {
      keywords: /\b(menu|snack\w*|comer|comida\w*|bebida\w*|piqueo\w*|dulce\w*|hambre)\b/,
      answer: 'En tu panel puedes revisar el menú de confitería, sus precios y qué productos están disponibles.',
      link: ['#experiencia', 'Ver la experiencia']
    },
    equipo: {
      keywords: /\b(ps5|playstation|consola\w*|mandos|equip\w*|juegos|torneo\w*|incluye|limpieza|pantalla|sofa|box\w*)\b/,
      answer: 'Cada box contempla una PlayStation 5, mandos, pantalla grande y sofá. Hay espacio para hasta cuatro jugadores.',
      link: ['#experiencia', 'Conocer los boxes']
    }
  };

  const clientTopics = {
    reservas: {
      question: '¿Dónde veo mis reservas?',
      keywords: /\b(mis reservas|mi reserva|mi turno|mis turnos|mi partida|mi horario)\b/,
      answer: 'En Reservas encontrarás el horario, el box y el estado del pago de cada turno. También puedes compartir el resumen con tu grupo.',
      link: ['#client-records-heading', 'Abrir Reservas', 'bookings']
    },
    pedidos: {
      question: '¿Dónde veo mis pedidos?',
      keywords: /\b(pedid\w*|confiteri\w*|snack\w*|comida\w*|bebida\w*)\b/,
      answer: 'En Confitería puedes revisar qué pediste y si tu pedido ya está listo. En General puedes ver cada reserva junto a sus pedidos. Usa «Pedir snacks» para enviar uno nuevo.',
      link: ['#client-records-heading', 'Abrir Confitería', 'orders']
    }
  };

  const payments = {
    question: '¿Cómo se paga?',
    keywords: /\b(pag\w*|cobro\w*|tarjeta\w*)\b/,
    answer: 'Puedes confirmar tu reserva y dejar el pago pendiente en recepción. El pago en línea de CyberBox es una simulación. Antes de confirmar, revisa el total del box y los snacks.',
    link: ['#faq', 'Ver preguntas frecuentes']
  };

  const guestButtons = [['tarifas', 'Tarifas'], ['reserva', 'Reservar'], ['capacidad', 'Ir con amigos']];
  const clientButtons = [['reservas', 'Reservas'], ['pedidos', 'Confitería'], ['pagos', 'Pagos']];

  function updateTopics(suggestions) {
    quickReplies.replaceChildren(...suggestions.map(([key, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.topic = key;
      button.textContent = label;
      return button;
    }));
  }

  function updatePlacement(detail) {
    const { id, role, ai } = detail;
    clientMode = role === 'client';
    aiEnabled = clientMode && Boolean(ai);
    nextBooking = clientMode ? detail.nextBooking : null;
    lastOrder = clientMode ? detail.lastOrder : null;
    catalog = clientMode ? detail.catalog : null;
    modeLabel.textContent = aiEnabled ? 'Asistente virtual con IA' : 'Asistente virtual';
    privacy.hidden = !aiEnabled;
    const target = clientMode ? document.getElementById('client-assistant') : null;
    const slot = target && !target.closest('[hidden]') ? target : null;
    const staff = Boolean(role && !clientMode);
    const changedAccount = accountId !== id;
    const wasInline = panel.classList.contains('chat-inline');

    if (changedAccount) {
      accountId = id;
      pending = null;
      sendButton.disabled = false;
      log.replaceChildren();
      appendMessage(clientMode
        ? '¡Hola! Pregúntame cuándo es tu próxima partida, cómo va tu pedido o cómo pagar.'
        : guestGreeting, 'bot');
      input.value = '';
    }

    panel.classList.toggle('chat-inline', Boolean(slot));
    if (slot) slot.append(panel);
    else if (panel.previousSibling !== home) home.after(panel);

    toggle.hidden = Boolean(slot || staff);
    close.hidden = Boolean(slot);
    if (slot) setOpen(true, false);
    else if (staff || changedAccount || wasInline) setOpen(false, false);
    updateTopics(slot ? clientButtons : guestButtons);
  }

  const fallback = {
    answer: 'Puedo ayudarte con tarifas, horarios, ubicación, capacidad, instalación o reservas de prueba. Por ejemplo, escribe «¿qué incluye el box?»',
    link: ['#faq', 'Ver preguntas frecuentes']
  };

  function setOpen(open, restoreFocus = true) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      if (restoreFocus) close.focus();
      log.scrollTop = log.scrollHeight;
    } else if (restoreFocus) {
      toggle.focus();
    }
  }

  function appendMessage(text, kind, link) {
    const message = document.createElement('p');
    message.className = 'chat-message ' + kind;
    message.textContent = text;
    if (link) {
      const anchor = document.createElement('a');
      anchor.href = clientMode && link[0] === '#reservar' ? '#panel' : link[0];
      anchor.textContent = link[1];
      if (link[2]) anchor.dataset.destinationTab = link[2];
      message.append(document.createElement('br'), anchor);
    }
    log.append(message);
    return message;
  }

  function accountAnswer(question) {
    if (!clientMode) return null;
    if (/\b(proxima partida|proximo turno|proxima reserva|mi horario|cuando (es|tengo) (mi|el) (reserva|turno|partida))\b/.test(question)) {
      return {
        answer: nextBooking
          ? 'Tu próxima partida es en ' + nextBooking.text + '. Pago: ' + nextBooking.payment + '.'
          : 'Aún no tienes una partida próxima confirmada. Puedes elegir un turno en «Nueva reserva».',
        link: clientTopics.reservas.link,
      };
    }
    if (/\b(mi ultimo pedido|mi pedido|mis pedidos)\b/.test(question) && /\b(como va|estado|listo|ultimo|preparan|donde|entrega)\b/.test(question)) {
      return {
        answer: lastOrder
          ? 'El estado de tu último pedido ' + lastOrder.code + ' es «' + lastOrder.status.toLowerCase() + '».'
          : 'Aún no tienes pedidos. Puedes enviar uno desde «Pedir snacks».',
        link: clientTopics.pedidos.link,
      };
    }
    return null;
  }

  async function send(question, topic) {
    if (pending) return;
    const normalized = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const personal = accountAnswer(normalized);
    const menuQuestion = !personal && topics.snacks.keywords.test(normalized) && Array.isArray(catalog);
    const available = menuQuestion ? catalog.filter(item => item.available ?? item.stock > 0).slice(0, 6) : [];
    const menuAnswer = menuQuestion ? {
      answer: available.length
        ? 'Disponibles: ' + available.map(item => window.CyberDomain.productLabel(item) + ' (S/' + item.price / 100 + ')').join(', ') + '. Puedes hacer tu pedido desde Confitería.'
        : 'Confitería no tiene productos disponibles en este momento.',
      link: ['#panel', 'Ver mi panel'],
    } : null;
    const contextual = clientMode ? Object.values(clientTopics) : [];
    let answer = personal || topic || menuAnswer || [payments, ...contextual, ...Object.values(topics)]
      .find(entry => entry.keywords.test(normalized)) || fallback;
    appendMessage(question, 'user');
    const personalQuestion = /\b(?:mi|mis) (?:reserva|turno|partida|pedido|cuenta|pago|correo|nombre|telefono|direccion)\w*/.test(normalized);
    const containsIdentifiers = /@|(?:\d[\s().-]*){7,}|\b(?:B|P|C)-\d+\b|https?:\/\//i.test(question);
    if (aiEnabled && !topic && !personal && !menuAnswer && !personalQuestion && !containsIdentifiers) {
      const waiting = appendMessage('Consultando al asistente…', 'bot');
      pending = waiting;
      sendButton.disabled = true;
      log.scrollTop = log.scrollHeight;
      try {
        const result = await window.CyberTransport.send('assistant', { message: question });
        if (typeof result?.answer === 'string' && result.answer.trim()) {
          answer = { answer: result.answer, link: answer === fallback ? null : answer.link };
        }
      } catch {
        // Las respuestas locales siguen disponibles si falla la IA.
      }
      if (pending !== waiting) return;
      waiting.remove();
      pending = null;
      sendButton.disabled = false;
    }
    appendMessage(answer.answer, 'bot', answer.link);
    log.scrollTop = log.scrollHeight;
  }

  document.addEventListener('cyberbox:portal-render', event => updatePlacement(event.detail));
  updatePlacement({});
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.classList.contains('chat-inline')) {
      event.preventDefault();
      setOpen(false);
    }
  });
  log.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link) return;
    if (link.dataset.destinationTab) {
      event.preventDefault();
      if (panel.classList.contains('chat-inline')) {
        document.dispatchEvent(new CustomEvent('cyberbox:assistant-tab', { detail: link.dataset.destinationTab }));
      } else {
        appendMessage('Vuelve al panel para abrir esa sección de tu cuenta.', 'bot');
        log.scrollTop = log.scrollHeight;
      }
      return;
    }
    const destination = document.querySelector(link.hash);
    if (destination) {
      destination.setAttribute('tabindex', '-1');
      destination.focus({ preventScroll: true });
    }
    if (!panel.classList.contains('chat-inline')) setOpen(false, false);
  });
  quickReplies.addEventListener('click', event => {
    const button = event.target.closest('button[data-topic]');
    if (!button) return;
    const key = button.dataset.topic;
    const topic = key === 'pagos' ? payments : clientTopics[key] || topics[key];
    if (topic) send(topic.question, topic);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || pending) return;
    send(question);
    input.value = '';
  });
})();
