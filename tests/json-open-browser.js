#!/usr/bin/env node
// json-open in one real browser at a time, on a page with a strict policy: every cell of six made-up files against the browser's own JSON.parse, in WebAssembly, plain JavaScript, with helpers, from a File, on the page only and packed as .gz. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/json-open-browser.js <chromium|firefox|webkit>
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const src = fs.readFileSync(path.resolve(__dirname, '../modules/json-open/json-open.js'), 'utf8');
async function pageWork() {
  const Q = window.JsonOpen, M = { wasm: {}, plain: { plain: true }, helpers: { workers: 3, minBytes: 0 }, file: {}, page: { workers: 1 }, gz: { minBytes: 0 } }, bad = []; let right = 0, seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n, pick = (a) => a[rnd(a.length)];
  const text = () => pick(['', 'plain', 'caf\u00e9', '\u65e5\u672c \ud83d\ude00', 'a "quoted" \\ word', 'line\nbreak\ttab', 'x'.repeat(rnd(90)), '}],{"', '\u0001']), num = () => pick([0, -1, rnd(1e9), rnd(1e6) / 1000, 1e-7 * rnd(1e6), 1.7976931348623157e308, 5e-324, -rnd(1e6) / 7, 9007199254740991]);
  const row = (i) => { const r = { id: i, name: text(), n: num(), ok: pick([true, false, null]), geo: { lat: num(), lon: rnd(9) ? num() : null, tag: { a: text() } }, list: pick([[], [1, 'a]', { b: [2] }], null]), mix: pick([1, 'one', true, null, [1]]) }; if (!rnd(5)) delete r.name; if (!rnd(6)) r['late ' + rnd(3)] = num(); if (!rnd(50)) r.geo = null; return r; };
  const rows = (n) => Array.from({ length: n }, (_, i) => row(i)), lines = rows(30000), list = rows(6000), files = { lines: lines.map((r) => JSON.stringify(r)).join('\n') + '\n', crlf: list.map((r) => JSON.stringify(r)).join('\r\n'), list: JSON.stringify(list), pretty: JSON.stringify(list, null, 2), inside: JSON.stringify({ made: 1, items: list, end: [] }), small: JSON.stringify(rows(3)) };
  const want = { lines, crlf: list, list, pretty: list, inside: list, small: JSON.parse(files.small) };
  function cellsOf(all) { const c = new Map(); const put = (o, pre, i) => { for (const k in o) { const v = o[k], id = pre + k; if (v && typeof v === 'object' && !Array.isArray(v)) { put(v, id + '.', i); continue; } if (!c.has(id)) c.set(id, new Array(all.length).fill(null)); c.get(id)[i] = Array.isArray(v) ? JSON.stringify(v) : v; } }; all.forEach((r, i) => put(r, '', i)); c.delete('geo'); return c; }
  if (!Q._hasWasm()) bad.push('WebAssembly did not start');
  for (const f in files) { const w = cellsOf(want[f]); for (const m in M) {
    const r = await Q.open(m === 'gz' ? await new Response(new Blob([files[f]]).stream().pipeThrough(new CompressionStream('gzip'))).blob() : m === 'file' ? new File([files[f]], f + '.json') : files[f], M[m]); let why = r.count !== want[f].length || r.names.slice().sort().join() !== [...w.keys()].sort().join() ? 'shape ' + r.names : m === 'helpers' && f === 'lines' && r.workers !== 3 ? 'helpers did not run' : '';
    for (const c of r.columns) { const a = w.get(c.name), v = c.values; for (let i = 0; i < r.count && !why; i++) { const x = v[i] !== v[i] ? null : v[i], y = a[i]; if (!(x === y || (typeof y === 'string' && y[0] === '[' && typeof x === 'string' && JSON.stringify(JSON.parse(x)) === y))) why = c.name + ' row ' + i; } }
    if (why) bad.push([f, m, why].join(' ')); else right++;
  } }
  for (const b of ['{"a":1}\n{"a":', '[{"a":1},{"a":[1,}]', '[1,2]', 'PK\u0003\u0004', '{"a":{"b":1]}']) for (const plain of [false, true]) { try { await Q.open(b, { plain }); bad.push('accepted ' + b); } catch (e) { if (/json-open: /.test(e.message)) right++; else bad.push('odd error ' + e.message); } }
  Q.closeHelpers(); return { right, bad };
}
T.main(async (b) => {
  const srv = await T.serve({ '/page.html': '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; worker-src blob:"><title>t</title><script src="/json-open.js"></script>', '/json-open.js': src });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html'); let r; try { r = await p.evaluate('(' + pageWork.toString() + ')()'); } finally { await p.close().catch(() => {}); srv.close(); }
  console.log(r.right + ' of 46 checks right'); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 10).join('; ')); return r.right === 46 && !r.bad.length;
});
