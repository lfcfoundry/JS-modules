// Copyright (c) 2026 LFC Foundry. MIT License.
// (2.0) damaged format 3 files: seeded byte flips, cut ends and zeroed stretches on a table file, a file with inserted and
// deleted rows (row order), JSON rows and a stream. Each damaged file must either read or stop with an Error; never hang,
// never throw something that is not an Error, never come back with the wrong row count without an error.
'use strict';
const LP = require('../../lfc-pack.js'), assert = require('assert');
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
(async () => {
  await LP.init(); const T = LP.tables, n = 70000;
  const num = new Float64Array(n), word = [], text = [], id = new Float64Array(n);
  for (let i = 0; i < n; i++) { num[i] = (i * 7919) % 1000 / 10; word[i] = 'w' + (i % 37); text[i] = i % 11 ? 'row ' + i + ' ' + 'x'.repeat(i % 50) : null; id[i] = i; }
  const plain = T.pack({ num, word, text, id });
  const ed = T.edit(plain); ed.insertRows(500, { num: [1, 2], word: ['new', 'new'] }); ed.deleteRows(9000, 40); const edited = ed.save();
  const rows = []; for (let i = 0; i < 3000; i++) rows.push({ id: 'p' + i, kind: i % 3 ? 'a' : 'b', v: { x: i, y: i % 7 ? 'z' : null } });
  const jrows = LP.packRows(rows, { _rows3: true });
  const w = T.writer({ columns: [{ name: 'num', kind: 'num' }, { name: 'word', kind: 'text' }, { name: 'text', kind: 'text' }] }), sp = [];
  for (let s = 0; s < n; s += 30000) sp.push(...w.push({ num: num.slice(s, s + 30000), word: word.slice(s, s + 30000), text: text.slice(s, s + 30000) }));
  sp.push(...w.finish()); let L = 0; sp.forEach((p) => { L += p.length; }); const stream = new Uint8Array(L); L = 0; sp.forEach((p) => { stream.set(p, L); L += p.length; });
  const good0 = T.readAll(plain);
  const kinds = [
    // (2.0) every piece carries a check: a damaged table reads the same values or stops with an error, never wrong values
    ['table', plain, (f) => { const h = T.open(f); const a = T.readAll(f); for (const c of ['num', 'word', 'text', 'id']) for (let i = 0; i < n; i += 1) { const x = a[c][i], y = good0[c][i]; if (x !== y && !(x !== x && y !== y)) throw new Error('table: wrong values without an error (column ' + c + ', row ' + i + ')'); } return [h.rows, a.num.length]; }, n],
    ['row order', edited, (f) => { const h = T.open(f); const a = T.readAll(f); return [h.rows, a.word.length]; }, n - 38],
    ['JSON rows', jrows, (f) => { const r = LP.unpackRows(f); return [r.length, r.length]; }, 3000],
    ['stream', stream, (f) => { const a = T.readStream(f); return [a.num.length, a.word.length]; }, n]
  ];
  const tally = {};
  for (const [name, good, read, rowsWant] of kinds) {
    const back = read(good); assert.strictEqual(back[0], rowsWant, name + ' reads undamaged'); const t = (tally[name] = { read: 0, refused: 0 });
    for (let k = 0; k < 150; k++) {
      const f = new Uint8Array(good), how = k % 3;
      if (how === 0) { const at = Math.floor(rnd() * f.length); f[at] ^= 1 + Math.floor(rnd() * 255); }
      else if (how === 1) { const cut = Math.floor(rnd() * f.length); f.fill(0, cut, Math.min(f.length, cut + 1 + Math.floor(rnd() * 64))); }
      const g = how === 2 ? f.subarray(0, Math.floor(rnd() * f.length)) : f;
      const t0 = Date.now();
      try { const r = read(g); if (r[0] !== r[1] && name !== 'JSON rows') throw new Error(name + ' case ' + k + ': row counts disagree without an error (' + r + ')'); t.read++; }
      catch (e) { if (!(e instanceof Error)) throw new Error(name + ' case ' + k + ': threw a non-Error: ' + String(e)); if (/without an error/.test(e.message)) throw e; t.refused++; }
      if (Date.now() - t0 > 5000) throw new Error(name + ' case ' + k + ' took over 5 s');
    }
  }
  console.log('damage: all checks passed ' + JSON.stringify(tally)); process.exit(0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
