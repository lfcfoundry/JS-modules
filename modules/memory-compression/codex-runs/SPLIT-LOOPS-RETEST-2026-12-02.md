# memory-compression split hot loops: retest of PR 984 and the reader split (2026-12-02, Detroit)

Copyright (c) 2026 LFC Foundry. MIT License.

Requested by the owner: "Test it yourself and see if it can be stacked or improved." Branch `claude/project-thread-cu1en7` (from main 6046ff9, 3.0.6). No version bump, no format or API change.

## What changed here
- `wasm/v3/bt3.c` (the page reader): the batch loop of `bins()` now calls small noinline functions: `tansB` (4-state tANS decode of up to 256 symbols) and one function per action (`aPlain`, `aDelta`, `aDelta2`, `aLat`, `aMk`, `aDict`, `aLook`, `aU32`). Each returns the new bit position, or ~0 (larger than any stream) when the data is damaged, so the existing `pos > maxbits` checks catch it. The loop bodies are unchanged.
- `bt3.wasm` rebuilt with the pinned clang 18.1.3 (main's `bt3.c` rebuilds byte-identical to main's `bt3.wasm`, so the toolchain matches). `bt3e.wasm` is untouched. Bundles and min files rebuilt (`build.sh`, `embed.py`, `build.py`, `min/build.js`).
- The encoder split of PR 984 is NOT included (see below).

## Checks (pass/fail only)
- Round trips: 104 of 104 cells. 7 `testers/mc-rivals` columns plus 45 generated edge columns (pages of 8,192, 8,193, 16,384, 65,536, 131,072 values: constant, two far values, near 2^53, NaN, Infinity, lookback-heavy, sorted, negative decimals, multiples), `balanced` and `small`. Packed bytes equal main; new reader output equals the input bit for bit; a strict copy that throws instead of falling back to the JavaScript reader also passed (the WebAssembly reader ran on every page).
- Module tests: core 25, run 99, router 15, packcolumns 90, timestamps 3,459 (0 bad), shapedrows ALL OK, ascii 66, hexsmall 0 problems, min 5. All pass.

## Speed (3 test browsers, one at a time; Firefox 158.0 (reports 158.0b5), ungoogled Chromium 156.0.8078.79-1, WebKitGTK 2.52.6)
Cells: `MemoryCompression.unpack` 24 times (pack 8 times for the control) on held-out mc-rivals columns. Negative = faster.

| Cell | WebKitGTK (3 launches each, alternating) | Firefox (fast gate, 2 rounds) | Chromium (fast gate, 4x work, 3 rounds x 15) |
|---|---|---|---|
| unpack ZIP | -13.3% | -0.1% | +0.9% |
| unpack SEC | -10.4% | +0.8% | -1.2% (normal work) |
| unpack COVID confirmed | -7.9% | -1.1% | +2.8% |
| unpack COVID deaths | -6.4% | -1.5% | +0.9% |
| unpack SBA | -7.3% | -1.3% | -0.5% |
| pack COVID confirmed (control) | -0.1% | +2.2% | -1.5% |
| A/A noise (copy of main) | see note | -0.7..+0.6% | -0.6..+1.6% |

- Second WebKitGTK run (variants that split only the tANS step or only the action loops): both also 6-15% faster, so the gain is robust; the full split is kept because it is the most even in Chromium.
- WebKitGTK note: in the fast gate, WebKitGTK reads the second-named build 15-30% slower on unpack even when the two files are byte-identical (A/A main vs a renamed copy: +12..+28%); the same file in both slots reads about 0%. So WebKitGTK unpack was timed with the same build in all 4 frames per launch, alternating builds across launches (scripts in the project files: codex-2026.12.02/split-loops-retest/wk.sh, wksum.py).

## PR 984 (encoder split) retest
Fast gate, 2 rounds, pack 8 times, mean of rounds: Chromium -0.9..+1.6%; Firefox ZIP -1.2%, SEC +4.9% (+4.6/+5.1), COVID confirmed +3.4%, deaths -0.4%; WebKitGTK +0.5..+3.4%. A/A in the same run: within -3.7..+0.4% (pack cells). No win; Firefox SEC slower.
Why: a Chromium CPU profile of pack shows about 95% of the time inside the WebAssembly encoder and about 3% in the JavaScript around it, so the "JS is 27-61% of pack time" lead no longer holds for 3.0.6. Step 4 (picker.js `encIntWith`) only runs in the 2.x path (columns that are mostly not decimals); none of the timed columns reach it.

## Leads (not done)
- Unpack in Chromium spends about 34% in `decW` (copying each page into WebAssembly memory and the 64K-value result out). Decoding straight into one reused output region, or skipping the per-page 32-byte clear, may cut it; must stay byte-identical.
- Same reader split for the JavaScript fallback reader (`decodePage` in src/v3.js), where the LFCP lesson (JIT in Firefox and WebKitGTK) applies directly.
- Real Safari and the owner's devices were not measured.

## 2026-12-03: the copy step and `into` (owner cards "Keep both open, push further", then "Yes, build the option")
- Where unpack time goes (per-step timers, 40 unpacks): copying each page out of WebAssembly memory is 30-50% in Chromium 156 and Firefox 158 (WebKitGTK 7-38%). Small test: copying into a fresh Float64Array costs 5-15x more than copying into one used before. The cost is touching fresh memory for the first time, not the copy itself.
- Tried and dropped (same bytes, no win at 4x work, 3 rounds): a byte copy instead of a Float64Array copy (Chromium +1.0..+2.6%, Firefox -6.0..+5.5%), and decoding the whole column inside WebAssembly memory with one `slice` out (Chromium -0.9..+1.9%, Firefox -1.9..+5.3%). Any fresh result array pays the same first-touch cost.
- Kept: `unpack(bytes, { into })` has existed since 2.10.0, but for a V3 number array it read into a fresh array and then copied. Now `picker.unpack(bytes, count, wasm, into)` reads the pages straight into `into` when it is a Float64Array of the right length that does not share the packed bytes' buffer. 2.x forms still copy. No new setting and no byte change.
- Checks: 98 of 98 `into` checks (7 columns x balanced/small: returns the same array, right values, again on reuse, wrong length and wrong type get a fresh array, JavaScript reader, old build reads the bytes), 104 of 104 round trips, 60 of 60 damaged-data cases behave like main, all module tests pass, min files rebuilt (`min.js` 5 passed, held-out 3,373 passed).
- Speed, unpack with `into` reused, against PR 988's reader alone (4x work; negative = faster):

| Column | Chromium 156 (2 rounds) | Firefox 158 (2 rounds) | WebKitGTK 2.52.6 (2 launches each) |
|---|---|---|---|
| ZIP | -41.1% | -42.6% | -21.8% |
| SEC | -39.8% | -40.8% | -20.8% |
| COVID confirmed | -50.6% | -45.5% | -19.4% |
| COVID deaths | -49.3% | -49.0% | -35.9% |
| SBA | -55.9% | -58.9% | -32.5% |

- Plain unpack (no `into`): Chromium +1.0/-0.5%, Firefox -5.5/+1.4%. WebKitGTK clean recheck (12.3 8:32 AM Detroit, nothing else running, 4 launches per build alternating, with an identical-copy arm): SEC -6.8%, COVID confirmed -6.7%, ZIP +0.2%; the identical copy read -3.4%, +8.9% and -1.7%, so it is level. (An earlier 0-20% slower reading ran alongside a min build and is discarded.)
- Change in behavior: if the data turns out damaged partway, `into` may already hold some new values. Before, it was left untouched. The README says so.
