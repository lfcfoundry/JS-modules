#!/usr/bin/env node
// Copyright (c) 2026 LFC Foundry. MIT License.
// The page copy of the lfcp-readers in one real browser at a time: every sample file against its original CSV on a page with a strict policy, a file that must be refused, damaged copies, then the demo page itself.
// Run: node tests/lfcp-readers-browser.js <chromium|firefox|webkit>      SHOTS=folder also saves pictures of the demo page
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const M = path.resolve(__dirname, '../modules/lfcp-readers'), S = M + '/test/samples', files = {};
const plain = ['crlf', 'latin1', 'lowcode', 'moved', 'norows', 'odd', 'onerow', 'orders', 'quot', 'recipes', 'tworow'];   // samples without edits: what they must give is the CSV itself (the edited ones: modules/lfcp-readers/test/run.js)
for (const f of fs.readdirSync(S)) if (/\.(f4d|csv)$/.test(f)) files[f] = fs.readFileSync(path.join(S, f)).toString('base64');

async function pageWork(arg) {
  const bad = []; let right = 0; const ok = (n, c, more) => { if (c) right++; else bad.push(n + (more ? ': ' + more : '')); };
  const un = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0)), L = window.LfcpReaders;
  const text = (s) => { const b = Uint8Array.from(s, c => c.charCodeAt(0)); try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch (_) { return new TextDecoder('windows-1252').decode(b); } };
  function parse(b) {   // rows of texts, null = empty and not quoted
    let s = '', rows = [], row = [], i = 0; for (let k = 0; k < b.length; k += 8192) s += String.fromCharCode.apply(null, b.subarray(k, k + 8192));
    while (i < s.length) {
      let c = '', q = false;
      if (s[i] === '"') { q = true; for (i++; ; i++) { if (s[i] === '"') { if (s[i + 1] !== '"') break; i++; } c += s[i]; } i++; } else while (i < s.length && s[i] !== ',' && s[i] !== '\n' && s[i] !== '\r') c += s[i++];
      row.push(c === '' && !q ? null : text(c));
      if (s[i] === ',') { i++; if (i === s.length) row.push(null); continue; }
      if (s[i] === '\r') i++; i++; rows.push(row); row = [];
    }
    if (row.length) rows.push(row); return rows;
  }
  let cells = 0, refused = 0, same = 0; await L.init();
  for (const f of Object.keys(arg.files).filter(x => /\.f4d$/.test(x) && x !== 'bad-date.f4d')) {
    try {
      const t = L.open(un(arg.files[f])), base = f.split('.')[0], out = parse(t.csv());
      if (arg.plain.includes(base) && !/\.(edit|clean)/.test(f)) {
        const want = parse(un(arg.files[base + '.csv'])), head = want.shift(); let wrong = 0;
        ok(f + ' size', t.rows === want.length && JSON.stringify(t.names) === JSON.stringify(head), t.rows + ' rows');
        head.forEach((_, c) => t.cells(c).forEach((x, r) => { cells++; const w = want[r][c]; if (x !== w && !(x === null && w === '')) wrong++; }));
        ok(f + ' cells', wrong === 0, wrong + ' wrong');
      } else ok(f + ' rows', out.length === t.rows + 1);
      t.close(); let m = ''; try { t.csv(); } catch (e) { m = e.message; } ok(f + ' closed', /closed/.test(m), m);
    } catch (e) { bad.push(f + ': ' + e.message); }
  }
  { let m = ''; try { L.open(un(arg.files['bad-date.f4d'])).csv(); } catch (e) { m = e.message; } ok('wrong dates refused', /^lfcp-readers: .*packing/.test(m), m); }
  const good = un(arg.files['odd.edit.small.f4d']), g = L.open(good), right0 = g.csv().join(); g.close(); let seed = 5;
  for (let i = 0; i < 100; i++) { const u = good.slice(); seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; u[seed % u.length] ^= 1 << (i % 8); try { const t = L.open(u); if (t.csv().join() === right0) same++; else bad.push('damage ' + i + ' gave wrong values'); t.close(); } catch (e) { if (/stopped/.test(e.message)) bad.push('damage ' + i + ' ' + e.message); else refused++; } }
  // about a quarter of that file is undo history, which the reader does not look at: a change there gives the same table
  ok('damaged copies', refused > 60 && refused + same === 100, refused + ' refused, ' + same + ' the same');
  return { right, bad, cells, refused, same };
}
T.main(async (b, which) => {
  const srv = await T.serve({ '/page.html': '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'wasm-unsafe-eval\'"><script src="/r.js"></script>',
    '/r.js': fs.readFileSync(M + '/web/lfcp-readers.js', 'utf8'), '/web/lfcp-readers.js': fs.readFileSync(M + '/web/lfcp-readers.js', 'utf8'), '/demo.html': fs.readFileSync(M + '/demo.html', 'utf8') });
  let r, d; const p = await b.newPage();
  try {
    await p.goto(srv.base + '/page.html'); r = await p.evaluate('(' + pageWork.toString() + ')(' + JSON.stringify({ files, plain }) + ')');
    await p.goto(srv.base + '/demo.html');
    const wait = (re) => p.waitForFunction('(' + re + ').test(document.getElementById("out").textContent)');
    await p.evaluate('document.getElementById("s").click()'); await wait('/600 rows, 6 columns/'); d = await p.evaluate('({ rows: document.querySelectorAll("#out tbody tr").length, zip: document.querySelector("#out tbody td:nth-child(2)").textContent, wide: document.documentElement.scrollWidth <= innerWidth })');
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, 'demo-' + which + '.png') });
    await p.evaluate('document.getElementById("n").click()'); d.second = await p.evaluate('document.getElementById("w").textContent');
    await p.evaluate('(function () { Math.random = function () { return 0.5; }; document.getElementById("d").click(); })()'); await wait('/Refused: /'); d.refused = await p.evaluate('document.getElementById("out").textContent');
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, 'damaged-' + which + '.png') });
  } finally { await p.close().catch(() => {}); srv.close(); }
  const demo = d.rows === 100 && d.zip === '80876' && d.wide && d.second === 'Rows 101 to 200 of 600' && /Refused: /.test(d.refused); if (!demo) r.bad.push('demo page ' + JSON.stringify(d)); else r.right++;
  console.log(r.right + ' checks right; ' + r.cells.toLocaleString('en-US') + ' cells against the CSV; damaged copies: ' + r.refused + ' refused, ' + r.same + ' the same'); if (r.bad.length) console.log('FAIL ' + r.bad.slice(0, 10).join('; '));
  return !r.bad.length;
});
