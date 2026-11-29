(function (root) {
  'use strict';

  const boxes = Array.from({ length: 20 }, (_, index) => 'Box ' + (index + 1));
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

  function registrationValues(input) {
    const profile = profileValues(input);
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    requireRule(email.length <= 180 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Escribe un correo electrónico válido.');
    requireRule(emailProviders.has(email.split('@')[1]), 'Usa un correo @gmail.com, @hotmail.com, @outlook.com o @yahoo.com.');
    const password = input.password;
    requireRule(typeof password === 'string' && password.length >= 10 && password.length <= 128,
      'Usa una contraseña de 10 a 128 caracteres.');
    return { ...profile, mobile: mobileValue(input.mobile), email, password };
  }

  function beginRegistration(state, ticket, now) {
    requireRule(!state.users.some(user => user.email === ticket.email), 'Ya existe una cuenta con ese correo.', 409);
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
    if (state.users.some(user => user.email === ticket.email)) return { error: 'Ya existe una cuenta con ese correo.', status: 409 };
    const { email, mobile, name, firstName, lastName, salt, hash } = ticket;
    const user = {
      id: makeId(), customerId: nextCustomerId(state.users), role: 'client',
      email, mobile, name, firstName, lastName, salt, hash, emailVerified: !ticket.demo,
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
    return { date, plan, hours, lastHour: lastStart(plan, hours) };
  }

  function availability(bookings, details, now, ignoreId) {
    const settings = slotSettings(details);
    const clock = limaClock(now);
    requireRule(settings.date >= clock.date, 'Esa fecha ya pasó. Elige hoy o una fecha futura.', 409, 'SLOT_PAST');
    const requested = details.start === undefined ? null : Number(details.start);
    if (requested !== null) {
      requireRule(Number.isInteger(requested) && requested >= opensAt && requested <= settings.lastHour,
        'Elige una hora válida para ese plan y duración.', 409, 'SLOT_UNAVAILABLE');
      requireRule(settings.date !== clock.date || requested * 60 > clock.minutes,
        'Ese horario ya pasó. Consulta otro turno.', 409, 'SLOT_PAST');
    }
    const occupied = bookings.filter(b => b.id !== ignoreId && b.date === settings.date && b.status === 'confirmed');
    const slots = [];
    for (let hour = requested ?? opensAt; hour <= (requested ?? settings.lastHour); hour += 1) {
      if (settings.date === clock.date && hour * 60 <= clock.minutes) continue;
      const availableBoxes = boxes.filter(box => !occupied.some(b =>
        b.box === box && hour < b.start + b.hours && hour + settings.hours > b.start));
      if (availableBoxes.length) slots.push({ start: hour, boxes: availableBoxes });
    }
    return slots;
  }

  function checkSlot(bookings, settings, start, box, now, ignoreId) {
    const clock = limaClock(now);
    requireRule(settings.date >= clock.date, 'Esa fecha ya pasó. Elige hoy o una fecha futura.', 409, 'SLOT_PAST');
    requireRule(Number.isInteger(start) && start >= opensAt && start <= settings.lastHour && boxes.includes(box),
      'Elige un box y un horario válido para esa tarifa.', 409, 'SLOT_UNAVAILABLE');
    requireRule(settings.date !== clock.date || start * 60 > clock.minutes,
      'Ese horario ya pasó. Consulta los turnos disponibles.', 409, 'SLOT_PAST');
    const available = availability(bookings, settings, now, ignoreId).find(slot => slot.start === start);
    requireRule(available?.boxes.includes(box), 'Ese box está ocupado para el horario elegido. Elige otro box u otro turno.',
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

  function payment(method) {
    requireRule(method === 'onsite' || method === 'demo', 'Selecciona un método de pago.');
    return { method, status: method === 'demo' ? 'simulated' : 'pending' };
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
    if (input.kind === 'booking') {
      const booking = bookingFor(state, actor, input.id);
      const snacks = state.orders.find(order => order.bookingId === booking.id && order.included);
      return {
        kind: 'booking',
        code: booking.code, created: booking.created, date: booking.date, start: booking.start,
        hours: booking.hours, box: booking.box, players: booking.players, plan: plans[booking.plan].name,
        customer: booking.client || customerIdentity(state.users.find(user => user.id === booking.owner)),
        lines: snacks?.lines || [], rent: booking.rent, amount: booking.amount,
        payment: booking.payment, status: booking.status, qr: 'CBX:' + booking.id,
      };
    }
    requireRule(input.kind === 'order', 'Selecciona un comprobante válido.');
    const order = state.orders.find(item => item.id === input.id &&
      (actor.role === 'admin' || (actor.role === 'client' && item.owner === actor.id)));
    requireRule(order && !order.included, 'No se encontró un pedido con pago independiente.', 404);
    const booking = state.bookings.find(item => item.id === order.bookingId);
    return {
      kind: 'order', code: order.code, created: order.created, amount: order.amount,
      lines: order.lines, payment: order.payment, status: order.status,
      customer: order.client || customerIdentity(state.users.find(user => user.id === order.owner)),
      place: booking && { box: booking.box, code: booking.code },
    };
  }

  function verifyReservation(state, actor, code, now) {
    requireRule(isReception(actor), 'Solo recepción y administración pueden verificar una reserva.', 403);
    const id = typeof code === 'string' ? code.trim().replace(/^CBX:/i, '') : '';
    requireRule(/^[a-z0-9-]{16,80}$/i.test(id), 'Escanea o copia el código de un comprobante CyberBox.');
    const booking = bookingFor(state, actor, id);
    const { startAt, endAt } = turnTiming(booking);
    const status = booking.status === 'cancelled' ? 'cancelled'
      : now.getTime() >= endAt ? 'ended' : now.getTime() < startAt ? 'upcoming' : 'active';
    return {
      valid: ['upcoming', 'active'].includes(status), status, code: booking.code,
      box: booking.box, date: booking.date, start: booking.start, hours: booking.hours,
      customer: booking.client || customerIdentity(state.users.find(user => user.id === booking.owner)),
      payment: booking.payment,
    };
  }

  function orderPlace(booking) {
    const { code, box, date, start } = booking;
    return { code, box, date, start };
  }

  function boxOrders(state, date) {
    const bookings = new Map(state.bookings.filter(booking => booking.status === 'confirmed').map(booking => [booking.id, booking]));
    return state.orders.filter(order => {
      const booking = bookings.get(order.bookingId);
      return booking && order.status !== 'cancelled' && (order.status !== 'delivered' || booking.date >= date);
    }).map(({ code, status, lines, bookingId }) => ({
      code, status, lines: lines.map(({ name, brand, count }) => ({ name, ...(brand ? { brand } : {}), count })),
      place: orderPlace(bookings.get(bookingId)),
    }));
  }

  function boxStatus(state, actor, now) {
    const date = limaClock(now).date;
    const staff = actor.role !== 'client';
    const turns = state.bookings.filter(item => item.status === 'confirmed' && item.date === date &&
      (staff || item.owner === actor.id)).map(item => {
      const { startAt, endAt } = turnTiming(item);
      const registered = Date.parse(item.created);
      const countdownAt = Math.max(startAt, Number.isFinite(registered) ? registered + 10 * 60_000 : startAt);
      return { box: item.box, startAt, endAt, countdownAt };
    });
    return { serverTime: now.getTime(), boxes, turns, ...(staff ? { orders: boxOrders(state, date) } : {}) };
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
        return verifyReservation(state, actor, input.code, now);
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
        if (input.ignoreId) {
          requireRule(reception, 'Solo recepción puede modificar turnos.', 403);
          bookingFor(state, actor, input.ignoreId);
        }
        return availability(state.bookings, input, now, input.ignoreId);
      }
      case 'book': {
        requireRule(client || reception, 'Tu cuenta no puede crear reservas.', 403);
        const reference = String(input.email || '').trim().toLowerCase();
        const owner = state.users.find(user => user.role === 'client' &&
          (client ? user.id === actor.id : user.email === reference || user.customerId.toLowerCase() === reference));
        requireRule(owner, 'No encontramos un cliente con ese correo o ID.', 404);
        const previous = state.bookings.find(b => b.owner === owner.id && b.requestId === input.requestId);
        if (previous) return { booking: publicBooking(previous), order: state.orders.find(o => o.bookingId === previous.id && o.included) };
        requireRule(typeof input.requestId === 'string' && input.requestId.length >= 16 && input.requestId.length <= 80, 'Vuelve a revisar la reserva.');
        const identity = requireProfile(owner);
        const settings = slotSettings(input);
        const players = Number(input.players);
        requireRule(Number.isInteger(players) && players >= 1 && players <= 4, 'El box admite de uno a cuatro jugadores.');
        const attendees = attendeeValues(input.attendees, players);
        const start = Number(input.start);
        checkSlot(state.bookings, settings, start, input.box, now);
        const lines = basket(input.items || {}, state.products, !client);
        const pay = payment(input.method);
        const rent = boxTotal(settings.plan, settings.hours);
        const food = foodTotal(lines);
        requireRule(Number.isSafeInteger(rent + food), 'El total de la reserva es demasiado alto.');
        const { date, plan, hours } = settings;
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
        requireRule(booking.status === 'confirmed', 'El turno ya está anulado.');
        const settings = slotSettings({ ...booking, date: input.date });
        const start = Number(input.start);
        checkSlot(state.bookings, settings, start, input.box, now, booking.id);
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
        syncBookingPayments(state, booking);
        return publicBooking(booking);
      }
      case 'order': {
        requireRule(client || reception, 'Tu cuenta no puede generar pedidos.', 403);
        const linked = input.bookingId ? bookingFor(state, actor, input.bookingId) : null;
        requireRule(client || linked, 'Selecciona la reserva del cliente.');
        requireRule(!linked || (linked.status === 'confirmed' && linked.date >= limaClock(now).date), 'Selecciona una reserva vigente.');
        const owner = linked ? linked.owner : actor.id;
        requireRule(typeof input.requestId === 'string' && input.requestId.length >= 16 && input.requestId.length <= 80, 'Vuelve a revisar el pedido.');
        const previous = state.orders.find(o => o.owner === owner && o.requestId === input.requestId);
        if (previous) return previous;
        const lines = basket(input.items || {}, state.products, !client);
        requireRule(lines.length, 'Añade al menos un snack o bebida.');
        const identity = requireProfile(state.users.find(user => user.id === owner));
        const record = orderRecord(state, owner, identity, lines, payment(input.method), linked?.id || null, false, client ? 'client' : 'reception', now, makeId);
        record.requestId = input.requestId;
        return record;
      }
      case 'order-next':
      case 'payment-order': {
        requireRule(role === 'admin' || role === 'kitchen', 'Tu cuenta no tiene acceso a confitería.', 403);
        const order = state.orders.find(o => o.id === input.id);
        requireRule(order, 'No se encontró el pedido.', 404);
        if (action === 'payment-order') {
          requireRule(role === 'admin' && !order.included && order.status !== 'cancelled' && order.payment.status === 'pending', 'El cobro no está pendiente o corresponde a la reserva.', 403);
          order.payment.status = 'recorded';
        } else {
          const next = phases[phases.indexOf(order.status) + 1];
          requireRule(next && order.status !== 'cancelled' && input.status === next, 'El estado ya cambió. Actualiza la bandeja.', 409);
          order.status = next;
          if (next === 'ready') {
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
    upgradeState, emptyState, profileValues, attendeeValues, registrationValues, beginRegistration, finishRegistration,
    publicUser, googleClient, execute,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CyberDomain = api;
})(globalThis);
