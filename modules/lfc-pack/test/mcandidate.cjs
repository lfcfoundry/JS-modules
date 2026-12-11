// Copyright (c) 2026 LFC Foundry. MIT License.
globalThis.__QSMALL = 0;   // 1.8.4: this check pins the full-trial layouts of the default road, so small blocks keep it here (by default they take the quick layouts: same rows, other bytes; smallquick.cjs checks those)
// The optional V3 M candidate must not abort a valid number layout when its tANS table cannot encode 257 distinct bins.
// Run: node modules/lfc-pack/test/mcandidate.cjs
'use strict';
const assert = require('assert');
const mode = process.argv[2] || 'all';
if (mode === 'typed-small' || mode === 'typed-decimal') globalThis.__NKMIN = 512;
const JF = require('../lfc-pack.js');

let seed = 17;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
const distinct = Array.from({ length: 257 }, () => Math.floor(random() * 1e15));
assert.strictEqual(new Set(distinct).size, 257, 'seeded safe integers are distinct');
assert.ok(distinct.every(Number.isSafeInteger), 'seeded values are safe integers');

function rows(values) { return values.map((v) => ({ v })); }
function checkRows(got, values, label) {
  assert.deepStrictEqual(got, rows(values), label + ': exact rows and number values');
}
async function packText(values) {
  const text = rows(values).map((r) => JSON.stringify(r)).join('\n') + '\n';
  const bytes = await JF.pack(text, { block: 'flat' });
  checkRows(JF.unpack(bytes), values, 'general writer');
  return bytes;
}
async function packTyped(values, label) {
  const bytes = await JF.packBlock({ v: Float64Array.from(values) }, { share: false });
  checkRows(JF.unpackRows(bytes), values, label);
  return bytes;
}
(async () => {
  await JF.init();
  if (mode === 'typed-small' || mode === 'typed-decimal') {
    const values = mode === 'typed-decimal' ? distinct.map((v) => v / 1e6) : distinct;
    const label = mode === 'typed-decimal' ? 'typed scale > 100 branch' : 'typed scale <= 100 branch';
    assert.strictEqual(new Set(values).size, values.length, label + ': values are distinct');
    for (const n of [255, 256, 257]) await packTyped(values.slice(0, n), label + ' length ' + n);
    console.log(label + ': 255, 256 and 257 distinct values round-trip');
    return;
  }
  if (mode === 'all' || mode === 'general') {
    for (const n of [255, 256, 257]) await packText(distinct.slice(0, n));
    console.log('general writer: 255, 256 and 257 distinct safe integers round-trip');
  }
  if (mode === 'all' || mode === 'typed-wide') {
    for (const n of [255, 256, 257]) await packTyped(distinct.slice(0, n), 'typed wide branch length ' + n);
    const wins = Float64Array.from({ length: 1000 }, (_, i) => i % 2 ? 123456789012345 : -123456789012345);
    const winFile = await JF.packBlock({ v: wins }, { share: false });
    checkRows(JF.unpackRows(winFile), Array.from(wins), 'successful M candidate');
    assert.strictEqual((await JF.info(winFile)).minor, 5, 'a normal numeric input still selects M');
    console.log('typed wide branch: 255, 256 and 257 distinct integers round-trip; normal input selects M');
  }
})().catch((e) => { console.error(e && e.stack || e); process.exitCode = 1; });
