# Handoff: LFCP stage 1 wins (thread "Build LFCP stage 1 wins"), Fri Dec 11 2026

Requested by the owner. Times from `sh /mnt/project-files/project-rules/tools/now.sh` (Detroit). This thread owns lfc-pack on JS-modules main.

## Where it is
- JS-modules branch `claude/project-thread-5jlhic` (pushed), on main 17d26f3 (1.8.4). No PR yet.
  - fe9833d reader cache (step 1.1), effe49f version 1.8.5 + changelogs.
- Local branch `local/step12` (NOT pushed; one allowed branch name): step 1.2 draft, long all-different text Save in one pass (`longSample`, `longText`, `allDifferent` in src/v2/core.js) plus the all-distinct shortcut after `analyzeMap`, plain text pieces without a copy before zstd. 80 of 80 random text tables byte-identical to 1.8.4 (/tmp/s1/same.cjs, Node pass/fail). Not raced yet.
- BUILD PIN: build lfc-pack with `modules/memory-compression/src` from `da14fb6~1` (memory-compression 4.1.0, what 1.8.4 embeds):
  `git checkout da14fb6~1 -- modules/memory-compression/src && (cd modules/lfc-pack && python3 build.py) ; git checkout HEAD -- modules/memory-compression/src`
  memory-compression 4.2.0 src breaks the build (SWAPV3 / SWAP_BUDGET not defined in the picker); fixed in memory-compression 4.2.1 (draft PR 1036, thread "Fix memory-compression mismatch with lfc-pack"). Drop the pin after it merges; run `node modules/memory-compression/test/lfc-pack-build.js --built modules/lfc-pack/lfc-pack.js` after each build.

## Step 1.1 design (src/v2/core.js, readRows)
- Per open file cache: handle passed, or one handle kept per file bytes (WeakMap, checked against the last 24 bytes). LRU by bytes, 64 MB per file, last 4 files. `LfcPack.clearCache()` drops it.
- Kept: number pages (mc), plain doubles pages, text pages as bytes + offsets list (one value = one small decode), word lists (big sorted lists fill 1,024-word blocks on demand), code pages, whole columns that cannot be cut, link columns read whole once (n*8 <= 32 MB) else ids grown page by page, templates grown to page ends, patch lists.
- Test: test/v2/readcache.test.js (15 column kinds, edits, many files, copies), in test/run.js.

## Measured (before the usage stop, 3 browsers, 5 rounds; raw lost in the restart, rerun 11:02 PM saved under raw/)
200 random values one at a time, before -> after (fastest rival Arrow JS 21.2.0 in brackets): see the thread posts at 8:38 and 8:49 PM and the chart.
Miss: 10 ranges of 1,000 rows on taxi linked columns, hyparquet level or quicker.

## Harness
harness/: setup.sh (rebuild /dev/shm/s1 after a restart), rd.html (race), wr.html (same-vs-same whole reads), go.sh / go2.sh / go3.sh (one browser at a time, restart-safe, copies raw to raw*/), run.cjs, mk.py (chart SVG). Rivals: Arrow JS 21.2.0 esnext, Parquet via hyparquet 1.35.1 (+ hyparquet-compressors 1.1.5), Parquet via DuckDB-Wasm 1.33.1-dev129.0 (core v2.0.1; threads build in Chromium/Firefox, base in WebKitGTK; parquet extension v2.0.1 from extensions.duckdb.org).
Lesson: /dev/shm is wiped by machine restarts: copy each result to /mnt/project-files as it finishes.

## Next
1. Finish the race, chart, 1.8.5 ship card; open the PR when tapped (max 3 JS-modules PRs).
2. Step 1.2 race (Wikipedia, FHIR Save) on local/step12, then 1.3 (16,384-row number pricing, repeated value code reuse: check same bytes on all tables), 1.4 (link-first + remembered layouts), 1.5 (warm helpers).
3. Tell "Build LFCP format 3" when each step merges.
