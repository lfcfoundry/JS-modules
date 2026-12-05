/* steady-race 1.0.0 (API 1). Copyright (c) 2026 LFC Foundry. MIT License.
   Times two or more jobs on the same page so the answer reads the same from one launch to the next.
   Rules it applies (each one measured in Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.52.6, 12.3-12.5):
   1. The first (cold) call is kept apart and never mixed into the steady number.
   2. Each timing covers a batch of calls at least minMs long (default 60 ms), so browsers whose clock moves in
      whole milliseconds read within 2%, and each batch carries its fair share of memory cleanup.
   3. Jobs take turns inside every round and the order flips every round, so slow drift of the machine lands on
      every job alike.
   4. The steady time is the mean of the lowest `keep` timings (default 3): interruptions only ever add time.
   5. A comparison between two jobs is the middle-half mean of the per-round ratios, so drift that hits one round
      hits both jobs of that round and cancels out. Rounds go on (up to maxRounds) until that ratio is sure to
      within `target` (default 1%); `err` reports how sure it is. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SteadyRace = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var now = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };
  function pause(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }
  function sorted(a) { return a.slice().sort(function (x, y) { return x - y; }); }
  function median(a) { var s = sorted(a), n = s.length; return n ? (n & 1 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; }
  function lowMean(a, k) { var s = sorted(a), n = Math.min(k || 3, s.length), t = 0; for (var i = 0; i < n; i++) t += s[i]; return n ? t / n : NaN; }
  function isThen(x) { return x && typeof x.then === 'function'; }
  // one call of a job: sync or async
  function call(job) { var r = job.run(); return isThen(r) ? r : null; }
  async function timeBatch(job, reps) {
    if (job.before) { var bf = job.before(); if (isThen(bf)) await bf; }   // untimed set-up before every batch (for example: close and reopen helpers)
    var t0 = now(), r;
    for (var i = 0; i < reps; i++) { r = job.run(); if (isThen(r)) await r; }
    return (now() - t0) / reps;
  }
  /* race(jobs, opts) -> Promise of {jobs:[{name, first, reps, samples, steady, median}], vs:[{a, b, ratio, ratios, spread}], rounds}
     jobs: [{name, run, before}], run() may return a promise; before() (optional, untimed) runs before every timed batch. opts: minMs (60), rounds (7), keep (3), maxReps (2000),
     warm (1 extra untimed batch per job), onRound(r, rounds), stop() -> true to end early, budgetMs (soft cap: rounds stop when it is used up, at least 3). */
  async function race(jobs, opts) {
    opts = opts || {};
    var mirror = opts.mirror !== false, minMs = opts.minMs || (mirror ? 100 : 200), rounds = opts.rounds || 7, maxRounds = Math.max(rounds, opts.maxRounds || 31), target = opts.target || 0.01, keep = opts.keep || 3, maxReps = opts.maxReps || 2000;
    var n = jobs.length, out = [], i, r, k, T0 = now();
    for (i = 0; i < n; i++) {   // cold first call, then calibrate the batch size on warm calls
      var job = jobs[i]; if (job.before) { var b0 = job.before(); if (isThen(b0)) await b0; } var t0 = now(), p = call(job); if (p) await p;
      var first = now() - t0, reps = 1, t = 0;
      for (;;) { t = await timeBatch(job, reps) * reps; if (t >= minMs / 4 || reps >= maxReps) break; reps = Math.min(maxReps, reps * 4); }
      reps = Math.max(1, Math.min(maxReps, Math.ceil(reps * minMs / Math.max(t, 0.001))));
      out.push({ name: job.name, first: first, reps: reps, samples: [] });
      await pause(0);
    }
    for (var w = 0; w < (opts.warm == null ? 1 : opts.warm); w++) for (i = 0; i < n; i++) { await timeBatch(jobs[i], out[i].reps); await pause(0); }
    var order = jobs.map(function (_, k) { return k; });
    for (r = 0; r < maxRounds; r++) {
      // mirrored round: A B C ... C B A, each job's sample is the mean of its two batches, so a steady drift inside the round lands on every job alike
      var ord = order;
      if (n > 2) { var sh = r % n; ord = ord.slice(sh).concat(ord.slice(0, sh)); }
      else if (r & 1) ord = order.slice().reverse();
      var seq = mirror ? ord.concat(ord.slice().reverse()) : ord, acc = new Array(n).fill(0), cnt = new Array(n).fill(0);
      for (var q = 0; q < seq.length; q++) { var k = seq[q]; acc[k] += await timeBatch(jobs[k], out[k].reps); cnt[k]++; await pause(0); }
      for (k = 0; k < n; k++) out[k].samples.push(acc[k] / cnt[k]);
      if (opts.onRound) opts.onRound(r + 1, maxRounds);
      if (opts.stop && opts.stop()) break;
      if (r + 1 >= rounds) {   // enough rounds: stop once every comparison is sure to within `target`, or the budget or maxRounds is used up
        if (r + 1 >= maxRounds || (opts.budgetMs && now() - T0 > opts.budgetMs)) break;
        var sure = true; for (i = 1; i < n && sure; i++) if (!(compare(out[0], out[i]).err <= target)) sure = false;
        if (sure) break;
      }
    }
    out.forEach(function (o) { o.steady = lowMean(o.samples, keep); o.median = median(o.samples); });
    var vs = [];
    for (i = 1; i < n; i++) vs.push(compare(out[0], out[i]));
    return { jobs: out, vs: vs, rounds: out[0].samples.length, ms: now() - T0 };
  }
  // b against a: above 1 means b took longer. Median of per-round ratios; spread = (highest - lowest) / median of the middle half.
  function compare(a, b) {
    var rs = [], m = Math.min(a.samples.length, b.samples.length);
    for (var i = 0; i < m; i++) rs.push(b.samples[i] / a.samples[i]);
    // middle-half mean of the ratios (steadier than the median, ignores the memory-cleanup tails); err = likely error of that number
    var s = sorted(rs), q = Math.floor(m / 4), mid = s.slice(q, m - q), t = 0, i2;
    for (i2 = 0; i2 < mid.length; i2++) t += mid[i2];
    var r = mid.length ? t / mid.length : NaN, lo = s[Math.floor((m - 1) / 4)], hi = s[Math.ceil(3 * (m - 1) / 4)];
    return { a: a.name, b: b.name, ratio: r, ratios: rs, rounds: m, err: m >= 3 ? 1.1 * (hi - lo) / 1.35 / Math.sqrt(m) / r : Infinity };
  }
  /* noise(job, opts): the job raced against itself (A/A). The ratio should be 1.00; its distance from 1 is this
     page's floor on this device right now. Same options as race. */
  async function noise(job, opts) {
    var r = await race([{ name: job.name, run: job.run }, { name: job.name + ' (again)', run: job.run }], opts);
    return { ratio: r.vs[0].ratio, off: Math.abs(r.vs[0].ratio - 1), result: r };
  }
  return { version: '1.0.0', api: 1, race: race, noise: noise, compare: compare, median: median, lowMean: lowMean };
}));
