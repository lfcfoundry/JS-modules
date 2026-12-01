# Codex task: split memory-compression's hot loops into small functions (owner chose "Hand it to Codex now", 11.30)

Repo `lfcfoundry/JS-modules`. Work on a new branch of your own, starting from `main` (3.0.6). Full background: `modules/memory-compression/CODEX-2026.11.29.md` in this repo (sections 2, 6, 9 and 11). Everything this task needs is in the repo; you do not need any outside folder.

## Why
- The LFCP rewrite found that tight loops inside one big function run slowly in Firefox and WebKitGTK; moving them into small functions made reads 15-43% faster there.
- In `modules/memory-compression/wasm/v3/bt3e.c`, clang inlines each once-used static helper, so `plan0()`, `encode()` and `writePlan()` each become one giant wasm function. There is no `noinline` anywhere today.

## What to do
1. Give `__attribute__((noinline))` to `binIdx`, `tans`, `dpBins`, `sampleBins` and `est`.
2. Move the lookback loop (`LBSTEP`/`LBDIR` in `plan0`) into its own noinline function.
3. Move the bit-writer `PUT` loop in `encode()` into its own noinline function.
4. In JavaScript, split `encIntWith` in `src/picker.js` (138 lines) so that each hot loop is a small function. Keep the code ES5.
5. Make one commit per step, so that each step can be timed alone.

## Rules
- **Same bytes**: no change to the format, the bytes or the API.
- Rebuild with:
  - `sh modules/memory-compression/wasm/v3/build.sh && python3 modules/memory-compression/wasm/v3/embed.py && python3 modules/memory-compression/build.py`
  - then `sh testers/mc-profile/build.sh`.
- Prove the bytes are the same, with JavaScript and WebAssembly agreeing: pack every file in `testers/mc-rivals/*.bin.gz`, plus generated edge columns (section 5 of CODEX-2026.11.29.md: pages of 8,192, 8,193, 16,384 and 65,536 values; spans near 2^53; NaN and Infinity mixes; one repeated value; two far values), with `{mode:'balanced'}` and `{mode:'small'}`, with and without `wasm:false`. The bytes must be identical to `main`.
- Run all module tests (section 2). `FULL=1` is welcome.
- **Speed in browsers only**, never Node figures. If you can run them: Chromium, Firefox and WebKitGTK, three arms (main, an identical copy of main, new build), 36 interleaved rounds, medians. Report ZIP, SEC, COVID confirmed and COVID deaths. Otherwise leave timing to Claude on Thursday.
- Do not bump the version or merge. Open a draft PR, and in its body start with "_Requested by the owner_".
- Commit author: JNFoo `<45110762+JNFoo@users.noreply.github.com>`.

## Report
Write `modules/memory-compression/codex-runs/SPLIT-LOOPS-<date>.md` on your branch (it rides in the draft PR) with:
- the branch and PR;
- the commands you ran;
- the byte-check counts;
- the test pass/fail counts;
- any browser ratios, next to the A/A arm.
