# memory-compression split-loop run

Copyright (c) 2026 LFC Foundry. MIT License.

Date: 2026-11-30 (America/Detroit)

Branch: `codex/memory-compression-split-loops-2026-11-30`

Base main: `1b1ab394e3179a46b9c5091238ef3c6629428933`

Draft PR: https://github.com/lfcfoundry/JS-modules/pull/984 (open; not merged)

## Changes

The task row was committed and pushed separately as `a26e1736`. The four implementation steps remain separate commits:

1. `f2f85ea0` — mark `binIdx`, `tans`, `dpBins`, `sampleBins` and `est` as noinline.
2. `38da7bf2` — extract the lookback pass from `plan0()` into a noinline function.
3. `d41cf3a7` — extract the batched bit-writer loops from `encode()` into a noinline function.
4. `dd3f0c99` — split the hot loops in `src/picker.js` into small ES5 helpers and rebuild the readable and minified bundles.

No version bump, V3 format change or API change was made.

## Byte checks

Ran `node /tmp/check-memory-compression-bytes.cjs` after each implementation step. All four checkpoints passed: 70 input/mode cells each, 280 cells total. Each checkpoint covered the seven `testers/mc-rivals/*.bin.gz` columns and 28 generated edge columns (seven patterns at 8,192, 8,193, 16,384 and 65,536 values). It checked `balanced` and `small` modes, WebAssembly and `{ wasm: false }`, equality with the main build, JavaScript/WebAssembly equality and exact round trips.

## Module tests and generated bundles

The following suite passed from `modules/memory-compression/`:

```sh
for t in core run router min packcolumns timestamps shapedrows ascii hexsmall; do node test/$t.js || exit; done
FULL=1 node test/core.js memory-compression.js --js-only
FULL=1 node test/run.js memory-compression.js --js-only
```

The regular core and object-layer checks reported 25 and 99 checks passed; the `FULL=1` JavaScript-only runs also reported 25 and 99 checks passed. The minified-file check reported 5 checks passed. Other listed test files exited successfully, including `packcolumns` (90 cases), the shaped-row corpus (3,459 cases, 0 bad), and ASCII (66 cases).

Rebuilt minified bundles with:

```sh
MC_MIN_CLANG=/tmp/js-modules-clang-shim/clang NODE_PATH=/home/foolhardy/.local/share/codex-js-modules/node_modules node modules/memory-compression/min/build.js
```

The build's read-only held-out verification passed 3,373 checks with generated code allowed and 3,373 with it forbidden. The host's default Clang first failed the reader-Wasm link because it enabled `--stack-first`; the temporary wrapper disables that linker default to match this repository's `--global-base=1024` layout. No build script was changed.

## Browser timing diagnostics

Used the current `knowledge-base` `browsers` branch README and ran one browser at a time. Each browser run used 36 interleaved rounds for each of three repeats, comparing main, an identical main control copy, and the final candidate. The numbers below are median candidate/main ratios; the A/A column is the median identical-control/main ratio. Values under 1.00 are faster.

| Browser | Column | A/A control/main | Candidate/main |
|---|---|---:|---:|
| Firefox 158.0b5 | ZIP | 1.019 | 1.080 |
| Firefox 158.0b5 | SEC | 1.024 | 1.036 |
| Firefox 158.0b5 | COVID confirmed | 1.024 | 1.005 |
| Firefox 158.0b5 | COVID deaths | 1.004 | 1.099 |
| ungoogled Chromium 156.0.8078.79-1 | ZIP | 1.026 | 1.000 |
| ungoogled Chromium 156.0.8078.79-1 | SEC | 0.996 | 1.000 |
| ungoogled Chromium 156.0.8078.79-1 | COVID confirmed | 1.000 | 1.000 |
| ungoogled Chromium 156.0.8078.79-1 | COVID deaths | 0.978 | 0.978 |
| WebKitGTK 2.52.6 | ZIP | 1.000 | 1.286 |
| WebKitGTK 2.52.6 | SEC | 1.042 | 1.167 |
| WebKitGTK 2.52.6 | COVID confirmed | 1.000 | 1.143 |
| WebKitGTK 2.52.6 | COVID deaths | 0.800 | 1.000 |

Actual browser outputs were Firefox `158.0b5` (user agent `rv:158.0`), Chromium `156.0.8078.79`, and `MiniBrowser 2.52.6`. The benchmark confirmed byte equality among all three arms before timing. Its data were held-out columns from `testers/mc-rivals`; the FHIR training data at `/mnt/project-files/test-data/fhir-bulk-100/` were unavailable. These are local diagnostics, not owner-laptop measurements or a training-data A/B gate. Do not treat them as tuning evidence. No tuning defaults were changed. WebKit's short-run clock resolution was coarse (about 1 ms), so its small-column readings and A/A ratios are noisy. No phone was checked.

Browser commands:

```sh
node /tmp/run-mc-split-browser-bench.cjs firefox
node /tmp/run-mc-split-browser-bench.cjs chromium dd3f0c99
node /tmp/run-mc-split-browser-bench.cjs webkit dd3f0c99
```

## Build commands

For each C step, the encoder and profile builds used the temporary Clang wrapper because the host linker's default `--stack-first` rejects this module's configured base address:

```sh
PATH=/tmp/js-modules-clang-shim:$PATH sh modules/memory-compression/wasm/v3/build.sh
cp /tmp/bt3-main-3.0.6.wasm modules/memory-compression/wasm/v3/bt3.wasm
python3 modules/memory-compression/wasm/v3/embed.py
python3 modules/memory-compression/build.py
PATH=/tmp/js-modules-clang-shim:$PATH sh testers/mc-profile/build.sh
```

After the JavaScript picker change, rebuilt with `python3 modules/memory-compression/build.py`. The reader Wasm was restored from the captured main 3.0.6 file after the combined build script so an unrelated toolchain rebuild did not enter this change.

## Claude follow-up (10:35 PM Detroit (Mon Nov 30))

### Changes
- `bt3e.c`: `lookbackPass` is now three small noinline loops (`lbMono`, `lbDir`, `lbHash`). Their counters live in local variables, not behind pointers, and the hit count is returned.
- `src/picker.js`: unused parameters removed (`wide` and `freq` in `makeLookbackData`, `bw` in `splitPforValues`).
- `bt3e.wasm` and `testers/mc-profile/bt3e-prof.wasm` are rebuilt with the repository's pinned clang 18.1.3. The `bt3e.wasm` committed earlier did not match a clang 18.1.3 build of its own source, while main's `bt3e.wasm` does match. The reader `bt3.wasm` rebuilds byte-identical.

### Checks
- Bytes: 124 of 124 cells identical. The cells are the 7 `testers/mc-rivals` columns plus 55 generated edge columns (pages of 8,192 to 131,072 values; constant, two far values, heavy first value, center-crowded, NaN, Infinity, negative decimals, near 2^53, lookback-heavy, sorted), each in `balanced` and `small`. In every cell, main's WebAssembly output equals the new WebAssembly output, which equals the new JavaScript output, and the round trip is exact.
- Module tests: core, run, router, packcolumns, timestamps, shapedrows, ascii, hexsmall, plus core and run with `--js-only`. All pass. The min files are rebuilt, and `test/min.js` passes.

### Browser timing
- Setup: pack time for ZIP (sba-zip), SEC, COVID confirmed and COVID deaths with `{mode:'balanced'}`, in a worker, using cloud test browsers (not the owner's devices). Arms run in shuffled order each round. The numbers are median ratios against main.
- Run 1: 36 rounds, about 25 ms of work per reading.
- Run 2: 24 rounds, about 100 ms per reading. It is needed because Firefox and WebKitGTK only time to about 1 ms.

Run 1, 8 arms. The arms are: A/A (an identical copy of main); P (the PR as first pushed); P18 (the same source built with clang 18.1.3); the steps f2f85ea0, 38da7bf2 and d41cf3a7 alone (clang 18.1.3); and N (this fix). Cells read ZIP / SEC / COVID confirmed / COVID deaths:

| Browser | A/A | P | P18 | f2f85ea0 | 38da7bf2 | d41cf3a7 | N |
|---|---|---|---|---|---|---|---|
| ungoogled Chromium 156.0.8078.79 | 1.009 / 0.996 / 1.034 / 0.996 | 0.995 / 0.996 / 0.985 / 0.981 | 1.000 / 1.017 / 0.995 / 0.996 | 1.009 / 0.991 / 1.027 / 0.996 | 0.981 / 0.986 / 1.011 / 1.000 | 1.000 / 1.004 / 1.011 / 1.000 | 1.005 / 1.018 / 1.012 / 0.992 |
| Firefox 158.0 | 1.00 / 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 0.964 / 1.037 | 1.00 / 1.00 / 0.966 / 1.00 | 1.00 / 1.019 / 0.964 / 1.00 | 1.00 / 1.021 / 0.966 / 1.037 | 1.00 / 1.022 / 0.964 / 1.00 | 1.00 / 1.00 / 0.963 / 1.00 |
| WebKitGTK 2.52.6 | 1.00 / 1.00 / 1.00 / 1.00 | 1.00 / 1.036 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.03 / 1.00 | 1.00 / 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.032 / 1.038 |

Run 2, 4x work per reading:

| Browser | A/A | N |
|---|---|---|
| ungoogled Chromium 156.0.8078.79 | 1.002 / 1.001 / 1.000 / 0.988 | 0.992 / 1.006 / 1.019 / 0.984 |
| Firefox 158.0 | 1.000 / 1.014 / 0.971 / 1.000 | 1.019 / 1.000 / 0.959 / 1.000 |
| WebKitGTK 2.52.6 | 0.973 / 1.011 / 1.020 / 1.000 | 1.029 / 1.058 / 1.010 / 1.020 |

### Reading
- The slowdowns in the first report (Firefox ZIP 1.08, WebKitGTK ZIP 1.29) did not reproduce. In this run every arm, including the PR as first pushed, lands within about 4% of main.
- There is no clear speed win either. Splitting the loops does not make packing measurably faster on these columns.
- WebKitGTK SEC read 1.058 in run 2, against 1.00 in run 1 and an A/A of 1.011. That is borderline and would need a recheck before any merge.
- Recommendation: keep this PR as a draft and do not merge. No version bump, because there is no measured gain to report.
