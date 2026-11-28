'use strict';

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

async function build() {
  const root = path.join(__dirname, '..');
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['scripts/receipt-tools.js'],
    outfile: 'dist/receipt-tools.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'CyberReceiptTools',
    minify: true,
    legalComments: 'none',
    supported: { 'template-literal': false },
    metafile: true,
  });
  const packages = new Set();
  for (const file of Object.keys(result.metafile.inputs)) {
    const match = file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (match) packages.add(match[1]);
  }
  const licenses = [...packages].sort().flatMap(name => {
    const folder = path.join(root, 'node_modules', name);
    const files = fs.readdirSync(folder).filter(file => /^(license|licence|copying)(\..*)?$/i.test(file));
    return files.map(file => name + '\n\n' + fs.readFileSync(path.join(folder, file), 'utf8').split(/\r?\n/).map(line => line.trimEnd()).join('\n').trimEnd());
  });
  fs.writeFileSync(path.join(root, 'dist/receipt-licenses.txt'), licenses.join('\n\n---\n\n') + '\n');
}

build().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
