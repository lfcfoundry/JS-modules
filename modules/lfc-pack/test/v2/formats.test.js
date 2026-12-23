// Pass/fail checks (no timing): one LfcPack reads format 1 and format 2 files, and refuses what it cannot read. node modules/lfc-pack/test/v2/front-door.test.js
const assert = require('assert'), LP = require('../../lfc-pack.js');
(async () => {
  await LP.init();
  const src = { n: Float64Array.from([1, 2.5, NaN, 4]), t: ['a', null, 'c', 'a'] };
  // since 1.0.0 packColumnsParallel writes format 2; a format 1 option (or format: 1) keeps format 1
  const f2 = await LP.packColumnsParallel(src);
  assert.ok(LP.tables.isTableFile(f2) && !LP.tables.isStream(f2), 'plain save is format 2');
  const f1 = await LP.packColumnsParallel(src, { format: 1 });
  assert.ok(!LP.tables.isTableFile(f1), 'format: 1 keeps format 1');
  const fs1 = await LP.packColumnsParallel(src, { pyramids: true });   // 2.0: sortBy is a format 3 option; pyramids stays format 1
  assert.ok(!LP.tables.isTableFile(fs1), 'a format 1 option keeps format 1');
  // other typed number arrays are saved as numbers; bad inputs are rejected as before; text given as bytes keeps format 1
  const fi = await LP.packColumnsParallel({ a: Int32Array.from([3, -4, 5]) }); assert.ok(LP.tables.isTableFile(fi)); assert.deepStrictEqual(Array.from(LP.tables.read(fi, 'a')), [3, -4, 5]);
  await assert.rejects(LP.packColumnsParallel({ a: 5 })); await assert.rejects(LP.packColumnsParallel({ a: [1, 2], b: [1] }));
  const fb = await LP.packColumnsParallel({ t: { bytes: new TextEncoder().encode('ab'), start: Int32Array.from([0, 1]), end: Int32Array.from([1, 2]) } }); assert.ok(!LP.tables.isTableFile(fb));
  // the column readers read both formats
  for (const f of [f1, f2]) {
    const b = LP.unpackColumns(f, { nulls: 'NaN' }); const cols = b[0].cols;
    assert.strictEqual(b.length, 1); assert.strictEqual(b[0].n, 4);
    assert.strictEqual(cols.n[1], 2.5); assert.ok(Number.isNaN(cols.n[2])); assert.deepStrictEqual(Array.from(cols.t), ['a', null, 'c', 'a']);
    const p = await LP.unpackColumnsParallel(f, { nulls: 'NaN' }); assert.strictEqual(p.n[3], 4); assert.deepStrictEqual(Array.from(p.t), ['a', null, 'c', 'a']);
    const one = LP.unpackColumns(f, { keys: ['t'], nulls: 'NaN' })[0].cols; assert.deepStrictEqual(Object.keys(one), ['t']);
  }
  const into = { n: new Float64Array(4) }; await LP.unpackColumnsParallel(f2, { into }); assert.strictEqual(into.n[1], 2.5);
  const rows = LP.unpackRows(f2); assert.deepStrictEqual(rows[1], { n: 2.5, t: null }); assert.deepStrictEqual(rows[2], { n: null, t: 'c' });
  // format 1 only readers refuse a format 2 file with a plain message
  assert.throws(() => LP.summary(f2), /format 2 table file/);
  // format 2 stream files read through the same calls
  const w = LP.tables.writer({ columns: [{ name: 'n', kind: 'num' }, { name: 't', kind: 'text' }] });
  const chunks = [].concat(w.push(src), w.finish()), fs2 = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let o = 0; for (const c of chunks) { fs2.set(c, o); o += c.length; }
  assert.ok(LP.tables.isTableFile(fs2) && LP.tables.isStream(fs2));
  assert.deepStrictEqual(Array.from(LP.unpackColumns(fs2)[0].cols.t), ['a', null, 'c', 'a']);
  // the tables API itself
  const h = LP.tables.head(f2); assert.strictEqual(h.rows, 4); assert.deepStrictEqual(Array.from(LP.tables.read(f2, 't')), ['a', null, 'c', 'a']);
  // refusals: a format 1 body marked major 2, and an unknown major
  const m2 = f1.slice(); new DataView(m2.buffer).setUint16(m2.length - 8, 2, true);
  assert.throws(() => LP.unpackColumns(m2), /LFCP|damaged|head/i);
  const m3 = f1.slice(); new DataView(m3.buffer).setUint16(m3.length - 8, 4, true);   // 2.0: major 3 is format 3; 4 is unknown
  assert.throws(() => LP.unpackColumns(m3), /major|version|unsupported/i);
  // 1.2.0 links: a column that follows another stays linked when the first row of a group is an odd one (a copied cell)
  const T = LP.tables, tryLink = T._core._i.tryLink, ln = 40000, gA = new Uint32Array(ln), colB = [];
  for (let i = 0; i < ln; i++) { gA[i] = i % 100; colB.push('value ' + (i % 100)); }
  for (let g = 0; g < 10; g++) colB[g] = 'odd ' + g;      // the first row of 10 groups: 3,990 rows would break the first-row rule
  const lk = tryLink(gA, 100, colB, ln, false, 1e9);
  assert.ok(lk && lk.ne === 10, 'link kept with 10 exceptions: ' + (lk && lk.ne));
  const lk2 = tryLink(gA, 100, colB.map((v, i) => i % 3 ? v : 'x' + i), ln, false, 1e9);
  assert.strictEqual(lk2, null, 'a column that does not follow is not linked');
  const code = [], desc = []; let sd = 5; const rnd = () => (sd = (sd * 1103515245 + 12345) >>> 0) / 4294967296;
  for (let i = 0; i < ln; i++) { const g = Math.floor(rnd() * 3000); code.push('C' + g); desc.push('Item number ' + (g % 500) + ' with a longer description ' + 'abc'.repeat(g % 9)); }
  const dirty = desc.slice(); for (let i = 0; i < 40; i++) dirty[i] = desc[ln - 1 - i];
  const lk3 = T.pack({ code, desc: dirty }), idle = T.pack({ code, desc: dirty }, { pairs: true });
  assert.deepStrictEqual(T.readAll(lk3).desc, dirty); assert.deepStrictEqual(T.readAll(idle).desc, dirty);
  // leading empty cells stay empty in a repeating text column
  { const n = 5000, a = [], b = []; for (let i = 0; i < n; i++) { a.push(i < 3 || i % 50 === 0 ? null : 'v' + (i % 40)); b.push(i % 3); }
    assert.deepStrictEqual(T.readAll(T.pack({ a, b })).a, a); }
  // number groups past the hash table's first size (1.5.7 grows it as it fills): first-seen ids, NaN one group, -0 = 0
  { const ng = T._core._i.numGroups, N = 200000, f = new Float64Array(N);
    for (let i = 0; i < N; i++) f[i] = i % 997 === 0 ? NaN : i % 991 === 0 ? -0 : ((i * 7919) % 30011) / 100 + 0.005;
    const G = ng(f, N), m = new Map(); let ok = true;
    for (let i = 0; i < N; i++) { const k = f[i] !== f[i] ? 'n' : f[i] === 0 ? 0 : f[i]; if (!m.has(k)) m.set(k, m.size); if (G.codes[i] !== m.get(k)) { ok = false; break; } }
    assert.ok(ok && G.groups === m.size, 'number groups'); }
  // 1.7.0: a linked number column keeps -0 apart from 0 (a -0 row in a group whose value is 0 used to read back as 0)
  { const N = 60000, code = [], val = new Float64Array(N);
    for (let i = 0; i < N; i++) { let s = Math.imul(i + 1, 2654435761) >>> 0; s ^= s >>> 15; s = Math.imul(s, 2246822519) >>> 0; s ^= s >>> 13; const g = s % 3000;
      code.push('k' + g); val[i] = g < 300 ? ((s >>> 20) & 1 ? -0 : 0) : Math.sin(g) * 12345.678; }
    for (const o of [{}, { pairs: true }]) { const got = T.read(T.pack({ code, val }, o), 'val'); let w = 0; for (let i = 0; i < N; i++) if (!Object.is(got[i], val[i])) w++; assert.strictEqual(w, 0, 'linked -0 kept'); }
    const vb = new Float64Array(N); for (let i = 0; i < N; i++) vb[i] = val[i] === 0 ? 0 : val[i];   // without -0 the link is still found
    assert.strictEqual(T.head(T.pack({ code, val: vb })).cols[1].encoding, 10, 'link still found without -0'); }
  console.log('both formats: all checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
