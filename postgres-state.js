'use strict';

const { isDeepStrictEqual } = require('node:util');
const domain = require('./dist/domain');

const accountFields = {
  id: 'id', role: 'role', email: 'email', firstName: 'first_name', lastName: 'last_name',
  customerId: 'customer_code', dni: 'dni', mobile: 'mobile', emailVerified: 'email_verified',
  registrationPending: 'registration_pending', salt: 'password_salt', hash: 'password_hash', googleSub: 'google_subject',
};
const productFields = { id: 'id', name: 'name', brand: 'brand', price: 'price', stock: 'stock', removed: 'removed' };
const bookingFields = {
  id: 'id', code: 'code', owner: 'customer_id', plan: 'plan', players: 'players', rent: 'rent', status: 'status',
  date: 'slot_date', start: 'start_hour', hours: 'duration', requestId: 'request_id',
};
const orderFields = {
  id: 'id', code: 'code', owner: 'customer_id', bookingId: 'booking_id', included: 'included', source: 'source',
  status: 'status', stockReserved: 'stock_reserved', requestId: 'request_id', registeredBy: 'registered_by', readyNotice: 'ready_notice',
};
const complaintFields = {
  number: 'sheet_number', requestId: 'request_id', date: 'filed_on', kind: 'kind', name: 'consumer_name',
  docType: 'document_type', document: 'document_number', home: 'address', phone: 'phone',
  email: 'email', representative: 'representative', purchase: 'purchase', product: 'product', amount: 'amount',
  detail: 'detail', request: 'requested_resolution', channel: 'reply_channel', copy: 'copy_requested', copyStatus: 'copy_status',
  copyAttempts: 'copy_attempts', nextCopy: 'copy_retry_at', provider: 'provider',
};

const relations = {
  accounts: { keys: ['id'], columns: [...Object.values(accountFields), 'position', 'staff_name', 'details'], sort: 'position' },
  service_days: { keys: ['service_date'], columns: ['service_date', 'revision'], sort: 'service_date' },
  service_boxes: { keys: ['service_date', 'box_id'], columns: ['service_date', 'box_id'], sort: 'box_id' },
  products: { keys: ['id'], columns: [...Object.values(productFields), 'position'], sort: 'position' },
  payments: { keys: ['id'], columns: ['id', 'method', 'status', 'paid_at'] },
  bookings: { keys: ['id'], columns: [...Object.values(bookingFields), 'created_at', 'position', 'box_id', 'payment_id'], sort: 'position' },
  attendees: { keys: ['booking_id', 'position'], columns: ['booking_id', 'position', 'first_name', 'last_name', 'dni'], sort: 'position' },
  orders: { keys: ['id'], columns: [...Object.values(orderFields), 'created_at', 'position', 'payment_id'], sort: 'position' },
  order_lines: { keys: ['order_id', 'position'], columns: ['order_id', 'position', 'product_id', 'sold_name', 'sold_brand', 'unit_price', 'quantity'], sort: 'position' },
  complaints: { keys: ['sheet_number'], columns: [...Object.values(complaintFields), 'replied_on', 'reply_text'], sort: 'sheet_number' },
};

const table = key => 'cyberbox_' + key;
const boxId = box => domain.boxes.indexOf(box) + 1;
const filled = entries => Object.fromEntries(entries.filter(([, value]) => value != null));
const fromRow = (row, fields) => filled(Object.entries(fields).map(([property, column]) => [property, row[column]]));
const toRow = (item, fields) => filled(Object.entries(fields).map(([property, column]) => [column, item[property]]));
const iso = value => new Date(value).toISOString();

function relationalRows(state) {
  const accounts = state.users.map((user, position) => {
    const { name, ...data } = user;
    for (const key of Object.keys(accountFields)) delete data[key];
    const staffName = user.role !== 'client' || !user.firstName || !user.lastName ? { staff_name: name } : {};
    return { ...toRow(user, accountFields), ...staffName, position, details: data };
  });
  const serviceDays = Object.entries(state.boxDays).map(([service_date, value]) => ({ service_date, revision: value.revision }));
  const serviceBoxes = Object.entries(state.boxDays).flatMap(([service_date, value]) =>
    value.boxes.map(box => ({ service_date, box_id: boxId(box) })));
  const rows = {
    accounts, service_days: serviceDays, service_boxes: serviceBoxes,
    products: state.products.map((item, position) => ({ ...toRow(item, productFields), position })),
    bookings: [], attendees: [], payments: [], orders: [], order_lines: [],
    complaints: (state.complaints || []).map(item => ({
      ...toRow(item, complaintFields),
      ...(item.reply ? { replied_on: item.reply.date, reply_text: item.reply.text } : {}),
    })),
  };
  function addPayment(payment, id) {
    rows.payments.push({ id, method: payment.method, status: payment.status, ...(payment.paidAt ? { paid_at: payment.paidAt } : {}) });
    return id;
  }
  state.bookings.forEach((item, position) => {
    rows.bookings.push({
      ...toRow(item, bookingFields), position, created_at: item.created, box_id: boxId(item.box),
      payment_id: addPayment(item.payment, 'booking:' + item.id),
    });
    (item.attendees || []).forEach(({ firstName, lastName, dni }, position) => rows.attendees.push({
      booking_id: item.id, position, first_name: firstName, last_name: lastName, dni,
    }));
  });
  state.orders.forEach((order, position) => {
    const included = Boolean(order.included);
    rows.orders.push({
      ...toRow(order, orderFields), position, created_at: order.created, included,
      payment_id: included ? 'booking:' + order.bookingId : addPayment(order.payment, 'order:' + order.id),
    });
    order.lines.forEach((line, position) => rows.order_lines.push({
      order_id: order.id, position, product_id: line.id, sold_name: line.name,
      ...(line.brand ? { sold_brand: line.brand } : {}), unit_price: line.price, quantity: line.count,
    }));
  });
  return rows;
}

function auxiliaryState(state) {
  const { users, bookings, orders, products, boxDays, complaints, ...metadata } = state;
  return metadata;
}

function grouped(rows, property) {
  const result = new Map();
  for (const row of rows) {
    const key = row[property];
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(row);
  }
  return result;
}

function restoreState(payload, rows) {
  const payments = new Map(rows.payments.map(row => [row.id, {
    method: row.method, status: row.status, ...(row.paid_at ? { paidAt: iso(row.paid_at) } : {}),
  }]));
  const products = rows.products.map(row => fromRow(row, productFields));
  const users = rows.accounts.map(row => ({
    ...row.details,
    ...fromRow(row, accountFields),
    name: row.staff_name || row.first_name + ' ' + row.last_name,
  }));
  const identities = new Map(users.filter(user => user.role === 'client').map(({ id, customerId, firstName, lastName, name }) =>
    [id, filled(Object.entries({ customerId, firstName, lastName, name }))]));
  const orderLines = grouped(rows.order_lines, 'order_id');
  const orders = rows.orders.map(row => {
    const lines = (orderLines.get(row.id) || []).map(line => ({
      id: line.product_id, name: line.sold_name, ...(line.sold_brand ? { brand: line.sold_brand } : {}),
      price: line.unit_price, count: line.quantity,
    }));
    return {
      ...fromRow(row, orderFields), created: iso(row.created_at), owner: row.customer_id,
      client: identities.get(row.customer_id) || null, bookingId: row.booking_id,
      payment: { ...payments.get(row.payment_id) }, lines, amount: domain.foodTotal(lines),
    };
  });
  const included = new Map(orders.filter(order => order.included).map(order => [order.bookingId, order.amount]));
  const attendees = grouped(rows.attendees, 'booking_id');
  const bookings = rows.bookings.map(row => {
    const food = included.get(row.id) || 0;
    const people = (attendees.get(row.id) || []).map(person => ({ firstName: person.first_name, lastName: person.last_name, dni: person.dni }));
    return {
      ...fromRow(row, bookingFields), box: domain.boxes[row.box_id - 1], created: iso(row.created_at),
      attendees: people, client: identities.get(row.customer_id), payment: { ...payments.get(row.payment_id) },
      food, amount: row.rent + food,
    };
  });
  const serviceBoxes = grouped(rows.service_boxes, 'service_date');
  const boxDays = Object.fromEntries(rows.service_days.map(({ service_date, revision }) =>
    [service_date, { revision, boxes: (serviceBoxes.get(service_date) || []).map(item => domain.boxes[item.box_id - 1]) }]));
  const complaints = rows.complaints.map(row => ({
    ...fromRow(row, complaintFields),
    ...(row.replied_on ? { reply: { date: row.replied_on, text: row.reply_text } } : {}),
  }));
  return { ...payload, users, products, bookings, orders, boxDays, complaints };
}

const selects = Object.entries(relations).map(([key, { sort }]) => `
  (SELECT COALESCE(jsonb_agg(row${sort ? ' ORDER BY ' + sort : ''}), '[]'::jsonb)
    FROM ${table(key)} AS row WHERE row.mode = $1) AS ${key}`);
const selectState = `SELECT payload, ${selects.join(',')} FROM cyberbox_state WHERE mode = $1`;

function rowKey(row, columns) {
  return JSON.stringify(columns.map(column => row[column]));
}

async function syncRelations(client, mode, before, after) {
  for (const name of Object.keys(relations).reverse()) {
    const { keys } = relations[name];
    const retained = new Set(after[name].map(row => rowKey(row, keys)));
    const removed = before[name].filter(row => !retained.has(rowKey(row, keys)));
    if (!removed.length) continue;
    await client.query(`DELETE FROM ${table(name)} old USING jsonb_populate_recordset(NULL::${table(name)}, $2::jsonb) gone
      WHERE old.mode = $1 AND ${keys.map(key => 'old.' + key + ' = gone.' + key).join(' AND ')}`, [mode, JSON.stringify(removed)]);
  }
  for (const [name, { keys, columns }] of Object.entries(relations)) {
    const previous = new Map(before[name].map(row => [rowKey(row, keys), row]));
    const changed = after[name].filter(row => !isDeepStrictEqual(previous.get(rowKey(row, keys)), row));
    if (!changed.length) continue;
    const tableName = table(name);
    const updates = columns.filter(column => !keys.includes(column)).map(column => column + ' = EXCLUDED.' + column);
    await client.query(`INSERT INTO ${tableName} (mode, ${columns.join(', ')})
      SELECT $1, ${columns.join(', ')} FROM jsonb_populate_recordset(NULL::${tableName}, $2::jsonb) WHERE true
      ON CONFLICT (mode, ${keys.join(', ')}) ${updates.length ? 'DO UPDATE SET ' + updates.join(', ') : 'DO NOTHING'}`,
    [mode, JSON.stringify(changed)]);
  }
}

const lockState = 'SELECT payload FROM cyberbox_state WHERE mode = $1 FOR UPDATE';
const updateState = 'UPDATE cyberbox_state SET payload = $2::jsonb WHERE mode = $1';
const read = async (db, mode) => {
  const { payload, ...rows } = (await db.query(selectState, [mode])).rows[0];
  return restoreState(payload, rows);
};

async function normalize(client, mode) {
  const { payload } = (await client.query(lockState, [mode])).rows[0];
  if (!Array.isArray(payload.users)) return;
  const state = domain.upgradeState(payload, mode === 'demo');
  const emptyRows = Object.fromEntries(Object.keys(relations).map(name => [name, []]));
  await syncRelations(client, mode, emptyRows, relationalRows(state));
  await client.query(updateState, [mode, JSON.stringify(auxiliaryState(state))]);
}

async function update(client, mode, mutate) {
  await client.query(lockState, [mode]);
  const state = await read(client, mode);
  const before = relationalRows(state);
  const oldMetadata = structuredClone(auxiliaryState(state));
  const result = mutate(state);
  await syncRelations(client, mode, before, relationalRows(state));
  const metadata = auxiliaryState(state);
  if (!isDeepStrictEqual(oldMetadata, metadata)) await client.query(updateState, [mode, JSON.stringify(metadata)]);
  return result;
}

function matchesNormalized(a, b) {
  const ordered = state => Object.fromEntries(Object.entries(relationalRows(state)).map(([key, rows]) => {
    const relation = relations[key];
    return [key, [...rows].sort((left, right) => rowKey(left, relation.keys).localeCompare(rowKey(right, relation.keys)))];
  }));
  return isDeepStrictEqual(auxiliaryState(a), auxiliaryState(b)) && isDeepStrictEqual(ordered(a), ordered(b));
}

module.exports = { read, normalize, update, matchesNormalized };
