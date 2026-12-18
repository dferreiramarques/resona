// Builds resona-offline.html (one self-contained file) with the same code the
// "descarregar versão offline" button runs in the browser (offline.js), so the
// file attached to each release and the one people download are identical.
//   node scripts/build-offline.js [out.html]
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = process.argv[2] || path.join(root, 'resona-offline.html');

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (/^https?:/.test(url)) return realFetch(url, opts);          // the Google fonts
  const file = path.join(root, url.split('?')[0]);
  const ok = fs.existsSync(file);
  return { ok, status: ok ? 200 : 404, text: async () => fs.readFileSync(file, 'utf8') };
};
globalThis.window = globalThis;
new Function(fs.readFileSync(path.join(root, 'offline.js'), 'utf8'))();

window.ResonaOffline.build().then(html => {
  fs.writeFileSync(out, html);
  const fonts = html.includes('data:font/woff2') ? 'fonts embedded' : 'fonts NOT embedded (no network?)';
  console.log(`${path.basename(out)} · ${(html.length / 1024).toFixed(0)} KB · ${fonts}`);
}).catch(e => { console.error(e); process.exit(1); });
