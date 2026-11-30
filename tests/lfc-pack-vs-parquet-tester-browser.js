#!/usr/bin/env node
// Runs testers/lfc-pack-vs-parquet-tester.html (quick run) in one test browser: the run must finish all 12 races with no error. Prints the tester's own results. Copyright (c) 2026 LFC Foundry. MIT License.
// Run: node tests/lfc-pack-vs-parquet-tester-browser.js <chromium|firefox|webkit>   (or through tools/test-runner/cli.js all). Loads the Parquet libraries from jsDelivr,
// or, when LFCP_CDN_MIRROR names a folder holding map.json ({"/npm/...": "file"}) and those files, from that local copy (for browsers that cannot reach jsDelivr).
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const root = path.resolve(__dirname, '..') + '/';
T.main(async (b, which, outFile) => {
  const file = (p, type) => ({ body: fs.readFileSync(root + p), type });
  const routes = {
    '/testers/lfc-pack-vs-parquet-tester.html': file('testers/lfc-pack-vs-parquet-tester.html', 'text/html'),
    '/modules/lfc-pack/lfc-pack.js': file('modules/lfc-pack/lfc-pack.js', 'text/javascript'),
    '/modules/core-plan/core-plan.js': file('modules/core-plan/core-plan.js', 'text/javascript'),
    '/testers/lfcp-rivals/sec.parquet': file('testers/lfcp-rivals/sec.parquet', 'application/octet-stream'),
    '/testers/lfcp-rivals/ecom.parquet': file('testers/lfcp-rivals/ecom.parquet', 'application/octet-stream'),
    '/testers/lfcp-rivals/sba.parquet': file('testers/lfcp-rivals/sba.parquet', 'application/octet-stream')
  };
  const mir = process.env.LFCP_CDN_MIRROR;
  if (mir) { const map = JSON.parse(fs.readFileSync(path.join(mir, 'map.json'), 'utf8')); for (const u in map) routes[u] = { body: fs.readFileSync(path.join(mir, map[u])), type: u.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' }; }
  const srv = await T.serve(routes);
  const res = await T.pageResult(b, srv.base + '/testers/lfc-pack-vs-parquet-tester.html?auto=quick' + (mir ? '&cdn=/' : ''), '__testerResult', 300);
  srv.close();
  console.log(which + '\n' + (res && res.report || JSON.stringify(res)));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  return !!res && !res.error && res.races === 12;
});
