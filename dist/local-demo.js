(() => {
  'use strict';
  const model = window.CyberDomain;
  const accounts = window.CyberDemoAccounts;
  const key = 'cyberbox-portal-demo-v1';
  const sessionKey = key + '-session';
  window.addEventListener('storage', event => {
    if (event.storageArea === localStorage && event.key === key) {
      document.dispatchEvent(new Event('cyberbox:data-changed'));
    }
  });
  const id = () => {
    if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, '0')).join('');
  };
  const initialState = () => ({
    users: accounts.map(({ password, ...user }) => ({ ...user, demo: true })),
    bookings: [],
    orders: [],
  });

  let memory = initialState();
  let session = '';
  let shared = true;
  try { session = sessionStorage.getItem(sessionKey) || ''; } catch {}

  function state() {
    try {
      const saved = localStorage.getItem(key);
      if (saved) memory = JSON.parse(saved);
    } catch { shared = false; }
    const fixture = memory.users.find(user => user.id === 'demo-client' && user.demo);
    if (fixture) {
      const sample = accounts.find(user => user.id === fixture.id);
      if (!fixture.firstName || !fixture.lastName) Object.assign(fixture, model.profileValues(sample));
      fixture.mobile ||= sample.mobile;
    }
    return model.upgradeState(memory, true);
  }

  function save(db) {
    memory = db;
    try { localStorage.setItem(key, JSON.stringify(db)); } catch { shared = false; }
  }

  function change(mutate) {
    const update = () => {
      const db = JSON.parse(JSON.stringify(state()));
      const result = mutate(db);
      save(db);
      return result;
    };
    return navigator.locks?.request ? navigator.locks.request(key, update) : update();
  }

  function setSession(value) {
    session = value;
    try { sessionStorage.setItem(sessionKey, value); } catch {}
  }

  async function digest(salt, password) {
    if (!crypto.subtle) throw new model.RuleError('Usa un navegador actualizado para registrar una cuenta de prueba.');
    const input = new TextEncoder().encode(salt + password);
    const result = await crypto.subtle.digest('SHA-256', input);
    return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2, '0')).join('');
  }

  function sessionView(db) {
    const user = db.users.find(account => account.id === session);
    return { mode: 'demo-local', persisted: shared, accounts, user: model.publicUser(user) || null };
  }

  window.CyberTransport = {
    async send(action, input = {}) {
      if (action === 'complaint-config') return { mode: 'demo', legalName: 'CyberBox · ejemplo', ruc: '', address: 'Lima (ejemplo)' };
      const db = state();
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = typeof input.password === 'string' ? input.password : '';

      if (action === 'session') return sessionView(db);
      if (action === 'logout') {
        setSession('');
        return sessionView(db);
      }
      if (action === 'login') {
        const user = db.users.find(candidate => candidate.email === email);
        const match = user?.demo
          ? accounts.find(account => account.id === user.id)?.password === password
          : user?.salt && user.hash && password.length <= 128 && await digest(user.salt, password) === user.hash;
        if (!match) throw new model.RuleError('El correo o la contraseña no coinciden.', 401);
        setSession(user.id);
        return sessionView(db);
      }
      if (action === 'register') {
        const { password: secret, ...profile } = model.registrationValues(input);
        const salt = id();
        const hash = await digest(salt, secret);
        const now = Date.now();
        const demoCode = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
        const ticket = {
          ...profile, id: id(), salt, hash, demoCode, demo: true, attempts: 0,
          createdAt: now, expiresAt: now + 10 * 60_000,
        };
        await change(state => model.beginRegistration(state, ticket, now));
        return { verification: { id: ticket.id, email: ticket.email, demoCode } };
      }
      if (action === 'verify-registration') {
        const result = await change(state => model.finishRegistration(state, input,
          (ticket, code) => ticket.demoCode === code, id, Date.now()));
        if (result.error) throw new model.RuleError(result.error, result.status);
        setSession(result.user.id);
        return sessionView(state());
      }

      function execute(current) {
        const user = current.users.find(account => account.id === session);
        if (!user) throw new model.RuleError('Inicia sesión para continuar.', 401);
        if (action === 'complaint-inbox' && user.role === 'admin') return [];
        return model.execute(current, user, action, input, id, new Date(), true);
      }
      const result = ['view', 'availability', 'box-status', 'receipt', 'verify-qr', 'find-customer', 'identify-order-customer', 'box-day', 'statistics',
        'complaint-inbox'].includes(action) ? execute(db) : await change(execute);
      return result === undefined ? null : JSON.parse(JSON.stringify(result));
    },
  };
})();
