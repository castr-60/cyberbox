(function (root) {
  const accounts = [
    { id: 'demo-admin', role: 'admin', name: 'Admin CyberBox', email: 'admin@cyberbox.example', password: 'CyberAdmin26!' },
    { id: 'demo-reception', role: 'reception', name: 'Recepción CyberBox', email: 'recepcion@cyberbox.example', password: 'CyberRecepcion26!' },
    { id: 'demo-kitchen', role: 'kitchen', name: 'Confitería CyberBox', email: 'confiteria@cyberbox.example', password: 'CyberConfiteria26!' },
    { id: 'demo-client', role: 'client', name: 'Alex Demo', firstName: 'Alex', lastName: 'Demo', mobile: '+51900000000',
      email: 'cliente@cyberbox.example', password: 'CyberCliente26!' },
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = accounts;
  else root.CyberDemoAccounts = accounts;
})(globalThis);
