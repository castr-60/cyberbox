(() => {
  'use strict';

  const mount = document.getElementById('portal');
  const site = document.getElementById('public-site');
  const panelPage = document.getElementById('panel');
  const panelHost = document.getElementById('panel-content');
  const signInHost = document.getElementById('sign-in-host');
  const accountEntry = document.getElementById('account-entry');
  const resumePanel = document.getElementById('resume-panel');
  const skip = document.getElementById('skip-link');
  const accountLinks = site.querySelectorAll('a[href="#reservar"], .nav-book');
  const planLinks = site.querySelectorAll('.choose-plan');
  const authMascot = document.getElementById('auth-mascot-template').innerHTML;
  const planMascot = document.getElementById('plan-mascot-template').innerHTML;
  const siteTitle = document.title;
  const domain = window.CyberDomain;
  const { productLabel } = domain;
  const api = window.CyberTransport;
  const money = value => 'S/ ' + (value / 100).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hour = value => String(value).padStart(2, '0') + ':00';
  const dateText = date => new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(date + 'T12:00:00Z'));
  const encode = value => String(value ?? '').replace(/[&<>"']/g, s =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
  const phaseNames = {
    received: 'Recibido', preparing: 'Preparando', ready: 'Listo para recoger',
    delivered: 'Entregado', cancelled: 'Anulado',
  };
  const next = { received: 'preparing', preparing: 'ready', ready: 'delivered' };
  const kitchenStages = [
    ['received', 'Por preparar', 'Los pedidos nuevos aparecerán aquí.'],
    ['preparing', 'En preparación', 'No hay pedidos en preparación.'],
    ['ready', 'Listos para entregar', 'No hay pedidos listos.'],
  ];
  const readyNoticeLabels = {
    pending: 'Aviso por correo pendiente', sent: 'Aviso enviado al correo registrado',
    simulated: 'Aviso por correo simulado', unavailable: 'Aviso sin correo verificado', failed: 'No se pudo enviar el aviso',
  };
  const paymentNames = {
    pending: 'Pendiente en recepción', simulated: 'Pago simulado', recorded: 'Cobro registrado', void: 'Cobro anulado',
  };
  const roleNames = domain.roles;
  const editor = () => ['admin', 'reception'].includes(session.user?.role);
  const maxOrderQuantity = domain.maxPerProduct;
  const requestId = () => crypto.randomUUID?.() ||
    Array.from(crypto.getRandomValues(new Uint8Array(20)), n => n.toString(16).padStart(2, '0')).join('');
  let session = { user: null, accounts: [] };
  let sessionReady = false;
  let dashboard = { bookings: [], orders: [], products: [] };
  let verification = null;
  let liveBoxes = null;
  let boxStatusAt = 0;
  let boxPolling = false;
  let boxOffline = false;
  let slotPolling = false;
  let qrResult = null;
  let scanner = null;
  let cameraOpening = false;
  let mode = 'login';
  let tab = 'bookings';
  let active = null;
  let pendingPlan = 'base';
  let filterDate = '';
  let report = null;
  let complaints = [];
  let kitchenBox = '';
  let notice = '';
  let noticeMood = '';
  let busy = false;
  let dashboardPolling = false;

  const opt = (value, label, selected) =>
    '<option value="' + encode(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + encode(label) + '</option>';
  const button = (action, label, className = 'outline', id = '') =>
    '<button type="button" class="btn small ' + className + '" data-do="' + action + '" data-id="' + encode(id) + '">' + encode(label) + '</button>';
  const submit = (label, value = '') =>
    '<button class="btn" type="submit" value="' + value + '"' + (value === 'consult' ? ' formnovalidate' : '') + '>' + encode(label) + '</button>';
  const field = (label, input) => '<label class="field"><span>' + label + '</span>' + input + '</label>';
  const badge = (status, label) => '<span class="portal-badge ' + status + '">' + encode(label) + '</span>';

  function status(message, error = false, mood = '') {
    const output = document.getElementById('portal-status');
    if (!output) return;
    output.textContent = message;
    output.classList.toggle('error', error);
    if (message && (error || mood)) output.dataset.mood = error ? 'thoughtful' : mood;
    else delete output.dataset.mood;
  }

  function loginContent() {
    const register = mode === 'register';
    const demo = session.mode?.startsWith('demo');
    if (mode === 'verify' && verification) return `
      <div class="portal-login">
        <div class="portal-intro auth-intro"><h3>Verifica tu correo</h3>
          <p>Los códigos vencen a los 10 minutos.</p>
          ${verification.demoCode ? '<p class="portal-note">Código de demostración · <strong data-demo-code>'
            + encode(verification.demoCode) + '</strong></p>' : '<p>Enviamos un código a ' + encode(verification.email) + '.</p>'}
          ${authMascot}
        </div>
        <form class="portal-form" data-form="verify-registration">
          ${field('Código de 6 dígitos', '<input name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" required>')}
          <div class="portal-actions">${submit('Verificar correo')}${button('register-mode', 'Volver al registro')}</div>
        </form>
      </div>`;
    const actions = [
      button('login-mode', 'Iniciar sesión', register ? 'outline' : ''),
      button('register-mode', 'Crear cuenta de cliente', register ? '' : 'outline'),
    ].join('');
    const googleLabel = register ? 'Registrarme con Google' : 'Iniciar sesión con Google';
    const google = session.googleAuth
      ? '<a class="btn outline google-access" href="api/google/start">' + googleLabel + '</a>'
      : '<button class="btn outline google-access" type="button" disabled>' + googleLabel + '</button>' +
        '<p class="micro">El acceso con Gmail se habilita en el servidor de CyberBox.</p>';
    const credentials = session.accounts.length ? `
      <details class="demo-access">
        <summary>Ver accesos de demostración</summary>
        <div class="demo-grid">
          ${session.accounts.map(a => `<div><strong>${roleNames[a.role]}</strong><code>${encode(a.email)}</code>
            <code>${encode(a.password)}</code>${button('fill', 'Usar este acceso', 'outline', a.id)}</div>`).join('')}
        </div>
      </details>` : '';
    return `
      <div class="portal-login">
        <div class="portal-intro auth-intro">
          <h3>${register ? 'Crea tu cuenta' : 'Bienvenido a CyberBox'}</h3>
          <p>Reserva un box para tu grupo, pide snacks y revisa tu próxima partida.</p>
          ${authMascot}
          ${demo ? '<p class="portal-note">' + (session.mode === 'demo-local'
            ? 'Demo local. Usa datos ficticios. Los cambios se comparten en este navegador al cambiar de cuenta.'
            : 'Demo con servidor. Usa datos ficticios. Las reservas y pedidos se comparten entre las cuentas de prueba.') + '</p>' : ''}
        </div>
        <div class="portal-login-form">
          <div class="portal-tabs">${actions}</div>
          <form data-form="${register ? 'register' : 'login'}" class="portal-form">
            ${register ? identificationFields() : ''}
            ${field('Correo', '<input name="email" type="email" autocomplete="username" maxlength="180" required>')}
            ${register ? field('DNI si ya te registraron en el local', '<input name="claimDni" type="text" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" aria-describedby="claim-dni-help">') +
              '<p class="micro" id="claim-dni-help">Usa el mismo correo y DNI para recuperar tus reservas y pedidos. Si el personal aún no te registró, deja el DNI en blanco.</p>' : ''}
            ${field('Contraseña', '<input name="password" type="password" autocomplete="' + (register ? 'new-password' : 'current-password') + '" maxlength="128" ' + (register ? 'minlength="10" ' : '') + 'required>')}
            ${register ? '<p class="micro">Usa Gmail, Hotmail, Outlook o Yahoo y una contraseña de al menos 10 caracteres.</p>' : ''}
            ${submit(register ? 'Solicitar código' : 'Entrar a CyberBox')}
          </form>
          <div class="auth-options">${google}</div>
        </div>
      </div>${credentials}`;
  }

  function stepList(step) {
    return '<ol class="portal-steps" aria-label="Pasos de la reserva">' +
      ['Turno', 'Jugadores', 'Snacks', 'Pago y confirmación'].map((label, index) =>
        '<li' + (index + 1 === step ? ' aria-current="step"' : '') + '>' + encode(label) + '</li>').join('') + '</ol>';
  }

  function boxLabel(box) {
    const type = domain.boxType(box);
    return type ? box + ' · ' + type.name : box;
  }

  function boxTile(box) {
    return `<strong>${encode(boxLabel(box))}</strong><small class="box-capacity">Hasta ${domain.boxType(box).capacity} jugadores</small>`;
  }

  function options(slots, choice) {
    return slots.flatMap(slot => slot.boxes.map(box =>
      opt(slot.start + '|' + box, hour(slot.start) + ' · ' + boxLabel(box), choice))).join('');
  }

  const usesBoxPicker = f => f.kind === 'booking' && session.user?.role === 'client';
  const slotKey = f => [f.date, f.plan, f.hours, f.start, f.players].join('|');

  function startOptions(f, clock) {
    if (f.date < clock.date) return opt('', 'Elige hoy o una fecha futura', '');
    const first = f.date === clock.date ? Math.max(domain.opensAt, Math.floor(clock.minutes / 60) + 1) : domain.opensAt;
    const last = domain.lastStart(f.plan, f.hours);
    const starts = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
    return opt('', starts.length ? 'Elige una hora' : 'Elige otra fecha', f.start) +
      starts.map(value => opt(value, hour(value), f.start)).join('');
  }

  function boxFloor(renderBox) {
    return `<div class="box-floor">
      ${domain.boxZones.map(zone => `<div class="box-wing" role="group" aria-label="${zone.name}">
        <p class="box-zone">${zone.name}</p><div class="live-box-grid">${zone.boxes.map(renderBox).join('')}</div>
      </div>`).join('<span class="box-aisle" aria-hidden="true">Pasillo</span>')}
    </div>
    <p class="box-entrance">Entrada y recepción <span>Plano esquemático</span></p>`;
  }

  function boxPicker(f) {
    const legend = '<div class="live-box-legend"><span class="free">Disponible</span>' +
      '<span class="occupied">Ocupado</span><span class="closed">Sin servicio</span><span class="too-small">Capacidad insuficiente</span><span class="selected">Seleccionado</span></div>';
    return `<fieldset class="live-box-map slot-map" aria-describedby="slot-map-note slot-map-status">
      <legend id="slot-map-heading" tabindex="-1">Elige tu box</legend>
      <div class="live-box-heading">
        <p id="slot-map-note">${dateText(f.date)} · ${hour(f.start)}–${hour(f.start + f.hours)} · ${domain.plans[f.plan].name}</p>
        ${legend}
      </div>
      ${boxFloor(box => {
          const available = f.availableBoxes.includes(box);
          const state = available ? 'free' : !f.enabledBoxes.includes(box) ? 'closed' :
            domain.fitsBox(box, f.players) ? 'occupied' : 'too-small';
          const label = { free: 'Disponible', occupied: 'Ocupado', closed: 'Sin servicio', 'too-small': 'Grupo demasiado grande' }[state];
          return `<label class="slot-box">
            <input type="radio" name="box" value="${encode(box)}" ${available ? '' : 'disabled'} ${f.box === box && available ? 'checked' : ''}>
            <span class="live-box ${state}">
              ${boxTile(box)}
              <span class="slot-box-base">${label}</span>
              <span class="slot-box-selected" aria-hidden="true">Seleccionado</span>
            </span>
          </label>`;
      })}
      <p class="micro" id="slot-map-status" role="status">${f.availableBoxes.length ? '' : 'No hay boxes disponibles para tu grupo en este horario. Prueba otra hora o fecha.'}</p>
    </fieldset>`;
  }

  function scheduleForm(f) {
    const booking = f.kind === 'move' ? dashboard.bookings.find(b => b.id === f.id) : null;
    const picker = usesBoxPicker(f);
    const clock = domain.limaClock();
    const date = field('Fecha (hora de Lima)', '<input type="date" required name="date" min="' + clock.date + '" value="' + encode(f.date) + '">');
    const planSelect = field('Plan', '<select name="plan">' + Object.entries(domain.plans).map(([id, plan]) => opt(id, plan.name + ' · ' + money(plan.fixed || plan.hourly) + (plan.fixed ? ' / 3 h' : ' / h'), f.plan)).join('') + '</select>');
    const duration = field('Duración', '<select name="hours">' + (f.plan === 'pack' ? [3] : [1, 2, 3]).map(value =>
      opt(value, value + (value === 1 ? ' hora' : ' horas'), f.hours)).join('') + '</select>');
    const players = field('Jugadores', '<select name="players">' +
      Array.from({ length: domain.maxPlayers }, (_, index) => opt(index + 1, index + 1, f.players)).join('') + '</select>');
    const time = picker ? field('Hora de inicio', '<select name="start" required>' + startOptions(f, clock) + '</select>') : '';
    const fields = booking ? date : planSelect + date + duration + time + players;
    const slots = f.slots?.filter(slot => f.date > clock.date || (f.date === clock.date && slot.start * 60 > clock.minutes));
    const found = picker ? (f.availableBoxes && boxPicker(f)) : slots && (slots.length
      ? field('Hora de inicio y box', '<select name="slot" required>' + opt('', 'Elige un horario y box', f.slot) + options(slots, f.slot) + '</select>')
      : '<p class="portal-note">No hay boxes libres con capacidad para este grupo. Prueba otra fecha o duración.</p>');
    return `
      <h3 tabindex="-1">${booking ? 'Cambiar turno ' + encode(booking.code) : 'Elige el turno para tu grupo'}</h3>
      <p>${booking ? 'Se conservan la tarifa, la duración y los snacks de la reserva.' :
        picker ? 'Elige cuántos jugarán, el plan, la fecha y la hora. Luego selecciona en el mapa un box con espacio para tu grupo.' :
          'Indica cuántos jugarán y selecciona la fecha, el plan y la duración para consultar los boxes disponibles.'}</p>
      <form class="portal-form" data-form="schedule">
        ${editor() && !booking ? field('DNI, correo o ID del cliente', '<input name="email" type="text" maxlength="180" value="' + encode(f.email) + '" required>') +
          '<div class="portal-actions">' + button('open-desk-customer', 'Registrar cliente sin cuenta') + '</div>' : ''}
        <div class="portal-fields">${fields}</div>
        <div class="portal-actions">${submit(picker ? 'Consultar disponibilidad' : 'Consultar horarios', 'consult')}</div>
        ${found || ''}
        <div class="portal-actions">
          ${picker ? (f.availableBoxes?.length ? '<button class="btn" type="submit" value="next" id="slot-next"' +
            (f.box ? '' : ' disabled') + '>Continuar a jugadores</button>' : '') :
            (slots?.length ? submit(booking ? 'Guardar cambio de turno' : 'Continuar a jugadores', 'next') : '')}
          ${button('close', 'Volver al panel')}
        </div>
      </form>`;
  }

  function orderLimit(item) {
    if (session.user?.role !== 'client') return Math.min(maxOrderQuantity, item.stock);
    return (item.available ?? item.stock > 0) ? maxOrderQuantity : 0;
  }

  function menuFields(items) {
    if (!dashboard.products.length) return '<p class="portal-note">Confitería aún no tiene productos.</p>';
    return '<div class="portal-menu">' + dashboard.products.map(item => {
      const limit = orderLimit(item);
      const availability = limit ? (session.user?.role === 'client' ? 'Disponible' : item.stock + ' disponibles') : 'Agotado';
      return `
      <label class="field">
        <span><strong>${encode(productLabel(item))}</strong> <small>${money(item.price)} c/u · ${availability}</small></span>
        <input type="number" min="0" max="${limit}" step="1" name="${encode(item.id)}"
          ${limit ? 'required' : 'disabled'} value="${limit ? Number(items[item.id] || 0) : 0}">
      </label>`;
    }).join('') + '</div>';
  }

  function currentBasket(items) {
    return domain.basket(items, dashboard.products, session.user?.role !== 'client');
  }

  function fitStock(items) {
    return Object.fromEntries(dashboard.products.map(item =>
      [item.id, Math.min(items[item.id] || 0, orderLimit(item))]));
  }

  function paymentFields(method, hasBox) {
    return `<fieldset class="portal-payments"><legend>Método de pago</legend>
      <label><input type="radio" name="method" value="onsite" required ${method === 'onsite' ? 'checked' : ''}>
        <span><strong>Pagar en recepción</strong><small>Al confirmar, ${hasBox ? 'tu turno queda reservado' : 'tu pedido se envía a confitería'} y el importe queda pendiente. El personal registra el cobro al recibir el pago.</small></span></label>
      ${session.mode?.startsWith('demo') ? `<label><input type="radio" name="method" value="demo" required ${method === 'demo' ? 'checked' : ''}>
        <span><strong>Simular pago en línea</strong><small>Practica el paso de pago. No se solicita tarjeta ni se mueve dinero.</small></span></label>` : ''}
    </fieldset>`;
  }

  function breakdown(f) {
    const lines = currentBasket(f.items);
    const food = domain.foodTotal(lines);
    const isBooking = f.kind === 'booking';
    const linked = (f.staff ? dashboard.orderBookings : dashboard.bookings)?.find(item => item.id === f.bookingId);
    const rent = isBooking ? domain.boxTotal(f.plan, f.hours) : 0;
    const tax = domain.taxBreakdown(rent + food);
    const costLines = lines.map(item =>
      '<div><dt>' + item.count + ' × ' + encode(productLabel(item)) + '</dt><dd>' + money(item.price * item.count) + '</dd></div>').join('');
    return `<aside class="portal-receipt">
      <h4>Resumen del importe</h4>
      ${isBooking ? `<p>${encode(boxLabel(f.box))} · ${dateText(f.date)} · ${hour(f.start)}–${hour(f.start + Number(f.hours))}<br>
        ${domain.plans[f.plan].name} · ${f.players} jugadores</p>` : '<p>' +
        (linked ? encode(linked.code + ' · ' + linked.box + ' · ' + dateText(linked.date) + ' · ' + hour(linked.start)) : 'Recoger en mostrador') + '</p>'}
      <dl>
        ${isBooking ? '<div><dt>Alquiler del box</dt><dd>' + money(rent) + '</dd></div>' : ''}
        ${costLines}
        ${isBooking ? '<div><dt>Subtotal de snacks</dt><dd>' + money(food) + '</dd></div>' : ''}
        <div><dt>Valor de venta sin IGV</dt><dd>${money(tax.base)}</dd></div>
        <div><dt>IGV incluido (${tax.rate} %)</dt><dd>${money(tax.tax)}</dd></div>
        <div class="portal-total"><dt>Total</dt><dd>${money(rent + food)}</dd></div>
      </dl>
      ${isBooking ? '<p class="micro">Aprox. ' + money((rent + food) / Number(f.players)) + ' por persona si dividen el total.</p>' : ''}
    </aside>`;
  }

  function bookingFlow(f) {
    if (f.registeringCustomer) return stepList(1) + deskCustomerForm(f);
    if (f.step === 1) return stepList(f.step) + scheduleForm(f);
    if (f.step === 2) return stepList(f.step) + attendeeForm(f);
    if (f.step === 3) return stepList(f.step) + `
      <h3 tabindex="-1">¿Qué van a compartir?</h3>
      <p>Los snacks son opcionales. Si añades productos, el pedido llega a confitería cuando confirmes la reserva.</p>
      <form class="portal-form" data-form="snacks">
        ${menuFields(f.items)}
        <p class="micro" id="portal-food-subtotal">Subtotal de snacks · ${money(domain.foodTotal(currentBasket(f.items)))}</p>
        <div class="portal-actions">${button('back', 'Volver a jugadores')}${submit('Revisar total y pago')}</div>
      </form>`;
    return stepList(f.step) + `
      <h3 tabindex="-1">Revisa el total y confirma</h3>
      <div class="checkout-grid">
        <form data-form="confirm-booking" class="portal-form">
          ${paymentFields(f.method, true)}
          <label class="portal-check"><input type="checkbox" required><span>Revisé el box, el horario y el importe total.</span></label>
          <div class="portal-actions">${button('back', 'Volver a snacks')}${submit('Confirmar reserva')}</div>
          <p class="micro">Al confirmar, tu turno aparecerá en recepción. Los snacks seleccionados se enviarán a confitería.</p>
        </form>
        ${breakdown(f)}
      </div>`;
  }

  function attendeeForm(f) {
    const players = Array.from({ length: f.players }, (_, index) => {
      const number = index + 1;
      const person = f.attendees[index] || {};
      return `<fieldset class="portal-player">
        <legend>Jugador ${number}</legend>
        <div class="portal-fields">
          ${field('Nombres', '<input name="firstName-' + number + '" maxlength="50" value="' + encode(person.firstName) + '" required>')}
          ${field('Apellidos', '<input name="lastName-' + number + '" maxlength="50" value="' + encode(person.lastName) + '" required>')}
          ${field('DNI', '<input name="dni-' + number + '" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="off" value="' + encode(person.dni) + '" required>')}
        </div>
      </fieldset>`;
    }).join('');
    return `<h3 tabindex="-1">Registra a los jugadores</h3>
      <p>${encode(boxLabel(f.box))} · ${dateText(f.date)} · ${hour(f.start)}–${hour(f.start + f.hours)}</p>
      <p>Completa los nombres, apellidos y DNI de 8 dígitos de cada persona.${session.mode?.startsWith('demo') ? ' Usa datos ficticios en la demo.' : ''}</p>
      <form class="portal-form" data-form="attendees">
        ${players}
        <div class="portal-actions">${button('back', 'Volver al turno')}${submit('Continuar a snacks')}</div>
      </form>`;
  }

  function readAttendees(f, data) {
    return Array.from({ length: f.players }, (_, index) => ({
      firstName: data.get('firstName-' + (index + 1)),
      lastName: data.get('lastName-' + (index + 1)),
      dni: data.get('dni-' + (index + 1)),
    }));
  }

  function orderFlow(f) {
    if (f.staff && f.step === 2 && f.bookingId === 'counter' && !f.customer) return counterCustomerForm(f);
    if (f.step === 2) return `
      <h3 tabindex="-1">Revisa tu pedido</h3>
      <div class="checkout-grid">
        <form class="portal-form" data-form="confirm-order">
          ${f.staff ? (f.customer ? '<p>Titular · ' + encode(customerLabel(f.customer)) + '</p>' : '') +
            '<label class="portal-check"><input type="checkbox" name="paymentReceived"><span>Ya recibí el pago. Registrar cobro y habilitar el comprobante.</span></label>' :
            paymentFields(f.method, false)}
          <div class="portal-actions">${button('back', 'Volver al menú')}${submit(f.staff ? 'Confirmar pedido' : 'Enviar a confitería')}</div>
        </form>
        ${breakdown(f)}
      </div>`;
    const bookings = f.staff ? [...(dashboard.orderBookings || [])].sort(byTurn)
      : dashboard.bookings.filter(item => item.status === 'confirmed' && domain.turnTiming(item).endAt > Date.now());
    const destination = booking => booking.code + ' · ' + booking.box + ' · ' + dateText(booking.date) + ' · ' + hour(booking.start);
    return `
      <h3 tabindex="-1">${f.staff ? 'Registrar pedido' : 'Pedir a confitería'}</h3>
      <p>${f.staff ? 'Elige dónde se entregará el pedido y añade los productos solicitados.' :
        'Selecciona tus productos y revisa el importe antes de enviar el pedido.'}</p>
      <form class="portal-form" data-form="order-items">
        ${editor() && !f.staff ? '<p class="portal-note">Pedido adicional para la reserva ' + encode(bookings.find(b => b.id === f.bookingId)?.code) + '.</p>' :
          field('Entrega del pedido', '<select required name="bookingId">' +
            (f.staff ? opt('', 'Selecciona una reserva o mostrador', f.bookingId) : '') +
            opt('counter', 'Recoger en mostrador', f.bookingId) + bookings.map(b => opt(b.id, destination(b), f.bookingId)).join('') + '</select>')}
        ${menuFields(f.items)}
        <p class="micro" id="portal-food-subtotal">Subtotal · ${money(domain.foodTotal(currentBasket(f.items)))}</p>
        <div class="portal-actions">${button('close', 'Volver al panel')}${submit('Revisar pedido')}</div>
      </form>`;
  }

  function bookingDownloads(booking) {
    return '<div class="portal-actions">' + button('receipt-booking-detail', 'Descargar detalle del box (PDF)', 'outline', booking.id) +
      (domain.paid(booking) ? button('receipt-booking', 'Descargar comprobante y QR (PDF)', 'outline', booking.id) : '') + '</div>';
  }

  function bookingCard(booking, boxOnly = false) {
    const cancelled = booking.status === 'cancelled';
    const valid = !cancelled && domain.turnTiming(booking).endAt > Date.now();
    const methods = booking.payment.status === 'pending' ? button('ask-payment-booking', 'Registrar cobro', 'outline', booking.id) : '';
    const amount = boxOnly ? booking.rent : booking.amount;
    const costLabel = boxOnly ? 'Alquiler del box' : 'Box ' + money(booking.rent) + ' · Snacks ' + money(booking.food);
    return `
      <article class="portal-record">
        <div class="portal-record-head"><h4>${booking.code} · ${encode(boxLabel(booking.box))}</h4>${badge(booking.status, cancelled ? 'Anulada' : 'Confirmada')}</div>
        <p><strong>${dateText(booking.date)} · ${hour(booking.start)}–${hour(booking.start + booking.hours)}</strong></p>
        <p>${domain.plans[booking.plan].name} · ${booking.players} jugadores</p>
        ${valid && !domain.fitsBox(booking.box, booking.players) ?
          '<p class="portal-note">' + (editor() ? 'Reserva del plano anterior. Cambia el turno a un box con capacidad para el grupo.' :
            'Recepción debe confirmar el box de esta reserva.') + '</p>' : ''}
        ${booking.customer ? '<p>' + encode(customerLabel(booking.customer)) + (editor() ? ' · ' + encode(booking.customer.email) : '') + '</p>' : ''}
        ${booking.attendees?.length ? '<details class="record-players"><summary>Ver jugadores</summary><ul class="order-lines">' +
          booking.attendees.map(person => '<li>' + encode(person.firstName + ' ' + person.lastName) +
            ' · DNI ••••' + encode(person.documentEnding) + '</li>').join('') + '</ul></details>' : ''}
        <div class="record-money"><span>${costLabel}</span><strong>${money(amount)}</strong></div>
        ${badge(booking.payment.status, paymentNames[booking.payment.status])}
        ${bookingDownloads(booking)}
        ${!editor() && !cancelled ? '<div class="portal-actions"><a class="btn small outline" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' +
          encodeURIComponent('CyberBox · ' + booking.box + ' · ' + dateText(booking.date) + ' · ' + hour(booking.start) + '–' + hour(booking.start + booking.hours) +
            ' · ' + booking.players + ' jugadores · ' + (boxOnly ? 'Alquiler del box ' : 'Total ') + money(amount)) + '">Compartir con mi grupo</a></div>' : ''}
        ${editor() && !cancelled ? '<div class="portal-actions">' + (valid ? button('move', 'Cambiar turno', 'outline', booking.id) + button('order', 'Añadir pedido', 'outline', booking.id) : '') +
          methods + button('ask-cancel', 'Anular turno', 'ghost', booking.id) + '</div>' : ''}
      </article>`;
  }

  const orderLineText = item => item.count + ' × ' + productLabel(item);
  const orderLines = order => '<ul class="order-lines">' +
    order.lines.map(item => '<li>' + encode(orderLineText(item)) + '</li>').join('') + '</ul>';

  function orderCard(order) {
    const allowsKitchen = ['admin', 'kitchen'].includes(session.user.role);
    const collect = session.user.role === 'admin' || (session.user.role === 'kitchen' && order.source === 'kitchen');
    const origin = roleNames[order.source] || 'Cliente';
    let location = 'Recoger en mostrador';
    if (order.place) {
      location = allowsKitchen ? order.place.code + ' · ' + order.place.box + ' · ' + dateText(order.place.date) + ' · ' + hour(order.place.start)
        : 'Entrega en ' + order.place.box;
    }
    return `
      <article class="portal-record">
        <div class="portal-record-head"><h4>Pedido ${order.code}</h4>${badge(order.status, phaseNames[order.status])}</div>
        <p>${encode(location)}${allowsKitchen ? ' · ' + origin : ''}</p>
        ${order.customer ? '<p>' + encode(customerLabel(order.customer)) + '</p>' : ''}
        ${orderLines(order)}
        <div class="record-money"><span>${order.included ? 'Incluido en la reserva' : 'Total de pedido'}</span><strong>${money(order.amount)}</strong></div>
        ${badge(order.payment.status, paymentNames[order.payment.status])}
        ${order.readyNotice ? '<p class="micro">' + readyNoticeLabels[order.readyNotice] + '</p>' : ''}
        ${!order.included && domain.paid(order) && (collect || session.user.role === 'client')
          ? button('receipt-order', 'Descargar comprobante de pago (PDF)', 'outline', order.id) : ''}
        ${allowsKitchen ? '<div class="portal-actions">' + (next[order.status] ? button('order-next', 'Marcar ' + phaseNames[next[order.status]].toLowerCase(), '', order.id) : '') +
          (collect && !order.included && order.status !== 'cancelled' && order.payment.status === 'pending' ? button('ask-payment-order', 'Registrar cobro', 'outline', order.id) : '') + '</div>' : ''}
      </article>`;
  }

  const isOpenOrder = order => !['delivered', 'cancelled'].includes(order.status);
  const byTurn = (a, b) => a.date.localeCompare(b.date) || a.start - b.start || a.box.localeCompare(b.box, 'es', { numeric: true });
  const byNewest = (a, b) => b.created.localeCompare(a.created);
  const defaultTab = () => ({ admin: 'overview', kitchen: 'box-map', client: 'general' }[session.user?.role] || 'bookings');

  function dashboardHeader(title, description, actions = '') {
    return `<div class="dashboard-heading">
      <div><h3 tabindex="-1">${title}</h3><p>${description}</p></div>
      <div class="portal-actions">${actions}${button('refresh', 'Actualizar')}</div>
    </div>`;
  }

  function dashboardTabs(views, label) {
    return '<nav class="portal-tabs dashboard-tabs" aria-label="' + label + '">' + views.map(([id, name]) =>
      '<button type="button" class="btn small ' + (id === tab ? '' : 'outline') + '" aria-pressed="' + (id === tab) +
      '" data-do="tab" data-id="' + id + '">' + name + '</button>').join('') + '</nav>';
  }

  function stats(entries) {
    return '<dl class="portal-stats dashboard-stats">' + entries.map(([value, label]) =>
      `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('') + '</dl>';
  }

  function records(items, renderCard, empty) {
    return items.length ? '<div class="portal-records">' + items.map(item => renderCard(item)).join('') + '</div>'
      : '<p class="dashboard-empty">' + empty + '</p>';
  }

  function adminDemoMetrics() {
    if (session.user?.role !== 'admin' || !session.mode?.startsWith('demo')) return '';
    return `<section class="card demo-metrics" id="demo-metrics" aria-labelledby="demo-metrics-heading">
      <h4 id="demo-metrics-heading">Métricas de la demo</h4>
      <p class="micro">Acciones registradas en este navegador.</p>
      <div class="stat-row">
        <div class="stat"><strong id="visits">0</strong><span>Aperturas</span></div>
        <div class="stat"><strong id="requests">0</strong><span>Simulaciones</span></div>
        <div class="stat"><strong id="opinions">0</strong><span>Opiniones</span></div>
      </div>
      <div class="portal-actions">
        <button class="btn outline" id="export" type="button">Exportar CSV</button>
        <button class="btn ghost" id="reset" type="button">Limpiar datos de prueba</button>
      </div>
      <p class="status" id="metricstatus" role="status"></p>
    </section>`;
  }

  function adminDashboard() {
    const clock = domain.limaClock();
    const confirmed = dashboard.bookings.filter(booking => booking.status === 'confirmed');
    const today = confirmed.filter(booking => booking.date === clock.date).sort(byTurn);
    const queue = dashboard.orders.filter(isOpenOrder).sort(byNewest);
    const pendingBookings = confirmed.filter(booking => booking.payment.status === 'pending');
    const pendingOrders = dashboard.orders.filter(order =>
      !order.included && order.status !== 'cancelled' && order.payment.status === 'pending');
    const pending = [...pendingBookings, ...pendingOrders].reduce((sum, item) => sum + item.amount, 0);
    const schedule = today.filter(booking => domain.turnTiming(booking).endAt > Date.now()).slice(0, 4).map(booking =>
      `<li><strong>${hour(booking.start)}–${hour(booking.start + booking.hours)} · ${booking.box}</strong>
       <span>${encode(booking.customer?.name)} · ${booking.players} jugadores</span></li>`).join('');
    const orders = queue.slice(0, 4).map(order =>
      `<li><strong>Pedido ${order.code}</strong><span>${phaseNames[order.status]}</span></li>`).join('');

    return dashboardHeader('Panel de administración', 'Consulta los turnos, los pedidos y los importes pendientes de cobro.') +
      stats([[today.length, 'Turnos confirmados hoy'], [queue.length, 'Pedidos por atender'], [money(pending), 'Pendiente de cobro']]) +
      boxMap() +
      `<div class="dashboard-summaries">
        <section class="dashboard-summary" aria-labelledby="admin-turnos">
          <h4 id="admin-turnos">Turnos de hoy</h4>
          ${schedule ? '<ul class="dashboard-list">' + schedule + '</ul>' : '<p>No hay turnos confirmados para hoy.</p>'}
          ${button('tab', 'Abrir recepción', 'outline', 'bookings')}
        </section>
        <section class="dashboard-summary" aria-labelledby="admin-pedidos">
          <h4 id="admin-pedidos">Pedidos pendientes</h4>
          ${orders ? '<ul class="dashboard-list">' + orders + '</ul>' : '<p>Confitería está al día.</p>'}
          ${button('tab', 'Abrir confitería', 'outline', 'orders')}
        </section>
      </div>` + adminDemoMetrics();
  }

  function receptionDashboard() {
    const now = Date.now();
    const bookings = dashboard.bookings.filter(booking => (!filterDate || booking.date === filterDate) &&
      domain.turnTiming(booking).endAt > now).sort(byTurn);
    const confirmed = bookings.filter(booking => booking.status === 'confirmed');
    const schedule = new Map();
    for (const booking of bookings) {
      const turns = schedule.get(booking.date) || [];
      turns.push(booking);
      schedule.set(booking.date, turns);
    }

    return dashboardHeader('Cronograma de boxes', 'Consulta quién reservó cada turno. Desde aquí puedes hacer cambios y registrar cobros.',
      button('booking', 'Reservar para un cliente', '')) +
      boxMap() +
      `<form data-form="filter-date" class="portal-filter">
        ${field('Fecha del cronograma', '<input name="date" type="date" min="' + domain.limaClock().date + '" value="' + encode(filterDate) + '">')}
        ${submit('Ver fecha')}${button('all-dates', 'Desde hoy')}
      </form>` +
      stats([[confirmed.length, 'Turnos confirmados'],
        [confirmed.filter(booking => booking.payment.status === 'pending').length, 'Cobros pendientes'],
        [bookings.length - confirmed.length, 'Turnos anulados']]) +
      ([...schedule].map(([date, turns]) => `<section class="dashboard-day">
        <h4>${dateText(date)}</h4>${records(turns, bookingCard, '')}
      </section>`).join('') || '<p class="dashboard-empty">No hay turnos programados para mostrar.</p>');
  }

  function customerLabel(customer) {
    if (!customer) return '';
    const name = customer.firstName && customer.lastName
      ? customer.firstName + ' ' + customer.lastName : customer.name;
    return [name, customer.customerId].filter(Boolean).join(' · ');
  }

  function identificationFields(user = {}) {
    return field('Primer nombre', '<input name="firstName" autocomplete="given-name" maxlength="50" value="' + encode(user.firstName) + '" required>')
      + field('Primer apellido', '<input name="lastName" autocomplete="family-name" maxlength="50" value="' + encode(user.lastName) + '" required>')
      + field('Celular peruano', '<input name="mobile" type="tel" autocomplete="tel" maxlength="22" placeholder="9 dígitos" value="' + encode(user.mobile) + '" required>');
  }

  function deskCustomerForm(booking) {
    const reference = booking.email;
    const email = reference.includes('@') ? reference : '';
    const dni = /^\d{8}$/.test(reference) ? reference : '';
    return '<h3 tabindex="-1">Registrar cliente sin cuenta</h3>' +
      '<p>Se asignará un ID al cliente. Podrá recuperar sus reservas y pedidos cuando cree su cuenta con este DNI y verifique este correo.</p>' +
      '<form class="portal-form" data-form="register-desk-customer">' +
      '<div class="portal-fields">' + identificationFields() +
      field('DNI del titular', '<input name="dni" type="text" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" value="' + encode(dni) + '" required>') +
      field('Correo del titular', '<input name="email" type="email" maxlength="180" value="' + encode(email) + '" required>') +
      '</div><div class="portal-actions">' + button('close-desk-customer', 'Volver al turno') + submit('Guardar cliente') + '</div></form>';
  }

  function counterCustomerForm(order) {
    const values = order.counter || {};
    const register = order.registeringCounter;
    return `<h3 tabindex="-1">${register ? 'Registrar cliente sin cuenta' : 'Identifica al titular'}</h3>
      <p>${register ? 'Verifica el documento, el correo y el celular con el titular. Al crear su cuenta, podrá recuperar este pedido.' :
        'Ingresa el nombre y DNI del cliente para asociar el pedido y su comprobante a su ID.'}</p>
      <form class="portal-form" data-form="${register ? 'register-desk-customer' : 'identify-order-customer'}">
        <div class="portal-fields">
          ${register ? identificationFields(values) :
            field('Primer nombre', '<input name="firstName" maxlength="50" value="' + encode(values.firstName) + '" required>') +
            field('Primer apellido', '<input name="lastName" maxlength="50" value="' + encode(values.lastName) + '" required>')}
          ${field('DNI', '<input name="dni" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" value="' + encode(values.dni) + '" required>')}
          ${register ? field('Correo del titular', '<input name="email" type="email" maxlength="180" required>') : ''}
        </div>
        <div class="portal-actions">${button(register ? 'close-counter-customer' : 'back', register ? 'Volver a identificar' : 'Volver al menú')}
          ${register ? '' : button('open-counter-customer', 'Registrar cliente sin cuenta')}${submit(register ? 'Guardar cliente' : 'Buscar cliente')}</div>
      </form>`;
  }

  function profileForm() {
    return `<h3 tabindex="-1">Completa tu identificación</h3>
      <p>Recepción y confitería usarán tu nombre, apellido e ID para identificar tus reservas y pedidos.</p>
      <form class="portal-form" data-form="profile">
        <div class="portal-fields">${identificationFields(session.user)}</div>
        <div class="portal-actions">${button('close', 'Volver al panel')}${submit('Guardar datos')}</div>
      </form>`;
  }

  function needsProfile() {
    return session.user?.role === 'client' && (!session.user.firstName || !session.user.lastName || !session.user.mobile);
  }

  function inventoryDashboard() {
    const products = [...dashboard.products].sort((a, b) => productLabel(a).localeCompare(productLabel(b), 'es-PE'));
    return dashboardHeader('Inventario de confitería', 'Consulta las existencias, registra productos y repón unidades.',
      button('new-product', 'Agregar producto', '')) +
      stats([[products.length, 'Productos'], [products.filter(item => item.stock > 0).length, 'Con stock'],
        [products.filter(item => item.stock === 0).length, 'Agotados']]) +
      records(products, item => `
        <article class="portal-record">
          <div class="portal-record-head"><h4>${encode(productLabel(item))}</h4>
            ${badge(item.stock ? 'confirmed' : 'cancelled', item.stock ? 'Disponible' : 'Agotado')}</div>
          <p>Precio unitario · ${money(item.price)}</p>
          <p>Stock actual · <strong>${item.stock}</strong></p>
          <div class="portal-actions">
            ${button('add-stock', 'Reponer stock', 'outline', item.id)}
            ${button('ask-remove-product', 'Eliminar producto', 'ghost', item.id)}
          </div>
        </article>`, 'Agrega un producto para comenzar.');
  }

  function productForm() {
    return `<h3 tabindex="-1">Agregar producto</h3>
      <form class="portal-form" data-form="create-product">
        <div class="portal-fields">
          ${field('Nombre del producto', '<input name="name" maxlength="80" placeholder="Ej. Agua" required>')}
          ${field('Marca (opcional)', '<input name="brand" maxlength="60" placeholder="Ej. San Luis">')}
        </div>
        <div class="portal-fields">
          ${field('Precio unitario en soles', '<input name="price" inputmode="decimal" placeholder="6,50" required>')}
          ${field('Stock inicial en unidades', '<input name="stock" type="number" min="0" step="1" required>')}
        </div>
        <div class="portal-actions">${button('close', 'Cancelar')}${submit('Guardar producto')}</div>
      </form>`;
  }

  function stockForm(id) {
    const product = dashboard.products.find(item => item.id === id);
    return `<h3 tabindex="-1">Reponer stock</h3>
      <p>${encode(productLabel(product))} · ${product.stock} unidades en stock</p>
      <form class="portal-form" data-form="restock">
        ${field('Unidades que quieres agregar', '<input name="quantity" type="number" min="1" step="1" required>')}
        <div class="portal-actions">${button('close', 'Cancelar')}${submit('Agregar unidades')}</div>
      </form>`;
  }

  function dailyBoxes(f) {
    const date = f?.date || domain.limaClock().date;
    const heading = dashboardHeader('Disponibilidad de boxes', 'Antes de abrir, publica qué boxes tendrán servicio. Puedes preparar fechas futuras.');
    const selector = `<form data-form="box-day" class="portal-filter">
      ${field('Fecha (hora de Lima)', '<input type="date" name="date" required min="' + domain.limaClock().date + '" value="' + encode(date) + '">')}
      ${submit('Consultar fecha')}
    </form>`;
    if (!f) return heading + selector;
    const { day } = f;
    const summary = day.revision ? (day.boxes.length ? day.boxes.length + ' boxes publicados' : 'Sin servicio de boxes') : 'Fecha sin publicar';
    return heading + selector + `<form data-form="publish-boxes" class="portal-form">
      <fieldset class="live-box-map">
        <legend>${dateText(date)} · ${summary}</legend>
        ${day.revision ? '' : '<p class="micro">Selecciona los boxes que estarán disponibles. Guardar sin seleccionar ninguno registra el día sin servicio.</p>'}
        ${boxFloor(box => `<label class="daily-box">
          <input type="checkbox" name="boxes" value="${encode(box)}" ${day.boxes.includes(box) ? 'checked' : ''}>
          <span>${boxTile(box)}</span></label>`)}
      </fieldset>
      <div class="portal-actions">${button('toggle-daily-boxes', 'Marcar todos')}${submit('Guardar disponibilidad')}</div>
    </form>`;
  }

  function statisticsDashboard() {
    const today = domain.limaClock().date;
    const periods = [['day', 'Día'], ['week', 'Semana'], ['month', 'Mes'], ['year', 'Año']];
    const selector = `<form data-form="statistics" class="portal-filter">
      ${field('Período', '<select name="period">' + periods.map(([value, label]) => opt(value, label, report?.period || 'week')).join('') + '</select>')}
      ${field('Fecha de referencia', '<input type="date" name="date" required max="' + today + '" value="' + (report?.date || today) + '">')}
      ${submit('Ver estadísticas')}
    </form>`;
    const heading = dashboardHeader('Estadísticas', 'La fecha de referencia indica qué día, semana, mes o año consultar en hora de Lima.');
    if (!report) return heading + selector;
    const { series, period, planCounts, visits } = report;
    const bookings = series.reduce((sum, item) => sum + item.bookings, 0);
    const orders = series.reduce((sum, item) => sum + item.orders, 0);
    const maximum = Math.max(1, ...series.map(item => Math.max(item.bookings, item.orders)));
    const monthShort = new Intl.DateTimeFormat('es-PE', { month: 'short', timeZone: 'UTC' });
    const historyLabel = key => period === 'day' ? hour(key) :
      period === 'year' ? monthShort.format(new Date(key + 'T12:00:00Z')) : key.slice(8, 10) + '/' + key.slice(5, 7);
    const values = series.map(({ key, bookings, orders }) => `<li>
      <div class="chart-columns" aria-hidden="true" title="${encode(historyLabel(key))} · ${bookings} reservas · ${orders} pedidos">
        <span class="chart-bookings" style="--percent:${100 * bookings / maximum}%"></span>
        <span class="chart-orders" style="--percent:${100 * orders / maximum}%"></span>
      </div>
      <span class="chart-interval">${encode(historyLabel(key))}</span>
      <span class="visually-hidden">${bookings} reservas y ${orders} pedidos</span></li>`).join('');
    const planRows = Object.entries(planCounts).sort((a, b) => b[1] - a[1]).map(([plan, count]) => [domain.plans[plan].name, count]);
    const people = visits.map(({ hour: h, people }) => [hour(h), people]).sort((a, b) => b[1] - a[1]);
    function ranking(items, unit) {
      const max = Math.max(1, ...items.map(item => item[1]));
      return '<ul class="chart-ranking">' + items.map(([label, n]) => `<li>
        <span>${encode(label)}</span><strong>${n} ${unit}</strong>
        <span class="rank-meter" aria-hidden="true"><span style="--percent:${100 * n / max}%"></span></span>
      </li>`).join('') + '</ul>';
    }
    return heading + selector + stats([[bookings, 'Reservas registradas'], [orders, 'Pedidos de confitería']]) +
      `<section class="dashboard-summary" aria-labelledby="activity-title"><h4 id="activity-title">Reservas y pedidos registrados</h4>
        <p>Cuenta la fecha de registro e incluye los que luego se anularon.</p>
        <p class="chart-key"><span>Reservas</span><span>Pedidos</span></p>
        <div class="chart-scroll" tabindex="0" aria-label="Gráfico de reservas y pedidos"><ol class="chart-series">${values}</ol></div>
      </section><div class="dashboard-summaries">
        <section class="dashboard-summary"><h4>Planes con más pagos</h4><p>${report.demo ? 'Incluye los pagos simulados de la demo.' : 'Turnos confirmados con cobro registrado.'}</p>
          ${ranking(planRows, 'pagos')}</section>
        <section class="dashboard-summary"><h4>Horarios con más afluencia</h4>
          <p>Jugadores registrados por hora de inicio de turnos que ya empezaron. Estimación basada en las reservas.</p>
          ${ranking(people, 'jugadores')}</section>
      </div>`;
  }

  function boxMap(occupancy = true) {
    return `<section class="live-box-map kitchen-box-map" aria-labelledby="live-box-heading">
      <div class="live-box-heading">
        <h4 id="live-box-heading">${occupancy ? 'Mapa de boxes ahora' : 'Pedidos por box'}</h4>
        ${occupancy ? '<div class="live-box-legend"><span class="free">Libre</span><span class="occupied">Ocupado</span><span class="closed">Sin servicio</span></div>' : ''}
      </div>
      <p>Selecciona un box para consultar sus pedidos y sus estados.</p>
      ${occupancy ? '' : '<p class="dashboard-empty" id="box-map-empty" hidden>No hay pedidos vinculados a boxes para mostrar.</p>'}
      <div class="kitchen-map-layout">
        <div id="live-boxes" ${occupancy ? 'data-occupancy' : ''}>${boxFloor(box => `
          <button type="button" class="live-box kitchen-map-box" data-do="kitchen-box" data-id="${encode(box)}"
            aria-pressed="false" aria-controls="kitchen-box-orders">
            ${boxTile(box)}${occupancy ? '<span data-box-state></span><small data-box-time></small>' : ''}
            <span data-box-count></span><small data-box-orders-state hidden></small>
          </button>`)}</div>
        <section id="kitchen-box-orders" class="kitchen-box-orders" aria-labelledby="kitchen-box-orders-heading" aria-live="polite"></section>
      </div>
      <p class="micro" id="live-box-connection" role="status"></p>
    </section>`;
  }

  function saveBoxStatus(result) {
    if (!result || (liveBoxes && result.serverTime < liveBoxes.serverTime)) return;
    liveBoxes = result;
    boxStatusAt = performance.now();
    boxOffline = false;
  }

  function paintBoxes() {
    const grid = document.getElementById('live-boxes');
    if (!grid || panelPage.hidden) return;
    const connection = document.getElementById('live-box-connection');
    const note = boxOffline ? 'Sin conexión. Se muestra la última información consultada.'
      : !liveBoxes ? 'Consultando los boxes…' : '';
    if (connection.textContent !== note) connection.textContent = note;
    if (!liveBoxes || !grid.hasAttribute('data-occupancy')) return;
    const now = liveBoxes.serverTime + performance.now() - boxStatusAt;
    for (const cell of grid.querySelectorAll('.kitchen-map-box')) {
      const turn = liveBoxes.turns.find(item => item.box === cell.dataset.id && item.startAt <= now && item.endAt > now);
      const enabled = liveBoxes.enabled?.includes(cell.dataset.id);
      let details = enabled ? 'Disponible ahora' : liveBoxes.dayPublished ? 'Fuera de servicio hoy' : 'Aún sin publicar';
      if (turn) {
        if (now < turn.countdownAt) {
          const clock = domain.limaClock(new Date(turn.countdownAt));
          details = 'La cuenta empieza a las ' + String(Math.floor(clock.minutes / 60)).padStart(2, '0')
            + ':' + String(clock.minutes % 60).padStart(2, '0');
        } else {
          const seconds = Math.ceil((turn.endAt - now) / 1000);
          const part = value => String(value).padStart(2, '0');
          details = 'Tiempo restante · ' + part(Math.floor(seconds / 3600))
            + ':' + part(Math.floor(seconds / 60) % 60) + ':' + part(seconds % 60);
        }
      }
      cell.classList.toggle('occupied', Boolean(turn));
      cell.classList.toggle('free', !turn && enabled);
      cell.classList.toggle('closed', !turn && !enabled);
      const state = cell.querySelector('[data-box-state]');
      const time = cell.querySelector('[data-box-time]');
      const label = turn ? 'Ocupado' : enabled ? 'Libre' : 'Sin servicio';
      if (state.textContent !== label) state.textContent = label;
      if (time.textContent !== details) time.textContent = details;
    }
  }

  async function pollBoxes() {
    if (boxPolling || panelPage.hidden || !document.getElementById('live-boxes')) return;
    const userId = session.user?.id;
    boxPolling = true;
    try {
      const result = await api.send('box-status');
      if (session.user?.id === userId) saveBoxStatus(result);
    } catch {
      if (session.user?.id === userId) boxOffline = true;
    } finally {
      boxPolling = false;
      paintBoxes();
      paintBoxOrders();
    }
  }

  async function freeBoxesFor(f) {
    const { date, plan, hours, start, players } = f;
    const slots = await api.send('availability', { date, plan, hours, start, players });
    return slots.find(slot => slot.start === start) || { boxes: [], enabled: [] };
  }

  function setFreeBoxes(f, { boxes, enabled }) {
    f.availableBoxes = boxes;
    f.enabledBoxes = enabled;
    if (!boxes.includes(f.box)) f.box = '';
  }

  async function pollSlot() {
    const f = active;
    if (!f || !usesBoxPicker(f) || f.step !== 1 || f.availableBoxes == null || busy || slotPolling || panelPage.hidden) return;
    const key = slotKey(f);
    const stillShowing = () => active === f && f.step === 1 && f.availableBoxes != null &&
      !panelPage.hidden && !busy && key === slotKey(f);
    slotPolling = true;
    try {
      const slot = await freeBoxesFor(f);
      if (!stillShowing()) return;
      if (f.availableBoxes.join('|') === slot.boxes.join('|') && f.enabledBoxes.join('|') === slot.enabled.join('|')) {
        if (slot.boxes.length) document.getElementById('slot-map-status').textContent = '';
        return;
      }
      const focused = document.activeElement;
      const form = mount.querySelector('[data-form="schedule"]');
      const focusInMap = focused.closest('.slot-map, #slot-next');
      const hadBox = Boolean(f.box);
      setFreeBoxes(f, slot);
      render();
      if (form.contains(focused)) {
        const replacement = Array.from(mount.querySelector('[data-form="schedule"]').elements)
          .find(element => !element.disabled && element.name === focused.name &&
            (element.name !== 'box' && element.type !== 'submit' || element.value === focused.value));
        const target = replacement || (focusInMap && document.getElementById('slot-map-heading'));
        target?.focus?.({ preventScroll: true });
      }
      if (hadBox && !f.box) document.getElementById('slot-map-status').textContent =
        'El box seleccionado quedó ocupado. Revisa los disponibles o cambia la hora.';
    } catch (error) {
      if (!stillShowing()) return;
      if (['SLOT_PAST', 'DAY_NOT_PUBLISHED', 'DAY_CLOSED'].includes(error.code)) {
        f.availableBoxes = null;
        if (error.code === 'SLOT_PAST') {
          f.start = '';
          if (f.date < domain.limaClock().date) f.date = domain.limaClock().date;
        }
        f.box = '';
        render();
        mount.querySelector('[name="start"]')?.focus({ preventScroll: true });
        status(error.message, true);
      } else document.getElementById('slot-map-status').textContent =
        'No se pudo actualizar la disponibilidad. Vuelve a consultar.';
    } finally {
      slotPolling = false;
    }
  }

  function paintBoxOrders() {
    const details = document.getElementById('kitchen-box-orders');
    if (!details) return;
    const byBox = new Map(domain.boxes.map(box => [box, []]));
    for (const order of liveBoxes?.orders || []) byBox.get(order.place.box)?.push(order);
    const empty = document.getElementById('box-map-empty');
    if (empty) {
      const noOrders = ![...byBox.values()].some(orders => orders.length);
      empty.hidden = !liveBoxes || !noOrders;
    }
    const selected = kitchenBox || domain.boxes.find(box => byBox.get(box).some(isOpenOrder)) ||
      domain.boxes.find(box => byBox.get(box).length) || domain.boxes[0];
    const selectedOrders = byBox.get(selected);
    const grid = document.getElementById('live-boxes');
    for (const cell of grid.querySelectorAll('.kitchen-map-box')) {
      const orders = byBox.get(cell.dataset.id);
      const pending = orders.filter(isOpenOrder).length;
      const count = cell.querySelector('[data-box-count]');
      const overview = cell.querySelector('[data-box-orders-state]');
      const state = pending ? pending + (pending === 1 ? ' pendiente' : ' pendientes') :
        orders.length ? orders.length + (orders.length === 1 ? ' pedido' : ' pedidos') : 'Sin pedidos';
      const states = [...new Set(orders.map(order => phaseNames[order.status]))].join(' · ');
      cell.classList.toggle('has-orders', pending > 0);
      cell.setAttribute('aria-pressed', String(cell.dataset.id === selected));
      if (count.textContent !== state) count.textContent = state;
      if (overview.textContent !== states) overview.textContent = states;
      overview.hidden = !states;
    }
    const content = `<h5 id="kitchen-box-orders-heading">${encode(boxLabel(selected))}</h5>
      ${selectedOrders.length ? selectedOrders.map(order => `<article class="box-order-ticket">
        <header><strong>Pedido ${encode(order.code)}</strong>${badge(order.status, phaseNames[order.status])}</header>
        <p class="micro">${dateText(order.place.date)} · ${hour(order.place.start)} · ${encode(order.place.code)}</p>
        ${orderLines(order)}
      </article>`).join('') : '<p>Este box no tiene pedidos en el mapa.</p>'}`;
    if (details.dataset.rendered !== content) {
      details.innerHTML = content;
      details.dataset.rendered = content;
    }
  }

  function kitchenDashboard() {
    const orders = [...dashboard.orders].sort(byNewest);
    const pending = orders.filter(isOpenOrder);
    const history = orders.filter(order => !isOpenOrder(order));

    return dashboardHeader('Bandeja de confitería', 'Registra, prepara y entrega pedidos.',
      button('register-order', 'Registrar pedido', '')) +
      '<div class="dashboard-queue">' + kitchenStages.map(([status, title, empty]) => {
        const items = pending.filter(order => order.status === status);
        return `<section class="dashboard-lane" aria-labelledby="lane-${status}">
          <h4 id="lane-${status}">${title}<span>${items.length}</span></h4>
          ${records(items, orderCard, empty)}
        </section>`;
      }).join('') + '</div>' +
      `<details class="dashboard-history">
        <summary>Historial de confitería · ${history.length}</summary>
        ${history.length ? '<div class="portal-actions">' + button('print-orders', 'Imprimir historial') + '</div>' : ''}
        ${records(history, orderCard, 'Todavía no hay pedidos entregados ni anulados.')}
      </details>`;
  }

  function printOrderHistory() {
    if (!['admin', 'kitchen'].includes(session.user?.role)) return;
    const orders = dashboard.orders.filter(order => !isOpenOrder(order)).sort(byNewest);
    if (!orders.length) return;
    document.querySelector('.order-history-print')?.remove();
    const report = document.createElement('section');
    report.className = 'order-history-print';
    const rows = orders.map(order => {
      const lines = order.lines.map(orderLineText).join(', ');
      const date = new Date(order.created).toLocaleString('es-PE', {
        dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima',
      });
      return '<tr>' + [order.code, date, customerLabel(order.customer), order.place?.box || 'Mostrador',
        lines, phaseNames[order.status], money(order.amount)].map(value => '<td>' + encode(value) + '</td>').join('') + '</tr>';
    }).join('');
    report.innerHTML = `<h1>CyberBox · Historial de confitería</h1><p>${orders.length} pedidos entregados o anulados · Hora de Lima</p>
      <table><thead><tr><th>Pedido</th><th>Fecha del pedido</th><th>Cliente</th><th>Entrega</th><th>Productos</th>
      <th>Estado</th><th>Importe</th></tr></thead><tbody>${rows}</tbody></table>`;
    document.body.append(report);
    document.body.classList.add('printing-order-history');
    const clearReport = () => {
      report.remove();
      if (!document.querySelector('.order-history-print')) document.body.classList.remove('printing-order-history');
    };
    window.addEventListener('afterprint', clearReport, { once: true });
    try {
      window.print();
    } catch (error) {
      window.removeEventListener('afterprint', clearReport);
      clearReport();
      throw error;
    }
  }

  function nextVisit(bookings) {
    const clock = domain.limaClock();
    return bookings.find(booking => booking.status === 'confirmed' && (booking.date > clock.date ||
      (booking.date === clock.date && (booking.start + booking.hours) * 60 > clock.minutes)));
  }

  function clientOverview(bookings, orders) {
    const upcoming = nextVisit(bookings);
    const openOrders = orders.filter(isOpenOrder).length;
    const linkedOrders = new Map(bookings.map(booking => [booking.id, []]));
    const counterOrders = [];
    for (const order of orders) (linkedOrders.get(order.bookingId) ?? counterOrders).push(order);

    return `<section class="dashboard-visit" aria-labelledby="next-visit-heading">
        <p class="dashboard-label" id="next-visit-heading">Tu próxima partida</p>
        ${upcoming ? `<h5>${upcoming.box} · ${dateText(upcoming.date)}</h5>
          <p>${hour(upcoming.start)}–${hour(upcoming.start + upcoming.hours)} · ${upcoming.players} jugadores</p>
          ${badge(upcoming.payment.status, paymentNames[upcoming.payment.status])}` :
          '<p>Todavía no tienes un turno próximo. Usa «Nueva reserva» para elegir fecha y box.</p>'}
        <p>${openOrders === 1 ? '1 pedido en curso' : openOrders + ' pedidos en curso'}</p>
      </section>
      ${bookings.map(booking => {
        const ordersForBooking = linkedOrders.get(booking.id);
        return `<div class="dashboard-reservation">
          ${bookingCard(booking)}
          ${ordersForBooking.length ? '<h5>Confitería de esta reserva</h5>' + records(ordersForBooking, orderCard, '') : ''}
        </div>`;
      }).join('')}
      ${counterOrders.length ? '<div class="dashboard-reservation"><h5>Pedidos sin reserva</h5>' +
        records(counterOrders, orderCard, '') + '</div>' : ''}`;
  }

  const clientTabs = [['general', 'General'], ['bookings', 'Reservas'], ['orders', 'Confitería']];

  function clientPlanGuide() {
    return `<section class="client-plans" aria-labelledby="client-plans-title">
      <div class="client-plans-intro">
        ${planMascot}
        <div><h4 id="client-plans-title">¿Qué plan le conviene a tu grupo?</h4>
          <p>Todos incluyen un box privado con PS5, mandos, pantalla, asientos cómodos y aire acondicionado. Elige Duo (hasta 2), Squad (hasta 4) o Party (hasta 6) según tu grupo. La tarifa es por box e incluye IGV.</p></div>
      </div><div class="client-plan-grid">${Object.entries(domain.plans).map(([key, plan]) => {
        const pack = key === 'pack';
        const end = hour(domain.lastStart(key, 0));
        return `<article>
          <h5>${plan.name}</h5>
          <strong>${money(plan.fixed || plan.hourly)} ${pack ? 'por 3 horas' : 'por hora'}</strong>
          <p>${key === 'valle' ? 'Lunes a jueves' : 'Todos los días con servicio'} · ${hour(domain.opensAt)}–${end}</p>
          <p>${pack ? '3 horas seguidas. Último inicio a las ' + hour(domain.lastStart(key, 3)) + '.' : 'Elige entre 1 y 3 horas dentro de esta franja.'}</p>
          ${button('booking-plan', 'Elegir ' + plan.name, 'outline', key)}
        </article>`;
      }).join('')}</div>
    </section>`;
  }

  function clientDashboard() {
    const bookings = [...dashboard.bookings].sort(byTurn);
    const orders = [...dashboard.orders].sort(byNewest);
    const title = clientTabs.find(([id]) => id === tab)?.[1] || 'General';
    const description = tab === 'bookings' ? 'Consulta el box y el horario de cada reserva.'
      : tab === 'orders' ? 'Revisa los productos y el estado de tus pedidos.' : 'Organiza tu próxima partida y consulta tus pedidos.';
    const content = tab === 'bookings' ? records(bookings, booking => bookingCard(booking, true),
      'Tus turnos aparecerán aquí después de confirmar una reserva.') : tab === 'orders'
      ? records(orders, orderCard, 'Todavía no tienes pedidos de confitería.') : clientOverview(bookings, orders);

    const actions = (tab === 'orders' ? '' : button('booking', 'Nueva reserva', '')) +
      (tab === 'bookings' ? '' : button('order', 'Pedir snacks', tab === 'orders' ? '' : 'outline'));
    return dashboardHeader('Mi CyberBox', description, actions) +
      (needsProfile() ? '<div class="portal-note">Completa tu primer nombre, primer apellido y celular para reservar o pedir.'
        + button('profile', 'Completar datos') + '</div>' : '') +
      dashboardTabs(clientTabs, 'Mi actividad') +
      (tab === 'general' ? clientPlanGuide() : '') +
      `<div class="dashboard-client">
        <section class="dashboard-activity" aria-labelledby="client-records-heading">
          <h4 id="client-records-heading" tabindex="-1">${title}</h4>
          ${content}
        </section>
        <div id="client-assistant"></div>
      </div>`;
  }

  function verificationPanel() {
    const labels = {
      active: 'Reserva válida · En horario',
      upcoming: 'Reserva válida · Próximo turno',
      ended: 'Turno finalizado',
      cancelled: 'Reserva anulada',
      unpaid: 'Pago pendiente de confirmación',
    };
    return dashboardHeader('Verificar QR de reserva', 'Escanea el QR del comprobante o pega el código que aparece en el PDF.') +
      `<div class="qr-scanner">
        <div class="portal-actions">
          ${button('open-camera', 'Abrir cámara', '')}
          <button type="button" id="qr-stop" class="btn small outline" data-do="close-camera" hidden>Detener cámara</button>
        </div>
        <video class="qr-video" id="qr-video" muted playsinline hidden></video>
        <label class="field"><span>O selecciona una imagen del QR</span><input id="qr-image" type="file" accept="image/*"></label>
        <form class="portal-form" data-form="verify-qr">
          ${field('Código de reserva', '<input name="code" maxlength="86" autocomplete="off" placeholder="CBX:…" required>')}
          ${submit('Verificar reserva')}
        </form>
      </div>` +
      (qrResult ? `<article class="portal-record qr-result">
        <div class="portal-record-head"><h4>${encode(boxLabel(qrResult.box))} · ${encode(qrResult.code)}</h4>
          ${badge(qrResult.valid ? 'confirmed' : 'cancelled', labels[qrResult.status])}</div>
        <p>${dateText(qrResult.date)} · ${hour(qrResult.start)}–${hour(qrResult.start + qrResult.hours)}</p>
        <p>${encode(customerLabel(qrResult.customer))}</p>
        ${qrResult.needsRelocation ? '<p class="portal-note">Reserva del plano anterior. Confirma el nuevo box con Recepción.</p>' : ''}
        ${badge(qrResult.payment.status, paymentNames[qrResult.payment.status])}
      </article>` : '');
  }

  function stopQrCamera() {
    if (!scanner) return;
    const { timer, stream, video } = scanner;
    scanner = null;
    clearInterval(timer);
    stream.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    const stop = document.getElementById('qr-stop');
    if (stop) stop.hidden = true;
  }

  async function startQrCamera() {
    const video = document.getElementById('qr-video');
    if (!video || scanner || cameraOpening) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('La cámara requiere HTTPS o localhost. Puedes seleccionar una imagen o pegar el código.');
    }
    cameraOpening = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!video.isConnected || panelPage.hidden || document.hidden) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (!video.isConnected || panelPage.hidden || document.hidden) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      document.getElementById('qr-stop').hidden = false;
      const canvas = document.createElement('canvas');
      const timer = setInterval(() => {
        try {
          const code = window.CyberReceipts.decodeFrame(video, canvas);
          if (!/^CBX:/i.test(code)) return;
          stopQrCamera();
          const form = mount.querySelector('[data-form="verify-qr"]');
          if (!form) return;
          form.elements.code.value = code;
          form.requestSubmit();
        } catch {
          stopQrCamera();
          status('No se pudo leer la cámara. Puedes seleccionar una imagen o pegar el código.', true);
        }
      }, 170);
      scanner = { timer, stream, video };
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      video.hidden = true;
      throw new Error('No se pudo abrir la cámara. Puedes seleccionar una imagen o pegar el código.');
    } finally {
      cameraOpening = false;
    }
  }

  function dashboardContent() {
    const { role } = session.user;
    if (role === 'client') return clientDashboard();
    if (role === 'kitchen') return dashboardTabs([['box-map', 'Mapa de boxes'], ['inventory', 'Inventario'], ['orders', 'Pedidos']], 'Confitería') +
      (tab === 'inventory' ? inventoryDashboard() : tab === 'orders' ? kitchenDashboard() :
        dashboardHeader('Mapa de boxes', 'Consulta los pedidos vinculados a cada turno.',
          button('register-order', 'Registrar pedido', '')) + boxMap(false));
    if (role === 'reception') return dashboardTabs([['bookings', 'Cronograma'], ['box-day', 'Disponibilidad'], ['verify-qr', 'Verificar QR']], 'Recepción') +
      (tab === 'verify-qr' ? verificationPanel() : tab === 'box-day' ? dailyBoxes(active) : receptionDashboard());

    const views = [['overview', 'Resumen'], ['bookings', 'Recepción'], ['box-day', 'Disponibilidad'], ['orders', 'Confitería'],
      ['inventory', 'Inventario'], ['verify-qr', 'Verificar QR'], ['statistics', 'Estadísticas'], ['complaint-inbox', 'Reclamaciones']];
    const pages = {
      bookings: receptionDashboard, 'box-day': () => dailyBoxes(active), orders: kitchenDashboard, inventory: inventoryDashboard,
      'verify-qr': verificationPanel, statistics: statisticsDashboard, 'complaint-inbox': complaintsDashboard,
    };
    const content = (pages[tab] || adminDashboard)();
    return dashboardTabs(views, 'Áreas de administración') + content;
  }

  function complaintsDashboard() {
    const copyLabels = { pending: 'Copia por enviar', sent: 'Copia enviada', failed: 'Falló el envío de la copia', none: 'Sin copia por correo solicitada' };
    const today = domain.limaClock().date;
    return dashboardHeader('Libro de Reclamaciones', 'Atiende cada solicitud por el medio elegido y registra la respuesta enviada.',
      button('reload-complaints', 'Actualizar')) +
      records(complaints, sheet => `<details class="portal-record">
        <summary><strong>Hoja N.° ${sheet.number} · ${encode(sheet.kind)} · ${dateText(sheet.date)}</strong>
          <span class="portal-badge">${sheet.reply ? 'Respondida' : 'Por responder'}</span></summary>
        ${window.CyberComplaints.sheetMarkup(sheet)}
        <p class="micro">${copyLabels[sheet.copyStatus]}</p>
        ${sheet.reply ? '' : `<form class="portal-form" data-form="complaint-reply">
          <input type="hidden" name="number" value="${sheet.number}">
          ${field('Fecha de envío', '<input name="date" type="date" value="' + today + '" min="' + sheet.date + '" max="' + today + '" required>')}
          ${field('Respuesta enviada', '<textarea name="text" rows="3" maxlength="2400" required></textarea>')}
          ${submit('Registrar respuesta enviada')}
        </form>`}
      </details>`, 'Todavía no hay hojas registradas.');
  }

  function panelContent() {
    const role = session.user.role;
    let content = !active || active.kind === 'box-day' ? dashboardContent() : '';
    if (active?.kind === 'booking') content = bookingFlow(active);
    if (active?.kind === 'order') content = orderFlow(active);
    if (active?.kind === 'move') content = scheduleForm(active);
    if (active?.kind === 'profile') content = profileForm();
    if (active?.kind === 'product') content = productForm();
    if (active?.kind === 'restock') content = stockForm(active.id);
    if (active?.kind === 'booking-documents') {
      const { booking } = active;
      content = `<h3 tabindex="-1">Documentos de la reserva ${encode(booking.code)}</h3>
        <p>${encode(booking.box)} · ${dateText(booking.date)} · ${money(booking.amount)} · ${paymentNames[booking.payment.status]}</p>
        ${bookingDownloads(booking)}<p class="micro">Presenta el QR del comprobante en Recepción para verificar tu ingreso.</p>
        ${button('close', 'Volver al panel')}`;
    }
    if (active?.kind === 'order-document') {
      const { order } = active;
      content = `<h3 tabindex="-1">Comprobante del pedido ${encode(order.code)}</h3>
        <p>${money(order.amount)} · ${paymentNames[order.payment.status]}</p>
        <div class="portal-actions">${button('receipt-order', 'Descargar comprobante de pago (PDF)', '', order.id)}
          ${button('close', 'Volver al panel')}</div>`;
    }
    if (active?.kind === 'remove-product') {
      content = `<h3 tabindex="-1">¿Eliminar ${encode(active.label)}?</h3>
        <p>El producto se retirará del inventario y dejará de aparecer en el menú. Los pedidos que ya lo incluyen se conservan.</p>
        <div class="portal-actions">${button('close', 'Conservar producto')}${button('remove-product', 'Confirmar eliminación', 'danger', active.id)}</div>`;
    }
    if (active?.kind === 'payment') {
      const isBooking = active.action === 'payment-booking';
      const item = (isBooking ? dashboard.bookings : dashboard.orders).find(record => record.id === active.id);
      content = `<h3 tabindex="-1">Registrar cobro de ${item.code}</h3>
        <p>Importe a registrar · <strong>${money(item.amount)}</strong></p>
        <p>Confirma después de recibir el pago en recepción.</p>
        <div class="portal-actions">${button('close', 'Volver')}${button(active.action, 'Confirmar cobro', '', item.id)}</div>`;
    }
    if (active?.kind === 'cancel') {
      const booking = dashboard.bookings.find(b => b.id === active.id);
      content = `<h3 tabindex="-1">Anular turno ${booking.code}</h3>
        <p>El box vuelve al cronograma y los pedidos vinculados que todavía no se entregaron quedan anulados. Los cobros ya registrados se conservan para revisión.</p>
        <div class="portal-actions">${button('close', 'Conservar turno')}${button('cancel', 'Confirmar anulación', 'danger', booking.id)}</div>`;
    }
    return `<div class="portal-account"><div><strong>${encode(session.user.name)}</strong>
      <span>${roleNames[role]}${session.user.customerId ? ' · ' + encode(session.user.customerId) : ''}</span></div>${button('logout', 'Cerrar sesión')}</div>
      ${session.mode === 'demo-local' ? '<p class="portal-note">Demo local · Cambia de cuenta en este navegador para probar el otro perfil.</p>' : ''}
      ${content}`;
  }

  function setHash(hash, replace = false) {
    if (location.hash === hash) return;
    if (replace) location.replace(hash);
    else location.hash = hash;
  }

  function authRoute() {
    const [path, params] = location.hash.split('?', 2);
    if (!['#iniciar-sesion', '#crear-cuenta'].includes(path)) return null;
    return { mode: path === '#crear-cuenta' ? 'register' : 'login', params: new URLSearchParams(params) };
  }

  function syncAuthRoute() {
    const route = authRoute();
    if (!route || session.user || mode === 'verify') return;
    mode = route.mode;
    const plan = route.params.get('plan');
    if (Object.hasOwn(domain.plans, plan)) pendingPlan = plan;
  }

  function updatePage(focus = false) {
    const user = session.user;
    const route = authRoute();
    const redirect = sessionReady && ((!user && location.hash === '#panel') || (user && Boolean(route)));
    if (redirect) setHash(user ? '#panel' : '#iniciar-sesion', true);
    const authVisible = !user && Boolean(authRoute());
    const panelVisible = authVisible || (location.hash === '#panel' && (!sessionReady || Boolean(user)));
    const changed = panelPage.hidden === panelVisible;
    site.hidden = panelVisible;
    panelPage.hidden = !panelVisible;
    panelPage.classList.toggle('auth-page', authVisible);
    resumePanel.hidden = !user;
    accountEntry.hidden = Boolean(user);
    signInHost.hidden = true;
    const destination = panelVisible || user ? panelHost : signInHost;
    if (mount.parentElement !== destination) destination.append(mount);
    accountLinks.forEach(link => {
      link.href = user ? '#panel' : '#iniciar-sesion';
      link.target = user ? '_self' : '_blank';
      link.rel = user ? '' : 'noopener';
    });
    planLinks.forEach(link => {
      link.href = user ? '#panel' : '#iniciar-sesion?plan=' + encodeURIComponent(link.dataset.plan);
      link.target = user ? '_self' : '_blank';
      link.rel = user ? '' : 'noopener';
    });
    skip.href = panelVisible ? '#panel' : '#contenido';
    const title = user?.role === 'client' ? 'Mi CyberBox' : roleNames[user?.role] || 'Mi cuenta';
    document.title = panelVisible ? title + ' · CyberBox' : siteTitle;
    if (focus && (changed || redirect)) {
      const target = panelVisible ? panelHost : document.getElementById(location.hash.slice(1)) || site;
      target.tabIndex = -1;
      target.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      target.focus({ preventScroll: true });
    }
  }

  function updateAssistant() {
    const client = session.user?.role === 'client';
    const booking = client && nextVisit([...dashboard.bookings].sort(byTurn));
    const order = client && [...dashboard.orders].sort(byNewest)[0];
    document.dispatchEvent(new CustomEvent('cyberbox:portal-render', {
      detail: {
        id: session.user?.id,
        role: session.user?.role,
        ai: Boolean(session.assistantAI),
        catalog: client ? dashboard.products : null,
        nextBooking: booking ? {
          text: booking.box + ' · ' + dateText(booking.date) + ' · ' + hour(booking.start) + '–' + hour(booking.start + booking.hours),
          payment: paymentNames[booking.payment.status],
        } : null,
        lastOrder: order ? { code: order.code, status: phaseNames[order.status] } : null,
      },
    }));
  }

  window.addEventListener('hashchange', () => {
    const route = authRoute();
    if (route && !session.user && mode !== 'verify' && mode !== route.mode) {
      syncAuthRoute();
      return render(true);
    }
    updatePage(true);
    if (panelPage.hidden) stopQrCamera();
    updateAssistant();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopQrCamera();
    else syncDashboard();
  });
  document.addEventListener('cyberbox:data-changed', syncDashboard);
  window.addEventListener('pagehide', stopQrCamera);
  skip.addEventListener('click', event => {
    if (panelPage.hidden) return;
    event.preventDefault();
    panelHost.focus();
  });

  function render(focus = false) {
    stopQrCamera();
    updatePage(focus);
    const historyWasOpen = mount.querySelector('.dashboard-history')?.open;
    const focusedAction = mount.contains(document.activeElement) ? document.activeElement.dataset : {};
    mount.innerHTML = '<p class="portal-status status mascot-status" role="status" id="portal-status"></p>' +
      (session.user ? panelContent() : loginContent());
    updateAssistant();
    paintBoxes();
    paintBoxOrders();
    void pollBoxes();
    const history = mount.querySelector('.dashboard-history');
    if (history && historyWasOpen) history.open = true;
    if (notice) status(notice, false, noticeMood);
    if (focus) {
      const heading = mount.querySelector('h3[tabindex]') || mount.querySelector('.portal-intro h3, .portal-account strong');
      heading?.setAttribute('tabindex', '-1');
      heading?.focus({ preventScroll: true });
    } else if (focusedAction.do) [...mount.querySelectorAll('[data-do]')]
      .find(control => control.dataset.do === focusedAction.do && control.dataset.id === focusedAction.id)?.focus({ preventScroll: true });
  }

  async function refresh() {
    const requestedSession = session;
    const { boxStatus, ...view } = await api.send('view');
    if (session !== requestedSession) return;
    dashboard = view;
    if (view.user) session.user = view.user;
    saveBoxStatus(boxStatus);
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    mount.setAttribute('aria-busy', 'true');
    notice = '';
    noticeMood = '';
    status('');
    try {
      await operation();
    } catch (error) {
      if (error.status === 401 && session.user) {
        session = await api.send('session').catch(() => ({ user: null, accounts: [] }));
        active = null;
        render(true);
      }
      if (error.code === 'STOCK_UNAVAILABLE' && ['booking', 'order'].includes(active?.kind)) {
        await refresh().catch(() => {});
        active.items = fitStock(active.items);
        active.step = active.kind === 'booking' ? 3 : 1;
        render(true);
      } else if (error.code === 'ORDER_BOOKING_UNAVAILABLE' && active?.kind === 'order') {
        await refresh().catch(() => {});
        active.items = fitStock(active.items);
        active.bookingId = '';
        active.step = 1;
        render(true);
      } else if (['SLOT_PAST', 'SLOT_UNAVAILABLE', 'DAY_NOT_PUBLISHED', 'DAY_CLOSED'].includes(error.code) && ['booking', 'move'].includes(active?.kind)) {
        active.step = 1;
        active.slots = null;
        active.slot = '';
        active.availableBoxes = null;
        active.box = '';
        if (error.code === 'SLOT_PAST') active.start = '';
        if (active.date < domain.limaClock().date) active.date = domain.limaClock().date;
        render(true);
      }
      status(error.message || 'No se pudo completar la acción. Inténtalo de nuevo.', true);
      document.getElementById('portal-status')?.scrollIntoView?.({ block: 'nearest' });
    } finally {
      busy = false;
      mount.removeAttribute('aria-busy');
    }
  }

  function openBooking(plan = pendingPlan) {
    setHash('#panel');
    active = needsProfile() ? { kind: 'profile' } : {
      kind: 'booking', step: 1, requestId: requestId(), date: domain.limaClock().date,
      plan, hours: plan === 'pack' ? 3 : 1, players: 4, email: '',
      slots: null, start: '', box: '', availableBoxes: null, attendees: [], items: {}, method: 'onsite',
    };
    render(true);
  }

  async function switchSession(nextSession) {
    session = nextSession;
    verification = null;
    qrResult = null;
    liveBoxes = null;
    boxOffline = false;
    active = null;
    mode = 'login';
    tab = defaultTab();
    filterDate = '';
    report = null;
    complaints = [];
    kitchenBox = '';
    if (session.user) {
      await refresh();
      setHash('#panel');
    } else setHash('#iniciar-sesion', true);
    render(true);
  }

  function readSchedule(form) {
    const f = active;
    const data = new FormData(form);
    f.date = String(data.get('date'));
    if (f.kind === 'booking') {
      f.plan = String(data.get('plan'));
      f.hours = f.plan === 'pack' ? 3 : Number(data.get('hours'));
      f.players = Number(data.get('players'));
      if (editor()) f.email = String(data.get('email')).trim();
    }
    if (data.has('start')) f.start = data.get('start') ? Number(data.get('start')) : '';
    if (data.has('slot')) f.slot = String(data.get('slot'));
  }

  function readItems(form) {
    const data = new FormData(form);
    return Object.fromEntries(dashboard.products.map(item => [item.id, Number(data.get(item.id))]));
  }

  mount.addEventListener('change', event => {
    if (event.target.id === 'qr-image') {
      const file = event.target.files[0];
      if (!file) return;
      stopQrCamera();
      run(async () => {
        qrResult = null;
        try {
          const code = await window.CyberReceipts.readImage(file);
          if (!code) throw new Error('No se encontró un QR. Prueba con otra imagen o pega el código del PDF.');
          qrResult = await api.send('verify-qr', { code });
        } catch (error) {
          render();
          throw error;
        }
        render(true);
      });
      return;
    }
    const form = event.target.form;
    if (form?.dataset.form === 'box-day' && active?.kind === 'box-day') {
      const submit = mount.querySelector('[data-form="publish-boxes"] [type="submit"]');
      submit.disabled = form.elements.date.value !== active.date;
    }
    if (form?.dataset.form === 'schedule' && event.target.name === 'box') {
      active.box = event.target.value;
      document.getElementById('slot-next').disabled = false;
    }
    if (form?.dataset.form === 'schedule' && ['date', 'plan', 'hours', 'start', 'players'].includes(event.target.name)) {
      readSchedule(form);
      active.slots = null;
      active.slot = '';
      active.availableBoxes = null;
      active.box = '';
      render();
      mount.querySelector('[name="' + event.target.name + '"]')?.focus({ preventScroll: true });
    }
    if (['snacks', 'order-items'].includes(form?.dataset.form)) {
      const total = document.getElementById('portal-food-subtotal');
      try { total.textContent = 'Subtotal de snacks · ' + money(domain.foodTotal(currentBasket(readItems(form)))); } catch {}
    }
  });

  mount.addEventListener('invalid', event => {
    const control = event.target;
    if (!control.form?.dataset.form) return;
    const first = [...control.form.elements].find(field => field.willValidate && !field.validity.valid);
    if (control !== first) return;
    let message = 'Revisa los campos señalados y vuelve a intentarlo.';
    if (control.type === 'email') message = 'Escribe un correo electrónico válido.';
    if (control.type === 'checkbox') message = 'Revisa el resumen y marca la casilla para continuar.';
    if (control.type === 'number') message = 'Revisa que la cantidad esté dentro del rango mostrado.';
    if (control.type === 'date') message = 'Elige una fecha válida para el turno.';
    if (control.name.startsWith('dni-')) message = 'Ingresa un DNI de 8 dígitos para cada jugador.';
    if (['dni', 'claimDni'].includes(control.name)) message = 'Ingresa un DNI de 8 dígitos.';
    status(message, true);
  }, true);

  mount.addEventListener('submit', event => {
    const form = event.target;
    const action = form.dataset.form;
    if (!action) return;
    event.preventDefault();
    const input = Object.fromEntries(new FormData(form));
    const submitter = event.submitter?.value;
    if (action === 'schedule' && active && usesBoxPicker(active) && !form.reportValidity()) return;
    run(async () => {
      if (action === 'login') return switchSession(await api.send(action, input));
      if (action === 'register') {
        ({ verification } = await api.send(action, input));
        mode = 'verify';
        return render(true);
      }
      if (action === 'verify-registration') return switchSession(await api.send(action, { id: verification.id, code: input.code }));
      if (action === 'verify-qr') {
        stopQrCamera();
        qrResult = null;
        try {
          qrResult = await api.send(action, input);
        } catch (error) {
          render();
          throw error;
        }
        return render(true);
      }
      if (action === 'profile') {
        await api.send(action, input);
        await refresh();
        active = null;
        notice = 'Datos guardados · ' + session.user.customerId;
        return render(true);
      }
      if (action === 'create-product' || action === 'restock') {
        const product = await api.send(action, { ...input, id: active.id, requestId: active.requestId });
        await refresh();
        active = null;
        notice = 'Inventario actualizado · ' + productLabel(product) + ' · ' + product.stock + ' unidades';
        return render(true);
      }
      if (action === 'filter-date') {
        if (input.date && input.date < domain.limaClock().date) throw new Error('Elige hoy o una fecha futura.');
        filterDate = input.date;
        await refresh();
        return render();
      }
      if (action === 'box-day') {
        const day = await api.send('box-day', { date: input.date });
        active = { kind: 'box-day', date: input.date, day };
        return render();
      }
      if (action === 'statistics') {
        report = await api.send(action, input);
        return render();
      }
      if (action === 'complaint-reply') {
        await api.send(action, { ...input, number: Number(input.number) });
        complaints = await api.send('complaint-inbox');
        notice = 'Respuesta registrada.';
        return render();
      }
      if (action === 'publish-boxes') {
        const boxes = new FormData(form).getAll('boxes');
        const day = await api.send(action, { date: active.date, revision: active.day.revision, boxes });
        active.day = day;
        notice = boxes.length ? 'Disponibilidad publicada · ' + boxes.length + ' boxes.' : 'Día guardado sin servicio de boxes.';
        return render();
      }
      const f = active;
      if (action === 'identify-order-customer') {
        f.counter = input;
        f.customer = await api.send(action, input);
        return render(true);
      }
      if (action === 'register-desk-customer') {
        const customer = await api.send(action, input);
        if (f.kind === 'order') {
          f.registeringCounter = false;
          f.customer = customer;
          return render(true);
        }
        f.email = customer.customerId;
        f.registeringCustomer = false;
        notice = 'Cliente listo para reservar · ' + customerLabel(customer);
        return render(true);
      }
      if (action === 'schedule') {
        readSchedule(form);
        if (usesBoxPicker(f)) {
          const key = slotKey(f);
          const selected = f.box;
          const slot = await freeBoxesFor(f);
          if (active !== f || slotKey(f) !== key) return;
          setFreeBoxes(f, slot);
          if (submitter !== 'next' || !f.box) {
            render();
            document.getElementById('slot-map-heading').focus({ preventScroll: true });
            if (submitter === 'next') throw new Error(selected
              ? 'Ese box ya está ocupado para el horario elegido. Selecciona otro box.' : 'Selecciona un box disponible.');
            return;
          }
          await refresh();
          if (active !== f || slotKey(f) !== key || f.box !== selected) return;
          f.items = fitStock(f.items);
          f.step = 2;
          return render(true);
        }
        if (submitter !== 'next') {
          const slot = form.elements.slot;
          if (slot && !slot.value) slot.required = false;
          f.slots = await api.send('availability', { date: f.date, hours: f.hours, plan: f.plan, players: f.players,
            ignoreId: f.kind === 'move' ? f.id : undefined });
          return render();
        }
        if (!f.slot) throw new Error('Selecciona una hora de inicio y un box.');
        const [start, box] = f.slot.split('|');
        f.start = Number(start);
        f.box = box;
        if (f.kind === 'move') {
          const booking = await api.send('move', { id: f.id, date: f.date, start: f.start, box });
          filterDate = booking.date;
          active = null;
          notice = 'Turno ' + booking.code + ' actualizado.';
          await refresh();
        } else {
          if (editor()) {
            const customer = await api.send('find-customer', { reference: f.email });
            f.email = customer.customerId;
          }
          f.slots = await api.send('availability', { date: f.date, hours: f.hours, plan: f.plan, players: f.players });
          if (!f.slots.some(slot => slot.start === f.start && slot.boxes.includes(f.box))) {
            f.slot = '';
            render(true);
            throw new Error('El turno dejó de estar disponible. Selecciona otro horario o box.');
          }
          await refresh();
          f.items = fitStock(f.items);
          f.step = 2;
        }
      }
      if (action === 'attendees') {
        f.attendees = readAttendees(f, new FormData(form));
        f.attendees = domain.attendeeValues(f.attendees, f.players);
        f.step = 3;
      }
      if (action === 'snacks' || action === 'order-items') {
        f.items = readItems(form);
        const lines = currentBasket(f.items);
        if (action === 'order-items') {
          if (!lines.length) throw new Error('Añade al menos un snack o bebida.');
          if (input.bookingId && f.bookingId !== input.bookingId) {
            f.bookingId = input.bookingId;
            f.customer = null;
          }
        }
        f.step += 1;
      }
      if (action === 'confirm-booking' || action === 'confirm-order') {
        f.method = input.method;
        const booking = action === 'confirm-booking';
        const result = await api.send(booking ? 'book' : f.staff ? 'register-order' : 'order', {
          requestId: f.requestId, date: f.date, plan: f.plan, hours: f.hours, start: f.start, box: f.box,
          players: f.players, attendees: f.attendees, email: f.email,
          bookingId: !f.staff && f.bookingId === 'counter' ? '' : f.bookingId, items: f.items, method: f.method,
          customerId: f.customer?.customerId, paymentReceived: input.paymentReceived === 'on',
        });
        if (booking) {
          document.dispatchEvent(new Event('cyberbox:booking'));
          tab = 'bookings';
          filterDate = result.booking.date;
          noticeMood = 'excited';
          notice = 'Reserva ' + result.booking.code + ' confirmada. ' + paymentNames[result.booking.payment.status] + '.';
          if (result.order && editor()) notice += ' Pedido ' + result.order.code + ' enviado a confitería.';
        } else {
          if (f.staff || !editor()) tab = 'orders';
          noticeMood = 'happy';
          notice = 'Pedido ' + result.code + (f.staff ? ' registrado. ' : ' enviado a confitería. ') + paymentNames[result.payment.status] + '.';
        }
        active = booking && domain.paid(result.booking) ? { kind: 'booking-documents', booking: result.booking }
          : !booking && domain.paid(result) ? { kind: 'order-document', order: result } : null;
        try {
          await refresh();
        } catch {
          notice += ' Usa «Actualizar» para ver el registro en el panel.';
        }
      }
      render(true);
      if (noticeMood) document.getElementById('portal-status')?.scrollIntoView?.({ block: 'nearest' });
    });
  });

  mount.addEventListener('click', event => {
    const control = event.target.closest('button[data-do]');
    if (!control) return;
    const action = control.dataset.do;
    const id = control.dataset.id;
    if (action === 'kitchen-box') {
      if (domain.boxes.includes(id) && document.getElementById('live-boxes')?.contains(control)) {
        kitchenBox = id;
        paintBoxOrders();
      }
      return;
    }
    if (action === 'open-camera') {
      void startQrCamera().catch(error => status(error.message, true));
      return;
    }
    run(async () => {
      switch (action) {
        case 'login-mode':
        case 'register-mode':
          mode = action === 'login-mode' ? 'login' : 'register';
          setHash(mode === 'login' ? '#iniciar-sesion' : '#crear-cuenta', true);
          break;
        case 'fill': {
          const account = session.accounts.find(a => a.id === id);
          mode = 'login';
          render();
          mount.querySelector('[name="email"]').value = account.email;
          mount.querySelector('[name="password"]').value = account.password;
          return mount.querySelector('[data-form="login"] button[type="submit"]').focus({ preventScroll: true });
        }
        case 'logout':
          return switchSession(await api.send('logout'));
        case 'refresh':
          await refresh();
          notice = 'Panel actualizado.';
          break;
        case 'tab':
          qrResult = null;
          active = null;
          tab = id;
          await refresh();
          if (id === 'box-day' && editor()) {
            const date = domain.limaClock().date;
            const day = await api.send('box-day', { date });
            active = { kind: 'box-day', date, day };
          }
          if (id === 'statistics' && session.user?.role === 'admin') {
            report = await api.send(id, report ? { date: report.date, period: report.period } : {});
          }
          if (id === 'complaint-inbox' && session.user?.role === 'admin') complaints = await api.send(id);
          break;
        case 'reload-complaints':
          complaints = await api.send('complaint-inbox');
          break;
        case 'close-camera':
          return stopQrCamera();
        case 'receipt-booking':
        case 'receipt-booking-detail':
        case 'receipt-order': {
          const kind = action.slice('receipt-'.length);
          return window.CyberReceipts.download(await api.send('receipt', { kind, id }));
        }
        case 'toggle-daily-boxes': {
          const list = [...control.form.querySelectorAll('[name="boxes"]')];
          const checked = !list.every(item => item.checked);
          list.forEach(item => { item.checked = checked; });
          control.textContent = checked ? 'Desmarcar todos' : 'Marcar todos';
          return;
        }
        case 'all-dates':
          filterDate = '';
          break;
        case 'booking':
          return openBooking();
        case 'booking-plan':
          if (session.user?.role === 'client' && Object.hasOwn(domain.plans, id)) return openBooking(id);
          return;
        case 'open-desk-customer':
          readSchedule(control.form);
          active.registeringCustomer = true;
          break;
        case 'close-desk-customer':
          active.registeringCustomer = false;
          break;
        case 'open-counter-customer':
          active.counter = Object.fromEntries(new FormData(control.form));
          active.registeringCounter = true;
          break;
        case 'close-counter-customer':
          active.registeringCounter = false;
          break;
        case 'profile':
          active = { kind: 'profile' };
          break;
        case 'new-product':
          active = { kind: 'product' };
          break;
        case 'add-stock':
          active = { kind: 'restock', id, requestId: requestId() };
          break;
        case 'ask-remove-product': {
          const product = dashboard.products.find(item => item.id === id);
          if (!product || !['admin', 'kitchen'].includes(session.user?.role)) return;
          active = { kind: 'remove-product', id, label: productLabel(product) };
          break;
        }
        case 'remove-product':
          if (active?.kind !== 'remove-product' || active.id !== id) return;
          await api.send(action, { id, confirmed: true });
          await refresh();
          active = null;
          notice = 'Producto retirado del menú.';
          break;
        case 'register-order':
        case 'order':
          await refresh();
          active = needsProfile() ? { kind: 'profile' }
            : { kind: 'order', staff: action === 'register-order', step: 1, items: {}, bookingId: id, method: 'onsite', requestId: requestId() };
          break;
        case 'move': {
          const booking = dashboard.bookings.find(b => b.id === id);
          active = { kind: 'move', id, date: booking.date, plan: booking.plan, hours: booking.hours, slots: null };
          break;
        }
        case 'ask-cancel':
          active = { kind: 'cancel', id };
          break;
        case 'cancel':
          await api.send('cancel', { id });
          active = null;
          notice = 'Turno anulado. El horario quedó disponible.';
          await refresh();
          break;
        case 'ask-payment-booking':
        case 'ask-payment-order':
          active = { kind: 'payment', id, action: action.slice(4) };
          break;
        case 'payment-booking':
        case 'payment-order': {
          const item = await api.send(action, { id });
          active = action === 'payment-booking' ? { kind: 'booking-documents', booking: item } : { kind: 'order-document', order: item };
          notice = 'Cobro registrado.';
          await refresh();
          break;
        }
        case 'order-next': {
          const updated = await api.send(action, { id, status: next[dashboard.orders.find(o => o.id === id).status] });
          const delivery = readyNoticeLabels[updated.readyNotice?.status];
          notice = updated.status === 'ready' ? 'Pedido listo.' + (delivery ? ' ' + delivery + '.' : '') : 'Pedido actualizado.';
          await refresh();
          break;
        }
        case 'print-orders':
          return printOrderHistory();
        case 'close':
          active = null;
          break;
        case 'back':
          if (active.kind === 'booking' && active.step === 4 || active.kind === 'order' && active.step === 2) {
            const method = mount.querySelector('input[name="method"]:checked');
            if (method) active.method = method.value;
          } else if (active.kind === 'booking' && active.step === 3) {
            const items = readItems(mount.querySelector('[data-form="snacks"]'));
            try { currentBasket(items); active.items = items; } catch {}
          } else if (active.kind === 'booking' && active.step === 2) {
            active.attendees = readAttendees(active, new FormData(mount.querySelector('[data-form="attendees"]')));
          }
          active.step -= 1;
          break;
      }
      render(true);
    });
  });

  document.addEventListener('cyberbox:assistant-tab', event => {
    if (session.user?.role !== 'client' || active || !['bookings', 'orders'].includes(event.detail)) return;
    tab = event.detail;
    render();
    const heading = document.getElementById('client-records-heading');
    heading.focus();
    heading.scrollIntoView?.({ block: 'nearest' });
  });

  planLinks.forEach(control => {
    control.addEventListener('click', event => {
      if (!session.user) return;
      event.preventDefault();
      pendingPlan = control.dataset.plan;
      if (session.user && (session.user.role === 'client' || editor())) {
        openBooking(pendingPlan);
      } else {
        setHash('#panel');
        render(true);
      }
    });
  });

  setInterval(paintBoxes, 1000);
  setInterval(pollBoxes, 5000);
  setInterval(pollSlot, 5000);
  let scheduleHour = '';
  setInterval(() => {
    const clock = domain.limaClock();
    const key = clock.date + ':' + Math.floor(clock.minutes / 60);
    if (scheduleHour === key) return;
    if (scheduleHour && !busy && !panelPage.hidden) {
      const schedule = mount.querySelector('[data-form="schedule"]');
      if (schedule) {
        readSchedule(schedule);
        const expired = active.date < clock.date || (active.date === clock.date && active.start * 60 <= clock.minutes);
        if (active.date < clock.date) {
          active.date = clock.date;
          active.slots = null;
          active.slot = '';
        }
        if (expired) {
          active.start = '';
          active.box = '';
          active.availableBoxes = null;
        }
        render();
      } else if (editor() && !active && ['bookings', 'overview'].includes(tab)) {
        if (filterDate && filterDate < clock.date) filterDate = '';
        render();
      }
    }
    if (!busy) scheduleHour = key;
  }, 1000);

  function syncDashboard() {
    void pollBoxes();
    void refreshDashboard();
  }

  async function refreshDashboard() {
    const focused = document.activeElement;
    const editing = mount.contains(focused) && focused.matches('input,select,textarea');
    if (!session.user || panelPage.hidden || active || busy || dashboardPolling || (tab === 'verify-qr' && editor()) || editing) return;
    dashboardPolling = true;
    const before = JSON.stringify(dashboard);
    const userId = session.user.id;
    try {
      await refresh();
      if (session.user?.id === userId && !panelPage.hidden && !active && !busy && before !== JSON.stringify(dashboard)) render();
    } catch {}
    finally { dashboardPolling = false; }
  }

  setInterval(refreshDashboard, 12000);

  syncAuthRoute();
  updatePage();
  api.send('session').then(async current => {
    session = current;
    sessionReady = true;
    tab = defaultTab();
    if (session.user) await refresh();
    render(true);
    const googleError = authRoute()?.params.get('google');
    if (!session.user && googleError) {
      const messages = {
        cancelled: 'Se canceló el acceso con Google.',
        activate: 'Ya tienes un registro en CyberBox. Completa este formulario con el mismo correo y DNI para activar tu cuenta.',
      };
      status(messages[googleError] || 'No se pudo iniciar sesión con Google. Usa una cuenta de Gmail o intenta de nuevo.', true);
    }
  }).catch(() => {
    sessionReady = true;
    render(true);
    status('Abre el HTML de demostración o inicia el servidor incluido en el ZIP.', true);
  });
})();
