#!/usr/bin/env node
// Copyright (c) 2026 LFC Foundry. MIT License.
// text-columns: text that is not valid UTF-8 (Windows-1252 files, half characters, stray bytes, byte order marks inside cells) must read the same through the helpers as on the page.
// Every kind of damage is put at field starts, field ends, line ends and all around the places where the file is cut into pieces. The page's own answer is also checked against the browser's decoder.
// Run: node tests/text-columns-bad-bytes-browser.js <chromium|firefox|webkit>     Env: TC (another build of text-columns.js), RANDOM (made-up files, default 60)
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const file = process.env.TC || path.resolve(__dirname, '../modules/text-columns/text-columns.js'), RANDOM = +(process.env.RANDOM || 60);
T.main(async (b) => {
  const srv = await T.serve({ '/tc.js': fs.readFileSync(file, 'utf8'), '/page.html': '<!doctype html><meta charset=utf-8><title>t</title><script src="/tc.js"></script>' });
  const p = await b.newPage(); await p.goto(srv.base + '/page.html');
  const r = await p.evaluate(async (RANDOM) => {
    const N = 3; TextColumns.warm(N);
    const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { ignoreBOM: true }), bad = [], used = new Set(); let tried = 0, damaged = 0;
    let s = 11; const rnd = (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor(s / 4294967296 * n); };
    const DAMAGE = [[0xE9], [0x80], [0xFF], [0xC3], [0xC0, 0x80], [0xE2, 0x82], [0xE0, 0x80, 0x80], [0xED, 0xA0, 0x80], [0xF0, 0x9F, 0x8C], [0xF0, 0x80, 0x80, 0x80], [0xF4, 0x90, 0x80, 0x80], [0xF5, 0x80], [0xEF, 0xBB, 0xBF], [0xEF, 0xBB], [0xC3, 0xA9, 0xA9], [0x93, 0x94, 0x85], [0xE2, 0x82, 0xE2, 0x82, 0xAC], [0xF0, 0x9F, 0xC3, 0xA9]];
    const diff = (A, B) => {
      if (A.count !== B.count || A.columns.length !== B.columns.length) return 'count or columns';
      for (let j = 0; j < A.columns.length; j++) { const x = A.columns[j], y = B.columns[j]; if (x.type !== y.type || x.name !== y.name) return 'type or name of column ' + j; for (let i = 0; i < A.count; i++) if (!Object.is(x.values[i], y.values[i])) return 'column ' + j + ' row ' + i + ': ' + JSON.stringify(x.values[i]) + ' / ' + JSON.stringify(y.values[i]); }
      return '';
    };
    const gzip = async (u) => new Blob([await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()]);
    async function check(name, u, simple) {
      damaged++; const ref = TextColumns.parse(u);
      if (simple) {   // no quote marks: the browser's own decoder and a plain split give the right answer
        const cut = (x) => x.charCodeAt(0) === 0xFEFF ? x.slice(1) : x, lines = dec.decode(u).split('\n'); lines.pop(); tried++;   // a byte order mark at the start of a cell is left out (text-columns' own rule)
        if (lines.length - 1 !== ref.count) bad.push(name + ' page: count');
        else for (let i = 1; i < lines.length; i++) { const c = lines[i].split(',').map(cut); if (String(ref.columns[0].values[i - 1]) !== c[0] || ref.columns[1].values[i - 1] !== c[1] || ref.columns[2].values[i - 1] !== c[2]) { bad.push(name + ' page: row ' + (i - 1)); break; } }
      }
      const z = await gzip(u);
      for (const [way, x, o] of [['bytes', u, {}], ['file', new Blob([u]), {}], ['zipped', z, {}], ['zipped, lazy', z, { lazy: true }], ['file, two columns', new Blob([u]), { columns: ['b', 'c'] }]]) {
        tried++; const want = o.columns ? TextColumns.parse(u, o) : ref, got = await TextColumns.parseParallel(x, Object.assign({ minBytes: 0, workers: N }, o)); used.add(got.workers);
        const d = diff(want, got); if (d) bad.push(name + ' ' + way + ': ' + d);
      }
    }
    const join = (parts) => { const a = parts.map((x) => typeof x === 'string' ? enc.encode(x) : new Uint8Array(x)), u = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { u.set(x, at); at += x.length; } return u; };
    for (let k = 0; k < DAMAGE.length; k++) for (const [where, before, after] of [['field start', '', 'x'], ['field end', 'x', ''], ['alone', '', '']]) for (const quoted of [false, true]) {
      const q = quoted ? '"' : '', parts = ['a,b,c\n'];   // the damage is in every row, in the middle column and right before the line end, so also beside every cut
      for (let i = 0; i < 240; i++) parts.push(i + ',' + q + before, DAMAGE[k], after + (quoted ? '""' : '') + q + ',é' + before, DAMAGE[k], after + '\n');
      await check('damage ' + DAMAGE[k].map((x) => x.toString(16)).join(' ') + ' ' + where + (quoted ? ' quoted' : ''), join(parts), !quoted);
    }
    for (const bad of [[], [0xE9]]) await check('byte order mark first in every row' + (bad.length ? ', not UTF-8' : ''), join(['a,b,c\n', ...Array.from({ length: 400 }, (_, i) => [[0xEF, 0xBB, 0xBF], 'r' + i + ',', [0xEF, 0xBB, 0xBF], ',é', bad, '\n']).flat()]), true);
    for (let f = 0; f < RANDOM; f++) {   // any bytes at all beside plain text, so every kind of half character meets every other
      const parts = ['a,b,c\n'], hot = 1 + rnd(12);
      const cell = () => { const c = [120]; for (let n = rnd(9); n--;) { let x = rnd(hot) ? 97 + rnd(26) : 128 + rnd(128); c.push(x); } return c; };
      for (let i = 0; i < 300; i++) parts.push(i + ',', cell(), ',', cell(), '\n');
      await check('random ' + f, join(parts), true);
    }
    return { tried, damaged, bad: bad.slice(0, 8), wrong: bad.length, helpers: [...used] };
  }, RANDOM);
  srv.close();
  console.log(r.damaged + ' damaged files, ' + r.tried + ' comparisons, differ: ' + (r.wrong ? r.wrong + ': ' + r.bad.join('; ') : 'none') + ' (helpers used: ' + r.helpers.join(', ') + ')');
  return r.wrong === 0 && r.helpers.every((n) => n > 1);
});
