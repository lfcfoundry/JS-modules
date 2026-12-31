/* Copyright (c) 2026 LFC Foundry. MIT License. Zip and Excel checks for zip-open, including hostile files. Run: node modules/zip-open/test/run.js */
'use strict';
var assert = require('assert'), zlib = require('zlib');
var U = require('../zip-open.js'), Z = require('./zipmake.js');
var viaBytes = function (parts) { var q = {}, enc = new TextEncoder(); for (var k in parts) q[k] = /sharedStrings|worksheets/.test(k) && typeof parts[k] === 'string' ? enc.encode(parts[k]) : parts[k]; return q; };   // what openBook hands the wasm reader
var n = 0, pending = [], chain = Promise.resolve();
function t(name, fn) { chain = chain.then(function () { return Promise.resolve().then(fn); }).then(function () { n++; }, function (e) { console.log('FAIL', name, '\n  ', e && e.stack || e); process.exitCode = 1; }); pending.push(chain); }
var u8 = function (b) { return new Uint8Array(b.buffer, b.byteOffset, b.length); };
var csv = 'source,target,weight\nA,B,2\nB,C,1\nA,C,3\n';

t('zip of mixed files: each read in its own way and merged', async function () {
  var z = Z.makeZip([
    { name: 'data/edges.csv', data: csv }, { name: 'data/nodes.json', data: JSON.stringify({ nodes: [{ id: 'A', group: 'x' }, { id: 'D' }], edges: [{ from: 'C', to: 'D' }] }) },
    { name: 'notes/readme.txt', data: 'hello' }, { name: 'img/logo.png', data: Buffer.from([137, 80, 78, 71, 0, 1]) }, { name: '__MACOSX/._edges.csv', data: 'junk' }, { name: 'emptydir/', data: '', method: 0 }
  ]);
  var r = await U.expand(u8(z), 'pack.zip');
  assert.deepEqual(r.files.map(function (f) { return f.path; }), ['data/edges.csv', 'data/nodes.json', 'notes/readme.txt']);
  assert.ok(r.notes.some(function (x) { return /png/.test(x); }));
});
t('stored (uncompressed) entries and a zip with junk in front', async function () {
  var z = Z.makeZip([{ name: 'e.csv', data: csv, method: 0 }]);
  var r = await U.expand(u8(Buffer.concat([Buffer.from('MZ junk header '.repeat(10)), z])), 'x.zip');
  assert.equal(r.files[0].text, csv);
});
t('utf-16 and latin-1 text', async function () {
  var u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')]);
  var r = await U.expand(u8(Z.makeZip([{ name: 'a.csv', data: u16 }, { name: 'b.csv', data: Buffer.from('source,target\ncaf\xe9,x\n', 'latin1') }])), 'x.zip');
  assert.equal(r.files[0].text, csv); assert.ok(/café/.test(r.files[1].text));
});
t('zip inside a zip, and the depth limit', async function () {
  var inner = Z.makeZip([{ name: 'e.csv', data: csv }]);
  var r = await U.expand(u8(Z.makeZip([{ name: 'in.zip', data: inner }])), 'o.zip');
  assert.equal(r.files.length, 1);
  var deep = inner; for (var i = 0; i < 6; i++) deep = Z.makeZip([{ name: 'z.zip', data: deep }]);
  await assert.rejects(U.expand(u8(deep), 'd.zip'), /no files I can read/);
});
t('path tricks never escape (names only; nothing is written)', async function () {
  var r = await U.expand(u8(Z.makeZip([{ name: '../../etc/x.csv', data: csv }, { name: '/abs/y.csv', data: csv }, { name: 'a\\b\\z.csv', data: csv }])), 'x.zip');
  assert.deepEqual(r.files.map(function (f) { return f.path; }).sort(), ['a/b/z.csv', 'abs/y.csv', 'etc/x.csv']);
});
t('an EOCD signature in a ZIP comment does not replace the real directory', async function () {
  var z = Z.makeZip([{ name: 'ok.csv', data: csv }]), eocd = z.length - 22, comment = Buffer.alloc(40);
  comment.writeUInt32LE(0x06054b50, 0);
  var withComment = Buffer.concat([z, comment]);
  withComment.writeUInt16LE(comment.length, eocd + 20);
  var toc = U.list(u8(withComment));
  assert.deepEqual(toc.entries.map(function (e) { return e.path; }), ['ok.csv']);
  var r = await U.expand(u8(withComment), 'comment.zip');
  assert.deepEqual(r.files.map(function (f) { return f.name; }), ['ok.csv']);
});
t('a zip with bytes after the end record still opens', async function () {
  var z = Z.makeZip([{ name: 'ok.csv', data: csv }]);
  [Buffer.from('JUNK1234'), Buffer.alloc(512)].forEach(function (tail) {
    assert.deepEqual(U.list(u8(Buffer.concat([z, tail]))).entries.map(function (e) { return e.path; }), ['ok.csv']);
  });
});
t('Excel: sheets, text, numbers, dates, booleans, blank rows, sparse columns', async function () {
  var x = Z.makeXlsx([{ name: 'Edges', rows: [['source', 'target', 'weight', 'when'], ['A', 'B', 2.5, { d: 45000 }], [], ['B, "q"', 'C', 1, { d: 45000.5 }], ['C', 'A', null, null, { b: 1 }]] }, { name: 'People', rows: [['id', 'label', 'group'], ['A', 'Ann', 'red'], ['B', 'Bob', { inline: 'blue' }], ['C', 'Cy', 'red']] }]);
  var r = await U.expand(u8(x), 'book.xlsx');
  assert.equal(r.files.length, 2);
  assert.equal(r.files[0].name, 'book - Edges.csv');
  assert.equal(r.files[0].text.split('\n')[1], 'A,B,2.5,2023-03-15');
  assert.equal(r.files[0].text.split('\n')[2], '"B, ""q""",C,1,2023-03-15 12:00:00');
  assert.equal(r.files[0].text.split('\n')[3], 'C,A,,,TRUE');
  var inZip = await U.expand(u8(Z.makeZip([{ name: 'sub/book.xlsx', data: x }, { name: 'old.xls', data: 'x' }])), 'o.zip');
  assert.equal(inZip.files.length, 2); assert.ok(inZip.notes.some(function (q) { return /old Excel/.test(q); }));
});
t('Excel: a cell far off to the right or down does not blow up memory', async function () {
  var sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="XFD1" t="inlineStr"><is><t>z</t></is></c><c r="ZZZZ1"><v>1</v></c></row><row r="1048576"><c r="B1048576"><v>5</v></c></row></sheetData></worksheet>';
  var x = Z.makeZip([{ name: '[Content_Types].xml', data: '<a/>' }, { name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>' }, { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' }, { name: 'xl/worksheets/sheet1.xml', data: sheet }]);
  var t0 = Date.now(), r = await U.expand(u8(x), 'wide.xlsx');
  assert.ok(Date.now() - t0 < 2000); assert.ok(r.files[0].text.length < 20000, 'size ' + r.files[0].text.length);
});
var bomb300cache; function bomb300() { return bomb300cache || (bomb300cache = zlib.deflateRawSync(Buffer.alloc(300e6))); }   // 300 MB of zeros squeezed once and shared by the two bomb checks (about 0.7 s each time)
t('hostile: bomb that claims to be small', async function () {
  var big = bomb300(), t0 = Date.now();
  var z = Z.makeZip([{ name: 'a.csv', raw: big, data: csv, usize: 100, crc: 0 }, { name: 'b.csv', data: csv }]);
  var r = await U.expand(u8(z), 'bomb.zip');
  assert.deepEqual(r.files.map(function (f) { return f.name; }), ['b.csv']); assert.ok(r.notes.some(function (q) { return /more than it says|damaged/.test(q); }));
  assert.ok(Date.now() - t0 < 5000, 'took ' + (Date.now() - t0));
});
t('hostile: bomb that tells the truth about being huge', async function () {
  var big = bomb300(), z = Z.makeZip([{ name: 'a.csv', raw: big, usize: 300e6, crc: 0 }, { name: 'b.csv', data: csv }]);
  var r = await U.expand(u8(z), 'bomb.zip');
  assert.deepEqual(r.files.map(function (f) { return f.name; }), ['b.csv']); assert.ok(r.notes.some(function (q) { return /too large/.test(q); }));
});
t('hostile: total unpacked budget across many files', async function () {
  var chunk = Buffer.from('a,b\n' + 'x,y\n'.repeat(250000)), files = [];
  for (var i = 0; i < 12; i++) files.push({ name: 'f' + i + '.csv', data: chunk });
  var r = await U.expand(u8(Z.makeZip(files)), 'many.zip', { maxTotalBytes: 5e6 });
  assert.ok(r.files.length >= 1 && r.files.length < 12); assert.ok(r.notes.some(function (q) { return /safety limit/.test(q); }));
});
t('hostile: bad checksum, cut off data, wrong sizes, password flag, odd method, lying offsets', async function () {
  var good = { name: 'ok.csv', data: csv };
  var z = Z.makeZip([good, { name: 'crc.csv', data: csv, crc: 1234 }, { name: 'pw.csv', data: csv, flags: 1 }, { name: 'm.csv', data: csv, method: 14 }, { name: 'off.csv', data: csv, offset: 9999999 }, { name: 'us.csv', data: csv, usize: 3 }]);
  var r = await U.expand(u8(z), 'bad.zip');
  assert.deepEqual(r.files.map(function (f) { return f.name; }), ['ok.csv']);
  assert.ok(r.notes.some(function (q) { return /m\.csv/.test(q) && /LZMA/.test(q); }), 'the note names the method');
  var odd = await U.expand(u8(Z.makeZip([good, { name: 'z.csv', data: csv, method: 93 }, { name: 'q.csv', data: csv, method: 77 }])), 'odd.zip');
  assert.ok(/Zstandard/.test(odd.notes.join()) && /method 77/.test(odd.notes.join()), odd.notes.join());
  ['crc.csv', 'pw.csv', 'm.csv', 'off.csv', 'us.csv'].forEach(function (nm) { assert.ok(r.notes.some(function (q) { return q.indexOf(nm) >= 0; }), nm); });
  var whole = Z.makeZip([good]);
  await assert.rejects(U.expand(u8(whole.subarray(0, whole.length - 10)), 'cut.zip'), /not a zip/);
  await assert.rejects(U.expand(u8(Buffer.from('not a zip at all, just text, long enough to pass a size check')), 'x.zip'), /not a zip/);
  await assert.rejects(U.expand(new Uint8Array(0), 'e.zip'), /not a zip/);
});
t('hostile: huge entry counts and names', async function () {
  var files = []; for (var i = 0; i < 30000; i++) files.push({ name: 'f' + i + '.dat', data: '', method: 0 });
  files.push({ name: 'x'.repeat(60000) + '.csv', data: csv });
  var z = Z.makeZip(files), r;
  try { r = await U.expand(u8(z), 'many.zip'); } catch (e) { r = { err: e.message }; }
  assert.ok(r.err ? /no files I can read/.test(r.err) : true);
  var z2 = Z.makeZip([{ name: 'a.csv', data: csv }]); z2.writeUInt16LE(60000, z2.length - 22 + 10);   // count field lies
  var r2 = await U.expand(u8(z2), 'lie.zip'); assert.equal(r2.files.length, 1);
});
t('fuzz: byte flips and cuts of valid zips never crash or hang', async function () {
  var base = Z.makeZip([{ name: 'a.csv', data: csv }, { name: 'b.json', data: '{"nodes":[{"id":1}],"edges":[]}' }, { name: 'c.txt', data: 'x -> y' }]);
  var x = Z.makeXlsx([{ name: 'S', rows: [['source', 'target'], ['a', 'b'], ['b', 'c']] }]);
  var s = 7, rnd = function () { return (s = (s * 16807) % 2147483647) / 2147483647; }, t0 = Date.now(), ok = 0, rej = 0;
  for (var k = 0; k < 1500; k++) {
    var src = k % 2 ? base : x, b = Buffer.from(src);
    var flips = 1 + Math.floor(rnd() * 6); for (var f = 0; f < flips; f++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
    if (rnd() < 0.3) b = b.subarray(0, Math.floor(rnd() * b.length));
    try { await U.expand(u8(b), 'f.zip'); ok++; } catch (e) { assert.ok(e instanceof Error && typeof e.message === 'string'); rej++; }
  }
  assert.ok(Date.now() - t0 < 60000, 'slow: ' + (Date.now() - t0)); assert.ok(ok > 0 && rej > 0);
});

t('read(): the bytes of any listed entry, checked, and textExt picks which files count as text', async function () {
  var png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]), z = u8(Z.makeZip([{ name: 'img/a.png', data: png }, { name: 'n.dat', data: 'abc' }, { name: 'bad.bin', data: png, crc: 5 }]));
  var toc = U.list(z), by = {}; toc.entries.forEach(function (e) { by[e.path] = e; });
  var got = await U.read(z, by['img/a.png']);
  assert.deepEqual(Array.from(got.bytes), Array.from(png));
  assert.ok(/checksum/.test((await U.read(z, by['bad.bin'])).skip));
  assert.ok(/too large/.test((await U.read(z, by['img/a.png'], 3)).skip));
  assert.equal((await U.expand(z, 'x.zip', { textExt: /\.dat$/ })).files[0].text, 'abc');
});
t('crc32: the standard check value, and the same answer as a plain bit-by-bit CRC for every length and start position', function () {
  assert.equal(U.crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(U.crc32(new Uint8Array(0)), 0);
  var table = new Int32Array(256), i, k, c;
  for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; table[i] = c; }
  var plain = function (b) { var r = -1; for (var q = 0; q < b.length; q++) r = (r >>> 8) ^ table[(r ^ b[q]) & 255]; return (r ^ -1) >>> 0; };
  var sd = 7, rnd = function () { return (sd = (sd * 16807) % 2147483647) & 255; };
  var buf = new Uint8Array(400); for (i = 0; i < buf.length; i++) buf[i] = rnd();
  var bad = 0, tried = 0;
  for (var off = 0; off < 9; off++) for (var len = 0; len < 90; len++) { var v = buf.subarray(off, off + len); tried++; if (U.crc32(v) !== plain(v)) bad++; }
  var big = new Uint8Array(70001); for (i = 0; i < big.length; i++) big[i] = rnd() ^ (i >> 5);
  tried++; if (U.crc32(big) !== plain(big)) bad++;
  tried++; if (U.crc32(big.subarray(3)) !== plain(big.subarray(3))) bad++;
  tried++; if (U.crc32(Buffer.from(big)) !== plain(big)) bad++;
  tried++; if (U.crc32(Array.prototype.slice.call(buf, 0, 50)) !== plain(buf.subarray(0, 50))) bad++;   // a plain array still works
  if (zlib.crc32) { tried++; if (U.crc32(big) !== zlib.crc32(big)) bad++; }
  assert.equal(bad, 0, bad + ' of ' + tried + ' differ');
});
t('crc32 in WebAssembly (1.2.0): used from 1,024 bytes up, the same answer as the plain loop for every length around the switch, every start position, the 1 MB chunk edges and a big buffer', function () {
  assert.equal(U.wasmAvailable(), true);
  var sd = 11, rnd = function () { return (sd = (sd * 16807) % 2147483647) & 255; }, i, bad = 0, tried = 0;
  var buf = new Uint8Array(4200); for (i = 0; i < buf.length; i++) buf[i] = rnd() ^ (i >> 3);
  var check = function (v) { tried++; if (U.crc32(v) !== U.crc32(v, true)) bad++; };
  for (var off = 0; off < 9; off++) for (var len = 1000; len < 1100; len++) check(buf.subarray(off, off + len));
  for (len = 0; len < 4190; len += 37) check(buf.subarray(3, 3 + len));
  var mb = new Uint8Array((1 << 20) * 3 + 7); for (i = 0; i < mb.length; i += 3) { mb[i] = rnd(); mb[i + 1] = i >> 9; mb[i + 2] = 1; }
  [1 << 20, (1 << 20) - 1, (1 << 20) + 1, 2 << 20, mb.length].forEach(function (L) { check(mb.subarray(0, L)); check(mb.subarray(5, 5 + L - 5)); });
  tried++; if (U.crc32(Buffer.from(mb)) !== (zlib.crc32 ? zlib.crc32(mb) : U.crc32(mb, true))) bad++;
  tried++; if (U.crc32(Buffer.alloc(5000, 255)) !== U.crc32(new Uint8Array(5000).fill(255), true)) bad++;
  tried++; if (U.crc32(Array.prototype.slice.call(mb, 0, 3000)) !== U.crc32(mb.subarray(0, 3000), true)) bad++;   // a plain array still works
  assert.equal(bad, 0, bad + ' of ' + tried + ' differ');
});
t('crc32 in WebAssembly: without WebAssembly, with a module the page refuses, or with a broken Instance, the plain loop gives the same answers', function () {
  var path = require.resolve('../zip-open.js'), saved = globalThis.WebAssembly, data = new Uint8Array(70000).map(function (_, q) { return (q * 31 + (q >> 5)) & 255; }), want = U.crc32(data, true);
  function fresh() { delete require.cache[path]; var m = require(path); delete require.cache[path]; return m; }
  try {
    globalThis.WebAssembly = undefined; var a = fresh(); assert.equal(a.wasmAvailable(), false); assert.equal(a.crc32(data), want);
    globalThis.WebAssembly = { Module: function () { throw new Error('refused by the page policy'); }, Instance: saved.Instance, Memory: saved.Memory }; var b = fresh(); assert.equal(b.wasmAvailable(), false); assert.equal(b.crc32(data), want);
    globalThis.WebAssembly = { Module: saved.Module, Instance: function () { return { exports: { init: function () {}, __heap_base: { value: 1024 }, memory: { buffer: new ArrayBuffer(65536), grow: function () { throw new Error('no memory'); } } } }; }, Memory: saved.Memory };
    var c = fresh(); assert.equal(c.wasmAvailable(), false); assert.equal(c.crc32(data), want);
  } finally { globalThis.WebAssembly = saved; }
  assert.equal(U.wasmAvailable(), true);
});
t('the embedded WebAssembly is what wasm/crc32.c builds (embed.py --check, and build.sh --check when clang is installed)', function () {
  var cp = require('child_process'), dir = require('path').join(__dirname, '..', 'wasm');
  cp.execFileSync('python3', [require('path').join(dir, 'embed.py'), '--check'], { stdio: 'pipe' });
  var has = false; try { cp.execFileSync('clang', ['--version'], { stdio: 'pipe' }); has = true; } catch (e) { /* no clang here: the build proof is skipped */ }
  if (has) cp.execFileSync('sh', [require('path').join(dir, 'build.sh'), '--check'], { stdio: 'pipe' });
});
t('compile early: wasmReady() settles to true and wasmModule() is the compiled module; with no WebAssembly it settles to false and the module is null; the answers do not change', function () {
  var path = require.resolve('../zip-open.js'), saved = globalThis.WebAssembly, data = new Uint8Array(5000).map(function (_, q) { return (q * 7 + 3) & 255; }), want = U.crc32(data, true);
  function fresh() { delete require.cache[path]; var m = require(path); delete require.cache[path]; return m; }
  var a = fresh();
  return a.wasmReady().then(function (v) {
    assert.strictEqual(v, true); assert.ok(a.wasmModule() instanceof WebAssembly.Module); assert.strictEqual(a.crc32(data), want); assert.strictEqual(a.wasmAvailable(), true);
    globalThis.WebAssembly = undefined; var b = fresh();
    return b.wasmReady().then(function (w) { assert.strictEqual(w, false); assert.strictEqual(b.wasmModule(), null); assert.strictEqual(b.crc32(data), want); });
  }).then(function () { globalThis.WebAssembly = saved; }, function (e) { globalThis.WebAssembly = saved; throw e; });
});

// ---- 1.4.0: streaming from a Blob must give the very same answers (files, notes, errors) as the in-memory path ----
var WT = require('worker_threads');
function spawn(code) {   // Node worker threads standing in for Web Workers
  var w = new WT.Worker("const {parentPort}=require('worker_threads');global.self=global;global.postMessage=(m)=>parentPort.postMessage(m);parentPort.on('message',d=>{if(global.onmessage)global.onmessage({data:d});});" + code, { eval: true }), o = { onmessage: null, onerror: null, postMessage: function (m) { w.postMessage(m); }, terminate: function () { w.terminate(); } };
  w.on('message', function (d) { if (o.onmessage) o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o;
}
var helperRuns = 0;
async function both(buf, name, opts) {
  var a, b, c;
  try { a = await U.expand(u8(buf), name, opts); } catch (e) { a = { err: e.message }; }
  try { b = await U.expandBlob(new Blob([buf]), name, opts); } catch (e) { b = { err: e.message }; }
  try { c = await U.expandBlob(new Blob([buf]), name, Object.assign({ workers: 3, spawn: spawn, helperMinBytes: 0 }, opts)); helperRuns++; } catch (e) { c = { err: e.message }; }
  var p; try { p = await U.expandBlob(new Blob([buf]), name, Object.assign({ _wholeMax: 0 }, opts)); } catch (e) { p = { err: e.message }; }
  if (JSON.stringify(p) !== JSON.stringify(b)) throw new Error(name + ': read in pieces differs from read in one go');
  assert.deepStrictEqual(c, a, 'with helpers: ' + name);
  return [a, b];
}
t('streaming: expandBlob gives the same files and notes as expand for ordinary, odd and hostile zips', async function () {
  var good = { name: 'ok.csv', data: csv }, big = Buffer.from('a,b\n' + 'x,y\n'.repeat(400000));
  var zips = {
    mixed: Z.makeZip([{ name: 'data/edges.csv', data: csv }, { name: 'data/nodes.json', data: '{"nodes":[{"id":"A"}],"edges":[]}' }, { name: 'img/logo.png', data: Buffer.from([137, 80, 78, 71, 0, 1]) }, { name: '__MACOSX/._e.csv', data: 'junk' }, { name: 'd/', data: '', method: 0 }]),
    stored: Z.makeZip([{ name: 'e.csv', data: csv, method: 0 }]),
    junkFront: Buffer.concat([Buffer.from('MZ junk header '.repeat(10)), Z.makeZip([{ name: 'e.csv', data: csv, method: 0 }, good])]),
    utf16: Z.makeZip([{ name: 'a.csv', data: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')]) }, { name: 'b.csv', data: Buffer.from('s,t\ncaf\xe9,x\n', 'latin1') }]),
    nested: Z.makeZip([{ name: 'in.zip', data: Z.makeZip([{ name: 'e.csv', data: csv }]) }, { name: 'book.xlsx', data: Z.makeXlsx([{ name: 'S', rows: [['a', 'b'], ['1', '2']] }]) }]),
    xlsx: Z.makeXlsx([{ name: 'One', rows: [['source', 'target'], ['a', 'b']] }, { name: 'Two', rows: [['x', 'y'], [1, 2.5], [{ d: 44000 }, { b: true }]] }]),
    commentSig: (function () { var z = Z.makeZip([good]); var c = Buffer.concat([z, Buffer.from('xx')]); return c; })(),
    bad: Z.makeZip([good, { name: 'crc.csv', data: csv, crc: 1234 }, { name: 'pw.csv', data: csv, flags: 1 }, { name: 'm.csv', data: csv, method: 14 }, { name: 'off.csv', data: csv, offset: 9999999 }, { name: 'us.csv', data: csv, usize: 3 }]),
    bombSmall: Z.makeZip([{ name: 'a.csv', raw: bomb300(), data: csv, usize: 100, crc: 0 }, { name: 'b.csv', data: csv }]),
    bombHuge: Z.makeZip([{ name: 'a.csv', raw: bomb300(), usize: 300e6, crc: 0 }, { name: 'b.csv', data: csv }]),
    big: Z.makeZip([{ name: 'big.csv', data: big }, good]),
    cut: Z.makeZip([good]).subarray(0, 40), text: Buffer.from('not a zip at all, just text, long enough to pass a size check'), empty: Buffer.alloc(0)
  };
  var names = Object.keys(zips);
  for (var i = 0; i < names.length; i++) { var r = await both(zips[names[i]], names[i] + '.zip'); assert.deepStrictEqual(r[1], r[0], names[i]); }
  var lim = await both(zips.big, 'big.zip', { maxEntryBytes: 1e6 }); assert.deepStrictEqual(lim[1], lim[0], 'entry limit');
  var tot = await both(zips.big, 'big.zip', { maxTotalBytes: 2e6 }); assert.deepStrictEqual(tot[1], tot[0], 'total limit');
  var z2 = Z.makeZip([good]); z2.writeUInt16LE(60000, z2.length - 22 + 10);   // count field lies
  var lie = await both(z2, 'lie.zip'); assert.deepStrictEqual(lie[1], lie[0], 'count lies');
});
t('streaming: listBlob matches list, readBlob matches read for every entry', async function () {
  var z = Z.makeZip([{ name: 'a.csv', data: csv }, { name: 'b.bin', data: Buffer.from([1, 2, 3, 0, 255]), method: 0 }, { name: 'c.csv', data: csv, crc: 5 }, { name: 'd.csv', data: Buffer.from('q\n'.repeat(70000)) }]);
  var blob = new Blob([z]), L1 = U.list(u8(z)), L2 = await U.listBlob(blob);
  assert.deepStrictEqual(L2, L1);
  for (var i = 0; i < L1.entries.length; i++) {
    var a = await U.read(u8(z), L1.entries[i]), b = await U.readBlob(blob, L1.entries[i], U.LIMITS.maxEntryBytes);
    assert.deepStrictEqual(b.bytes ? Buffer.from(b.bytes) : b, a.bytes ? Buffer.from(a.bytes) : a, L1.entries[i].path);
  }
});
t('streaming: byte flips and cuts give the same answer from a Blob as from memory', async function () {
  var base = Z.makeZip([{ name: 'a.csv', data: csv }, { name: 'b.json', data: '{"nodes":[{"id":1}],"edges":[]}' }, { name: 'c.txt', data: 'x -> y' }]);
  var x = Z.makeXlsx([{ name: 'S', rows: [['source', 'target'], ['a', 'b'], ['b', 'c']] }]);
  var s = 11, rnd = function () { return (s = (s * 16807) % 2147483647) / 2147483647; }, same = 0;
  for (var k = 0; k < 700; k++) {
    var b = Buffer.from(k % 2 ? base : x), flips = 1 + Math.floor(rnd() * 6);
    for (var f = 0; f < flips; f++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
    if (rnd() < 0.3) b = b.subarray(0, Math.floor(rnd() * b.length));
    var r = await both(b, 'f.zip'); assert.deepStrictEqual(r[1], r[0], 'case ' + k); same++;
  }
  assert.ok(same === 700);
});
t('streaming: an entry with a long extra field in its local header (more than the one-read window) still opens from a Blob', async function () {
  var z = Z.makeZip([{ name: 'a.csv', data: csv }, { name: 'b.csv', data: csv }]), extra = 5000;
  var nl = z.readUInt16LE(26), at = 30 + nl, body = z.subarray(at, z.length), out = Buffer.concat([z.subarray(0, at), Buffer.alloc(extra), body]);
  out.writeUInt16LE(extra, 28);
  var eo = out.length - 22; out.writeUInt32LE(out.readUInt32LE(eo + 16) + extra, eo + 16);                 // directory moved
  var cd = out.readUInt32LE(eo + 16), q = cd, n = out.readUInt16LE(eo + 10);
  for (var i = 0; i < n; i++) { if (i > 0) out.writeUInt32LE(out.readUInt32LE(q + 42) + extra, q + 42); q += 46 + out.readUInt16LE(q + 28) + out.readUInt16LE(q + 30) + out.readUInt16LE(q + 32); }
  var r = await both(out, 'extra.zip'); assert.deepStrictEqual(r[1], r[0]); assert.equal(r[0].files.length, 2);
});
t('inflate in WebAssembly (1.5.0): same files and notes as the browser stream on valid, stored, fixed-table, damaged and cut entries', async function () {
  var s = 3, rnd = function () { return (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }, same = 0;
  for (var k = 0; k < 400; k++) {
    var len = Math.floor(rnd() * rnd() * 30000), txt = Buffer.alloc(len);
    for (var i = 0; i < len; i++) txt[i] = k % 3 === 0 ? 97 + Math.floor(rnd() * 5) : k % 3 === 1 ? 32 + Math.floor(rnd() * 90) : (rnd() < 0.9 ? 44 : 10);
    var lvl = [0, 1, 6, 9][k % 4], body = zlib.deflateRawSync(txt, { level: lvl, strategy: k % 5 === 0 ? zlib.constants.Z_FIXED : 0 });
    if (k % 2) { body = Buffer.from(body); if (body.length) body[Math.floor(rnd() * body.length)] ^= 1 << Math.floor(rnd() * 8); }
    if (k % 7 === 0) body = body.subarray(0, Math.max(0, body.length - 1 - Math.floor(rnd() * 4)));
    var z = Z.makeZip([{ name: 'a.csv', raw: body, data: txt, method: 8 }, { name: 'b.csv', data: csv }]), a, b;
    U._inflateMax(1e9); try { a = await U.expand(u8(z), 'x.zip'); } catch (e) { a = { err: e.message }; }
    U._inflateMax(-1); try { b = await U.expand(u8(z), 'x.zip'); } catch (e) { b = { err: e.message }; }
    U._inflateMax();
    [a, b].forEach(function (x) { if (x.notes) x.notes = x.notes.map(function (q) { return q.replace('unpacks to more than it says it does', 'looks damaged'); }); });   // damaged data that also runs past its size: either wording is right
    assert.deepStrictEqual(a, b, 'case ' + k); same++;
  }
  assert.equal(same, 400);
});
t('shared output buffer (1.6.0): two opens at the same time, and repeated opens, never mix up their files', async function () {
  var mk = function (tag) { var f = []; for (var i = 0; i < 6; i++) f.push({ name: tag + i + '.csv', data: 'a,b\n' + (tag + i + ',x\n').repeat(3000 + i * 500) }); return f; };
  var za = Z.makeZip(mk('A')), zb = Z.makeZip(mk('B'));
  for (var round = 0; round < 3; round++) {
    var r = await Promise.all([U.expand(u8(za), 'a.zip'), U.expandBlob(new Blob([zb]), 'b.zip'), U.expand(u8(zb), 'b.zip'), U.expandBlob(new Blob([za]), 'a.zip')]);
    [[r[0], 'A'], [r[1], 'B'], [r[2], 'B'], [r[3], 'A']].forEach(function (p) { assert.equal(p[0].files.length, 6); p[0].files.forEach(function (f, i) { assert.ok(f.text.startsWith('a,b\n' + p[1] + i + ',x\n') && f.text.length === 4 + (p[1] + i + ',x\n').length * (3000 + i * 500), 'file ' + f.name); }); });
  }
});
// ---- 1.7.0: the faster XML scanner must give the very same events (and errors) as the one it replaced ----
var refScan = (function () {
  var BAD_KEYS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 }, XML_MAX_DEPTH = 2000;
  var ATTR = /([^\s=\/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, TAGEND = /[^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/y;
  function xmlDecode(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/gi, function (m, e) {
      var c = e.toLowerCase();
      if (c === 'lt') return '<'; if (c === 'gt') return '>'; if (c === 'amp') return '&'; if (c === 'quot') return '"'; if (c === 'apos') return "'";
      var cp = c.charAt(1) === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\ufffd';
    });
  }

  function xmlScan(text, h) {
    var i = 0, n = text.length, depth = 0, lt, e;
    while (i < n) {
      lt = text.indexOf('<', i);
      if (lt < 0) { if (h.text && i < n) h.text(xmlDecode(text.slice(i))); break; }
      if (lt > i && h.text) h.text(xmlDecode(text.slice(i, lt)));
      if (text.charCodeAt(lt + 1) === 33) {                       // <!
        if ((text.charCodeAt(lt + 2) === 45 && text.charCodeAt(lt + 3) === 45)) { e = text.indexOf('-->', lt + 4); if (e < 0) throw new Error('The XML is cut off.'); i = e + 3; continue; }
        if (text.startsWith('<![CDATA[', lt)) { e = text.indexOf(']]>', lt + 9); if (e < 0) throw new Error('The XML is cut off.'); if (h.text) h.text(text.slice(lt + 9, e)); i = e + 3; continue; }
        e = text.indexOf('>', lt); var br = text.indexOf('[', lt);   // DOCTYPE, possibly with an inner subset that we skip unread
        if (br >= 0 && (e < 0 || br < e)) { var close = text.indexOf(']', br); e = close < 0 ? -1 : text.indexOf('>', close); }
        if (e < 0) throw new Error('The XML is cut off.');
        i = e + 1; continue;
      }
      if (text.charCodeAt(lt + 1) === 63) { e = text.indexOf('?>', lt + 2); if (e < 0) throw new Error('The XML is cut off.'); i = e + 2; continue; }
      TAGEND.lastIndex = lt + 1;
      var m = TAGEND.exec(text);
      if (!m) throw new Error('The XML is cut off.');
      i = lt + 1 + m[0].length;
      var body = m[0].slice(0, -1);
      if (body.charCodeAt(0) === 47) {                            // </name>
        depth--;
        var cn = body.slice(1).trim(), cc = cn.indexOf(':');
        if (h.close) h.close(cc >= 0 ? cn.slice(cc + 1) : cn);
        continue;
      }
      var self = body.charCodeAt(body.length - 1) === 47;
      if (self) body = body.slice(0, -1);
      var sp = body.search(/[\s]/), nm = sp < 0 ? body : body.slice(0, sp), col = nm.indexOf(':');
      var attrs = {};
      if (sp >= 0) {
        ATTR.lastIndex = 0;
        var am;
        while ((am = ATTR.exec(body.slice(sp)))) {
          var v = xmlDecode(am[2] !== undefined ? am[2] : am[3]), an = am[1], ac = an.indexOf(':');
          if (BAD_KEYS[an]) continue;
          attrs[an] = v;
          if (ac >= 0 && !(an.slice(ac + 1) in attrs) && !BAD_KEYS[an.slice(ac + 1)]) attrs[an.slice(ac + 1)] = v;
        }
      }
      var local = col >= 0 ? nm.slice(col + 1) : nm;
      if (h.open) h.open(local, attrs, self);
      if (self) { if (h.close) h.close(local); } else if (++depth > XML_MAX_DEPTH) throw new Error('The XML is nested too deeply to be real data.');
    }
  }

  return xmlScan;
})();
t('xml scanner: same events and errors as the previous scanner on 40,000 random pieces of XML', function () {
  var s = 99, rnd = function () { return (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }, pick = function (a) { return a[Math.floor(rnd() * a.length)]; };
  var frags = ['<a>', '</a>', '<b x="1" y=\'2\'>', '<c r="A1" t="s"/>', '<v>', '</v>', '<x:y z:k="v">', '</x:y>', '<a b="c>d">', "<a b='c>d'>", '<!-- note -->', '<![CDATA[ <raw> ]]>', '<?xml version="1.0"?>', '<!DOCTYPE a [ <!ENTITY e "x"> ]>', 'text', ' &amp; ', '&#65;&lt;&#x41;', '\u00a0', '<a\u00a0k="v">', '<a\tk="v"\n/>', '<a k=v>', '"', "'", '<', '>', '<a b="unclosed', '<__proto__ __proto__="p">', '<a  b = "1"  c="2" />', '</', '<!', '<!-', '<a/b>', '<a b="1"c="2">', '<a b="1" \'x\'>', '<a =x>', '<a b="&amp;&#x41;" c=\'&lt;\'>', '<a\u3000b="1">', '<a b = \'1\' c\n=\n"2">', '<a b="1" / c="2">', '<é k="ü">'];
  for (var k = 0; k < 40000; k++) {
    var xml = '', n = 1 + Math.floor(rnd() * 12); for (var i = 0; i < n; i++) xml += pick(frags);
    var ev1 = [], ev2 = [], e1 = null, e2 = null;
    var mk = function (log) { return { open: function (t, a, sf) { log.push(['o', t, JSON.stringify(Object.keys(a).sort().map(function (q) { return [q, a[q]]; })), !!sf]); }, close: function (t) { log.push(['c', t]); }, text: function (x) { log.push(['t', x]); } }; };
    try { refScan(xml, mk(ev1)); } catch (e) { e1 = e.message; }
    try { U._xmlScan(xml, mk(ev2)); } catch (e) { e2 = e.message; }
    assert.deepStrictEqual([ev2, e2], [ev1, e1], JSON.stringify(xml));
  }
});
t('xlsx fast row reader and the WebAssembly reader give the same sheets as the general reader on 30,000 random sheets', function () {
  var used = {};
  var seed = 11, R = function (n) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); };
  var pick = function (a) { return a[R(a.length)]; };
  var base = { 'xl/workbook.xml': '<workbook xmlns="x" xmlns:r="y"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/sharedStrings.xml': '<sst><si><t>a,b</t></si><si><t> pad </t></si><si><t>q"q</t></si></sst>', 'xl/styles.xml': '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>' };
  var vals = ['1', '0', '007', '12.50', '-3', '1e3', '123456789012345', '1234567890123456', '45000', 'abc', '', '&amp;x', '&lt;', ' 5', '0.1', '-0', '1,5', '2'];
  var cellAttrs = [' r="A1"', ' r="B2" s="1"', ' r="C3" t="s"', ' r="D4" t="b"', ' r="E5" t="str"', ' s="1"', '', ' t="n"', ' r="AAA1"', ' r="XFE1"', ' r="a1"', ' r="B2" r="C2"', ' x:r="Z9"', ' r="A1" spans="1:2"', ' r=\'A1\'', ' r="A1"t="s"', ' r="A&amp;1"', ' r="A1" t="s" s="0"'];
  var junk = ['<f>SUM(A1)</f>', '<is><t>hi</t></is>', '<!-- c -->', ' ', '\n', '<extLst/>', '<v>1</v>', '<f t="shared" ref="A1:A3" si="0">A1*2</f>', '<f t="shared" si="0"/>', '<f>a&lt;b</f>', '<f a="1>2">x</f>', "<f t='x'>1</f>", '<f><v>1</v></f>', '<f>', '<f/>', '<fx>1</fx>', '<f\n>1</f>'];
  var tails = ['', '<mergeCells count="1"><mergeCell ref="A1:B2"/></mergeCells>', '<row r="99"><c r="A99"><v>5</v></c></row>', '<c r="A1"><v>1</v></c>'];
  for (var k = 0; k < 30000; k++) {
    var xml = '<?xml version="1.0"?><worksheet xmlns="x">' + (R(20) === 0 ? '<dimension ref="A1"/>' : '') + (R(40) === 0 ? '<sheetData/>' : '<sheetData>'), rows = 1 + R(5), i, j;
    for (i = 0; i < rows; i++) {
      var self = R(30) === 0;
      xml += '<row' + pick(['', ' r="' + (i + 1) + '"', ' r="1" spans="1:3" ht="15"', ' a="1>2"', ' a=\'x\'']) + (self ? '/>' : '>');
      if (self) continue;
      var cells = R(5);
      for (j = 0; j < cells; j++) {
        var sc = R(25) === 0, v = pick(vals);
        xml += '<c' + pick(cellAttrs) + (sc ? '/>' : '>') + (sc ? '' : (R(12) === 0 ? pick(junk) : '') + (R(8) === 0 ? '' : '<v>' + v + '</v>') + (R(15) === 0 ? pick(junk) : '') + '</c>');
      }
      xml += R(40) === 0 ? '<row>' : '</row>';
    }
    xml += R(50) === 0 ? '' : '</sheetData>';
    xml += pick(tails) + (R(60) === 0 ? '' : '</worksheet>');
    var parts = Object.assign({}, base, { 'xl/worksheets/sheet1.xml': xml }), a, b, ea = null, eb = null;
    try { a = U._xlsxSheets(parts, {}); } catch (e) { ea = e.message; }
    try { b = U._xlsxSheets(parts, { _slow: true }); } catch (e) { eb = e.message; }
    assert.deepStrictEqual([a, ea], [b, eb], xml);
    var c, ec = null; try { c = U._xlsxSheets(viaBytes(parts), { _used: used }); } catch (e) { ec = e.message; }
    assert.deepStrictEqual([c, ec], [b, eb], 'wasm: ' + xml);
  }
  assert.ok(used.wasm > 300, 'wasm reader used on ' + used.wasm + ' sheets');
});
t('xlsx fast shared-strings reader gives the same text values as the general reader on 20,000 random lists', function () {
  var seed = 29, R = function (n) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); };
  var pick = function (a) { return a[R(a.length)]; };
  var sheet = '<worksheet><sheetData><row r="1">' + [0, 1, 2, 3, 4, 5].map(function (i) { return '<c r="' + 'ABCDEF'[i] + '1" t="s"><v>' + i + '</v></c>'; }).join('') + '</row></sheetData></worksheet>';
  var base = { 'xl/workbook.xml': '<workbook xmlns:r="y"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': sheet };
  var texts = ['a', '', 'a,b', ' pad ', 'q"q', '&amp;x', '&lt;b&gt;', 'x>y', '&#233;', 'line\nbreak', 'é中'];
  var items = function () { var t = pick(texts); return pick(['<si><t>' + t + '</t></si>', '<si><t xml:space="preserve">' + t + '</t></si>', '<si><t/></si>', '<si><r><t>' + t + '</t></r><r><rPr/><t>2</t></r></si>', '<si><t>' + t + '</t><rPh sb="0"><t>p</t></rPh></si>', '<si><t><![CDATA[' + t + ']]></t></si>', '<si>\n<t>' + t + '</t>\n</si>', '<si><t xml:space=\'preserve\'>' + t + '</t></si>', '<!-- <si><t>z</t></si> -->', '\n', '<si><t>' + t + '</t>', '<si/>', '<si><t>' + t + '</t></si>', '<si><t>' + t + '</t></si>']); };
  for (var k = 0; k < 20000; k++) {
    var x = pick(['<?xml version="1.0"?>', '', '<!-- top -->']) + pick(['<sst xmlns="x" count="3">', '<sst>', '<x:sst xmlns:x="x">']), m = R(7), i;
    for (i = 0; i < m; i++) x += items();
    x += pick(['</sst>', '</sst>', '</x:sst>', '', '</sst><si><t>after</t></si>']);
    var parts = Object.assign({}, base, { 'xl/sharedStrings.xml': x }), a, b, ea = null, eb = null;
    try { a = U._xlsxSheets(parts, {}); } catch (e) { ea = e.message; }
    try { b = U._xlsxSheets(parts, { _slow: true }); } catch (e) { eb = e.message; }
    assert.deepStrictEqual([a, ea], [b, eb], x);
    var c, ec = null; try { c = U._xlsxSheets(viaBytes(parts), {}); } catch (e) { ec = e.message; }
    assert.deepStrictEqual([c, ec], [b, eb], 'wasm: ' + x);
  }
});
t('xlsx times: a time of day has no made-up date, a length of time counts its hours, days before March 1900 are Excel\'s', async function () {
  var fm = ['h:mm:ss', '[h]:mm:ss', 'yyyy-mm-dd', 'mm:ss.0', '[h]:mm:ss.00', '"day" 0'], cells = ['0.30515046296296299', '8.5', '59', '60', '61', '45000.75'], W = [
    '07:19:25,07:19:25,07:19:25,07:19:25,07:19:25,0.305150462962963', '1900-01-08 12:00:00,204:00:00,1900-01-08 12:00:00,1900-01-08 12:00:00,204:00:00,8.5', '1900-02-28,1416:00:00,1900-02-28,1900-02-28,1416:00:00,59',
    '1900-02-29,1440:00:00,1900-02-29,1900-02-29,1440:00:00,60', '1900-03-01,1464:00:00,1900-03-01,1900-03-01,1464:00:00,61', '2023-03-15 18:00:00,1080018:00:00,2023-03-15 18:00:00,2023-03-15 18:00:00,1080018:00:00,45000.75'].join('\n');
  var parts = { 'xl/workbook.xml': '<workbook xmlns:r="y"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/styles.xml': '<styleSheet><numFmts>' + fm.map(function (f, i) { return '<numFmt numFmtId="' + (170 + i) + '" formatCode="' + f.replace(/"/g, '&quot;') + '"/>'; }).join('') + '</numFmts><cellXfs>' + fm.map(function (f, i) { return '<xf numFmtId="' + (170 + i) + '"/>'; }).join('') + '</cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + cells.map(function (v, r) { return '<row r="' + (r + 1) + '">' + fm.map(function (_, c) { return '<c r="' + 'ABCDEF'[c] + (r + 1) + '" s="' + c + '"><v>' + v + '</v></c>'; }).join('') + '</row>'; }).join('') + '</sheetData></worksheet>' };
  for (var o of [{}, { _js: true }, { _slow: true }]) assert.equal((await U._xlsxSheets(Object.assign({}, parts), o))[0].csv.trim(), W);
});
t('xlsx dates: every whole-day serial in both date systems gives the same text as the Date-based reference', function () {
  var ref = function (serial, d1904) { if (!isFinite(serial) || serial < 0 || serial > 2958465) return null; if (!d1904 && serial === 60) return '1900-02-29'; if (!d1904 && serial >= 1 && serial < 60) serial++;   /* Excel's calendar has a February 29, 1900 */ if (serial > 0 && serial < 1) return new Date(serial * 86400000).toISOString().slice(11, 19); var d = new Date(Math.round((serial - (d1904 ? 24107 : 25569)) * 86400000)); if (isNaN(d.getTime())) return null; var iso = d.toISOString(); return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' '); };
  [false, true].forEach(function (d1904) {
    var vals = [], s;
    for (s = 0; s <= 2958465; s += 97) vals.push(s);
    vals.push(1, 59, 60, 61, 366, 2958464, 2958465, 2958466, 2957003, 2957004, 2957005, 0.5, 45000.25, 1e3, -1);
    var rows = vals.map(function (v, i) { return '<row r="' + (i + 1) + '"><c r="A' + (i + 1) + '" s="1"><v>' + v + '</v></c><c r="B' + (i + 1) + '" s="1"><v>' + v + '</v></c></row>'; }).join('');
    var parts = { 'xl/workbook.xml': '<workbook xmlns:r="y">' + (d1904 ? '<workbookPr date1904="1"/>' : '') + '<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/styles.xml': '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>', 'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + rows + '</sheetData></worksheet>' };
    var want = vals.map(function (v) { var r = ref(Number(v), d1904); r = r || String(Number(v)); return r + ',' + r; }).join('\n');
    assert.equal(U._xlsxSheets(parts, {})[0].csv, want);
    assert.equal(U._xlsxSheets(parts, { _slow: true })[0].csv, want);
    var used = {}; assert.equal(U._xlsxSheets(viaBytes(parts), { _used: used })[0].csv, want); assert.equal(used.wasm, 1);
  });
});
t('xlsx CSV quoting: every short text from a tricky alphabet is quoted exactly as the reference rule says', function () {
  var ref = function (v) { return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  var al = ['a', ' ', '"', ',', '\n', '\r', '\t', 'é', ' ', '1', ' ', '　', '﻿'], all = [];
  (function rec(s, d) { if (s) all.push(s); if (d < 4) al.forEach(function (c) { rec(s + c, d + 1); }); })('', 0);
  var esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\r/g, '&#13;'); };
  var rows = all.map(function (v, i) { return '<row r="' + (i + 1) + '"><c r="A' + (i + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c><c r="B' + (i + 1) + '" t="s"><v>' + i + '</v></c><c r="C' + (i + 1) + '" t="str"><v>' + esc(v) + '</v></c></row>'; }).join('');
  var parts = { 'xl/workbook.xml': '<workbook xmlns:r="y"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/sharedStrings.xml': '<sst>' + all.map(function (v) { return '<si><t xml:space="preserve">' + esc(v) + '</t></si>'; }).join('') + '</sst>', 'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + rows + '</sheetData></worksheet>' };
  var got = U._xlsxSheets(parts, {})[0].csv.split('\n'), slow = U._xlsxSheets(parts, { _slow: true })[0].csv;
  assert.equal(got.join('\n'), slow);
  var want = all.map(function (v) { var q = ref(v); return q + ',' + q + ',' + q; }).join('\n');
  assert.equal(got.join('\n'), want);
  assert.equal(U._xlsxSheets(viaBytes(parts), {})[0].csv, want);   // inline text: the wasm reader hands this sheet back
  var rows2 = all.map(function (v, i) { return '<row r="' + (i + 1) + '"><c r="A' + (i + 1) + '" t="s"><v>' + i + '</v></c><c r="B' + (i + 1) + '" t="str"><v>' + esc(v) + '</v></c></row>'; }).join('');
  var used = {}, p2 = Object.assign({}, parts, { 'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + rows2 + '</sheetData></worksheet>' });
  assert.equal(U._xlsxSheets(viaBytes(p2), { _used: used })[0].csv, all.map(function (v) { var q = ref(v); return q + ',' + q; }).join('\n')); assert.equal(used.wasm, 1);
});
[false, true].forEach(function (plain) { t('xlsx WebAssembly reader (' + (plain ? 'plain build, no SIMD' : 'SIMD build') + ') on raw bytes gives what the JavaScript reader gives on the decoded text, on ' + (plain ? '4,000' : '8,000') + ' random sheets with broken bytes, cut tags, entities and odd numbers', function () {
  U._xlsxPlain(plain); if (!plain) assert.ok(U._xlsxSimd(), 'the SIMD build loads in Node');
  var L = U, N = plain ? 4000 : 8000, enc = new TextEncoder(), seed = 41, R = function (n) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); }, pick = function (a) { return a[R(a.length)]; };
  var used = {}, wasmUsed = 0;
  var decodeText = u8=>{if(u8.length>=2&&((u8[0]===0xff&&u8[1]===0xfe)||(u8[0]===0xfe&&u8[1]===0xff)))return new TextDecoder(u8[0]===0xff?'utf-16le':'utf-16be').decode(u8.subarray(2));for(let i=0;i<Math.min(u8.length,8192);i++)if(u8[i]===0)return '';try{return new TextDecoder('utf-8',{fatal:true}).decode(u8)}catch(e){return new TextDecoder('windows-1252').decode(u8)}};
const texts=['a','a,b','q"q',' pad','pad ',' x','x　','été','中文','&amp;','&lt;b&gt;','&#233;','&#x1F600;','&#0;','&#xD800;','&QUOT;','& co','line\nbreak','cr\rx','﻿bom','\t','1,5','',' ','x y','😀'];
const nums=['1','0','-3','12.5','12.50','007','1e3','0.1','0.30000000000000004','123456789012345','1234567890123456','-0','0.000001','0.0000001','100000000000000000000000',' 5','abc','45000','45000.5','2958465','2958466','-1','1.5E-7','+1','.5','5.'];
const col=i=>{let s='';i++;while(i>0){const m=(i-1)%26;s=String.fromCharCode(65+m)+s;i=Math.floor((i-1)/26);}return s;};
var bad=0;
for(var k=0;k<N;k++){
  const sst=[];const ns=R(8);for(let i=0;i<ns;i++)sst.push(pick(texts));
  const sstX='<?xml version="1.0"?><sst xmlns="x">'+sst.map(t=>pick(['<si><t>'+t+'</t></si>','<si><t xml:space="preserve">'+t+'</t></si>','<si><t>'+t+'</t></si>']) ).join('')+'</sst>';
  let x='<?xml version="1.0"?><worksheet xmlns="x"><sheetData>';const rows=1+R(6);
  for(let r=0;r<rows;r++){x+='<row r="'+(r+1)+'"'+pick(['',' spans="1:4"',' x14ac:dyDescent="0.25"'])+'>';const nc=R(6);let c0=0;
    for(let c=0;c<nc;c++){c0+=R(3);const ref=R(10)?' r="'+col(R(12)===0?c0-1:c0)+(r+1)+'"':'';c0++;
      const t=R(6);
      if(t===0)x+='<c'+ref+' t="s"><v>'+(R(9)===0?pick(['','01','9','x']):R(Math.max(1,ns+1)))+'</v></c>';
      else if(t===1)x+='<c'+ref+pick(['',' s="1"',' s="2"',' s="0"'])+'>'+(R(5)===0?pick(['<f>A1</f>','<f t="shared" si="0"/>']):'')+(R(8)?'<v>'+pick(nums)+'</v>':'')+'</c>';
      else if(t===2)x+='<c'+ref+' t="b"><v>'+pick(['1','0','','true'])+'</v></c>';
      else if(t===3)x+='<c'+ref+' t="str">'+(R(3)===0?'<f>"a"</f>':'')+'<v>'+pick(texts)+'</v></c>';
      else if(t===4)x+='<c'+ref+pick([' t="e"',' t="d"',' t=""',' t="n"'])+'><v>'+pick(texts.concat(nums))+'</v></c>';
      else x+='<c'+ref+pick(['/>',' s="1"/>','></c>']);
    }
    x+='</row>';}
  x+='</sheetData></worksheet>';
  let sb=enc.encode(x),tb=enc.encode(sstX);
  const mut=R(4);
  const mutate=b=>{b=Array.from(b);const m=1+R(3);for(let i=0;i<m;i++){const p=R(b.length);const op=R(4);if(op===0)b[p]=pick([0xc3,0xa9,0xff,0xe2,0x80,0xed,0xa0,0x3c,0x22,0x26,0x20,0x00]);else if(op===1)b.splice(p,0,pick([0xc3,0xe2,0x80,0xf0,0x9f,0xc0,0xaf]));else if(op===2)b.splice(p,1);else b.splice(p,0,...enc.encode(pick(['<c r="A1"><v>1</v></c>','<row>','</row>','"','<!--x-->','&amp;'])));}return new Uint8Array(b);};
  if(mut===1)sb=mutate(sb);else if(mut===2)tb=mutate(tb);
  const meta={'xl/workbook.xml':'<workbook xmlns:r="y">'+(R(5)===0?'<workbookPr date1904="1"/>':'')+'<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>','xl/styles.xml':'<styleSheet><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/></cellXfs></styleSheet>'};
  const pb=Object.assign({},meta,{'xl/worksheets/sheet1.xml':sb}),pt=Object.assign({},meta,{'xl/worksheets/sheet1.xml':decodeText(sb)});
  if(ns||R(2)){pb['xl/sharedStrings.xml']=tb;pt['xl/sharedStrings.xml']=decodeText(tb);}
  let a,b,ea=null,eb=null;const mr=R(10)===0?2:undefined;
  try{a=L._xlsxSheets(pb,{maxRows:mr,_used:used});}catch(e){ea=e.message}
  try{b=L._xlsxSheets(pt,{_js:true,maxRows:mr});}catch(e){eb=e.message}
  assert.deepStrictEqual([a,ea],[b,eb],JSON.stringify(decodeText(sb))+' / '+JSON.stringify(decodeText(tb)));
}
assert.ok(used.wasm > (plain ? 1000 : 2000), 'wasm reader used on ' + used.wasm + ' sheets');
U._xlsxPlain(false);
}); });

t('streaming: helpers (workers) really ran, and many text files come out in order with limits applied the same way', async function () {
  var files = []; for (var i = 0; i < 40; i++) files.push({ name: 'd/f' + String(i).padStart(2, '0') + '.csv', data: 'a,b\n' + (i + ',x\n').repeat(2000 + i * 37) });
  var z = Z.makeZip(files), r = await both(z, 'many.zip'), r2 = await both(z, 'many.zip', { maxTotalBytes: 300000 }), r3 = await both(z, 'many.zip', { maxFiles: 7 }), r4 = await both(z, 'many.zip', { maxEntryBytes: 20000 });
  assert.equal(r[0].files.length, 40); assert.deepStrictEqual(r[0].files.map(function (f) { return f.path; }), files.map(function (f) { return f.name; }));
  assert.ok(r2[0].notes.some(function (q) { return /safety limit/.test(q); })); assert.equal(r3[0].files.length, 7); assert.ok(helperRuns > 20, 'helpers used ' + helperRuns);
  U.closeHelpers();
});
t('helpers are never closed while another open still uses them (two opens at once, short idle time)', async function () {
  var files = []; for (var i = 0; i < 30; i++) files.push({ name: 'f' + i + '.csv', data: 'a,b\n' + (i + ',x\n').repeat(20000) });
  var big = new Blob([u8(Z.makeZip(files))]), small = new Blob([u8(Z.makeZip([{ name: 's.csv', data: 'a\n1' }]))]);
  var o = { workers: 3, spawn: spawn, helperMinBytes: 0, idleMs: 1 };
  var a = U.expandBlob(big, 'big.zip', o), b = U.expandBlob(small, 'small.zip', o);
  await b; await new Promise(function (r) { setTimeout(r, 30); });   // the small open's idle time is long over while the big one runs
  var timer, r = await Promise.race([a, new Promise(function (ok) { timer = setTimeout(function () { ok(null); }, 20000); })]); clearTimeout(timer);
  assert.ok(r && r.files.length === 30, 'the big open finished');
  U.closeHelpers();
});
t('several Excel files at the same time with helpers: each comes out as it does alone (1.25.2 could read one with the bytes of another)', async function () {
  var X = [0, 1, 2, 3].map(function (q) { var rows = [['id', 'name' + q, 'n']]; for (var i = 0; i < 400 + q * 900; i++) rows.push([i * (q + 1), 'file ' + q + ' row ' + (i % 97), i * 1.5 + q]); return u8(Z.makeXlsx([{ name: 'S' + q, rows: rows }, { name: 'Two', rows: [['a' + q], ['b']] }])); }), want = [], r, k, got;
  for (k = 0; k < 4; k++) want.push(await U.expand(X[k], 'b.xlsx')); U.closeHelpers();
  // the helpers here read a file as slowly as a disk does, so the next file always arrives in between
  function slow(code) { return spawn('var AB = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function () { var b = this; return new Promise(function (r) { setTimeout(r, 3); }).then(function () { return AB.call(b); }); };' + code); }
  for (r = 0; r < 3; r++) { got = await Promise.all(X.map(function (x) { return U.expandBlob(new Blob([x]), 'b.xlsx', { workers: 2, spawn: slow, _wholeMax: 0 }); })); assert.deepStrictEqual(got, want); }
  U.closeHelpers();
});
t('Excel with helpers: the workbook is read inside a helper (page stays free), same answer, and a helper that dies falls back to the page', async function () {
  var rows = [['id', 'name', 'when', 'n']]; for (var i = 0; i < 3000; i++) rows.push([i, 'name ' + (i % 97), { d: 44000 + i }, i * 1.5]);
  var x = Z.makeXlsx([{ name: 'Big', rows: rows }, { name: 'Two', rows: [['a'], ['b']] }]), want = await U.expand(u8(x), 'b.xlsx'), books = 0;
  function counting(code) { var o = spawn(code), pm = o.postMessage; o.postMessage = function (m) { if (m && m.op === 'book') books++; pm(m); }; return o; }
  U.closeHelpers();
  var got = await U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { workers: 2, spawn: counting, idleMs: 1 });
  assert.deepStrictEqual(got, want); assert.equal(books, 1, 'book jobs sent to helpers');
  U.closeHelpers();
  function dying(code) { var o = spawn(code), pm = o.postMessage; o.postMessage = function (m) { if (m && m.op === 'book') { setTimeout(function () { if (o.onerror) o.onerror({}); }, 1); return; } pm(m); }; return o; }
  var fell = await U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { workers: 2, spawn: dying, idleMs: 1 });
  assert.deepStrictEqual(fell, want, 'a helper that dies: read on the page instead');
  for (var m = 2000; m <= 64000; m *= 4) {
    var lim, limW; try { lim = await U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { workers: 2, spawn: spawn, idleMs: 1, maxTotalBytes: m }); } catch (e) { lim = e.message; }
    try { limW = await U.expand(u8(x), 'b.xlsx', { maxTotalBytes: m }); } catch (e) { limW = e.message; }
    assert.deepStrictEqual(lim, limW, 'limits apply the same inside a helper (' + m + ')');
  }
  U.closeHelpers();
});
t('xlsx: a browser without wasm SIMD gets the plain reader, with the same tables', async function () {
  var x = Z.makeXlsx([{ name: 'S', rows: [['a', 'b'], ['x, y', 1.5], [{ d: 44000 }, { b: true }]] }]), want = await U.expand(u8(x), 'b.xlsx');
  var M = WebAssembly.Module, calls = 0;
  WebAssembly.Module = function (b) { calls++; if (calls === 1) throw new Error('no SIMD'); return new M(b); };
  try { U._xlsxPlain(false); assert.equal(U._xlsxSimd(), false); var used = {}; var parts = { 'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': new TextEncoder().encode('<worksheet><sheetData><row><c r="A1"><v>1</v></c></row></sheetData></worksheet>') };
    assert.equal(U._xlsxSheets(parts, { _used: used })[0].csv, '1'); assert.equal(used.wasm, 1, 'plain wasm reader ran');
    assert.deepStrictEqual(await U.expand(u8(x), 'b.xlsx'), want);
  } finally { WebAssembly.Module = M; U._xlsxPlain(false); }
  assert.equal(U._xlsxSimd(), true);
});
t('Excel: a big sheet unpacked straight into the WebAssembly reader gives the same tables (with shared text, a second sheet, inline text the wasm hands back, and two opens at once)', async function () {
  var rows = [['id', 'name', 'when', 'n', 'note']]; for (var i = 0; i < 40000; i++) rows.push([i, 'name ' + (i % 997), { d: 44000 + (i % 3000) }, i * 1.25, 'n' + (i % 13) + (i % 50 === 0 ? ', "q"' : '')]);
  var x = Z.makeXlsx([{ name: 'Big', rows: rows }, { name: 'Small', rows: [['a', 'b'], ['1', '2']] }]), p0 = U._placed();
  var want = await U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { _wholeMax: 0 });   // read in pieces: placed too (since 1.14.2)
  assert.ok(U._placed() > p0, 'a File read in pieces is placed'); p0 = U._placed();
  var M = WebAssembly.Module, js; WebAssembly.Module = function () { throw new Error('no wasm reader'); }; U._xlsxPlain(false);   // the JavaScript reader as the reference (never placed)
  try { js = await U.expand(u8(x), 'b.xlsx'); assert.equal(U._placed(), p0, 'JavaScript reader: nothing placed'); } finally { WebAssembly.Module = M; U._xlsxPlain(false); }
  assert.deepStrictEqual(want, js, 'placed File read = JavaScript reader');
  var got = await U.expand(u8(x), 'b.xlsx');
  assert.ok(U._placed() > p0, 'the big sheet was unpacked into the wasm memory');
  assert.deepStrictEqual(got, want);
  var two = await Promise.all([U.expand(u8(x), 'b.xlsx'), U.expand(u8(x), 'b.xlsx'), U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { _wholeMax: 0 }), U.expand(u8(x), 'b.xlsx')]);
  two.forEach(function (r) { assert.deepStrictEqual(r, want, 'two opens at once'); });
  var inl = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'; for (i = 1; i <= 30000; i++) inl += '<row r="' + i + '"><c r="A' + i + '" t="inlineStr"><is><t>row ' + i + ', x</t></is></c><c r="B' + i + '"><v>' + i + '</v></c></row>'; inl += '</sheetData></worksheet>';
  var xi = Z.makeZip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'xl/workbook.xml', data: '<workbook xmlns:r="r"><sheets><sheet name="I" sheetId="1" r:id="rId1"/></sheets></workbook>' }, { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' }, { name: 'xl/worksheets/sheet1.xml', data: inl }]);
  p0 = U._placed();
  var b = await U.expandBlob(new Blob([u8(xi)]), 'i.xlsx', { _wholeMax: 0 }), a = await U.expand(u8(xi), 'i.xlsx');
  assert.ok(U._placed() > p0, 'inline sheet placed'); assert.deepStrictEqual(b, a); assert.equal(a.files[0].text.split('\n')[1], '"row 2, x",2');
  var c = await U.expandBlob(new Blob([u8(x)]), 'b.xlsx', { workers: 2, spawn: spawn, idleMs: 1, _wholeMax: 0 }); assert.deepStrictEqual(c, want, 'inside a helper'); U.closeHelpers();
  var bl = new Blob([u8(x)]), ents = (await U.listBlob(bl)).entries, cache = {}; p0 = U._placed();   // the source a helper uses: a File read in pieces, placed
  var bj = await U._bookJob({ place: true, read: function (e, l, sc) { return U.readBlob(bl, e, l, cache, sc); } }, ents, 'b.xlsx', U.LIMITS, 0);
  assert.ok(U._placed() > p0, 'placed from a File read in pieces'); assert.equal(bj.sheets.length, 2); assert.deepStrictEqual(bj.sheets.map(function (s) { return s.csv; }), want.files.map(function (f) { return f.text; }), 'same tables');
});
t('Built-in wasm decodes with Uint8Array.fromBase64 where the browser has it (same tables as the atob path)', async function () {
  var had = Uint8Array.fromBase64, calls = 0, path = require.resolve('../zip-open.js');
  Uint8Array.fromBase64 = function (s) { calls++; return new Uint8Array(Buffer.from(s, 'base64')); };
  try {
    delete require.cache[path]; var F = require('../zip-open.js');
    var x = Z.makeXlsx([{ name: 'S', rows: [['a', 'b'], [1, 'two'], [3, 'four']] }]);
    assert.deepStrictEqual(await F.expand(u8(x), 's.xlsx'), await U.expand(u8(x), 's.xlsx'));
    assert.ok(calls >= 1, 'fromBase64 used');
  } finally { if (had) Uint8Array.fromBase64 = had; else delete Uint8Array.fromBase64; delete require.cache[path]; }
});
t('In-memory unzip checks the checksum piece by piece (a wrong checksum is still caught, the right one passes)', async function () {
  if (typeof DecompressionStream !== 'function') return;
  var txt = ''; for (var i = 0; i < 20000; i++) txt += i * 7919 % 100003 + ',' + (i % 97) + '\n';
  var x = u8(Z.makeZip([{ name: 'a.csv', data: txt }])), e = U.list(x).entries[0];
  assert.ok(e.csize > 4096, 'goes through DecompressionStream');
  var ok = await U.read(x, e); assert.equal(new TextDecoder().decode(ok.bytes), txt);
  var bad = await U.read(x, Object.assign({}, e, { crc: (e.crc ^ 1) >>> 0 })); assert.ok(/checksum/.test(bad.skip), 'wrong checksum caught');
});
t('Fast WebAssembly inflate (1.15.0) on a 20 MB entry: same bytes as the browser stream, and the same answer when cut short or too big', async function () {
  var parts = [], i; for (i = 0; i < 300000; i++) parts.push('<row r="' + i + '"><c r="A' + i + '" t="s"><v>' + (i * 7 % 997) + '</v></c><c r="B' + i + '"><v>' + (i * 1.25) + '</v></c></row>');
  var txt = parts.join(''), z = u8(Z.makeZip([{ name: 'big.csv', data: txt }])), e = U.list(z).entries[0], a, b;
  assert.ok(e.usize > 16777216, 'over 16 MB');
  a = await U.read(z, e); U._inflateMax(-1); b = await U.read(z, e); U._inflateMax();
  assert.ok(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))); assert.equal(Buffer.from(a.bytes).toString(), txt);
  var small = await U.read(z, e, e.usize - 1); assert.ok(small.skip, 'over the limit is skipped');
});
t('Excel: the wasm reader works a piece at a time (shared text and rows each well over 256 KB) and gives what the JavaScript reader gives', async function () {
  var rows = [['id', 'text', 'n']]; for (var i = 0; i < 30000; i++) rows.push([i, 'distinct text number ' + i + (i % 7 ? '' : ' & more'), i / 8]);
  var x = u8(Z.makeXlsx([{ name: 'S', rows: rows }])), w = await U.expand(x, 'b.xlsx');
  var M = WebAssembly.Module, js; WebAssembly.Module = function () { throw new Error('no wasm reader'); }; U._xlsxPlain(false);
  try { js = await U.expand(x, 'b.xlsx'); } finally { WebAssembly.Module = M; U._xlsxPlain(false); }
  assert.deepStrictEqual(w, js); assert.equal(w.files[0].text.split('\n').length, 30001);
});
t('Excel: a big sheet unpacked on a second thread while its rows are read gives the very same tables (and a damaged one is skipped with a note)', async function () {
  var WT = require('worker_threads'), spawned = 0;
  var spawn = function (code) {
    spawned++;
    var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } };
    w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o;
  };
  var rows = [['id', 'name', 'when', 'n']]; for (var i = 0; i < 30000; i++) rows.push([i, 'name ' + (i % 997) + (i % 11 ? '' : ' & co'), { d: 44000 + (i % 3000) }, i * 1.25]);
  var x = u8(Z.makeXlsx([{ name: 'Big', rows: rows }, { name: 'Small', rows: [['a', 'b'], ['1', '2']] }])), want = await U.expand(x, 'b.xlsx'), got, p0 = U._placed();
  U._pipe(spawn, 1024); var q0 = U._piped(), first;
  try {
    first = await U.expand(x, 'b.xlsx');   // no thread yet: this one the usual way, and the thread starts right after it
    assert.equal(U._piped(), q0, 'not used while it starts');
    await new Promise(function (r) { setTimeout(r, 300); });
    assert.equal(spawned, 1, 'the second thread was started');
    got = await U.expand(x, 'b.xlsx');
  } finally { U._pipe(); }
  assert.equal(U._piped(), q0 + 1, 'the rows were read as the second thread unpacked them'); assert.ok(U._placed() > p0);
  assert.deepStrictEqual(first, want);
  assert.deepStrictEqual(got, want);
  var ents = U.list(x).entries, e = ents.filter(function (q) { return /sheet1\.xml$/.test(q.path); })[0], bad = x.slice();
  bad[e.start + 30 + e.path.length + 300] ^= 0x55;
  U._pipe(spawn, 1024);
  try { await U.expand(x, 'b.xlsx'); await new Promise(function (r) { setTimeout(r, 300); }); got = await U.expand(bad, 'b.xlsx'); } finally { U._pipe(); }
  assert.ok(got.notes.some(function (n) { return /sheet1\.xml.*(damaged|more than)/.test(n); }), JSON.stringify(got.notes));
  assert.equal(got.files.length, 1, 'only the small sheet');
});
t('Warm-up (made-up workbook, at load on a page): it runs all its steps and tiny opens, stops when a real open starts, and changes no answer', async function () {
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var rows = [['id', 'name', 'when', 'n']]; for (var i = 0; i < 3000; i++) rows.push([i, 'name ' + (i % 97), { d: 44000 + i }, i * 1.25]);
  var x = u8(Z.makeXlsx([{ name: 'S', rows: rows }])), want = await U.expand(x, 'b.xlsx');
  U._warm(4); for (var k = 0; k < 200 && U._warmed() < 304; k++) await wait(10);
  assert.equal(U._warmed(), 304, 'four steps and three tiny opens, got ' + U._warmed());
  assert.deepStrictEqual(await U.expand(x, 'b.xlsx'), want);
  U._warm(1e6); for (k = 0; k < 200 && U._warmed() < 2; k++) await wait(5);
  var got = await U.expand(x, 'b.xlsx'), at = U._warmed(); await wait(50);
  assert.ok(U._warmed() <= at + 1, 'stopped after the open: ' + at + ' then ' + U._warmed());
  assert.deepStrictEqual(got, want);
});
t('Warm-up also starts the second thread, so the first big sheet already unpacks on it (same tables)', async function () {
  var WT = require('worker_threads'), spawned = 0, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var spawn = function (code) {
    spawned++;
    var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { return w.terminate(); } };
    w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o;
  };
  var rows = [['id', 'name']]; for (var i = 0; i < 20000; i++) rows.push([i, 'name ' + (i % 997)]);
  var x = u8(Z.makeXlsx([{ name: 'Big', rows: rows }])), want = await U.expand(x, 'b.xlsx');
  U._pipe(spawn, 1024); var q0 = U._piped();
  try {
    U._warm(2); for (var k = 0; k < 300 && !(U._warmed() >= 302 && spawned); k++) await wait(10);
    assert.equal(spawned, 2, 'both threads started with the warm-up'); await wait(200);
    assert.deepStrictEqual(await U.expand(x, 'b.xlsx'), want);
    assert.equal(U._piped(), q0 + 1, 'the first open used it');
  } finally { U._pipe(); }
});
t('Big shared strings unpack on a third thread while the rows are read, then go in (same tables; odd cases and damage the usual way)', async function () {
  var WT = require('worker_threads'), spawned = 0, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var spawn = function (code) {
    spawned++;
    var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { return w.terminate(); } };
    w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o;
  };
  var mk = function (extra) {
    var rows = [['id', 'name', 'when', 'note']]; for (var i = 0; i < 9000; i++) rows.push([i, 'name "' + (i % 997) + '", ok', { d: 44000 + i }, i % 3 ? 'n\u00e9 ' + i : 'x' + i]);
    return u8(Z.makeXlsx([{ name: 'Small', rows: [['a', 'b'], ['name "1", ok', 2]] }, { name: 'Big', rows: rows.concat(extra || []) }]));
  };
  var x = mk(), xe = mk([['', 'tail']]);
  var want = await U.expand(x, 'b.xlsx'), wante = await U.expand(xe, 'b.xlsx'), s0 = U._sstPiped(), q0 = U._piped(), got;
  U._pipe(spawn, 1024, 1024);
  try {
    assert.deepStrictEqual(await U.expand(x, 'b.xlsx'), want); await wait(300);
    assert.equal(spawned, 2, 'both threads started after the first open: ' + spawned);
    got = await U.expand(x, 'b.xlsx'); assert.deepStrictEqual(got, want);
    assert.equal(U._sstPiped(), s0 + 1, 'the shared strings came from the third thread'); assert.equal(U._piped(), q0 + 1, 'the rows were read before them');
    assert.deepStrictEqual(await U.expand(xe, 'b.xlsx'), wante, 'an empty shared text: read again the usual way');
    var lr = [['k', 'v']], longT = 'long text '.repeat(30); for (var i = 0; i < 40000; i++) lr.push([i, longT + (i % 20)]);
    var xl = u8(Z.makeXlsx([{ name: 'L', rows: lr }])), wantl; U._pipe(); wantl = await U.expand(xl, 'b.xlsx'); U._pipe(spawn, 1024, 1024); await U.expand(x, 'b.xlsx'); await wait(300);
    var sl = U._sstPiped(); assert.deepStrictEqual(await U.expand(xl, 'b.xlsx'), wantl, 'texts longer than the room: the usual way'); assert.equal(U._sstPiped(), sl + 1);
    var ents = U.list(x).entries, e = ents.filter(function (q) { return /sharedStrings\.xml$/.test(q.path); })[0], bad = x.slice();
    bad[e.start + 30 + e.path.length + 200] ^= 0x55;
    var wantb = await U.expand(bad, 'b.xlsx', {}); U._pipe(); var plain = await U.expand(bad, 'b.xlsx'); U._pipe(spawn, 1024, 1024); await U.expand(x, 'b.xlsx'); await wait(300);
    got = await U.expand(bad, 'b.xlsx');
    assert.deepStrictEqual(got.files, plain.files); assert.ok(got.notes.some(function (n) { return /sharedStrings\.xml.*(damaged|more than)/.test(n); }), JSON.stringify(got.notes));
  } finally { U._pipe(); }
});
t('A long broken tag (a run of letters with no value) is read in linear time, not retried from each letter', async function () {
  var s = '<sst</sst<!-- ' + 'p'.repeat(400000) + ' -->', t0 = Date.now(), threw = false;
  try { U._xmlScan(s, { open: function () {}, close: function () {}, text: function () {} }); } catch (e) { threw = true; }
  assert.ok(Date.now() - t0 < 2000, 'took ' + (Date.now() - t0) + ' ms');
  var got = {}; U._xmlScan('<a x="1" yy zz=\'2\' w = "3"/>', { open: function (t, a) { got = a; } });
  assert.deepStrictEqual(got, { x: '1', zz: '2', w: '3' });
});
t('A crafted number format (many unclosed [) is checked in linear time', async function () {
  var sty = '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="' + '['.repeat(400000) + 'yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>';
  var parts = { 'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/styles.xml': sty, 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" s="1"><v>45000</v></c></row></sheetData></worksheet>' };
  var t0 = Date.now(), got = await U._xlsxSheets(parts, { _js: true });
  assert.ok(Date.now() - t0 < 2000, 'took ' + (Date.now() - t0) + ' ms');
  assert.equal(got[0].csv, '2023-03-15', 'read as a date, as before');
});
t('onFile (since 1.21.0): each file is handed over as it is unpacked, the result is the same, nested zips and bad options behave', async function () {
  var inner = Z.makeZip([{ name: 'in.csv', data: csv }]);
  var z = u8(Z.makeZip([{ name: 'a.csv', data: csv }, { name: 'b.txt', data: 'hello' }, { name: 'sub.zip', data: inner, method: 0 }, { name: 'c.json', data: JSON.stringify({ nodes: [{ id: 'A' }], edges: [] }) }]));
  var got = [], r = await U.expand(z, 'p.zip', { onFile: function (f, i) { got.push([i, f.path, f.text]); } }), plain = await U.expand(z, 'p.zip');
  assert.deepEqual(r.files, plain.files, 'same files with and without onFile'); assert.deepEqual(r.notes, plain.notes);
  assert.deepEqual(got.map(function (g) { return g[0]; }), got.map(function (g, i) { return i; }), 'indexes count up from 0');
  assert.deepEqual(got.map(function (g) { return g[1]; }), r.files.map(function (f) { return f.path; }), 'one call per file, in the result order');
  var seenBefore = -1; await U.expand(z, 'p.zip', { onFile: function (f, i) { if (i === 0) seenBefore = 1; } }); assert.equal(seenBefore, 1);
  var blobGot = []; var blob = new Blob([z]); await U.expandBlob(blob, 'p.zip', { onFile: function (f) { blobGot.push(f.path); } }); assert.deepEqual(blobGot, got.map(function (g) { return g[1]; }), 'expandBlob too');
  await assert.rejects(U.expand(z, 'p.zip', { onFile: function () { throw new Error('stop here'); } }), /stop here/);
  await assert.rejects(U.expand(z, 'p.zip', { onFile: 5 }), /onFile must be a function/);
});
t('a block of letters only that says it has no back-references (zlib 1.2.1.1 case) opens; using one anyway is refused (since 1.21.1)', async function () {
  var ok = Buffer.from('05c0010400000080200000000000000000000000000d00000000000000000000000000000000000000a601', 'hex');   // 'ab', distance code lengths all zero
  var bad = Buffer.from('0dc0010400000080200000000000000000000000000100000000000000000000000000000000000000cf01', 'hex');  // same, but a back-reference follows
  assert.equal(require('zlib').inflateRawSync(ok).toString(), 'ab', 'zlib opens it');
  var z = u8(Z.makeZip([{ name: 'a.txt', raw: ok, data: 'ab' }, { name: 'b.txt', raw: bad, data: 'aaaa' }]));
  var L = U.list(z), r = await U.read(z, L.entries[0]);
  assert.ok(r.bytes, 'opens: ' + r.skip); assert.equal(Buffer.from(r.bytes).toString(), 'ab');
  var rb = await U.read(z, L.entries[1]); assert.ok(!rb.bytes && /damaged/.test(rb.skip), 'the back-reference is refused');
  var e = await U.expand(z, 'n.zip'); assert.equal(e.files.length, 1); assert.equal(e.files[0].text, 'ab');
});
t('gzip files (since 1.22.0): members joined end to end, header checksum, reserved flags, damage, limits, .gz inside a zip and a zip inside .gz', async function () {
  var zl = require('zlib'), csv = 'a,b\n' + Array.from({ length: 5000 }, function (_, i) { return i + ',' + (i * 7 % 13); }).join('\n'), one = zl.gzipSync(csv);
  var g = await U.gunzip(one); assert.equal(Buffer.from(g.bytes).toString(), csv);
  g = await U.gunzip(Buffer.concat([zl.gzipSync('first '), zl.gzipSync(''), zl.gzipSync('second')])); assert.equal(Buffer.from(g.bytes).toString(), 'first second', 'every member, an empty one too');
  g = await U.gunzip(Buffer.concat([one, Buffer.alloc(300)])); assert.equal(g.bytes.length, csv.length, 'trailing zeros ignored, as gzip does');
  var hdr = Buffer.from(one.subarray(0, 10)); hdr[3] |= 2; var hc = U.crc32(hdr) & 0xffff, fh = Buffer.concat([hdr, Buffer.from([hc & 255, hc >> 8]), one.subarray(10)]);
  assert.equal((await U.gunzip(fh)).bytes.length, csv.length, 'a right header checksum is accepted');
  fh[10] ^= 1; await assert.rejects(U.gunzip(fh), /header checksum/);
  var rs = Buffer.from(one); rs[3] |= 0x20; await assert.rejects(U.gunzip(rs), /not a gzip file/);
  var bc = Buffer.from(one); bc[bc.length - 6] ^= 1; await assert.rejects(U.gunzip(bc), /checksum does not match/);
  await assert.rejects(U.gunzip(one.subarray(0, one.length - 5)), /cut off/);
  await assert.rejects(U.gunzip(zl.gzipSync(Buffer.alloc(3000000)), { maxSize: 1000000 }), /more than 1 MB/);
  var named = Buffer.from(zl.gzipSync('x,y\n1,2')); named[3] |= 8; named = Buffer.concat([named.subarray(0, 10), Buffer.from('inner.csv\0', 'latin1'), named.subarray(10)]);
  assert.equal((await U.gunzip(named)).name, 'inner.csv', 'the stored file name');
  var r = await U.expand(u8(one), 'data.csv.gz'); assert.deepEqual(r.files.map(function (f) { return f.path; }), ['data.csv']); assert.equal(r.files[0].text, csv);
  r = await U.expand(u8(named), 'download.gz'); assert.equal(r.files[0].path, 'inner.csv', 'no telling name: the stored one');
  r = await U.expand(u8(Z.makeZip([{ name: 'in/x.csv.gz', data: one, method: 0 }, { name: 'b.txt', data: 'hi' }])), 'p.zip'); assert.deepEqual(r.files.map(function (f) { return f.path; }).sort(), ['b.txt', 'in/x.csv']);
  r = await U.expand(u8(zl.gzipSync(Z.makeZip([{ name: 'q.csv', data: csv }]))), 'pack.zip.gz'); assert.deepEqual(r.files.map(function (f) { return f.path; }), ['pack.zip!/q.csv']);
  r = await U.expandBlob(new Blob([one]), 'data.csv.gz'); assert.equal(r.files[0].text, csv, 'from a File or Blob too');
  await assert.rejects(U.expand(u8(bc), 'bad.csv.gz'), /checksum does not match/);
  r = await U.expand(u8(Z.makeZip([{ name: 'bad.csv.gz', data: bc, method: 0 }, { name: 'ok.txt', data: 'ok' }])), 'p.zip'); assert.equal(r.files.length, 1); assert.ok(/bad\.csv\.gz.*checksum/.test(r.notes.join(' ')), r.notes.join(' '));
  assert.ok(U.looksLikeArchive(u8(one), 'x') && U.isGz(u8(one)) && !U.isGz(u8(Buffer.from('ab'))));
  // seeded: two members, every other one with a bit flipped; zlib and zip-open agree, except that bytes after the first member that no longer start a member are ignored (as the gzip tool does), so zip-open then gives the first member alone
  var zfz = 0, sd = 11, rb = function (n) { var o = Buffer.alloc(n); for (var q = 0; q < n; q++) { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; o[q] = sd >>> 24; } return o; };
  for (var nat = 0; nat < 2; nat++) { U._gzNative(nat === 0);
    for (var t = 0; t < 300; t++) { var m1 = zl.gzipSync(rb(300 + t).toString('hex'), { level: t % 10 }), b = Buffer.concat([m1, zl.gzipSync(String(t))]); if (t % 2) b[10 + (t * 7) % (b.length - 10)] ^= 1 << (t % 8);
      var a = null, c = null; try { a = zl.gunzipSync(b); } catch (e) { } try { c = Buffer.from((await U.gunzip(b)).bytes); } catch (e) { }
      if (a && (!c || Buffer.compare(a, c))) zfz++;
      if (c && !a && Buffer.compare(c, zl.gunzipSync(m1))) zfz++; } }
  U._gzNative(false);
  assert.equal(zfz, 0, 'every file zlib opens, zip-open opens to the same bytes, with and without the browser\'s own reader');
});
t('entryStream and big entries from a File (since 1.22.0): the browser checks the checksum and size; same bytes and same reasons as before', async function () {
  var sd = 5, d = Buffer.alloc(6000000); for (var i = 0; i < d.length; i++) { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; d[i] = sd >>> 24; }
  var all = async function (s) { var r = s.getReader(), c = []; for (;;) { var x = await r.read(); if (x.done) break; c.push(x.value); } return Buffer.concat(c); };
  var WT = require('worker_threads'), spawn = function (code) { var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o; };
  U._pipe(spawn, 4194304); U._offSpawn(spawn);
  var ENG = ['native', 'wasm', 'pipe', 'off'];
  var raw = require('zlib').deflateRawSync(d), cut = raw.subarray(0, raw.length - 1000), flip = Buffer.from(raw); flip[3000000] ^= 8;
  var cases = [['deflate', {}], ['stored', { method: 0 }], ['bad checksum', { crc: 12345 }], ['stored, bad checksum', { method: 0, crc: 12345 }], ['size too small', { usize: d.length - 1 }], ['size too big', { usize: d.length + 5 }], ['cut off', { raw: cut }], ['bit flipped', { raw: flip }], ['stray bytes after the data', { raw: Buffer.concat([raw, Buffer.from([1, 2, 3])]) }]];
  try {
  for (var k = 0; k < cases.length; k++) {
    var b = new Blob([Z.makeZip([Object.assign({ name: 'a.csv', data: d }, cases[k][1])])]), L = await U.listBlob(b), got = [];
    for (var g = 0; g < 2; g++) { U._gzWrap(g === 0); var r = await U.readBlob(b, L.entries[0]); got.push(r.bytes ? 'ok ' + (Buffer.compare(Buffer.from(r.bytes), d) === 0) : r.skip); }
    U._gzWrap(true); assert.equal(got[0], got[1], cases[k][0] + ': same answer with the browser checking');
    for (var en = 0; en < ENG.length; en++) { U._gzEngine(ENG[en]);
      var st = null; try { st = await all(await U.entryStream(b, L.entries[0])); } catch (e) { st = null; }
      if (k < 2) assert.ok(st && Buffer.compare(st, d) === 0, ENG[en] + ' ' + cases[k][0] + ': entryStream gives the bytes'); else if (k < 8) assert.equal(st, null, ENG[en] + ' ' + cases[k][0] + ': entryStream fails'); }
    U._gzEngine('');
  }
  } finally { U._gzEngine(''); U._pipe(); U._offSpawn(); }
});
t('gunzipStream (since 1.23.0): hands out bytes while it unpacks; same bytes as gunzip with the browser\'s reader or ours, joined members, trailing bytes, damage and the size limit', async function () {
  var zl = require('zlib'), all = async function (s) { var r = s.getReader(), c = [], k = 0; for (;;) { var x = await r.read(); if (x.done) break; c.push(x.value); k++; } return { b: Buffer.concat(c), k: k }; };
  var sd = 9, rb = function (n) { var b = Buffer.alloc(n); for (var i = 0; i < n; i++) { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; b[i] = 97 + (sd >>> 29); } return b; };
  var sets = [[rb(12000000)], [rb(3000000), rb(5000000), Buffer.alloc(0), rb(4000000)], [Buffer.alloc(30000000, 65)]];
  var WT = require('worker_threads'), spawn = function (code) { var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o; };
  U._pipe(spawn, 4194304); U._offSpawn(spawn);
  var ENG = ['native', 'wasm', 'pipe', 'off'];
  for (var en = 0; en < ENG.length; en++) { U._gzEngine(ENG[en]);
    for (var j = 0; j < sets.length; j++) {
      var plain = Buffer.concat(sets[j]), gz = Buffer.concat(sets[j].map(function (p) { return zl.gzipSync(p); })), r; try { r = await all(U.gunzipStream(new Blob([gz]))); } catch (x) { throw new Error(ENG[en] + ' set ' + j + ': ' + x.message); }
      assert.ok(Buffer.compare(r.b, plain) === 0, en + ' set ' + j + ': same bytes'); assert.ok(Buffer.compare(Buffer.from((await U.gunzip(new Blob([gz]))).bytes), plain) === 0, en + ' set ' + j + ': gunzip takes a Blob'); assert.ok(r.k > 1, en + ' set ' + j + ': more than one piece');
      assert.ok(Buffer.compare((await all(U.gunzipStream(Buffer.concat([gz, Buffer.from([0, 1, 2])])))).b, plain) === 0, en + ' set ' + j + ': stray bytes after the data ignored');
      var d = Buffer.from(gz), e = null; d[d.length - 6] ^= 1; try { await all(U.gunzipStream(d)); } catch (x) { e = x.message; } assert.ok(/^This gzip/.test(e), en + ' set ' + j + ': damage named: ' + e);
      e = null; try { await all(U.gunzipStream(gz.subarray(0, gz.length - 20))); } catch (x) { e = x.message; } assert.ok(/^This gzip/.test(e), en + ' set ' + j + ': cut off named: ' + e);
      e = null; try { await all(U.gunzipStream(gz, { maxSize: 1000000 })); } catch (x) { e = x.message; } assert.ok(/safety limit/.test(e), en + ' set ' + j + ': limit: ' + e);
    } }
  U._gzEngine(''); U._pipe(); U._offSpawn();
});
t('Pieces (since 1.25.0, opts.pieces): several helpers unpack one big gzip member or zip entry at once; same bytes, damage named, odd files go the usual way', async function () {
  var WT = require('worker_threads'), zl = require('zlib'), spawn = function (code) { var w = new WT.Worker("const {parentPort}=require('worker_threads');globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on('message',d=>globalThis.onmessage({data:d}));" + code, { eval: true }), o = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (d) { o.onmessage({ data: d }); }); w.on('error', function (e) { if (o.onerror) o.onerror(e); }); return o; };
  var all = async function (s) { var r = s.getReader(), c = []; for (;;) { var x = await r.read(); if (x.done) break; c.push(x.value); } return Buffer.concat(c); };
  var sd = 7, rows = []; for (var i = 0; i < 300000; i++) { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; rows.push(i + ',' + (sd % 9973) + ',name ' + (sd >>> 20) + ',' + (sd % 7 ? 'NY' : 'CA') + ',2024-0' + (1 + sd % 9) + '-1' + (sd % 10)); }
  var t = Buffer.from(rows.join('\n') + '\n'), gz = zl.gzipSync(t), p0;
  U._pcsSpawn(spawn); U._gzEngine('wasm');
  try {
    p0 = U._pieced(); assert.ok(Buffer.compare(await all(U.gunzipStream(new Blob([gz]), { pieces: 3 })), t) === 0, 'gzip in pieces: same bytes'); assert.ok(U._pieced() > p0, 'gzip went in pieces');
    var zb = new Blob([Z.makeZip([{ name: 'a.csv', data: t }])]), L = await U.listBlob(zb); p0 = U._pieced();
    assert.ok(Buffer.compare(await all(await U.entryStream(zb, L.entries[0], { pieces: 3 })), t) === 0, 'zip entry in pieces: same bytes'); assert.ok(U._pieced() > p0, 'zip entry went in pieces');
    var j = Buffer.concat([gz, zl.gzipSync(t.subarray(0, 5000000))]); assert.ok(Buffer.compare(await all(U.gunzipStream(new Blob([j]), { pieces: 3 })), Buffer.concat([t, t.subarray(0, 5000000)])) === 0, 'joined members');
    var d = Buffer.from(gz), e = null; d[d.length - 6] ^= 1; try { await all(U.gunzipStream(new Blob([d]), { pieces: 3 })); } catch (x) { e = x.message; } assert.ok(/checksum/.test(e || ''), 'checksum damage named: ' + e);
    var m = Buffer.from(gz); m[(m.length / 2) | 0] ^= 16; e = null; try { await all(U.gunzipStream(new Blob([m]), { pieces: 3 })); } catch (x) { e = x.message; } assert.ok(/^This gzip/.test(e || ''), 'damage in the middle named: ' + e);
    var rb = Buffer.alloc(6000000); for (i = 0; i < rb.length; i++) { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; rb[i] = sd >>> 24; }
    assert.ok(Buffer.compare(await all(U.gunzipStream(new Blob([zl.gzipSync(rb)]), { pieces: 3 })), rb) === 0, 'binary data (no text blocks to find): the usual way, same bytes');
    var lied = 0, lie = function (code) { var o = spawn(code), on = null; Object.defineProperty(o, 'onmessage', { get: function () { return on; }, set: function (f) { on = function (ev) { var d = ev.data; if (d && d.t === 'found' && d.i >= 2) { lied++; d = Object.assign({}, d, { start: d.start + 1 }); } f({ data: d }); }; } }); return o; };
    U._pcsChunk(262144); p0 = U._pieced();   // many more pieces than helpers: each helper takes the next one in turn
    assert.ok(Buffer.compare(await all(U.gunzipStream(new Blob([gz]), { pieces: 3 })), t) === 0, 'many small pieces: same bytes'); assert.ok(U._pieced() > p0, 'went in many pieces');
    assert.ok(Buffer.compare(await all(await U.entryStream(zb, L.entries[0], { pieces: 3 })), t) === 0, 'zip entry in many pieces: same bytes');
    e = null; try { await all(U.gunzipStream(new Blob([m]), { pieces: 3 })); } catch (x) { e = x.message; } assert.ok(/^This gzip/.test(e || ''), 'many pieces, damage in the middle named: ' + e);
    U._pcsChunk();
    U._pcsSpawn(lie); p0 = U._pieced();   // piece 0 is handed out, then a later join fails: the usual reader carries on past it
    assert.ok(Buffer.compare(await all(U.gunzipStream(new Blob([gz]), { pieces: 5 })), t) === 0, 'a later join fails: same bytes, once'); assert.ok(U._pieced() > p0, 'it started in pieces'); assert.ok(lied > 0, 'the join was spoiled');
    U._pcsSpawn(spawn);
  } finally { U._pcsSpawn(); U._gzEngine(''); }
});
t('Excel without its style part (since 1.25.5): a note says dates may show as numbers; none when no cell needs it', async function () {
  var says = /missing its style part.*dates may show as numbers/, big = [], i;
  var without = function (x, rel) { return U.list(x).entries.reduce(function (p, e) { return p.then(async function (o) { if (e.path !== 'xl/styles.xml') { var b = (await U.read(x, e, 1e9)).bytes; if (rel && /rels$/.test(e.path)) b = Buffer.from(Buffer.from(b).toString().replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')); o.push({ name: e.path, data: Buffer.from(b) }); } return o; }); }, Promise.resolve([])).then(function (o) { return u8(Z.makeZip(o)); }); };
  var dated = u8(Z.makeXlsx([{ name: 'S', rows: [['day', 'n'], [{ d: 45351 }, 5]] }])), plain = u8(Z.makeXlsx([{ name: 'S', rows: [['a', 'n'], ['x', 5]] }]));
  for (i = 0; i < 60000; i++) big.push([{ d: 45351 }, i, 'name ' + i]);
  var bigX = u8(Z.makeXlsx([{ name: 'S', rows: big }])), r, both, k;
  r = await U.expand(dated, 'd.xlsx'); assert.ok(/2024-02-29/.test(r.files[0].text) && !r.notes.length);
  for (k of [[dated, false], [dated, true], [plain, true], [bigX, false], [bigX, true]]) {
    var x = await without(k[0], k[1]); r = await U.expand(x, 'd.xlsx'); both = await U.expandBlob(new Blob([x]), 'd.xlsx', { workers: 2 });
    assert.strictEqual(r.notes.filter(function (q) { return says.test(q); }).length, 1, 'one note'); assert.deepStrictEqual(both, r, 'expandBlob: the same');
    if (k[0] !== plain) assert.ok(/45351/.test(r.files[0].text));
  }
  r = await U.expand(await without(plain, false), 'p.xlsx'); assert.deepStrictEqual(r.notes, []); assert.strictEqual(r.files[0].text, (await U.expand(plain, 'p.xlsx')).files[0].text);
});
chain.then(function () { console.log(process.exitCode ? 'zip-open: FAILED' : 'zip-open: all ' + n + ' checks passed'); process.exit(process.exitCode || 0); });
