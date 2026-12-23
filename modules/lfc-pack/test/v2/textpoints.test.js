// Copyright (c) 2026 LFC Foundry. MIT License.
// Pass/fail checks (no timing) for the starting points of text columns in quickOpen files (format 3, jump part): the same text
// from scattered reads with and without them, after edits, and damaged points refused.
// node modules/lfc-pack/test/v2/textpoints.test.js
const assert = require('assert'), LP = require('../../lfc-pack.js'), T = LP.tables;
let sd = 7; const rnd = () => (sd = Math.imul(sd ^ sd >>> 15, 1 | sd) + 0x6D2B79F5 | 0, (sd >>> 0) / 4294967296);
(async () => {
  await LP.init(); T.pack({ a: [1] }); const K = T._core;
  for (const n of [16383, 16384, 16385, 65536, 65537, 65536 + 1023, 65536 + 1024, 140001]) {
    const F = (g) => Array.from({ length: n }, (_, i) => g(i)), big = 'x'.repeat(20000), C = {
      plain: F((i) => 'row ' + i + ' ' + (rnd() * 1e6 | 0)), holes: F((i) => i % 3 === 1 ? null : 'v' + i + 'e' + (rnd() * 1e6 | 0)), none: F(() => null), last: F((i) => i === n - 1 ? 'end' : null), few: F((i) => i % 900 ? null : 'only ' + i),
      long: F((i) => i % 5000 === 7 ? big + i : i % 11 === 0 ? '' : 'caf\u00e9 \u4e16 ' + i + 'y'.repeat(i % 200)), words: F(() => 'word ' + (rnd() * 6000 | 0)), wordsHoles: F((i) => i % 4 ? 'w\u00fc ' + (rnd() * 3000 | 0) : null), num: Float64Array.from({ length: n }, (_, i) => i * 7) };
    const f = T.pack(C, { quickOpen: true }), p = await T.packParallel(C, { quickOpen: true, workers: 2 }), h = K.open(f); assert.deepStrictEqual(Buffer.from(p), Buffer.from(f), 'helpers write the same file');
    const part = h.parts.find((x) => x.kind === 6), L = part ? new DataView(f.buffer, f.byteOffset + part.off, 4).getUint32(0, true) : 0, ix = part ? JSON.parse(Buffer.from(f.subarray(part.off + 4, part.off + 4 + L)).toString()) : {};
    if (n >= 16384) for (const k of ['plain', 'holes', 'long', 'words', 'wordsHoles']) assert.ok(ix[k], k + ' has starting points ' + n); if (n >= 16384) for (const k of ['holes', 'few', 'last']) assert.ok(ix[k] && ix[k].n, k + ' has empty-row counts ' + n);
    const sets = [[0], [n - 1], [0, 63, 64, 65, 127, 128, n - 2, n - 1], [64, 64, 64, 65, 65, 640, 640], Array.from({ length: 60 }, () => Math.floor(rnd() * n)), Array.from({ length: 900 }, () => Math.floor(rnd() * n))].map((s) => Int32Array.from(s).sort());
    const check = (g, D, why) => { const hg = K.open(g); for (const k in D) for (const at of sets) { const s = K.readRowsAt(g, k, at, hg); at.forEach((r, i) => { if (!Object.is(s[i], D[k][r])) assert.fail(why + ' ' + k + ' ' + n + ' row ' + r + ': ' + s[i]); }); } };
    check(f, C, 'with points'); globalThis.__NOTXTIX = true; check(f, C, 'points not read'); check(T.pack(C, { quickOpen: true }), C, 'points not written'); globalThis.__NOTXTIX = false;
    if (n === 16385 || n === 65537) {
      const ed = T.edit(f), D = {}; for (const k in C) D[k] = C[k].slice(); const t = 'a much longer value than before '.repeat(9);
      for (const [k, r] of [['plain', 5], ['holes', 6], ['words', 9], ['long', 64]]) { ed.set(k, r, t + k); D[k][r] = t + k; } ed.set('holes', 3, null); D.holes[3] = null;
      check(ed.save(), D, 'after edits');
      for (const [k, j] of [['plain', 0], ['holes', 0], ['words', 0], ['holes', 'n']]) { const E = ix[k][j], d = f.slice(); d[part.off + 4 + L + E[0] + 9] ^= 0x55; const hd = K.open(d); assert.throws(() => K.readRowsAt(d, k, sets[4], hd), /damaged file/, 'damaged points ' + k); }
    }
  }
  console.log('text starting points: all checks passed'); process.exit(0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
