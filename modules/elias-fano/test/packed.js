// Copyright (c) 2026 LFC Foundry. MIT License. Packed lists (since 3.1.0): buildPacked gives the same bytes from WebAssembly and from JavaScript,
// readPacked gives the values back either way, openPacked opens a searchable list, both coding methods (range coder, interpolative) are exercised,
// and blobs that are not packed lists are refused.
const EF = require('../elias-fano.js'), assert = require('assert');
let seed = 77; const r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
function randList(n) {
  const span = Math.pow(2, Math.floor(r() * 33)), v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(4294967295, Math.floor(r() * span));
  if (n && r() < 0.1) v[n - 1] = 4294967295; if (n && r() < 0.1) v[0] = 0; if (n > 3 && r() < 0.3) v[2] = v[1];
  v.sort(); if (r() < 0.3) { const s = new Set(v); return Float64Array.from(s); } return v;
}
function runs(n) { const v = []; let x = Math.floor(r() * 1000); while (v.length < n) { const L = 1 + Math.floor(r() * 40); for (let k = 0; k < L && v.length < n; k++) v.push(x++); x += 1 + Math.floor(r() * 300); } return v; }
let checks = 0; const eq = (a, b, m) => { checks++; assert.strictEqual(a, b, m); };
(async () => {
  await EF.ready();
  const methods = { rc: 0, interpolative: 0 };
  for (let t = 0; t < 700; t++) {
    const n0 = t < 8 ? [0, 1, 2, 3, 64, 1023, 1024, 5000][t] : Math.floor(r() * (t % 10 === 0 ? 20000 : 1500)), v = t % 3 === 0 ? runs(n0) : randList(n0), n = v.length;
    EF.setBackend('auto'); const p = EF.buildPacked(v); EF.setBackend('js'); const q = EF.buildPacked(v);
    eq(p.length, q.length, 'same length n=' + n); eq(Buffer.from(p).equals(Buffer.from(q)), true, 'same bytes n=' + n);
    methods[n && (p[1 + (n < 128 ? 1 : n < 16384 ? 2 : n < 2097152 ? 3 : 4)] & 1) ? 'interpolative' : 'rc']++;
    const want = Array.from(v).join();
    eq(Array.from(EF.readPacked(p)).join(), want, 'read js n=' + n);
    EF.setBackend('auto'); eq(Array.from(EF.readPacked(p)).join(), want, 'read wasm n=' + n);
    if (n) { const L = EF.openPacked(p); eq(L.length, n, 'open length'); const i = Math.floor(r() * n); eq(L.get(i), v[i], 'open get'); }
  }
  for (const bad of [new Uint8Array(0), Uint8Array.of(0x70), Uint8Array.of(0x45, 0x46, 0x01, 0), EF.build([1, 2, 3])]) {
    checks++; assert.throws(() => EF.readPacked(bad));
  }
  assert.ok(methods.rc > 50 && methods.interpolative > 50, JSON.stringify(methods));
  console.log('packed lists: ' + checks + ' checks pass (' + JSON.stringify(methods) + ')');
})().catch((e) => { console.error(e); process.exit(1); });
