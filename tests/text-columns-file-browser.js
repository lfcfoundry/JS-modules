#!/usr/bin/env node
// text-columns parseParallel(File or Blob). Round 5 (0.6.0): each helper reads its own piece of the file (idea A) against the page reading the whole file first (0.5.2, _file: false),
// each alone and stacked with the one-string text of 0.5.2 (idea B, _utf16: false turns it off). Round 6 (0.6.1): the helpers join the number columns (C2, _join: false turns it off) and read in slices (D, _slice: bytes), alone and stacked. Same answers as parse() first, then wall time, the page's own work and its longest stall.
// Run: node tests/text-columns-file-browser.js <chromium|firefox|webkit> [out.json]     Env: PICK=1 (files picked from disk, not in-memory Blobs), REPS (default 7), MODES (JSON {name: options}; _budget = ms between yields), FILES (JSON list of [kind, MB]), ROUND=5 / ROUND=6 (the 0.6.0 / 0.6.1 modes; default: 0.6.2 sliced string build), ONLY (JSON list of mode names)
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const root = path.resolve(__dirname, '..') + '/modules/', REPS = +(process.env.REPS || 7);
T.main(async (b, which, outFile) => {
  const srv = await T.serve({ '/tc.js': fs.readFileSync(root + 'text-columns/text-columns.js', 'utf8'), '/page.html': '<!doctype html><meta charset=utf-8><title>t</title><script src="/tc.js"></script>' });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html');
  await p.evaluate(() => {
    const enc = new TextEncoder();
    window.make = (kind, mb) => {
      let s = 7; const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
      const words = ['north', 'south', 'east', 'west', 'harbor', 'mill', 'ridge', 'creek', kind === 'accented' ? 'Zoë' : kind === 'emoji' ? 'sun🌞' : 'Zoe', 'field'], parts = [kind === 'num' ? 'a,b,c,d,e,f,g,h\n' : 'id,name,city,x,y,note,z\n'];
      let bytes = 0;
      while (bytes < mb * 1e6) {
        const lines = [];
        for (let i = 0; i < 2000; i++) lines.push(kind === 'num' ? [(rnd() * 1e6 | 0), (rnd() * 1000).toFixed(3), (rnd() * 100 - 50).toFixed(2), (rnd() * 9 | 0), (rnd() * 1e5).toFixed(1), (rnd() * 2).toFixed(4), (rnd() * 3e4 | 0), (rnd() * 77).toFixed(2)].join(',')
          : (rnd() * 1e7 | 0) + ',' + words[rnd() * 10 | 0] + ' ' + words[rnd() * 10 | 0] + ',' + words[rnd() * 10 | 0] + 'ville,' + (rnd() * 1000).toFixed(3) + ',' + (rnd() * 90).toFixed(4) + ',note ' + (rnd() * 1e6 | 0) + ' of ' + words[rnd() * 10 | 0] + ',' + (rnd() * 5e3 | 0));
        const L = lines.join('\n') + '\n'; parts.push(L); bytes += L.length;
      }
      return enc.encode(parts.join(''));
    };
    window.same = (A, B) => {
      if (!A || !B || A.count !== B.count || A.columns.length !== B.columns.length) return 'count/columns';
      for (let j = 0; j < A.columns.length; j++) { const x = A.columns[j].values, y = B.columns[j].values; if (A.columns[j].type !== B.columns[j].type || x.length !== y.length) return 'type col ' + j; for (let i = 0; i < x.length; i++) if (x[i] !== y[i] && !(x[i] !== x[i] && y[i] !== y[i])) return 'col ' + j + ' row ' + i + ': ' + JSON.stringify(x[i]) + ' vs ' + JSON.stringify(y[i]); }
      return true;
    };
  });
  const same = await p.evaluate(async () => {
    TextColumns.warm(4);
    const enc = new TextEncoder(), out = {}, rows = (f, n) => Array.from({ length: n }, (_, i) => f(i)).join('\n') + '\n';
    const cases = {
      accented: enc.encode('a,b\n' + rows((i) => i + ',Zoë ' + i, 4000)),
      emoji: enc.encode('a,b,c\n' + rows((i) => i + ',x🌞y' + i + ',é' + (i % 7), 4000)),
      quotes: enc.encode('a,b,c\n' + rows((i) => i + ',"Zoë, ""the"" ' + i + '",' + (i % 3 ? 'plain' : '"q🌞"'), 4000)),
      quotedLineBreaks: enc.encode('a,b\n' + rows((i) => i + ',"line one\nline two ' + i + '\nthree"', 4000)),   // most cuts fall inside a quoted field: read again the 0.5.2 way
      breaksHere: enc.encode('a,b\n' + rows((i) => i + (i > 1300 && i < 2700 ? ',"one, ""two""\n,\n' + i + '\n"' : ',plain "' + i), 4000)),   // line breaks inside cells in the middle only, single quote marks elsewhere
      breaksCrlf: enc.encode('a,b\r\n' + rows((i) => i + ',"é\r\n\r\n' + i + ',x"\r', 4000)),
      breaksUnclosed: enc.encode('a,b\n' + rows((i) => i + ',"x\ny' + i + '"', 4000) + '1,"never closed\n2,z\n'),
      unclosedQuote: enc.encode('a,b\n' + rows((i) => i + ',x' + i, 3000) + '1,"never closed\n' + rows((i) => i + ',y', 1000)),
      crlf: enc.encode('a,b\r\n' + Array.from({ length: 4000 }, (_, i) => i + ',ñ' + i).join('\r\n') + '\r\n'),
      bom: enc.encode('﻿a,b\n' + rows((i) => i + ',Zoë' + i, 4000)),
      noFinalLineEnd: enc.encode('a,b\n' + rows((i) => i + ',w' + i, 4000) + '9,last'),
      fewLines: enc.encode('a,b\n1,x\n2,y\n'),
      oneLongLine: enc.encode('a,b\n' + '1,' + 'z'.repeat(300000) + '\n2,q\n'),
      ragged: enc.encode('a,b\n' + rows((i) => i === 3900 ? '1,2,3' : i + ',r', 4000)),
      mixAcross: enc.encode('a,b\n' + rows((i) => i + ',' + (i < 3500 ? i * 2 : 'Zoë' + i), 4000)),
      mixAcrossAscii: enc.encode('a,b\n' + rows((i) => i + ',' + (i < 3500 ? i * 2 : 'zoe' + i), 4000)),
      badUtf8: (() => { const a = enc.encode('a,b\n' + rows((i) => i + ',Zoë' + i, 4000)); a[a.length - 40] = 0xFF; return a; })(),
      ascii: enc.encode('a,b\n' + rows((i) => i + ',plain' + i, 4000)),
      numbers: enc.encode('a,b\n' + rows((i) => i + ',' + i * 0.5, 4000))
    };
    const zip = async (u) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());   // since 0.11.0: .gz files
    for (const [name, u] of Object.entries(cases)) { const z = await zip(u); for (const o of [{}, { columns: ['b'] }, { columns: [1] }, { lazy: true }, { header: false }, { types: { a: 'boolean' } }]) {
      let ref; try { ref = TextColumns.parse(u, o); } catch (e) { ref = 'error: ' + e.message; }
      for (const m of [{}, { _utf16: false }, { workers: 3 }, { workers: 7 }, { _join: false }, { _slice: 4096 }, { gz: 1 }, { gz: 1, workers: 2 }, { gz: 1, workers: 7 }, { gz: 1, plain: true }, { gz: 2 }]) {
        let r, ok; try { r = await TextColumns.parseParallel(m.gz === 2 ? z : new Blob([m.gz ? z : u]), Object.assign({ minBytes: 0 }, o, m)); ok = typeof ref === 'string' ? 'no error, expected ' + ref : same(r, ref); } catch (e) { r = { workers: '?' }; ok = typeof ref === 'string' && ref === 'error: ' + e.message ? true : 'error: ' + e.message; }
        if (ok === true && r && r.columns && o.lazy) { ok = same(r, ref); }
        out[name + ' ' + JSON.stringify(o) + ' ' + JSON.stringify(m) + ' (' + r.workers + ' helpers)'] = ok;
      }
    } }
    // since 0.10.2 (cuts inside quoted cells are put right piece by piece): made-up files of many shapes, picked by a fixed seed
    let s = 11, mended = 0; const rnd = (n) => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) % 65521 % n, bits = ['a', 'Zoë', '""', '\n', ',', '\r\n', ' ', '7', '\n\n', '🌞', '"",""'];
    for (let f = 0; f < 60; f++) {
      const share = rnd(100), eol = rnd(4) ? '\n' : '\r\n', lines = ['a,b,c'];
      for (let i = 0; i < 700; i++) { let q = ''; for (let k = rnd(9); k >= 0; k--) q += bits[rnd(bits.length)]; const cell = () => rnd(100) < share ? '"' + q + '"' : ['x' + i, f % 2 ? '5" pipe' : 'pipe', '', 'w'][rnd(4)]; lines.push(i + ',' + cell() + ',' + cell()); }
      const u = enc.encode(lines.join(eol) + eol); let ref; try { ref = TextColumns.parse(u); } catch (e) { ref = 'error: ' + e.message; }
      if (typeof ref !== 'string') { const r = await TextColumns.parseParallel(await zip(u), { minBytes: 0, workers: 2 + f % 6 }); out['made-up file ' + f + ' as .gz, ' + r.workers + ' helpers'] = same(r, ref); }
      for (const w of [2, 3, 4, 7]) { let ok; const Tm = {}; try { const r = await TextColumns.parseParallel(new Blob([u]), { minBytes: 0, workers: w, _timing: Tm }); ok = typeof ref === 'string' ? 'no error, expected ' + ref : same(r, ref); } catch (e) { ok = ref === 'error: ' + e.message ? true : 'error: ' + e.message; } if (Tm.mended) mended++; out['made-up file ' + f + ', ' + w + ' helpers'] = ok; }
    }
    out['the repair of cuts inside quoted cells was used (' + mended + ' times)'] = mended > 40 ? true : 'only ' + mended + ' times';
    { // .gz files that are not what they seem, and pieces handed over early
      const t = 'a,b\n' + rows((i) => i + ',"x\ny ' + i + '"', 9000), u = enc.encode(t), ref = TextColumns.parse(u), z = await zip(u), half = u.length >> 1, two = new Uint8Array(await new Blob([await zip(u.slice(0, half)), await zip(u.slice(half))]).arrayBuffer());
      const lie = z.slice(); lie[lie.length - 3] ^= 1; const bent = z.slice(); bent[bent.length >> 1] ^= 0x55;
      const go = async (x, o) => { try { return await TextColumns.parseParallel(new Blob([x]), Object.assign({ minBytes: 0 }, o)); } catch (e) { return 'error: ' + e.message; } };
      const joined = await go(two), bad = 'error: TextColumns: this .gz file is damaged or cut off';
      out['two .gz files in one: all rows or a clear refusal'] = joined === bad || same(joined, ref);   // Chromium and Firefox read on or refuse, by their own rules
      out['.gz with a wrong length'] = await go(lie) === bad ? true : 'read anyway'; out['.gz cut off'] = await go(z.slice(0, z.length - 900)) === bad ? true : 'read anyway'; out['.gz with a bent byte'] = await go(bent) === bad ? true : 'read anyway';
      let seen = 0, resets = 0; const plainText = enc.encode('a,b\n' + rows((i) => i + ',w' + i, 60000)), p = await go(await zip(plainText), { onPiece: (x) => { if (x.reset) { resets++; seen = 0; } else seen += x.count; } });
      out['.gz: every row also comes as a piece'] = seen === p.count && same(p, TextColumns.parse(plainText)) === true ? true : seen + ' of ' + p.count + ', ' + resets + ' resets';
    }
    const apple = /^Apple/.test(navigator.vendor), d = await TextColumns.parseParallel(new Blob([cases.ascii]), { minBytes: 0 }), hc = navigator.hardwareConcurrency, real = hc >= 8 ? Math.ceil(hc / 2) : hc, want = Math.max(1, Math.min(8, Math.floor((navigator.deviceMemory || 4) * 2), real - (apple ? 2 : 0)));
    out['helpers when none are asked for: ' + d.workers + ' of ' + navigator.hardwareConcurrency] = d.workers === want ? true : 'expected ' + want;
    const big = enc.encode('a,b\n' + rows((i) => i + ',plain' + i, 120000)), one = await TextColumns.parseParallel(new Blob([big]), { minBytes: 0 }), two = await TextColumns.parseParallel(new Blob([big]), { minBytes: 0 }), all = Math.max(1, Math.min(8, Math.floor((navigator.deviceMemory || 4) * 2), real));
    out['WebKit: fewer helpers for the first big read, all of them after it: ' + one.workers + ' then ' + two.workers] = one.workers === want && two.workers === all && same(one, two) === true ? true : 'expected ' + want + ' then ' + all;
    return out;
  });
  const bad = Object.entries(same).filter(([, v]) => v !== true);
  console.log('same answers: ' + Object.keys(same).length + ' cases, differ: ' + (bad.length ? bad.slice(0, 6).map((x) => x.join(': ')).join('; ') : 'none'));
  if (process.env.SAME_ONLY) { srv.close(); return bad.length === 0; }
  const rows = [];
  for (const [kind, mb] of (process.env.FILES ? JSON.parse(process.env.FILES) : [['num', 45], ['mixed', 32], ['accented', 32]])) {
    if (process.env.PICK) {   // a real file picked from disk (the browser's own disk-backed File), as an app gets it
      const file = '/tmp/tc-' + kind + '-' + mb + 'mb.csv';
      if (!fs.existsSync(file)) { const src = fs.readFileSync(__filename, 'utf8'), a = src.indexOf('window.make = ') + 'window.make = '.length, z = src.indexOf('    window.same = '); const enc = new TextEncoder(); fs.writeFileSync(file, eval(src.slice(a, z).trim().replace(/;$/, ''))(kind, mb)); }   // the same maker as the page's
      await p.evaluate(() => { let f = document.getElementById('f'); if (f) f.remove(); f = document.createElement('input'); f.type = 'file'; f.id = 'f'; document.body.appendChild(f); });
      if (p.uploadFile) await p.uploadFile('#f', file); else await (await p.$('#f')).uploadFile(file);
      await p.evaluate(() => new Promise((ok) => { const w = () => (document.getElementById('f').files.length ? ok() : setTimeout(w, 50)); w(); }));
      await p.evaluate(() => { window.B = document.getElementById('f').files[0]; });
    } else await p.evaluate((k, m) => { window.B = new Blob([make(k, m)]); }, kind, mb);
    const MB = 1048576; let MODES = process.env.MODES ? JSON.parse(process.env.MODES) : process.env.ROUND === '6' || process.env.ROUND === '5' ? null : { '0.6.1': { _sliceBuild: false }, 'read slices 1 MB (struck)': { _slice: MB, _sliceBuild: false }, '0.6.2 (sliced string build)': {} };
    const MODES0 = process.env.ROUND === '5' ? { '1 thread': null, '0.5.1 way (neither)': { _file: false, _utf16: false, _join: false }, 'A alone (File)': { _utf16: false, _join: false }, '0.5.2 (B alone)': { _file: false, _join: false }, '0.6.0 (A + B)': { _join: false } }
      : { '0.5.2 (B)': { _file: false, _join: false }, '0.6.0 (A + B)': { _join: false }, 'C2 alone': { _file: false, _utf16: false }, '0.6.1 (A + B + C2)': {}, 'A + D 4 MB': { _utf16: false, _join: false, _slice: 4 * MB }, 'A + B + C2 + D 4 MB': { _slice: 4 * MB }, 'A + B + C2 + D 1 MB': { _slice: MB } };
    if (!MODES) MODES = MODES0;
    const names = Object.keys(MODES).filter((k) => !process.env.ONLY || JSON.parse(process.env.ONLY).includes(k)), ms = {}, page = {}, stall = {};
    for (const k of names) { ms[k] = []; page[k] = []; stall[k] = []; }
    for (let r = 0; r < REPS + 1; r++) for (const k of (r % 2 ? names.slice().reverse() : names)) {
      const v = await p.evaluate(async (o) => {
        // the longest stretch the page could not respond: a timer every 1 ms, the longest gap between ticks
        let last = performance.now(), worst = 0, on = true; const tick = () => { const n = performance.now(); if (n - last > worst) worst = n - last; last = n; if (on) setTimeout(tick, 1); }; setTimeout(tick, 1);
        await new Promise((ok) => setTimeout(ok, 5)); worst = 0; last = performance.now();
        const Tm = {}, t0 = performance.now(); let pg;
        if (!o) { TextColumns.parse(new Uint8Array(await B.arrayBuffer())); pg = performance.now() - t0; }
        else { const oo = Object.assign({ minBytes: 0, _timing: Tm }, o); if (oo.auto) delete oo.auto; else if (oo._slice === undefined) oo._slice = 0; await TextColumns.parseParallel(B, oo); pg = Tm.post + (Tm.merge - Tm.wait); }
        const wall = performance.now() - t0; on = false; const g = performance.now() - last; if (g > worst) worst = g;
        return [wall, pg, worst];
      }, MODES[k]);
      if (r) { ms[k].push(v[0]); page[k].push(v[1]); stall[k].push(v[2]); }
    }
    const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
    for (const k of names) rows.push({ file: kind + ' ' + mb + ' MB', mode: k, ms: med(ms[k]).toFixed(1), page: med(page[k]).toFixed(1), stall: med(stall[k]).toFixed(1), vs: (med(ms[process.env.ROUND === '5' ? '0.5.2 (B alone)' : process.env.ROUND === '6' ? '0.6.0 (A + B)' : '0.6.1'] || ms[names[0]]) / med(ms[k])).toFixed(2) });
  }
  srv.close();
  console.log(T.table(rows, [{ key: 'file', title: 'file (a Blob)', align: 'left' }, { key: 'mode', title: 'mode', align: 'left' }, { key: 'ms', title: 'wall ms' }, { key: 'page', title: 'page ms' }, { key: 'stall', title: 'longest stall ms' }, { key: 'vs', title: process.env.ROUND === '5' ? 'x faster than 0.5.2' : process.env.ROUND === '6' ? 'x faster than 0.6.0' : 'x faster than 0.6.1' }]));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ which, same, rows }));
  return bad.length === 0;
});
