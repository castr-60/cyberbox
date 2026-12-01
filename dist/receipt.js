(function (root) {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const tools = commonJS ? require('../scripts/receipt-tools') : root.CyberReceiptTools;
  const { productLabel, taxBreakdown, boxLocation } = commonJS ? require('./domain') : root.CyberDomain;
  const { PDFDocument, StandardFonts, rgb } = tools;
  const c = {
    navy: rgb(.063, .051, .125), ink: rgb(.12, .09, .22), muted: rgb(.31, .27, .43),
    violet: rgb(.43, .27, .72), lavender: rgb(.92, .89, .99), cyan: rgb(.57, .89, .98),
    white: rgb(1, 1, 1), line: rgb(.82, .78, .91),
  };
  const dateFormat = new Intl.DateTimeFormat('es-PE', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Lima',
  });
  const timeFormat = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima', hourCycle: 'h23',
  });
  const money = amount => 'S/ ' + (amount / 100).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const time = hour => String(hour).padStart(2, '0') + ':00';
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 44;
  const right = pageWidth - margin;
  const paymentLabels = { pending: 'Pendiente en recepción', simulated: 'Pago simulado', recorded: 'Cobro registrado', void: 'Cobro anulado' };
  const statusLabels = {
    confirmed: 'Reserva confirmada', cancelled: 'Anulado', received: 'Pedido recibido',
    preparing: 'En preparación', ready: 'Listo para recoger', delivered: 'Entregado',
  };

  function width(text, font, size) {
    try { return font.widthOfTextAtSize(text, size); }
    catch { return Array.from(text).length * size * .61; }
  }

  function rowsOf(text, font, size, maxWidth) {
    const result = [];
    let row = '';
    for (const word of String(text).trim().split(/\s+/)) {
      const spaced = row ? row + ' ' + word : word;
      if (width(spaced, font, size) <= maxWidth) {
        row = spaced;
        continue;
      }
      if (row) result.push(row);
      row = '';
      for (const character of word) {
        if (row && width(row + character, font, size) > maxWidth) {
          result.push(row);
          row = '';
        }
        row += character;
      }
    }
    if (row) result.push(row);
    return result;
  }

  async function buildPdf(receipt, logoBytes) {
    const documentPdf = await PDFDocument.create();
    const normal = await documentPdf.embedFont(StandardFonts.Helvetica);
    const bold = await documentPdf.embedFont(StandardFonts.HelveticaBold);
    const logo = logoBytes ? await documentPdf.embedPng(logoBytes) : null;
    const detail = receipt.kind === 'booking-detail';
    const booking = receipt.kind === 'booking' || detail;
    const title = detail ? 'Detalle de la reserva' : booking ? 'Comprobante de pago de reserva' : 'Comprobante de pago de confitería';
    documentPdf.setTitle(title + ' ' + receipt.code);
    documentPdf.setCreator('CyberBox');

    let page;
    let y;
    function text(value, x, vertical, size, font = normal, color = c.ink) {
      page.drawText(String(value), { x, y: vertical, size, font, color });
    }
    async function bodyText(value, x, vertical, size, font = normal) {
      try {
        text(value, x, vertical, size, font);
      } catch (error) {
        if (!root.document) throw error;
        const canvas = root.document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const style = (font === bold ? 'bold ' : '') + size * 3 + 'px sans-serif';
        ctx.font = style;
        canvas.width = Math.ceil(ctx.measureText(value).width + 8);
        canvas.height = Math.ceil(size * 4.3);
        ctx.font = style;
        ctx.fillStyle = '#1e1738';
        ctx.fillText(value, 1, size * 3);
        const image = await documentPdf.embedPng(canvas.toDataURL('image/png'));
        page.drawImage(image, { x, y: vertical - (canvas.height / 3 - size), width: canvas.width / 3, height: canvas.height / 3 });
      }
    }
    function rightText(value, x, vertical, size, font = normal, color = c.ink) {
      text(value, x - width(String(value), font, size), vertical, size, font, color);
    }

    function addPage() {
      page = documentPdf.addPage([pageWidth, pageHeight]);
      page.drawRectangle({ x: 0, y: 696, width: pageWidth, height: pageHeight - 696, color: c.navy });
      page.drawRectangle({ x: 0, y: 690, width: pageWidth, height: 6, color: c.violet });
      page.drawRectangle({ x: margin, y: 802, width: 24, height: 2.5, color: c.cyan });
      if (logo) page.drawImage(logo, { x: right - 91, y: 713, width: 91, height: 91 });
      text('CYBERBOX', margin, 778, 16, bold, c.cyan);
      text(title, margin, 741, Math.min(24, 405 * 24 / width(title, bold, 24)), bold, c.white);
      text(receipt.code + '  |  ' + (statusLabels[receipt.status] || receipt.status), margin, 713, 11, normal, c.lavender);
      page.drawLine({ start: { x: margin, y: 42 }, end: { x: right, y: 42 }, thickness: 1, color: c.line });
      text(detail ? 'CyberBox  |  Constancia del turno' : 'CyberBox  |  Constancia interna de pago · Sin validez tributaria', margin, 27, 9, normal, c.muted);
      rightText('Página ' + documentPdf.getPageCount(), right, 27, 9, normal, c.muted);
      y = 660;
    }

    async function wrapped(value, size = 12, maxWidth = right - margin, font = normal) {
      for (const line of rowsOf(value, font, size, maxWidth)) {
        await bodyText(line, margin, y, size, font);
        y -= size + 5;
      }
    }

    addPage();
    const registered = new Date(receipt.created);
    const customer = receipt.customer || {};
    const label = customer.firstName && customer.lastName
      ? customer.firstName + ' ' + customer.lastName : customer.name || 'Cliente';
    const summaryWidth = booking && !detail ? 310 : right - margin;
    text('TITULAR', margin, y, 10, bold, c.violet);
    y -= 20;
    await wrapped(label, 16, summaryWidth, bold);
    await wrapped('ID de cliente: ' + (customer.customerId || 'Sin ID asignado'), 11, summaryWidth);
    if (receipt.documentEnding) await wrapped('DNI: ****' + receipt.documentEnding, 11, summaryWidth);
    await wrapped('Registrado: ' + dateFormat.format(registered) + ' a las ' + timeFormat.format(registered) + ' (hora de Lima)', 10.5, summaryWidth);
    y -= 10;

    if (booking) {
      text('DETALLE DEL TURNO', margin, y, 10, bold, c.violet);
      y -= 19;
      await wrapped([receipt.box, receipt.boxType, dateFormat.format(new Date(receipt.date + 'T12:00:00-05:00'))]
        .filter(Boolean).join('  |  '), 15, summaryWidth, bold);
      await wrapped(time(receipt.start) + ' - ' + time(receipt.start + receipt.hours) + '  |  ' + receipt.players + (receipt.players === 1 ? ' jugador' : ' jugadores'), 12, summaryWidth);
      await wrapped('Tarifa: ' + receipt.plan, 11, summaryWidth);
      await wrapped('Ubicación: ' + (receipt.location || boxLocation(receipt.box)), 11, summaryWidth);
      if (detail) {
        y -= 12;
        text('CONFITERÍA INCLUIDA', margin, y, 10, bold, c.violet);
        y -= 20;
        if (receipt.orderCode) await wrapped('Pedido ' + receipt.orderCode, 11, summaryWidth, bold);
        if (!receipt.lines.length) await wrapped('La reserva se registró sin productos de confitería.');
        for (const item of receipt.lines) {
          if (y < 90) addPage();
          await wrapped(item.count + ' × ' + productLabel(item));
        }
        return documentPdf.save();
      }
      const qr = tools.createQR(receipt.qr, { errorCorrectionLevel: 'M' }).modules;
      const panelSize = 144;
      const moduleSize = panelSize / (qr.size + 8);
      const left = right - panelSize;
      const bottom = 520;
      page.drawRectangle({ x: left, y: bottom, width: panelSize, height: panelSize, borderColor: c.line, borderWidth: 1, color: c.white });
      for (let row = 0; row < qr.size; row++) {
        for (let column = 0; column < qr.size; column++) {
          if (qr.get(row, column)) page.drawRectangle({
            x: left + (column + 4) * moduleSize, y: bottom + (qr.size + 3 - row) * moduleSize,
            width: moduleSize + .01, height: moduleSize + .01, color: c.navy,
          });
        }
      }
      text('Muestra este QR en recepción', left + 8, bottom - 13, 9, bold, c.violet);
      text(receipt.qr, margin, Math.min(y, bottom - 34), 8, normal, c.muted);
      y = Math.min(y, bottom - 42);
    } else {
      await wrapped(receipt.place
        ? 'Pedido separado para ' + receipt.place.box + ' (' + receipt.place.code + ')'
        : 'Pedido para recoger en mostrador', 12, summaryWidth, bold);
    }

    y -= 15;
    function tableHeader() {
      page.drawRectangle({ x: margin, y: y - 6, width: right - margin, height: 24, color: c.lavender });
      text('DETALLE DE LA COMPRA', margin + 8, y + 1, 10, bold, c.violet);
      rightText('IMPORTE', right - 8, y + 1, 10, bold, c.violet);
      y -= 25;
    }
    tableHeader();
    const lines = [
      ...(booking ? [{ name: 'Alquiler del box', amount: receipt.rent }] : []),
      ...receipt.lines.map(item => ({ name: item.count + ' × ' + productLabel(item) + ' a ' + money(item.price), amount: item.price * item.count })),
    ];
    for (const item of lines) {
      for (const [index, line] of rowsOf(item.name, normal, 10.5, 375).entries()) {
        if (y < 104) { addPage(); tableHeader(); }
        await bodyText(line, margin + 8, y, 10.5);
        if (!index) rightText(money(item.amount), right - 8, y, 10.5);
        y -= 16;
      }
      y -= 3;
    }
    if (y < 240) addPage();
    if (booking) {
      const snacks = receipt.lines.reduce((sum, line) => sum + line.price * line.count, 0);
      await wrapped(receipt.lines.length ? 'Subtotal de confitería incluida: ' + money(snacks) : 'Reserva sin productos de confitería.', 10.5, right - margin);
      y -= 4;
    }
    const { base, tax, rate } = taxBreakdown(receipt.amount);
    for (const [label, value] of [['Valor de venta sin IGV', base], ['IGV (' + rate + ' %)', tax]]) {
      text(label, margin + 9, y, 11, bold);
      rightText(money(value), right - 9, y, 11, bold);
      y -= 21;
    }
    page.drawRectangle({ x: margin, y: y - 26, width: right - margin, height: 36, color: c.navy });
    text(booking ? 'Total de reserva' : 'Total del pedido independiente', margin + 10, y - 12, 12, bold, c.white);
    rightText(money(receipt.amount), right - 10, y - 12, 17, bold, c.cyan);
    y -= 46;
    const method = receipt.payment?.method === 'onsite' ? 'Pago en recepción' : 'Pago en línea simulado';
    await wrapped(method + '  |  ' + (paymentLabels[receipt.payment?.status] || 'Por consultar'), 11, right - margin, bold);
    if (receipt.payment?.paidAt) {
      const paidAt = new Date(receipt.payment.paidAt);
      await wrapped('Fecha de pago: ' + dateFormat.format(paidAt) + ' a las ' + timeFormat.format(paidAt) + ' (hora de Lima)', 10);
    }
    await wrapped(booking ? 'Los pedidos de confitería posteriores tienen su propio pago.' : 'Este pago se registra por separado del alquiler del box.', 10);

    return documentPdf.save();
  }

  async function download(receipt) {
    let logoBytes;
    const image = root.document.querySelector('.brand img');
    if (image) {
      try {
        const response = await fetch(image.src);
        if (response.ok) logoBytes = await response.arrayBuffer();
      } catch {
        // El comprobante sigue disponible si no carga el logo.
      }
    }
    const pdf = await buildPdf(receipt, logoBytes);
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const link = root.document.createElement('a');
    link.href = url;
    link.download = 'CyberBox-' + receipt.code + '-' + (receipt.kind === 'booking-detail' ? 'detalle' : 'pago') + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function decodeFrame(source, canvas = root.document.createElement('canvas')) {
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return '';
    const scale = Math.min(1, 960 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return tools.readQR(data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })?.data || '';
  }

  async function readImage(file) {
    if (typeof root.createImageBitmap === 'function') {
      const bitmap = await root.createImageBitmap(file);
      try {
        return decodeFrame(bitmap);
      } finally {
        bitmap.close();
      }
    }
    const source = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const element = new root.Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error('No se pudo abrir la imagen del QR.'));
        element.src = source;
      });
      return decodeFrame(image);
    } finally {
      URL.revokeObjectURL(source);
    }
  }

  const receipts = { buildPdf, download, decodeFrame, readImage };
  if (commonJS) module.exports = receipts;
  else root.CyberReceipts = receipts;
})(globalThis);
