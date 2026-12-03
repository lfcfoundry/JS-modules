// Copyright (c) 2026 LFC Foundry. MIT License.
// lfc-pack 1.2.3 keeps only the memory-compression pieces format 2 calls: its pack must give the same bytes as memory-compression.js and its unpack the same values (made-up data).
// Run: node modules/lfc-pack/test/v2/mcslim.test.js
'use strict';
const assert = require('assert');
const T = require('../../lfc-pack.js').tables, F = require('../../../memory-compression/memory-compression.js');
(async () => {
  const S = T._core._i.M(); await F.ready(); await S.ready();
  let seed = 1; const R = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const gens = {
    ints: (n) => Array.from({ length: n }, () => Math.floor(R() * 1000)), big: (n) => Array.from({ length: n }, () => Math.floor(R() * 1e15)),
    dec2: (n) => Array.from({ length: n }, () => Math.round(R() * 1e6) / 100), noise: (n) => Array.from({ length: n }, () => R() * 1e3), cnst: (n) => Array(n).fill(7.5),
    ts: (n) => Array.from({ length: n }, (_, i) => 1.7e12 + i * 977 + Math.floor(R() * 50)), nan: (n) => Array.from({ length: n }, (_, i) => i % 7 ? i : NaN),
    neg0: (n) => Array.from({ length: n }, (_, i) => i % 5 ? -i / 4 : -0), mix: (n) => Array.from({ length: n }, (_, i) => i % 3 ? Math.floor(R() * 100) : R()),
    rare: (n) => Array.from({ length: n }, () => R() < 0.01 ? 1e300 : Math.floor(R() * 10)), f32: (n) => Array.from({ length: n }, () => Math.fround(R() * 100))
  };
  const same = (a, b) => a.length === b.length && Array.prototype.every.call(a, (x, i) => Object.is(x, b[i]));
  for (const g in gens) for (const n of [1, 6, 7, 63, 64, 100, 1023, 1024, 8193, 65536]) {
    const v = Float64Array.from(gens[g](n)), a = F.pack(v, { mode: 'balanced' }), b = S.pack(v, { mode: 'balanced' });
    assert.ok(Buffer.from(a).equals(Buffer.from(b)), 'bytes ' + g + ' ' + n);
    assert.ok(same(S.unpack(a), v), 'values ' + g + ' ' + n);
    const i1 = new Float64Array(n), i2 = new Float64Array(n), r1 = S.unpack(a, { into: i1 }), r2 = F.unpack(a, { into: i2 });
    assert.ok(same(i1, i2) && (r1 === i1) === (r2 === i2), 'into ' + g + ' ' + n);
  }
  console.log('slim memory-compression: same bytes and values as the full module on 110 pages');
  process.exit(0);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
