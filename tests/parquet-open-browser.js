#!/usr/bin/env node
// parquet-open in one real browser at a time, on a page with a strict policy: every cell of 14 files against pyarrow, in WebAssembly, plain JavaScript, with helpers, from a File, and 60 damaged files. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/parquet-open-browser.js <chromium|firefox|webkit>
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), T = require('../tools/test-runner/runner.js'), M = path.resolve(__dirname, '../modules/parquet-open');
async function pageWork(J) {
  const P = window.ParquetOpen, S = window.PqSame, help = { workers: 3, minBytes: 0, _cut: 3000 }, modes = { wasm: { workers: 1 }, plain: { plain: true, workers: 1 }, helpers: help, file: { workers: 1 }, 'file and helpers': help }, bad = []; let right = 0, total = 0, damaged = 0, brotli = true;
  if (!(await P._hasWasm())) bad.push('WebAssembly did not start'); try { new DecompressionStream('brotli'); } catch (e) { brotli = false; }
  for (const f of J.files) {
    f.u = Uint8Array.from(atob(f.file), (c) => c.charCodeAt(0));
    for (const m in modes) {
      if (m === 'plain' && f.name === 'zstd-v2' || !brotli && f.name === 'brotli') continue; total++; let why;
      try { const pf = await P.open(/file/.test(m) ? new File([f.u], f.name) : f.u), t = await pf.read(modes[m]); why = S.check(t, J.table, f); if (!why && /helpers/.test(m) && f.rows !== 0 && !t.workers) why = 'helpers did not run'; if (!why && pf._redone) why = 'a split column had to be read again'; } catch (e) { why = String(e && e.message || e); }
      if (why) bad.push([f.name, m, why].join(' ')); else right++;
    }
  }
  let seed = 77; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; }, list = J.files.filter((f) => !/split|empty|zstd|brotli/.test(f.name));
  for (let i = 0; i < 60; i++) {
    const f = list[rnd(list.length)], x = f.u.slice(), out = []; for (let k = 0; k < (i % 2 ? 3 : 30); k++) x[4 + rnd(x.length - 12)] = rnd(256);
    for (const o of [{ workers: 1 }, { workers: 1, plain: true }, help]) { let s = ''; try { const t = await (await P.open(x)).read(o); for (const c of t.columns) for (let r = 0; r < t.count; r += 7) s += S.cell(c.get(r)); } catch (e) { s = 'error'; if (!/^parquet-open: /.test(e.message) || /undefined|not a function/.test(e.message)) bad.push('damaged ' + i + ': ' + e.message); } out.push(s); }
    if (out[0] !== out[1] || out[0] !== out[2]) bad.push('damaged file ' + i + ': the ways to read it differ'); else damaged++;
  }
  P.closeHelpers(); return { right, total, damaged, brotli, bad };
}
T.main(async (b) => {
  const J = zlib.gunzipSync(fs.readFileSync(path.join(M, 'test/files.json.gz'))).toString('utf8');
  const srv = await T.serve({ '/page.html': '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; worker-src blob:"><title>t</title><script src="/parquet-open.js"></script><script src="/same.js"></script><script src="/data.js"></script>', '/parquet-open.js': fs.readFileSync(path.join(M, 'parquet-open.js'), 'utf8'), '/same.js': fs.readFileSync(path.join(M, 'test/same.js'), 'utf8'), '/data.js': 'window.DATA=' + J.replace(/\u2028|\u2029/g, '') + ';' });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html'); let r; try { r = await p.evaluate('(' + pageWork.toString() + ')(window.DATA)'); } finally { await p.close().catch(() => {}); srv.close(); }
  console.log(r.right + ' of ' + r.total + ' reads match pyarrow; ' + r.damaged + ' of 60 damaged files gave the same answer every way' + (r.brotli ? '' : '; this browser cannot unpack BROTLI')); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 10).join('; ')); return r.right === r.total && r.damaged === 60 && !r.bad.length;
});
