#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
   Checks for parquet-open: every cell of 14 files against what pyarrow (Apache Arrow for Python) reads, in WebAssembly, in plain JavaScript, with helpers and from a Blob; then options, wrong files, damaged files.
   The files and the wanted values are in files.json.gz, made by mk.py. Run: node modules/parquet-open/test/run.js   Exit code 1 on any failure. */
'use strict';
var fs = require('fs'), path = require('path'), zlib = require('zlib'), cp = require('child_process'), WT = require('worker_threads');
var P = require('../parquet-open.js'), S = require('./same.js'), J = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'files.json.gz')))), pass = 0, fail = 0, F = {};
J.files.forEach(function (f) { f.bytes = new Uint8Array(Buffer.from(f.file, 'base64')); F[f.name] = f; });
function ok(name, cond, why) { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (why ? ': ' + why : '')); } }
async function throws(name, f, re) { try { await f(); ok(name, false, 'no error'); } catch (e) { ok(name, re.test(e.message) && /^parquet-open: /.test(e.message), e.message); } }
function spawn(code) {
  var w = new WT.Worker('const {parentPort}=require("worker_threads");globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on("message",m=>onmessage({data:m}));' + code.replace('onmessage = ', 'globalThis.onmessage = '), { eval: true });
  var h = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (m) { h.onmessage({ data: m }); }); w.on('error', function () { h.onerror({}); }); return h;
}
(async function () {
  ok('WebAssembly starts', await P._hasWasm()); ok('the .js carries wasm/pq.wasm', cp.spawnSync('python3', [path.join(__dirname, '../wasm/embed.py'), '--check']).status === 0);
  var help = { spawn: spawn, workers: 3, minBytes: 0, _cut: 3000 }, modes = [['wasm', {}], ['plain', { plain: true }], ['helpers', help], ['blob', {}], ['blob and helpers', help]], f, m, t, x, pf, i, q, r;
  for (f of J.files) for (m of modes) {
    if (f.name === 'zstd-v2' && m[0] === 'plain') { await throws('zstd without WebAssembly', async function () { await (await P.open(f.bytes)).read({ plain: true }); }, /ZSTD, which needs WebAssembly/); continue; }
    try { pf = await P.open(/blob/.test(m[0]) ? new Blob([f.bytes]) : f.bytes); x = S.check(await pf.read(m[1]), J.table, f); if (!x && pf._redone) x = 'a split column had to be read again'; } catch (e) { if (f.name === 'brotli' && /BROTLI/.test(e.message)) x = ''; else x = e.stack.slice(0, 300); } ok(f.name + ' ' + m[0], !x, x);
  }
  // options
  f = F['zstd-v2']; pf = await P.open(f.bytes); q = S.wanted(J.table, f); ok('about the file', pf.rows === 400 && pf.groups.join() === '170,170,60' && pf.codecs.join() === 'ZSTD' && /parquet-cpp/.test(pf.createdBy) && pf.columns.length === q.length, JSON.stringify([pf.rows, pf.groups, pf.codecs, pf.createdBy]));
  for (f of [F['zstd-v2'], F.mixed, F.snappy, F['enc-v1']]) { pf = await P.open(f.bytes); q = S.wanted(J.table, f); for (r of [[0, 1], [0, 0], [3, 5], [149, 2], [160, 200], [399, 9], [0, 9999], [500, 3]]) { t = await pf.read({ from: r[0], limit: r[1] }); i = Math.max(0, Math.min(400 - r[0], r[1])); x = t.count !== i ? 'rows ' + t.count : S.sameTable(t, q, r[0]); ok(f.name + ' rows ' + r, !x, x); } }
  pf = await P.open(F.snappy.bytes); t = await pf.read({ columns: ['text', 'i8', 'ls'] }); ok('columns by name keep the file\'s order', t.names.join() === 'i8,text,ls'); t = await pf.read({ columns: function (n) { return n === 'date'; } }); ok('columns by function', t.names.join() === 'date' && t.columns[0].type === 'date');
  await throws('unknown column', function () { return pf.read({ columns: ['nope'] }); }, /no column named nope/); r = (await pf.read({ limit: 9, columns: ['id', 'date', 'text', 'st'] })).toRows(); ok('toRows', r.length === 9 && r[2].id === 2 && r.some(function (x) { return x.date instanceof Date; }));
  t = await (await P.open(require('zlib').gunzipSync(require('fs').readFileSync(__dirname + '/names.parquet.gz')))).read(); ok('toRows keeps columns named __proto__, constructor and toString', t.names.indexOf('__proto__') > 0 && (function (t) { var a = t.toRows(); return a.length === t.count && a.every(function (x, i) { return Object.keys(x).join() === t.names.join() && t.names.every(function (n, j) { var v = t.columns[j].get(i), w = Object.getOwnPropertyDescriptor(x, n).value; return v === w || w instanceof Date; }); }); }(t)));
  t = await pf.read({ limit: 3 }); ok('get outside the table is undefined', t.columns.every(function (c) { return c.get(3) === undefined && c.get(-1) === undefined; }));
  x = Buffer.from(F.split.bytes).toString('hex'); pf = await P.open(F.split.bytes); t = await pf.read(help); ok('helpers leave the caller\'s bytes alone', t.workers > 1 && Buffer.from(F.split.bytes).toString('hex') === x);
  q = 0; pf = await P.open({ size: F.snappy.bytes.length, read: function (a, b) { q++; return Promise.resolve(F.snappy.bytes.slice(a, b)); } }); x = S.check(await pf.read({}), J.table, F.snappy) || S.check(await pf.read(help), J.table, F.snappy); ok('a source of your own', !x && q > 2, x);
  pf = await P.open(F['plain-v1'].bytes, { binaryText: true }); ok('binaryText', pf.columns.filter(function (c) { return c.name === 'bin'; })[0].type === 'text');
  // wrong files
  await throws('empty', function () { return P.open(new Uint8Array(0)); }, /empty/); await throws('text', function () { return P.open(Buffer.from('a,b\n1,2\n'.repeat(9))); }, /not a Parquet file/); await throws('zip', function () { return P.open(Buffer.from('PK\x03\x04' + 'x'.repeat(200))); }, /this is a zip file/); await throws('SQLite', function () { return P.open(Buffer.from('SQLite format 3\0' + 'x'.repeat(200))); }, /SQLite database/); await throws('encrypted', function () { return P.open(Buffer.from('PARE' + 'x'.repeat(200) + 'PARE')); }, /encrypted/); await throws('cut short', function () { return P.open(F.snappy.bytes.slice(0, 5000)); }, /damaged|cut short/); await throws('wrong input', function () { return P.open('x.parquet'); }, /give it a File/);
  ok('sniff', (await P.sniff(F.one.bytes)) === 'parquet' && (await P.sniff(new Uint8Array([31, 139, 8, 0]))) === 'gzip file' && (await P.sniff(new Uint8Array(0))) === '');
  // damage: cut short or with changed bytes, a read ends in a plain error or an answer, never a hang or a crash, and WebAssembly and plain JavaScript agree
  var seed = 9, wrong = 0, errs = 0, reads = 0, kinds = {}, list = J.files.filter(function (f) { return !/split|empty|zstd|brotli/.test(f.name); }); function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; }
  async function all(u, o) {
    var out = [], d, c, t, i; function bad(e) { errs++; if (!/^parquet-open: /.test(e.message) || /undefined|not a function/.test(e.message)) { wrong++; kinds[e.message] = e.stack; } }
    try { d = await P.open(u); } catch (e) { bad(e); return ['open ' + e.message]; } for (c = 0; c < d.columns.length; c++) { reads++; try { t = await d.read(Object.assign({ columns: c }, o)); q = ''; for (i = 0; i < t.count; i++) q += S.cell(t.columns[0].get(i)) + ';'; out.push(q); } catch (e) { bad(e); out.push('error'); } } return out;
  }
  for (i = 0; i < 120; i++) {
    f = list[rnd(list.length)].bytes; x = f.slice(); m = new DataView(x.buffer).getUint32(x.length - 8, true); if (i % 4 === 0) { r = new Uint8Array(Math.max(m + 8, x.length - rnd(5000))); r.set(x.subarray(0, r.length - m - 8)); r.set(x.subarray(x.length - m - 8), r.length - m - 8); x = r; } else for (r = 0; r < (i % 4 === 1 ? 3 : i % 4 === 2 ? 2 : 30); r++) x[i % 4 === 1 ? x.length - 8 - m + rnd(m) : 4 + rnd(x.length - m - 12)] = rnd(256);
    var one = await all(x, {}), two = await all(x, { plain: true }); one.forEach(function (a, k) { if (a !== two[k]) { wrong++; kinds['wasm and plain differ, file ' + i + ' column ' + k] = a.slice(0, 80) + ' <> ' + String(two[k]).slice(0, 80); } });
  }
  ok('120 damaged files', !wrong, Object.keys(kinds).slice(0, 4).map(function (k) { return k + ' ' + kinds[k]; }).join('\n')); ok('damage was met', errs > 100, String(errs));
  // page checksums: the files made for this by Apache (github.com/apache/parquet-testing, Apache License 2.0), right ones and wrong ones; every way to read
  var C = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'checksums.json.gz'))));
  for (q of Object.keys(C)) for (m of modes) { x = new Uint8Array(Buffer.from(C[q], 'base64')); if (/corrupt/.test(q)) await throws(q + ' ' + m[0], async function () { await (await P.open(x)).read(m[1]); }, /does not match its checksum/); t = await (await P.open(x)).read(Object.assign({}, m[1], { checksums: !/corrupt/.test(q) })); ok(q + ' opens ' + m[0], t.count > 0); }
  x = new Uint8Array(Buffer.from(C['datapage_v1-uncompressed-checksum'], 'base64')); for (i = 0; i < 40; i++) { r = x.slice(); r[60 + rnd(40000)] ^= 1 << rnd(8); q = 0; for (m of modes) try { await (await P.open(r)).read(m[1]); } catch (e) { q++; } ok('one changed bit ' + i + ' is noticed', q === modes.length, String(q)); }
  // several files read at the same time: each has to come out as it does alone (0.1.2 mixed them)
  for (m of modes) { x = 0; q = ''; for (i = 0; i < 3; i++) (await Promise.all(J.files.filter(function (f) { return f.name !== 'brotli' && !(f.name === 'zstd-v2' && m[0] === 'plain'); }).map(async function (f) { try { return S.check(await (await P.open(/blob/.test(m[0]) ? new Blob([f.bytes]) : f.bytes)).read(m[1]), J.table, f); } catch (e) { return e.message; } }))).forEach(function (s) { if (s) { x++; q = q || s; } }); ok('all files at the same time, ' + m[0], !x, x + ' differ, first ' + q); }
  P.closeHelpers(); pf = await P.open(F.snappy.bytes); t = await pf.read({ workers: 2, minBytes: 0, spawn: function () { var h = { postMessage: function () { setTimeout(function () { h.onerror({}); }, 1); }, terminate: function () {} }; return h; } }); x = S.check(t, J.table, F.snappy); ok('dead helpers: the page reads the file itself', !x && t.workers === 0, x); P.closeHelpers();
  console.log('parquet-open: ' + pass + ' checks passed, ' + fail + ' failed (' + reads + ' column reads of damaged files, ' + errs + ' ended in a plain error)'); process.exit(fail ? 1 : 0);
}());
