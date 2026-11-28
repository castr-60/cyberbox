'use strict';

module.exports = {
  PDFDocument: require('pdf-lib').PDFDocument,
  StandardFonts: require('pdf-lib').StandardFonts,
  rgb: require('pdf-lib').rgb,
  createQR: require('qrcode/lib/core/qrcode').create,
  readQR: require('jsqr'),
};
