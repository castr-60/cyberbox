(() => {
  'use strict';

  const dialog = document.getElementById('install-dialog');
  const open = document.getElementById('install-open');
  const native = document.getElementById('install-native');
  const status = document.getElementById('install-status');
  let promptEvent;

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    native.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    promptEvent = undefined;
    native.hidden = true;
    status.textContent = 'CyberBox ya está en tu dispositivo.';
  });

  open.addEventListener('click', () => {
    if (location.protocol === 'file:') {
      status.textContent = 'Para instalar la app, abre CyberBox desde su enlace HTTPS en el navegador.';
    } else if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
      status.textContent = 'Ya estás usando CyberBox como app.';
    }
    dialog.showModal();
  });

  native.addEventListener('click', async () => {
    if (!promptEvent) return;
    const event = promptEvent;
    promptEvent = undefined;
    native.disabled = true;
    try {
      await event.prompt();
      const selection = await event.userChoice;
      status.textContent = selection.outcome === 'accepted'
        ? 'CyberBox ya está en tu dispositivo.'
        : 'Puedes volver a intentarlo desde el menú del navegador.';
    } catch {
      status.textContent = 'Usa el menú del navegador y sigue los pasos de arriba.';
    } finally {
      native.disabled = false;
      native.hidden = !promptEvent;
    }
  });

  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(error => {
      console.warn('CyberBox: no se pudo activar el modo sin conexión.', error);
    });
  }
})();
