// Copyright (c) 2026 LFC Foundry. MIT License.
// Since 2.0.4 a column given as a list that mixes kinds comes back as it was from packColumnsParallel, and tables.pack never drops a value.
'use strict';
const L = require('../lfc-pack.js'); let ok = 0, bad = 0;
const eq = (what, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; if (bad < 9) console.log('WRONG', what, JSON.stringify(a).slice(0, 120), JSON.stringify(b).slice(0, 120)); } };
const kinds = {
  'numbers and empty text': (i) => i % 3 ? i * 1.25 : '', 'number first, one word': (i) => i === 7 ? 'x' : i, 'number first': (i) => i % 3 ? 'w' + i : i, 'text first': (i) => i % 3 ? i : 'w' + i,
  'late text': (i, n) => i === n - 1 ? 'x' : i, 'number and number text': (i) => i % 2 ? i : String(i), 'true and false': (i) => i % 2 === 0, 'true, false, null': (i) => i % 3 ? i % 2 === 0 : null, 'number and true': (i) => i % 3 ? i : true,
  'text and false': (i) => i % 3 ? 'a' + i : false, objects: (i) => ({ a: i }), 'text and object': (i) => i % 3 ? 'a' : { q: i }, lists: (i) => [i, 'b'], 'null, then a mix': (i) => i < 10 ? null : i % 2 ? 'z' : i,
  numbers: (i) => i / 4, 'numbers and null': (i) => i % 4 ? i : null, text: (i) => 't' + i % 50, 'text and null': (i) => i % 4 ? 'q' + i : null, 'all null': () => null,
};
const format = (b) => L.tables.isTableFile(b) ? 3 : 1;
(async () => {
  for (const [name, f] of Object.entries(kinds)) for (const n of [1, 2, 12, 400, 5000]) {
    const c = Array.from({ length: n }, (_, i) => f(i, n)), id = c.map((_, i) => i), vals = c.filter((v) => v !== null), num = vals.every((v) => typeof v === 'number'), text = vals.every((v) => typeof v === 'string'), obj = vals.some((v) => typeof v === 'object');
    const b = await L.packColumnsParallel({ id, c });
    eq(name + ' ' + n, L.unpackRows(b), id.map((i) => ({ id: i, c: c[i] })));
    eq(name + ' ' + n + ' format', format(b), num || text ? 3 : 1);
    for (const how of ['pack', 'packParallel', 'app']) {
      let r, e = null; try { r = how === 'app' ? await L.packColumnsParallel({ id, c }, { app: { a: 1 } }) : await L.tables[how]({ id, c }); } catch (x) { e = x; }
      if (obj) { eq(name + ' ' + n + ' ' + how + ' refused', !!e && /column c holds an object/.test(e.message), true); continue; }
      eq(name + ' ' + n + ' ' + how, e ? String(e) : Array.from(L.tables.read(r, 'c'), (v) => v !== v ? null : v), num ? c : c.map((v) => v === null ? null : String(v)));
    }
  }
  // the first rows stored at the start of a file are the same kind as the whole column, also when the text only starts after them
  const n = 60000, id = Float64Array.from({ length: n }, (_, i) => i), late = Array.from({ length: n }, (_, i) => i === 59000 ? 'x' : i), lateN = Array.from({ length: n }, (_, i) => i < 50000 ? null : i);
  for (const how of ['pack', 'packParallel']) { const R = await L.open(new Blob([await L.tables[how]({ id, late, lateN })])), at = async (k, i, j) => Array.from(await R.readRows(k, i, j), (v) => v !== v ? null : v); eq(how + ' first rows', [await at('late', 0, 2), await at('lateN', 0, 2), await at('late', 58999, 59001), await at('lateN', 58999, 59001)], [['0', '1'], [null, null], ['58999', 'x'], [58999, 59000]]); }
  // the count in a zone map: null cells are counted in a flat block (LAYOUT-SPEC.md 4), the range leaves them out
  const R = await L.open(await L.packRows(Array.from({ length: 5000 }, (_, i) => ({ id: i, a: i % 5 ? i : null })))); eq('zone', R.zone(0, 'a'), { min: 1, max: 4999, count: 5000 });
  if (bad) throw new Error(bad + ' wrong of ' + (ok + bad)); console.log('mixed columns: ' + ok + ' checks right'); process.exit(0);
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
