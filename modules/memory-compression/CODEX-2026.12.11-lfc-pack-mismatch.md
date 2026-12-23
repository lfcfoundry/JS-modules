# memory-compression 4.2.1: lfc-pack copy mismatch (2026-12-11)

Copyright (c) 2026 LFC Foundry. MIT License.

## What happened
- 4.2.0 (PR 1034, swapFast) declared `SWAP_BUDGET` and `SWAPV3` in `src/v3.js` and read them in `src/picker.js`.
- `modules/lfc-pack/build.py` wraps `src/v3.js` in its own closure (`MCV3`) and splices `src/picker.js` into `src/mc-slim.js` (`MC_MAKE`). The picker could not see the two names.
- Result in a fresh lfc-pack build: `ReferenceError: SWAPV3 is not defined` inside the picker. Reads of V3 number pages failed ("an adaptive number array is damaged"); saves fell back silently to the 2.x blocks (65,536-value decimal page 215,108 B instead of 82,383 B).
- Shipped lfc-pack 1.8.4 was built before 4.2.0 and is fine. memory-compression.js 4.2.0 itself is sound (same factory scope).

## Fix (4.2.1)
- The two variables move to `src/picker.js`, just above `var PK`. memory-compression.js behaves and writes exactly as 4.2.0.
- No lfc-pack file changes are needed. A fresh lfc-pack build from 4.2.1 writes the same page bytes as shipped 1.8.4.

## Guard
- `modules/memory-compression/test/lfc-pack-build.js` (also in `tests/kits.js`; `--changed` runs it when lfc-pack, memory-compression or zstd-kit change) builds lfc-pack in a temporary copy and compares its pages with this module's own bytes for 7 column shapes, with and without WebAssembly, reading both ways. On 4.2.0's src, 12 of 14 checks fail.
- `--built path/to/lfc-pack.js` checks a copy that is already built.
- Rule for later changes: any name `src/picker.js`, `src/core.js` or the two `src/jso-layer.js` pieces use must be declared in those same pieces, not in `src/v3.js`, `src/router.js` or the rest of `jso-layer.js`.

## Checked
- Firefox 158.0, ungoogled Chromium 156.0.8078.79, WebKitGTK 2.52.6, one at a time: module page checks pass. 354 of 354 cross-checks pass per browser: versions 4.0.2, 4.1.0, 4.2.0 and 4.2.1 write byte-identical files and read each other's files exactly; swapFast output is identical; lfc-pack 1.8.4 and the fresh build interoperate.
- Speed, same-vs-same: Chromium save 34.6/34.3 vs 35.2/34.5 ms and read 6.3/6.3 vs 6.3/6.2 ms over 31 rounds, run twice. Result: level.
