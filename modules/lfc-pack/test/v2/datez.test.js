// Copyright (c) 2026 LFC Foundry. MIT License.
// Format 3 date-time columns that end in Z or hold years before 1970 (feature 25): stored as numbers, every text back exactly,
// in WebAssembly and in plain JavaScript; anything that is not one exact form stays text.
'use strict';
const LP = require('../../lfc-pack.js'), T = LP.tables, K = T._core, assert = require('assert');
let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const p = (x, k) => String(x).padStart(k, '0');
function stamp(y, form, z) {
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0), mo = 1 + (rnd() * 12 | 0), d = 1 + (rnd() * [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] | 0);
  let s = p(y, 4) + '-' + p(mo, 2) + '-' + p(d, 2) + (form.sep || 'T') + p(rnd() * 24 | 0, 2) + ':' + p(rnd() * 60 | 0, 2) + ':' + p(rnd() * 60 | 0, 2);
  if (form.fr) s += '.' + (form.whole ? '0'.repeat(form.fr) : p(rnd() * 10 ** form.fr | 0, form.fr));
  return s + (z ? 'Z' : '');
}
const FORMS = { sec: {}, ms: { fr: 3 }, us: { fr: 6 }, space: { sep: ' ', fr: 3 }, spaceSec: { sep: ' ' }, spaceUs: { sep: ' ', fr: 6 }, whole: { fr: 6, whole: 1 } };
const enc = (f) => T.describe(f)[0].enc, feats = (f) => T.open(f).cols[0].features || [];
(async () => {
  await LP.init();
  const n = 5000;
  for (const name in FORMS) for (const z of [true, false]) for (const old of [true, false]) for (const nul of [false, true]) {
    const lo = !old ? 1970 : FORMS[name].fr === 6 ? 1700 : 1, hi = FORMS[name].fr === 6 ? 2250 : 9999, d = [];
    for (let i = 0; i < n; i++) d.push(nul && i % 89 === 3 ? null : stamp(lo + (rnd() * (hi - lo + 1) | 0), FORMS[name], z));
    const at = Int32Array.from({ length: 700 }, (_, i) => i * 7), few = Int32Array.from([0, 3, 4, 4999]);
    for (const quickOpen of [false, true]) for (const fn of ['pack', 'packParallel']) {
      const tag = [name, z, old, nul, quickOpen, fn].join(' '), f = await T[fn]({ d }, { quickOpen });
      assert.strictEqual(enc(f), 'date-time', tag); assert.strictEqual(feats(f).includes(25), z || old, tag + ': feature 25 only where needed');
      assert.strictEqual(feats(f).includes(23), quickOpen && T.open(f).cols[0].e.params[1] === 23, tag);
      assert.deepStrictEqual(T.read(f, 'd'), d, tag); assert.deepStrictEqual(T.readRows(f, 'd', 100, 900), d.slice(100, 900), tag); assert.deepStrictEqual(T.readRows(f, 'd', 3, 9), d.slice(3, 9), tag);
      for (const a of [at, few]) assert.deepStrictEqual(Array.from(K.readRowsAt(f, 'd', a)), Array.from(a, (r) => d[r]), tag);
      if (fn === 'pack') {   // plain JavaScript: the same file, the same texts
        globalThis.__NOTEXTW = 1; const g = T.pack({ d }, { quickOpen }); assert.ok(Buffer.from(g).equals(Buffer.from(f)), tag + ': same file without WebAssembly');
        assert.deepStrictEqual(T.read(g.slice(), 'd'), d, tag); assert.deepStrictEqual(Array.from(K.readRowsAt(g, 'd', few)), Array.from(few, (r) => d[r]), tag); globalThis.__NOTEXTW = 0;
      }
      assert.strictEqual(T.head(f).cols[0].type, 4, tag); if (quickOpen && FORMS[name].fr !== 6) assert.strictEqual(T.open(f).cols[0].e.params[1], 23, tag + ': rows read directly');
    }
    if (z || old) { const f2 = T.pack({ d }, { oldestReader: '1.8' }); assert.notStrictEqual(enc(f2), 'date-time', 'a format 2 file keeps text'); assert.deepStrictEqual(T.read(f2, 'd'), d); }
    // text given as bytes
    const live = d.filter((x) => x !== null), B = Buffer.from(live.join('')), st = new Int32Array(live.length), en = new Int32Array(live.length); let o = 0; live.forEach((v, i) => { st[i] = o; o += v.length; en[i] = o; });
    const fb = T.pack({ d: { bytes: new Uint8Array(B), start: st, end: en } }); assert.strictEqual(enc(fb), 'date-time'); assert.deepStrictEqual(T.read(fb, 'd'), live);
  }
  // one odd value anywhere keeps the whole column as text, and it comes back as written
  const ODD = ['2020-01-01T00:00:00', '2020-01-01T00:00:00z', '2020-01-01T00:00:00.0Z', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00+00:00', '2020-01-01 00:00:00Z', '2020-02-30T00:00:00Z', '1900-02-29T00:00:00Z', '2020-01-01T24:00:00Z', '2020-01-01T00:00:60Z',
    '2020-13-01T00:00:00Z', '0000-01-01T00:00:00Z', '2020-1-01T00:00:000Z', '', 'n/a', '2020-01-01T00:00:0\u0660Z', '2020-01-01T00:00:00ZZ', ' 2020-01-01T00:00:0Z', '2020/01/01T00:00:00Z', '-020-01-01T00:00:00Z'];
  for (const x of ODD) for (const where of [0, 1, 2500, n - 1]) for (const quickOpen of [false, true]) {
    const d = Array.from({ length: n }, () => stamp(1950 + (rnd() * 90 | 0), FORMS.sec, true)); d[where] = x;
    const f = T.pack({ d }, { quickOpen }); assert.notStrictEqual(enc(f), 'date-time', x + ' at ' + where); assert.deepStrictEqual(T.read(f, 'd'), d);
  }
  // sorted, linked, edited, joined
  const s = Array.from({ length: 70000 }, (_, i) => new Date(-2e12 + i * 61000000).toISOString()), cols = { d: s, e: s.slice(), k: Float64Array.from(s, (_, i) => i) };
  for (const quickOpen of [false, true]) {
    let f = await T.packParallel(cols, { quickOpen }); assert.deepStrictEqual(T.read(f, 'e'), s); assert.deepStrictEqual(T.readRows(f, 'd', 65500, 65600), s.slice(65500, 65600));
    assert.deepStrictEqual(T.read(T.pack({ d: s }, { quickOpen, pairs: true }), 'd'), s);
  }
  // edits: a few cells, then many; an unlike text makes the column text again, everything back as written
  for (const quickOpen of [false, true]) {
    const d = s.slice(0, 5000), f = T.pack({ d, k: new Float64Array(5000) }, { quickOpen }), e = T.edit(f), w = d.slice();
    e.set('d', 7, '1931-05-06T07:08:09.123Z'); w[7] = '1931-05-06T07:08:09.123Z'; e.set('d', 8, null); w[8] = null; let g = e.save(); assert.deepStrictEqual(T.read(g, 'd'), w); assert.ok(T.open(g).cols[0].features.includes(25));
    for (let i = 0; i < 2000; i++) { const v = new Date(-9e11 + i * 7001).toISOString(); e.set('d', 100 + i, v); w[100 + i] = v; } g = e.save(); assert.deepStrictEqual(T.read(g, 'd'), w); assert.ok(T.open(g).cols[0].features.includes(25));
    e.set('d', 9, 'about noon'); w[9] = 'about noon'; g = e.save(); assert.deepStrictEqual(T.read(g, 'd'), w);
  }
  T.closePool(); console.log('Z and pre-1970 date-times: all forms, odd values, bytes, both threads pass');
})().catch((e) => { console.error(e); process.exit(1); });
