/* Copyright (c) 2026 LFC Foundry. MIT License. elias-fano damaged-body checks (Node, pass/fail only, since 3.1.10): a list whose header is fine but whose bits were
 * damaged must answer or stop with an Error in both backends, never loop forever. Each case runs in a child process with a time limit, so a hang fails instead of stalling.
 * Run: node modules/elias-fano/test/damaged.js */
'use strict';
const { spawnSync } = require('child_process');
const child = String.raw`
const S = require(process.argv[1]); const be = process.argv[2], seed0 = +process.argv[3];
let s = seed0; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
const sorted = (n, f) => Uint32Array.from(Array.from({ length: n }, f).sort((a, b) => a - b));
(async () => {
  if (S.ready) await S.ready(); S.setBackend(be);
  const kinds = [
    ['list', () => S.build(sorted(4000, () => Math.floor(r() * 1e6))), S.open],
    ['repeats', () => S.build(sorted(9000, () => 500 + Math.floor(r() * 90))), S.open],
    ['runs', () => S.build(Uint32Array.from({ length: 6000 }, (_, i) => i < 3000 ? i : 50000 + i)), S.open],
    ['list set', () => S.buildLists(Array.from({ length: 200 }, () => Array.from(sorted(1 + Math.floor(r() * 40), () => Math.floor(r() * 5000))))), S.openLists],
    ['partitioned', () => S.buildPartitioned(sorted(20000, () => Math.floor(r() * 3e6))), S.openPartitioned],
    ['blocks', () => S.buildBlocks(sorted(20000, () => Math.floor(r() * 3e6))), S.openBlocks],
  ];
  let cases = 0, stopped = 0;
  for (const [name, mk, op] of kinds) {
    const base = mk();
    // all high bits cleared: the reader must not walk past the end looking for ones
    const zero = Uint8Array.from(base); if (name === 'list') { const h = new Uint32Array(zero.buffer, 0, 16); zero.fill(0, h[7], h[8]); }
    for (let t = 0; t < 120; t++) {
      const c = t === 0 ? zero : Uint8Array.from(base);
      if (t) for (let j = 0, k = 1 + (t % 6); j < k; j++) { const p = 64 + Math.floor(r() * (c.length - 64)); c[p] ^= 1 << Math.floor(r() * 8); }
      cases++;
      try {
        const L = op(c), n = L.length;
        for (let q = 0; q < 30; q++) { L.get(Math.floor(r() * n)); if (L.nextGEQ) L.nextGEQ(Math.floor(r() * 4e6)); }
        if (name === 'list') for (let i = 0; i < n; i += 7) L.get(i);
        if (L.toArray) L.toArray(); if (L.getMany) L.getMany(Uint32Array.from([0, n - 1, n >> 1])); if (L.nextGEQMany) L.nextGEQMany(Uint32Array.from([0, 5, 1e6, 2e7]));
      } catch (e) { if (!(e instanceof Error)) { console.log('FAIL threw a non-error: ' + e); process.exit(1); } stopped++; }
    }
  }
  console.log(cases + ' ' + stopped);
})();`;
let total = 0;
for (const be of ['js', 'wasm']) for (const seed of [7, 31]) {
  const r = spawnSync(process.execPath, ['-e', child, require.resolve('../elias-fano.js'), be, String(seed)], { encoding: 'utf8', timeout: 10000 });
  if (r.error || r.status !== 0) { console.log('FAIL elias-fano damaged lists (' + be + ', seed ' + seed + '): ' + (r.error && r.error.code === 'ETIMEDOUT' ? 'a damaged list made the reader loop forever' : (r.stdout + r.stderr).slice(-400))); process.exit(1); }
  total += +r.stdout.trim().split(' ')[0];
}
console.log('ok   elias-fano: ' + total + ' damaged lists answered or stopped with an error in both backends, none hung');
