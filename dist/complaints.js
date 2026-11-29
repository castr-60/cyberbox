(() => {
  'use strict';

  const dialog = document.getElementById('complaint-dialog');
  const content = document.getElementById('complaint-content');
  const encode = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const limaDate = () => window.CyberDomain.limaClock().date;
  const official = '<a href="https://consumidor.gob.pe/libro-de-reclamaciones/" target="_blank" rel="noopener noreferrer">Información del Indecopi</a>';
  const field = (label, control) => '<label class="field"><span>' + label + '</span>' + control + '</label>';
  const input = (name, label, max, type = 'text') =>
    field(label, '<input name="' + name + '" type="' + type + '" maxlength="' + max + '" required>');
  const textarea = (name, label, max) => field(label, '<textarea name="' + name + '" rows="3" maxlength="' + max + '" required></textarea>');
  let generation = 0;

  function sheetMarkup(sheet) {
    const provider = sheet.provider;
    const rows = [
      ['Proveedor', [provider.legalName, provider.ruc && 'RUC ' + provider.ruc, provider.address].filter(Boolean).join(' · ')],
      ['Fecha de registro', sheet.date],
      ['Consumidor', sheet.name],
      ['Documento', sheet.docType + ' ' + sheet.document],
      ['Domicilio', sheet.home],
      ['Contacto', sheet.phone + ' · ' + sheet.email],
      ['Padre, madre o representante', sheet.representative],
      [sheet.purchase, sheet.product],
      ['Monto reclamado', sheet.amount ? 'S/ ' + sheet.amount : '—'],
      [sheet.kind, sheet.detail],
      ['Pedido del consumidor', sheet.request],
      ['Medio de respuesta', sheet.channel === 'post' ? 'Carta al domicilio' : 'Correo electrónico'],
      ['Acciones del proveedor', sheet.reply ? sheet.reply.date + ' · ' + sheet.reply.text : 'Pendiente de respuesta'],
    ];
    return '<dl class="complaint-sheet">' + rows.filter(([, value]) => value)
      .map(([label, value]) => '<div><dt>' + encode(label) + '</dt><dd>' + encode(value) + '</dd></div>').join('') + '</dl>';
  }

  function showCopy(sheet, demo) {
    content.innerHTML = '<section id="complaint-print-copy" tabindex="-1"><h3>Hoja de reclamación ' +
      (demo ? '· Ejemplo de demostración' : 'N.° ' + String(sheet.number).padStart(6, '0')) +
      '</h3><p>' + (demo ? 'La demostración no registra ni envía una reclamación.' :
        'CyberBox debe responder en un máximo de 15 días hábiles improrrogables.') + '</p>' +
      sheetMarkup(sheet) + '</section>' +
      (sheet.copyStatus === 'pending' ? '<p>La copia está pendiente de envío al correo indicado.</p>' : '') +
      '<button class="btn" type="button" data-complaint-print>Imprimir o guardar copia en PDF</button>';
    content.querySelector('#complaint-print-copy').focus();
  }

  function render(config) {
    if (config.mode === 'disabled') {
      content.innerHTML = '<p>El Libro de Reclamaciones en línea aún no está habilitado. Solicita el formato en el establecimiento.</p><p>' + official + '</p>';
      return;
    }
    const demo = config.mode === 'demo';
    content.innerHTML = (demo
      ? '<p class="portal-note">Formulario de demostración. Si quieres probarlo, usa datos de ejemplo.</p>'
      : '<p>' + encode(config.legalName) + ' · RUC ' + encode(config.ruc) + ' · ' + encode(config.address) + '</p>') +
      '<p>Presenta una queja o un reclamo gratis y sin iniciar sesión. El plazo máximo de respuesta es de <strong>15 días hábiles improrrogables</strong>.</p>' +
      '<p>Elige <strong>reclamo</strong> si el problema es con un producto o servicio. Elige <strong>queja</strong> si se refiere a la atención.</p>' +
      `<form class="portal-form" id="complaint-form">
        <fieldset><legend>Datos del consumidor</legend><div class="portal-fields">
          ${input('name', 'Nombres y apellidos', 120)}
          ${field('Tipo de documento', '<select name="docType"><option>DNI</option><option>CE</option><option>Pasaporte</option></select>')}
          ${input('document', 'Número de documento', 20)}
          ${input('phone', 'Teléfono', 24, 'tel')}${input('email', 'Correo', 180, 'email')}${input('home', 'Domicilio', 240)}
        </div>
        <label class="portal-check"><input name="minor" type="checkbox"><span>El consumidor es menor de edad.</span></label>
        <div id="complaint-representative" hidden>${field('Nombre del padre, madre o representante', '<input name="representative" maxlength="120" disabled>')}</div>
        </fieldset>
        <fieldset><legend>Bien o servicio y motivo</legend><div class="portal-fields">
          ${field('Tipo de solicitud', '<select name="kind"><option>Reclamo</option><option>Queja</option></select>')}
          ${field('Tipo de compra', '<select name="purchase"><option>Servicio</option><option>Producto</option></select>')}
          ${input('product', 'Identifica el producto o servicio', 240)}
          ${field('Monto reclamado en soles, si corresponde', '<input name="amount" type="number" min="0" max="99999999.99" step=".01">')}
        </div>
        ${textarea('detail', 'Cuéntanos qué ocurrió', 2400)}
        ${textarea('request', 'Indica cómo quieres que se resuelva', 1600)}
        </fieldset>
        ${field('Cómo prefieres recibir la respuesta', '<select name="channel"><option value="email">Correo electrónico</option><option value="post">Carta al domicilio</option></select>')}
        <label class="portal-check"><input name="copy" type="checkbox"><span>Envíame una copia de la hoja al correo indicado.</span></label>
        ${demo ? '<p>El correo se simula en esta versión.</p>' : '<p class="micro">El proveedor usará estos datos para registrar, responder y conservar esta hoja y atender solicitudes de la autoridad competente. Para ejercer tus derechos sobre tus datos escribe a ' + encode(config.privacyEmail) + '.</p>'}
        <p class="portal-note" id="complaint-error" role="alert" hidden></p>
        <div class="portal-actions">${demo ? '<button class="btn small outline" type="button" id="complaint-sample">Usar datos de ejemplo</button>' : ''}
          <button class="btn" type="submit">${demo ? 'Generar hoja de ejemplo' : 'Registrar hoja de reclamación'}</button>
        </div>
      </form><p class="micro">Reglamento aprobado por el D. S. N.° 011-2011-PCM y sus modificatorias. ${official}</p>`;
    const form = content.querySelector('#complaint-form');
    form.elements.minor.addEventListener('change', () => {
      const checked = form.elements.minor.checked;
      form.querySelector('#complaint-representative').hidden = !checked;
      form.elements.representative.disabled = !checked;
      form.elements.representative.required = checked;
    });
    content.querySelector('#complaint-sample')?.addEventListener('click', () => {
      const sample = {
        name: 'Lucía Ejemplo', document: '00000000', phone: '999000000', email: 'ejemplo@example.com',
        home: 'Domicilio ficticio, Lima', product: 'Reserva de un box', amount: '30.00',
        detail: 'En este ejemplo el turno figuraba con una hora diferente.',
        request: 'Solicito que se corrija la hora de la reserva.',
      };
      for (const [key, value] of Object.entries(sample)) form.elements[key].value = value;
    });
    const requestId = crypto.randomUUID?.() ||
      Array.from(crypto.getRandomValues(new Uint8Array(20)), n => n.toString(16).padStart(2, '0')).join('');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = event.submitter || form.querySelector('[type="submit"]');
      if (submit.disabled) return;
      const values = Object.fromEntries(new FormData(form));
      values.requestId = requestId;
      values.copy = form.elements.copy.checked;
      values.minor = form.elements.minor.checked;
      const error = form.querySelector('#complaint-error');
      error.hidden = true;
      submit.disabled = true;
      try {
        const receipt = demo ? { date: limaDate(), copyStatus: 'none' }
          : await window.CyberTransport.send('submit-complaint', values);
        if (form.isConnected && dialog.open) showCopy({ ...values, provider: config, ...receipt }, demo);
      } catch (problem) {
        error.textContent = problem.message;
        error.hidden = false;
      } finally {
        submit.disabled = false;
      }
    });
  }

  async function open() {
    if (dialog.open) return;
    const current = ++generation;
    dialog.showModal();
    content.textContent = 'Consultando el formulario…';
    try {
      const config = await window.CyberTransport.send('complaint-config');
      if (dialog.open && generation === current) render(config);
    } catch {
      if (dialog.open && generation === current) content.innerHTML = '<p>No se pudo cargar el formulario. Intenta abrirlo de nuevo.</p><p>' + official + '</p>';
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('a[href="#libro-de-reclamaciones"]')) {
      event.preventDefault();
      void open();
    }
    if (event.target.closest('[data-complaint-print]')) window.print();
  });
  function openFromHash() {
    if (location.hash === '#libro-de-reclamaciones') void open();
  }
  dialog.addEventListener('close', () => {
    content.replaceChildren();
    if (location.hash === '#libro-de-reclamaciones') history.replaceState(null, '', '#inicio');
  });
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
  window.CyberComplaints = { sheetMarkup };
})();
