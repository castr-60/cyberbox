'use strict';

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openStorage, sqlitePath } = require('../storage');
const { matchesNormalized } = require('../postgres-state');
const domain = require('../dist/domain');

async function migrate() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('Configura DATABASE_URL con la base PostgreSQL de destino.');

  const args = process.argv.slice(2);
  const demo = args.includes('--demo');
  const files = args.filter(arg => arg !== '--demo');
  if (files.length > 1 || files[0]?.startsWith('-')) {
    throw new Error('Usa npm run db:migrate -- [--demo] [archivo.sqlite]');
  }
  const dataDir = process.env.CYBERBOX_DATA_DIR || path.join(__dirname, '..', 'data');
  const file = files[0] || sqlitePath(dataDir, demo);

  let source;
  try {
    const sqlite = new DatabaseSync(file, { readOnly: true });
    try {
      source = JSON.parse(sqlite.prepare('SELECT payload FROM app_state WHERE id=1').get().payload);
      if (!source || !['users', 'bookings', 'orders'].every(key => Array.isArray(source[key]))) {
        throw new Error('Formato de datos incorrecto.');
      }
    } finally {
      sqlite.close();
    }
  } catch {
    throw new Error('No se pudo leer un archivo SQLite de CyberBox en ' + file + '.');
  }

  domain.upgradeState(source, demo);
  source.registrations = [];
  const target = await openStorage({ databaseUrl, dataDir, demo });
  try {
    const inserted = await target.transaction(state => {
      if (matchesNormalized(state, source)) return false;
      if (!matchesNormalized(state, domain.emptyState(demo))) {
        throw new Error('El destino ya tiene datos. Usa una base PostgreSQL vacía para conservar ambos conjuntos.');
      }
      Object.assign(state, source);
      return true;
    });
    const counts = [source.users.length + ' cuentas', source.bookings.length + ' reservas', source.orders.length + ' pedidos'].join(', ');
    console.log((inserted ? 'Migración completada' : 'Los mismos datos ya están en PostgreSQL') + ' · ' + counts + '.');
  } finally {
    await target.close();
  }
}

migrate().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
