// Copyright (c) 2026 LFC Foundry. MIT License.
// Pass/fail checks (no timing): text that starts with the byte order mark U+FEFF comes back exactly as written (1.8.9). Before 1.8.9 the
// readers' TextDecoder dropped the mark: a format 2 page whose first value starts with it came back with every value cut one character late,
// format 1 lost the mark, and record saves and linked text columns given as bytes wrote the file without it. A mark in front of a whole input
// document is not data and is still ignored.   node modules/lfc-pack/test/marks.cjs
'use strict';
const assert = require('assert'), LP = require('../lfc-pack.js'), RD = require('../lfc-pack-read.js'), F1 = require('../lfc-pack-format1.js');
// probe(J) -> failures: each table is written, read back every way and compared cell by cell
async function probe(J) {
  await J.init(); const M = '\uFEFF', te = new TextEncoder(), bad = [], hashes = []; let ran = 0;
  const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)), N = 9000;
  const h32 = (b) => { let h = 2166136261; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619); return (h >>> 0).toString(16) + ':' + b.length; };
  const r1 = (i) => ((Math.imul(i + 1, 2654435761) >>> 0).toString(36) + (Math.imul(i + 7, 1597334677) >>> 0).toString(36));
  const T = {
    firstCell: { a: seq(N, (i) => (i ? '' : M) + 'row ' + r1(i)) },
    pageStarts: { a: seq(N, (i) => (i % 1024 ? '' : M) + 'row ' + r1(i)) },
    everyCell: { a: seq(N, (i) => M + 'row ' + r1(i)) },
    accents: { a: seq(N, (i) => (i ? '' : M) + (i % 5 ? 'row ' : 'caf\u00e9 ') + r1(i)) },
    twoMarks: { a: seq(N, (i) => (i ? '' : M + M) + 'row ' + r1(i)) },
    middle: { a: seq(N, (i) => (i === 77 ? M : '') + 'row ' + r1(i) + (i === 78 ? M : '')) },
    small: { a: [M + 'abc', 'def', 'ghi'], b: [1, 2, 3] },
    one: { a: [M + 'abc'] }, onlyMark: { a: [M, 'x', M] },
    nulls: { a: seq(N, (i) => i % 7 === 3 ? null : (i ? '' : M) + 'row ' + r1(i)) },
    labels: { a: seq(N, (i) => ['', 'red', 'green'][i % 3]).map((v, i) => i % 3 ? v : M + 'blue') },
    labelsAll: { a: seq(N, (i) => M + ['red', 'green', 'blue'][i % 3]) },
    words: { a: seq(N, (i) => M + 'word number ' + (i * 7 % 2500)) },
    template: { k: seq(N, (i) => 'id' + r1(i)), a: seq(N, (i) => M + 'https://x/' + 'id' + r1(i) + '/z') },
    link: { code: seq(N, (i) => 'c' + (i * 7 % 300)), a: seq(N, (i) => M + 'name of ' + (i * 7 % 300)) },
    name: { [M + 'col']: seq(50, (i) => 'v' + r1(i)), n: seq(50, (i) => i) },
    dates: { a: seq(N, (i) => (i ? '' : M) + '2026-01-0' + (1 + i % 9)) },
    json: { a: seq(300, (i) => i % 3 ? { [M + 'k']: M + 'v' + i } : M + 'mixed' + i), t: seq(300, (i) => [M + 'x', i]) } };
  T.page2 = { a: seq(66000, (i) => (i === 65536 ? M : '') + 'row ' + r1(i)), t: seq(66000, (i) => i % 9 === 4 ? null : (i === 65536 ? M : '') + 'row ' + r1(i)) };   // format 2 pages hold 65,536 rows
  const eq = (tag, got, want) => { ran++; if (got && !Array.isArray(got) && ArrayBuffer.isView(got)) got = Array.from(got); let k = -1, c = 0; if (!got || got.length !== want.length) { bad.push(tag + ' | length ' + (got && got.length)); return; } for (let i = 0; i < want.length; i++) if (JSON.stringify(got[i]) !== JSON.stringify(want[i])) { if (k < 0) k = i; c++; } if (c) bad.push(tag + ' | ' + c + ' of ' + want.length + ' cells wrong; row ' + k + ' ' + JSON.stringify(got[k]).slice(0, 24).replace(/\uFEFF/g, '<M>') + ' want ' + JSON.stringify(want[k]).slice(0, 24).replace(/\uFEFF/g, '<M>')); };
  const run = async (tag, f) => { try { await f(); } catch (e) { bad.push(tag + ' | error ' + String(e.message).slice(0, 90)); } };
  const bytesCol = (a) => { const p = a.map((v) => te.encode(v)), S = new Int32Array(a.length), E = new Int32Array(a.length); let t = 0, i; for (i = 0; i < p.length; i++) { S[i] = t; t += p[i].length; E[i] = t; } const B = new Uint8Array(t); for (i = 0; i < p.length; i++) B.set(p[i], S[i]); return { bytes: B, start: S, end: E }; };
  for (const [nm, t] of Object.entries(T)) {
    const ks = Object.keys(t), n = t[ks[0]].length, plain = nm !== 'json';
    if (plain) for (const o of [{}, { templates: true, pairs: true }]) await run('f2 ' + nm, async () => {
      const g = 'f2 ' + nm + (o.pairs ? '+squeeze' : ''), f = J.tables.pack(t, o), all = J.tables.readAll(f); hashes.push(h32(f));
      for (const k of ks) { eq(g + ' readAll', all[k], t[k]); eq(g + ' read', J.tables.read(f, k), t[k]); eq(g + ' readRows(0,1)', J.tables.readRows(f, k, 0, 1), t[k].slice(0, 1)); eq(g + ' readRows(0,20)', J.tables.readRows(f, k, 0, 20), t[k].slice(0, 20)); for (const at of [1024, 65530, 65536]) eq(g + ' readRows from ' + at, J.tables.readRows(f, k, at, at + 26), t[k].slice(at, at + 26)); }
      eq(g + ' names', Object.keys(all), ks);
      if (!o.pairs && t.a && t.a.every((v) => typeof v === 'string')) { const c = Object.assign({}, t, { a: bytesCol(t.a) }), fb = J.tables.pack(c); hashes.push(h32(fb)); eq(g + ' given as bytes', J.tables.readAll(fb).a, t.a); if (h32(fb) !== h32(f)) bad.push(g + ' | bytes input writes another file'); }
      if (!o.pairs) { const rows = J.unpackRows(f); eq(g + ' unpackRows', rows.map((r) => r[ks[0]]), t[ks[0]]); } });
    for (const o of [{}, { tier: 'save' }, { tier: 'quick' }]) await run('f1 ' + nm, async () => {
      const g = 'f1 columns ' + nm + (o.tier ? ' ' + o.tier : ''), f = await J.packColumnsParallel(t, Object.assign({ format: 1 }, o)); hashes.push(h32(f));
      for (const k of ks) { const at = J.unpackColumns(f); let v = []; for (const b of at) v = v.concat(Array.from(b.cols[k] || [])); eq(g + ' unpackColumns', v, t[k]); }
      const rows = J.unpackRows(f); eq(g + ' unpackRows', rows.map((r) => r[ks[0]]), t[ks[0]]);
      eq(g + ' unpackRows few', J.unpackRows(f, { from: 0, count: 3 }).map((r) => r[ks[0]]), t[ks[0]].slice(0, 3));
      const v0 = t[ks[0]][0]; if (typeof v0 === 'string') { const want = t[ks[0]].filter((x) => x === v0).length; const R = J.open(f); if (R.rows) { let got; got = R.rows({ equals: { [ks[0]]: v0 } }); eq(g + ' equals', got.map((r) => r[ks[0]]), Array(want).fill(v0)); } }
      if (t.a && t.a.every((v) => typeof v === 'string')) { const fb = await J.packColumnsParallel(Object.assign({}, t, { a: bytesCol(t.a) }), Object.assign({ format: 1 }, o)); hashes.push(h32(fb)); let v = []; for (const b of J.unpackColumns(fb)) v = v.concat(b.cols.a); eq(g + ' given as bytes', v, t.a); let w = []; const dec = new TextDecoder('utf-8', { ignoreBOM: true }); for (const b of J.unpackColumns(f, { text: 'bytes' })) { const c = b.cols.a; if (c && c.start) for (let i = 0; i < c.start.length; i++) w.push(dec.decode(c.bytes.subarray(c.start[i], c.end[i]))); else if (c && c.ids) for (let i = 0; i < c.ids.length; i++) { const q = c.ids[i], l = c.labels; w.push(dec.decode(l.bytes.subarray(l.start[q], l.end[q]))); } else w = w.concat(c); } eq(g + ' text bytes read', w, t.a); } });
    const rows = seq(n, (i) => { const o = {}; for (const k of ks) o[k] = t[k][i]; return o; }), text = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
    for (const block of [undefined, 'nested', 'flat']) for (const asBytes of [0, 1]) await run('f1 rows ' + nm + ' ' + block, async () => {
      const g = 'f1 rows ' + nm + ' ' + (block || 'auto') + (asBytes ? ' bytes' : ''), f = J.pack(asBytes ? te.encode(text) : text, { block }); hashes.push(h32(f)); eq(g, J.unpack(f), rows); });
    await run('packRows ' + nm, async () => { const f = J.packRows(rows); hashes.push(h32(f)); eq('packRows ' + nm, J.unpack(f), rows); });
  }
  return { ran, bad, hashes };
}

(async () => {
  const r = await probe(LP); assert.deepStrictEqual(r.bad, [], 'text that starts with U+FEFF');
  // the smaller builds read the same
  await RD.init(); await F1.init(); const M = '\uFEFF', te = new TextEncoder(), a = Array.from({ length: 3000 }, (_, i) => (i % 40 ? '' : M) + 'row ' + i * 7919), rows = a.map((v) => ({ a: v }));
  assert.deepStrictEqual(RD.tables.read(LP.tables.pack({ a }), 'a'), a, 'reader build, format 2');
  for (const o of [{}, { block: 'nested' }]) { const f = LP.packRows(rows, o); assert.deepStrictEqual(RD.unpack(f), rows, 'reader build'); assert.deepStrictEqual(F1.unpack(f), rows, 'format 1 build'); }
  // text bytes with a linked copy that differs only by the mark
  const bc = (x) => { const b = Buffer.from(x.join('')), s = new Int32Array(x.length), e = new Int32Array(x.length); let p = 0; x.forEach((v, i) => { s[i] = p; p += Buffer.byteLength(v); e[i] = p; }); return { bytes: new Uint8Array(b), start: s, end: e }; };
  const k = a.map((v) => v.replace(M, '')), two = LP.tables.pack({ k: bc(k), a: bc(a) }, { templates: true, pairs: true });
  assert.deepStrictEqual(LP.tables.readAll(two), { k, a }, 'linked text bytes');
  // a mark in front of a whole input document is still ignored, also with exact: true
  const doc = rows.map((x) => JSON.stringify(x)).join('\n') + '\n';
  for (const o of [{}, { block: 'nested' }, { block: 'flat' }, { exact: true }]) assert.deepStrictEqual(LP.unpack(LP.pack(te.encode(M + doc), o)), rows, 'document mark ' + JSON.stringify(o));
  console.log('text that starts with U+FEFF: ' + r.ran + ' checks, ok');
})().catch((e) => { console.error(e); process.exit(1); });
