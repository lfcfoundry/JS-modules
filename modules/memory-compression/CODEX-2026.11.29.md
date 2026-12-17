# CODEX 2026.11.29: memory-compression (how Codex can help until Thursday 12.3)

Written 10:36 AM Detroit (Sun Nov 29) by the memory-compression thread. Plain notes for Codex. Nothing here needs Claude.

## 1. What the module is
- `lfcfoundry/JS-modules`, folder `modules/memory-compression/`. A one-file browser library: `pack()` and `unpack()` for typed arrays, bytes and lists of objects.
- Number columns use the **V3 format**. A column is cut into pages of up to 65,536 numbers. Each page is stored the smallest of several ways:
  - runs;
  - dictionary;
  - plain whole numbers or decimals ("latents");
  - multiples;
  - lookback (kind 5).
- The values of a page are then packed with value **bins** and a **tANS** coder.
- The packer exists twice and must give **the same bytes**:
  - C compiled to WebAssembly: `wasm/v3/bt3e.c`, which builds `bt3e.wasm`;
  - plain JavaScript: `src/v3.js`.
- The reader is `wasm/v3/bt3.c` plus `decodePage` in `src/v3.js`. Other projects port the reader (lfc-pack's Python and Go readers, the LFCP rewrite threads), so **never change the V3 byte format** without the owner.
- Version on main: **3.0.5** (PR 970). **3.0.6** is built on branch `claude/project-thread-8nnxlx` but not yet merged; see section 6.

## 2. Build and check (commands from the repo root)
- Rebuild after editing `bt3e.c` (needs clang with the wasm32 target):
  `sh modules/memory-compression/wasm/v3/build.sh && python3 modules/memory-compression/wasm/v3/embed.py && python3 modules/memory-compression/build.py`
- Rebuild after editing `src/*.js`: `python3 modules/memory-compression/build.py`
- Timed tester build: `sh testers/mc-profile/build.sh`. It rebuilds `testers/mc-profile/bt3e-prof.wasm`; do this after any `bt3e.c` change.
- Min files, about 6 minutes: `NODE_PATH=<folder with esbuild, terser, acorn> node modules/memory-compression/min/build.js`. Run it before every release; `test/min.js` fails when they are stale.
- Tests, under a minute (from `modules/memory-compression/`):
  - `for t in core run router min packcolumns timestamps shapedrows ascii hexsmall; do node test/$t.js; done`
  - `node test/core.js memory-compression.js --js-only`
  - `node test/run.js memory-compression.js --js-only`
  - `FULL=1` gives 10 times more random cases. That is a good long Codex run.
- Every change to the packer needs:
  - **JavaScript = WebAssembly bytes**: pack each file with `{mode:'balanced'}` and `{mode:'small'}`, with and without `wasm:false`, compare the bytes, and unpack both ways.
  - **Sizes**, checked on three sets: training, held-out and edge cases.
- Release checklist:
  - Set the version in `src/header.txt`, `build.py`, the module `README.md` and `index.html`, and in the root `CHANGELOG.md`, `README.md` (size row), `demos.html`, `llms.txt` and `modules.json`.
  - Add the `CHANGELOG.md` and `CHANGELOG-DEV.md` entries.
  - Build the min files, then run the tests.

## 3. Speed: measured in browsers only
- **Owner rule: no Node speed figures, anywhere.** Speed counts only in the 3 test browsers: Chromium, Firefox and WebKitGTK.
- Each speed run has three arms: old build, an identical copy of the old build (the A/A noise arm), and the new build. 36 interleaved rounds, medians, repeated 3 times.
- The win must show on held-out data, reported next to the training number.
- Pack-profile tester:
  - live at https://lfcfoundry.github.io/JS-modules/testers/memory-compression-pack-profile.html (file `testers/memory-compression-pack-profile.html`);
  - it times each step against Pcodec and 2.27.0 on 14 real columns;
  - run it headless with `?auto=quick`.

## 4. Open tasks, in priority order (goal: ZIP codes pack as fast as 2.27.0; now 1.67 times slower on the owner's laptop)
1. **Writing step**: 25% of ZIP pack time, 41-42% on unsorted SEC and COVID confirmed.
   - In the profile, "Writing" is everything in `writePlan()` and `encode()` (`bt3e.c`) outside the timed Bins and tANS steps:
     - `binIdx()`, the value-to-bin pass, which was the largest part;
     - the table build;
     - the batched bit writer (the `PUT` macro loop);
     - the final `wbytes` copies.
   - Same-bytes ideas:
     - write straight into the output instead of `bw.b` then `wbytes`;
     - merge the state-bits loop and the offsets loop;
     - make `binIdx`'s short-span path cheaper (one table lookup plus one count per value now).
2. **Lookback**: 16-20% on ZIP. The `LBSTEP`/`LBDIR` loop in `plan0()`.
   - 3.0.6 adds a direct table when values span under 4n.
   - Next: `dist` and `nv` are 64-bit arrays, so try 32-bit dist (needs `encode()` to take u32, or a copy).
   - Also: a smaller first-prefix test (`LBP` = 8192).
3. **Bins**: 15-17% on ZIP. `sampleBins()` plus `dpBins()`.
   - `dpBins()` is O(K^2) with K about 230 on ZIP. An exact speedup that gives the same bins is welcome.
   - A shortcut that assumes the best split moves monotonically was NOT exact (+0.9% size).
4. **Outside the packer**: 27-61% on sorted columns. This is the JavaScript in `src/picker.js` and `src/v3.js` around the WebAssembly: page cutting, copies and `encW`.

## 5. Long, compute-heavy runs Codex could do
- `FULL=1` for all tests, both with WebAssembly and `--js-only`, repeated with different seeds if the test allows it.
- A JavaScript = WebAssembly byte sweep over many generated columns, especially:
  - pages of exactly 8,192, 8,193, 16,384 and 65,536 values (the 2 x S_ border for sampleBins);
  - huge spans near 2^53;
  - negative decimals, NaN mixes, Infinity;
  - one value repeated; two far values;
  - a frequent first or last value;
  - values crowded around one center.
- Round trips through the read-only min file (`memory-compression-read.min.js`) on those same columns.
- Fuzzing `decodePage` with truncated or flipped bytes. It must throw a clear error, never hang or return wrong values silently.

## 6. Bug hunting: where and what a bug looks like
- A bug is any of these:
  - `unpack(pack(x))` is not bit-identical to x;
  - JavaScript and WebAssembly bytes differ;
  - a crash or out-of-memory on a valid column;
  - the WebAssembly silently falls back to JavaScript (slower, same bytes; look for `encW` returning null).
- Hot spots:
  - `sampleBins()` (3.0.5): the first unit must start at the page minimum; a frequent value keeps a zero-width unit plus an empty unit after it; counts are scaled.
  - `binIdx()`: the padded `lo` array (K + 4 entries of ~0), the second-level pool size (`cap2`) and the empty-bin compaction in `encode()`.
  - `dpBins()`: `lg(0)` must never be called. Zero-count units are guarded; keep it that way.
  - 3.0.6 width change: on pages over 8,192 values a bin's width reaches the next bin's start (or the page maximum `SBMX`).
  - Lookback `LBDIR` (3.0.6): uses `sd.mn` and the page maximum; the table index is `d[i] - sd.mn`.
- Edge-case columns: generate them (the thread's own `syn/*` files are not in the repo): a small set (constant, two far values, heavy first/last, center-crowded, NaN, Infinity, 8192/8193).

## 7. Tried and rejected (don't repeat)
- Bins from the unscaled sample (+2 to +8% size).
- Sample widths without stretching (+2% on ZIP).
- The monotone-split DP shortcut (+0.9% size).
- An exact early stop of the DP (no gain).
- A count table in `binIdx` (slower in all 3 browsers).
- Log-spaced and fixed-depth bin tables (slow on SEC values crowded around one center).
- Reusing the previous page's bins (the check costs more than it saves).
- Widths to the next bin on small pages too (+1.4% training size).
- From earlier logs: memory reuse in reading (no gain); fused 4-state decode (slower).

## 8. State of 3.0.6 (parked)
- 3.0.6 is merged (PR 975):
  - a finer second-level table in `binIdx`;
  - widths up to the next bin on large pages;
  - the lookback direct table.
- Results in the 3 browsers vs 3.0.5 (3 repeats; identical copy 0.96-1.03):
  - COVID confirmed 11-14% faster;
  - SEC 7%;
  - COVID deaths 3-5%;
  - ZIP 2-5%;
  - the rest flat.
- Sizes: training +0.015%, held-out +0.001%. JavaScript = WebAssembly on 246 cases; all tests pass.

## 9. Owner rules
- 3 test browsers only for speed. No Node speed figures in any report.
- Do not tune on held-out data. The repo's `testers/mc-rivals/*.bin.gz` columns (SBA ZIP codes and amounts, SEC, COVID, retail) are held-out checks.
- The owner's uploads are for testing only.
- Never write the owner's real name. Commits are authored by JNFoo (`45110762+JNFoo@users.noreply.github.com`).
- PR bodies start with "_Requested by the owner_".
- Shipped files: no characters above U+00FF; module code in ES5.
- Plain American English.
- Give times in Detroit time.

## 10. How to report back
- Write a dated .md in `modules/memory-compression/codex-runs/` on your own branch. Include:
  - what you ran (commands);
  - the data sets;
  - pass/fail counts;
  - any failing input, saved as a file next to the report.
- For speed, give browser ratios with the A/A arm, never Node times.
- Open PRs only on a branch of your own. Leave merging to the owner's rules.
- Claude's handoff lives outside the repo; you do not need it.

## 11. Leads from the LFCP rewrite (added 11.30 evening; reading only, nothing run)
1. **Hot loops in small functions.** LFCP found that tight loops inside one big function run slow in Firefox and WebKitGTK. Splitting them out made read-all 15-43% faster, together with other changes.
   - In `bt3e.c`, clang inlines every once-used static helper into `plan0()`, `encode()` and `writePlan()`, so each ends up as one huge wasm function. There is no `noinline` anywhere today.
   - Try `__attribute__((noinline))` on `binIdx`, `tans`, the lookback loop (moved out of `plan0` into its own function), the `PUT` bit-writer loop, `dpBins` and `sampleBins`.
   - In JS, `encIntWith` in `src/picker.js` is 138 lines. The JS around the wasm is 27-61% of pack time on sorted columns.
   - Same bytes, no format change. Measure in the 3 browsers with an A/A arm on ZIP, SEC and COVID confirmed.
2. **Pick the page kind on a sample of pages.** LFCP tries every way on about 1 page in 16 and encodes only the winner on the rest. `plan0` already takes `HINT` (the kind that won the page before). Next: skip the lookback trial (16-20% of ZIP time) on a page when the earlier pages show lookback losing by a wide margin.
   - Changes bytes, so check sizes on training, held-out and edge sets.
   - Note: "reusing the previous page's bins" was rejected because the check cost more than it saved. Kind reuse is cheaper, but measure it.
3. **Fast pack now, smaller repack when idle.** LFCP: zstd level 19 at idle is 4.5-15% smaller. Here, the pager could repack long-idle pages with `{mode:'small'}`.
   - First size it: `small` vs `balanced` on the held-out sets.
   - It is a new setting, so it needs an owner card.
4. **Not for this module** (they belong in lfc-pack's table layer and would change the V3 format, which lfc-pack's Python and Go readers depend on):
   - links between columns, row templates, number relations;
   - page facts at the start of the file.
   - Already present here: unpack straight into the caller's array (`opts.into`).

## 2026-11-30 status reconciliation

Current GitHub `main` is memory-compression **3.0.6**. The earlier statements that 3.0.5 is current and 3.0.6 is parked or unmerged describe the state when this brief was written and are retained as history; 3.0.6 is now present on main.

- The reported 3.0.6 checks passed with `FULL=1` for both WebAssembly and JavaScript-only runs. Sixty-four boundary cases produced matching bytes and exact round trips. These are previously reported results and were not rerun for this documentation update.
- Do not repeat the completed 3.0.6 checks without a source change.

## 12. Thursday 12.3 findings (Claude)
- ZIP pack time (Chromium, 11.6 ms) is spread across many steps: bins 1.9, binIdx 1.4, lookback 1.3, size estimates 1.1, bit writer 1.1, tANS 1.0, JS outside the wasm 1.5. Lookback wins on every ZIP page, so skipping it is not a lead for ZIP.
- Dropped: a same-bytes binIdx wide-path tweak (packed load, unswitched mx loop) gave no gain.
- Candidate with a size cost: unit cap m/128 in sampleBins (C, and v3.js line 87). ZIP is 5-6% faster in Chromium and Firefox but flat in WebKitGTK. Files grow +0.24% on held-out and +0.31% on FHIR training. Owner approved it; see section 13.
- Draft PR 984 (encoder split) and draft PR 988 (reader split, another thread): keep both open, and don't touch their files without stacking.

## 13. 3.0.7 shipped (Claude, Thu Dec 3)
- Owner card "Take 5% faster ZIP packing for files 0.24% bigger?" answered "Yes, take it". Shipped as memory-compression 3.0.7 in JS-modules PR 994 (unit cap m/128). Same format, same reader, same API; new bytes.
- Next leads for Codex: ZIP binIdx short-span path and writing straight into the output (stack on 3.0.7 main, not on 984). Byte check JS = wasm, 3-browser timing with A/A arm, pinned clang 18.1.3.
- Draft PRs 984 and 988 stay open and untouched.

## 14. 3.0.10 (Claude, Thu Dec 3)
- Owner "both, plus stacking". ZIP same-bytes tries (plan0 int-check loop peel; binIdx 4 count sets) gave no win (WebKitGTK 4-sets 20-28% slower): don't retry.
- Shipped opt-in pager coldMode 'small' (PR 999): idle pages 1.0-6.9% smaller than balanced cooling on held-out record pages; open 1.0-2.5x (~0.1 ms).
- Open lead for Codex: ZIP pack time is spread thin (Chromium 6.6 ms / 200k); a bigger structural change is needed for another clear win.

## 15. Kind 9 context tables (Claude, Dec 3-4, not merged)
New V3 page kind 9: 16 tANS tables, the table for value i picked by the size group of the bin of value i-4; whole numbers or ALP decimals, as they are or as differences. Format: see the KIND9 format notes in the PR when it opens (copy of v3-dev/KIND9-FORMAT-2026.12.03.md). Sizes: COVID -13%, SBA -16%, others identical. Chosen from a 2,048-value first look (ctxQuick/ctxPick in src/v3.js and bt3e.c). Will be version 4.0.0 (older readers can't read it). Waiting on an owner card. Bug-hunt leads: a context with a single weight-T bin (nb0 must be 0; fixed); damaged pages fuzzed (0 wrong outputs). Performance leads: SBA planning (binIdx), WebKitGTK read of COVID confirmed +10%.

### 15b. Kind 9 packing cuts after the 1:00 AM card (12.4, same bytes)
- binIdx: few bounds (K <= 64) with a wide span use a 1,024-step table then 4 compares; else a branch-free search.
- ctxPick: one pass for 1-back and 4-back counts of both orders; entC limited to the used columns.
- ipAlp: multiply check first (reads faster), division only when it missed; f = 0 needs no second factor.
- Kind 9 reader: no per-block bin check (tables can only hold bins under K).
- Lead: retail quantity pays ~5% for the first look on pages that do not use kind 9; only a choice change (not same bytes) would remove it.

### 15c. Owner pick 12.4 4:08 PM: keep cutting SBA and retail before 4.0.0 ships
- Leads (same bytes): split ctxPick so 4-back counts run only after a 1-back bar passes (retail fails 1-back on every page); cheaper pre-check of planIP's 10% rule from the sample (no tuning on held-out columns); fuse ipAlp conversion with planIP's min/lat pass; fuse context counts with the tANS pass; skip planRuns(4) when the first look clearly wins.

### 15d. Cuts after the owner's "keep cutting" pick (Claude, Fri Dec 4 evening, same bytes)
- Finding: retail quantity pages PASS the 97% 1-back bar (0.93 to 0.96) and fail the 95% 4-back bar, so the first look always did the full count. The 15c lead "split ctxPick" does not help retail (tried: slower); dropped.
- ctxQuick: (sign, bit length) keys read from the doubles' exponent bits (no integer conversion, no count-leading-zeros); offset bits found afterward from the column counts in ctxFrom (off = ~0 means "derive"), not added per value; entropy as t lg t minus a table of c lg c (counts of a sample are at most 2,048). Wasm micro-check: about 24% less time for the first look.
- ctxPick (decimal sample) uses the same offset-from-columns path.
- planIP: context totals from the row sums, not a 16-cell running count per value; the page minimum found while converting; differences made while filling lat[] (no separate copy of the differences).
- Tried, no gain: 16-bit pair counts (not a cache problem); keeping the keys to count 4-back later (stores cost more than the counts); an OR bound for the largest bit length (bigger tables to scan).
- Leads left: binIdx is the largest step of a kind 9 page (about a quarter of planIP); the tANS pass and the bit writing come next.
- First look and decimal sample cut from 2,048 to 1,024 values (16 runs of 64): identical sizes on all 19 test and held-out columns (7 test, 4 held-out SBA-file columns, 8 held-out taxi columns). This is a choice-rule change, not a proof of same bytes: on other data a page near the bars could choose differently.
- Gate vs 3.0.10 (fast gate v2, 4x work, 4 rounds, Chromium 156 / Firefox 158 / WebKitGTK 2.52.6): retail quantity +1.6 / +3.6 / +1.9%, SBA amounts +2.3 / +2.6 / +1.0%, SBA city code (held-out) -0.8 / +1.2 / -2.6%, retail unit price +0.7 / +2.6 / +0.2%; same-vs-same within 3.8%. COVID deaths -25..-26%, confirmed -32..-35%.
- Bug-hunt lead: a 3.0.10 copy reading a kind 9 page reports 'an adaptive number array is damaged' rather than 'needs a newer version'. A future format could carry a minimum reader version so old copies can say so.

### 15e. Owner pick 12.4 9:06 PM "Keep cutting" (Claude)
- binIdx (K <= 64 table path): separate loops when a 1,024-step table cell holds at most 1 or 2 more bounds and no widths are kept (big pages): 1 or 2 compares instead of 4. SBA kind 9 page: binIdx step 350 -> 245 us (wasm micro-check). Same bytes on 19 columns.
- Tried, slower: a 4,096-step table (more bounds checks avoided, but the bigger table cost more).
- Gate g8 vs 3.0.10 (4x, 4 rounds): SBA +1.1 / -0.8 / -2.5%, retail quantity +0.2 / +2.5 / +0.8%, city code +1.1 / +1.0 / -4.0%, retail unit price level, SEC +2.0 / -2.4 / -3.0%; A/A within 4.0%. All inside the noise.
- Leads left: tANS pass (~230 us) and bit writing (~160 us) of a kind 9 SBA page; retail first look (~6 us per 16,384 values).

### 15f. 4.0.1 faster reads (Claude, Dec 4-5, PR 1027)
- Size leads checked and parked: no gates on kind 9 saves only 0.02%; contexts from 1 value back save 0.04% on held-out data and would need a new page kind; contexts from 2 values at once were worse.
- Reader: kind 9 loops now live in small noinline functions (`tans9B`, plus the shared `aPlain`/`aDelta`). Tried and dropped after browser timing: one packed (lower bound, width) table (+5 to 11%), table lookups in the first pass (+3 to 6%), special offset loops (level).
- One copy out (`V3.all`, used by `unpackRun` for new results of 131,072+ values): every page is decoded into one wasm region and the result is a copy-made Float64Array. Only where engine errors carry `line` (JavaScriptCore) or `lineNumber` (SpiderMonkey): Chromium makes fresh arrays lazily and lost 2 to 4%. Firefox under 1 MB makes fresh arrays faster than copies (retail quantity +23% without the 1 MB rule).
- Lead: a fresh 1 MB result array costs about half the read time in Chromium and Firefox. Callers that pass `into` skip it.
- Test tip: Node is V8, so the one-copy path only runs in Node if `TypeError.prototype.line` is set before loading the module.

## 4.1.0 (2026-12-05): fastRead and eachPage()
- `pack(f64, { fastRead: true })` writes kind 10 pages (src/v3.js packedPage / wasm/v3/bt3e.c v3_pk10, byte-identical; reader bt3.c kind 10 SIMD128 loop and src/v3.js unpackedPage). Layout: kind 10, scale byte (e | dv<<7, or up | 64 for trailing zeros), varint exception count, then per exception varint gap + raw f64, then blocks of 256 values: mode (0 base, 1 steps), width w (<= 53), i64 base, [i64 min step], 4-lane interleaved 32-bit words (w > 32: low 32 bits first, then w - 32).
- `eachPage(bytes, fn, opts)` (picker.js, jso-layer.js, router.js): column copied into wasm memory once; fn gets a view of wasm memory valid only during the call.
- Checks: test/run.js, test/min.js (fastRead + eachPage in the read-only build), min/verify.js, wasm vs JS same bytes on 23 columns.
- Measured (one 4-core cloud machine): see CHANGELOG-DEV.md 4.1.0 and /mnt/project-files/memory-compression/read-gap-2026.12.05/.

### 4.1.0 reader work (2026-12-10, not merged; draft PR 1033, head d7a4e12)
- be9004e: kind 10 reader has one unpack loop per block type (blk10() in wasm/v3/bt3.c: mode, over-32-bit and scale are constants in each copy). Same bytes. 15 columns read+use: Chromium -10%, Firefox -5%, WebKitGTK -2%.
- d58d657: eachPage copies one page at a time into WebAssembly memory (src/v3.js each()). Same bytes. SEC -9..10% in all 3 browsers.
- SEC limit: unpack is ~1 ns per value in all 3 browsers (Chromium 0.42 ms, Firefox 0.38, WebKitGTK 0.35 of ~0.5 ms); copy 0.08-0.10 ms. Mostly the 8-byte writes.
- Dropped (measured): width-specialized unpacker (Firefox +12%, wasm 22 -> 82 KB), branch-free unpack (level), loop unroll on/off (level), 8,192-value pages (slower), 16,384-value pages (level).
- Size: packed numbers are 95% of a fastRead file; byte-sized-value and per-value-width layouts are bigger (5.27-5.71 vs 4.97 MB on 11 columns); best tweaks about -10%.
