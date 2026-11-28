'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const domain = require('./dist/domain');

const emptyPayload = JSON.stringify({ users: [], bookings: [], orders: [] });

function sqlitePath(dataDir, demo) {
  return path.join(dataDir, demo ? 'demo.sqlite' : 'cyberbox.sqlite');
}

function openSqlite(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(file);
  const sessions = new Map();
  connection.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);
  `);
  connection.prepare('INSERT OR IGNORE INTO app_state(id, payload) VALUES (1, ?)').run(emptyPayload);
  const selectState = connection.prepare('SELECT payload FROM app_state WHERE id=1');
  const updateState = connection.prepare('UPDATE app_state SET payload=? WHERE id=1');
  const read = () => JSON.parse(selectState.get().payload);

  return {
    name: 'SQLite',
    read,
    transaction(mutate) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        const state = read();
        const result = mutate(state);
        updateState.run(JSON.stringify(state));
        connection.exec('COMMIT');
        return result;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    getSession(tokenHash) {
      const session = sessions.get(tokenHash);
      return session && session.expiresAt > Date.now() ? session.userId : null;
    },
    replaceSession(previousHash, next) {
      sessions.delete(previousHash);
      if (next) sessions.set(next.tokenHash, next);
    },
    purgeSessions() {
      const now = Date.now();
      for (const [key, record] of sessions) {
        if (record.expiresAt <= now) sessions.delete(key);
      }
    },
    close: () => connection.close(),
  };
}

async function postgresTransaction(pool, execute) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await execute(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

async function openPostgres(connectionString, mode) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 5000,
    application_name: 'cyberbox',
  });
  pool.on('error', error => console.error('Conexión PostgreSQL interrumpida.', error.code || error.name));

  try {
    const schema = fs.readFileSync(path.join(__dirname, 'db', 'postgres.sql'), 'utf8');
    await postgresTransaction(pool, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cyberbox-schema-v1'))");
      await client.query(schema);
      await client.query(
        'INSERT INTO cyberbox_state (mode, payload) VALUES ($1, $2::jsonb) ON CONFLICT (mode) DO NOTHING',
        [mode, emptyPayload],
      );
    });
  } catch (error) {
    await pool.end();
    const problem = error.code ? ' (' + error.code + ')' : '';
    throw new Error('No se pudo inicializar PostgreSQL' + problem + '. Revisa DATABASE_URL y los permisos de la base.');
  }

  const select = 'SELECT payload FROM cyberbox_state WHERE mode = $1';
  return {
    name: 'PostgreSQL',
    async read() {
      const result = await pool.query(select, [mode]);
      return result.rows[0].payload;
    },
    transaction(mutate) {
      return postgresTransaction(pool, async client => {
        const result = await client.query(select + ' FOR UPDATE', [mode]);
        const state = result.rows[0].payload;
        const output = mutate(state);
        await client.query('UPDATE cyberbox_state SET payload = $2::jsonb WHERE mode = $1', [mode, JSON.stringify(state)]);
        return output;
      });
    },
    async getSession(tokenHash) {
      const result = await pool.query(
        'SELECT user_id FROM cyberbox_sessions WHERE mode = $1 AND token_hash = $2 AND expires_at > now()',
        [mode, tokenHash],
      );
      return result.rows[0]?.user_id || null;
    },
    async replaceSession(previousHash, next) {
      if (!previousHash && !next) return;
      await postgresTransaction(pool, async client => {
        if (previousHash) {
          await client.query('DELETE FROM cyberbox_sessions WHERE mode = $1 AND token_hash = $2', [mode, previousHash]);
        }
        if (next) {
          await client.query(
            'INSERT INTO cyberbox_sessions (mode, token_hash, user_id, expires_at) VALUES ($1, $2, $3, $4)',
            [mode, next.tokenHash, next.userId, new Date(next.expiresAt)],
          );
        }
      });
    },
    purgeSessions: () => pool.query('DELETE FROM cyberbox_sessions WHERE mode = $1 AND expires_at <= now()', [mode]),
    close: () => pool.end(),
  };
}

async function openStorage({ databaseUrl, dataDir, demo }) {
  const database = databaseUrl
    ? await openPostgres(databaseUrl, demo ? 'demo' : 'app')
    : openSqlite(sqlitePath(dataDir, demo));
  try {
    await database.transaction(state => domain.upgradeState(state, demo));
    return database;
  } catch (error) {
    await database.close();
    throw error;
  }
}

module.exports = { openStorage, sqlitePath };
