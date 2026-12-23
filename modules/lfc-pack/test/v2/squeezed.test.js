// Copyright (c) 2026 LFC Foundry. MIT License.
// Pass/fail checks (no timing) for text and word codes squeezed value by value in quickOpen files (format 3, column feature 24):
// the same values from whole and scattered reads with and without WebAssembly, after edits, from the Python reader, and any
// changed byte of a squeezed piece found.
// node modules/lfc-pack/test/v2/squeezed.test.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), LP = require('../../lfc-pack.js'), T = LP.tables;
let sd = 11; const rnd = () => (sd = Math.imul(sd ^ sd >>> 15, 1 | sd) + 0x6D2B79F5 | 0, (sd >>> 0) / 4294967296);
const W = 'bright light moving slowly over the lake then gone in seconds two orange orbs hovering silent triangle north sky'.split(' ');
const say = (k) => { let s = ''; for (let i = 0; i < k; i++) s += (i ? ' ' : '') + W[rnd() * W.length | 0]; return s; };
const kinds = (f, h, c) => h.cols.find((x) => x.name === c).e.refs.map((r) => r[2] && f[r[0]] === 83 && f[r[0] + 1] === 81 ? String.fromCharCode(f[r[0] + 2]) : '-').join('');
(async () => {
  await LP.init(); T.pack({ a: [1] }); const K = T._core;
  for (const n of [1023, 1024, 4000, 65536, 65537, 140001]) {
    const F = (g) => Array.from({ length: n }, (_, i) => g(i)), C = {
      talk: F(() => say(1 + rnd() * 9 | 0)), holes: F((i) => i % 5 === 2 ? null : i % 7 === 0 ? '' : say(3) + ' ' + i), wide: F((i) => i % 997 === 5 ? say(3000) : say(2) + i), odd: F((i) => 'caf\u00e9 \u4e16\u754c \ud83d\ude80 ' + say(2) + ' ' + i % 5000),
      words: F(() => 'place ' + (rnd() * 700 | 0) + ' county road'), same: F(() => 'one word for every row'), two: F((i) => i % 2 ? 'yes' : 'no'), noise: F(() => (rnd() * 1e9 | 0).toString(36)), zero: F((i) => 'a\u0000b' + i % 3000 + '\u0000'), num: Float64Array.from({ length: n }, (_, i) => i / 4) };
    const f = T.pack(C, { quickOpen: true }), h = K.open(f); globalThis.__NOSQ = true; const old = T.pack(C, { quickOpen: true }); globalThis.__NOSQ = false;
    if (n >= 4000) { assert.ok(f.length < old.length * 0.8, 'smaller ' + n + ': ' + f.length + ' / ' + old.length); for (const k of ['talk', 'holes', 'wide', 'odd']) assert.ok(kinds(f, h, k).includes('T'), k + ' squeezed ' + n); assert.ok(kinds(f, h, 'words').includes('C'), 'word codes packed ' + n); }
    assert.deepStrictEqual(Buffer.from(T.pack(C)), Buffer.from((globalThis.__NOSQ = true, T.pack(C)))); globalThis.__NOSQ = false;   // the ordinary Save is not touched
    const sets = [[0], [n - 1], [0, 63, 64, 65, 127, 128, 128, 128, n - 2, n - 1], [5, 997 + 5], Array.from({ length: 60 }, () => Math.floor(rnd() * n)), Array.from({ length: 900 }, () => Math.floor(rnd() * n))].map((s) => Int32Array.from(s.filter((x) => x < n)).sort());
    const check = (g, D, why) => { for (const k in D) { for (const at of sets) { const s = K.readRowsAt(g.slice(), k, at, K.open(g.slice())); at.forEach((r, i) => { if (!Object.is(s[i], D[k][r])) assert.fail(why + ' ' + k + ' ' + n + ' row ' + r); }); } const v = K.readRows(g, k, 0, n, K.open(g)); for (let i = 0; i < n; i++) if (!Object.is(v[i], D[k][i])) assert.fail(why + ' whole ' + k + ' ' + n + ' row ' + i); } };
    check(f, C, 'squeezed'); globalThis.__NOSQW = true; check(f.slice(), C, 'no WebAssembly'); globalThis.__NOSQW = false; globalThis.__NOSQAT = true; check(f.slice(), C, 'whole pieces'); globalThis.__NOSQAT = false;
    if (n !== 65537) continue;
    const ed = T.edit(f), D = {}; for (const k in C) D[k] = C[k].slice(); for (const [k, r, v] of [['talk', 5, 'new text'], ['holes', 2, 'filled'], ['wide', 5, null], ['words', 9, 'a new place'], ['words', 65536, 'place 1 county road']]) { ed.set(k, r, v); D[k][r] = v; } check(ed.save(), D, 'after edits');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfcsq-')); try {   // Python: every value
      fs.writeFileSync(path.join(dir, 'f.lfcp'), f); fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(Object.assign({}, C, { num: Array.from(C.num) })));
      const r = cp.spawnSync('python3', ['-c', 'import sys,json;sys.path.insert(0,sys.argv[1]);import lfc_pack as L;t=L.read_table(sys.argv[2]+"/f.lfcp");w=json.load(open(sys.argv[2]+"/w.json"));bad=[k for k in w if list(t[k])!=w[k]];print("BAD" if bad else "OK",bad)', path.join(__dirname, '../../python'), dir], { encoding: 'utf8' }); if (/No module named/.test(r.stderr)) console.log('Python reader skipped: no zstandard package'); else assert.ok(/^OK/.test(r.stdout), 'Python reader: ' + r.stdout + String(r.stderr).slice(-600));
    } finally { fs.rmSync(dir, { recursive: true }); }
    let tried = 0; const at = sets[4];
    for (const k of ['talk', 'holes', 'wide', 'words']) for (const r of h.cols.find((x) => x.name === k).e.refs) {
      if (!r[2]) continue; const l = r[1], text = f[r[0] + 2] === 84, spots = [0, 2, 3, 4, 5, 8, 11, 12, 16, 17, l - 1, l >> 1].concat(text ? [6, 40, 271, 272, 300, 272 + 8 * f[r[0] + 4] + 2] : []);
      for (const s of spots) for (const bit of [1, 0x80]) { if (s >= l) continue; const d = f.slice(); d[r[0] + s] ^= bit; tried++; let hit = false;
        const hd = K.open(d); try { K.readRowsAt(d, k, at, hd); await K.checked(hd); } catch (e) { hit = /damaged/.test(e.message); if (!hit) throw e; } assert.ok(hit, 'scattered: change found ' + k + ' byte ' + s);
        const d2 = d.slice(); hit = false; try { K.readRows(d2, k, 0, n, K.open(d2)); } catch (e) { hit = /damaged/.test(e.message); if (!hit) throw e; } assert.ok(hit, 'whole: change found ' + k + ' byte ' + s); }
    }
    assert.ok(tried > 150, 'changes tried ' + tried);
  }
  console.log('squeezed text and codes: all checks passed'); process.exit(0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
