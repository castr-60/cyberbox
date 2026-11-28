(() => {
  'use strict';

  async function send(action, values = {}) {
    const response = await fetch('api/' + action, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || 'No se pudo conectar con CyberBox.');
      error.status = response.status;
      error.code = payload.code;
      throw error;
    }
    return payload;
  }

  if (!window.CyberTransport) window.CyberTransport = { send };
})();
