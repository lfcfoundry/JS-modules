// Pass/fail checks for files with several parts: tables, documents, raw files, graphs (no timing).
const assert = require('assert');
const LP = require('../../lfc-pack.js'), C = Object.assign({}, LP.tables._core, { init: () => LP.init() }), E = { edit: LP.tables.edit }, S = { writer: LP.tables.writer, reader: LP.tables.reader, readAll: LP.tables.readStream }, F = { open: async (b) => ({ read: (k) => LP.tables.read(b, k) }) };
(async () => {
  await C.init();
  const nodes = { id: Float64Array.from([0, 1, 2, 3]), label: ['a', 'b', null, 'd'] };
  const g = C.graphTable([2, 0, 1, 0], [3, 1, 2, 2], true);
  assert.deepStrictEqual(Array.from(g.from), [0, 0, 1, 2]); assert.deepStrictEqual(Array.from(g.to), [1, 2, 2, 3]); assert.deepStrictEqual(Array.from(g.order), [1, 3, 2, 0]);
  const story = { title: 'T', passages: [{ id: 1, text: 'Hello é' }] }, font = new Uint8Array([0, 1, 0, 0, 9, 8, 7]);
  const f = C.packFile({ tables: { nodes, links: g }, docs: { story }, blobs: { 'font.ttf': font } }, { app: { v: 1 } });
  const o = C.openFile(f);
  // the parts directory is in the start head: the first bytes list every table, document and file with where it is
  { const hd = C.head(f); const first = C.head(f.subarray(0, hd.headBytes)); assert.deepStrictEqual(first.parts.map(p => p.name), ["links", "story", "font.ttf"]); const p0 = first.parts[0]; assert.deepStrictEqual(Array.from(C.read(f.subarray(p0.off, p0.off + p0.len), "from")), [0, 0, 1, 2]); }
  assert.deepStrictEqual(Array.from(C.read(f, 'label')), ['a', 'b', null, 'd']);   // the first table is the main table
  assert.deepStrictEqual(o.tables(), ['links']); assert.deepStrictEqual(o.docs(), ['story']); assert.deepStrictEqual(o.blobs(), ['font.ttf']);
  const lk = o.table('links'); assert.deepStrictEqual(Array.from(C.read(lk, 'to')), [1, 2, 2, 3]); assert.strictEqual(C.head(lk).rows, 4);
  assert.deepStrictEqual(o.doc('story'), story); assert.deepStrictEqual(Array.from(o.blob('font.ttf')), Array.from(font));
  assert.throws(() => o.doc('nope'), /no document named nope/);
  // documents and files only (no main table)
  const f2 = C.packFile({ docs: { story } }); assert.deepStrictEqual(C.openFile(f2).doc('story'), story);
  // parts survive an edit save and a repack
  const ed = E.edit(f); ed.set('label', 2, 'c'); const f3 = ed.save();
  assert.strictEqual(C.read(f3, 'label')[2], 'c'); assert.deepStrictEqual(C.openFile(f3).doc('story'), story); assert.deepStrictEqual(Array.from(C.read(C.openFile(f3).table('links'), 'from')), [0, 0, 1, 2]);
  const f4 = ed.save({ compact: true }); assert.deepStrictEqual(Array.from(C.openFile(f4).blob('font.ttf')), Array.from(font)); assert.strictEqual(C.read(f4, 'label')[2], 'c');
  // sort keys: sorting rows by them gives the same order as sorting by the text (nulls last)
  const words = ['pear', 'apple', null, 'fig', 'apple', 'kiwi'], tcol = []; for (let i = 0; i < 4000; i++) tcol.push(words[(i * 7) % 6]);
  const sk = C.sortKeys(C.pack({ t: tcol }), 't'), byKey = [...tcol.keys()].sort((a, b) => sk.keys[a] - sk.keys[b] || a - b);
  const byText = [...tcol.keys()].sort((a, b) => { const x = tcol[a], y = tcol[b]; if (x === y) return a - b; if (x == null) return 1; if (y == null) return -1; return x < y ? -1 : 1; });
  assert.deepStrictEqual(byKey, byText);
  console.log('parts: all checks passed (' + f.length + ' bytes)'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
