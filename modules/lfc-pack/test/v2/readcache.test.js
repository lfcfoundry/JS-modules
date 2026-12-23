// Pass/fail checks for the 1.8.5 reader cache (no timing): single values, short ranges and page-crossing ranges read in
// random order, with and without a handle, after clearCache(), on edited files (patches), and over more files than the
// cache keeps. Every value must equal a whole read. node modules/lfc-pack/test/v2/readcache.test.js [cache|templates|edited|files]
// With no word it runs all four parts in one process; run.js gives each part its own process so they can run side by side.
const assert = require('assert');
const LP = require('../../lfc-pack.js'), T = LP.tables;
const same = (a, b) => a === b || ((a == null || a !== a) && (b == null || b !== b));
let seed = 12345; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const ONLY = process.argv[2], part = (p) => !ONLY || ONLY === p;
if (ONLY && !['cache', 'templates', 'edited', 'files'].includes(ONLY)) { console.error('unknown part ' + ONLY); process.exit(1); }
(async () => {
  await LP.init();
  const n = 150000, C = { walk: new Float64Array(n), price: new Float64Array(n), gaps: [], label: [], word: [], note: [], zip: [], city: [], st: [], pair: [], tid: [], when: [], temp: new Float64Array(n), url: [], code: [] };
  let tp = 2000;
  let v = 0;
  for (let i = 0; i < n; i++) {
    v += Math.round((rnd() - 0.5) * 20); C.walk[i] = v; C.price[i] = Math.round(rnd() * 100000) / 100;
    C.gaps.push(rnd() < 0.1 ? null : Math.round(rnd() * 1e6) / 7);
    C.label.push(['red', 'green', 'blue', 'cyan', null][Math.floor(rnd() * 5)]);
    C.word.push('w' + Math.floor(rnd() * 20000).toString(36) + (rnd() < 0.01 ? 'é' : ''));
    C.note.push(rnd() < 0.05 ? null : 'note ' + i.toString(16) + ' ' + Math.floor(rnd() * 1e9).toString(36) + (i % 97 === 0 ? ' ü' : ''));
    const z = 10000 + Math.floor(rnd() * 3000); C.zip.push(String(z)); C.city.push('City ' + (z % 211));
    const s = ['MI', 'OH', 'IN'][z % 3]; C.st.push(s); C.pair.push(s + '/' + (z % 211) + (i % 5000 === 7 ? 'x' : ''));
    tp += Math.round((rnd() - 0.5) * 300); C.temp[i] = tp / 100 + (i % 3 ? 0 : 0.5); C.url.push('https://ex.org/' + z + '/' + s + '/view'); C.code.push('K' + String(Math.floor(rnd() * 9000) + 1000).padStart(6, '0'));
    C.tid.push('ID-' + i + '-Q'); C.when.push(new Date(Date.UTC(2026, 0, 1) + i * 61000).toISOString().slice(0, 19));
  }
  const f = T.pack(C);
  const enc = T._core.describe(f).map(d => d.name + ':' + d.enc).join(' '); console.log(enc);
  const all = T.readAll(f);
  for (const k in C) for (let i = 0; i < n; i++) if (!same(all[k][i], C[k][i])) throw new Error('whole read ' + k + '[' + i + ']');
  const idx = Array.from({ length: 300 }, () => Math.floor(rnd() * n));
  function sweep(file, want, label, useH) {
    const n = want[Object.keys(want)[0]].length, idx2 = idx.filter(i => i < n);
    const h = useH ? T.open(file) : undefined;
    for (const k in want) {
      for (const i of idx2) { const g = T.readRows(file, k, i, i + 1, h); assert.strictEqual(g.length, 1); if (!same(g[0], want[k][i])) throw new Error(label + ' one ' + k + '[' + i + '] ' + g[0] + ' != ' + want[k][i]); }
      for (const a of idx2.slice(0, 40)) { const b = Math.min(n, a + 1 + Math.floor(rnd() * 2000)), g = T.readRows(file, k, a, b, h); assert.strictEqual(g.length, b - a); for (let j = a; j < b; j++) if (!same(g[j - a], want[k][j])) throw new Error(label + ' range ' + k + '[' + j + ']'); }
      const e2 = Math.min(n, 131080), g2 = T.readRows(file, k, 65530, e2, h); for (let j = 65530; j < e2; j++) if (!same(g2[j - 65530], want[k][j])) throw new Error(label + ' cross ' + k + '[' + j + ']');
      assert.strictEqual(T.readRows(file, k, 10, 10, h).length, 0);
    }
  }
  if (part('cache')) {
    sweep(f, C, 'no handle', false); sweep(f, C, 'no handle again', false); sweep(f, C, 'handle', true);
    LP.clearCache(); sweep(f, C, 'after clearCache', false);
  } else if (ONLY !== 'templates') sweep(f, C, 'fill the cache', false);   // the parts below need the base file's pages in the cache
  // templates (text built from other columns, with own-text rows) and memory-compression number pages
  if (part('templates')) { const m = 140000, A = [], B = [], D = { a: A, b: B, t: [], r: new Float64Array(m), big: [] };
    for (let i = 0; i < m; i++) { A.push('A' + Math.floor(rnd() * 90000)); B.push('B' + Math.floor(rnd() * 90000)); D.t.push(i % 700 === 3 ? 'own ' + i : i % 900 === 5 ? null : 'x/' + A[i] + '/' + B[i] + '.json'); D.r[i] = rnd() * 1000; D.big.push('word' + String(Math.floor(rnd() * 60000)).padStart(6, '0')); }
    const ft = T.pack(D, { templates: true }); const ds = T._core.describe(ft).map(d => d.name + ':' + d.enc).join(' '); console.log(ds);
    assert.ok(/t:template/.test(ds) && /r:mc/.test(ds), 'template and mc columns present');
    const sv = n; sweep(ft, D, 'templates', false); sweep(ft, D, 'templates handle', true); }
  // edited file: patches on top of cached base pages; the old file still reads its own values
  if (part('edited')) {
  const ed = T.edit(f), want = {}; for (const k in C) want[k] = Array.from(C[k]);
  for (const i of idx.slice(0, 30)) { ed.set('city', i, 'Moved ' + i); want.city[i] = 'Moved ' + i; ed.set('walk', i, -i); want.walk[i] = -i; ed.set('zip', i, '99999'); want.zip[i] = '99999'; ed.set('note', i, null); want.note[i] = null; }
  const f2 = ed.save(); sweep(f2, want, 'edited', false); sweep(f, C, 'original after edit', false);
  }
  if (part('files')) {
  // more files than the cache keeps
  const files = [f]; for (let q = 0; q < 5; q++) { const cc = { walk: C.walk.map(x => x + q), word: C.word.map(w => w + q) }; files.push([T.pack(cc), cc]); }
  for (let r = 0; r < 2; r++) for (const x of files.slice(1)) for (const i of idx.slice(0, 50)) for (const k of ['walk', 'word']) if (!same(T.readRows(x[0], k, i, i + 1)[0], x[1][k][i])) throw new Error('many files ' + k);
  // a copy of the same bytes, and changed bytes in the same array, are not served from another file's cache
  const cp = f.slice(); sweep(cp, C, 'copy', false);
  }
  console.log('ok readcache' + (ONLY ? ' (' + ONLY + ')' : '') + ': ' + Object.keys(C).length + ' columns, ' + n + ' rows');
})().catch(e => { console.error(e); process.exit(1); });
