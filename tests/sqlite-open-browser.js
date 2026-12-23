#!/usr/bin/env node
// sqlite-open in one real browser at a time, on a page with a strict policy: every cell of nine tables in four databases against Python's sqlite3, in WebAssembly, plain JavaScript, with helpers, from a File and on the page only. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/sqlite-open-browser.js <chromium|firefox|webkit>     Needs python3.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), T = require('../tools/test-runner/runner.js');
const src = fs.readFileSync(path.resolve(__dirname, '../modules/sqlite-open/sqlite-open.js'), 'utf8'), FILES = ['t512.db', 't4096.db', 't65536.db', 't1024.db'];
async function pageWork(data) {
  const Q = window.SqliteOpen, M = { wasm: {}, plain: { plain: true }, helpers: { workers: 3, minBytes: 0 }, file: {}, page: { workers: 1 } }, bad = []; let right = 0;
  const hex = (u) => Array.from(u || [], (x) => x.toString(16).padStart(2, '0')).join(''), same = (v, x) => (x === null ? v === null || v !== v : typeof x === 'string' ? v === x : x.n !== undefined ? Object.is(v + 0, Number(x.n) + 0) : hex(v) === x.b);
  if (!Q._hasWasm()) bad.push('WebAssembly did not start');
  for (const f of data) {
    const u = Uint8Array.from(atob(f.db), (c) => c.charCodeAt(0)), want = JSON.parse(f.json);
    for (const m in M) {
      const d = await Q.open(m === 'file' ? new File([u], f.name) : u);
      for (const t in want) {
        const r = await d.read(t, M[m]), w = want[t]; let why = r.names.join() !== w.cols.join() || r.count !== w.rows.length ? 'shape' : m === 'helpers' && t === 'mix' && !r.workers ? 'helpers did not run' : '';
        for (let j = 0; j < w.cols.length && !why; j++) for (let i = 0; i < r.count; i++) if (!same(r.columns[j].values[i], w.rows[i][j])) { why = w.cols[j] + ' row ' + i; break; }
        if (why) bad.push([f.name, m, t, why].join(' ')); else right++;
      }
    }
  }
  Q.closeHelpers(); return { right, bad };
}
T.main(async (b) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlite-open-')); let data;
  try { cp.execFileSync('python3', [path.resolve(__dirname, '../modules/sqlite-open/test/mk.py'), dir]); data = FILES.map((n) => ({ name: n, db: fs.readFileSync(path.join(dir, n)).toString('base64'), json: fs.readFileSync(path.join(dir, n + '.json'), 'utf8') })); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const srv = await T.serve({ '/page.html': '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; worker-src blob:"><title>t</title><script src="/sqlite-open.js"></script><script src="/data.js"></script>', '/sqlite-open.js': src, '/data.js': 'window.DATA=' + JSON.stringify(data) + ';' });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html'); let r; try { r = await p.evaluate('(' + pageWork.toString() + ')(window.DATA)'); } finally { await p.close().catch(() => {}); srv.close(); }
  console.log(r.right + ' of 180 table reads match Python\'s sqlite3'); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 10).join('; ')); return r.right === 180 && !r.bad.length;
});
