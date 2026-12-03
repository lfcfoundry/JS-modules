// Copyright (c) 2026 LFC Foundry. MIT License.
// lfc-pack-format1.js (since 1.2.5): format 1 bytes identical to lfc-pack.js, helper workers work, format 2 files refused plainly (made-up data).
// Run: node modules/lfc-pack/test/format1.cjs
'use strict';
const assert = require('assert');
const F1 = require('../lfc-pack-format1.js'), J = require('../lfc-pack.js');
(async () => {
  await F1.init(); await J.init();
  assert.ok(F1.format1Only && !F1.tables && J.tables, 'format1Only set, no tables');
  const n = 30000, cols = { a: Float64Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 9) * 1e5) / 100), b: Array.from({ length: n }, (_, i) => 'k' + (i % 211)), c: Float64Array.from({ length: n }, (_, i) => i * 7) };
  const x = await F1.packBlock(cols, { share: false }), y = await J.packBlock(cols, { share: false });
  assert.ok(Buffer.from(x).equals(Buffer.from(y)), 'packBlock: same bytes as lfc-pack.js');
  const p = await F1.packColumnsParallel(cols, { workers: 2 });
  assert.ok(!J.tables.isTableFile(p), 'packColumnsParallel writes format 1 here');
  const back = await F1.unpackColumnsParallel(p);
  assert.deepStrictEqual(Array.from(back.c), Array.from(cols.c)); assert.deepStrictEqual(Array.from(back.b), cols.b);
  const rows = Array.from({ length: 2000 }, (_, i) => JSON.stringify({ id: i, t: 'r' + (i % 7) })).join('\n') + '\n';
  const fa = await F1.pack(rows), fb = await J.pack(rows);
  assert.ok(Buffer.from(fa).equals(Buffer.from(fb)), 'pack: same bytes as lfc-pack.js');
  const t2 = J.tables.pack(cols);
  assert.ok(F1.isTableFile(t2));
  assert.throws(() => F1.unpackRows(t2), /format 2 table file and lfc-pack-format1\.js reads format 1 only/);
  assert.throws(() => F1.unpackColumns(t2), /format 1 only/);
  await assert.rejects(Promise.resolve().then(() => F1.unpackColumnsParallel(t2)), /format 1 only/);
  console.log('format1: same bytes as lfc-pack.js, helpers work, format 2 refused');
  process.exit(0);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
