// Pass/fail checks for the LFCP front door (no timing). node modules/lfcp2/test/front-door.test.js
const assert = require('assert'), L1 = require('../../lfc-pack/lfc-pack.js'), F = require('../lfcp2.js');
(async () => {
  await L1.init();
  const file = await L1.packColumnsParallel({ n: Float64Array.from([1, 2.5, NaN, 4]), t: ['a', null, 'c', 'a'] });
  assert.deepStrictEqual(F.formatOf(file).major, 1);
  const r = await F.open(file);
  assert.strictEqual(r.major, 1); assert.deepStrictEqual(r.names().sort(), ['n', 't']); assert.strictEqual(r.rows(), 4);
  const n = r.read('n'); assert.strictEqual(n[0], 1); assert.strictEqual(n[1], 2.5); assert.ok(Number.isNaN(n[2])); assert.strictEqual(n[3], 4);
  const all = r.readAll(); assert.deepStrictEqual(Array.from(all.t), ['a', null, 'c', 'a']);
  // refusals
  const bad = file.slice(); bad[bad.length - 1] = 0; assert.throws(() => F.formatOf(bad), /not an LFCP file/);
  const m3 = file.slice(); new DataView(m3.buffer).setUint16(m3.length - 8, 3, true); assert.throws(() => F.formatOf(m3), /unsupported format major 3/);
  assert.throws(() => F.formatOf(new Uint8Array(4)), /shorter than 16/);
  const m2 = file.slice(); new DataView(m2.buffer).setUint16(m2.length - 8, 2, true);
  await assert.rejects(F.open(m2), /format 2 reader is not built yet/);
  // today's format-1 reader refuses major 2 cleanly
  assert.throws(() => L1.unpackColumns(m2), /major|version|unsupported/i);
  console.log('front door: 9 checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
