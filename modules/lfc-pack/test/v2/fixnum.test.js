// Copyright (c) 2026 LFC Foundry. MIT License.
// Pass/fail checks (no timing) for the number layout of quickOpen files (format 3, column feature 23): every value back bit for bit
// from whole, part and scattered reads, after edits, and damaged pages refused.
// node modules/lfc-pack/test/v2/fixnum.test.js   (OUT=dir also writes the file and its values for the Go and Python readers)
const assert = require('assert'), fs = require('fs'), LP = require('../../lfc-pack.js'), T = LP.tables;
let sd = 7; const rnd = () => (sd = Math.imul(sd ^ sd >>> 15, 1 | sd) + 0x6D2B79F5 | 0, (sd >>> 0) / 4294967296);
const same = (x, y) => Object.is(x, y);
(async () => {
  await LP.init(); T.pack({ a: [1] }); const K = T._core;
  for (const n of [1, 127, 128, 129, 5000, 65536, 65537, 140001]) {
    const C = {}, F = (g) => Float64Array.from({ length: n }, (_, i) => g(i));
    for (const w of [1, 7, 8, 24, 25, 31, 32, 33, 40, 51]) { C['w' + w] = F(() => Math.floor(rnd() * 2 ** w)); C['e' + w] = F((i) => i % 5 === 2 ? NaN : Math.floor(rnd() * 2 ** w)); C['full' + w] = F((i) => i % 128 === 0 ? 0 : i % 128 === 1 ? 2 ** w - 1 : i % 3 ? NaN : 5); }
    C.neg = F((i) => -1 - (i * 37 % 100003)); C.cents = F((i) => Math.round(rnd() * 1e7 - 5e6) / 100); C.nine = F(() => Math.round(rnd() * 1e9) / 1e9); C.same = F(() => 12.5); C.none = F(() => NaN);
    C.half = F((i) => i < n / 2 ? NaN : i / 4); C.steps = F((i) => 1.6e12 + i * 1000); C.edge = F((i) => i % 2 ? 4503599627370495 : 4503599627370494); C.wide = F((i) => i % 2 ? 4503599627370495 : -4503599627370495); C.plain = F(() => rnd()); C.zero = F((i) => i % 9 ? 1 : -0); C.big = F((i) => i % 9 ? 1e300 : Infinity);
    C.odd = F((i) => i % 700 === 3 ? Math.PI * i : i % 1900 === 5 ? -0 : i % 2500 === 9 ? 1e300 : Math.round(rnd() * 1e6) / 100); C.oddHoles = F((i) => i > 200 && i < 600 ? NaN : i % 128 === 0 && i % 3 === 0 ? 1 / 3 : i % 4 ? i / 2 : NaN);   // a few values no power of ten holds
    const f = T.pack(C, { quickOpen: true }), p = await T.packParallel(C, { quickOpen: true, workers: 2 }), h = K.open(f); assert.deepStrictEqual(Buffer.from(p), Buffer.from(f), 'helpers write the same file');
    for (const k of ['w7', 'e40', 'neg', 'cents', 'half', 'steps', 'none', 'wide']) assert.strictEqual(h.cols[h.byName[k]].e.enc, 23, k); if (n >= 5000) for (const k of ['odd', 'oddHoles']) assert.strictEqual(h.cols[h.byName[k]].e.enc, 23, k); for (const k of ['plain', 'big']) if (n > 9) assert.notStrictEqual(h.cols[h.byName[k]].e.enc, 23, k);
    const at = Int32Array.from(new Set([0, n - 1, ...Array.from({ length: 400 }, () => Math.floor(rnd() * n))])).sort(), a = Math.floor(n / 3), b = Math.min(n, a + 700);
    for (const k in C) {
      const w = K.readRows(f, k, 0, n, h), q = K.readRows(f, k, a, b, h), s = K.readRowsAt(f, k, at, h);
      for (let i = 0; i < n; i++) if (!same(w[i], C[k][i])) assert.fail(k + ' whole ' + n + ' row ' + i + ': ' + w[i] + ' not ' + C[k][i]);
      for (let i = a; i < b; i++) if (!same(q[i - a], C[k][i])) assert.fail(k + ' part ' + n + ' row ' + i); at.forEach((r, i) => { if (!same(s[i], C[k][r])) assert.fail(k + ' scattered ' + n + ' row ' + r); });
    }
    if (n === 5000 || n === 65537) {
      const ed = T.edit(f); ed.set('w7', 3, 999.5); ed.set('e40', 4, null); const g = ed.save(), hg = K.open(g), wx = K.readRows(g, 'w7', 0, n, hg), ex = K.readRowsAt(g, 'e40', Int32Array.from([3, 4, 5]), hg);
      assert.strictEqual(wx[3], 999.5); assert.strictEqual(wx[4], C.w7[4]); assert.ok(ex[1] !== ex[1]); assert.ok(same(ex[0], C.e40[3]) && same(ex[2], C.e40[5]));
      for (const k of ['cents', 'half', 'odd']) for (const j of [0, 1, 2, 4, 7, 11, -1]) {   // a changed page is refused: at once, or by the check after a scattered read
        const d = f.slice(), rf = h.cols[h.byName[k]].e.refs[0]; d[rf[0] + (j < 0 ? rf[1] - 9 : j)] ^= 0x55; const hd = K.open(d); let hit = false;
        try { K.readRowsAt(d, k, at, hd); await K.checked(hd); } catch (e) { hit = /damaged file/.test(e.message); } assert.ok(hit, 'damage found ' + k + ' ' + j);
        assert.throws(() => K.readRows(d.slice(), k, 0, n), /damaged file/); }
    }
    if (process.env.OUT && n > 60000 && n < 66000) { fs.writeFileSync(process.env.OUT + '/fix' + n + '.lfc', f); const o = {}; for (const k in C) o[k] = Buffer.from(C[k].buffer).toString('hex'); fs.writeFileSync(process.env.OUT + '/fix' + n + '.json', JSON.stringify(o)); }
  }
  console.log('quickOpen numbers: all checks passed'); process.exit(0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
