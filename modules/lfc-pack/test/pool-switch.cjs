// Copyright (c) 2026 LFC Foundry. MIT License.
// Reads that overlap with different helper counts: the helpers of the first read were closed in the middle of it, and it never answered (up to 2.0.4).
const L = require(process.env.LFC_PACK_FILE || '../lfc-pack.js'), assert = require('assert');
const guard = (p, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what + ' never answered')), 8000); })]).finally(() => clearTimeout(t)); };
(async () => {
  await L.init();
  const rows = Array.from({ length: 60000 }, (_, i) => ({ a: i, b: 'x' + i % 99, c: i / 4 })), f = L.pack(rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { blockBytes: 200000 });
  const cols = (c) => { assert.ok(c.a.length === 60000 && c.a[59999] === 59999 && c.b[100] === 'x1' && c.c[7] === 1.75); }, list = (r) => { assert.ok(r.length === 60000 && r[59999].a === 59999 && r[100].b === 'x1' && r[7].c === 1.75); };
  for (const [name, ok] of [['unpackColumnsParallel', cols], ['unpackRowsParallel', list]]) {
    ok(await L[name](f, { workers: 2, _b38: 1 })); await new Promise((r) => setTimeout(r, 30));   // the first read starts the helpers
    for (let i = 0; i < 4; i++) (await guard(Promise.all([2, 3, 2, 1, 3].map((w) => L[name](f, { workers: w, _b38: 1 }))), name)).forEach(ok);
  }
  console.log('ok   overlapping reads with different helper counts all answer'); process.exit(0);
})().catch((e) => { console.log('FAIL', e && e.message || e); process.exit(1); });
