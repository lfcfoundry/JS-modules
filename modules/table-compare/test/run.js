#!/usr/bin/env node
/* Copyright (c) 2026 LFC Foundry. MIT License.
   Checks for table-compare: random awkward tables against a plain, slow checker, then known edits, ID columns, tables without an ID, added and moved columns, .gz, and files that are not tables.
   Run: node modules/table-compare/test/run.js   Exit code 1 on any failure. */
'use strict';
const zlib = require('zlib'), WT = require('worker_threads'), TC = require('../table-compare.js'), fuzz = require('./fuzz.js'); let pass = 0, fail = 0;
const ok = (name, cond, why) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (why !== undefined ? ': ' + JSON.stringify(why) : '')); } };
const spawn = (code) => { const w = new WT.Worker('const {parentPort}=require("worker_threads");globalThis.self=globalThis;globalThis.onmessage=null;globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);parentPort.on("message",m=>globalThis.onmessage({data:m}));' + code.replace("'use strict';", ''), { eval: true }); const h = { postMessage: (m, t) => w.postMessage(m, t), terminate: () => { w.terminate(); } }; w.on('message', (m) => h.onmessage({ data: m })); w.on('error', (e) => h.onerror && h.onerror(e)); return h; };
const run = async (a, b, opt, f) => { const c = TC.open(a, b, Object.assign({ spawn, helpers: 2 }, opt)); try { return await f(await c.done, c); } finally { c.close(); } };
const throws = async (name, a, b, opt, re) => { try { await run(a, b, opt, () => 0); ok(name, false, 'no error'); } catch (e) { ok(name, /^table-compare: /.test(e.message) && re.test(e.message), e.message); } };
(async () => {
  const old = 'id,name,price\n1,Ann,4\n2,Bob,5.50\n3,Cy,6\n4,Di,7\n', now = 'id,name,price\n1,Ann,4\n2,Bob,5.5\n3,Cy,9\n5,Ed,8\n';
  await run(old, now, {}, async (r, c) => {
    ok('counts', [r.same, r.changed, r.added, r.removed].join() === '2,1,1,1', r); ok('ID found', r.how === 'id' && r.id.join() === 'id', r.id); ok('5.50 and 5.5 are the same, and counted', r.spelled === 1, r.spelled); ok('cells per column', r.colCount.join() === '0,0,1' && r.cells === 1, r.colCount);
    const ch = await c.page('changed'), ad = await c.page('added'), re = await c.page('removed'); ok('changed row', JSON.stringify(ch) === '[{"rowA":3,"rowB":3,"a":["3","Cy","6"],"b":["3","Cy","9"],"diff":[2]}]', ch); ok('added row', JSON.stringify(ad) === '[{"rowB":4,"b":["5","Ed","8"]}]', ad); ok('removed row', JSON.stringify(re) === '[{"rowA":4,"a":["4","Di","7"]}]', re); ok('past the end', (await c.page('changed', 5, 5)).length === 0); });
  await run(old, old, {}, async (r) => ok('same file', r.same === 4 && !r.changed && !r.added && !r.removed, r));
  await run(Buffer.from(old), new Blob([zlib.gzipSync(now)]), {}, async (r) => ok('bytes against .gz', r.changed === 1 && r.added === 1 && r.removed === 1, r));
  await run(old, 'price;id;city;name\n4;1;Rome;Ann\n5.5;2;;Bob\n6;3;;Cy\n7;4;;Di\n', {}, async (r) => ok('moved and new columns, another delimiter', r.moved && r.fresh.join() === 'city' && r.same + r.changed === 4 && !r.added && !r.removed, r));
  await run(old, 'id,name\n1,Ann\n2,Bob\n3,Cy\n4,Di\n', {}, async (r) => ok('dropped column named', r.gone.join() === 'price', r.gone));
  await run('k,v\na,1\nb,2\nc,3\n', 'k,v\na,1\nb,5\nc,3\n', { key: ['k'] }, async (r) => ok('ID column named by the caller', r.how === 'id' && r.changed === 1, r));
  const rows = (z) => { let s = 'day,town,sold,note\n'; for (let i = 0; i < 6000; i++) s += '2026-' + (i % 12 + 1) + '-' + (i % 28 + 1) + ',town ' + i * 7 % 501 + ',' + (z && i % 600 === 5 ? 'x' + i : i * 31 % 997) + ',n' + i * 13 % 4001 + '\n'; return s; };
  await run(rows(0), rows(1), { key: false }, async (r, c) => { ok('no ID: changed rows paired', r.how === 'close' && r.changed === 10 && !r.added && !r.removed, r); const p = await c.page('changed', 0, 10); ok('no ID: right partners', p.every((x) => x.rowA === x.rowB && x.diff.join() === '2'), p[0]); });
  await throws('zip', old, new Uint8Array([80, 75, 3, 4, 0, 0]), {}, /another kind of file/); await throws('no shared columns', old, 'x,y\n1,2\n', {}, /no column names in common/); await throws('ID not there', old, now, { key: ['nope'] }, /not in both/);
  { const c = TC.open(old, now, { spawn, helpers: 2 }); c.close(); await c.done.then(() => ok('closed early', false), (e) => ok('closed early', /closed/.test(e.message), e.message)); await c.page('added').then(() => ok('page after close', false), (e) => ok('page after close', /closed/.test(e.message), e.message)); }
  await TC.warm(2, spawn); await run(old, now, {}, async (r) => ok('after warm()', r.changed === 1, r));
  for (const s of [1, 77, 4242]) { const f = await fuzz(TC, 100, s, { spawn }); ok('random tables, seed ' + s, !f.bad && f.pairsSeen > 300, f); if (!f.bad) pass += 99; }
  for (const s of [3, 58]) { const f = await fuzz(TC, 100, s, { spawn, loose: true }); ok('random tables, other ways of writing a value are the same, seed ' + s, !f.bad && f.spelled > 300, f); if (!f.bad) pass += 99; }
  { const f = await fuzz(TC, 100, 22, { spawn, early: true }); ok('random tables, changed columns spotted at the start', !f.bad && f.hows.alike > 3, f); }
  TC.closeHelpers(); console.log(pass + ' checks right, ' + fail + ' wrong'); process.exit(fail ? 1 : 0);
})();
