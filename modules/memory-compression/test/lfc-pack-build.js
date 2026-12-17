'use strict';
// Copyright (c) 2026 LFC Foundry. MIT License.
// Fails when lfc-pack's copy of memory-compression drifts from this module (4.2.1). lfc-pack's build.py takes src/v3.js (in a closure of
// its own), src/core.js, src/picker.js and two pieces of src/jso-layer.js and joins them with its src/mc-slim.js; a name one piece needs
// from another can go missing there without any error at build time (4.2.0: SWAPV3, so a fresh lfc-pack build could not read its own
// number pages). This check builds lfc-pack from this src into a temporary copy, then for several column shapes compares the pages the
// built copy writes with this module's own bytes and reads both ways, value for value.
// Usage: node modules/memory-compression/test/lfc-pack-build.js            (builds a temporary copy; needs python3)
//        node modules/memory-compression/test/lfc-pack-build.js --built path/to/lfc-pack.js   (checks a copy already built)
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
var root = path.resolve(__dirname, '..', '..', '..'), args = process.argv.slice(2), at = args.indexOf('--built'), built, tmp = null;
if (at >= 0) built = path.resolve(args[at + 1]);
else {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-lfcpack-'));
  ['lfc-pack', 'memory-compression', 'zstd-kit'].forEach(function (m) {
    fs.cpSync(path.join(root, 'modules', m), path.join(tmp, 'modules', m), { recursive: true, filter: function (s) { return !/[\\/](bench|codex-runs|go-reader|python|vectors|node_modules)$/.test(s); } });
  });
  var r = cp.spawnSync('python3', [path.join(tmp, 'modules', 'lfc-pack', 'build.py')], { encoding: 'utf8' });
  if (r.status !== 0) { console.log('FAIL lfc-pack build.py stopped:\n' + (r.stdout || '') + (r.stderr || '')); process.exit(1); }
  built = path.join(tmp, 'modules', 'lfc-pack', 'lfc-pack.js');
}
var MC = require(path.join(root, 'modules', 'memory-compression', 'memory-compression.js')), J = MC.jso;
var passed = 0, failed = 0;
function ok(name, fn) { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + String(e && e.stack || e).split('\n').slice(0, 3).join('\n   ')); } }
function same(a, b) { return a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength)); }
function rnd(seed) { var s = seed; return function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
var n = 65536, r0 = rnd(11), cols = {
  decimals: Float64Array.from({ length: n }, function () { return Math.round(r0() * 1e6) / 100; }),
  wholeNumbers: Float64Array.from({ length: n }, function (_, i) { return i * 3 + Math.floor(r0() * 50); }),
  runs: Float64Array.from({ length: n }, function (_, i) { return Math.floor(i / 700); }),
  fewValues: Float64Array.from({ length: n }, function () { return [1.5, 2.25, 99, -4][Math.floor(r0() * 4)]; }),
  doubles: Float64Array.from({ length: n }, function () { return r0() * 1e9 / 7; }),
  nanAndMinusZero: Float64Array.from({ length: n }, function (_, i) { return i % 97 === 0 ? NaN : i % 101 === 0 ? -0 : Math.round(r0() * 1e4) / 10; }),
  short: Float64Array.from({ length: 1500 }, function (_, i) { return i / 4; })
};
var LP = require(built);
LP.init().then(function () {
  if (LP.tables._core.initSync) LP.tables._core.initSync();
  var M = LP.tables._core._i.M();
  [true, false].forEach(function (wasm) {
    var o = wasm ? {} : { wasm: false };
    Object.keys(cols).forEach(function (k) {
      var a = cols[k];
      ok('lfc-pack built from this src writes the same bytes as memory-compression (balanced, ' + k + (wasm ? '' : ', no WebAssembly') + ')', function () {
        var mine = J.pack(a, Object.assign({ mode: 'balanced' }, o)), theirs = M.pack(a, Object.assign({ mode: 'balanced' }, o));
        if (!same(mine, theirs)) throw new Error('bytes differ: memory-compression ' + mine.length + ' B, lfc-pack copy ' + theirs.length + ' B (format byte ' + mine[2] + ' vs ' + theirs[2] + ')');
        var back = new Float64Array(a.length); M.unpack(mine, Object.assign({ into: back }, o));
        if (!same(back, a)) throw new Error('lfc-pack copy read the values back wrong');
        if (!same(Float64Array.from(J.unpack(theirs, o)), a)) throw new Error('memory-compression read the lfc-pack copy\'s page back wrong');
      });
    });
  });
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  console.log((failed ? failed + ' FAILED, ' : '') + passed + ' checks passed');
  process.exit(failed ? 1 : 0);
}, function (e) { console.log('FAIL lfc-pack init: ' + e.message); process.exit(1); });
