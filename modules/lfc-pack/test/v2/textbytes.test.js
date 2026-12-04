// Pass/fail checks (no timing): format 2 text given as bytes ({ bytes, start, end }, since 1.5.0) writes the same file as the
// same text given as strings, timestamp holders (1.5.1) the same as their text, and tables.warm() answers. node modules/lfc-pack/test/v2/textbytes.test.js
const assert = require('assert'), LP = require('../../lfc-pack.js');
const te = new TextEncoder();
// back to back (shape 0), reversed with gaps (1), or all values pointing into one shared buffer with repeats (2)
function bc(a, shape) {
  const n = a.length, parts = a.map((v) => te.encode(v)), S = new Int32Array(n), E = new Int32Array(n);
  if (shape === 2) {
    const seen = new Map(), chunks = []; let p = 0;
    for (let i = 0; i < n; i++) { let o = seen.get(a[i]); if (o === undefined) { o = p; seen.set(a[i], o); chunks.push(parts[i]); p += parts[i].length; } S[i] = o; E[i] = o + parts[i].length; }
    const B = new Uint8Array(p); let q = 0; for (const c of chunks) { B.set(c, q); q += c.length; } return { bytes: B, start: S, end: E };
  }
  let tot = 7; for (const x of parts) tot += x.length + 2; const B = new Uint8Array(tot); let p = shape ? 7 : 0;
  const ord = [...Array(n).keys()]; if (shape) ord.reverse();
  for (const i of ord) { S[i] = p; B.set(parts[i], p); p += parts[i].length; E[i] = p; if (shape) p += 2; }
  return { bytes: shape ? B : B.subarray(0, p), start: S, end: E };
}
function rnd(seed) { let r = seed | 0; return () => { r = (Math.imul(r, 1103515245) + 12345) | 0; return (r >>> 8) / 16777216; }; }
function table(n, seed) {
  const R = rnd(seed), words = ['red', 'green', 'blue', 'café', '日本', '\u{1f600} smile', '', 'x'.repeat(40)];
  const code = [], label = [], free = [], num = new Float64Array(n), url = [];
  for (let i = 0; i < n; i++) {
    const k = (R() * 300) | 0; code.push('C' + k); label.push(R() < 0.004 ? 'odd' : words[k % words.length] + '-' + (k % 37));   // label follows code, with a few exceptions
    free.push(R() < 0.05 ? '' : 'note ' + ((R() * 1e9) | 0) + (i % 7 ? '' : ' über')); num[i] = Math.round(R() * 1e5) / 100; url.push('https://e.example/item/' + k + '?p=' + (i % 3));
  }
  return { code, label, free, num, url };
}
(async () => {
  await LP.init();
  for (const [n, seed] of [[1, 1], [5, 2], [3000, 3], [70000, 4]]) {
    const s = table(n, seed);
    for (const shape of [0, 1, 2]) {
      const b = {}; for (const k in s) b[k] = Array.isArray(s[k]) ? bc(s[k], shape) : s[k];
      for (const o of [{}, { templates: true }, { pairs: true }]) {
        const plan1 = {}, plan2 = {};
        const x = LP.tables.pack(s, Object.assign({ plan: plan1 }, o)), y = LP.tables.pack(b, Object.assign({ plan: plan2 }, o));
        assert.ok(Buffer.from(x).equals(Buffer.from(y)), `same bytes n=${n} shape=${shape} ${JSON.stringify(o)}`);
        assert.deepStrictEqual(plan2, plan1, 'same plan');
        // a re-save with the plan (links checked, not searched) is the same too
        assert.ok(Buffer.from(LP.tables.pack(s, Object.assign({ plan: plan1 }, o))).equals(Buffer.from(LP.tables.pack(b, Object.assign({ plan: plan2 }, o)))), 're-save with plan');
        const r = LP.tables.readAll(y); for (const k in s) if (Array.isArray(s[k])) assert.deepStrictEqual(r[k], s[k], 'reads back ' + k);
      }
      const p = await LP.tables.packParallel(b); assert.ok(Buffer.from(p).equals(Buffer.from(LP.tables.pack(s))), 'packParallel same bytes');
    }
  }
  // refused: not UTF-8, a value starting inside a character, offsets outside the bytes, different lengths
  assert.throws(() => LP.tables.pack({ a: { bytes: new Uint8Array([0xff]), start: [0], end: [1] }, b: new Float64Array(1) }), /not valid UTF-8/);
  assert.throws(() => LP.tables.pack({ a: { bytes: new Uint8Array([0xc3, 0xa9]), start: [0, 1], end: [1, 2] }, b: new Float64Array(2) }), /UTF-8|inside a character/);
  assert.throws(() => LP.tables.pack({ a: { bytes: new Uint8Array([65]), start: [0], end: [2] }, b: new Float64Array(1) }), /out of range/);
  assert.throws(() => LP.tables.pack({ a: { bytes: new Uint8Array([65]), start: [0], end: [1] }, b: new Float64Array(2) }), /differ in length/);
  // timestamp holders (1.5.1): the same file as the text they stand for, NaN = empty
  { const n = 5000, v = new Float64Array(n), t = [];
    for (let i = 0; i < n; i++) { v[i] = i % 97 ? 1.7e9 + i * 37 : NaN; t.push(v[i] !== v[i] ? null : new Date(v[i] * 1000).toISOString().slice(0, 19).replace('T', ' ')); }
    const a = LP.tables.pack({ d: { kind: 'ts', unit: 's', values: v, fmt: 'YYYY-MM-DD HH:MM:SS' }, x: new Float64Array(n) }), b = LP.tables.pack({ d: t, x: new Float64Array(n) });
    assert.ok(Buffer.from(a).equals(Buffer.from(b)), 'ts holder same bytes');
    const u = await LP.tables.packParallel({ d: { kind: 'ts', unit: 'us', values: v.map((x) => x * 1e6), fmt: 'YYYY-MM-DD HH:MM:SS.ffffff' }, x: new Float64Array(n) });
    assert.ok(Buffer.from(u).equals(Buffer.from(LP.tables.pack({ d: t.map((x) => x === null ? null : x + '.000000'), x: new Float64Array(n) }))), 'ts holder us same bytes');
    assert.throws(() => LP.tables.pack({ d: { kind: 'ts', unit: 's', values: Float64Array.from([1.5]), fmt: 'YYYY-MM-DD HH:MM:SS' } }), /precision/); }
  // warm(): no helpers in Node; answers true and the next Save is unchanged
  assert.strictEqual(await LP.tables.warm(), true);
  console.log('format 2 text as bytes and warm(): ok');
})().catch((e) => { console.error(e); process.exit(1); });
