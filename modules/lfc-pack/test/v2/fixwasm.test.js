// Copyright (c) 2026 LFC Foundry. MIT License.
// quickOpen number pages packed by wasm/fix.wasm: the same file, byte for byte, as the plain JavaScript packing writes.
var test = require('node:test'), assert = require('node:assert'), L = require('../../lfc-pack.js');
var seed = 7; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function both(cols) {
  delete globalThis.__NOFIXW; var a = L.tables.pack(cols, { quickOpen: true }); globalThis.__NOFIXW = 1; var b;
  try { b = L.tables.pack(cols, { quickOpen: true }); } finally { delete globalThis.__NOFIXW; } return [a, b];
}
var KIND = [
  function (i) { return Math.floor(rnd() * 200) - 50; }, function (i) { return i; }, function (i) { return -i / 4; }, function () { return Math.round(rnd() * 1e6) / 1000; },
  function () { return 7; }, function () { return NaN; }, function () { return Math.floor(rnd() * 4503599627370495); }, function () { return -Math.floor(rnd() * 9007199254740991); },
  function () { return Math.round(rnd() * 1e12) / 1e8; }, function () { return Math.round(rnd() * 1e9) / 1e9; }, function () { return rnd(); }, function () { return -0; }, function () { return Infinity; },
  function () { return 0.49999999999999994; }, function () { return 2251799813685248.5 - Math.floor(rnd() * 9); }, function () { return 5e-324; }, function () { return Math.floor(rnd() * 3) * 1e14; }, function () { return Math.round(rnd() * 1e5) / 100 - 500; }, function () { return Math.floor(rnd() * 65536); }, function () { return Math.floor(rnd() * 4294967296); }
];
function column(n, main, other, share, empty) { var f = new Float64Array(n), i; for (i = 0; i < n; i++) f[i] = rnd() < empty ? NaN : KIND[rnd() < share ? other : main](i); return f; }
test('quickOpen numbers: WebAssembly and JavaScript packing write the same bytes', async function () {
  await L.init(); L.tables.pack({ a: [1, 2] });
  var ns = [1, 2, 3, 64, 127, 128, 129, 255, 1000, 8193], t, cols, k, c, n, used = 0;
  for (t = 0; t < 160; t++) {
    n = ns[t % ns.length]; cols = {}; for (c = 0; c < 24; c++) cols['c' + c] = column(n, (c + t) % KIND.length, Math.floor(rnd() * KIND.length), [0, 0, 0.003, 0.02, 0.4][Math.floor(rnd() * 5)], [0, 0.01, 0.5, 0.99][Math.floor(rnd() * 4)]);
    k = both(cols); assert.deepStrictEqual(Buffer.from(k[0]).equals(Buffer.from(k[1])), true, 'round ' + t); used += k[0].length;
  }
  for (t = 0; t < 6; t++) {   // several pages, pages of different scales, runs of empty rows
    n = [65536, 65537, 131072, 150001, 70000, 200000][t]; cols = {}; for (c = 0; c < 6; c++) { var m = [0, 1, 2, 3, 17, 18][(c + t) % 6], f = column(n, m, m, 0, c % 3 ? 0 : 0.2); if (c & 1) for (var i = 65536; i < n; i++) f[i] = KIND[c > 2 ? 3 : 17](i); if (c === 4) f.fill(NaN, 65000, Math.min(n, 140000)); if (c === 2) f.sort(); cols['c' + c] = f; }
    k = both(cols); assert.ok(Buffer.from(k[0]).equals(Buffer.from(k[1])), 'pages, round ' + t);
  }
  assert.ok(used > 0);
});
test('quickOpen numbers: the values come back', async function () {
  var c = { a: column(5000, 0, 3, 0.1, 0.1), b: column(5000, 16, 6, 0.1, 0) }, f = L.tables.pack(c, { quickOpen: true }), K = L.tables._core, h = K.open(f);
  for (var k in c) { var v = K.readRows(f, k, 0, 5000, h); for (var i = 0; i < 5000; i++) assert.ok(Object.is(v[i], c[k][i]), k + ' ' + i); }
});
