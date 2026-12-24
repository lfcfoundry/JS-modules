#!/usr/bin/env node
// lfc-regex in one real browser at a time, on a page with a strict policy: the module's own checks, then again on a page that blocks WebAssembly. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/lfc-regex-browser.js <chromium|firefox|webkit>
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js'), dir = path.resolve(__dirname, '../modules/lfc-regex');
async function pageWork() { await LfcRegex.init(); return Object.assign(lfcRegexChecks(LfcRegex, 1500, 11), { on: LfcRegex.on }); }
async function blocked() { await LfcRegex.init(); const r = new LfcRegex('(\\w+)@(\\w+)'); return { on: LfcRegex.on, ok: r.replace('me@here', '$2') === 'here' && r.spans('a b@c').join() === '2,5' }; }
T.main(async (b) => {
  const page = (w) => '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\'' + w + '"><title>t</title><script src="/lfc-regex.js"></script><script src="/checks.js"></script>';
  const srv = await T.serve({ '/a.html': page(" 'wasm-unsafe-eval'"), '/b.html': page(''), '/lfc-regex.js': fs.readFileSync(dir + '/lfc-regex.js', 'utf8'), '/checks.js': fs.readFileSync(dir + '/test/checks.js', 'utf8') });
  let r, q; try { const p = await b.newPage(); await p.goto(srv.base + '/a.html'); r = await p.evaluate('(' + pageWork.toString() + ')()'); await p.goto(srv.base + '/b.html'); q = await p.evaluate('(' + blocked.toString() + ')()'); await p.close().catch(() => {}); } finally { srv.close(); }
  console.log(r.right + ' checks right, ' + r.bad.length + ' wrong; WebAssembly blocked: ' + (q.ok ? 'patterns still work' : 'BROKEN') + (q.on ? ' (it was not blocked)' : '')); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 8).join('; ')); return r.on && !r.bad.length && q.ok;
});
