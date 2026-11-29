// Pass/fail checks for stream mode (no timing). node modules/lfcp2/test/stream.test.js
const assert = require('assert'), C = require('../lfcp2-core.js'), S = require('../lfcp2-stream.js');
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
  console.log('stream: all checks passed (' + f.length + ' bytes)'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
