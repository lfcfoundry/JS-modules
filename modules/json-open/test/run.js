#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
   Checks for json-open: every value against JSON.parse, in WebAssembly, plain JavaScript and with helpers; then hard numbers, layouts, broken files.
   Run: node modules/json-open/test/run.js   Exit code 1 on any failure. */
'use strict';
var path = require('path'), zlib = require('zlib'), WT = require('worker_threads'), J = require('../json-open.js'), pass = 0, fail = 0, seed = 7;
function rnd(n) { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; }
function ok(name, cond, why) { if (cond) pass++; else { fail++; if (fail < 25) console.log('FAIL ' + name + (why ? ': ' + why : '')); } }
async function throws(name, f, re) { try { await f(); ok(name, false, 'no error'); } catch (e) { ok(name, re.test(e.message) && /^json-open: /.test(e.message), e.message); } }
function spawn(code) {
  var w = new WT.Worker('const {parentPort}=require("worker_threads");globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on("message",m=>onmessage({data:m}));' + code.replace('onmessage = ', 'globalThis.onmessage = '), { eval: true });
  var h = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (m) { h.onmessage({ data: m }); }); w.on('error', function () { h.onerror({}); }); return h;
}
// the expected table, from row objects: { names, cells: { name: [values] } }
function expected(rows) {
  var paths = new Map(), order = [];
  function walk(o, pre, r) { Object.keys(o).forEach(function (k) { var v = o[k], p = pre.concat(k), id = p.join('\0'), c = paths.get(id); if (!c) { c = { p: p, vals: new Map(), some: false }; paths.set(id, c); order.push(id); } if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) walk(v, p, r); else { if (v !== null) c.some = true; c.vals.set(r, v); } }); }
  rows.forEach(function (o, r) { walk(o, [], r); });
  order = order.filter(function (id) { var c = paths.get(id); return c.some || (c.vals.size && !order.some(function (x) { return x.indexOf(id + '\0') === 0; })); });
  return { names: order.map(function (id) { return paths.get(id).p.join('.'); }), cols: order.map(function (id) { return paths.get(id).vals; }), count: rows.length };
}
function fixed(s) { return Buffer.from(s, 'utf8').toString('utf8'); }
function diff(t, w) {
  var j, r, v, x, c, s; if (t.count !== w.count) return 'rows ' + t.count + ', want ' + w.count; if (t.names.join('|') !== w.names.join('|')) return 'names ' + t.names.join('|').slice(0, 200) + ' want ' + w.names.join('|').slice(0, 200);
  for (j = 0; j < w.cols.length; j++) { c = t.columns[j]; if (t.count) { r = t.count >> 1; v = c.get(r); s = c.values[r]; if (!(v === s || (v === null && s !== s))) return c.name + ' get'; }
    for (r = 0; r < t.count; r++) { x = w.cols[j].get(r); v = c.values[r]; if (x === undefined) x = null; if (x === null ? !(v === null || v !== v) : typeof x === 'string' ? v !== fixed(x) : typeof x === 'object' ? JSON.stringify(JSON.parse(v)) !== JSON.stringify(x) : !Object.is(typeof x === "number" ? v + 0 : v, typeof x === "number" ? x + 0 : x)) return c.name + ' row ' + r + ': ' + JSON.stringify(v) + ' want ' + JSON.stringify(x); } }
  return '';
}
var MODES = [['wasm', {}], ['plain', { plain: true }], ['helpers', { spawn: spawn, workers: 3, minBytes: 0 }], ['blob', { blob: true }], ['helpers from a Blob', { blob: true, spawn: spawn, workers: 4, minBytes: 0 }]];
async function check(name, text, rows, opts) { var m, t, why, w = expected(rows); for (m of MODES) { why = ''; try { t = await J.open(m[1].blob ? new Blob([text]) : text, Object.assign({}, m[1], opts)); why = diff(t, w); } catch (e) { why = e.stack.slice(0, 400); } ok(name + ', ' + m[0], !why, why); } return t; }
var W = ['', 'a', 'plain words here', 'caf\u00e9 \u65e5\u672c', '\ud83d\ude42 smile', 'q"uo\\te', 'line\nbreak\ttab', 'x'.repeat(300), '{"not":[json', '\u0001\u001f', '\ud800 alone', '007', 'null'];
function num() { var k = rnd(9); return k === 0 ? rnd(100) : k === 1 ? -rnd(1e6) : k === 2 ? rnd(1e6) / 100 : k === 3 ? Math.random() : k === 4 ? (rnd(2e8) - 1e8) / 1e6 + rnd(100) * 1e-9 : k === 5 ? rnd(1e9) * 1e15 : k === 6 ? Math.random() * Math.pow(10, rnd(600) - 300) : k === 7 ? -0 : Math.pow(2, rnd(80) - 40); }
function val(d) { var k = rnd(d > 2 ? 9 : 12); return k < 3 ? num() : k < 6 ? W[rnd(W.length)] : k === 6 ? null : k === 7 ? rnd(2) === 1 : k === 8 ? [num(), W[rnd(W.length)], [], { z: null }].slice(0, rnd(5)) : obj(d + 1, 4); }
function obj(d, n) { var o = {}, i; for (i = 0; i < n; i++) if (rnd(5)) o[['id', 'name', 'v', 'geo', 'k\u00e9y', 'a.b', 'q"', 'deep'][rnd(8)]] = val(d); return o; }
(async function () {
  var rows, i, t, x, y, s, big, m;
  ok('WebAssembly starts', J._hasWasm());
  rows = []; for (i = 0; i < 4000; i++) rows.push({ id: i, name: W[rnd(W.length)], price: num(), ok: i % 3 === 0, geo: i % 7 ? { lat: num(), lon: num(), tag: { x: W[rnd(W.length)] } } : null, tags: i % 5 ? [i, 'a]b'] : [], empty: null }); rows[3500].late = 'here';
  await check('rows, JSON lines', rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n', rows); await check('rows, CRLF, no last line end', rows.map(function (r) { return JSON.stringify(r); }).join('\r\n'), rows);
  await check('list in one line', JSON.stringify(rows), rows); await check('list with indents', JSON.stringify(rows, null, 2), rows); await check('list, one row per line', '[\n' + rows.map(function (r) { return JSON.stringify(r); }).join(',\n') + '\n]\n', rows);
  t = await check('list inside an object', JSON.stringify({ total: 2, note: ['x', 1], data: rows, more: [{ a: 1 }] }), rows); ok('says where the rows were', t.from === 'data');
  await check('list at a path', JSON.stringify({ a: [{ b: 1 }], result: { page: 1, items: rows } }), rows, { rows: 'result.items' });
  x = rows.map(function (r) { return { id: 1, kids: [{ id: 1, k: r.id }, { id: 1, k: 2 }] }; }); await check('rows that look like their own lists', '[\n' + x.map(function (r) { return '{"id":1,"kids":[\n{"id":1,"k":' + r.kids[0].k + '},\n{"id":1,"k":2}]}'; }).join(',\n') + ']', x);
  t = await J.open(JSON.stringify(rows), { spawn: spawn, workers: 3, minBytes: 0 }); ok('three helpers share a one-line list', t.workers === 3, String(t.workers));
  for (i = 0; i < 60; i++) { x = []; y = rnd(300); while (y--) x.push(obj(0, 7)); s = i % 3 === 0 ? x.map(function (r) { return JSON.stringify(r); }).join('\n') : JSON.stringify(x, null, i % 3 === 1 ? 0 : '\t'); if (i % 3 === 0 && x.length < 2) continue; await check('made-up rows ' + i, s, x); }
  // numbers, to the last bit
  x = []; for (i = 0; i < 60000; i++) { y = rnd(6); s = y === 0 ? String(num()) : y === 1 ? (rnd(1e9) + '' + rnd(1e9)).slice(0, 1 + rnd(18)).replace(/^0+(?=\d)/, '') + '.' + rnd(1e9) + rnd(1e6) : y === 2 ? '0.' + '0'.repeat(rnd(5)) + rnd(1e9) + rnd(1e8) : y === 3 ? rnd(1000) + '.' + (rnd(1e9) + 1e9) + '' + rnd(1e6) + 'e-' + rnd(12) : y === 4 ? (rnd(2e9) - 1e9) + 'E+' + rnd(30) : (1 + rnd(9)) + '' + rnd(1e9) + rnd(1e9); if (s === '0' && rnd(2)) s = '-0'; x.push(s); }
  t = await J.open('{"n":' + x.join('}\n{"n":') + '}'); y = 0; x.forEach(function (q, i) { if (!Object.is(t.columns[0].values[i], Number(q))) { y++; if (y < 5) console.log(q, t.columns[0].values[i], Number(q)); } }); ok('60,000 numbers as Number() reads them', y === 0 && t.columns[0].type === 'number', y + ' wrong');
  x = ['9007199254740993', '0.1', '1.7976931348623157e308', '5e-324', '2.2250738585072011e-308', '9007199254740992.5', '4503599627370496.5', '4503599627370497.5', '0.000001', '18446744073709551615', '18446744073709551616', '1e400', '0e5', '0.30000000000000004', '123456789012345678.9', '8.5', '1e22', '1e23']; t = await J.open('{"n":' + x.join('}\n{"n":') + '}'); ok('edge numbers', x.every(function (q, i) { return Object.is(t.columns[0].values[i], Number(q)); })); ok('rounded whole numbers are marked', t.columns[0].inexact === true && !(await J.open('{"n":9007199254740992}\n{"n":1.5}')).columns[0].inexact);
  // bigger than one piece, many columns, long texts
  big = 'long '.repeat(1200000); x = [{ a: 1, t: big }, { a: 2, t: 'x' }]; await check('a 6 MB text', x.map(function (r) { return JSON.stringify(r); }).join('\n'), x);
  x = []; for (i = 0; i < 300; i++) { y = {}; for (m = 0; m < 700; m++) if ((i + m) % 3) y['c' + (i < 5 ? m % 40 : m)] = m % 2 ? i * m / 8 : 's' + m; x.push(y); } await check('700 columns, most of them late', x.map(function (r) { return JSON.stringify(r); }).join('\n'), x);
  // shapes
  t = await J.open('{"a":1,"a":2}\n{"a":null,"a.b":3}\n{"a":{"b":4}}'); ok('a key twice: the last one counts; two keys that read the same stay apart', t.names.join() === 'a,a.b,a.b_2' && t.columns[0].values[0] === 2 && t.columns[1].values[1] === 3 && t.columns[2].values[2] === 4, t.names.join());
  t = await J.open('\ufeff [ ] '); ok('empty list', t.count === 0 && t.names.length === 0); t = await J.open('{"only":[1,2],"n":5}'); ok('one object is one row', t.count === 1 && t.columns[0].type === 'json' && t.columns[1].values[0] === 5); t = await J.open('{}\n{}'); ok('rows without keys', t.count === 2 && !t.names.length);
  t = await J.open(zlib.gzipSync(JSON.stringify(rows))); ok('.gz', !diff(t, expected(rows))); t = await J.open(Buffer.from('\ufeff{"a":"\u00e9"}', 'utf16le')); ok('UTF-16', t.columns[0].values[0] === '\u00e9'); t = await J.open(Buffer.from([123, 34, 97, 34, 58, 34, 195, 34, 125, 10, 123, 34, 97, 34, 58, 34, 169, 98, 34, 125])); ok('broken bytes stay in their own cell', t.columns[0].values.join('|') === '\ufffd|\ufffdb', t.columns[0].values.join('|'));
  x = Buffer.from('{"k#":1}\n{"k#":"b"}\n{"k#":null}\n{"k#":[2]}', 'latin1'); y = 0xF8; for (i = 0; i < x.length; i++) if (x[i] === 35) x[i] = y++; for (b of [false, true]) { t = await J.open(x, { plain: b }); ok('keys with different broken bytes that read the same', t.names.length === 1 && JSON.stringify(t.columns[0].values) === '[1,"b",null,"[2]"]', JSON.stringify([t.names, t.columns.map(function (c) { return c.values; })])); }
  t = await J.open(JSON.stringify(rows.slice(0, 9))); ok('toRows', t.toRows()[2].id === 2 && t.toRows()[0].geo === undefined && t.toRows()[1]['geo.lat'] === t.columns[t.names.indexOf('geo.lat')].values[1]); ok('get outside the table', t.columns[1].get(-1) === undefined && t.columns[1].get(9) === undefined);
  t = await J.open('[{"id":1,"__proto__":5,"constructor":"x"},{"id":2,"__proto__":6}]'); ok('toRows keeps columns named __proto__ and constructor', (function (t) { var a = t.toRows(); return a.length === t.count && a.every(function (x, i) { return Object.keys(x).join() === t.names.join() && t.names.every(function (n, j) { var v = t.columns[j].get(i), w = Object.getOwnPropertyDescriptor(x, n).value; return v === w || v === undefined && w === null || v !== v && w === null; }); }); }(t)));
  // .gz with several helpers (since 0.1.2): many pieces, the cut pattern inside a text, rows longer than a piece, two files at once, helpers closed half way, the slow feed for WebKit
  y = []; for (a = 0; a < 700000; a++) y.push('{"id":' + a + ',"t":"' + (a % 5003 ? 'row ' + a : 'x\\"}\\n{\\"id\\"') + '","n":' + a / 8 + '}'); b = zlib.gzipSync(y.join('\n'), { level: 1 }); x = '[' + y.join('\n,') + ']';
  function whole(t) { var i, v = t.columns[0].values, w = t.columns[1].values, q = t.columns[2].values; if (t.count !== 700000) return false; for (i = 0; i < 700000; i++) if (v[i] !== i || q[i] !== i / 8 || w[i] !== (i % 5003 ? 'row ' + i : 'x"}\n{"id"')) return false; return true; }
  t = await Promise.all([J.open(new Blob([b]), { spawn: spawn, workers: 4 }), J.open(new Blob([zlib.gzipSync(x, { level: 1 })]), { spawn: spawn, workers: 4 })]); ok('.gz in many pieces, two at once', t[0].workers === 4 && t[1].workers === 4 && whole(t[0]) && whole(t[1]));
  t = J.open(new Blob([b]), { spawn: spawn, workers: 3 }); await new Promise(function (r) { setTimeout(r, 60); }); J.closeHelpers(); t = await t; ok('.gz, helpers closed half way', whole(t));
  x = []; for (a = 0; a < 9; a++) x.push(JSON.stringify({ id: a, t: 'z'.repeat(3000000) + a })); t = await J.open(new Blob([zlib.gzipSync(x.join('\n'))]), { spawn: spawn, workers: 3, minBytes: 0 }); ok('.gz, rows longer than a piece', t.workers === 3 && t.count === 9 && t.columns[1].values.every(function (v, i) { return v.length === 3000001 && v.slice(-1) === String(i); }));
  x = []; for (a = 0; a < 40000; a++) x.push(a === 20000 ? '{"q":[{"id":1}\n{"id":2}]}' : '{"id":' + a + ',"t":"' + 'p'.repeat(90) + '"}'); await throws('.gz with a broken row in the middle', function () { return J.open(new Blob([zlib.gzipSync(x.join('\n'))]), { spawn: spawn, workers: 3, minBytes: 0 }); }, /broken \(near byte/);
  t = await J._readPart(J._source({ gz: new Blob([b]), feed: 262144 }), { gz: true }); ok('.gz fed in stretches', t.reduce(function (n, p) { return n + p.n; }, 0) === 700000); J.closeHelpers();
  // .gz is unpacked while it is read (since 0.1.1): bigger than the first look, in a helper and on the page
  x = Array.from({ length: 60000 }, function (_, i) { return { id: i, t: 'caf\u00e9 ' + i, g: { x: i / 7 } }; }); y = x.map(function (r) { return JSON.stringify(r); }).join('\n');
  for (b of [['lines', y], ['list', JSON.stringify(x)], ['inside', JSON.stringify({ made: 1, items: x })], ['deep', JSON.stringify({ pad: 'p'.repeat(3e6), r: { items: x } }), 'r.items'], ['UTF-16', Buffer.from('\ufeff' + y, 'utf16le')], ['with a mark', '\ufeff' + y]]) for (m of [{ workers: 1 }, { plain: true, workers: 1 }, { spawn: spawn, minBytes: 0 }]) {
    t = await J.open(new Blob([zlib.gzipSync(b[1])]), b[2] ? Object.assign({ rows: b[2] }, m) : m); ok('.gz ' + b[0] + ' ' + JSON.stringify(m.plain || t.workers), t.count === 60000 && t.names.join() === 'id,t,g.x' && (m.spawn ? b[0] === 'UTF-16' ? t.workers === 1 : t.workers > 1 : !t.workers) && [0, 31234, 59999].every(function (r) { return t.columns[0].values[r] === r && t.columns[1].values[r] === 'caf\u00e9 ' + r && t.columns[2].values[r] === r / 7; }));
  }
  b = zlib.gzipSync(y); a = zlib.gzipSync(JSON.stringify(x)); a[a.length - 6] ^= 1; for (m of [{ workers: 1 }, { spawn: spawn, minBytes: 0 }]) { await throws('.gz cut off', function () { return J.open(new Blob([b.subarray(0, b.length >> 1)]), m); }, /damaged/); await throws('.gz with a wrong checksum', function () { return J.open(new Blob([a]), m); }, /damaged/); await throws('.gz with broken JSON at the end', function () { return J.open(new Blob([zlib.gzipSync(y + '\n{"a":[1,}')]), m); }, /broken/); }
  x = Buffer.from(JSON.stringify(rows)); y = x.toString(); await J.open(x, { spawn: spawn, workers: 3, minBytes: 0 }); ok('the caller\'s bytes are left alone', x.toString() === y);
  // broken files: an error in plain words in every mode, or the same answer as JSON.parse
  for (m of MODES) {
    var B = [['{"a":1}\n{"a":}', /broken/], ['[{"a":1},{"a":2}', /cut short/], ['{"a":1}\n{"a":2', /cut short/], ['[{"a":1} {"a":2}]', /broken/], ['[1,2]', /not objects/], ['[{"a":1},3]', /not objects/], ['hello', /not JSON/], ['', /empty/], ['PK\x03\x04zzzz', /zip file/], ['{"a":01}\n{"a":1}', /broken/], ['{"a":1,}\n{"a":1}', /broken/], ['{"a" 1}\n{"a":1}', /broken/], ['{"a":"x\ny"}\n{"a":1}', /broken/], ['{"a":"\\q"}\n{"a":1}', /broken/], ['{"a":tru}\n{"a":1}', /broken/], ['{"a":NaN}\n{"a":1}', /broken/], ['{"a":1.}\n{"a":1}', /broken/], ['{"a":-}\n{"a":1}', /broken/]], b;
    for (b of B) { x = m[1].blob ? new Blob([b[0]]) : b[0]; await throws(JSON.stringify(b[0]) + ', ' + m[0], function () { return J.open(x, m[1]); }, b[1]); }
  }
  // half an emoji in the last bytes of a file (0.1.4 called such a file cut short)
  for (m of MODES) { x = 0; for (i = 0; i < 40; i++) for (b of ['\\ud83d', '\\ud83d\\n', '\\ud83d\\ude00', '\\ude00']) { var half = '{"a":"' + 'x'.repeat(i) + b + '"}'; try { await J.open(m[1].blob ? new Blob([half]) : half, m[1]); } catch (e) { x++; } } ok('half an emoji at the end, ' + m[0], !x, x + ' of 160 refused'); }
  await throws('no such path', function () { return J.open('{"a":[{"b":1}]}', { rows: 'x.y' }); }, /no list of rows at x\.y/);
  y = Buffer.from(rows.slice(0, 40).map(function (r) { return JSON.stringify(r); }).join('\n')); var differ = 0, first = '', a, b2;
  for (i = 0; i < 3000; i++) { x = Buffer.from(y); for (m = rnd(3); m >= 0; m--) x[rnd(x.length)] = rnd(3) ? '{}[]",:0eE.-\\ \nntu'.charCodeAt(rnd(18)) : rnd(256); if (i % 10 === 0) x = x.subarray(0, rnd(x.length)); a = await J.open(x).then(function (t) { return t.names.join() + JSON.stringify(t.toRows()); }, function (e) { return 'error' + (/^json-open: /.test(e.message) ? '' : e.stack); }); b2 = await J.open(x, { plain: true }).then(function (t) { return t.names.join() + JSON.stringify(t.toRows()); }, function (e) { return 'error' + (/^json-open: /.test(e.message) ? '' : e.stack); }); if (a !== b2) { if (process.env.DUMP) require('fs').writeFileSync(process.env.DUMP, x); differ++; if (!first) { for (m = 0; m < a.length && a[m] === b2[m]; m++); first = i + ' at ' + m + ': ' + a.slice(Math.max(0, m - 80), m + 120) + ' <> ' + b2.slice(Math.max(0, m - 80), m + 120); } } }
  ok('3,000 damaged files: WebAssembly and plain JavaScript agree', !differ, differ + ' differ, first ' + first);
  // several files of different shapes opened at the same time: each has to come out as it does alone (0.1.4 mixed them)
  function shot(t) { return t.count + JSON.stringify(t.columns.map(function (c) { return [c.name, Array.from(c.values)]; })); }
  x = []; for (a = 0; a < 30000; a++) x.push({ id: a, t: 'row ' + a + 'p'.repeat(300) }); y = [x, x.slice(0, 900).map(function (r, i) { return { k: i / 4, z: [i], w: null, t: '\u00e9' + i }; }), x.slice(0, 5).map(function (r, i) { return { o: { p: i, q: 's' + i } }; })].map(function (l) { return JSON.stringify(l); });
  var alone = []; for (b of y) alone.push(shot(await J.open(b)));
  for (m of MODES) { x = 0; for (i = 0; i < 4; i++) (await Promise.all(y.concat(y).map(function (b) { return J.open(m[1].blob ? new Blob([b]) : b, m[1]).then(shot, String); }))).forEach(function (s, k) { if (s !== alone[k % 3]) x++; }); ok('six files at the same time, ' + m[0], !x, x + ' of 24 differ'); }
  J.closeHelpers(); ok('no character above U+00FF', !/[^\x00-\xff]/.test(require('fs').readFileSync(path.join(__dirname, '..', 'json-open.js'), 'utf8')));
  console.log('json-open ' + J.version + ': ' + pass + ' checks passed' + (fail ? ', ' + fail + ' FAILED' : '')); process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL', e); process.exit(1); });
