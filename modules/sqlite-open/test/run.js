#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
   Checks for sqlite-open: every cell against Python's own sqlite3, in WebAssembly, in plain JavaScript, with helpers and from a Blob; then options, links, damaged files.
   Needs python3 (its standard sqlite3 module). Run: node modules/sqlite-open/test/run.js   Exit code 1 on any failure. */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), WT = require('worker_threads');
var Q = require('../sqlite-open.js'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlite-open-')), pass = 0, fail = 0;
process.on('exit', function () { fs.rmSync(DIR, { recursive: true, force: true }); });
function ok(name, cond, why) { if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (why ? ': ' + why : '')); } }
async function throws(name, f, re) { try { await f(); ok(name, false, 'no error'); } catch (e) { ok(name, re.test(e.message) && /^sqlite-open: /.test(e.message), e.message); } }
function spawn(code) {
  var w = new WT.Worker('const {parentPort}=require("worker_threads");globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on("message",m=>onmessage({data:m}));' + code.replace('onmessage = ', 'globalThis.onmessage = '), { eval: true });
  var h = { postMessage: function (m, t) { w.postMessage(m, t); }, terminate: function () { w.terminate(); } }; w.on('message', function (m) { h.onmessage({ data: m }); }); w.on('error', function () { h.onerror({}); }); return h;
}
function sameCell(v, x) { return x === null ? v === null || v !== v : typeof x === 'string' ? v === x : x.n !== undefined ? Object.is(v + 0, Number(x.n) + 0) : Buffer.from(v || []).toString('hex') === x.b; }
function diff(r, w) {
  var i, j, c; if (r.names.join() !== w.cols.join()) return 'names ' + r.names; if (r.count !== w.rows.length) return 'rows ' + r.count + ', want ' + w.rows.length;
  for (j = 0; j < r.names.length; j++) { c = r.columns[j]; if (r.count && !sameCell(c.get(r.count >> 1), w.rows[r.count >> 1][j])) return c.name + ' get()'; for (i = 0; i < r.count; i++) if (!sameCell(c.values[i], w.rows[i][j])) return c.name + ' row ' + i + ': got ' + String(c.values[i]).slice(0, 40) + ', want ' + JSON.stringify(w.rows[i][j]).slice(0, 60); }
  return '';
}
(async function () {
  cp.execFileSync('python3', [path.join(__dirname, 'mk.py'), DIR]);
  ok('WebAssembly starts', Q._hasWasm());
  var files = ['t512.db', 't4096.db', 't65536.db', 't1024.db'], modes = [['wasm', {}], ['plain', { plain: true }], ['helpers', { spawn: spawn, workers: 3, minBytes: 0 }], ['blob', {}]], f, m, t, b, want, db, r, i, x, bad, q;
  for (f of files) {
    b = fs.readFileSync(path.join(DIR, f)); want = JSON.parse(fs.readFileSync(path.join(DIR, f + '.json')));
    for (m of modes) { db = await Q.open(m[0] === 'blob' ? new Blob([b]) : b); for (t in want) { try { x = diff(await db.read(t, m[1]), want[t]); } catch (e) { x = e.stack.slice(0, 300); } ok(f + ' ' + t + ' ' + m[0], !x, x); } }
  }
  b = fs.readFileSync(path.join(DIR, 't4096.db')); want = JSON.parse(fs.readFileSync(path.join(DIR, 't4096.db.json'))); db = await Q.open(b);
  // options
  r = await db.read('mix', { columns: ['e', 'a'] }); ok('columns by name keep the table order', r.names.join() === 'a,e' && sameCell(r.columns[1].values[7], want.mix.rows[7][4]));
  r = await db.read('wr', { columns: [0, 'b'] }); ok('columns of a table without row numbers', r.names.join() === 'v,b' && sameCell(r.columns[1].values[9], want.wr.rows[9][2]));
  r = await db.read('mix', { columns: function (n) { return n === 'd'; } }); ok('columns by function', r.names.join() === 'd');
  for (i of [0, 1, 7, 2999, 3000, 9999]) for (t of ['mix', 'wr']) { r = await db.read(t, { limit: i }); ok('limit ' + i + ' of ' + t, !diff(r, { cols: want[t].cols, rows: want[t].rows.slice(0, i) })); }
  r = (await db.read('ad')).toRows(); ok('toRows', r.length === 305 && r[0].t === '5' && r[0].n === 12 && r[0].z === null && r[304].t === 'u' && r[304].m === 5, JSON.stringify(r[0]));
  t = await (await Q.open(require('zlib').gunzipSync(require('fs').readFileSync(__dirname + '/names.sqlite.gz')))).read('n'); ok('toRows keeps columns named __proto__, constructor and toString', t.names.length === 4 && (function (t) { var a = t.toRows(); return a.length === t.count && a.every(function (x, i) { return Object.keys(x).join() === t.names.join() && t.names.every(function (n, j) { var v = t.columns[j].get(i), w = Object.getOwnPropertyDescriptor(x, n).value; return v === w || v === undefined && w === null || v !== v && w === null; }); }); }(t)));
  r = await db.read('k1', { limit: 5 }); ok('get outside the table is undefined', r.columns[1].get(-1) === undefined && r.columns[1].get(5) === undefined && r.columns[0].get(5) === undefined);
  ok('table names in any case', (await db.read('K1', { limit: 1 })).name === 'k1');
  await throws('unknown table', function () { return db.read('nope'); }, /no table named nope/); await throws('unknown column', function () { return db.read('k1', { columns: ['zz'] }); }, /no column named zz/);
  x = Buffer.from(b).toString('hex'); r = await db.read('mix', { spawn: spawn, workers: 2, minBytes: 0 }); ok('helpers leave the caller\'s bytes alone', r.workers === 2 && b.length > 0 && b.toString('hex') === x);
  // links
  t = db.tables.filter(function (x) { return x.name === 'fk'; })[0]; ok('declared links', t.links.length === 2 && t.links[0].to === 'k1' && t.links[1].from.join() === 'p,id' && t.links[1].toColumns.join() === 'a,b', JSON.stringify(t.links));
  r = Q.guessLinks([{ name: 'customers', key: ['id'], links: [], columns: ['id', 'name'] }, { name: 'orders', key: ['id'], links: [], columns: ['id', 'customer_id', 'sku'] }, { name: 'items', key: ['sku'], links: [], columns: ['sku', 'price'] }]);
  ok('guessed links', r.length === 2 && r[0].from[0] === 'customer_id' && r[1].to === 'items' && r[1].guess, JSON.stringify(r));
  // files that are not databases
  await throws('empty file', function () { return Q.open(new Uint8Array(0)); }, /empty/); await throws('text', function () { return Q.open(Buffer.from('a,b\n1,2\n'.repeat(40))); }, /not an SQLite database/);
  await throws('zip', function () { return Q.open(Buffer.from('PK\x03\x04' + 'x'.repeat(200))); }, /this is a zip file/); await throws('gzip', function () { return Q.open(new Uint8Array([31, 139, 8].concat(new Array(200).fill(0)))); }, /gzip file/);
  ok('sniff', (await Q.sniff(b)) === 'sqlite' && (await Q.sniff(Buffer.from('PAR1xxxx'))) === 'Parquet file');
  await throws('cut at 60 bytes', function () { return Q.open(b.subarray(0, 60)); }, /damaged|cut short/);
  // damage: cut short or with changed bytes, a read ends with a plain error or an answer, never a hang or a crash, and wasm and plain JavaScript agree
  var seed = 9, wrong = 0, errs = 0, kinds = {}; function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; }
  async function all(u, o) { var out = [], d = await Q.open(u), t, r, j; for (t of d.tables) { try { r = await d.read(t.name, o); out.push(t.name + r.count + r.columns.map(function (c) { return c.type + String(c.get(0)) + String(c.get(r.count - 1)); }).join('|')); } catch (e) { errs++; if (!/^sqlite-open: /.test(e.message)) { wrong++; kinds[e.message] = e.stack; } out.push('error'); } } return out.join('\n'); }
  for (i = 0; i < 240; i++) {
    x = Uint8Array.from(i % 2 ? b : fs.readFileSync(path.join(DIR, 't512.db'))); if (i % 8 === 0) x = x.slice(0, 512 + rnd(x.length)); else for (q = 0; q < 40; q++) x[100 + rnd(x.length - 100)] = rnd(4) ? rnd(256) : 255;
    var one = '', two = ''; try { one = await all(x, {}); } catch (e) { one = 'open ' + e.message; if (!/^sqlite-open: /.test(e.message)) { wrong++; kinds[e.message] = e.stack; } } try { two = await all(x, { plain: true }); } catch (e) { two = 'open ' + e.message; }
    if (one !== two) { wrong++; kinds['wasm and plain differ, case ' + i] = one.slice(0, 200) + ' <> ' + two.slice(0, 200); }
  }
  ok('240 damaged files', !wrong, Object.keys(kinds).slice(0, 4).map(function (k) { return k + ' ' + kinds[k]; }).join('\n')); ok('damage was met', errs > 50, String(errs));
  Q.closeHelpers();
  // a file over 8 MB is read in stretches, the next one while the last is worked on (since 0.1.1)
  cp.execFileSync('python3', ['-c', "import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('create table t(id integer primary key,s text,x real)');c.executemany('insert into t values(?,?,?)',((i,'row %d '%i+'y'*(i%200),i/8) for i in range(130000)));c.commit()", path.join(DIR, 'big.db')]);
  var big = fs.readFileSync(path.join(DIR, 'big.db')); for (m of [{ workers: 1 }, { workers: 1, plain: true }, { workers: 2, spawn: spawn }, { workers: 1, limit: 70000 }]) { r = await (await Q.open(new Blob([big]))).read('t', m); x = 0; for (i = 0; i < r.count; i++) if (r.columns[0].values[i] !== i || r.columns[2].values[i] !== i / 8 || r.columns[1].values[i] !== 'row ' + i + ' ' + 'y'.repeat(i % 200)) x++; ok('big table from a Blob ' + JSON.stringify([r.workers, m.plain, m.limit]), big.length > 8388608 && r.count === (m.limit || 130000) && !x, x); }
  Q.closeHelpers();
  // rows older than an added text column hold its DEFAULT the way SQLite writes it
  var DEF = ['TRUE', 'false', '9007199254740993', '-9223372036854775808', '007', '1e3', '1.50', '1e21', '1e16', '1e-5', '-1.25e-7', '0.0001', "'a'", '-0.0'];
  x = JSON.parse(cp.execFileSync('python3', ['-c', "import sqlite3,sys,json\nc=sqlite3.connect(sys.argv[1]);c.execute('create table t(a)');c.execute('insert into t values(1)')\nfor i,x in enumerate(json.loads(sys.argv[2])):c.execute('alter table t add column c%d text default %s'%(i,x))\nc.commit();print(json.dumps(c.execute('select * from t').fetchone()[1:]))", path.join(DIR, 'def.db'), JSON.stringify(DEF)], { encoding: 'utf8' }));
  // SQLite releases differ in how they write a number default in a text column (older ones keep the literal, "1e3"; newer ones write "1000.0"). The reader follows the newer way, so the answers are written out here.
  var WANT = ['1', '0', '9007199254740993', '-9223372036854775808', '7', '1000.0', '1.5', '1.0e+21', '10000000000000000.0', '1.0e-05', '-1.25e-07', '0.0001', 'a', '0.0'];
  r = await (await Q.open(new Uint8Array(fs.readFileSync(path.join(DIR, 'def.db'))))).read('t'); var gotDef = DEF.map(function (_, i) { return r.columns[i + 1].values[0]; }); ok('defaults of added text columns', JSON.stringify(gotDef) === JSON.stringify(WANT), JSON.stringify([gotDef, WANT, x]));
  // numbers and empty cells first, words only far down: the numbers of the first 65,536 rows came back empty (0.1.3)
  cp.execFileSync('python3', ['-c', "import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('create table t(v)');c.executemany('insert into t values(?)',((None if i%5==0 else 'n/a' if i==80001 else i,) for i in range(90000)));c.commit()", path.join(DIR, 'late.db')]);
  for (m of [{}, { plain: true }, { workers: 3, minBytes: 0, spawn: spawn }]) { r = await (await Q.open(new Uint8Array(fs.readFileSync(path.join(DIR, 'late.db'))))).read('t', m); x = 0; for (i = 0; i < 90000; i++) if (r.columns[0].get(i) !== (i % 5 === 0 ? null : i === 80001 ? 'n/a' : i) || r.columns[0].values[i] !== r.columns[0].get(i)) x++; ok('words far down a number column', r.count === 90000 && !x, x + ' rows wrong'); }
  // several tables read at the same time: each has to come out as it does alone (0.1.3 mixed them)
  var seen = function (r) { return r.count + JSON.stringify(r.columns.map(function (c) { return Array.from(c.values); })); }, src = [b, new Uint8Array(fs.readFileSync(path.join(DIR, 't512.db'))), big], each = [];
  for (x of src) { db = await Q.open(x); for (t of db.tables) each.push([x, t.name, seen(await db.read(t.name))]); }
  for (m of modes) { x = 0; for (i = 0; i < 2; i++) { var dbs = new Map(); for (t of src) dbs.set(t, await Q.open(m[0] === 'blob' ? new Blob([t]) : t)); (await Promise.all(each.map(function (e) { return dbs.get(e[0]).read(e[1], m[1]).then(seen, String); }))).forEach(function (s, k) { if (s !== each[k][2]) x++; }); } ok('all tables of three files at the same time, ' + m[0], !x, x + ' of ' + each.length * 2 + ' differ'); }
  Q.closeHelpers();
  // a helper that dies: the page reads the table itself
  db = await Q.open(b); r = await db.read('mix', { workers: 2, minBytes: 0, spawn: function () { var h = { postMessage: function () { setTimeout(function () { h.onerror({}); }, 1); }, terminate: function () {} }; return h; } }); ok('dead helpers', r.workers === 0 && !diff(r, want.mix)); Q.closeHelpers();
  ok('no character above U+00FF', !/[^\x00-\xff]/.test(fs.readFileSync(path.join(__dirname, '..', 'sqlite-open.js'), 'utf8')));
  console.log('sqlite-open ' + Q.version + ': ' + pass + ' checks passed' + (fail ? ', ' + fail + ' FAILED' : '')); process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL', e); process.exit(1); });
