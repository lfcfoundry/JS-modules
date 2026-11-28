// Copyright (c) 2026 LFC Foundry. MIT License. nextGEQMany on lists of up to 4,096 values with many queries (since 3.1.1: decode once, then a branchless
// search per query) gives the same answers as a plain binary search, for repeats, gaps of every size, queries past the end, and odd query counts.
const EF = require('../elias-fano.js'), assert = require('assert');
let seed = 91; const r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
function lowerBound(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }
EF.ready().then(() => {
  let checks = 0;
  for (let t = 0; t < 1500; t++) {
    const n = 1 + Math.floor(r() * 4200), step = [1, 3, 60, 70000, 2000000][t % 5], a = new Uint32Array(n); let v = Math.floor(r() * 10);
    for (let i = 0; i < n; i++) { v = Math.min(4294967295, v + Math.floor(r() * step)); a[i] = v; }
    const list = EF.open(EF.build(a)), k = 1 + Math.floor(r() * 400), q = new Uint32Array(k);
    for (let j = 0; j < k; j++) q[j] = j % 7 === 0 ? 4294967295 : j % 11 === 0 ? 0 : Math.floor(r() * (a[n - 1] + 100));
    const got = list.nextGEQMany(q), plain = Array.from(q, (x) => list.nextGEQ(x));
    for (let j = 0; j < k; j++) { assert.strictEqual(got[j], lowerBound(a, q[j]), 'list ' + t + ' query ' + j); assert.strictEqual(plain[j], got[j]); checks += 2; }
  }
  console.log('nextGEQMany on short lists: ' + checks + ' checks pass');
});
