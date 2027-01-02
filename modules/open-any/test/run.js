// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/open-any/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.ZipOpen = require('../../zip-open/zip-open.js'); globalThis.SqliteOpen = require('../../sqlite-open/sqlite-open.js'); globalThis.ParquetOpen = require('../../parquet-open/parquet-open.js'); globalThis.JsonOpen = require('../../json-open/json-open.js'); globalThis.SheetOpen = require('../../sheet-open/sheet-open.js'); globalThis.ShapeOpen = require('../../shape-open/shape-open.js'); globalThis.PhotoOpen = require('../../photo-open/photo-open.js'); globalThis.DocOpen = require('../../doc-open/doc-open.js'); globalThis.OpenAny = require('../open-any.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  const t = async (f, n) => (await OpenAny.open(Object.assign(blob(f), { name: f }))).items.filter(i => i.kind === 'table')[n || 0];
  for (const f of ['r.pdf', 'd.docx', 'd.odt', 'd.rtf', 's.pptx', 'w.pdf']) await ok(f + ' gives its table', async () => A.match(await (await t(f)).csv.text(), /^County,State,Visits\nWashtenaw,Michigan,120\n/));
  for (const f of ['book.xls', 'book.ods', 'book.xlsx', 'book.html']) await ok(f + ' gives its first sheet', async () => { const x = await t(f); A.equal(x.rows, 3); A.match(await x.csv.text(), /Washtenaw,Michigan,120/); });
  for (const f of ['a.kml', 'a.gpx', 'a.topojson', 'a.wkt', 'a.gpkg']) await ok(f + ' gives shapes', async () => { const r = await OpenAny.open(blob(f)); A.equal(r.items[0].kind, 'shapes'); A(r.items[0].features.length); });
  await ok('photos come back together', async () => { const r = await OpenAny.open(['p.jpg', 'p.png', 'p.webp'].map(f => ({ path: f, blob: blob(f) }))); A.equal(r.items.length, 1); A.equal(r.items[0].photos.length, 3); });
  await ok('a bad file is named and the rest still open', async () => { const r = await OpenAny.open([{ path: 'x.7z', blob: new Blob(["7z\xbc\xaf'\x1c".split('').map(c => c.charCodeAt(0))].map(a => Uint8Array.from(a))) }, { path: 'e.csv', blob: new Blob([]) }, { path: 'g.csv', blob: new Blob(['a,b\n1,2\n3,4\n']) }]); A.equal(r.items.length, 1); A.equal(r.left.length, 2); A.match(r.left.map(x => x.why).join(), /7-Zip/); A.match(r.left.map(x => x.why).join(), /empty/); });
  await ok('pasted text is a table', async () => { const r = await OpenAny.open('City\tPeople\nDetroit\t639111\nFlint\t81252\n'); A.equal(r.items[0].kind, 'table'); A.equal(r.items[0].rows, 2); });
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
