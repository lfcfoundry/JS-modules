// Pass/fail checks for stream mode (no timing). node modules/lfc-pack/test/v2/stream.test.js
const assert = require('assert');
const LP = require('../../lfc-pack.js'), C = Object.assign({}, LP.tables._core, { init: () => LP.init() }), E = { edit: LP.tables.edit }, S = { writer: LP.tables.writer, reader: LP.tables.reader, readAll: LP.tables.readStream }, F = { open: async (b) => ({ read: (k) => LP.tables.read(b, k) }) };
(async () => {
  await C.init();
  const n = 150000, a = new Float64Array(n), t = new Array(n);
  for (let i = 0; i < n; i++) { a[i] = i % 7 === 0 ? NaN : i * 0.25; t[i] = i % 11 === 0 ? null : 'w' + ((i * 7919) % 5000) + (i % 3 ? '' : 'é'); }
  const w = S.writer({ columns: [{ name: 'a', kind: 'num' }, { name: 't', kind: 'text' }] }), chunks = [];
  for (let s = 0; s < n; s += 40000) chunks.push(...w.push({ a: a.subarray(s, s + 40000), t: t.slice(s, s + 40000) }));
  assert.ok(chunks.length >= 3, 'groups go out before the end');
  chunks.push(...w.finish());
  const tot = chunks.reduce((x, c) => x + c.length, 0), f = new Uint8Array(tot); let o = 0; for (const c of chunks) { f.set(c, o); o += c.length; }
  assert.strictEqual(C.head(f).mode, 'stream');
  const back = S.readAll(f);
  for (let i = 0; i < n; i++) { const x = a[i], y = back.a[i]; assert.ok(x === y || (x !== x && y !== y), 'a ' + i); assert.strictEqual(back.t[i], t[i], 't ' + i); }
  // reading while it arrives, in small pieces
  let seen = 0; const rd = S.reader((g, start) => { assert.strictEqual(start, seen); seen += g.a.length; });
  for (let s = 0; s < f.length; s += 7777) rd.feed(f.subarray(s, s + 7777));
  assert.strictEqual(seen, n);
  // metadata at the front: page facts come with each page; the final head fits the first bytes and has the whole stream's facts
  let nulls = 0, mx = -Infinity; S.reader((g, start, fx) => { nulls += fx[0].nulls; mx = Math.max(mx, fx[0].max); assert.ok(fx[1].newWords >= 0 && fx[1].longestNew >= 0); }).feed(f);
  assert.strictEqual(nulls, Math.ceil(n / 7)); assert.strictEqual(mx, (n - 1) * 0.25);
  const h0 = C.head(f), fh = w.finalHead(); assert.strictEqual(fh.length, h0.headBytes, 'final head has the same length as the start');
  assert.strictEqual(h0.final, false); assert.strictEqual(h0.cols[0].typeName, 'double');
  const f2 = f.slice(); f2.set(fh, 0); const h2 = C.head(f2.subarray(0, fh.length));
  assert.strictEqual(h2.final, true); assert.strictEqual(h2.rows, n); assert.strictEqual(h2.cols[0].nulls, nulls); assert.strictEqual(h2.cols[0].max, (n - 1) * 0.25);
  assert.strictEqual(h2.cols[1].distinct, new Set(t.filter(x => x !== null)).size); assert.strictEqual(h2.cols[1].ascii, false);
  const back2 = S.readAll(f2); assert.strictEqual(back2.t[5], t[5]);
  // declared types are in the start head from the first byte
  const w3 = S.writer({ columns: [{ name: 'id', type: 'whole', bits: 32 }, { name: 'price', type: 'decimal', scale: 2 }, { name: 'day', type: 'date', format: 'YYYY-MM-DD' }, { name: 'state', type: 'label' }] });
  const s3 = w3.push({ id: [1, 2], price: [1.25, 3.5], day: ['2026-11-30', '2026-12-01'], state: ['MI', 'OH'] })[0], h3 = C.head(s3);
  assert.deepStrictEqual(h3.cols.map(c => c.typeName), ['whole', 'decimal', 'date-time text', 'label']);
  assert.strictEqual(h3.cols[0].param, 32); assert.strictEqual(h3.cols[1].param, 2); assert.strictEqual(h3.cols[2].format, 'YYYY-MM-DD');
  const c3 = [s3, ...w3.finish()], f3 = new Uint8Array(c3.reduce((x, c) => x + c.length, 0)); o = 0; for (const c of c3) { f3.set(c, o); o += c.length; }
  const b3 = S.readAll(f3); assert.strictEqual(b3.day[1], '2026-12-01'); assert.strictEqual(b3.price[0], 1.25);
  console.log('stream: all checks passed (' + f.length + ' bytes)'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
