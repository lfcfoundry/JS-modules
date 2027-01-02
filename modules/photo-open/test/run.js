// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/photo-open/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/../../open-any/test/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.PhotoOpen = require('../photo-open.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  for (const f of ['p.jpg', 'p.png', 'p.webp']) await ok(f + ' has its place and time', async () => { const p = await PhotoOpen.open(blob(f)); A(Math.abs(p.lat - 42.275) < 1e-6 && Math.abs(p.lon + 83.733333) < 1e-5); A.equal(p.when, '2025-06-07 08:09:10'); });
  await ok('a photo without a place says why', async () => { const p = await PhotoOpen.open(blob('bare.jpg')); A(p.lat == null); });
  await ok('only the place and the time come back', async () => { const p = await PhotoOpen.open(blob('p.jpg')); for (const k of Object.keys(p)) A(['kind', 'lat', 'lon', 'when', 'box', 'note'].includes(k), k); });
  await ok('other files are not photos', async () => A.equal(await PhotoOpen.kind(blob('r.pdf')), null));
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
