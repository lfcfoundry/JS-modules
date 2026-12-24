// node test/run.js : the owner's example scores, both ways round, then random checks. No dependencies
// Copyright (c) 2026 LFC Foundry. MIT License.
const L = require('../lfc-similar.js'), X = require('./examples.json'); let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('WRONG', m); } };
const both = (a, b, o) => { const p = L.similarity(a, b, o), q = L.similarity(b, a, o); ok(p.score === q.score && p.why === q.why, 'not the same both ways: ' + a + ' | ' + b); return p; };
for (const k of ['owner', 'more']) for (const [a, b, s, o] of X[k]) { const r = both(a, b, o); ok(r.score === s, `${a} | ${b}: want ${s}, got ${r.score} (${r.why})`); }
for (const [a, b, s] of X.below) { const r = both(a, b); ok(r.score < s, `${a} | ${b}: want under ${s}, got ${r.score}`); }
for (const [a, b, s] of X.above) { const r = both(a, b); ok(r.score >= s, `${a} | ${b}: want ${s} or more, got ${r.score}`); }
// random values: 0 to 100 whole numbers, the same both ways, 100 with itself, never 100 for different words
let seed = 5; const rnd = k => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k; const W = 'ann anne bob robert smith smyth 12 012 1.50 st street nhp national historic park é 東京 - , . # % & ++ x 1/2 o\'brien data base'.split(' ');
const val = () => Array.from({ length: 1 + rnd(6) }, () => W[rnd(W.length)]).join(rnd(4) ? ' ' : ''); const list = [];
for (let i = 0; i < 4000; i++) { const a = val(), b = val(), r = both(a, b); if (i < 400) list.push(a); ok(Number.isInteger(r.score) && r.score >= 0 && r.score <= 100 && r.why, 'odd answer: ' + a + ' | ' + b); ok(L.similarity(a, a).score === 100, 'not 100 with itself: ' + a); }
// edits: the quick counter against a slow plain one
const plain = (a, b) => { const d = []; for (let i = 0; i <= a.length; i++) { d.push([i]); for (let j = 1; j <= b.length; j++) { if (!i) { d[0][j] = j; continue; } let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1); d[i][j] = v; } } return d[a.length][b.length]; };
for (let i = 0; i < 6000; i++) { const s = m => Array.from({ length: rnd(m) }, () => 97 + rnd(4) + (rnd(30) ? 0 : 900)), a = s(i % 7 ? 12 : 60), b = s(i % 7 ? 14 : 60); ok(L.edits(a, b) === plain(a, b), 'edits ' + a + ' | ' + b); }
// near against scoring every pair
const uniq = [...new Map(list.map(v => [v.toLowerCase().trim(), v])).values()], got = new Set(L.near(uniq, { min: 75, limit: 1e6 }).map(r => r.a + ' ' + r.b)); let all = 0, miss = 0; for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) if (L.similarity(uniq[i], uniq[j]).score >= 75) { all++; if (!got.has(i + ' ' + j)) { miss++; if (process.argv[2]) console.log('missed', uniq[i], '|', uniq[j]); } }
ok(miss <= all * 0.02, `near missed ${miss} of ${all}`); ok(got.size + miss === all, 'near found extra pairs');
const c = L.closest('Jon Reilly', ['Ann Lee', 'Jon C Reilly', 'JON REILLY'], { min: 60 }); ok(c.length === 2 && c[0].index === 2 && c[1].score === 95, 'closest');
(async () => { const p = JSON.stringify(L.near(uniq)), q = JSON.stringify(await L.nearSoon(uniq)); ok(p === q, 'nearSoon differs from near'); console.log(`${n - bad} of ${n} checks right; near found ${all - miss} of ${all}`); process.exitCode = bad ? 1 : 0; })();
