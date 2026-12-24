#!/usr/bin/env node
// table-compare in one real browser at a time, on a page with a strict policy: random awkward tables against a plain, slow checker, picked-file-sized pairs (few and half of the rows changed), .gz, and 200 compares in a row. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/table-compare-browser.js <chromium|firefox|webkit>
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const dir = path.resolve(__dirname, '../modules/table-compare'), src = fs.readFileSync(dir + '/table-compare.js', 'utf8'), fuzz = fs.readFileSync(dir + '/test/fuzz.js', 'utf8');
async function pageWork() {
  const TC = window.TableCompare, bad = []; let right = 0; const ok = (n, c) => { if (c) right++; else bad.push(n); };
  { const f = await window.fuzz(TC, 100, 31, { loose: true }); if (f.bad) bad.push('loose ' + f.why.join(' | ')); else right += 100; }
  for (const s of [5, 99]) { const f = await window.fuzz(TC, 100, s); if (f.bad) bad.push('random tables ' + s + ' ' + f.why.join(' | ')); else right += 100; }
  const mk = (z) => { let s = 'id,town,sold,day\n'; for (let i = 0; i < 150000; i++) { if (z ? i % 3000 === 7 : i % 3000 === 11) continue; s += i + ',town ' + i % 401 + ',' + (z && i % 1500 === 5 ? 'x' : '') + i * 31 % 9973 + ',2026-12-' + (i % 28 + 1) + '\n'; } return new File([s], 'big.csv'); }, a = mk(0), b = mk(1);
  const gz = await new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  for (const x of [b, gz]) { const c = TC.open(a, x), r = await c.done, p = await c.page('changed', 0, 200); ok('big pair ' + JSON.stringify([r.changed, r.added, r.removed]), r.changed === 100 && r.added === 50 && r.removed === 50 && r.how === 'id' && p.length === 100 && p.every((q) => q.diff.join() === '2' && q.a[0] === q.b[0])); c.close(); }
  { const N = 440000, mix = (z, half) => { const o = new Array(N); let k = 0; for (let j = 0; j < N; j++) { const i = z ? j * 7919 % N : j; if (z ? i % 1000 === 7 : i % 1000 === 11) continue; o[k++] = 'route ' + i % 97 + ',2026-12-' + (i % 28 + 1) + ' trip ' + i + ',' + (i * 31 % 9973 + (z && (half ? i % 2 : i % 4000 === 5) ? 10000 : 0)) + ',receipt ' + i * 13 % 50021; } o.length = k; return new File(['route,trip,fare,note\n' + o.join('\n') + '\n'], 'trips.csv'); }, a = mix(0);
    for (const half of [true, false]) { const c = TC.open(a, mix(1, half), { key: false }), r = await c.done, p = await c.page('changed', 0, 50), n = half ? 219120 : 110; ok('no ID, ' + (half ? 'half' : 'few') + ' changed ' + JSON.stringify([r.rows, r.same, r.changed, r.added, r.removed, r.how, r.unlike, r.ms.early > 0]), r.same === N - 880 - n && r.changed === n && r.how === (half ? 'alike' : 'close') && r.ms.early > 0 && p.every((q) => q.diff.join() === '2' && q.a[1] === q.b[1])); c.close(); } }
  let run = 0; for (let i = 0; i < 200; i++) { if (i % 20 === 0) TC.closeHelpers(); if (i % 3 === 0) TC.warm(); const c = TC.open('id,v\n1,a\n2,b\n3,c\n', 'id,v\n1,a\n2,z\n4,d\n'), r = await c.done; if (r.changed === 1 && r.added === 1 && r.removed === 1) run++; c.close(); } ok('200 in a row: ' + run, run === 200);
  try { await TC.open('a\n1\n', new Uint8Array([80, 75, 3, 4])).done; bad.push('accepted a zip'); } catch (e) { ok('odd error ' + e.message, /^table-compare: /.test(e.message)); }
  TC.closeHelpers(); return { right, bad };
}
T.main(async (b) => {
  const srv = await T.serve({ '/page.html': '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; worker-src blob:"><title>t</title><script src="/table-compare.js"></script><script src="/fuzz.js"></script>', '/table-compare.js': src, '/fuzz.js': fuzz });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html'); let r; try { r = await p.evaluate('(' + pageWork.toString() + ')()'); } finally { await p.close().catch(() => {}); srv.close(); }
  console.log(r.right + ' of 306 checks right'); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 10).join('; ')); return r.right === 306 && !r.bad.length;
});
