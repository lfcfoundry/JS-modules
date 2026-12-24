#!/usr/bin/env node
// Copyright (c) 2026 LFC Foundry. MIT License.
// Helpers that cannot start: one, some or all of a page's helpers get a browser that refuses to start WebAssembly (what Chromium does when a tab has used up its WebAssembly memories).
// Every call must still finish, with the same answer or the same bytes as with healthy helpers. A call that has not finished after WAIT ms counts as "waits forever".
// Run: node tests/helper-start-fails-browser.js <chromium|firefox|webkit>     Env: LFCPACK (another build of lfc-pack.js to test), ONLY (part of a name), WAIT (default 15000)
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js'), M = path.resolve(__dirname, '../modules') + '/';
const rd = (f) => fs.readFileSync(f, 'utf8'), WAIT = +(process.env.WAIT || 15000), ONLY = process.env.ONLY || '';
const files = { '/lp.js': process.env.LFCPACK ? rd(process.env.LFCPACK) : rd(M + 'lfc-pack/lfc-pack.js'), '/tc.js': rd(M + 'text-columns/text-columns.js'), '/jo.js': rd(M + 'json-open/json-open.js'), '/so.js': rd(M + 'sqlite-open/sqlite-open.js'), '/po.js': rd(M + 'parquet-open/parquet-open.js'), '/zo.js': rd(M + 'zip-open/zip-open.js'), '/same.js': rd(M + 'parquet-open/test/same.js'), '/pq.json': require('zlib').gunzipSync(fs.readFileSync(M + 'parquet-open/test/files.json.gz')).toString() };
const made = path.join(require('os').tmpdir(), 'helper-start-' + process.pid);   // a small database and a zip, made with Python's own sqlite3 and zipfile
require('child_process').execFileSync('python3', ['-c', `
import sqlite3, zipfile, sys, os
p = sys.argv[1]; c = sqlite3.connect(p + '.db'); c.execute('create table t(id integer primary key, name text, x real)')
c.executemany('insert into t values(?,?,?)', ((i, 'name ' + str(i % 977), i * 1.25) for i in range(60000))); c.commit(); c.close()
z = zipfile.ZipFile(p + '.zip', 'w', zipfile.ZIP_DEFLATED)
for k in range(8): z.writestr('f%d.csv' % k, 'a,b\\n' + ''.join('%d,row %d of %d\\n' % (i, i * 7, k) for i in range(30000)))
z.close()`, made]);
files['/db.txt'] = fs.readFileSync(made + '.db').toString('base64'); files['/zip.txt'] = fs.readFileSync(made + '.zip').toString('base64'); fs.unlinkSync(made + '.db'); fs.unlinkSync(made + '.zip');
// breaks: 0 = none, 1 = the first helper, 2 = every other helper, 3 = all; how: 'no' = the start is refused, 'js' = the helper's script stops with an error
const head = `<!doctype html><meta charset=utf-8><title>t</title><script>
(function () {
  var q = new URLSearchParams(location.search), breaks = +q.get('b'), n = 0, blobs = {}, C = URL.createObjectURL, W = window.Worker; window.HELPERS = 0; window.BROKEN = 0;
  var no = 'WebAssembly.instantiate=function(){return Promise.reject(new RangeError("WebAssembly.Memory(): could not allocate memory"))};WebAssembly.Instance=function(){throw new RangeError("WebAssembly.Memory(): could not allocate memory")};\\n';
  var late = 'var N=0,I0=WebAssembly.Instance,I1=WebAssembly.instantiate,E0=function(){return new RangeError("WebAssembly.Memory(): could not allocate memory")};WebAssembly.instantiate=function(a,b){return ++N>LATE?Promise.reject(E0()):I1.call(WebAssembly,a,b)};WebAssembly.Instance=function(a,b){if(++N>LATE)throw E0();return new I0(a,b)};\\n'.replace(/LATE/g, q.get('late'));
  if (q.get('late')) no = late;
  window.HOLD = []; window.FILL = function (room) { var a = []; try { while (a.length < 2000) a.push(new WebAssembly.Memory({ initial: 1 })); } catch (e) { /* full */ } if (a.length >= 990) return -1; window.LEFT = a.length; window.HOLD = a; return a.length; };
  URL.createObjectURL = function (b) { var u = C.call(URL, b); if (b instanceof Blob) blobs[u] = b; return u; };
  window.Worker = function (u) {
    var k = n++, bad = breaks === 3 || (breaks === 1 && k === 0) || (breaks === 2 && k % 2 === 0); window.HELPERS++; if (!bad) return new W(u); window.BROKEN++;
    return new W(C.call(URL, new Blob([q.get('how') === 'js' ? 'throw new Error("no start");' : no, blobs[u]], { type: 'text/javascript' })));
  };
})();
</script>`;
async function lfcPack() {
  const J = window.LfcPack, out = {}; await J.init();
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const rows = []; for (let i = 0; i < 60000; i++) rows.push({ id: i, name: 'n' + (i % 977), v: i * 1.5, t: i % 2 ? 'a' : 'b' });
  const data = new TextEncoder().encode(rows.map((r) => JSON.stringify(r)).join('\n') + '\n'), o = { blockBytes: 300000, workers: 4 }, want = J.pack(data, { blockBytes: 300000 });
  const same = (b) => eq(b, want) ? 'ok' : 'DIFFERENT BYTES';
  out['packParallel, first call'] = async () => same(await J.packParallel(data, o));
  out['packParallel, second call'] = async () => same(await J.packParallel(data, o));
  out['packParallel, 3 at once'] = async () => (await Promise.all([1, 2, 3].map(() => J.packParallel(data, o)))).map(same).join() === 'ok,ok,ok' ? 'ok' : 'DIFFERENT BYTES';
  out['packParallel, a Blob'] = async () => same(await J.packParallel(new Blob([data]), o));
  out['packParallel, layout picked by trying'] = async () => eq(await J.packParallel(data, { blockBytes: 300000, workers: 4, paths: 'auto' }), J.pack(data, { blockBytes: 300000, paths: 'auto' })) ? 'ok' : 'DIFFERENT BYTES';
  out['packParallelStream'] = async () => { const s = J.packParallelStream(o); for (let i = 0; i < data.length; i += 200000) s.push(data.slice(i, i + 200000)); return same(await s.finish()); };
  out['warmPack, then packParallel'] = async () => { await J.warmPack(4); return same(await J.packParallel(data, o)); };
  out['packRowsParallel, twice'] = async () => { const big = []; for (let i = 0; i < 200000; i++) big.push({ id: i, a: i * 1.25, b: (i * 7919) % 100003, c: 'label number ' + (i % 5000), d: 'some longer text to fill the blocks of this table ' + (i * 31 % 9973) }); const w = J.packRows(big, { blockBytes: 2000000 });
    for (let k = 0; k < 3; k++) { if (!eq(await J.packRowsParallel(big, { blockBytes: 2000000, workers: 3 }), w)) return 'DIFFERENT BYTES'; await new Promise((f) => setTimeout(f, 300)); } return 'ok'; };
  const file = J.packRows(rows, { blockBytes: 200000 }), plain = (c) => JSON.stringify(['id', 'name', 'v', 't'].map((k) => Array.from(c[k]))), cols = JSON.stringify(['id', 'name', 'v', 't'].map((k) => rows.map((r) => r[k]))), rw = JSON.stringify(J.unpackRows(file));
  out['unpackColumnsParallel, 3 times'] = async () => { for (let k = 0; k < 3; k++) { if (plain(await J.unpackColumnsParallel(file, { workers: 3 })) !== cols) return 'DIFFERENT ANSWER'; await new Promise((f) => setTimeout(f, 200)); } return 'ok'; };
  out['unpackRowsParallel, 3 times'] = async () => { for (let k = 0; k < 3; k++) { if (JSON.stringify(await J.unpackRowsParallel(file, { workers: 3 })) !== rw) return 'DIFFERENT ANSWER'; await new Promise((f) => setTimeout(f, 200)); } return 'ok'; };
  out['pool().unpack, twice'] = async () => { const P = await J.pool({ workers: 3 }); for (let k = 0; k < 2; k++) if (JSON.stringify(await P.unpack(file, {})) !== rw) return 'DIFFERENT ANSWER'; const s = P.stats(); P.close(); return s.inflightJobs || s.queuedJobs || s.inflightBytes || s.queuedBytes || s.queuedCopyBytes ? 'COUNTS LEFT ' + JSON.stringify(s) : 'ok'; };
  return out;
}
async function lfcPack3() {
  const F = window.LfcPack.tables, out = {}; await window.LfcPack.init(); const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const n = 60000, t = { id: new Float64Array(n), price: new Float64Array(n), name: new Array(n), note: new Array(n), day: new Array(n) };
  for (let i = 0; i < n; i++) { t.id[i] = i; t.price[i] = (i * 7919 % 100000) / 100; t.name[i] = 'n' + i % 977; t.note[i] = 'note ' + (i * 31 % 50021) + ' of ' + i; t.day[i] = '2026-12-' + (10 + i % 20); }
  const want = F.pack(t), one = async (o) => eq(await F.packParallel(t, o), want) ? 'ok' : 'DIFFERENT BYTES';
  out['format 3 Save, first'] = () => one({ workers: 4 });
  out['format 3 Save, second'] = () => one({ workers: 4 });
  out['format 3 Save, 2 at once'] = async () => (await Promise.all([one({ workers: 4 }), one({ workers: 4 })])).join() === 'ok,ok' ? 'ok' : 'DIFFERENT BYTES';
  out['format 3 quick open Save'] = async () => 'sum ' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await F.packParallel(t, { workers: 4, quickOpen: true })))).join('');   // compared with the healthy run (helpers split big pieces for quick opening)
  out['format 3 warm, then Save'] = async () => { F.closePool(); await F.warm({ workers: 4 }); return one({ workers: 4 }); };
  return out;
}
async function textColumns() {
  const C = window.TextColumns, out = {}, L = ['id,name,note,x']; for (let i = 0; i < 90000; i++) L.push(i + ',n' + i % 977 + ',"note ' + i + (i % 5 ? '' : ', caf\u00e9') + '",' + i * 1.25);
  const u = new TextEncoder().encode(L.join('\n') + '\n'), key = (t) => JSON.stringify([t.names, t.count, t.columns.map((c) => Array.from(c.values))]), want = key(C.parse(u.slice())), o = { workers: 4, minBytes: 1000 };
  const same = (t) => key(t) === want ? 'ok' : 'DIFFERENT ANSWER';
  const gz = new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  out['parseParallel, bytes'] = async () => same(await C.parseParallel(u.slice(), o));
  out['parseParallel, a File'] = async () => same(await C.parseParallel(new Blob([u]), o));
  out['parseParallel, zipped'] = async () => same(await C.parseParallel(new Blob([gz]), o));
  return out;
}
async function jsonOpen() {
  const out = {}, a = []; for (let i = 0; i < 90000; i++) a.push({ id: i, name: 'n' + i % 977, note: 'caf\u00e9 ' + i, x: i * 1.25 });
  const u = new TextEncoder().encode(JSON.stringify(a)), gz = new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const same = (t) => { const c = t.columns, ok = t.count === a.length && c.length === 4 && ['id', 'name', 'note', 'x'].every((k) => { const v = c.find((q) => q.name === k).values; return a.every((r, i) => v[i] === r[k]); }); return ok ? 'ok' : 'DIFFERENT ANSWER'; };
  const o = { workers: 4, minBytes: 1000 }; out['read, a File'] = async () => same(await window.JsonOpen.open(new Blob([u]), o));
  out['read, bytes'] = async () => same(await window.JsonOpen.open(u.slice(), o));
  out['read, zipped'] = async () => same(await window.JsonOpen.open(new Blob([gz]), o));
  return out;
}
async function sqliteOpen() {
  const out = {}, u = Uint8Array.from(atob(await (await fetch('/db.txt')).text()), (c) => c.charCodeAt(0)), o = { workers: 4, minBytes: 1000 };
  const same = (t) => { const v = (k) => t.columns.find((c) => c.name === k).values, a = v('id'), b = v('name'), c = v('x'); let ok = t.count === 60000; for (let i = 0; ok && i < 60000; i++) ok = a[i] === i && b[i] === 'name ' + i % 977 && c[i] === i * 1.25; return ok ? 'ok' : 'DIFFERENT ANSWER'; };
  out['read, a File'] = async () => same(await (await SqliteOpen.open(new Blob([u]))).read('t', o));
  out['read, bytes'] = async () => same(await (await SqliteOpen.open(u.slice())).read('t', o));
  return out;
}
async function parquetOpen() {
  const out = {}, J = await (await fetch('/pq.json')).json(), o = { workers: 4, minBytes: 0, _cut: 3000 };
  for (const f of J.files) { if (f.name === 'brotli') continue; const u = Uint8Array.from(atob(f.file), (c) => c.charCodeAt(0));
    out[f.name + ', a File'] = async () => PqSame.check(await (await ParquetOpen.open(new Blob([u]))).read(o), J.table, f) || 'ok'; out[f.name + ', bytes'] = async () => PqSame.check(await (await ParquetOpen.open(u.slice())).read(o), J.table, f) || 'ok'; }
  return out;
}
async function zipOpen() {
  const out = {}, u = Uint8Array.from(atob(await (await fetch('/zip.txt')).text()), (c) => c.charCodeAt(0)), want = []; for (let k = 0; k < 8; k++) { let s = 'a,b\n'; for (let i = 0; i < 30000; i++) s += i + ',row ' + i * 7 + ' of ' + k + '\n'; want.push(s); }
  const one = async () => { const r = await ZipOpen.expandBlob(new Blob([u]), 'x.zip', { workers: 4, helperMinBytes: 1000 }); return r.files.length === 8 && r.files.every((f, i) => f.text === want[i]) ? 'ok' : 'FILES MISSING: ' + r.files.length + ' of 8, ' + r.notes.join('; ').slice(0, 90); };
  out['expandBlob, first'] = one; out['expandBlob, second'] = one; return out;
}
const SETS = [['lfc-pack', 'lp.js', lfcPack], ['lfc-pack', 'lp.js', lfcPack3], ['text-columns', 'tc.js', textColumns], ['json-open', 'jo.js', jsonOpen], ['sqlite-open', 'so.js', sqliteOpen], ['parquet-open', 'po.js', parquetOpen], ['zip-open', 'zo.js', zipOpen]];
T.main(async (b) => {
  for (const [, f] of SETS) files['/page-' + f + '.html'] = head + '<script src="/' + f + '"></script>' + (f === 'po.js' ? '<script src="/same.js"></script>' : '');
  const srv = await T.serve(files), t0 = Date.now(); let bad = 0, runs = 0; const sums = {};
  for (const [mod, f, work] of SETS) for (const how of ['no', 'js'].concat((process.env.LATE || '1 2 3 4 5 6 7 8').split(' ').map((x) => 'late' + x))) for (const k of how === 'no' ? [0, 1, 2, 3] : [3]) {
    if (ONLY && !(mod + ' ' + work.name).includes(ONLY)) continue;
    const p = await b.newPage(); await p.goto(srv.base + '/page-' + f + '.html?b=' + k + '&how=' + how + (/^late/.test(how) ? '&late=' + how.slice(4) : ''));
    const r = await p.evaluate(`(async () => { const J = await (${work.toString()})(), res = []; for (const k in J) { let v; try { v = await Promise.race([J[k](), new Promise((f) => setTimeout(() => f('WAITS FOREVER'), ${WAIT}))]); } catch (e) { v = 'ERROR ' + (e && e.message || e); } res.push([k, v]); } return { res, helpers: window.HELPERS, broken: window.BROKEN }; })()`);
    await p.close().catch(() => {});
    r.res.forEach((x) => { if (/^sum /.test(x[1])) { if (!k && how === 'no') sums[x[0]] = x[1]; x[1] = x[1] === sums[x[0]] ? 'ok' : 'DIFFERENT BYTES'; } });
    const fails = r.res.filter((x) => x[1] !== 'ok'); runs += r.res.length; bad += fails.length;
    console.log((fails.length ? 'FAIL ' : 'ok   ') + mod + ', ' + ['no', 'the first', 'every other', 'all'][k] + ' helper(s) broken' + (how === 'js' ? ' (script error)' : /^late/.test(how) ? ' (after ' + how.slice(4) + ' memories)' : '') + ': ' + (r.res.length - fails.length) + ' of ' + r.res.length + ' (helpers ' + r.helpers + ', broken ' + r.broken + ')' + fails.map((x) => '\n       ' + x[0] + ': ' + x[1]).join(''));
  }
  srv.close(); console.log((runs - bad) + ' of ' + runs + ' calls finished with the right answer, ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  return !bad;
});
