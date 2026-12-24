'use strict';
// Copyright (c) 2026 LFC Foundry. MIT License.
// packAsync on the page (no helpers, helpers that fail, typed arrays, raw bytes, lists of several layouts) gives exactly the bytes pack() gives, also with other packs running in between, and yields while it works.
// Usage: node test/async-pages.js [path-to-module] [--quick: without the runs that turn WebAssembly off]
const assert = require('assert'), path = require('path'), M = require(path.resolve(process.argv.slice(2).filter((a) => a[0] !== '-')[0] || path.join(__dirname, '..', 'memory-compression.js')));
let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const f64 = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
const N = 150000, bytes = new Uint8Array(3500000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i >> 7) % 5 ? (i * 7) & 31 : rnd() * 256;
const cols = { ints: f64(N, (i) => i * 3 + (i % 7)), dec: f64(N, (i) => Math.round(Math.sin(i / 900) * 1e5) / 1e3), real: f64(N, (i) => Math.sin(i / 700) * 91 + (i % 7) / 3), noise: f64(N, () => rnd()), runs: f64(N, (i) => (i / 5000) | 0),
  special: f64(N, (i) => i % 1000 === 3 ? NaN : i % 1000 === 5 ? -0 : i % 1000 === 7 ? Infinity : i / 8), near: f64(N, (i) => (i % 9 ? i / 10 : i / 10 + 1e-13 * i)), big: f64(N, (i) => i * 9007199254 + 0.5) };
const rows = Array.from({ length: 40000 }, (_, i) => ({ id: i, a: cols.dec[i], b: cols.real[i], t: 'k' + (i % 9), n: i % 5 ? i : null, p: [i % 90, i / 4], in: { x: i % 3, y: i * 2 } }));
const V = { bytes, tiny: bytes.subarray(0, 5000), i16: Int16Array.from(cols.dec.subarray(0, 140000)), f32: Float32Array.from(cols.real), u32: Uint32Array.from(cols.ints), buf: bytes.buffer.slice(0, 2000001), rows,
  mixed: rows.map((r, i) => i % 3 === 0 ? { id: i, other: 'x' + (i % 40) } : i % 1000 === 1 ? { b: i / 3 } : r), mixedLast: rows.map((r, i) => i === 39999 ? 5 : i % 2 ? r : { id: i }), manyShapes: rows.map((r, i) => ({ ['k' + (i % 30)]: i, z: i })),
  oneOdd: rows.map((r, i) => i === 39998 ? { z: 1 } : r), empties: rows.map((r, i) => i % 2 ? {} : { q: i }), sameRow: new Array(5000).fill(rows[1]), nums: Array.from(cols.dec), text: 'hello', none: null, map: new Map([[1, cols.runs]]) };
for (const k in cols) V[k] = cols[k];
const same = (a, b, l) => { assert.strictEqual(a.length, b.length, l + ' length'); assert.ok(Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0, l + ' bytes'); };
const rejecting = { run: () => Promise.reject(new Error('blocked')) }, throwing = { run: () => { throw new Error('blocked'); } };
(async () => {
  await M.ready(); let checks = 0; const t0 = Date.now(), opts = [];
  for (const mode of ['fast', 'balanced', 'small', undefined]) for (const wasm of [undefined, false]) opts.push({ mode, wasm });
  opts.push({ mode: 'balanced', fastRead: true }, { mode: 'balanced', check: true }, { mode: 'fast', check: true }, { mode: 'balanced', layer: 'objects' }, { mode: 'balanced', layer: 'core' }, { mode: 'small', layer: 'objects' }, { mode: 'fast', chunk: 70001 }, { mode: 'fast', width: 'auto' }, { mode: 'fast', shuffle: false }, { mode: 'fast', shuffle: true, delta: false }, { mode: 'balanced', refs: true }, { picker: true });
  const part = (process.env.PART || '0/1').split('/').map(Number); let at = 0;      // PART=0/4 ... 3/4: a quarter of the checks each, to run side by side
  for (const o of opts) for (const k in V) {
    if (at++ % part[1] !== part[0]) continue;
    if (process.argv.includes('--quick') && o.wasm === false) continue;
    let want, bad = null; try { want = M.pack(V[k], o); } catch (e) { bad = e; }
    if (bad) { await assert.rejects(async () => M.packAsync(V[k], o), undefined, k); continue; }
    const l = k + ' ' + JSON.stringify(o), p = M.packAsync(V[k], o), other = M.packAsync(cols.real, { mode: 'balanced' });      // two at once
    M.pack(cols.dec, { mode: 'balanced' }); M.unpack(M.pack(cols.near, { mode: 'small' }));                                    // and plain calls in between
    same(want, await p, l); await other; checks++;
    if (o.mode === 'balanced' && !o.layer) for (const w of [rejecting, throwing]) { same(want, await M.packAsync(V[k], Object.assign({ workers: w }, o)), l + ' failing helpers'); checks++; }
  }
  // many packs at the same time, with a yield forced at almost every place one can happen, and memory given back in between: no pack may touch another one's arrays
  if (part[0] === 0) {
    const fs = require('fs'), os = require('os'), file = path.resolve(process.argv.slice(2).filter((a) => a[0] !== '-')[0] || path.join(__dirname, '..', 'memory-compression.js')), src = fs.readFileSync(file, 'utf8'), stop = 'return performance.now() - SLICE_T >= SLICE_MS;';
    assert.strictEqual(src.split(stop).length, 2, 'the slice clock was not found: update this test');
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mc-')), 'mc.js'); fs.writeFileSync(tmp, src.replace(stop, 'return SLICE_TEST();'));
    let p = 0.3; globalThis.SLICE_TEST = () => rnd() < p; const Y = require(tmp); fs.rmSync(path.dirname(tmp), { recursive: true }); await Y.ready();
    const rec = (n, f) => Array.from({ length: n }, (_, i) => f(i)), one = (i) => ({ id: i, v: i * 1.5 + (i % 7), name: 'n' + (i % 13), ok: i % 3 === 0, t: 1e12 + i * 977, d: new Date(1.7e12 + i * 6e4).toISOString() });
    const sets = [rec(2047, one), rec(5000, one), rec(5000, (i) => i === 4500 ? null : one(i)), rec(5000, (i) => i % 2 ? one(i) : { q: i / 4 }), rec(5000, (i) => [i, i / 4, 'k' + (i % 5)]), rec(1500, (i) => ({ p: [[i, i / 8], [i * 2, 1]], in: { x: i / 10 } })), rec(5000, (i) => i / 8), rec(2040, (i) => ({ a: { b: i * 1.25, c: i % 3 }, s: 'at ' + i })), f64(40000, (i) => Math.round(Math.sin(i / 90) * 1e4) / 100), { x: f64(20000, (i) => i / 4), y: rec(3000, one) }];
    const modes = ['fast', 'balanced', 'small'], want = sets.map((v) => modes.map((mode) => Y.pack(v, { mode })));
    for (p of [0.02, 0.3, 1]) {
      let on = true; const trims = (async () => { while (on) { await new Promise((r) => setTimeout(r, 5)); Y.freeBuffers(); Y.trimMemory(); } })();
      await Promise.all(sets.map((v, k) => Promise.all(modes.map(async (mode, m) => { same(want[k][m], await Y.packAsync(v, { mode }), 'at the same time, set ' + k + ' ' + mode + ' ' + p); checks++; }))));
      on = false; await trims;
    }
  }
  // it really lets other tasks run
  for (const [k, v, o] of [['bytes', bytes, { mode: 'small' }], ['real', cols.real, { mode: 'balanced' }], ['mixed', V.mixed, { mode: 'balanced' }], ['rows', rows, { mode: 'balanced', workers: rejecting }]]) {
    let turns = 0, on = true; (function tick() { if (on) { turns++; setImmediate(tick); } })();
    await M.packAsync(v, o); on = false; assert.ok(turns > 3, k + ' yielded only ' + turns + ' times'); checks++;
  }
  console.log('memory-compression async on the page: ' + checks + ' checks passed (' + (Date.now() - t0) + ' ms)');
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
