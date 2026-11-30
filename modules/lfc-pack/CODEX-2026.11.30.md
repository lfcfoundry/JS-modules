# CODEX-2026.11.30: lfc-pack 1.0.0 (format 2 tables), current state for a handoff at any moment

Kept current by the thread that owns lfc-pack ("Rewrite LFCP from scratch"; owner card 11.30 12:00 PM made it the lfc-pack owner). Last update: 3:05 PM Detroit, Mon Nov 30 2026.
Read this first. Older sections below are kept for history; where they say `modules/lfcp2/`, the code now lives in `modules/lfc-pack/` (paths below).

## Decisions (owner, 11.30)
- Format 2 is not its own module. It ships inside lfc-pack as **1.0.0 · API 1** (AGENTS.md label rule: major when an existing user could trip). Owner: "why have new format as it's own module when it is the new version of a current one? Sunset the previous version".
- **Tables now, JSON in 1.1** (owner card 2:57 PM):
  - `packColumnsParallel(cols)` writes format 2.
  - JSON rows (nested, exact) and the extras (`geo`, `views`, `graph`, `sortBy`, `keepOrder`, `scramble`, `summary`, `pyramids`, `base`) keep writing format 1 until 1.1 moves them over. Any of those options, or `format: 1`, routes a save to format 1 (`V1_ONLY` in `src/v2-api.js`).
- PR 976 (0.27.3, fallback when the optional M encoding throws) was closed; its fix is folded into 1.0.0 (`tryMCand` in `src/flat.js`, test `test/mcandidate.cjs`).
- Metadata sits at the start of every format 2 file and stream (owner 9:16 AM): 24-byte start head plus room, rewritten in place by edit saves; stream page groups open with a facts header.
- Python and Go readers do not read format 2 yet. They refuse it cleanly through the trailer (major 2, "LFC1" kept). Porting them is follow-up work.
- After 1.0.0 ships, all testing, apps and modules must handle the new API (owner 12:03 PM). The list of users and what each needs goes to the orchestrater. Apps keep their own vendored copies (`netflow-map/vendor/lfc-pack.js`; LFCP Workbench `app/worker.js` uses `init`, `open`, `packBlock`, `packStream`, `unpack`, `unpackColumns(Parallel)`, `unpackRows`), so nothing breaks until each one updates.
- Docs, websites and Codex files are kept current with decisions, bug-hunt leads and speed leads (owner 3:01 PM).

## Where things are (1.0.0)
- `modules/lfc-pack/src/v2/core.js`, `edit.js`, `stream.js`: format 2 (factories `v2Core(root, Z, M)`, `v2Edit(C)`, `v2Stream(C)`).
- `src/v2-api.js`: glue. It makes `LfcPack.tables`, routes `packColumnsParallel`, lets `unpackColumns`, `unpackColumnsParallel` and `unpackRows` read both formats, and makes the format 1 only readers refuse format 2 with a plain message.
- `build.py` `v2()` joins three things into the same closure:
  - zstd-kit's `src/api.js`, wrapped over its own instance of lfc-pack's embedded Zstandard build (no second copy of the bytes; sharing the format 1 instance made WebKitGTK reads 5 to 13% slower);
  - all of `memory-compression.js`, in a closure with a local `self`, so it sets no globals;
  - `src/v2/*.js`.
- `wasm/v2-text.c` and `wasm/v2-text.wasm` (word finding), rebuilt by `wasm/build-v2-text.sh`; the base64 is pasted into `TEXT_WASM` in `src/v2/core.js`.
- Tests: `node modules/lfc-pack/test/run.js` (now with the 4 `test/v2/*.test.js`). The format 1 tests that check format 1 extras force `format: 1`.
- Harness: `modules/lfc-pack/bench/v2/` (fast-gate cells; adapters for 0.27, format 2 and streams).
- Exec summary with charts: `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/exec-summary-2026.11.30/`.

## Bug-hunt leads (highest first)
1. `src/v2-api.js` compat paths:
   - `unpackColumns` on a format 2 file returns one block, and ignores `dates`, `text: 'bytes'` and byte holders in `into`;
   - `unpackRows` turns NaN into null for number columns (a real NaN value is lost);
   - check `keys` that name missing columns.
2. Helper workers: format 2 `packParallel` workers run `importScripts(SELF_URL)` on the whole 1.86 MB `lfc-pack.js`. `SELF_URL` comes from `document.currentScript` at load. Pages that load lfc-pack from a bundle, a blob or an ES module fall back to the calling thread (slower Save, no error). Check that path.
3. `memory-compression` inside the closure: its `pool()` workers use `workerSource()` (factory text); format 2 does not call `pool()`, but check that nothing in MC reads `self` expecting the real global.
4. Edit saves: a head that outgrows its room moves every piece once (`ed.kept() === 0`); fuzz with many app-state sizes and many saves in a row.
5. Streams: joining mid-stream throws on purpose; check `reader().feed` with chunk cuts inside the 12-byte page header and inside the start head.
6. `init()` now also waits for memory-compression's wasm. JSON-only pages pay that start time (not yet timed).

## Speed-up leads
- Firefox SEC numbers stream read is +2.5 to +5.2% against 0.27 (noise -3.8%): the page facts header and per-page `M.unpack` calls are the remaining cost.
- e-commerce read-all is even, not ahead. 840 KB of zstd text is about 2.6 ms in WebKitGTK. Bit-packed codes would close about half of 1 ms (about +1% size).
- First Save on SEC filings text is only 6% faster in Chromium (182 against 193 ms): the per-page sort of new words is the main cost.
- Bundle size: 1.86 MB. memory-compression's V3 code is in twice (once as `MCV3` for format 1 'M' columns, once inside MC). Sharing one copy would save about 130 KB.
- `lfc-pack-read.js` (reader only) is 1.59 MB because it carries memory-compression. A decode-only MC build would shrink it.

## Where things were (before 1.0.0)
- Repo `lfcfoundry/JS-modules`, branch `claude/project-thread-lykxid`, folder `modules/lfcp2/`. Latest pushed commit: `ea6c9a8`.
- Files: `lfcp2-core.js` (writer/reader), `lfcp2-edit.js` 0.2.0 (edit in place), `lfcp2-stream.js` 0.2.0, `lfcp2.js` (front door: opens format 1 and 2), `wasm/text.c`.
- zstd-kit 1.1.0 on this branch adds `decompressInto` (additive).
- Tests (correctness only): `node modules/lfcp2/test/{front-door,stream,edit,parts}.test.js`. All 4 pass.
- Harness: `modules/lfcp2/bench/harness/` (also `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/build/harness/`).
- Handoff: `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/HANDOFF-LFCP2-BUILD-2026.11.30-addendum.md`.
- Workbench notes: `/mnt/project-files/js-modules-research/lfcp-redesign-2026.11.29/LFCP2-FOR-WORKBENCH-2026.11.30.md`.

## Done (all on the branch)
- **Sizes vs Parquet zstd-3** (held-out): SEC num 0.660, SEC pre 0.676, e-commerce 0.607, SBA 0.721 after the first Save (0.66 after the idle repack with `pairs: true`).
- **Metadata at the start of every file and stream** (owner 11.30):
  - Start head layout: 24 bytes (`LFCP`, u16 major 2, u16 flags [1 stream, 4 stream facts final], u32 body length, u32 CRC, u32 area, u32 0), then the body, then empty room. Data starts at 24 + area.
  - Head body version 2: rows, columns, parts directory, column facts, app JSON.
  - Edit saves rewrite the head in place at the start (`ed.head()` / `ed.kept()` say which bytes changed). If the head outgrows its room, every piece is shifted once; nothing is re-packed.
  - Streams: declared column types (`type` whole/decimal/double/date/text/label, plus `bits`/`scale`/`format`); a facts header at the front of each page group (3rd argument of `onGroup`); `writer.finalHead()` for seekable targets.
  - Cost: +0.02 to 0.08% size. `bench/harness/meta.html` passes in all 3 browsers.
- **Edit in the compressed state**: patches up to 5% of rows, re-pack beyond that; dead-byte count; `save({ compact: true })`.
- **Other features**:
  - parts (`packFile` / `openFile`: tables, documents, files);
  - `sortKeys`;
  - `readRows` (first screen);
  - word lists restart front coding every 1,024 words (`someWords`, `codesIn`);
  - read arena; wasm unfront.
- **Last full gate (ab12, 3 browsers, vs today's format)**:

  | Measure | Result |
  |---|---|
  | Save | 0.50-1.08 |
  | Re-save | 0.52-1.09 |
  | Open | 0.00-0.03 |
  | Read one column | 0.21-1.06 |
  | Read all | 0.65-1.15 |

  A/A noise is up to 8%.

## In flight (10:27 AM)
- Read speed: commits `4b8235c` and `f897460` put the hot read loops in small functions, with one word-fill loop per code width.
- Save speed: commit `b9de1a3`. For text columns with repeats (40% or fewer distinct in the first 4,096 rows), the main thread finds the words (`analyzeMap` on the original strings) and sends the helper threads typed arrays plus the sorted order (`preText`). Helpers used to hash every string again (`encTextFlat`), about 2x slower. Gate pre3 against the previous build: Save 2 to 33% faster in all 3 browsers.
- Against today's format (gates ab13 and ab14 at 4x):
  - Faster or even on everything except one measure: Open 96 to 100% faster; Save 5 to 48% faster (e-commerce Save now 19 to 20% faster in Chromium and WebKitGTK); Read one column up to 81% faster; Read all 15 to 43% faster.
  - Firefox SEC num read-all is now even (+0.6%).
- e-commerce Read all in WebKitGTK is now even. A 4x recheck with a same-build (A/A) run at 10:32 AM gave -1.1% against today's format, with A/A at +0.1% (round spread about ±9%). **All 48 measures are now faster than or even with today's format.**
  - Per column in WebKitGTK (ms): Description 1.9, StockCode 2.0, InvoiceNo 1.6, Quantity 1.5, UnitPrice 1.4, InvoiceDate 1.4, CustomerID 1.0, Country 0.7.
- Where the last 1 ms goes (WebKitGTK, e-commerce read-all, about 11 ms):
  - zstd unpacking of 840 KB raw takes 2.6 ms (Firefox 1.7 ms);
  - the two memory-compression number columns take about 1.5 ms each;
  - the rest is word lists and filling rows.
  - StockCode's codes are 12-bit values stored as 2 bytes, then zstd'd to 71-77%. Storing them raw would grow the file 16%, so no.
  - Ideas:
    - bit-packed codes (12 bits = 150 KB, about the zstd size, unpacking cheaper than zstd);
    - faster zstd decoding in WebKitGTK (zstd-kit, another thread's module);
    - memory-compression decode speed (another thread's module).
- Tried and dropped:
  - `denseArray` as plain `new Array(n)`;
  - skipping null writes (gate nul1: worse);
  - making the output array after the words;
  - the main thread packing columns during a helper-thread Save (+7 to 29%);
  - rebuilding strings on the helper (`unflatText` + `analyzeMap`: slower).

## Streams (10:42 AM)
- Commits `479c3e3` and `c241f39` (`lfcp2-stream.js`):
  - loops moved into small functions;
  - whole-page slices are passed without copying;
  - `readAll` decodes straight into whole columns;
  - each page's new words are encoded in one `te.encode` call (`frontPage`). Per-word encoding took 208 of 345 ms on SEC pre `plabel` in Chromium.
  - Word code 0 = null in `words(i)`.
- Browser round trip passes (`meta.html`, 3 browsers). Harness page: `bench/harness/st.html`. Side-by-side old/new read: `stc.html`.
- Single runs, all in ms, new stream against today's format Save/readAll:
  - **Write**: faster on every table in every browser except SEC pre in WebKitGTK (287 vs 239). Examples: Chromium SEC pre 228 vs 251, SBA 282 vs 468.
  - **Read**: mostly even or faster. Possible small losses still to confirm with a gate:
    - e-commerce in Chromium (13.6 vs 11.9) and WebKitGTK (11.7 vs 10.3);
    - SBA in Chromium (91 vs 63). This page is order-biased; side by side it read 74 vs 92 ms before the change.
- Stream gates (`bench/harness/adapter-stream.js` makes a build whose write/readAll are the stream; build = zstd-kit + memory-compression + core + stream + adapter). Results against today's format:
  - sg1 (1 round): write faster by 15 to 56% except SEC pre; read faster except e-commerce, which is within A/A noise (A/A up to +18% in Firefox).
  - After commit `0b265d9` (end rank maps merged from sorted page runs instead of a full re-sort: WebKitGTK finish 103 to 28 ms, same bytes), sg3 at 4x: SEC pre write Chromium -0.4%, WebKitGTK +3.3% (even); SBA write -32 to -47%.
  - SEC num stream read-all in Firefox: +13.8% at 4x, with A/A +1.5% (gate sg4). After commit "number pages unpack straight into the whole column" it is **+8.9% (sg5; rounds +7/+17/+3), still open.** SBA in Firefox -5.9%.
  - Same-page comparison, Firefox SEC num (ms; stream page / static read; static includes its output array, stream made its arrays first, about 1.6 ms per text column):

    | Column | Stream | Static |
    |---|---|---|
    | adsh | 1.8 | 2.7 |
    | tag | 3.0 | 4.0 |
    | version | 1.3 | 2.6 |
    | ddate | 2.2 | 2.1 |
    | qtrs | 2.3 | 2.4 |
    | uom | 1.0 | 2.6 |
    | segments | 7.7 | 8.3 |
    | coreg | 0.7 | 2.8 |
    | value | 3.6 | 3.1 |
    | footnote | 0.9 | 2.3 |

    The stream is about static + 2 to 3 ms: page checks (CRC, 1.1 ms), `value` (+0.5 ms) and page headers. The next candidates are a lighter page check and `value` pages.
  - Firefox SEC num stream read-all costs: about 11 ms making 7 text columns of 200k rows (`new Array(rows).fill(null)`; plain `new Array(rows)` made no difference), 7.4 ms `segments`, about 2.6 ms per number column, 1.1 ms page checks.
- Still to do:
  - SEC pre stream write in WebKitGTK (the per-page sort of new words is the next cost: 86 ms in Chromium).

## Stream page check (11:18 AM)
- Commit `b7e92b4`: stream page groups are checked with the low 32 bits of XXH64 instead of CRC-32 (zstd-kit has both; XXH64 is about 6x faster in Firefox and Chromium: 256 KB in 0.027 ms against 0.16 ms). Same file size; all tests pass. Head and end index still use CRC-32.
- Firefox SEC num stream read-all against today's format, 4x work: gate sg6 +5.2% (rounds +2.9/+5.2/+7.5), gate sg7 +2.5% (rounds +11.5/-0.9/-3.3), with a same-build A/A at -3.8%. Before the change it was +8.9% and +13.8%. Now within noise of even.
- Tried and dropped: one packed piece per text column per page (codes plus new words) to cut small zstd calls. No clear speed change in Firefox, SBA file 3.2% bigger.
- Next: the Typeface Studio layout (list kind) once the design has it; page-level stats for static files.

## Shipping plan and owner orders (12:03 PM)
- Owner 11.30: the rewrite is NOT its own module. It replaces lfc-pack as **1.0.0 · API 1** (AGENTS.md label rule: major when an existing user could trip). The old writer is retired; old files stay readable. Shipping waits for the owner's tap on the "Ship as lfc-pack 1.0.0" card.
- Owner card 12:00 PM: this thread owns modules/lfc-pack from now on (part 5 closed). Open PR 976 (lfc-pack 0.27.3, a try/catch fallback when the optional M encoding fails) is ours to settle: merge if 3 browsers pass and nothing is over 5% slower, otherwise fold the fix in and close it.
- Owner 12:03 PM: once 1.0.0 ships, make sure all testing, apps and modules handle the new LFCP API. As part of shipping, write a .md list of everything that uses lfc-pack or LFCP files today (testers, shared test tools, each app repo, other modules, the Python and Go readers) and what each needs, and send it to the orchestrater. Push only to JS-modules; other repos go through their owner threads.

## What Codex could pick up next (in order)
1. Whatever the dense-array gate leaves: cut WebKitGTK time in the link fast path (`readCol`, `c.link === 1` branch) and `decText` (dict branch).
2. Full gate after the metadata change. Hot paths are unchanged, but it is not gated yet.
3. Streams: link tables that grow page by page.
4. A list kind for Typeface Studio outlines; page-level stats for static files.
5. Ship plan: a JS-modules PR. Fetch origin main first and check `git merge-base --is-ancestor origin/main HEAD`. Keep the diff to `modules/lfcp2`, `modules/zstd-kit`, plus the shared CHANGELOG.md, README.md, demos.html, llms.txt and modules.json. Run `tools/module-pages/build.py --all` if the README changes. At most 3 open JS-modules PRs. Nothing ships while any measure is over ~1.05 of today's format without an owner card.

## Shipped (3:58 PM Detroit, Mon Nov 30)
- PR 977 merged (squash 6b892e4): lfc-pack 1.0.0 · API 1, zstd-kit 1.1.0. CI green on 19c39dc.
- Next: the 1.1 list under "What Codex could pick up next"; app moves go through each app's owner thread (users list in project files lfc-pack-1.0.0/).

## 1.0.1: readers catch up (owner card via orchestrater 11.30 4:04 PM: "JS-modules now, apps Thursday")
- Python (`python/lfc_pack.py`: read_table, table_head, read_parts; read/read_text/info/metadata dispatch) and Go (`go-reader/v2.go`; lfcp-read head/exact/parts) read format 2 tables, streams, edits (patches), links (single, pair, chains, number sources) and parts.
- Checked against files made fresh by `test/v2/vectors.cjs <dir>` (run.js steps; `test/pyv2.py`, `go-reader/check_v2.py`). Nothing large is committed.
- Owner card 11.30 4:22 PM "Ship readers now, finish Thursday": both readers refuse number pages stored as memory-compression 2.x picker blocks (V3 mark absent; `notDecimals` = 2 or V3 over 6 bytes a number). Port `decChunk` (decInts, decALP, decRD, decFDict, decPlanes, rANS tables) from memory-compression/src/picker.js to both readers on Thu 12.3 (1.0.2). Vector `mj-random.bin` is the refusal case; turn it into a value check then.
- Viewer opens format 2; tester feeds dates as numbers (all files format 2); `tests/lfc-pack-v2-browser.js` passes in 3 browsers.
- Bug-hunt leads: Python whole-number columns come back as int (head type 1), others float; Go rows print numbers JS-style. Text decode replaces invalid UTF-8 with U+FFFD in both (JS does the same).
- Speed leads: the Python reader is pure Python (pages file 70k rows x 20 cols about 5 s); Go reads it in well under a second.
- Apps (Workbench, Netflow Map) move to the new API Thu 12.3 through their owner threads.
