// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/sheet-open/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/../../open-any/test/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.SheetOpen = require('../sheet-open.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  for (const [f, k] of [['book.xls', 'xls'], ['book.ods', 'ods']]) await ok(f, async () => { A.equal(await SheetOpen.kind(blob(f)), k); const r = await SheetOpen.open(blob(f)); A.equal(r.sheets.length, 2); A.equal(r.sheets[0].rows, 3); A.match(await r.sheets[0].csv.text(), /^County,State,Visits,Opened\nWashtenaw,Michigan,120,/); });
  await ok('XML records', async () => { const r = await SheetOpen.open(blob('recs.xml')); A(r.sheets[0].rows >= 1); });
  await ok('merged cells in a web page table keep their columns', async () => { const r = await SheetOpen.open(blob('page.html')); A.match(await r.sheets[0].csv.text(), /Kent & co,1,2\nKent & co,3,4/); });
  await ok('a file that is none of these is not guessed', async () => A.equal(await SheetOpen.kind(blob('p.jpg')), null));
  await ok('hidden cells leave with their headings, the word hidden in a class or title does not count', async () => { const r = await SheetOpen.open(new Blob(['<!doctype html><table><tr><th>N</th><th style="display:none">Id</th><th class="x hidden y">V</th></tr><tr><td>a</td><td style="display:none"><b>7</b></td><td title="has hidden fees">5</td></tr><tr><td>b</td><td hidden>8</td><td>6</td></tr></table>']), 'a.html'); A.match(await r.sheets[0].csv.text(), /^N,V\r?\na,5\r?\nb,6/); });
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
