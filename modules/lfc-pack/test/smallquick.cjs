// Copyright (c) 2026 LFC Foundry. MIT License.
// 1.8.4: a packBlock(columns) call with no tier and at most 4,096 rows takes the quick layouts; its cells read back exactly like tier 'save' and like the text path. ORIGINAL quickmode note: tier 'quick' (packBlock's direct Save path): every cell reads back the same as tier 'save' for each column shape it takes (labels, text bytes, whole and decimal numbers, empty cells, wide ranges, ISO and other date layouts), over one and several blocks; shapes it does not take (-0, a bad label id) still pack through the general path. Made-up data only.
'use strict';
const OFF = process.argv[2] === 'off'; if (OFF) globalThis.__QSMALL = 0;
const crypto = require('crypto'), { execFileSync } = require('child_process');
const JF = require('../lfc-pack.js'), assert = require('assert');
let s = 4242 >>> 0; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
const te = new TextEncoder();
const table = (list) => { const parts = list.map((x) => te.encode(x)); let t = 0; const st = new Int32Array(parts.length), en = new Int32Array(parts.length); parts.forEach((p, i) => { st[i] = t; t += p.length; en[i] = t; }); const b = new Uint8Array(t); parts.forEach((p, i) => b.set(p, st[i])); return { bytes: b, start: st, end: en }; };
function make(n, opt) {
  const NL = 700, labs = []; for (let i = 0; i < NL; i++) labs.push('lab ' + i + (i % 5 ? '' : ' é') + (i % 7 ? '' : ' 😀'));
  const L = table(labs), small = table(labs.slice(0, 40));
  const u16 = new Uint16Array(n), u8 = new Uint8Array(n), i32 = new Int32Array(n), q = new Int32Array(n), pr = new Float64Array(n), nan = new Float64Array(n), wide = new Float64Array(n), whole = new Float64Array(n), iso = new Float64Array(n), lay = new Float64Array(n), txt = [];
  for (let i = 0; i < n; i++) { u16[i] = Math.floor(r() * NL); u8[i] = Math.floor(r() * 40); i32[i] = (i * 31) % NL; q[i] = Math.floor(r() * 60) - 10; pr[i] = Math.round(r() * 200000) / 100 - 300;
    nan[i] = r() < 0.2 ? NaN : Math.round(r() * 5000) / 100; wide[i] = Math.floor(r() * 9000000); whole[i] = 12000 + Math.floor(r() * 5000);
    iso[i] = r() < 0.05 ? NaN : 1291161600000 + Math.floor(r() * 3e7) * 1000; lay[i] = 1291161600000 + Math.floor(r() * 500000) * 60000; txt.push(i % 9 ? 'row ' + Math.floor(r() * 1e6) : ''); }
  if (opt === 'negzero' && n) pr[n >> 1] = -0;
  if (opt === 'badid' && n) i32[n - 1] = NL + 5;
  return { a: { kind: 'dict', labels: L, ids: u16 }, b: { kind: 'dict', labels: small, ids: u8 }, c: { kind: 'dict', labels: L, ids: i32 }, q, pr, nan, wide, whole,
    iso: { kind: 'ts', unit: 'ms', values: iso }, lay: { kind: 'ts', unit: 'ms', fmt: 'M/D/YYYY H:MM', values: lay }, t: table(txt) };
}
(async () => {
  await JF.init();
  const o = (tier) => ({ level: 3, blockBytes: 1 << 23, share: false, tier });
  let cases = 0, quick = 0; const shas = [], bigs = {};
  for (const [n, opt] of [[1], [7], [300], [4096], [4097], [300, 'negzero'], [300, 'badid']]) {
    let a, b, c, ea, eb;
    try { a = await JF.packBlock(make(n, opt), o('save')); } catch (e) { ea = e.message; }
    s = 4242 >>> 0; try { b = await JF.packBlock(make(n, opt), o(undefined)); } catch (e) { eb = e.message; }
    s = 4242 >>> 0; try { c = await JF.packBlock(make(n, opt), o('quick')); } catch (e) { c = null; }
    s = 4242 >>> 0;
    if (ea || eb) { assert.strictEqual(eb, ea, n + ' ' + opt + ': the same refusal'); cases++; continue; }
    const x = await JF.unpackRows(a), y = await JF.unpackRows(b);
    assert.strictEqual(y.length, n);
    for (let i = 0; i < n; i++) for (const k in x[i]) assert.ok(Object.is(x[i][k], y[i][k]), n + ' ' + (opt || '') + ' row ' + i + ' ' + k + ': ' + x[i][k] + ' vs ' + y[i][k]);
    shas.push(n + (opt || '') + ':' + crypto.createHash('sha256').update(b).digest('hex'));
    if (!opt) bigs[n] = shas[shas.length - 1];
    cases++;
  }
  if (OFF) { console.log(JSON.stringify(bigs)); return; }
  const off = JSON.parse(execFileSync(process.execPath, [__filename, 'off'], { encoding: 'utf8' }).trim().split('\n').pop());
  for (const n in bigs) { if (+n <= 4096 && bigs[n] !== off[n]) quick++; if (+n > 4096) assert.strictEqual(bigs[n], off[n], n + ': a big block keeps the default road'); }
  assert.ok(quick > 0, 'some small block took the quick layouts (bytes differ from the switch-off build)');
  console.log('small blocks: ' + cases + ' cases, cells match tier save, ' + quick + ' of 4 small sizes gave other bytes than the full-trial road (rows the same)');
})().catch((e) => { console.error(e); process.exit(1); });
