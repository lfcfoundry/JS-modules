/* Copyright (c) 2026 LFC Foundry. MIT License. Checks the distributions and the Monte Carlo walkers of walker-sim against exact answers. Run: node modules/walker-sim/test/run.js [walker-sim.min.js] */
const path = require('path');
const S = require(path.resolve(process.argv[2] || path.join(__dirname, '..', 'walker-sim.js')));   // another copy (for example walker-sim.min.js) can be given as the first argument
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };

// 1. each distribution has the mean and variance it claims (200k draws)
const cases = [['normal', 10, 3], ['lognormal', 10, 4], ['poisson', 4.5], ['poisson', 120], ['binomial', 20, 0.3], ['binomial', 400, 0.45], ['negbinomial', 6, 5], ['geometric', 4], ['exponential', 7], ['gamma', 5, 2], ['gamma', 0.6, 0.8], ['weibull', 3, 1.7], ['beta', 0.3, 0.1], ['uniform', 2, 9], ['triangular', 1, 2, 7], ['pareto', 2, 4], ['dunif', 1, 6]];
for (const [d, a, b, c] of cases) {
  const r = S.makeRng(12345), f = S.DRAW[d], N = 200000; let s = 0, q = 0;
  for (let i = 0; i < N; i++) { const x = f(r, a, b, c); s += x; q += x * x; }
  const mean = s / N, v = q / N - mean * mean, m = S.moments(d, a, b, c);
  const tolM = 0.02 * Math.max(1, Math.abs(m.mean)) + 3 * Math.sqrt(m.variance / N), tolV = 0.06 * Math.max(0.5, m.variance) + (d === 'pareto' ? 1 : 0);
  ok(Math.abs(mean - m.mean) < tolM && Math.abs(v - m.variance) < tolV, `${d}(${a}${b !== undefined ? ',' + b : ''}${c !== undefined ? ',' + c : ''}) mean ${mean.toFixed(3)} vs ${m.mean.toFixed(3)}, variance ${v.toFixed(3)} vs ${m.variance.toFixed(3)}`);
}

// 2. walkers agree with the exact answer, and batches do not change the result
const mk = (ids, edges) => ({ start: ids[0], nodes: ids, links: edges.map(([from, to, weight]) => ({ from, to, weight })) });
const g = mk(['s', 'a', 'b', 'x', 'y', 'z'], [['s', 'a', 3], ['s', 'b', 1], ['a', 'x', 2], ['a', 'y', 2], ['b', 'y', 1], ['b', 'z', 3], ['a', 'b', 1]]);
const P = S.graph(g);
const cfg = { seed: 7, trials: 40000, rule: 'weights', weights: P.w };
const ex = S.exactEndpoints(P, cfg), sim = S.create(P, cfg); sim.run(1e9, 1e9); const r = sim.snapshot();
ok(ex && r.endpoints.length === ex.ends.length, 'same ends as the exact solver');
let worst = 0; r.endpoints.forEach((e, k) => { worst = Math.max(worst, Math.abs(e.share - ex.p[k])); ok(ex.p[k] >= e.lo - 1e-9 && ex.p[k] <= e.hi + 1e-9, `exact ${ex.p[k].toFixed(4)} inside the 95% range ${e.lo.toFixed(4)}..${e.hi.toFixed(4)} for ${e.id}`); });
ok(worst < 0.01, 'worst gap to the exact odds ' + worst.toFixed(4));
const s1 = S.create(P, cfg); while (!s1.run(137, 1e9).done); const s2 = S.create(P, cfg); s2.run(1e9, 1e9);
ok(JSON.stringify(s1.snapshot().endpoints.map(e => e.count)) === JSON.stringify(s2.snapshot().endpoints.map(e => e.count)), 'cutting the run into batches gives identical counts');

// since 2.5.1: with uncertain weights and many walkers per trial, a precise-enough stop waits for 30 trials and few trials give wide ranges
{
  const G = S.graph({ links: [{ from: 's', to: 'x', weight: 3 }, { from: 's', to: 'y', weight: 7 }] }), c = { linkWeight: { dist: 'gamma', a: [3, 7], b: [1.5, 2] }, arrivals: { dist: 'fixed', a: 200 } };
  let early = 1e9, inside = 0;
  for (let s = 1; s <= 200; s++) { const q = S.create(G, Object.assign({ seed: s * 7919, trials: 1e6, precision: 0.02 }, c)); q.run(1e9, 1e9); const n = q.snapshot(), e = n.endpoints.find(x => x.id === 'x'); early = Math.min(early, n.trials); if (e.lo <= 0.2972 && 0.2972 <= e.hi) inside++; }
  ok(early >= 30 && inside >= 180, 'uncertain weights: stops after ' + early + ' trials at the least, truth inside the range ' + inside + ' of 200 times');
  const one = S.create(G, Object.assign({ seed: 1, trials: 1 }, c)); one.run(1e9, 1e9); const e1 = one.snapshot().endpoints[0];
  ok(e1.lo === 0 && e1.hi === 1, 'uncertain weights: one trial says nothing about their spread, so the range is 0 to 1');
}

// 3. arrivals from a distribution, uncertain weights, costs
const cfg2 = { seed: 3, trials: 3000, arrivals: { dist: 'poisson', a: 12 }, linkWeight: { dist: 'gamma', a: P.w, b: Float64Array.from(P.w, w => w * 0.5) }, linkCost: { dist: 'lognormal', a: 5, b: 2 }, rule: 'weights', weights: P.w };
const s3 = S.create(P, cfg2); s3.run(1e9, 1e9); const r3 = s3.snapshot();
ok(Math.abs(r3.walkers / r3.trials - 12) < 0.3, 'Poisson arrivals average ' + (r3.walkers / r3.trials).toFixed(2) + ' walkers per trial');
ok(r3.cost && r3.cost.mean > 5 && r3.cost.p95 > r3.cost.p5, 'cost spread is reported: ' + (r3.cost ? r3.cost.p5.toFixed(1) + ' to ' + r3.cost.p95.toFixed(1) : 'none'));
ok(r3.endpoints[0].perTrial.sd > 0, 'per-trial counts vary');

// 4. sweep
const sw = S.sweep(P, cfg, { what: 'items', top: 10 });
ok(sw.ok && sw.rows.length >= 2 && sw.rows[0].shift >= sw.rows[sw.rows.length - 1].shift, 'what-if sweep ranks items; most important is ' + (sw.rows[0] && sw.rows[0].id) + ' (shift ' + (sw.rows[0] && sw.rows[0].shift.toFixed(3)) + ')');
// cap on a loop
const lg = mk(['s', 'a', 'e'], [['s', 'a', 1], ['a', 's', 9], ['a', 'e', 1]]);
const PL = S.graph(lg), sl = S.create(PL, { seed: 1, trials: 5000, rule: 'weights', weights: PL.w, stepCap: 400 }); sl.run(1e9, 1e9);
ok(sl.snapshot().endpoints[0].share > 0.99, 'walkers escape a loop');
// the normal generator (ziggurat): moments and tails of 4 million draws, and the run never repeats across trials
{
  const r = S.rngFor(7, 3), N = 4e6; let m1 = 0, m2 = 0, m4 = 0, t3 = 0, t4 = 0;
  for (let i = 0; i < N; i++) { const x = r.normal(); m1 += x; m2 += x * x; m4 += x * x * x * x; const a = Math.abs(x); if (a > 3) t3++; if (a > 4) t4++; }
  const e3 = 0.0026998 * N, e4 = 6.334e-5 * N;
  ok(Math.abs(m1 / N) < 0.004 && Math.abs(m2 / N - 1) < 0.006 && Math.abs(m4 / N - 3) < 0.05, 'normal draws: mean ' + (m1 / N).toFixed(4) + ', variance ' + (m2 / N).toFixed(4) + ', fourth moment ' + (m4 / N).toFixed(3));
  ok(Math.abs(t3 - e3) < 5 * Math.sqrt(e3) && Math.abs(t4 - e4) < 5 * Math.sqrt(e4), 'normal draws: tails beyond 3 and 4 standard deviations are ' + t3 + ' and ' + t4 + ' (expected ' + Math.round(e3) + ' and ' + Math.round(e4) + ')');
  ok(S.rngFor(7, 3).normal() === S.rngFor(7, 3).normal() && S.rngFor(7, 3).normal() !== S.rngFor(7, 4).normal(), 'normal draws repeat for the same seed and trial and differ across trials');
}
{   // the exponential ziggurat and the Poisson walk along the cumulative odds
  const r = S.makeRng(99), N = 4e6; let s = 0, q = 0, t1 = 0, t3 = 0, t8 = 0, neg = 0;
  for (let i = 0; i < N; i++) { const x = r.exponential(); s += x; q += x * x; if (x > 1) t1++; if (x > 3) t3++; if (x > 8) t8++; if (x < 0) neg++; }
  const m = s / N, v = q / N - m * m, e1 = N * Math.exp(-1), e3 = N * Math.exp(-3), e8 = N * Math.exp(-8);
  ok(Math.abs(m - 1) < 0.004 && Math.abs(v - 1) < 0.02 && neg === 0, 'exponential draws: mean ' + m.toFixed(4) + ', variance ' + v.toFixed(4));
  ok(Math.abs(t1 - e1) < 5 * Math.sqrt(e1) && Math.abs(t3 - e3) < 5 * Math.sqrt(e3) && Math.abs(t8 - e8) < 5 * Math.sqrt(e8) + 3, 'exponential draws: tails beyond 1, 3 and 8 are ' + t1 + ', ' + t3 + ', ' + t8 + ' (expected ' + Math.round(e1) + ', ' + Math.round(e3) + ', ' + Math.round(e8) + ')');
  ok(S.rngFor(7, 3).exponential() === S.rngFor(7, 3).exponential(), 'exponential draws repeat for the same seed and trial');
  for (const lam of [0.2, 1, 7, 29.5]) {
    const rp = S.makeRng(5), M = 1e6; let ps = 0, pq = 0, p0 = 0; for (let i = 0; i < M; i++) { const x = S.DRAW.poisson(rp, lam); ps += x; pq += x * x; if (x === 0) p0++; }
    const pm = ps / M, pv = pq / M - pm * pm, e0 = M * Math.exp(-lam);
    ok(Math.abs(pm - lam) < 5 * Math.sqrt(lam / M) && Math.abs(pv - lam) < 0.02 * lam + 0.01 && Math.abs(p0 - e0) < 5 * Math.sqrt(e0) + 3, 'poisson ' + lam + ': mean ' + pm.toFixed(3) + ', variance ' + pv.toFixed(3) + ', zeros ' + p0 + ' (expected ' + Math.round(e0) + ')');
  }
}

// graph(): plain input in, the compact graph out
{
  const Pg = S.graph({ links: [{ from: 'in', to: 'a', weight: 3 }, { from: 'in', to: 'b' }, { from: 'a', to: 'out', weight: -2 }, { from: 'b', to: 'out', weight: 'x' }] });
  ok(Pg.n === 4 && Pg.m === 4 && Pg.nodes.map(n => n.id).join() === 'in,a,b,out', 'items that only appear in links are added, in order of appearance');
  ok(Array.from(Pg.w).join() === '3,1,1,1', 'a missing, negative or non-numeric weight counts as 1: ' + Array.from(Pg.w));
  ok(Pg.nodes[Pg.start].id === 'in', 'the start is the item nothing points to');
  ok(S.graph({ nodes: [{ id: 'x', label: 'Ex' }, 'y'], links: [{ from: 'x', to: 'y' }], start: 'y' }).start === 1, 'a named start is used and labels are kept');
  let threw = ''; try { S.graph({ links: [{ from: 'a', to: 'b' }], start: 'nope' }); } catch (e) { threw = e.message; }
  ok(/not in the graph/.test(threw), 'an unknown start is refused in plain words: ' + threw);
  threw = ''; try { S.graph({ links: [{ from: '__proto__', to: 'b' }] }); } catch (e) { threw = e.message; }
  ok(/cannot be used/.test(threw), 'a name that could poison an object is refused');
  const Pd = S.graph({ links: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'c', to: 'd' }] }), sd = S.create(Pd, { seed: 1, trials: 4000 }); sd.run(1e9, 1e9);
  const shares = sd.snapshot().endpoints.map(e => e.share); ok(Math.abs(shares[0] - 0.5) < 0.03 && Math.abs(shares[0] + shares[1] - 1) < 1e-9, 'a fair fork splits about half and half: ' + shares.map(x => x.toFixed(3)));
  ok(S.exactEndpoints(Pd, {}).p.every(p => Math.abs(p - 0.5) < 1e-12), 'the exact odds of the fair fork are exactly half each');
}

// ---- 2.0.0 ----
const mkg = (n, edges, start) => S.graph({ links: edges.map(([from, to, weight]) => ({ from, to, weight })), start });
const run = (P, cfg) => { const q = S.create(P, cfg); q.run(1e9, 1e9); return q; };

// an item whose ways on all weigh 0 has no way on: the walkers stop there, as the exact solver says
{
  const Pz = mkg(0, [['s', 'a', 1], ['s', 'b', 1], ['a', 'x', 1], ['a', 'y', 1], ['b', 'z', 1]], 's');
  const wz = Float64Array.from(Pz.w); for (let e = 0; e < Pz.m; e++) if (Pz.nodes[Pz.from[e]].id === 'a') wz[e] = 0;
  const cz = { seed: 4, trials: 400, arrivals: { dist: 'fixed', a: 100 }, rule: 'weights', weights: wz }, rz = run(Pz, cz).snapshot(), exz = S.exactEndpoints(Pz, cz);
  const share = id => rz.endpoints.find(e => e.id === id).share;
  ok(Math.abs(rz.stuckShare - 0.5) < 0.02 && share('x') === 0 && share('y') === 0 && Math.abs(exz.stuck - 0.5) < 1e-12 && Math.abs(share('z') - exz.p[exz.ends.map(v => Pz.nodes[v].id).indexOf('z')]) < 0.02,
    'walkers stop at an item whose ways on all weigh 0: stuck ' + rz.stuckShare.toFixed(3) + ' (exact ' + exz.stuck.toFixed(3) + '), x and y get none');
}
// the exact solver goes round a loop until it settles, or solves it directly, and says which
{
  const Pl = mkg(0, [['s', 'a', 1], ['a', 's', 9999], ['a', 'e', 1]], 's'), xl = S.exactEndpoints(Pl, { rule: 'weights', weights: Pl.w });
  ok(xl.converged && Math.abs(xl.p[0] - 1) < 1e-9 && xl.error < 1e-9, 'a loop that needs about 20,000 rounds still gives exactly 1: ' + xl.p[0] + ' (' + xl.method + ', error ' + xl.error.toExponential(1) + ')');
  const Pc = mkg(0, [['s', 'a', 1], ['s', 'e', 1], ['a', 'b', 1], ['b', 'a', 1]], 's'), xc = S.exactEndpoints(Pc, { rule: 'weights', weights: Pc.w });
  ok(Math.abs(xc.p[0] - 0.5) < 1e-12 && Math.abs(xc.stuck - 0.5) < 1e-12 && xc.converged, 'a loop with no way out holds half the walkers: ends ' + xc.p[0] + ', stuck ' + xc.stuck);
  // 30 random loopy networks against walking the chain forward one step at a time
  let seedv = 11; const rnd = () => (seedv = (Math.imul(seedv, 1664525) + 1013904223) >>> 0) / 4294967296; let worstL = 0, methods = new Set();
  for (let t = 0; t < 12; t++) {
    const nT = 8 + Math.floor(rnd() * 25), nE = 2 + Math.floor(rnd() * 4), links = [];
    for (let i = 0; i < nT; i++) { const d = 1 + Math.floor(rnd() * 3); for (let q = 0; q < d; q++) links.push({ from: 't' + i, to: rnd() < 0.15 ? 'e' + Math.floor(rnd() * nE) : 't' + Math.floor(rnd() * nT), weight: 1 + Math.floor(rnd() * 9) }); }
    for (let q = 0; q < nE; q++) links.push({ from: 't0', to: 'e' + q, weight: 0.01 });
    const Pr = S.graph({ links, start: 't0' }), xr = S.exactEndpoints(Pr, { rule: 'weights', weights: Pr.w });
    let x = new Float64Array(Pr.n), y = new Float64Array(Pr.n); x[Pr.start] = 1; const res = new Float64Array(Pr.n), sw = new Float64Array(Pr.n);
    for (let e = 0; e < Pr.m; e++) sw[Pr.from[e]] += Pr.w[e];
    for (let it = 0; it < 200000; it++) {
      y.fill(0); let live = 0;
      for (let v = 0; v < Pr.n; v++) { if (!x[v]) continue; const a = Pr.outStart[v], b = Pr.outStart[v + 1]; if (a === b) { res[v] += x[v]; continue; } for (let k = a; k < b; k++) { const e = Pr.outEdge[k]; y[Pr.to[e]] += x[v] * Pr.w[e] / sw[v]; } live += x[v]; }
      const tmp = x; x = y; y = tmp; if (live < 1e-15) break;
    }
    xr.ends.forEach((v, k) => { worstL = Math.max(worstL, Math.abs(res[v] - xr.p[k])); }); methods.add(xr.method);
  }
  ok(worstL < 1e-9, '12 loopy networks: the exact odds match walking the chain forward, worst gap ' + worstL.toExponential(1));
}
// every walker's step count is kept (no 100,000-sample limit), and the exact average steps and cost can be compared with
{
  const cs = { seed: 9, trials: 3000, arrivals: { dist: 'fixed', a: 100 }, rule: 'weights', weights: P.w, linkCost: { dist: 'lognormal', a: 5, b: 2 }, dwell: { dist: 'exponential', a: 3 } };
  const q = run(P, cs), rs = q.snapshot(), exs = S.exactEndpoints(P, cs);
  ok(rs.walkers === 300000 && rs.steps.bins.reduce((a, b) => a + b, 0) === 300000, 'the step table holds all 300,000 walkers, not a sample of 100,000');
  const se = Math.sqrt(rs.cost.sd * rs.cost.sd / rs.cost.n);
  ok(Math.abs(rs.stepStats.mean - exs.meanSteps) < 0.02 && exs.meanCost !== null && Math.abs(rs.cost.mean - exs.meanCost) < 4 * se + 0.05, `exact average steps ${exs.meanSteps.toFixed(4)} (simulated ${rs.stepStats.mean.toFixed(4)}) and cost ${exs.meanCost.toFixed(3)} (simulated ${rs.cost.mean.toFixed(3)} ± ${se.toFixed(3)})`);
  ok(S.exactEndpoints(P, { rule: 'weights', weights: P.w }).meanCost === null && S.exactEndpoints(P, { rule: 'weights', weights: P.w, dwell: { dist: 'pareto', a: 1, b: 0.5 } }).meanCost === null, 'no cost set means no exact cost; a distribution with no average (pareto, shape 0.5) gives null, not a wrong number');
  ok(Math.abs(S.exactEndpoints(P, { rule: 'weights', weights: P.w, linkCost: { dist: 'fixed', a: 2 } }).meanCost - 2 * S.exactEndpoints(P, { rule: 'weights', weights: P.w }).meanSteps) < 1e-9, 'a fixed cost of 2 per step costs exactly twice the steps');
}
// runs can be split across threads: the same trials in any order, in any number of pieces, count the same
{
  const full = { seed: 21, trials: 4000, arrivals: { dist: 'poisson', a: 12 }, linkWeight: { dist: 'gamma', a: P.w, b: Float64Array.from(P.w, w => w * 0.5) }, linkCost: { dist: 'lognormal', a: 5, b: 2 }, rule: 'weights', weights: P.w };
  const whole = run(P, full), parts = [[0, 1500], [1500, 2600], [2600, 4000]].map(([a, b]) => run(P, Object.assign({}, full, { firstTrial: a, trials: b })).export());
  const merged = S.merge(P, full, parts.slice().reverse()), A = whole.snapshot(), B = merged.snapshot();
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  ok(A.walkers === B.walkers && A.stuck === B.stuck && A.trials === B.trials && same(A.endpoints.map(e => e.count), B.endpoints.map(e => e.count)) && same(A.endpoints.map(e => e.perTrial.p50), B.endpoints.map(e => e.perTrial.p50)) && same(A.endpoints.map(e => e.perTrial.p95), B.endpoints.map(e => e.perTrial.p95)),
    'three pieces added up in reverse order give the same walkers, stuck, end counts and per-trial percentiles as one run (' + A.walkers + ' walkers)');
  ok(same(A.stepStats, B.stepStats) && same(A.steps, B.steps) && same(Array.from(A.visits), Array.from(B.visits)) && same(Array.from(A.moves), Array.from(B.moves)), 'step counts, visits and moves are identical too');
  let dv = 0; A.endpoints.forEach((e, k) => { dv = Math.max(dv, Math.abs(e.lo - B.endpoints[k].lo), Math.abs(e.hi - B.endpoints[k].hi)); }); ok(dv < 1e-12, 'the 95% ranges agree to ' + dv.toExponential(1) + ' (the sums of shares add in another order)');
  ok(Math.abs(A.cost.mean - B.cost.mean) < 0.05 * A.cost.mean, 'cost samples are thinned in their own order, so the cost average agrees only closely: ' + A.cost.mean.toFixed(3) + ' and ' + B.cost.mean.toFixed(3));
}
// stop when precise enough
{
  const cp = { seed: 3, trials: 100000, arrivals: { dist: 'fixed', a: 100 }, rule: 'weights', weights: P.w, precision: 0.005 };
  const rp = run(P, cp).snapshot(), half = Math.max.apply(null, rp.endpoints.map(e => (e.hi - e.lo) / 2));
  ok(rp.stoppedEarly && rp.trials < 100000 && rp.walkers >= 2000 && half < 0.005, `with precision 0.005 the run stopped after ${rp.trials} of ${rp.planned} trials (${rp.walkers} walkers), widest half-range ${half.toFixed(4)}`);
  const sl = S.create(P, cp); while (!sl.run(7, 1e9).done); ok(sl.snapshot().trials === rp.trials && JSON.stringify(sl.snapshot().endpoints.map(e => e.count)) === JSON.stringify(rp.endpoints.map(e => e.count)), 'it stops at the same trial however the run is cut into slices');
  const rnone = run(P, Object.assign({}, cp, { precision: 0, trials: 300 })).snapshot(); ok(!rnone.stoppedEarly && rnone.trials === 300, 'without precision it runs the whole plan');
}
// the what-if sweep starts from the full answer; it must not carry stale answers into a loop that has just been closed
{
  const Pt = mkg(0, [['s', 'a', 1], ['a', 'b', 1], ['b', 'a', 1], ['b', 'e', 1], ['a', 'e', 1]], 's'), ct = { rule: 'weights', weights: Pt.w };
  const swt = S.sweep(Pt, ct, { what: 'links', top: 10 }), closes = swt.rows.filter(r => r.to === 'e');
  ok(swt.converged && closes.length === 2, 'the sweep reports whether it settled');
  const both = S.exactEndpoints(Pt, { rule: 'weights', weights: Float64Array.from(Pt.w, (w, e) => Pt.nodes[Pt.to[e]].id === 'e' ? 0 : w) });
  ok(both.p[0] === 0 && Math.abs(both.stuck - 1) < 1e-12, 'with both ways out gone the exact answer is 0 ends, all stuck');
  const swi = S.sweep(Pt, ct, { what: 'items', top: 10 }); ok(swi.rows.every(r => r.after.every(Number.isFinite)), 'sweep rows are numbers');
  const Pg2 = mkg(0, [['s', 'a', 3], ['s', 'b', 1], ['a', 'x', 2], ['a', 'y', 2], ['b', 'y', 1], ['b', 'z', 3], ['a', 'b', 1]], 's');
  const cg = { rule: 'weights', weights: Pg2.w }, swg = S.sweep(Pg2, cg, { what: 'items', top: 10 });
  let off = 0;
  swg.rows.forEach(row => { const w2 = Float64Array.from(Pg2.w); for (let e = 0; e < Pg2.m; e++) if (Pg2.nodes[Pg2.to[e]].id === row.id) w2[e] = 0; const x2 = S.exactEndpoints(Pg2, { rule: 'weights', weights: w2 }); row.after.forEach((v, k) => { if (Math.abs(v - x2.p[k]) > 1e-10) off++; }); });
  ok(swg.rows.length >= 2 && off === 0, 'every sweep row (' + swg.rows.length + ') equals a fresh exact solve of the network without that item');
}
// the 'curious' rule is repeatable and every walker finishes
{
  const pc = run(P, { seed: 2, trials: 200, rule: 'curious', weights: P.w, arrivals: { dist: 'fixed', a: 50 } }).snapshot(), pc2 = run(P, { seed: 2, trials: 200, rule: 'curious', weights: P.w, arrivals: { dist: 'fixed', a: 50 } }).snapshot();
  ok(pc.walkers === 10000 && JSON.stringify(pc.endpoints.map(e => e.count)) === JSON.stringify(pc2.endpoints.map(e => e.count)) && pc.endpoints.reduce((a, e) => a + e.count, 0) + pc.stuck === 10000, 'the curious rule: repeatable, and every walker is an end or stuck');
  const pf = run(P, { seed: 2, trials: 100, rule: 'first', weights: P.w, arrivals: { dist: 'fixed', a: 50 } }).snapshot(); ok(pf.endpoints.reduce((a, e) => a + e.count, 0) + pf.stuck === 5000, 'the first rule runs');
}
// the menu of distribution names is a separate file
// 2.1.0: faster main loop and cost draws give the same counts as 2.0.0 for the same seed (pinned from 2.0.0)
const pinLinks = []; for (let i = 0; i < 300; i++) { pinLinks.push({ from: 's', to: 'm' + i, weight: 1 + i % 5 }, { from: 'm' + i, to: 'e' + (i % 6), weight: 2 + i % 3 }); if (i % 7 === 0) pinLinks.push({ from: 'm' + i, to: 'm' + ((i * 5 + 1) % 300), weight: 1 }); if (i % 11 === 0) pinLinks.push({ from: 'm' + i, to: 's', weight: 1 }); }
const Pw = S.graph({ links: pinLinks, start: 's' }), pins = {
    plain: [{ rule: 'weights', trials: 300, arrivals: { dist: 'fixed', a: 200 } }, '9648,10280,10089,9799,10098,10086', 0],
    softmax: [{ rule: 'softmax', temp: 2, trials: 300, arrivals: { dist: 'fixed', a: 200 } }, '9640,10287,10014,9660,10159,10240', 0],
    capped: [{ rule: 'weights', stepCap: 2, trials: 300, arrivals: { dist: 'fixed', a: 200 } }, '9084,9519,9540,9243,9386,9587', 3641],
    costs: [{ rule: 'weights', trials: 300, arrivals: { dist: 'poisson', a: 150 }, linkCost: { dist: 'lognormal', a: 5, b: 2 }, dwell: { dist: 'gamma', a: 2, b: 1 } }, '7231,7650,7563,7254,7414,7657', 0] };
  for (const k in pins) {
    const sw = S.create(Pw, Object.assign({ seed: 11, weights: Pw.w }, pins[k][0])); sw.run(1e9, 1e9); const rw = sw.snapshot();
    ok(rw.endpoints.map(e => e.count).join() === pins[k][1] && rw.stuck === pins[k][2], 'same counts as 2.0.0 (' + k + ', one item with 300 ways on): ' + rw.endpoints.map(e => e.count).join());
  }
// 2.1.0: sensitivity() against finite differences, and the spread from uncertain weights against exact re-solves
{
  const links = []; let q = 7; const rn = () => (q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 40; i++) { links.push({ from: 's', to: 'a' + i, weight: 1 + Math.floor(rn() * 5) }); for (let j = 0; j < 3; j++) links.push({ from: 'a' + i, to: rn() < 0.1 ? 'a' + Math.floor(rn() * 40) : 'e' + Math.floor(rn() * 8), weight: 1 + Math.floor(rn() * 5) }); }
  const Ps = S.graph({ links, start: 's' }), sc = { rule: 'weights', weights: Ps.w }, sn = S.sensitivity(Ps, sc, { top: 12 });
  let worst = 0;
  for (const row of sn.rows) {
    const h = 1e-4, up = Float64Array.from(Ps.w), dn = Float64Array.from(Ps.w); up[row.e] += h; dn[row.e] -= h;
    const a = S.exactEndpoints(Ps, { rule: 'weights', weights: up }), b = S.exactEndpoints(Ps, { rule: 'weights', weights: dn });
    for (let k = 0; k < row.d.length; k++) worst = Math.max(worst, Math.abs((a.p[k] - b.p[k]) / (2 * h) - row.d[k]));
  }
  ok(sn.ok && sn.rows.length === 12 && sn.rows[0].reach >= sn.rows[11].reach && worst < 1e-7, 'sensitivity matches finite differences on the 12 biggest links (worst gap ' + worst.toExponential(1) + ')');
  const cv = 0.3, su = S.sensitivity(Ps, { rule: 'weights', linkWeight: { dist: 'gamma', a: Array.from(Ps.w), b: Array.from(Ps.w, w => w * cv) } }), rg = S.makeRng(5), dg = S.drawer({ dist: 'gamma', a: 1, b: cv }), T = 300, mean = new Float64Array(su.p.length), sq = new Float64Array(su.p.length);
  for (let t = 0; t < T; t++) { const r = S.exactEndpoints(Ps, { rule: 'weights', weights: Float64Array.from(Ps.w, w => w * dg(rg, 0)) }); for (let k = 0; k < mean.length; k++) { mean[k] += r.p[k] / T; sq[k] += r.p[k] * r.p[k] / T; } }
  let worstR = 0; for (let k = 0; k < mean.length; k++) worstR = Math.max(worstR, Math.abs(su.sd[k] / Math.sqrt(sq[k] - mean[k] * mean[k]) - 1));
  ok(su.sd && worstR < 0.2, 'spread of every end\'s odds from weight uncertainty is within ' + (worstR * 100).toFixed(0) + '% of 300 exact re-solves');
  ok(!S.sensitivity(Ps, { rule: 'uniform' }).ok, 'sensitivity says so in plain words when the choice is not weighted');
}

// 2.1.0: the optional WebAssembly loop gives the same counts, and is only used when it can be
{
  const fs = require('fs'), file0 = path.resolve(process.argv[2] || path.join(__dirname, '..', 'walker-sim.js')), isMin = /\.min\.js$/.test(file0);
  const joined = /-with-wasm(\.min)?\.js$/.test(file0);     // the default files already carry the WebAssembly loop
  const wf = joined ? file0 : path.join(path.dirname(file0), isMin ? 'walker-sim-with-wasm.min.js' : 'walker-sim-wasm.js');
  if (!fs.existsSync(wf)) ok(true, 'no WebAssembly file beside this copy (' + path.basename(wf) + '), skipped');
  else {
    if (joined && !isMin) ok(fs.readFileSync(wf, 'utf8') === fs.readFileSync(path.join(path.dirname(wf), 'walker-sim.js'), 'utf8').replace(/\s+$/, '') + '\n\n' + fs.readFileSync(path.join(path.dirname(wf), 'walker-sim-wasm.js'), 'utf8'), 'walker-sim-with-wasm.js is exactly walker-sim.js followed by walker-sim-wasm.js (rebuild with test/make-min.js)');
    const W = require(wf), PW = W.graph({ links: pinLinks, start: 's' });
    ok(typeof W.wasm === 'boolean', 'WalkerSim.wasm says whether WebAssembly is usable here: ' + W.wasm);
    ok(typeof W.wasmReady === 'function' && typeof W.wasmModule === 'function' && (W.wasmModule() === null) === !W.wasm && (!W.wasm || W.wasmModule() instanceof WebAssembly.Module), 'compile early: wasmModule() is the compiled module when WebAssembly is usable, null when not');
    W.wasmReady().then(v => ok(v === W.wasm, 'compile early: wasmReady() settles to ' + W.wasm));
    for (const k in pins) {
      const a = W.create(PW, Object.assign({ seed: 11, weights: PW.w }, pins[k][0])), b = W.create(PW, Object.assign({ seed: 11, weights: PW.w, wasm: false }, pins[k][0]));
      a.run(1e9, 1e9); b.run(1e9, 1e9);
      const ra = a.snapshot(), rb = b.snapshot(), want = (k === 'plain' || k === 'softmax' || k === 'capped') && W.wasm ? 'wasm' : 'js';
      ok(ra.endpoints.map(e => e.count).join() === pins[k][1] && ra.stuck === pins[k][2] && JSON.stringify(ra.steps) === JSON.stringify(rb.steps) && a.engine === want && b.engine === 'js', 'the WebAssembly file gives the 2.0.0 counts (' + k + ', ran on ' + a.engine + '; wasm: false runs on ' + b.engine + ')');
    }
    const a = W.create(PW, { seed: 5, trials: 400, weights: PW.w, arrivals: { dist: 'fixed', a: 60 } }); let g = 0; while (!a.run(37, 1e9).done && g++ < 1e4);
    const b = W.create(PW, { seed: 5, trials: 400, weights: PW.w, arrivals: { dist: 'fixed', a: 60 }, wasm: false }); b.run(1e9, 1e9);
    ok(JSON.stringify(a.export()) === JSON.stringify(b.export()), 'cut into batches of 37 trials, the WebAssembly run exports exactly what the JavaScript run does');
    {     // 2.4.0: sweep and exactEndpoints run their rounds in WebAssembly too (wasm/sweep.c); every number equals the JavaScript rounds, which equal the 2.3.0 numbers
      const crypto = require('crypto'), vm = require('vm');
      const srcs = (joined || isMin ? [wf] : [file0, wf]).map(f => fs.readFileSync(f, 'utf8'));
      const load = WA => {     // a private copy of the file(s) with its own WebAssembly (or none); spy sees every call of the sweep kernel
        const spy = { fn: null, calls: 0 }, m = {}; let ex = {};
        Object.defineProperty(m, 'exports', { get: () => ex, set: v => { ex = v; if (v.useSweepKernel.spied) return; const real = v.useSweepKernel; (v.useSweepKernel = f => { spy.fn = f; real(typeof f === 'function' ? function () { const r = f.apply(this, arguments); if (r) spy.calls++; return r; } : f); }).spied = true; } });
        for (const t of srcs) vm.runInThisContext('(function (module, require, WebAssembly) {' + t + '\n})')(m, () => { throw new Error('no require'); }, WA);
        return Object.assign(ex, { spy });
      };
      const net = (G, seed, n, deg, ends) => {     // a random network with loops, the same for the same seed
        let s = seed; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, nodes = [], links = [];
        for (let i = 0; i < n; i++) nodes.push('n' + i); for (let i = 0; i < ends; i++) nodes.push('e' + i);
        for (let i = 0; i < n; i++) { const d = 1 + Math.floor(r() * deg); for (let k = 0; k < d; k++) { const j = r() < 0.15 ? Math.floor(r() * n) : (r() < 0.5 ? Math.min(n + ends - 1, i + 1 + Math.floor(r() * 5)) : n + Math.floor(r() * ends)); links.push({ from: 'n' + i, to: j < n ? 'n' + j : 'e' + (j - n), weight: 1 + Math.floor(r() * 6) }); } }
        return G.graph({ nodes, links, start: 'n0' });
      };
      const h = o => crypto.createHash('sha1').update(JSON.stringify(o, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v)).digest('hex').slice(0, 12);
      const what = (G, P) => { const cf = { rule: 'weights', weights: P.w }, ee = G.exactEndpoints(P, cf); return { hash: h([ee, G.sweep(P, cf, { what: 'items', top: 25 }), G.sweep(P, cf, { what: 'links', top: 25 }), G.sensitivity(P, cf, { top: 10 })]), method: ee.method }; };
      const sticky = G => { const P = G.graph({ links: [['s', 'a', 1], ['s', 'b', 1], ['a', 'b', 4000], ['b', 'a', 3000], ['a', 'e1', 1], ['b', 'c', 2], ['c', 'a', 5000], ['c', 'e2', 1], ['b', 'e2', 1], ['a', 'd', 3000], ['d', 'a', 4000], ['d', 'e1', 2]].map(([from, to, weight]) => ({ from, to, weight })), start: 's' }); return P; };     // loops that hold on so long that the rounds give up and the group is solved directly
      const nets = [[1, 30, 3, 3], [2, 60, 4, 5], [3, 120, 3, 8], [4, 200, 5, 10], [5, 45, 2, 2], [6, 300, 4, 12]], want = '7002c7047e54 2fe467c36d1b 5727f348bf02 92684de4a721 e12ef954ac48 e95c3bfecee2 9da1e805a59d';     // want: what the 2.3.0 code gives
      const refused = { Module: function () { throw new Error('code generation refused'); }, compile: () => Promise.reject(new Error('code generation refused')), Memory: function () { throw new Error('refused'); }, Instance: function () { throw new Error('refused'); } };
      const A = load(WebAssembly), B = load(undefined), C = load(refused), runAll = G => nets.map(a => what(G, net(G, ...a)));
      const runAll2 = G => runAll(G).concat([what(G, sticky(G))]), ra = runAll2(A), rb = runAll2(B), rc = runAll2(C);
      ok(ra.map(x => x.hash).join(' ') === want && rb.map(x => x.hash).join(' ') === want && rc.map(x => x.hash).join(' ') === want, 'sweep items, sweep links, sensitivity and exactEndpoints on 6 random networks with loops and one with long loops: WebAssembly rounds, JavaScript rounds and refused code generation all give the 2.3.0 numbers (' + ra.map(x => x.method).join(',') + ')');
      ok(ra.some(x => x.method === 'loops') && ra.some(x => x.method === 'sweeps'), 'the networks include groups solved directly (loops) and by rounds');
      ok((A.spy.calls > 0) === A.wasm && B.spy.calls === 0 && C.spy.calls === 0 && B.wasm === false && C.wasm === false, 'the WebAssembly rounds ran (' + A.spy.calls + ' calls) only where WebAssembly is usable and the other copies used the JavaScript rounds');
      const Z = load(WebAssembly), PZ = net(Z, 3, 120, 3, 8); Z.useSweepKernel(null);
      ok(h(Z.sweep(PZ, { rule: 'weights', weights: PZ.w }, { what: 'items', top: 25 })) === h(A.sweep(PZ, { rule: 'weights', weights: PZ.w }, { what: 'items', top: 25 })), 'useSweepKernel(null) switches the WebAssembly rounds off and the rows stay equal');
      if (A.wasm) {     // the kernel itself: a call bigger than the memory it holds makes the memory grow, and the numbers still equal the JavaScript rounds
        const ref = (maxS, nO, K, ordA, eS, tKa, pea, c0, acc) => { const c = Float64Array.from(c0); let delta = Infinity, prev = Infinity, sw = 0; while (sw < maxS) { prev = delta; delta = 0; for (let oi = 0; oi < nO; oi++) { const b = ordA[oi] * K; for (let q = 0; q < K; q++) acc[q] = 0; for (let k = eS[oi]; k < eS[oi + 1]; k++) for (let q = 0; q < K; q++) acc[q] += pea[k] * c[tKa[k] + q]; let d = 0; for (let q = 0; q < K; q++) { d += Math.abs(acc[q] - c[b + q]); c[b + q] = acc[q]; } if (d > delta) delta = d; } sw++; if (delta < 1e-12) break; } return { c, r: [delta, prev, sw] }; };
        const big = (n, K, deg) => { let s = 12345; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, nTot = n + K, ordA = new Int32Array(n), eS = new Int32Array(n + 1), tK = [], pe = [], c = new Float64Array(nTot * K);
          for (let i = 0; i < n; i++) { ordA[i] = n - 1 - i; eS[i] = tK.length; const d = 1 + Math.floor(r() * deg); let t = 0; const w = []; for (let k = 0; k < d; k++) { w.push(0.1 + r()); t += w[k]; } for (let k = 0; k < d; k++) { tK.push((r() < 0.8 ? Math.min(nTot - 1, Math.floor(r() * (n + K))) : n + Math.floor(r() * K)) * K); pe.push(k === 0 && i % 7 === 0 ? 0 : w[k] / t); } }
          eS[n] = tK.length; for (let q = 0; q < K; q++) c[(n + q) * K + q] = 1; return [60, n, K, ordA, eS, Int32Array.from(tK), Float64Array.from(pe), c, new Float64Array(K)]; };
        for (const [n, K, deg] of [[200, 5, 3], [3000, 12, 5], [12000, 9, 4], [300, 5, 3]]) {     // small, bigger, biggest, small again
          const a = big(n, K, deg), want2 = ref(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], new Float64Array(K)), got = A.spy.fn(...a);
          ok(got && h(got) === h(want2.r) && Buffer.compare(Buffer.from(a[7].buffer), Buffer.from(want2.c.buffer)) === 0, 'the sweep kernel on ' + n + ' items, ' + a[5].length + ' ways, ' + K + ' classes equals the JavaScript rounds bit for bit (' + got[2] + ' rounds)');
        }
      }
    }
    if (!isMin) {     // a page that forbids WebAssembly (or a browser without it): loading the file changes nothing
      const keep = global.WebAssembly; global.WebAssembly = undefined;
      for (const f of joined ? [wf] : [wf, path.join(path.dirname(wf), 'walker-sim.js')]) delete require.cache[require.resolve(f)];
      const N0 = require(wf), pn = N0.graph({ links: pinLinks, start: 's' }), sn = N0.create(pn, Object.assign({ seed: 11, weights: pn.w }, pins.plain[0])); sn.run(1e9, 1e9);
      global.WebAssembly = keep;
      N0.wasmReady().then(v => ok(v === false && N0.wasmModule() === null, 'without WebAssembly wasmReady() settles to false and wasmModule() is null'));
      ok(N0.wasm === false && sn.engine === 'js' && sn.snapshot().endpoints.map(e => e.count).join() === pins.plain[1], 'without WebAssembly the file does nothing and the counts are still the 2.0.0 counts');
    }
  }
}

{
  ok(S.DISTS === undefined && S.DRAW.poisson && S.DRAW.normal, 'the core has the random numbers and no menu text');
  const menuFile = path.join(path.dirname(path.resolve(process.argv[2] || path.join(__dirname, '..', 'walker-sim.js'))), 'walker-sim-menu.js');
  delete require.cache[require.resolve(menuFile)]; const M = require(menuFile);
  ok(M.DISTS.length === 16 && M.DIST_BY.poisson.discrete === true && M.DISTS.every(d => S.DRAW[d.id] || d.id === 'empirical'), 'walker-sim-menu.js adds DISTS and DIST_BY: ' + M.DISTS.length + ' kinds, each with a draw function');
}
{     // a weight of 0 means nobody goes that way, item names, and ways with no walkers on them
  const c = S.graph({ links: [{ from: 's', to: 'a', weight: 0 }, { from: 's', to: 'b', weight: 3 }, { from: 's', to: 'c' }], start: 's' }), x = S.exactSummary(c, { rule: 'weights', weights: c.w });
  ok(Math.abs(x.p[x.ends.indexOf('b')] - 0.75) < 1e-12 && Math.abs(x.p[x.ends.indexOf('c')] - 0.25) < 1e-12 && !(x.p[x.ends.indexOf('a')] > 0), 'a link weight of 0 stays 0 (it counted as 1 before 2.5.2), a missing weight counts as 1');
  let named = null; try { named = S.graph({ links: ['toString', 'valueOf', 'hasOwnProperty'].map(to => ({ from: 's', to, weight: 1 })), start: 's' }); } catch (e) { /* refused */ }
  ok(named && named.n === 4, 'items may be called toString, valueOf or hasOwnProperty');
  const loop = [{ from: 'a', to: 'b', weight: 0.01 }, { from: 'b', to: 'a', weight: 1 }, { from: 'a', to: 'c', weight: 1 }, { from: 'c', to: 'a', weight: 1 }, { from: 'c', to: 'b', weight: 0 }, { from: 'c', to: 'c', weight: 0 }, { from: 'b', to: 'c', weight: 0 }, { from: 'b', to: 'b', weight: 0 }, { from: 'b', to: 'end', weight: 0.02 }];
  const L = S.graph({ links: loop, start: 'a' }), t0 = Date.now(); let y = null; try { y = S.exactSummary(L, { rule: 'weights', weights: Float64Array.from(loop, l => l.weight), stepCap: 20000 }); } catch (e) { y = { err: e.message }; }
  ok(y && !y.err && Math.abs(y.p[y.ends.indexOf('end')] - 1) < 1e-9 && Date.now() - t0 < 2000, 'a loop with ways of weight 0 is answered, and quickly: ' + (y && y.err || (Date.now() - t0) + ' ms'));
}
// real threads: two worker_threads each run half the trials, the exports travel by structured clone, and the sum equals one run
(async () => {
  const { Worker } = require('worker_threads'), file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'walker-sim.js'));
  const wcfg = { seed: 21, trials: 3000, rule: 'weights', arrivals: { dist: 'fixed', a: 100 } }, links = P.edges.map(e => ({ from: e.from, to: e.to, weight: e.weight })), done = [];
  const code = 'const { parentPort, workerData: d } = require("worker_threads"); const S = require(d.file); const P = S.graph({ links: d.links, start: "s" }); const q = S.create(P, Object.assign({ weights: P.w }, d.cfg)); q.run(1e9, 1e9); parentPort.postMessage(q.export());';
  await Promise.all([[0, 1500], [1500, 3000]].map(([a, b]) => new Promise((res, rej) => { const w = new Worker(code, { eval: true, workerData: { file, links, cfg: Object.assign({}, wcfg, { firstTrial: a, trials: b }) } }); w.on('message', x => { done.push([a, x]); res(); }); w.on('error', rej); })));
  const one = run(P, Object.assign({ weights: P.w }, wcfg)).snapshot(), joined = S.merge(P, Object.assign({ weights: P.w }, wcfg), done.sort((x, y) => x[0] - y[0]).map(x => x[1])).snapshot();
  ok(JSON.stringify(one.endpoints.map(e => e.count)) === JSON.stringify(joined.endpoints.map(e => e.count)) && one.walkers === joined.walkers, 'two worker threads, each half of the trials, add up to the counts of one run (' + one.walkers + ' walkers)');
})().catch(e => ok(false, 'worker threads: ' + e)).then(() => { console.log(bad ? bad + ' FAILED' : 'walker-sim: all passed'); process.exit(bad ? 1 : 0); });
