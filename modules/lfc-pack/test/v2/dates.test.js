// Copyright (c) 2026 LFC Foundry. MIT License.
// Format 2 date-time columns (1.6.0, format 2.2): text columns of one fixed date-time form are stored as numbers and read
// back as the same text, by pack and packParallel alike, as strings and as bytes, through reads of some rows and edits.
'use strict';
const LP = require('../../lfc-pack.js'), T = LP.tables, assert = require('assert');
const minor = (b) => new DataView(b.buffer, b.byteOffset).getUint16(b.length - 6, true);
function col(n, form, nul) {
  const a = [];
  for (let i = 0; i < n; i++) {
    const iso = new Date(1709164800000 + i * 61001 + (i % 7) * 13).toISOString().slice(0, 23);
    let s = iso; if (form === 'space') s = iso.replace('T', ' '); if (form === 'sec') s = iso.slice(0, 19); if (form === 'us') s = iso + '123'; if (form === 'whole') s = iso.slice(0, 19).replace('T', ' ') + '.000000';
    a.push(nul && i % 89 === 3 ? null : s);
  }
  return a;
}
(async () => {
  await LP.init();
  const n = 70000;
  for (const form of ['ms', 'space', 'sec', 'us', 'whole']) for (const nul of [false, true]) {
    const cols = { d: col(n, form, nul), k: Float64Array.from({ length: n }, (_, i) => i % 17) };
    for (const fn of ['pack', 'packParallel']) {
      const f = await T[fn](cols);
      assert.strictEqual(T.describe(f)[0].enc, 'date-time', form + ' ' + fn + ': stored as date-time');
      assert.ok(T.open(f).cols[0].features.includes(14), 'format 3: the date column lists feature 14 (date-time)');   // 2.0
      if (fn === 'pack') assert.strictEqual(minor(T.pack(cols, { oldestReader: '1.8' })), 2, 'a format 2 file with date-times says format 2.2');
      assert.deepStrictEqual(T.read(f, 'd'), cols.d, form + ' ' + fn + ': same text back');
      assert.deepStrictEqual(T.readRows(f, 'd', 65530, 65600), cols.d.slice(65530, 65600), 'some rows');
      const h = T.head(f).cols[0]; assert.strictEqual(h.type, 4, 'head type: date-time kept as text'); assert.strictEqual(h.nulls, nul ? cols.d.filter((x) => x === null).length : 0);
    }
  }
  // a column with few distinct values stays a word list; a column that is not exactly one form stays text; no date column, no 2.2
  const few = { d: Array.from({ length: n }, (_, i) => '2024-03-0' + (1 + i % 9) + 'T00:00:00') }, f1 = T.pack(few);
  assert.notStrictEqual(T.describe(f1)[0].enc, 'date-time'); assert.ok(minor(f1) < 2);
  const odd = col(n, 'ms', false); odd[500] = '2024-02-30T00:00:00.000'; const f2 = T.pack({ d: odd });
  assert.notStrictEqual(T.describe(f2)[0].enc, 'date-time'); assert.deepStrictEqual(T.read(f2, 'd'), odd);
  const pre = col(n, 'ms', false); pre[9] = '1969-12-31T23:59:59.999'; assert.notStrictEqual(T.describe(T.pack({ d: pre }))[0].enc, 'date-time', 'years before 1970 stay text');
  // text given as bytes
  const s = col(n, 'space', false), bs = Buffer.from(s.join('')), st = new Int32Array(n), en = new Int32Array(n); let o = 0; s.forEach((v, i) => { st[i] = o; o += v.length; en[i] = o; });
  const fb = await T.packParallel({ d: { bytes: new Uint8Array(bs), start: st, end: en }, k: new Float64Array(n) });
  assert.strictEqual(T.describe(fb)[0].enc, 'date-time'); assert.deepStrictEqual(T.read(fb, 'd'), s);
  // edits: a few cells (patches) and many (the column is packed again); the file keeps saying 2.2. The new values differ
  // from each other, so the column still meets the date rule (more than 40% of its first 4,096 values differ)
  const base = { d: col(n, 'ms', true), k: Float64Array.from({ length: n }, (_, i) => i) }, f3 = T.pack(base), e = T.edit(f3), want = base.d.slice();
  e.set('d', 7, '2030-01-01T00:00:00.000'); want[7] = '2030-01-01T00:00:00.000'; e.set('d', 8, null); want[8] = null;
  let g = e.save(); assert.deepStrictEqual(T.read(g, 'd'), want); assert.ok(T.open(g).cols[0].features.includes(14));   // 2.0: format 3 lists date-time as a feature
  for (let i = 0; i < 5000; i++) { const v = new Date(1935000000000 + i * 7001).toISOString().slice(0, 23); e.set('d', 100 + i, v); want[100 + i] = v; }
  g = e.save(); assert.deepStrictEqual(T.read(g, 'd'), want); assert.ok(T.open(g).cols[0].features.includes(14));   // 2.0: format 3 lists date-time as a feature
  // timestamp holders: saved from their numbers, the same file as their text given as strings (both Save paths)
  for (const [unit, fmt, mk] of [['s', undefined, (i) => 1709164800 + i * 61], ['ms', 'YYYY-MM-DD HH:MM:SS.fff', (i) => 1709164800000 + i * 61001], ['us', 'YYYY-MM-DDTHH:MM:SS.ffffff', (i) => 1709164800000000 + i * 61000123], ['s', undefined, (i) => 1709164800 + (i % 50) * 61]]) {
    const v = Float64Array.from({ length: n }, (_, i) => i % 97 === 3 ? NaN : mk(i)), ts = { kind: 'ts', unit, values: v }; if (fmt) ts.fmt = fmt;
    const k = Float64Array.from({ length: n }, (_, i) => i % 13), a = T.pack({ d: ts, k }), txt = T.read(a, 'd');
    // (2.0) the first-rows part is packed from each input's own first 64 values (numbers here, text there), so the table is
    // compared without it; its first rows read the same either way
    globalThis.__NOHEAD = true; const a0 = T.pack({ d: ts, k }), b0 = T.pack({ d: txt, k }); globalThis.__NOHEAD = false;
    assert.deepStrictEqual(Buffer.from(b0), Buffer.from(a0), unit + ': same file as the text');
    assert.deepStrictEqual(T.readRows(T.pack({ d: txt, k }), 'd', 0, 60), T.readRows(a, 'd', 0, 60), unit + ': same first rows');
    assert.deepStrictEqual(Buffer.from(await T.packParallel({ d: ts, k })), Buffer.from(a), unit + ': packParallel the same');
  }
  T.closePool();
  // read side (1.6.0): dates far outside the bulk (outside the directly looked-up window), nulls, and milliseconds
  { const n = 50000, a = [];
    for (let i = 0; i < n; i++) { const t = i % 5000 === 0 ? Date.UTC(1971, 0, 1, 0, 0, i % 60) : i % 7777 === 0 ? Date.UTC(2099, 11, 31, 23, 59, 59) : Date.UTC(2023, 0, 1) + ((i * 7919) % 2000000) * 1000; a.push(i % 999 === 0 ? null : new Date(t).toISOString().slice(0, 19).replace('T', ' ')); }
    assert.deepStrictEqual(T.readAll(T.pack({ d: a })).d, a);
    const ms = a.map((s, i) => s && s + '.' + String(i % 1000).padStart(3, '0'));
    assert.deepStrictEqual(T.readAll(T.pack({ d: ms })).d, ms); }
  console.log('format 2 date-times: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
