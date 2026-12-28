// Dağıtım paketi üretir: JS dosyalarını karıştırır (obfuscation) ve dist/ klasörüne yazar.
// Kullanım:  npm install   &&   node build.js [hedef_klasör]
// Kaynak dosyalar okunur kalır; sadece dağıtılan kopya karıştırılır.
const fs = require('fs');
const path = require('path');
const JO = require('javascript-obfuscator');

const SRC = __dirname;
const OUT = process.argv[2] || path.join(SRC, 'dist');
const JS = ['xlsx.js', 'xls.js', 'mapper.js', 'license.js', 'content.js', 'auto.js', 'page.js', 'restr_page.js', 'bg.js'];
const COPY = ['manifest.json', 'KURULUM.md'];

// NOT: renameGlobals/renameProperties KAPALI olmalı — window.JQR, window.JQRLic ve
// postMessage anahtarları ('__jqr' vb.) korunmalı, yoksa dosyalar birbirini bulamaz.
const opts = {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  renameProperties: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  splitStrings: true,
  splitStringsChunkLength: 8,
  numbersToExpressions: true,
  simplify: true,
  controlFlowFlattening: false, // güvenli/hızlı kalsın
  deadCodeInjection: false,
  selfDefending: false,
  disableConsoleOutput: false,
  target: 'browser',
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

JS.forEach((f) => {
  const code = fs.readFileSync(path.join(SRC, f), 'utf8');
  const out = JO.obfuscate(code, opts).getObfuscatedCode();
  fs.writeFileSync(path.join(OUT, f), out);
  console.log('obf  ', f, '(' + code.length + ' → ' + out.length + ')');
});
COPY.forEach((f) => { fs.copyFileSync(path.join(SRC, f), path.join(OUT, f)); console.log('copy ', f); });

console.log('\nDist hazır:', OUT);
