// Copyright (c) 2026 LFC Foundry. MIT License.
// tier: 'save' (since 1.8.0): packBlock and packColumnsParallel read back exactly with it on every kind of number column (sorted, random, decimals, small range, wide range,
// NaN, -0, short columns, columns that switch shape between pieces), and leave the bytes of a call without it unchanged. Pass/fail only. Run: node modules/lfc-pack/test/tier-save.cjs
'use strict';
globalThis.__B28TEXT = 0.01; globalThis.__B28AUTO = 0;
const J = require('../lfc-pack.js');
(async () => {
  await J.init(); let bad = 0, n = 0;
  const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
  const eq = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
  let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
  const N = 40000, cols = {
    sorted: Float64Array.from({ length: N }, (_, i) => 1000 + i * 3 + (i % 7)),
    random: Float64Array.from({ length: N }, () => Math.floor(rnd() * 1e9)),
    cents: Float64Array.from({ length: N }, () => Math.round(rnd() * 50000) / 100),
    small: Float64Array.from({ length: N }, () => Math.floor(rnd() * 6)),
    wide: Float64Array.from({ length: N }, () => Math.floor((rnd() - 0.5) * 2 ** 52)),
    walk: (() => { const a = new Float64Array(N); let v = 0; for (let i = 0; i < N; i++) { v += Math.floor((rnd() - 0.5) * 20); a[i] = v; } return a; })(),
    shift: Float64Array.from({ length: N }, (_, i) => i < N / 2 ? i : Math.floor(rnd() * 100)),
    gaps: Float64Array.from({ length: N }, (_, i) => i % 97 === 0 ? NaN : i % 13),
    negz: Float64Array.from({ length: N }, (_, i) => i === 5 ? -0 : i % 50),
    ints: Int32Array.from({ length: N }, () => Math.floor(rnd() * 70000) - 35000)
  };
  const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (!(x === y || (x !== x && (y !== y || y === null)) || (x === 0 && y === 0))) return false; } return true; };
  const check = async (name, packed) => { const back = await J.unpackColumns(packed), got = {};
    for (const b of Object.values(back)) for (const k of b.keys) (got[k] = got[k] || []).push(...b.cols[k]);
    for (const k of Object.keys(cols)) ok(same(cols[k], got[k] || []), name + ': ' + k + ' reads back exactly'); };
  const o = { level: 3, blockBytes: 2097152, share: false, numberTrial: false };
  for (const rows of [16384, 3000, 300]) {
    const parts = [], plain = [];
    for (let a = 0; a < N; a += rows) { const p = {}; for (const k of Object.keys(cols)) p[k] = cols[k].subarray(a, Math.min(N, a + rows)); parts.push(await J.packBlock(p, Object.assign({ tier: 'save' }, o))); plain.push([p, await J.packBlock(p, o)]); }
    for (const [p, b] of plain.slice(0, 2)) ok(eq(b, await J.packBlock(p, o)), rows + '-row pieces: a call without tier gives the same bytes again');
    const pc = await J.packColumnsParallel(Object.fromEntries(Object.keys(cols).map((k) => [k, cols[k]])), { format: 1, numberTrial: false, tier: 'save', summary: false });
    if (rows === 16384) { await check('packColumnsParallel tier save', pc); ok(parts.some((b, i) => !eq(b, plain[i][1])), 'tier save changes the layout of some piece (the option is used)'); }
    for (let i = 0; i < parts.length; i++) { const back = await J.unpackColumns(parts[i]), b0 = Object.values(back)[0], a = i * rows;
      for (const k of Object.keys(cols)) ok(same(cols[k].subarray(a, Math.min(N, a + rows)), b0.cols[k]), rows + '-row piece ' + i + ': ' + k + ' reads back exactly'); }
  }
  { // 1.8.0 paths (same bytes as text given as bytes): a dictionary column with many different labels per block, ASCII and UTF-8; one whole-table text column cut into blocks
    const te = new TextEncoder(), L = Array.from({ length: 30000 }, (_, i) => i % 3 ? 'k' + i : 'é' + i), lb = L.map((x) => te.encode(x)), tot = lb.reduce((x, b) => x + b.length, 0), B = new Uint8Array(tot), S = new Int32Array(L.length), E = new Int32Array(L.length);
    let q = 0; lb.forEach((b, i) => { S[i] = q; B.set(b, q); q += b.length; E[i] = q; });
    const ids = Int32Array.from({ length: 50000 }, () => Math.floor(rnd() * L.length)), dict = { kind: 'dict', labels: { bytes: B, start: S, end: E }, ids };
    for (const [a, z] of [[0, 16384], [16384, 32768], [40000, 50000]]) {
      const p1 = await J.packBlock({ t: { kind: 'dict', labels: dict.labels, ids: ids.subarray(a, z) } }, o), ss = Int32Array.from(ids.subarray(a, z), (c) => S[c]), ee = Int32Array.from(ids.subarray(a, z), (c) => E[c]);
      const p2 = await J.packBlock({ t: { bytes: B, start: ss, end: ee } }, o);
      ok(eq(p1, p2), 'dictionary with many labels, rows ' + a + '-' + z + ': same bytes as the same text given as bytes');
      const back = Object.values(await J.unpackColumns(p1))[0].cols.t; ok(back.length === z - a && back[0] === L[ids[a]] && back[z - a - 1] === L[ids[z - 1]], 'dictionary rows ' + a + '-' + z + ' read back'); }
    const bad = { kind: 'dict', labels: { bytes: B, start: S, end: Int32Array.from(E, (x, i) => i === 7 ? tot + 5 : x) }, ids: ids.subarray(0, 100) }; let er = null; try { await J.packBlock({ t: bad }, o); } catch (x) { er = x; } ok(er !== null && /label 7/.test(String(er && er.message)), 'a label with offsets outside its bytes is still refused (label 7)');
  }
  { // 1.8.0: six-digit timestamp forms whose values are whole seconds take the seconds road; the same bytes as the same times handed as microseconds (the old road)
    const N = 20000, sec = new Float64Array(N); let t = 1704067200; for (let i = 0; i < N; i++) { t += Math.floor(rnd() * 7); sec[i] = t; }
    for (const fmt of ['YYYY-MM-DD HH:MM:SS.ffffff', 'YYYY-MM-DDTHH:MM:SS.ffffff']) for (const oo of [{}, o]) {
      const us = await J.packBlock({ d: { kind: 'ts', unit: 'us', values: sec.map((x) => x * 1e6), fmt } }, oo);
      for (const [unit, m] of [['ms', 1000], ['s', 1]]) { const p = await J.packBlock({ d: { kind: 'ts', unit, values: sec.map((x) => x * m), fmt } }, oo); ok(eq(p, us), fmt + ' unit ' + unit + ': same bytes as microseconds'); }
      const fr = sec.map((x) => x * 1000); fr[3] += 1; const pf = await J.packBlock({ d: { kind: 'ts', unit: 'ms', values: fr, fmt } }, oo), uf = await J.packBlock({ d: { kind: 'ts', unit: 'us', values: fr.map((x) => x * 1000), fmt } }, oo);
      ok(eq(pf, uf), fmt + ': a value with milliseconds keeps the old road');
    }
  }
  { // 1.8.0: dictionary rows that repeat labels, given as text bytes, join to more bytes than the label table holds (the join's room was the table's size)
    const te = new TextEncoder();
    for (const [NL, R, long] of [[15000, 30000, 0], [20000, 30000, 0], [3000, 40000, 1], [40, 20000, 1], [29000, 30000, 0]]) {
      const labs = Array.from({ length: NL }, (_, i) => (long ? 'a fairly long label number ' : '12/') + i), lb = labs.map((x) => te.encode(x)), tot = lb.reduce((a, b) => a + b.length, 0), B = new Uint8Array(tot), S = new Int32Array(NL), E = new Int32Array(NL);
      let q = 0; lb.forEach((b, i) => { S[i] = q; B.set(b, q); q += b.length; E[i] = q; });
      for (const ids of [Int32Array.from({ length: R }, (_, i) => Math.floor(i * NL / R)), Int32Array.from({ length: R }, () => Math.floor(rnd() * NL))]) for (const oo of [{}, o]) {
        const p1 = await J.packBlock({ t: { kind: 'dict', labels: { bytes: B, start: S, end: E }, ids } }, oo), p2 = await J.packBlock({ t: Array.from(ids, (c) => labs[c]) }, oo);
        ok(eq(p1, p2), 'dictionary ' + NL + ' labels, ' + R + ' rows: same bytes as strings'); } }
  }
  { // 1.8.0: other date layouts (as the text of that layout, same bytes as the strings)
    const p2 = (x) => String(x).padStart(2, '0'), n = 20000, v = new Float64Array(n); let t = Date.UTC(2010, 11, 1); for (let i = 0; i < n; i++) { t += Math.floor(rnd() * 3) * 60000 * 7; v[i] = t; } v[9] = NaN;
    const txt = (x, k) => { if (x !== x) return ''; const D = new Date(x), H = D.getUTCHours(); return k === 0 ? (D.getUTCMonth() + 1) + '/' + D.getUTCDate() + '/' + D.getUTCFullYear() + ' ' + H + ':' + p2(D.getUTCMinutes())
      : p2(D.getUTCDate()) + '.' + p2(D.getUTCMonth() + 1) + '.' + D.getUTCFullYear() + ' ' + p2(H % 12 || 12) + ':' + p2(D.getUTCMinutes()) + ':' + p2(D.getUTCSeconds()) + ' ' + (H < 12 ? 'AM' : 'PM'); };
    for (const [k, fmt] of [[0, 'M/D/YYYY H:MM'], [1, 'DD.MM.YYYY hh:MM:SS A']]) for (const oo of [{}, o]) {
      const a = await J.packBlock({ d: { kind: 'ts', unit: 'ms', values: v, fmt } }, oo), b = await J.packBlock({ d: Array.from(v, (x) => txt(x, k)) }, oo), c = await J.packBlock({ d: { kind: 'ts', unit: 's', values: v.map((x) => x / 1000), fmt } }, oo);
      ok(eq(a, b) && eq(c, b), fmt + ': same bytes as its text'); }
    let er = null; try { await J.packBlock({ d: { kind: 'ts', unit: 'ms', values: new Float64Array([Date.UTC(2010, 0, 1, 1, 2, 3)]), fmt: 'M/D/YYYY H:MM' } }); } catch (e) { er = e.message; } ok(er && /precision/.test(er), 'seconds in a layout without seconds are refused');
    er = null; try { await J.packBlock({ d: { kind: 'ts', unit: 'ms', values: new Float64Array([0]), fmt: 'Q/YYYY' } }); } catch (e) { er = e.message; } ok(!!er, 'an unknown letter in a layout is refused');
  }
  { // 1.8.1: evenBlocks (equal blocks instead of full ones plus a small last one): a different file that reads back the same rows
    const n = 5000, id = new Int32Array(n), v = new Float64Array(n), s = []; for (let i = 0; i < n; i++) { id[i] = i; v[i] = Math.round(rnd() * 1e6) / 100; s.push('k' + (i % 37)); }
    for (const bb of [40000, 100000]) { const a = await J.packColumnsParallel({ id, v, s }, { format: 1, blockBytes: bb }), f = await J.packColumnsParallel({ id, v, s }, { format: 1, blockBytes: bb, evenBlocks: true }), back = await J.unpackRows(f);
      ok(!eq(a, f), 'evenBlocks ' + bb + ': other block sizes'); ok(back.length === n && back.every((r, i) => r.id === id[i] && r.v === v[i] && r.s === s[i]), 'evenBlocks ' + bb + ': same rows back'); }
  }
  J.trim && J.trim();
  console.log(bad ? 'tier-save: ' + bad + ' bad of ' + n : 'tier-save ok, ' + n + ' checks'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
