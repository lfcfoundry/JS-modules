// Copyright (c) 2026 LFC Foundry. MIT License. 1.8.2: a dictionary text column's block in one WebAssembly call (dcol) writes the same bytes, and fails or falls back the same way, as the JavaScript path.
const assert = require('assert'), path = require('path'), lib = path.join(__dirname, '..', 'lfc-pack.js');
let calls = 0; const RealI = WebAssembly.Instance;
WebAssembly.Instance = function (m, imp) { const x = new RealI(m, imp); if (!x.exports.dcol) return x; const e = Object.assign({}, x.exports), f = e.dcol; e.dcol = function () { calls++; return f.apply(null, arguments); }; return { exports: e }; };
globalThis.__DCK = 0; const J0 = require(lib); delete require.cache[require.resolve(lib)];
globalThis.__DCK = 1; const J1 = require(lib); delete globalThis.__DCK;
(async () => {
  await J0.init(); await J1.init();
  let s = 7; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const enc = new TextEncoder();
  const table = (labs) => { const parts = labs.map((v) => typeof v === 'string' ? enc.encode(v) : v), st = new Int32Array(labs.length), en = new Int32Array(labs.length); let t = 0; parts.forEach((p, i) => { st[i] = t; t += p.length; en[i] = t; }); const b = new Uint8Array(t); parts.forEach((p, i) => b.set(p, st[i])); return { bytes: b, start: st, end: en }; };
  const run = async (J, cols, o) => { try { return await J.packBlock(cols, o); } catch (e) { return 'ERR ' + e.message; } };
  const same = (a, b) => typeof a === 'string' ? a === b : (typeof b !== 'string' && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0);
  let n = 0, errs = 0;
  const shapes = [
    ['few', 5, 20000], ['country', 38, 60000], ['wide', 700, 40000], ['wider', 3000, 60000], ['near-distinct', 30000, 60000], ['tiny', 3, 70],
    ['utf8', 40, 9000, (i) => 'café ' + i], ['big labels', 300, 30000, (i) => 'x'.repeat(40 + i % 50) + i], ['empty', 4, 5000, (i) => i ? 'v' + i : ''],
  ];
  for (const [name, NL, rows, lab] of shapes) for (const C of [Uint8Array, Uint16Array, Int32Array]) {
    if (C === Uint8Array && NL > 256) continue;
    const labs = Array.from({ length: NL }, (_, i) => lab ? lab(i) : name + ' ' + i), skew = r() < 0.5;
    const ids = new C(rows); for (let i = 0; i < rows; i++) ids[i] = skew ? Math.floor(Math.pow(r(), 3) * NL) : Math.floor(r() * NL);
    const D = table(labs);
    for (const bad of [null, 'code', 'utf8']) {
      let D2 = D, ids2 = ids;
      if (bad === 'code') { if (C === Uint8Array && NL >= 255) continue; ids2 = ids.slice(); ids2[Math.floor(r() * rows)] = NL; }
      if (bad === 'utf8') { const l2 = labs.slice(); l2[ids[Math.floor(r() * rows)]] = new Uint8Array([0x61, 0xC3]); D2 = table(l2); }
      for (const o of [{ level: 3, blockBytes: 262144, share: false }, { level: 3, blockBytes: 2097152, numberTrial: false, tier: 'save' }, { level: 3, blockBytes: 65536, fast: true }]) {
        const cols = () => ({ k: { kind: 'dict', labels: D2, ids: ids2 }, v: Float64Array.from({ length: rows }, (_, i) => i % 97) });
        const A = await run(J0, cols(), o), B = await run(J1, cols(), o);
        assert.ok(same(A, B), name + ' ' + C.name + ' ' + bad + ' ' + JSON.stringify(o) + ': ' + (typeof A === 'string' ? A : 'bytes') + ' vs ' + (typeof B === 'string' ? B : 'bytes'));
        n++; if (typeof A === 'string') errs++;
      }
    }
  }
  assert.ok(calls > 50, 'the WebAssembly path ran (' + calls + ' calls)');
  console.log('dcol ok: ' + n + ' cases (' + errs + ' refused), same bytes or same error with and without the WebAssembly path (' + calls + ' calls)');
})().catch((e) => { console.error(e); process.exit(1); });
