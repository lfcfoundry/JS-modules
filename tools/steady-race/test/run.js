// steady-race checks (Node, pass/fail only; speed numbers come from the test browsers). Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('../steady-race.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
(async () => {
  ok(S.version === '1.0.0' && S.api === 1, 'version label');
  ok(S.median([3, 1, 2]) === 2 && S.median([1, 2, 3, 4]) === 2.5, 'median');
  ok(S.lowMean([5, 1, 2, 9], 2) === 1.5, 'mean of the fastest');
  // compare: b twice as slow every round -> ratio 2, tiny error
  const c = S.compare({ name: 'a', samples: [1, 1.1, 0.9, 1, 1] }, { name: 'b', samples: [2, 2.2, 1.8, 2, 2] });
  ok(Math.abs(c.ratio - 2) < 1e-9 && c.err < 0.01, 'paired ratio cancels round-to-round drift');
  // one wild round barely moves the middle-half mean
  const w = S.compare({ samples: [1, 1, 1, 1, 1, 1, 1, 1] }, { samples: [1, 1, 1, 5, 1, 1, 1, 1] });
  ok(Math.abs(w.ratio - 1) < 1e-9, 'one interrupted round is ignored');
  // a race: before() runs before every batch, untimed; rounds stop at maxRounds; jobs and comparisons line up
  let befores = 0;
  const spin = (k) => () => { let s = 0; for (let i = 0; i < k; i++) s += i; return s; };
  const r = await S.race([{ name: 'a', run: spin(2e4) }, { name: 'b', run: spin(2e4), before: () => { befores++; } }, { name: 'c', run: () => Promise.resolve(spin(2e4)()) }], { minMs: 5, rounds: 3, maxRounds: 5, target: 1e-9 });
  ok(r.jobs.length === 3 && r.vs.length === 2 && r.vs[1].b === 'c', 'three jobs, two comparisons');
  ok(r.rounds === 5 && r.jobs.every((j) => j.samples.length === 5), 'keeps going to maxRounds when never sure');
  ok(befores >= 12, 'before() runs before the cold call, the warm-up and both batches of every mirrored round');
  ok(r.jobs.every((j) => j.reps >= 1 && j.first > 0 && j.steady > 0), 'reps, first and steady are filled');
  const q = await S.race([{ name: 'a', run: spin(1e4) }, { name: 'b', run: spin(1e4) }], { minMs: 2, rounds: 3, maxRounds: 31, target: 10 });
  ok(q.rounds === 3, 'stops at the fewest rounds once sure');
  let stop = false; const st = await S.race([{ name: 'a', run: spin(1e3) }, { name: 'b', run: spin(1e3) }], { minMs: 1, rounds: 9, onRound: (k) => { if (k === 2) stop = true; }, stop: () => stop });
  ok(st.rounds === 2, 'stop() ends early');
  // testers that inline the file keep it identical
  const root = path.join(__dirname, '..', '..', '..'), src = fs.readFileSync(path.join(__dirname, '..', 'steady-race.js'), 'latin1');
  for (const f of ['testers/lfc-laptop-tester-3.html']) {
    const s = fs.readFileSync(path.join(root, f), 'latin1'), a = s.indexOf('keep identical */\n'), b = s.indexOf('/* steady-race END */');
    ok(a > 0 && b > a && s.slice(a + 'keep identical */\n'.length, b) === src, f + ' carries an identical copy');
  }
  console.log('steady-race: ' + n + ' checks passed');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
