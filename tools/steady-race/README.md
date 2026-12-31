# steady-race

**Version 1.0.0 · API 1**

**Tested in:** Firefox 158.0 (reports 158.0b5), ungoogled Chromium 156.0.8078.79, WebKitGTK 2.52.6, one at a time, on a 4-core Linux cloud machine. Not run: a phone, Safari.

A small in-page timing helper for speed testers. Give it two or more jobs (ours, a rival, an old build) and it times them so the answer reads the same from one launch to the next. It times batches of calls at least 50 ms long instead of single calls, keeps the first (cold) call apart, lets the jobs take turns in mirrored rounds (A B B A), and keeps adding rounds until the ratio between the jobs is sure to within the error you ask for. One file, no dependencies, browser global `SteadyRace` or `require()`.

## Why it exists

Our speed testers used to time one call at a time. In Firefox and WebKitGTK a page's clock moves in whole milliseconds, so a 3 ms job reads as 3 or 4 ms (a 33% jump), and the browser's memory cleanup lands on some timings and not others. The same build, launched twice, often read 20 to 100% apart, so a real 5% win or loss could not be trusted. Every tester had its own timing code, each with a different weak spot.

Same 6 jobs (memory-compression pack and unpack, LFCP save and row reading, JSON reading, a tiny 500-row pack), one job raced against itself; worst gap seen (lower is better):

<!-- title: steady-race repeats far more closely than one call per timing -->
<!-- chart: libs=cols use=1,2 us=steady-race unit=% -->
| Browser | old way: one call per timing, launch to launch | steady-race, job against itself |
|---|---|---|
| Firefox 158 | 67% | 1.6% |
| WebKitGTK 2.52.6 | 100% | 2.7% |
| ungoogled Chromium 156 | 104% | 8.3% (LFCP row reading; the other 5 jobs 5.9% or less) |

Fitted testers, same build launched twice, worst gap (lower is better): laptop tester 3 Chromium 2.6% (was 28%), Firefox 2.6% (was 33%), WebKitGTK 10.5% (was 21%); helper-count Chromium 4.8% (was 34%), WebKitGTK 2.4% (was 11%), Firefox 7.2% (was 8%); lz4 tester typical 2.6 to 4.1% (was 8 to 13%), worst 11 to 17% (was 25 to 105%).

## Quick start

```html
<script src="steady-race.js"></script>
<script>
SteadyRace.race([
  { name: 'ours',  run: function () { return Ours.pack(rows); } },
  { name: 'rival', run: function () { return Rival.pack(rows); } }
], { target: 0.01, maxRounds: 31 }).then(function (r) {
  var v = r.vs[0];   // rival against ours
  console.log('rival takes x' + v.ratio.toFixed(2) + ' +/-' + (100 * v.err).toFixed(1) + '% of our time, ' + v.rounds + ' rounds');
  console.log('ours steady ' + r.jobs[0].steady.toFixed(2) + ' ms, first call ' + r.jobs[0].first.toFixed(1) + ' ms');
});
</script>
```

## API

- `race(jobs, opts)` returns a promise of `{ jobs, vs, rounds, ms }`. `jobs`: `[{ name, run, before }]`; `run()` may return a promise; `before()` (optional, untimed) runs before every batch, for example to close and reopen helpers.
  Options: `minMs` (shortest batch, default 100 with mirrored rounds), `rounds` (fewest, 7), `maxRounds` (31), `target` (stop once every comparison's likely error is at or below this, 0.01), `mirror` (A B B A rounds, true), `keep` (how many fastest rounds make the steady time, 3), `maxReps` (2000), `warm` (untimed batches per job before round 1, 1), `budgetMs` (soft time cap), `onRound(round, maxRounds)`, `stop()` (return true to end early).
  Each job result: `name`, `first` (cold first call, ms), `reps` (calls per batch), `samples` (ms per call, one per round), `steady` (mean of the `keep` fastest rounds), `median`.
  Each comparison in `vs` (every job against the first): `ratio` (b over a, the mean of the middle half of the per-round ratios; above 1 = b takes longer), `ratios`, `rounds`, `err` (likely error of the ratio, as a fraction).
- `noise(job, opts)`: the job raced against itself; `off` is this device's floor right now.
- `compare(a, b)`, `median(list)`, `lowMean(list, k)`.

## How it compares

| | steady-race | test-runner `ab.js` (this repository) | Benchmark.js | tinybench / mitata |
|---|---|---|---|---|
| Runs inside the tester page, on the owner's device | yes | no (Node harness that drives a browser) | yes | yes |
| Jobs take turns inside one round, order mirrored | yes | yes (A/B order turns) | no (one job at a time) | no |
| Ratio from paired rounds, so machine drift cancels | yes | yes | no | no |
| Batches sized for a whole-millisecond clock | yes | no (you pass a timing) | yes | yes |
| Stops when the answer is sure | yes (error target) | yes (5% verdict) | by time | by time |
| More than two jobs in one race | yes | no | yes (suite) | yes |

Use `ab.js` for a pass/fail 5% gate run from the command line; use steady-race inside a page that a person opens.

## Prior art and credits

- The paired, turn-taking ratio and "stop when the answer is clear" come from this repository's test-runner `ab.js` (MIT, LFC Foundry).
- Batching calls until a timing is long enough is the method of Benchmark.js (MIT, Mathias Bynens and John-David Dalton), written here from scratch.
- Mean of the fastest rounds (interruptions only add time) and the middle-half mean of ratios are standard robust statistics; the choice was measured here (see the changelog).

## Limits

- It cannot remove the cloud machine's own drift between launches (about 10% on memory-heavy jobs on the 4-core test machine); it cancels it only inside one launch, between the jobs it races. Report the ratio, not the bare milliseconds, when comparing launches.
- The steady time is the mean of the fastest rounds. Memory cleanup that a job itself causes is partly left out of it; the per-round ratio keeps it in.
- A job whose engine set-up can land in a fast or a slow state for a whole page (seen in WebKitGTK) needs fresh frames now and then; laptop tester 3 opens new frames every 3 rounds.
- Up to 31 rounds of at least 50 to 100 ms per job: a race can take several seconds per job.
- Chromium 156 still reads up to 8% on allocation-heavy jobs under 4 ms per call.

## For AI agents

Load the one file; call `race` with `{ name, run }` jobs; show `vs[i].ratio` with `vs[i].err` and `rounds`; never report a ratio without its error. Check a tester with `noise()` (same job twice) before calling a result real. Testers that inline this file keep it byte-for-byte between the `steady-race BEGIN` and `END` markers; `tools/steady-race/test/run.js` checks that.
