#!/usr/bin/env node
// save-kit createLarge() checks and speed. Copyright (c) 2026 LFC Foundry. MIT License.
// In each real browser: correctness checks (round trip, refused broken numbers, damaged slot falls back to the backup, newest-save-wins, lock, other-tab message,
// prototype keys scrubbed), then, with LIBS=/folder/with/node_modules (holding idb-keyval 6.x and localforage 1.10), a speed table for saves of about 1, 5 and 20 MB against
// idb-keyval and localForage (microseconds shown as milliseconds, smaller is better, median of rounds). Run one browser at a time:
//   CHROMIUM=/path/to/chrome node tests/save-kit-large-browser.js   (FIREFOX=... for Firefox, WEBKIT=1 for WebKitGTK; needs puppeteer-core for the first two)
// Exit 2 (skipped) when nothing can run.
'use strict';
const path = require('path'), fs = require('fs');
const pp = (() => { try { return require('puppeteer-core'); } catch (e) { return null; } })();
const wd = require('./webkit-shim.js');
const root = path.resolve(__dirname, '..') + '/';
const exes = [['chromium', process.env.CHROMIUM], ['firefox', process.env.FIREFOX], ['webkit', process.env.WEBKIT]].filter(x => x[1] && (pp || x[0] === 'webkit'));
if (!exes.length) { console.log('skipped: needs CHROMIUM, FIREFOX (with puppeteer-core) or WEBKIT=1'); process.exit(2); }
const SRC = fs.readFileSync(root + (process.env.SRC || 'modules/save-kit/save-kit.js'), 'utf8');
const LIBS = process.env.LIBS ? { idb: fs.readFileSync(process.env.LIBS + '/idb-keyval/dist/umd.js', 'utf8'), lf: fs.readFileSync(process.env.LIBS + '/localforage/dist/localforage.min.js', 'utf8') } : null;
const ONLY = process.env.ONLY || '';   // e.g. ONLY=ours times just those operations (names containing the text)
const SIZES = (process.env.SIZES || '1,5,20').split(',').map(Number), ROUNDS = +(process.env.ROUNDS || 7);

async function battery(src) {
  var M = (function () { var m = { exports: {} }; new Function('module', src)(m); return m.exports; })(), out = {}, n = 0;
  var id = function () { return 'sk-t-' + Date.now() + '-' + (n++); };
  var schema = { gold: 'num', name: 'str:20', items: { type: 'counts', maxKeys: 2000 }, world: { type: 'raw' } };
  var defaults = { gold: 0, name: '', items: {}, world: [] };
  var mk = function (o) { return M.createLarge(Object.assign({ name: id(), schema: schema, defaults: defaults }, o || {})); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var world = []; for (var i = 0; i < 3000; i++) world.push({ x: i, y: i * 2, t: 'tile' + (i % 7), on: i % 3 === 0 });
  var items = {}; for (i = 0; i < 300; i++) items['item ' + i] = i + 1;
  var st = function () { return { gold: 1234, name: 'Pip', items: JSON.parse(JSON.stringify(items)), world: JSON.parse(JSON.stringify(world)) }; };
  var check = function (k, v) { out[k] = String(v); };
  var same = function (a, b) { return JSON.stringify(Object.assign({}, a, { items: Object.assign({}, a.items), seen: 0 })) === JSON.stringify(Object.assign({}, b, { items: Object.assign({}, b.items), seen: 0 })); };
  var raw = function (name, slot, fn) {   // edit a stored record directly
    return new Promise(function (ok) {
      var rq = indexedDB.open(name, 1);
      rq.onsuccess = function () { var d = rq.result, t = d.transaction('slots', 'readwrite'), s = t.objectStore('slots'), g = s.get(slot); g.onsuccess = function () { fn(g.result, s, slot); }; t.oncomplete = function () { d.close(); ok(); }; };
    });
  };
  var a, r, s;
  // 1 round trip
  a = mk(); s = st(); r = await a.save(s); check('save returns true', r === true);
  var got = await a.load(); check('round trip is the same save', got && got.gold === 1234 && got.name === 'Pip' && got.items['item 7'] === 8 && got.world.length === 3000 && JSON.stringify(got.world) === JSON.stringify(world));
  // 2 refused broken number
  var bad = st(); bad.gold = NaN; check('NaN save refused', (await a.save(bad)) === false);
  bad = st(); bad.items['item 1'] = -5; check('negative count refused', (await a.save(bad)) === false);
  got = await a.load(); check('refused save left the good one', got && got.gold === 1234);
  // 3 damaged main falls back to the backup
  var nm = id(); a = mk({ name: nm }); await a.save(st()); await a.close();
  await raw(nm, 'main', function (rec, store, slot) { rec.t = 'x' + rec.t.slice(1); store.put(rec, slot); });
  a = mk({ name: nm }); got = await a.load(); check('broken JSON in main: the backup is used', got && got.gold === 1234 && got.world.length === 3000);
  await a.close();
  a = mk({ name: nm }); await a.save(st()); await a.close();
  await raw(nm, 'main', function (rec, store, slot) { rec.t = rec.t.slice(0, -5); store.put(rec, slot); });
  a = mk({ name: nm }); got = await a.load(); check('cut-off main text (length differs): the backup is used', got && got.gold === 1234); await a.close();
  await raw(nm, 'backup', function (rec, store, slot) { rec.n = rec.n + 1; store.put(rec, slot); });
  a = mk({ name: nm }); check('both slots damaged: null', (await a.load()) === null); await a.close();
  // 4 newest save wins, every caller is told
  a = mk(); var ps = []; for (i = 0; i < 40; i++) { s = st(); s.gold = i; ps.push(a.save(s)); }
  r = await Promise.all(ps); check('40 quick saves: all resolve true', r.every(function (x) { return x === true; }));
  got = await a.load(); check('40 quick saves: the last one is stored', got && got.gold === 39);
  // 5 clear
  check('clear works', (await a.clear()) === true && (await a.load()) === null);
  // 6 missing: nothing stored
  check('nothing stored loads null', (await mk().load()) === null);
  // 6b the storage cannot be opened or read (since 2.7.0): the app is told, and the good save and its backup stay
  var dump = function (name) { return new Promise(function (ok) { var q = indexedDB.open(name, 1); q.onsuccess = function () { var d = q.result, o = d.transaction('slots').objectStore('slots'), g = o.getAll(); g.onsuccess = function () { d.close(); ok(JSON.stringify(g.result)); }; }; }); };
  var noOpen = { n: 0, open: function (x, v) { if (this.n-- > 0) { var q = {}; setTimeout(function () { q.onerror({}); }, 1); return q; } return indexedDB.open(x, v); } };
  var realGet = IDBObjectStore.prototype.get, failGet = function (keys, thrown) { IDBObjectStore.prototype.get = function (k) { if (keys.indexOf(k) < 0) return realGet.call(this, k); if (thrown) throw new Error('cannot read'); var q = {}; setTimeout(function () { q.onerror({}); }, 1); return q; }; };
  var fresh = function () { var z = st(); z.gold = 1; return z; }, kept;
  nm = id(); a = mk({ name: nm }); await a.save(st()); check('read worked: readFailed is false', (await a.load()) && a.readFailed() === false); await a.close(); kept = await dump(nm);
  noOpen.n = 1; a = mk({ name: nm, indexedDB: noOpen }); got = await a.load(); check('open fails: null and readFailed', got === null && a.readFailed() === true);
  check('open fails: the next saves write nothing', (await a.save(fresh())) === false && (await a.save(fresh(), true)) === false && (await dump(nm)) === kept);
  got = await a.load(); check('open works again: the good save is back', got && got.gold === 1234 && a.readFailed() === false); check('open works again: saving works', (await a.save(st())) === true); await a.close(); kept = await dump(nm);
  for (var th = 0; th < 2; th++) {
    failGet(['main', 'backup'], th); a = mk({ name: nm, skipUnchangedMs: th ? 60000 : 0 }); got = await a.load(); r = await a.save(fresh()); var r9 = await a.save(fresh()); IDBObjectStore.prototype.get = realGet;
    check('read fails (' + (th ? 'throws' : 'error') + '): null, readFailed, nothing written', got === null && a.readFailed() === true && r === false && r9 === false && (await a.save(fresh())) === false && (await dump(nm)) === kept);
    got = await a.load(); check('read works again (' + th + ')', got && got.gold === 1234 && a.readFailed() === false); await a.close();
  }
  failGet(['main'], 0); a = mk({ name: nm }); got = await a.load(); IDBObjectStore.prototype.get = realGet;
  check('only main unreadable: the backup is given, readFailed, both slots stay', got && got.gold === 1234 && a.readFailed() === true && (await a.save(fresh())) === false && (await dump(nm)) === kept);
  a.startOver(); check('startOver: saving works again', a.readFailed() === false && (await a.save(fresh())) === true && (await a.load()).gold === 1); await a.close();
  noOpen.n = 1; a = mk({ indexedDB: noOpen }); got = await a.load(); check('open fails with nothing stored: the first save is written', got === null && a.readFailed() === true && (await a.save(st())) === true && a.readFailed() === false && (await a.load()).gold === 1234); await a.close();
  nm = id(); a = mk({ name: nm }); s = st(); s.world = []; for (i = 0; i < 110000; i++) s.world.push({ x: i }); await a.save(s); failGet(['main#1', 'backup#1'], 0); got = await a.load(); r = await a.save(fresh()); IDBObjectStore.prototype.get = realGet;
  check('a piece cannot be read: null, readFailed, nothing written', got === null && a.readFailed() === true && r === false && (await a.load()).world.length === 110000);
  // load() and save() at the same moment (a person taps Try again while the app's own timer saves)
  nm = id(); a = mk({ name: nm }); await a.save(st()); await a.close(); kept = await dump(nm);
  for (var or = 0; or < 4; or++) {
    a = mk({ name: nm, indexedDB: noOpen }); if (or < 2) { noOpen.n = 1; await a.load(); } else failGet(['main', 'backup'], 0);
    var two = or % 2 ? [a.save(fresh()), a.load()] : [a.load(), a.save(fresh())]; two = await Promise.all(two); IDBObjectStore.prototype.get = realGet;
    check((or < 2 ? 'after a failed load' : 'first load failing') + ', ' + (or % 2 ? 'save and load' : 'load and save') + ' together: the good save stays', two[or % 2 ? 0 : 1] === false && (await dump(nm)) === kept);
    got = await a.load(); check('then a load and a save work (' + or + ')', got && got.gold === 1234 && (await a.save(got)) === true); await a.close(); kept = await dump(nm);
  }
  a = mk({ name: nm }); two = await Promise.all([a.load(), a.save(st())]); check('a good load and a save together: both work', two[0] && two[1] === true); await a.close();
  noOpen.n = 1; a = mk({ indexedDB: noOpen }); await a.load(); s = st(); s.gold = 8; two = await Promise.all([a.save(fresh()), a.save(s)]); check('nothing stored, two saves at once: the last one is kept', two[0] && two[1] && (await a.load()).gold === 8); await a.close();
  noOpen.n = 1; a = mk({ name: nm, indexedDB: noOpen }); await a.load(); r = a.save(fresh()); a.startOver(); check('startOver while a save waits: it is written', (await r) === true); noOpen.n = 0; await a.close();
  // a playing page that cannot read what another tab stored goes on saving; its listener is not told "no save"
  nm = id(); a = mk({ name: nm }); b = mk({ name: nm }); await a.save(st()); await a.load(); var told = []; a.onOtherTab(function (x) { told.push(x); }); failGet(['main', 'backup'], 0); await b.save(fresh()); await wait(150); IDBObjectStore.prototype.get = realGet;
  check('other tab read fails: not told, still saving', told.length === 0 && a.readFailed() === false && (await a.save(st())) === true); await b.save(fresh()); for (i = 0; i < 40 && !told.length; i++) await wait(25); check('other tab read works again: told', told.length > 0 && told[0].gold === 1); await a.close(); await b.close();
  a = mk(); a.close(); check('no storage at all: null and readFailed', (a = mk({ indexedDB: null }), (await a.load()) === null && a.readFailed() === true && (await a.save(st())) === false));
  // 6c lastLoad() (since 2.8.0)
  nm = id(); a = mk({ name: nm }); check('lastLoad before any load', JSON.stringify(a.lastLoad()) === '{"from":null,"damaged":false,"savedAt":0}'); await a.load(); check('lastLoad: nothing stored', a.lastLoad().from === null && a.lastLoad().damaged === false);
  await a.save(st()); await a.load(); check('lastLoad: main', a.lastLoad().from === 'main' && a.lastLoad().damaged === false && Date.now() - a.lastLoad().savedAt < 60000); await a.close();
  await raw(nm, 'main', function (rec, store, slot) { rec.n += 1; store.put(rec, slot); }); a = mk({ name: nm }); got = await a.load(); check('lastLoad: a damaged main save, the backup used', got && a.lastLoad().from === 'backup' && a.lastLoad().damaged === true && a.lastLoad().savedAt > 0); await a.close();
  // 7 prototype keys are scrubbed
  a = mk(); s = st(); s.world = JSON.parse('{"a":{"__proto__":{"polluted":1}},"b":2}'); await a.save(s);
  got = await a.load(); check('__proto__ key in a raw field is dropped', got && got.world && got.world.b === 2 && !Object.prototype.hasOwnProperty.call(got.world.a, '__proto__') && ({}).polluted === undefined);
  // 8 backup refresh follows backupEveryMs
  nm = id(); a = mk({ name: nm, backupEveryMs: 1e9 }); s = st(); s.gold = 1; await a.save(s); s = st(); s.gold = 2; await a.save(s); await a.close();
  await raw(nm, 'main', function (rec, store, slot) { rec.n += 1; store.put(rec, slot); });
  a = mk({ name: nm }); got = await a.load(); check('backup written once with backupEveryMs far away (older gold 1)', got && got.gold === 1); await a.close();
  // 9 lock
  nm = id(); a = mk({ name: nm, lock: true }); var b = mk({ name: nm, lock: true }); var lost = 0; a.onLost(function () { lost++; });
  check('lock: first tab saves', (await a.save(st())) === true);
  check('lock: second tab refused', (await b.save(st())) === false);
  check('lock: steal succeeds', (await b.claim(true)) === true);
  await wait(30); check('lock: the old holder is told', lost === 1);
  check('lock: new holder saves', (await b.save(st())) === true); check('lock: old holder refused', (await a.save(st())) === false);
  // 10 other tab message
  nm = id(); a = mk({ name: nm }); b = mk({ name: nm }); var heard = null; a.onOtherTab(function (x) { heard = x; });
  await a.load(); s = st(); s.gold = 77; await b.save(s); for (i = 0; i < 40 && !heard; i++) await wait(25);
  check('other tab save is heard', heard && heard.gold === 77); check('own save is not echoed', await (async function () { var c = 0; b.onOtherTab(function () { c++; }); s = st(); s.gold = 5; await b.save(s); await wait(100); return c === 0; })());
  // 11 skipUnchangedMs
  nm = id(); a = mk({ name: nm, skipUnchangedMs: 60000 }); s = st();
  await a.save(s); var wrote = 0; var origPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { wrote++; return origPut.apply(this, arguments); };
  var r1 = await a.save(st()); var r2 = await a.save(st(), true); s = st(); s.gold = 9; var r3 = await a.save(s); IDBObjectStore.prototype.put = origPut;
  check('skipUnchanged: unchanged save resolves true without a write, forced and changed saves write', r1 === true && r2 === true && r3 === true && wrote === 2);
  got = await a.load(); check('skipUnchanged: the stored save loads with its stamp', got && got.gold === 9);
  // 13 a big array field is stored in pieces (head + 'main#i'), read side by side
  var bigW = function (n) { var w = []; for (var q = 0; q < n; q++) w.push({ x: q, t: 'a' + (q % 5) }); return w; };
  var bigSt = function (n, g) { var z = st(); z.world = bigW(n); z.gold = g || 1234; return z; };
  nm = id(); a = mk({ name: nm }); r = await a.save(bigSt(130000)); got = await a.load();
  check('chunked: 130,000 entries round trip', r === true && got && got.world.length === 130000 && got.world[129999].x === 129999 && got.world[70000].t === 'a0' && got.gold === 1234 && got.items['item 7'] === 8);
  var keys = await new Promise(function (ok) { var q = indexedDB.open(nm, 1); q.onsuccess = function () { var d = q.result, g = d.transaction('slots').objectStore('slots').getAllKeys(); g.onsuccess = function () { d.close(); ok(g.result.slice().sort().join(',')); }; }; });
  check('chunked: 4 pieces beside main and backup', keys === 'backup,backup#0,backup#1,backup#2,backup#3,main,main#0,main#1,main#2,main#3');
  await a.close();
  await raw(nm, 'main#2', function (rec, store, slot) { rec.t = rec.t.slice(0, -1); store.put(rec, slot); });
  a = mk({ name: nm }); got = await a.load(); check('chunked: a cut piece in main, the backup is used', got && got.world.length === 130000); await a.close();
  await raw(nm, 'main#1', function (rec, store, slot) { rec.g = 'other'; store.put(rec, slot); });
  a = mk({ name: nm }); got = await a.load(); check('chunked: a piece from another save, the backup is used', got && got.world.length === 130000); await a.close();
  await raw(nm, 'backup#3', function (rec, store, slot) { store.delete(slot); });
  a = mk({ name: nm }); check('chunked: both slots broken, null', (await a.load()) === null);
  r = await a.save(bigSt(110000, 5)); got = await a.load(); check('chunked: a smaller save over a bigger one', r === true && got && got.world.length === 110000 && got.gold === 5);
  keys = await new Promise(function (ok) { var q = indexedDB.open(nm, 1); q.onsuccess = function () { var d = q.result, g = d.transaction('slots').objectStore('slots').getAllKeys(); g.onsuccess = function () { d.close(); ok(g.result.slice().sort().join(',')); }; }; });
  check('chunked: leftover pieces removed', keys === 'backup,backup#0,backup#1,backup#2,main,main#0,main#1,main#2');
  r = await a.save(st()); got = await a.load(); keys = await new Promise(function (ok) { var q = indexedDB.open(nm, 1); q.onsuccess = function () { var d = q.result, g = d.transaction('slots').objectStore('slots').getAllKeys(); g.onsuccess = function () { d.close(); ok(g.result.slice().sort().join(',')); }; }; });
  check('chunked: then a small save drops every piece', r === true && got && got.world.length === 3000 && keys === 'backup,backup#0,backup#1,backup#2,main');
  nm = id(); a = mk({ name: nm }); await a.save(bigSt(110000)); check('chunked: clear removes the pieces', (await a.clear()) === true && (await a.load()) === null);
  keys = await new Promise(function (ok) { var q = indexedDB.open(nm, 1); q.onsuccess = function () { var d = q.result, g = d.transaction('slots').objectStore('slots').getAllKeys(); g.onsuccess = function () { d.close(); ok(g.result.length); }; }; });
  check('chunked: nothing left after clear', keys === 0);
  nm = id(); a = mk({ name: nm }); s = bigSt(110000); s.world[5] = JSON.parse('{"__proto__":{"polluted":1}}'); await a.save(s);
  got = await a.load(); check('chunked: __proto__ key in a piece is dropped', got && got.world.length === 110000 && ({}).polluted === undefined && !Object.prototype.hasOwnProperty.call(got.world[5], '__proto__'));
  // an old single-text save still loads
  nm = id(); a = mk({ name: nm }); s = bigSt(70000); var old = JSON.stringify(Object.assign({}, s, { seen: 1 }));
  await new Promise(function (ok) { var q = indexedDB.open(nm, 1); q.onupgradeneeded = function () { q.result.createObjectStore('slots'); }; q.onsuccess = function () { var d = q.result, t = d.transaction('slots', 'readwrite'); t.objectStore('slots').put({ t: old, n: old.length }, 'main'); t.oncomplete = function () { d.close(); ok(); }; }; });
  got = await a.load(); check('chunked: an old one-text save still loads', got && got.world.length === 70000 && got.gold === 1234);
  // 14 columns: a list of 10,000+ same-shape records is stored as { k: names, c: columns } and built back the same; every browser reads it
  var putRec = function (name, rec) { return new Promise(function (ok) { var q = indexedDB.open(name, 1); q.onupgradeneeded = function () { q.result.createObjectStore('slots'); }; q.onsuccess = function () { var d = q.result, t = d.transaction('slots', 'readwrite'); t.objectStore('slots').put(rec, 'main'); t.oncomplete = function () { d.close(); ok(); }; }; }); };
  var getRec = function (name, slot) { return new Promise(function (ok) { var q = indexedDB.open(name, 1); q.onsuccess = function () { var d = q.result, g = d.transaction('slots').objectStore('slots').get(slot); g.onsuccess = function () { d.close(); ok(g.result); }; }; }); };
  nm = id(); a = mk({ name: nm }); s = st(); s.world = []; for (i = 0; i < 20000; i++) s.world.push({ x: i, t: 'a"\u00e9' + (i % 5), on: i % 3 === 0 ? null : i % 2 === 0 });
  var want = JSON.stringify(s.world); await a.save(s); got = await a.load(); r = await getRec(nm, 'main');
  check('columns: 20,000 same-shape records round trip', got && JSON.stringify(got.world) === want && got.gold === 1234 && got.items['item 7'] === 8);
  check('columns: stored as columns', !!(r.q && r.q.f === 1 && r.t.indexOf('world') < 0));
  s.world[777] = { x: 1, t: 'a', on: true, extra: 1 }; await a.save(s); got = await a.load(); r = await getRec(nm, 'main');
  check('columns: one record of another shape keeps rows', !r.q && got && got.world[777].extra === 1 && got.world.length === 20000);
  var colT = '{"k":["x","t"],"c":[[1,2,3],["a","b","c"]]}', headT = '{"gold":5,"name":"C","items":{},"world":[]}';
  nm = id(); await putRec(nm, { t: headT, n: headT.length, c: { f: 'world', k: 1, m: 3, g: 'g1' }, q: { t: colT, n: colT.length, g: 'g1', i: 0, f: 1 } });
  a = mk({ name: nm }); got = await a.load(); await a.close();
  check('columns: every browser reads a columns save', got && got.gold === 5 && JSON.stringify(got.world) === '[{"x":1,"t":"a"},{"x":2,"t":"b"},{"x":3,"t":"c"}]');
  colT = '{"k":["x","x"],"c":[[1,2,3],[4,5,6]]}'; nm = id(); await putRec(nm, { t: headT, n: headT.length, c: { f: 'world', k: 1, m: 3, g: 'g1' }, q: { t: colT, n: colT.length, g: 'g1', i: 0, f: 1 } });
  a = mk({ name: nm }); check('columns: a repeated name is refused', (await a.load()) === null); await a.close();
  colT = '{"k":["x","t"],"c":[[1,2,3],["a","b"]]}'; nm = id(); await putRec(nm, { t: headT, n: headT.length, c: { f: 'world', k: 1, m: 3, g: 'g1' }, q: { t: colT, n: colT.length, g: 'g1', i: 0, f: 1 } });
  a = mk({ name: nm }); check('columns: a short column is refused', (await a.load()) === null); await a.close();
  // 12 no IndexedDB: everything quietly false/null
  var none = mk({ indexedDB: null }); check('no IndexedDB: save false, load null', (await none.save(st())) === false && (await none.load()) === null);
  return out;
}

async function bench(src, libs, sizes, rounds, only) {
  var M = (function () { var m = { exports: {} }; new Function('module', src)(m); return m.exports; })();
  var idbk = (function () { var m = { exports: {} }; new Function('module', 'exports', libs.idb)(m, m.exports); return m.exports; })();
  var lf = (function () { var m = { exports: {} }; new Function('module', 'exports', libs.lf)(m, m.exports); return m.exports; })();
  lf.config({ name: 'lf-bench' });
  var schema = { gold: 'num', name: 'str:20', items: { type: 'counts', maxKeys: 5000 }, world: { type: 'raw' } }, defaults = { gold: 0, name: '', items: {}, world: [] };
  var ours = M.createLarge({ name: 'ours-' + Date.now(), schema: schema, defaults: defaults, backupEveryMs: 60000 });
  var oursB = M.createLarge({ name: 'oursB-' + Date.now(), schema: schema, defaults: defaults, backupEveryMs: 0 });
  var oursS = M.createLarge({ name: 'oursS-' + Date.now(), schema: schema, defaults: defaults, skipUnchangedMs: 60000 });
  var customStore = idbk.createStore('idbk-bench-' + Date.now(), 'kv');
  function state(mb) {   // world tiles ~55 bytes of JSON each
    var n = Math.round(mb * 1e6 / 55), world = [], i, items = {};
    for (i = 0; i < n; i++) world.push({ x: i, y: i * 2, t: 'tile' + (i % 7), on: i % 3 === 0 });
    for (i = 0; i < 2000; i++) items['item ' + i] = i % 50 + 1;
    return { gold: 1234, name: 'Pip', items: items, world: world };
  }
  var med = function (a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };
  var res = {};
  async function timed(fn) { var t = performance.now(); await fn(); return performance.now() - t; }
  for (var z = 0; z < sizes.length; z++) {
    var s = state(sizes[z]), kb = Math.round(JSON.stringify(s).length / 1024), ts = {}, k, r;
    var ops = {
      'ours save': function () { return ours.save(s); }, 'ours save (backup every time)': function () { return oursB.save(s); }, 'ours save (skipUnchangedMs, same state)': function () { return oursS.save(s); },
      'idb-keyval set': function () { return idbk.set('k', s, customStore); }, 'localForage setItem': function () { return lf.setItem('k', s); }
    };
    var lops = {
      'ours load': function () { return ours.load(); }, 'ours load (backup every time)': function () { return oursB.load(); }, 'ours load (skipUnchangedMs)': function () { return oursS.load(); },
      'idb-keyval get': function () { return idbk.get('k', customStore); }, 'localForage getItem': function () { return lf.getItem('k'); }
    };
    // Each library runs its own block of rounds (so one library's leftover garbage does not land on the next one), blocks run forward and then in reverse, round 0 of each block is a warm-up.
    var groups = [['ours save', 'ours load'], ['ours save (backup every time)', 'ours load (backup every time)'], ['ours save (skipUnchangedMs, same state)', 'ours load (skipUnchangedMs)'], ['idb-keyval set', 'idb-keyval get'], ['localForage setItem', 'localForage getItem']];
    if (only) groups = groups.filter(function (g) { return g[0].indexOf(only) >= 0; });
    for (var pass = 0; pass < 2; pass++) {
      var gs = pass ? groups.slice().reverse() : groups;
      for (var gi = 0; gi < gs.length; gi++) for (r = 0; r <= rounds; r++) {
        var d = await timed(ops[gs[gi][0]]); if (r > 0) (ts[gs[gi][0]] = ts[gs[gi][0]] || []).push(d);
        d = await timed(lops[gs[gi][1]]); if (r > 0) (ts[gs[gi][1]] = ts[gs[gi][1]] || []).push(d);
      }
    }
    for (k in ts) res[sizes[z] + ' MB (' + kb + ' KB of text) ' + k] = Math.round(med(ts[k]) * 10) / 10;
  }
  return res;
}

(async () => {
  let fails = 0;
  const srv = require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>save-kit large</title>'); });   // IndexedDB needs a real origin, not about:blank
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  for (const [kind, exe] of exes) {
    const b = kind === 'webkit' ? await wd.launch('webkitgtk') : kind === 'firefox' ? await pp.launch({ browser: 'firefox', executablePath: exe, headless: true, protocol: 'webDriverBiDi' })
      : await pp.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    console.log('Browser: ' + await b.version());
    const p = await b.newPage(); const errs = []; p.on && p.on('pageerror', e => errs.push(String(e && e.message || e)));
    await p.goto(url);
    const got = process.env.NOCHECKS ? {} : await p.evaluate(battery, SRC);   // NOCHECKS=1: speed table only
    const badk = Object.keys(got).filter(k => got[k] !== 'true');
    if (badk.length || errs.length) { fails++; console.log('  FAIL: ' + (badk.join('; ') || 'nothing differs') + (errs.length ? '; page error: ' + errs[0] : '')); }
    else console.log('  ok   ' + Object.keys(got).length + ' large-save checks');
    if (LIBS && !process.env.NOBENCH) {
      const t = Date.now(), res = await p.evaluate(bench, SRC, LIBS, SIZES, ROUNDS, ONLY);
      console.log('  speed (ms for the whole call, median of ' + 2 * ROUNDS + ' (two passes), smaller is better), ' + Math.round((Date.now() - t) / 1000) + ' s:');
      for (const k of Object.keys(res)) console.log('    ' + k.padEnd(70) + res[k]);
    }
    if (p.close) await p.close();
    await b.close();
  }
  console.log(fails ? fails + ' FAILED' : 'all large-save checks passed');
  srv.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('could not run: ' + (e && e.stack || e)); process.exit(1); });
