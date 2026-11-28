(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const menu = $('menu'),
    nav = $('navlinks');
  function closeMenu() {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Abrir menú');
    menu.textContent = '☰';
  }
  menu.addEventListener('click', () => {
    if (nav.classList.contains('open')) closeMenu();
    else {
      nav.classList.add('open');
      menu.setAttribute('aria-expanded', 'true');
      menu.setAttribute('aria-label', 'Cerrar menú');
      menu.textContent = '×';
    }
  });
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) closeMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('open')) {
      closeMenu();
      menu.focus();
    }
  });
  const key = 'cyberbox-pmv-v1';
  let persistent = true;
  let events = [];
  let metrics = null;
  try {
    const raw = localStorage.getItem(key);
    events = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(events)) events = [];
  } catch {
    persistent = false;
    events = [];
  }
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(events));
    } catch {
      persistent = false;
    }
    renderMetrics();
  }
  function event(type, fields = {}) {
    events.push({ tipo: type, fecha: new Date().toISOString(), ...fields });
    persist();
  }
  function renderMetrics() {
    if (!metrics) return;
    for (const [id, type] of [
      ['visits', 'apertura'],
      ['requests', 'simulacion'],
      ['opinions', 'opinion'],
    ])
      $(id).textContent = events.filter((e) => e.tipo === type).length;
    if (!persistent)
      $('metricstatus').textContent =
        'Almacenamiento local no disponible; los datos se conservan solo mientras la página está abierta.';
  }
  document.addEventListener('cyberbox:portal-render', (e) => {
    metrics = e.detail.role === 'admin' ? $('demo-metrics') : null;
    renderMetrics();
  });
  const feedback = $('feedbackstatus');
  $('feedbackform').addEventListener('invalid', () => {
    feedback.dataset.mood = 'thoughtful';
    feedback.classList.add('error');
    feedback.textContent = 'Completa las preguntas sobre tu experiencia para enviar tu opinión.';
  }, true);
  $('feedbackform').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    event('opinion', {
      facilidad: $('rating').value,
      interes: $('interest').value,
      comentario: $('comment').value.trim(),
    });
    e.target.reset();
    feedback.dataset.mood = persistent ? 'happy' : 'thoughtful';
    feedback.classList.toggle('error', !persistent);
    feedback.textContent = persistent
      ? 'Gracias por tu opinión. Se guardó en este navegador.'
      : 'El navegador no pudo guardar tu opinión. Estará disponible mientras esta página siga abierta.';
  });
  function exportMetrics() {
    const cols = [
      'tipo',
      'fecha',
      'tarifa',
      'fecha_visita',
      'hora',
      'duracion',
      'jugadores',
      'total',
      'facilidad',
      'interes',
      'comentario',
    ];
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const csv =
      '\uFEFF' +
      cols.join(',') +
      '\r\n' +
      events.map((e) => cols.map((c) => cell(e[c])).join(',')).join('\r\n');
    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cyberbox-validacion-local.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('metricstatus').textContent =
      'Archivo CSV generado con los eventos locales.';
  }
  function resetMetrics() {
    if (
      confirm(
        '¿Eliminar las simulaciones, aperturas y opiniones guardadas en este navegador?',
      )
    ) {
      events = [];
      persist();
      $('metricstatus').textContent = 'Datos locales eliminados.';
    }
  }
  $('portal').addEventListener('click', (e) => {
    const control = e.target.closest('button');
    if (!control || !metrics?.contains(control)) return;
    if (control.id === 'export') exportMetrics();
    if (control.id === 'reset') resetMetrics();
  });
  document.addEventListener('cyberbox:booking', () => event('simulacion'));
  event('apertura');
})();
