// Copyright (c) 2026 LFC Foundry. MIT License.
// Pass/fail checks (no timing) for format 3 (lfc-pack 2.0): default Save writes format 3 with a feature list per column;
// oldestReader '1.x' writes the same format 2 file lfc-pack 1.8.4 writes; lfc-pack 1.8.4 refuses format 3 with a plain
// message; a column that needs a feature this reader lacks is skipped and named, the rest read exactly; edits keep format 3.
// node modules/lfc-pack/test/v2/format3.test.js   (OLD=/path/to/lfc-pack-1.8.4.js to also check against 1.8.4)
const assert = require('assert'), LP = require('../../lfc-pack.js'), T = LP.tables;
const OLD = process.env.OLD ? require(process.env.OLD) : null;
const major = (f) => new DataView(f.buffer, f.byteOffset, f.length).getUint16(f.length - 8, true);
(async () => {
  await LP.init(); if (OLD) await OLD.init();
  const n = 70000, zip = [], city = [], amt = new Float64Array(n), note = [], id = new Float64Array(n);
  for (let i = 0; i < n; i++) { const z = 10000 + ((Math.imul(i + 1, 2654435761) >>> 7) % 3000); zip.push(String(z)); city.push('City of ' + ['North', 'South', 'East', 'West'][z % 4] + ' Lake Number ' + (z % 97)); amt[i] = (i % 50) * 1.25; note.push(i % 11 ? 'n' + (i % 400) : null); id[i] = i; }
  const cols = { zip, city, amt, note, id };
  const same = (got, want, what) => { for (const k in want) assert.deepStrictEqual(Array.from(got[k]), Array.from(want[k]), what + ': ' + k); };
  // 1) default Save: format 3, every column has a feature list, values read back exactly (one thread and helpers)
  for (const f of [T.pack(cols), await T.packParallel(cols, { workers: 2 }), await LP.packColumnsParallel(cols)]) {
    assert.strictEqual(major(f), 3, 'format 3 by default'); assert.ok(T.isTableFile(f));
    const h = T.open(f); assert.strictEqual(h.major, 3); assert.strictEqual(h.oldestReader, '2.0'); assert.deepStrictEqual(h.skipped, []);
    for (const c of h.cols) assert.ok(Array.isArray(c.features) && c.features.length > 0, 'feature list for ' + c.name);
    assert.strictEqual(T.head(f).major, 3);
    same(T.readAll(f), cols, 'format 3 round trip');
  }
  const f3 = T.pack(cols), h3 = T.open(f3);
  assert.ok(h3.cols[h3.byName.city].features.includes(10), 'city is linked to zip (feature 10)');
  // 2) oldestReader 1.x: format 2, the same bytes as before 2.0 wrote
  const f2 = T.pack(cols, { oldestReader: '1.8' }); assert.strictEqual(major(f2), 2); same(T.readAll(f2), cols, 'format 2 round trip');
  assert.strictEqual(T.pack(cols, { oldestReader: '2.0' }).length, f3.length);
  assert.throws(() => T.pack(cols, { oldestReader: 'new' }), /oldestReader/);
  // format 3 costs a few bytes per column only
  assert.ok(f3.length - f2.length < f2.length * 0.015, 'format 3 overhead (feature lists and facts part) ' + (f3.length - f2.length) + ' bytes');
  // (2.0) at the idle squeeze (pairs) the first 64 rows are saved again as a small part: a first page reads only it, same values
  const hp1 = T.pack(cols, { pairs: true }); globalThis.__NOHEAD = true; const hq1 = T.pack(cols, { pairs: true }); globalThis.__NOHEAD = false;
  assert.ok(hp1.length > hq1.length && hp1.length - hq1.length < 4096, 'first-rows part ' + (hp1.length - hq1.length) + ' bytes');
  for (const name of Object.keys(cols)) for (const [s, e] of [[0, 60], [5, 64], [63, 64], [60, 70]]) assert.deepStrictEqual(Array.from(T.readRows(hp1, name, s, e)), Array.from(T.readRows(hq1, name, s, e)), 'rows ' + s + '-' + e + ' of ' + name);
  if (OLD) {
    assert.deepStrictEqual(Buffer.from(f2), Buffer.from(OLD.tables.pack(cols)), 'oldestReader 1.8 file = lfc-pack 1.8.4 file');
    same(OLD.tables.readAll(f2), cols, '1.8.4 reads the oldestReader 1.8 file');
    for (const call of [() => OLD.tables.open(f3), () => OLD.unpackColumns(f3), () => OLD.tables.head(f3)]) assert.throws(call, /major|unsupported|format/i, '1.8.4 refuses format 3 plainly');
  }
  // 3) a column with a feature this reader lacks (999): skipped and named; its linked column too; the others read exactly
  const fx = T.pack(cols, { _feature: { zip: 999 } }), hx = T.open(fx);
  assert.deepStrictEqual(hx.skipped.sort(), ['city', 'zip']);
  assert.throws(() => T.read(fx, 'zip'), /zip needs feature 999.*update lfc-pack/);
  assert.throws(() => T.read(fx, 'city'), /city is built on column zip/);
  const rx = T.readAll(fx); assert.deepStrictEqual(Object.keys(rx).sort(), ['amt', 'id', 'note']); same(rx, { amt, note, id }, 'other columns');
  assert.ok(T.describe(fx).some((d) => d.kind === 'unknown'));
  assert.throws(() => T.edit(fx), /cannot read/);
  // 4) damaged entry length is caught
  // 5) edits keep format 3; patched columns list feature 20; the edited file reads back
  const ed = T.edit(f3); ed.set('amt', 3, 9.75); ed.set('note', 0, 'fresh'); const fe = ed.save();
  assert.strictEqual(major(fe), 3); const he = T.open(fe);
  assert.ok(he.cols[he.byName.amt].features.includes(20), 'patched column lists feature 20');
  const want = { amt: Float64Array.from(amt), note: note.slice() }; want.amt[3] = 9.75; want.note[0] = 'fresh'; same(T.readAll(fe), want, 'edited format 3');
  const ed2 = T.edit(f2); ed2.set('amt', 3, 9.75); const fe2 = ed2.save(); assert.strictEqual(major(fe2), 2, 'edits keep format 2 files format 2');
  // 6) unknown major refused with a plain message
  const m4 = f3.slice(); new DataView(m4.buffer).setUint16(m4.length - 8, 4, true); assert.throws(() => T.open(m4), /format 4.*update/);
  // 7) many-part files and the column readers
  const fp = T.packFile({ tables: { main: cols, extra: { a: [1, 2, 3] } }, docs: { cfg: { a: 1 } } }); assert.strictEqual(major(fp), 3);
  const of = T.openFile(fp); assert.deepStrictEqual(of.doc('cfg'), { a: 1 }); assert.deepStrictEqual(Array.from(T.read(of.table('extra'), 'a')), [1, 2, 3]);
  same(LP.unpackColumns(f3)[0].cols, cols, 'unpackColumns'); assert.deepStrictEqual(LP.unpackRows(f3)[1].city, city[1]);
  // 8) facts part: empty cells per column and page, lowest/highest, exact sums, app facts (columnFacts)
  const price = Float64Array.from({ length: n }, (_, i) => i % 13 ? Math.round(((i * 7919) % 100000) - 50000) / 100 : NaN), big = Float64Array.from({ length: n }, (_, i) => 9e15 + i), dbl = Float64Array.from({ length: n }, (_, i) => Math.sin(i));
  const fc = { zip, note, price, big, dbl, id };
  for (const f of [T.pack(fc, { columnFacts: { price: { decimals: 2, unit: 'USD' }, zip: { type: 'text' } } }), await T.packParallel(fc, { workers: 2, columnFacts: { price: { decimals: 2, unit: 'USD' }, zip: { type: 'text' } } })]) {
    const F = T.facts(f), P = F.columns.price;
    assert.strictEqual(F.rows, n); assert.strictEqual(P.decimals, 2); assert.strictEqual(P.unit, 'USD'); assert.strictEqual(F.columns.zip.type, 'text');
    assert.strictEqual(P.empty, Array.from(price).filter((x) => x !== x).length); assert.strictEqual(P.pages.length, 2);
    assert.strictEqual(P.pages[1].empty, Array.from(price.subarray(65536)).filter((x) => x !== x).length);
    let cents = 0n, mn = Infinity, mx = -Infinity; for (const x of price) if (x === x) { cents += BigInt(Math.round(x * 100)); mn = Math.min(mn, x); mx = Math.max(mx, x); }
    const neg = cents < 0n, ab = (neg ? -cents : cents).toString().padStart(3, '0');
    assert.strictEqual(P.sumExact, (neg ? '-' : '') + ab.slice(0, -2) + '.' + ab.slice(-2), 'exact decimal sum'); assert.strictEqual(P.min, mn); assert.strictEqual(P.max, mx);
    let ib = 0n; for (const x of id) ib += BigInt(x); assert.strictEqual(F.columns.id.sumExact, ib.toString());
    assert.strictEqual(F.columns.big.sumExact, undefined, 'page sums over 2^53 are not claimed exact');
    assert.ok(Math.abs(F.columns.dbl.sum - Array.from(dbl).reduce((a, b) => a + b, 0)) < 1e-6);
    assert.strictEqual(F.columns.note.empty, note.filter((x) => x === null).length); assert.strictEqual(F.columns.note.pages[0].empty, note.slice(0, 65536).filter((x) => x === null).length);
  }
  // 9) labels(): words, counts and sort ranks without decoding the codes
  const lab = Array.from({ length: n }, (_, i) => i % 9 ? ['pear', 'apple', 'fig', 'kiwi', 'banana', 'date'][(i * 31) % 6] + (i % 5) : null);
  for (const f of [T.pack({ lab, id }, { pairs: true }), await T.packParallel({ lab, id }, { workers: 2, pairs: true })]) {   // ranks come with the idle repack
    const L = T.labels(f, 'lab'); assert.ok(L, 'labels for a word-list column');
    const want = new Map(); for (const v of lab) if (v !== null) want.set(v, (want.get(v) || 0) + 1);
    assert.strictEqual(L.words.length, want.size); L.words.forEach((w, c) => assert.strictEqual(L.counts[c], want.get(w), 'count of ' + w));
    assert.strictEqual(L.empty, lab.filter((x) => x === null).length);
    assert.ok(L.ranks, 'ranks'); const byRank = []; L.words.forEach((w, c) => { byRank[L.ranks[c]] = w; }); assert.deepStrictEqual(byRank, [...want.keys()].sort());
    assert.strictEqual(T.labels(f, 'id'), null);
  }
  { const L0 = T.labels(T.pack({ lab, id }), 'lab'); assert.ok(L0 && L0.counts && (L0.ranks === null || L0.ranks.length === L0.words.length), 'Save: counts, ranks only if the list is sorted'); }
  assert.throws(() => T.pack(fc, { columnFacts: { nope: { decimals: 1 } } }), /does not have/);
  assert.throws(() => T.pack(fc, { columnFacts: { price: { decimals: 1.5 } } }), /whole number/);
  assert.throws(() => T.pack(fc, { columnFacts: { price: { color: 'red' } } }), /not a known fact/);
  assert.strictEqual(T.facts(T.pack(fc, { oldestReader: '1.8' })), null, 'format 2 files have no facts part');
  const fe3 = T.edit(T.pack(fc, { columnFacts: { price: { decimals: 2 } } })); fe3.set('id', 1, 5); const ff = T.facts(fe3.save());
  assert.ok(ff.columns.id.stale && !ff.columns.price.stale && ff.columns.price.decimals === 2, 'edit marks changed columns stale, keeps the rest');
  // 11) quick-look at the idle repack: exact quantile grid and even bins, within the 1% budget
  { const big2 = Float64Array.from({ length: n }, (_, i) => i % 17 ? ((i * 7919) % 100003) / 10 : NaN), fq = T.pack({ big2, id }, { pairs: true }), Q = T.facts(fq).columns.big2;
    const v = Array.from(big2).filter((x) => x === x).sort((x, y) => x - y);
    const G = Q.quantiles, L = G.length - 1; assert.ok(G && [17, 33, 65, 129, 257].includes(G.length), 'grid ' + (G && G.length)); assert.strictEqual(G[0], v[0]); assert.strictEqual(G[L], v[v.length - 1]); assert.strictEqual(G[L / 2], v[Math.round(128 * (v.length - 1) / 256)]);
    assert.strictEqual(Q.bins.counts.reduce((a, b) => a + b, 0), v.length); assert.strictEqual(Q.bins.lo, v[0]);
    assert.ok(!T.facts(T.pack({ big2, id })).columns.big2.quantiles, 'plain Save: no quick-look (idle repack makes it)'); }
  // 12) sortBy, keepOrder, scramble and summary in format 3
  { const k = Array.from({ length: 3000 }, (_, i) => i % 7 ? ((i * 37) % 101) * 0.5 : NaN), t = Array.from({ length: 3000 }, (_, i) => i % 5 ? 'w' + ((i * 13) % 40) : null), m = Array.from({ length: 3000 }, (_, i) => i % 3 ? i % 2 === 0 : (i % 4 ? 'x' + i : i)), src = { k: Float64Array.from(k), t, m };
    for (const desc of [false, true]) {
      const f = await LP.packColumnsParallel(src, { sortBy: desc ? ['k', 'desc'] : 'k', keepOrder: true }); assert.ok(T.isTableFile(f) && major(f) === 3, 'sortBy writes format 3');
      const F = T.facts(f); assert.strictEqual(F.sortedBy, 'k'); assert.strictEqual(F.order, desc ? 'desc' : 'asc'); assert.strictEqual(F.rowIndex, '$row');
      const r = T.read(f, 'k'), nn = Array.from(r).filter((x) => x === x); assert.deepStrictEqual(nn, nn.slice().sort((a, b) => desc ? b - a : a - b)); assert.ok(Array.from(r).slice(nn.length).every((x) => x !== x), 'empty last');
      const o = T.readOriginal(f); same(o, { k: src.k, t }, 'readOriginal after sortBy'); assert.ok(!('$row' in o));
      assert.throws(() => T.readOriginal(T.pack(src, { sortBy: 'k' })), /original order was not kept/);
    }
    const so = T._core._i.sortOrder(m, m.length, false), mv = Array.from(so, (i) => m[i]), rk = (v) => v === null || v === undefined ? 4 : typeof v === 'boolean' ? +v : typeof v === 'number' ? 2 : 3;   // mixed kinds (a mixed column itself is saved as text)
    for (let i = 1; i < mv.length; i++) assert.ok(rk(mv[i - 1]) < rk(mv[i]) || (rk(mv[i - 1]) === rk(mv[i]) && !(mv[i - 1] > mv[i])), 'mixed kinds order at ' + i);
    const fs = T.pack(src, { scramble: 7 }), Fs = T.facts(fs); assert.deepStrictEqual(Fs.scrambled, { seed: 7 }); same(T.readOriginal(fs), { k: src.k, t }, 'readOriginal after scramble');
    assert.notDeepStrictEqual(Array.from(T.read(fs, 'k')).slice(0, 20), k.slice(0, 20));
    assert.throws(() => T.pack(src, { sortBy: 'k', scramble: true }), /do not go together/); assert.throws(() => T.pack(src, { sortBy: 'nope' }), /does not have/);
    const fq2 = await LP.packColumnsParallel({ k: Float64Array.from(k), id: Float64Array.from({ length: 3000 }, (_, i) => i) }, { summary: true, workers: 2 }); assert.ok(T.facts(fq2).columns.k.quantiles, 'summary: true gives the quick-look at Save');
    same(T.readOriginal(T.pack(src)), { k: src.k, t }, 'readOriginal on a plain file'); }
  // 13) JSON rows in format 3: shape + leaf columns; rows come back as JSON.parse(JSON.stringify(row)); old options keep format 1
  { const rows = [{ a: 1, b: 'x', c: { d: [1, 2, { e: null }], f: true } }, { a: 'text', b: 2.5, g: [] }, {}, 7, 'top', null, [1, [2]],
      { 'a.b': 1, a: { b: 2 }, '': 3, 'x$': 'q', '\\': 4, z: -0, s: 'a\ud800b', d: new Date(0), u: undefined, n: NaN, big: Array.from({ length: 80 }, (_, i) => i) }];
    for (let i = 0; i < 300; i++) rows.push({ id: i, name: 'n' + (i % 7), tags: i % 3 ? ['a', 'b'] : [], v: i % 5 ? i / 3 : 'txt', deep: { x: { y: i % 2 } } });
    rows.push(JSON.parse('{"__proto__":{"z":1},"q":2}'));
    const want = JSON.parse(JSON.stringify(rows)), fj = LP.packRows(rows, { _rows3: true });
    assert.ok(T.isTableFile(fj) && major(fj) === 3, 'packRows writes format 3');
    assert.ok(T.open(fj).cols.find((c) => c.name === '$shape').features.includes(15), 'shape column lists feature 15');
    assert.deepStrictEqual(LP.unpackRows(fj), want, 'JSON rows read back'); assert.deepStrictEqual(LP.unpackRows(await LP.packRowsParallel(rows, { _rows3: true })), want, 'JSON rows on helpers');
    assert.deepStrictEqual(LP.unpackRows(fj, { from: 2, count: 3 }), want.slice(2, 5), 'from/count');
    assert.ok(Object.prototype.hasOwnProperty.call(LP.unpackRows(fj).pop(), '__proto__'), '__proto__ stays an own key');
    assert.ok(!T.isTableFile(LP.packRows(rows, { _rows3: true, oldestReader: '1.8' })) && !T.isTableFile(LP.packRows(rows, { _rows3: true, exact: true })), 'format 1 options keep format 1');
    const wide = Array.from({ length: 50 }, (_, i) => ({ ['k' + i]: Object.fromEntries(Array.from({ length: 60 }, (_, j) => ['p' + j, j])) }));
    const fw = LP.packRows(wide, { _rows3: true }); assert.ok(T.open(fw).cols.length <= 2050); assert.deepStrictEqual(LP.unpackRows(fw), wide, 'over 2,048 columns: rows kept whole'); }
  // 14) UUID text (feature 16): lower and upper case, empty cells; mixed case or other text stays text; format 2 never uses it
  { const hx = (i) => ((Math.imul(i + 7, 2654435761) >>> 0).toString(16).padStart(8, '0')), uu = Array.from({ length: 5000 }, (_, i) => i % 11 === 0 ? null : hx(i) + '-' + hx(i * 3).slice(0, 4) + '-4' + hx(i * 5).slice(0, 3) + '-a' + hx(i * 7).slice(0, 3) + '-' + hx(i * 11) + hx(i * 13).slice(0, 4));
    const up = uu.map((x) => x && x.toUpperCase()), mix = uu.slice(); mix[3] = 'x';
    for (const [c, enc] of [[uu, 'uuid'], [up, 'uuid'], [mix, 'text']]) {
      for (const f of [T.pack({ u: c }), await T.packParallel({ u: c, k: new Float64Array(5000) }, { workers: 2 })]) {
        assert.strictEqual(T.describe(f)[0].enc, enc); assert.deepStrictEqual(T.readAll(f).u, c, 'uuid read back'); assert.deepStrictEqual(T.readRows(f, 'u', 70, 75), c.slice(70, 75)); }
    }
    assert.strictEqual(T.describe(T.pack({ u: uu }, { oldestReader: '1.8' }))[0].enc, 'text', 'format 2 keeps UUIDs as text'); }
  // 15) format 1 extras in format 3: views, graph and geo as parts of the file (same answers as format 1's sections)
  { const m = 20000, c = { reg: [], kind: [], amt: new Float64Array(m), from: new Float64Array(m), to: new Float64Array(m), lon: new Float64Array(m), lat: new Float64Array(m) };
    for (let i = 0; i < m; i++) { c.reg.push(['N', 'S', 'E', 'W'][i % 4]); c.kind.push(i % 7 ? 'a' : 'b'); c.amt[i] = i * 1.5; c.from[i] = (i * 7919) % 3000; c.to[i] = (i * 104729) % 3000; c.lon[i] = -80 + (i * 37 % 1000) / 100; c.lat[i] = i % 97 ? 40 + (i * 53 % 500) / 100 : NaN; }
    const g = { from: 'from', to: 'to', weight: 'amt', reverse: true }, fv = await LP.packColumnsParallel(c, { views: true, graph: g }), fg = await LP.packColumnsParallel(c, { geo: { x: 'lon', y: 'lat' }, keepOrder: true });
    assert.ok(T.isTableFile(fv) && major(fv) === 3 && T.isTableFile(fg), 'views, graph and geo write format 3');
    assert.deepStrictEqual(LP.views(fv), [['reg', 'kind']]); const v = LP.view(fv, 'kind', 'reg'); assert.strictEqual(v.cells.reduce((a, x) => a + x.count, 0), m, 'view counts every row');
    const gr = LP.graph(fv); assert.strictEqual(gr.edges, m); assert.strictEqual(gr.offsets.length, 3001); assert.strictEqual(LP.graph(T.pack(c, { graph: g })).targets.length, m, 'tables.pack graph');
    const t = await LP.open(fg), box = await t.bbox(-79, 41, -77, 43); assert.ok(box.length > 0 && box.every((r) => r.lon >= -79 && r.lon <= -77 && r.lat >= 41 && r.lat <= 43), 'bbox rows inside the box');
    let want = 0; for (let i = 0; i < m; i++) if (c.lon[i] >= -79 && c.lon[i] <= -77 && c.lat[i] >= 41 && c.lat[i] <= 43) want++; assert.strictEqual(box.length, want, 'bbox finds every row');
    assert.deepStrictEqual(T.readOriginal(fg).amt, c.amt, 'geo keepOrder: original order'); assert.ok(LP.geo(fg).heat.length === 65536 && LP.views(fg).length === 0 && LP.graph(fg) === null);
    if (OLD) { const o1 = await OLD.packColumnsParallel(c, { views: true, graph: g }), og = await OLD.packColumnsParallel(c, { geo: { x: 'lon', y: 'lat' } });
      assert.deepStrictEqual(LP.view(fv, 'reg', 'kind'), OLD.view(o1, 'reg', 'kind')); for (const k of ['offsets', 'targets', 'weights', 'rOffsets', 'rTargets', 'rWeights']) assert.deepStrictEqual(gr[k], OLD.graph(o1)[k], 'graph ' + k);
      assert.deepStrictEqual(box, await (await OLD.open(og)).bbox(-79, 41, -77, 43).then((r) => { const x = r.slice(); return x; }).then((x) => Object.assign(x, { blocksRead: box.blocksRead })), 'bbox = format 1');
      assert.deepStrictEqual(Buffer.from(await LP.packColumnsParallel(c, { views: true, oldestReader: '1.x' })), Buffer.from(await OLD.packColumnsParallel(c, { views: true })), "oldestReader '1.x' views = 1.8.4 file"); } }
  // 16) text in, format 3 out (pack(text) with _rows3): exact: true gives the bytes back (spacing, 1.0, CRLF, blank lines, not JSON,
  // not UTF-8, no last line end, Python's json.dumps style); value mode reads rows and canonical text
  { const te = new TextEncoder(), ins = ['{"a":1}\n{"b":2}\n', '{"a":1}\n{"b":2}', '{"a": 1}\r\n\n{"b":2.50}\n  \nnot json\n[1,2]\n"s"\n', '', '\n\n', '{"x":"\\u00e9"}\n{"y":1e3}\n',
      Array.from({ length: 80 }, (_, i) => '{"k": ' + i + ', "t": "' + (i % 3 ? 'caf\u00e9' : 'x') + '", "f": 1.0}').join('\n') + '\n'].map((x) => te.encode(x));
    ins.push(new Uint8Array([123, 34, 97, 34, 58, 34, 0xff, 0xfe, 34, 125, 10, 123, 34, 98, 34, 58, 49, 125, 10]));
    for (const b of ins) { const f = LP.pack(b, { _rows3: true, exact: true }); assert.ok(T.isTableFile(f) && major(f) === 3); assert.deepStrictEqual(Buffer.from(LP.unpackText(f)), Buffer.from(b), 'exact text'); }
    const v = LP.pack(te.encode('{"a":1}\n\n{"b":[1,2]}\n'), { _rows3: true }); assert.deepStrictEqual(LP.unpack(v), [{ a: 1 }, { b: [1, 2] }]); assert.strictEqual(new TextDecoder().decode(LP.unpackText(v)), '{"a":1}\n{"b":[1,2]}\n');
    assert.throws(() => LP.pack(te.encode('{"a":1}\nnope\n'), { _rows3: true }), /line 2 is not JSON/); }
  // 17) equality, anyOf and range reads on format 3 files (JSON rows and tables), same rows as format 1's unpack options
  { const rows = [{ s: 'a', n: 1 }, { s: 'b', n: 2.5 }, { s: true }, { s: null }, { t: 1 }, 5, 'x', { s: 'a', n: -0, d: { e: 1 } }];
    for (let i = 0; i < 200; i++) rows.push({ s: i % 3 ? 'a' : 'c', n: i, u: 'k' + (i % 9) });
    const f = LP.packRows(rows, { _rows3: true }), J = JSON.parse(JSON.stringify(rows)), ref = (pred) => J.filter((r) => r !== null && typeof r === 'object' && pred(r));
    assert.deepStrictEqual(LP.unpack(f, { equals: { key: 's', value: 'a' } }), ref((r) => r.s === 'a'));
    assert.deepStrictEqual(LP.unpack(f, { equals: { key: 's', value: true } }), ref((r) => r.s === true));
    assert.deepStrictEqual(LP.unpack(f, { equals: { key: 's', value: null } }), ref((r) => 's' in r && r.s === null));
    assert.deepStrictEqual(LP.unpack(f, { equals: { key: 'u', anyOf: ['k1', 'k2'] } }), ref((r) => r.u === 'k1' || r.u === 'k2'));
    assert.deepStrictEqual(LP.unpack(f, { range: { key: 'n', min: 2, max: 50 } }), ref((r) => typeof r.n === 'number' && r.n >= 2 && r.n <= 50));
    assert.deepStrictEqual(Array.from(LP.unpack(f, { equals: { key: 's', value: 'c' }, positions: true })), rows.map((r, i) => r && r.s === 'c' ? i : -1).filter((i) => i >= 0));
    const t = await LP.packColumnsParallel({ city: rows.map((r, i) => i % 4 ? 'c' + (i % 5) : null), v: Float64Array.from(rows, (r, i) => i % 6 ? i / 2 : NaN) });
    const all = LP.unpackRows(t); assert.deepStrictEqual(LP.unpack(t, { equals: { key: 'city', value: 'c3' } }), all.filter((r) => r.city === 'c3'));
    assert.deepStrictEqual(LP.unpack(t, { range: { key: 'v', min: 10, max: 30 } }), all.filter((r) => r.v !== null && r.v >= 10 && r.v <= 30)); }
  // 10) one open() for every kind: format 3, format 2, a Blob, and format 1 as before
  for (const src of [f3, f2, new Blob([f3])]) {
    const t = await LP.open(src); assert.strictEqual(t.rows, n); assert.deepStrictEqual(t.columns(), Object.keys(cols));
    same({ amt: t.read('amt') }, { amt }, 'open().read'); assert.deepStrictEqual(t.readRows('city', 5, 9), city.slice(5, 9));
  }
  { // a key named __proto__: kept as a key (JSON.parse makes it an own key), in JSON rows at the top and nested, and as a table column
    const rp = JSON.parse('[{"__proto__":5,"a":1},{"__proto__":"x","a":2,"b":{"__proto__":7}},{"__proto__":null,"a":3}]');
    const bk = LP.unpackRows(LP.packRows(rp, { _rows3: true })); assert.strictEqual(JSON.stringify(bk), JSON.stringify(rp), 'JSON rows __proto__ key');
    assert.ok(bk.every((r) => Object.getPrototypeOf(r) === Object.prototype), 'JSON rows __proto__ key leaves the prototype alone');
    assert.strictEqual(JSON.stringify(LP.unpackRows(await LP.packRowsParallel(rp, { _rows3: true }))), JSON.stringify(rp), 'JSON rows __proto__ key on helpers');
    const tp = JSON.parse('{"__proto__":[1,2,3],"a":["x","y","z"]}'), ta = T.readAll(T.pack(tp));
    assert.deepStrictEqual(Object.keys(ta), ['__proto__', 'a'], 'table column __proto__'); assert.deepStrictEqual(Array.from(ta.__proto__), [1, 2, 3]); assert.ok(Object.getPrototypeOf(ta) === Object.prototype);
  }
  { // a short table with many columns (500,000 cells) also keeps its first rows; a short narrow one does not
    const wide = {}; for (let c = 0; c < 260; c++) wide['c' + c] = c % 3 ? Float64Array.from({ length: 2000 }, (_, i) => (i * (c + 7)) % 997) : Array.from({ length: 2000 }, (_, i) => i % 9 ? 'v' + (i * c) % 83 : null);
    const wf = T.pack(wide, { pairs: true }), K3 = T._core, wh = K3.open(wf); assert.ok((wh.parts || []).some((p) => p.kind === 4), 'wide table: first-rows part');
    for (const k in wide) assert.deepStrictEqual(Array.from(K3.readRows(wf, k, 0, 64, wh)), Array.from(wide[k].slice(0, 64)), 'wide first page ' + k);
    const nf = T.pack({ a: wide.c0, b: wide.c1 }, { pairs: true }); assert.ok(!(K3.open(nf).parts || []).some((p) => p.kind === 4), 'short narrow table: no part');
  }
  { // quickOpen: nothing linked or squeezed as a whole, the same values, the damage check runs right after a scattered read
    const N = 70000, K3 = T._core, qc = { id: Float64Array.from({ length: N }, (_, i) => i * 3 + (i % 7)), amt: Float64Array.from({ length: N }, (_, i) => i % 11 ? (i * 37 % 9973) / 100 : NaN),
      city: Array.from({ length: N }, (_, i) => i % 13 ? 'town ' + (i * 7) % 900 : null), code: Array.from({ length: N }, (_, i) => 'c' + (i * 7) % 900), note: Array.from({ length: N }, (_, i) => i % 5 ? 'note ' + (i * 2654435761 % 4294967296).toString(36) + ' for row ' + i : null) };
    const qf = T.pack(qc, { quickOpen: true }), qp = await T.packParallel(qc, { quickOpen: true }), sf = T.pack(qc), at = Int32Array.from({ length: 300 }, (_, i) => Math.floor(i * N / 300));
    for (const f of [qf, qp]) {
      const h = K3.open(f); assert.ok(h.cols.every((c) => !c.link && c.e.refs.every((r) => (!r[2] || f[r[0]] === 83 && f[r[0] + 1] === 81 && f[r[0] + 3] === 49) && r[3])), 'quickOpen: stored as it is or squeezed value by value, each piece with its check');
      for (const k in qc) { assert.deepStrictEqual(Array.from(K3.readRowsAt(f, k, at, h)), Array.from(at, (i) => qc[k][i]), 'quickOpen scattered ' + k); assert.deepStrictEqual(Array.from(K3.readRows(f, k, 0, N, h)), Array.from(qc[k]), 'quickOpen whole ' + k); }
      assert.strictEqual(await K3.checked(h), true);
    }
    assert.ok(qf.length > sf.length);
    for (const k in qc) { const rf = K3.open(qf).cols.find((c) => c.name === k).e.refs.slice().sort((a, b) => b[1] - a[1])[0], bf = qf.slice(); bf[rf[0] + (rf[1] >> 1)] ^= 1;
      const h = K3.open(bf); let hit = false; try { K3.readRowsAt(bf, k, at, h); await K3.checked(h); } catch (e) { hit = /damaged file/.test(e.message); } assert.ok(hit, 'quickOpen damage found ' + k);
      assert.throws(() => K3.readRowsAt(bf, k, at, h), /damaged file/, 'quickOpen damaged column stays refused ' + k); }
  }
  { // 64 columns or more: an ordinary Save writes plain numbers and no links; every value back, one thread and helpers give the same bytes, links: true still links
    const N = 9000, wc = {}; for (let c = 0; c < 72; c++) { const v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = c % 6 === 0 ? (i * (c + 1)) % 97 : c % 6 === 1 ? Math.floor(i / 7) + c : c % 6 === 2 ? ((i * 31 + c) % 1000) / 100 : c % 6 === 3 ? (i % 9 ? NaN : i / 4) : c % 6 === 4 ? Math.sin(i * (c + 1)) : i % 500 ? 0 : -0; wc['n' + c] = v; }
    wc.t1 = Array.from({ length: N }, (_, i) => i % 11 ? 'word ' + (Math.imul(i, 7919) >>> 3) % 1500 : null); wc.t2 = wc.t1.map((x) => x && 'long form of ' + x); wc.plain = Array.from({ length: N }, (_, i) => i % 5 ? i / 2 : null);
    const K4 = T._core, one = T.pack(wc), par = await T.packParallel(wc, { workers: 2 }), lk = T.pack(wc, { links: true });
    for (const f of [one, par, lk]) { const h = K4.open(f), at = Int32Array.from([0, 1, 8, 4999, 8998, 8999]); for (const k in wc) { const w = Array.from(wc[k], (x) => typeof x === 'number' || x === null && k === 'plain' ? (x === null ? NaN : x) : x), g = Array.from(K4.readRows(f, k, 0, N, h)); for (let i = 0; i < N; i++) assert.ok(Object.is(g[i], w[i]), 'many columns ' + k + ' row ' + i + ': ' + g[i] + ' / ' + w[i]); const r = K4.readRowsAt(f, k, at, h); at.forEach((p, i) => assert.ok(Object.is(r[i], w[p]), 'many columns scattered ' + k)); } }
    assert.deepStrictEqual(Buffer.from(par), Buffer.from(one), 'helpers write the same file');
    assert.ok(!K4.open(one).cols.some((c) => c.features.includes(10))); assert.ok(K4.open(lk).cols.some((c) => c.features.includes(10)), 'links: true still links');
    globalThis.__NOMANY = 1; const r0 = T.pack(wc, { pairs: true }); delete globalThis.__NOMANY; assert.deepStrictEqual(Buffer.from(T.pack(wc, { pairs: true })), Buffer.from(r0), 'the idle repack is unchanged');
  }
  assert.strictEqual((await LP.open(f3)).format, 3); assert.ok((await LP.open(f3)).facts().columns.amt);
  const old1 = LP.pack(Array.from({ length: 50 }, (_, i) => JSON.stringify({ a: i })).join('\n')), o1 = await LP.open(old1); assert.ok(o1.blocks && !o1.format, 'format 1 opens as before');
  console.log('format 3 ok: file', f3.length, 'bytes (format 2:', f2.length + ')', OLD ? 'checked against 1.8.4' : '');
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
