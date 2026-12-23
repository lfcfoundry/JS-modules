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

## 2026-11-30 verification reconciliation

Current GitHub `main` is lfc-pack **1.0.1** at `c9fd9dab6977f92d43df06f8bf135ea68714c39d`. This brief's earlier 1.0.0 status and the results below are retained as history; the reported 1.0.0 checks were against snapshot `6b892e47` and do not validate 1.0.1.

- The reported 1.0.0 full suite passed. Its interoperability counts were Python reading 142 files, Python writing 139 files, and JavaScript opening all 139 Python-writer files.
- The reported format 2 browser smoke on that snapshot used Firefox 161.0, Chromium 158.0.8127.36, and source-built WebKitGTK 2.52.6, one at a time. It covered table write, column and row-range reads, and edit save/read, with no performance measurement. These functional results are not performance comparisons. Ordinary functional checks need not match Claude's browser versions; record the versions actually used.
- Format 2 stream and multi-table/document/blob paths passed reported Node checks, but were not included in the browser smoke.
- The 1.0.1 history in this repository separately records fresh format 2 vectors checked by `test/v2/vectors.cjs`, `test/pyv2.py`, and `go-reader/check_v2.py`, plus a passing three-browser `tests/lfc-pack-v2-browser.js` run. These are distinct 1.0.1 checks; they were not rerun in this documentation update. The 1.0.1 history also records viewer and Parquet-tester coverage.
- PR #976 is closed without a merge. Current main contains the optional-M fallback and `test/mcandidate.cjs`; do not revive or modify that PR.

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

## Research measurements handed off (5:05 PM Detroit, Mon Nov 30; owner moved ideation to its own thread)
Scripts (scratch, not shipped): /mnt/project-files/codex-2026.11.29/research-2026.11.30/ (need /tmp/claude-0/l2/h/*.cols held-out slices: sec_num, sec_pre, ecom, sba; runner tools/test-runner/runner.js).
- Where time goes, lfc-pack 1.0.1, tables.packParallel Save / readAll ms (Chromium, Firefox, WebKitGTK):
  - sec_num 200k x 10: Save 190/108/172, readAll 24/39/24. sec_pre 200k x 10: Save 182/147/176, readAll 29/58/27.
  - ecom 100k x 8: Save 67/64/71, readAll 10/10/9. sba 25k x 116: Save 256/225/244, readAll 39/50/50.
  - Open (head + index) is 0.1-0.2 ms everywhere. Save is 5-10x read: Save is where the user waits.
- Read split (word-list columns): zstd inflate about 1/3, rebuilding the word list about 1/3 (plabel: 5.5-8.2 ms), filling the row array the rest (about 1 ms Chromium, 2 ms Firefox per 200k rows).
- Chromium CPU profile, tables.pack sec_pre (one thread): encTextA 18%, analyzeMap (Map of strings) 13%, zstd compress (wasm) ~15%, encNumWith 7%, frontWords 6%, TextEncoder 5%, writeHead 3%, textMeta 3%.
- Tried: word sort in wasm (byte order) instead of JS sort + Map lookups. Same bytes on all 4 tables. Save 0.86-0.96 in Chromium/Firefox on SEC, WebKitGTK 1.0-1.14, inside A/A noise of 5-8%. With an 8-byte key per word (sortw2 in v2-text.c here): Chromium sec_pre 0.90, sba 0.93; Firefox and WebKitGTK even. Not a clear win; sort is a small share of Save.
- Tried: text read as word list plus codes ({words, codes}, linked text shares its source codes). Values checked (one patched-column mismatch on sba is the prototype skipping patches). readAll ratio: Chromium sec_num 1.46 (worse, needs a look), sec_pre 0.89, ecom 0.95, sba 0.99; Firefox 0.88-0.94; WebKitGTK 0.82-0.96 (sba 1.14, A/A 1.10). Memory for text columns: codes 2.0-2.4 MB vs 9.6 MB of row slots on SEC (about 4x less), ecom 0.7 vs 3.2, sba 1.7 vs 8.8. Needs a new read option, so a card before shipping.
- Biggest remaining lever: Save (Map of strings + text encoding + zstd). Ideas not yet tried: hash words in wasm for mid-size columns, one TextEncoder pass per table, zstd level per piece size.

## 1.1.0: row templates (owner tapped "Row templates first" 5:19 PM; PR opened about 6:10 PM Detroit, Mon Nov 30)
- What: index link kind 3. A text column built from other text columns plus fixed text (url = 'https://x/' + id) is stored as a pattern table, one code per row (code < P pattern, P own text, P+1 null) and the own-text rows as a normal text column. Tail minor 1 when present; 1.0.x JS, Python and Go readers refuse minor > 1 with a plain message. Head encoding 13. Code: src/v2/core.js templateRows, encTemplate, templatePlan, templateTry, findTemplates, readTemplate; edit.js keeps link 3 and redoes a target when a source is redone.
- Decision: the search runs only in the idle repack (`pairs: true`, or `templates: true`; `templates: false` turns it off). In every Save it cost 10 to 38% of Save time in 3 browsers even after sample-first planning. Owner card "When should lfc-pack look for row templates?" was still open at PR time; if the owner picks "In every Save", flip `useTemplates` default and card the slowdown.
- Sizes (bytes vs default Save): SBA 0.668; held out SEC sub 0.818 (0.635 of Parquet), SBA late 0.702 (0.517 of Parquet); ecom, SEC num, SEC pre unchanged (no templates found).
- Read every column: within A/A noise of 1.0.1 in 3 browsers. Eager rebuild is fast, so on-demand text was not built.
- Default Save: same code path. Gate harness slows whichever library loads second (~25% on sec_num in Chromium); always combine swapped-order runs. Swapped-order result 0.96 to 1.02 on SEC num/pre; ecom noisy both ways (A/A 0.94 to 1.12).
- Tests: test/v2/vectors.cjs `templates` and `tedited`; tests/lfc-pack-v2-browser.js templates section (pack one thread and helpers, readAll, readRows, read, size, edit) passes in 3 browsers; Python and Go: 15 files, 0 bad.
- Leads: (1) cheaper search so templates can join the default Save (the full pass per target is the cost; a wasm or byte-level matcher may cut it); (2) templates over number sources (ids stored as numbers) are not tried; (3) two-source patterns with a separator inside a source value fall back to own text; (4) Python/Go 2.x number decoder port Thursday 12.3 is now 1.1.1.

## 1.2.0: links through odd first rows, Python/Go read every number column (Thu 12.3, 2:05 AM Detroit)
- Bug (design thread report 1:13 AM): tryLink took each group's FIRST row as its value; an odd first row (a copied or edited cell) turned the whole group into exceptions and dropped the link. E-commerce with 100 copied StockCode cells: 483,675 bytes in 1.1.0, 339,326 now (clean 338,778).
- Fix: linkRep in core.js counts exceptions with first rows, then (only if that fails the 1% limit) with each group's Boyer-Moore majority, stopping once lost votes pass the limit. Single links are now committed in order of estimated saving (sample pricing), not column order.
- Tried and dropped: committing by REAL saving (one tryLink per direction): 8-11 more tryLinks per Save on SBA, +15-40 ms. Majority in the sample screen `breaks`: same files on 6 tables + 7 edited ones, +15-20 ms Save on SBA in Firefox.
- Default Save: phase timing (tests: /tmp scratch tph.cjs) link phase even with 1.1.0 in 3 browsers; full gate within A/A in both load orders. SBA late 0.985 of 1.1.0 (more links found).
- Python (_pk_* in python/lfc_pack.py) and Go (go-reader/pk.go) now decode memory-compression 2.x picker blocks: ports of picker.js unpackRun/decChunk/decInts/decALP/decRD/decFDict/decPlanesJS/egDecode/rANS. Vectors: mj-pk-* (19 bare picker columns, every INTS way + ALP/FDICT/PLANES; RD has no live vector, the encoder rarely picks it). lfcp-read `mj` also takes a bare picker column.
- NUL byte in src/wasm.js comment removed: lfc-pack.js, lfc-pack-read.js, viewer.html are plain text again.
- HELD for owner card (posted 2:03 AM): zstd level of the idle repack. Owner picked level 19 at 1:18 AM (design thread card) on size + Firefox long-text read cost only. Measured: L19 repack 5-16x longer (0.4-4.2 s vs 0.07-0.8 s), sizes 0.850-0.955; L9 repack 1.2-1.8x, sizes 0.910-0.969; L12 0.894-0.963, L15 0.871-0.965 (sizes only). Code is ready: REPACK_LEVEL in core.js (levelOf/atLevel wrap pack, finish, worker jobs and template tries). WebKitGTK read A/B is too noisy to judge level effects (identical files read 1.37x apart).
- Open: Workbench reports lfc-pack 1.1.0 format-1 calls (packBlock, packStream, unpackColumns) 15-20% slower than 0.14.10; suspect 0.27 number column M trial; they are measuring with globalThis.__NOM. Needs a library-default fix in 1.2.x.

## 1.2.1: helpers start faster (Thu 12.3, 3:05 AM Detroit; Workbench thread report)
- Workbench report: format 1 calls 15-20% slower than 0.14.10. Two causes found.
- Cause 1, FIXED in 1.2.1: helper start-up. Format 2 code (v2Core plus the memory-compression closure) was built when the file loaded, and init() also compiled a second Zstandard and memory-compression's WebAssembly. Now: MC_MAKE (build.py) and v2() in src/v2-api.js make it on first use; format 1 helpers call init({ _v1: true }) (internal flag, src/pool.js workerSource). Format 2 helpers (LFCP2_WORKER) still build it at load.
- Trap found: lazy v2Core lost document.currentScript, so format 2 Saves ran with no helpers (27-85% slower). v2Core(root, Z, M, url) now takes the address read at load. Any later lazy-load change must keep this.
- Measured helper start+init (median of 9, Chromium/Firefox/WebKitGTK): 0.27.2 37/53/45 ms, 1.2.0 69/76/98, 1.2.1 57/66/64. Lead: the rest is the 1.88 MB source each helper loads (0.27.2 was 1.0 MB): helpers are built from jfFactory.toString(), so they parse format 2 and memory-compression source they never run. Splitting the helper source is the next start-up win.
- Cause 2, NOT shipped, owner card: the format 1 'M' number trial (flat.js mWant) in fast saves costs 15-30% of packBlock time. With it off (mWant adds !FAST_ON): Chromium and Firefox files 3-10% bigger (ecom 493 KB -> 540 KB, SEC numbers +2.7%, SBA +5.5%) and some reads slower (Chromium SBA unpack 64 -> 72 ms). WebKitGTK never picks M in fast saves already (same bytes with or without). Test mcandidate.cjs needs fast: false for the M check if this ships.
- Bytes: 1.2.1 byte-identical to 1.2.0 (format 1 packBlock/packColumnsParallel, format 2 Save and idle).

## 1.2.2: init() leaves format 2 alone (Thu 12.3, 3:30 AM Detroit; Workbench re-gate of 1.2.1)
- Workbench re-gate (Chromium, mean of 6 fresh pages): e-commerce 0.14.10 2002 ms, 1.2.1 2317, 1.2.1 with __NOM 2276; taxi 3789 / 4607 / 3828. Taxi gap = M trial only. E-commerce gap = worker start: Workbench's import worker AND its helper pool (new Worker(self.location.href), ~3 on 4 cores, ~8 on the owner's machines) each load lfc-pack.js and call init().
- Fix: api.init() no longer runs V2C.init(); v2a() (async format 2 calls) awaits it; v2s() (sync calls) runs V2C.initSync() = ZK.initSync (new WebAssembly.Module, sync; 200 KB compiles on the page thread in all 3 browsers) + M.ready() kick (memory-compression works in JS until its wasm is on). build.py injects initSync into the zstd-kit API text.
- Numbers: worker load+init 0.14.10 38/40/41, 1.2.1 82/100/104, 1.2.2 65/68/78 ms (Chromium/Firefox/WebKitGTK).
- HARNESS FLAW: gate4.cjs in WebKitGTK reads the second-loaded library 1.19-1.6x slower even when both are copies of the same file (whole-ms timer, 8-30 ms reads). Do not trust WebKitGTK read ratios from it; compare against a copy-vs-copy run.
- Load split (Chromium, wi3.cjs/wi4.cjs in scratch): 0.14.10 18 ms, 0.27.2 29, 1.2.1 60, 1.2.1 without the memory-compression text 37. Next lead: slim memory-compression copy (format 2 only calls M.pack(Float64Array, {mode:'balanced'}) and M.unpack(bytes, {into})): needs core.js (MC), picker.js (PK), kwGet/kwRoom/kwTrim/KW vars and narrow() from jso-layer.js, V3 (can share lfc-pack's MCV3), plus a small MJ wrapper for one typed array (T_TYPEDA 20 / T_TYPED 14 kind 8; version byte 5 or 2; ctl under 256 bytes so never packed). Must give the same bytes; check on vectors and random arrays against the full copy. Holding the text as a string + new Function cut the cost too, but breaks pages that forbid eval: not used.

## 1.2.3: slim memory-compression copy (Thu 12.3, 3:50 AM Detroit)
- Workbench re-gate of 1.2.2 (3:38 AM): Chromium e-commerce 0.14.10 1898 ms, 1.2.2 2221 (+17.0%), 1.2.2 __NOM 2064 (+8.7%); taxi 3611 / 4175 / 3564 (-1.3% with __NOM). Firefox e-commerce __NOM 1900 -> 2055 (+8.2%). Rest of the gap = file load per worker.
- src/mc-slim.js + build.py mcslim(): MC_MAKE now holds memory-compression's core.js body, picker.js (PK), the kw* helpers + KERNELS_B64 + b64bytes cut from jso-layer.js (TRIE_NODES line to end of kwRoom), narrow(), V3 = MCV3, and a small MJ pack/unpack for one typed array. build.py asserts each cut. If memory-compression renames these, the build fails loudly; re-cut there.
- Same bytes: test/v2/mcslim.test.js (110 cases vs memory-compression.js) + scratch slimeq.cjs (239 cases + real columns). `into` behaves as the full module (raw blobs ignore into; format 2 never stores those as E_MC).
- Trap: the slim idleSoon first lacked memory-compression's reserve (MC.ready(); kwGet() right after the 2 s trim): SBA gate reads +10%. Kept the reserve.
- Worker load+init: 0.14.10 29/45/32, 1.2.2 55/67/73, 1.2.3 51/59/61 ms (Chromium/Firefox/WebKitGTK). File 1.45 MB.
- Leads for the rest (about 20-30 ms per worker vs 0.14.10): (1) the four embedded WebAssembly modules are base64 in one literal (~250 KB) plus KERNELS_B64 (91 KB) and V3/core wasm text; (2) format 1 grew 0.70 MB -> about 1.0 MB between 0.14.10 and 0.27; (3) Workbench helpers only need format 1 packBlock: a helper-only build file was suggested by the Workbench thread (new file = owner call).

## 1.2.4: idle repack at zstd level 9 (owner card 12.3, answered 7:54 AM Detroit)
- Owner picked "Level 9" (over level 19 and keep 3). REPACK_LEVEL = 9 in src/v2/core.js; default Save stays level 3 (same bytes).
- Sizes vs 1.2.3 idle: ecom 0.966, SBA 0.969, SBA late 0.960, SEC num 0.952, SEC pre 0.910, SEC sub 0.946. Repack 1.33-1.73x longer in 3 browsers; reads even (both orders, 11 rounds).
- Same morning the owner also picked: "Yes, add the smaller file" (format-1-only helper build for Workbench helpers; next) and "Look for a cheaper trial first" (format 1 'M' number trial in fast saves; after that).
- Trap: the link pre-screen (estLink price >= column size -> skip) is rough (priced 20,300, real 4,190). Level 9 shrank a column under the price and the edit test's compact lost its link. Fix: slack 1.25 in the idle repack only. Lead: a better estLink would find more links in the default Save too.
- 1.2.4 was built with memory-compression 3.0.7 (PR 994, V3 bins at m/128, merged into main first): default Save bytes up to 0.1% different from 1.2.3, timing within noise.

## 1.3.0: lfc-pack-format1.js (owner card 12.3 "Yes, add the smaller file", answered 7:55 AM Detroit)
- build.py writes lfc-pack-format1.js: same order with '' for 'v2' and src/v1-api.js for 'v2-api' (refuses format 2 files plainly, sets format1Only, isTableFile). 1.0 MB vs 1.45 MB.
- Load per fresh worker (median of 11): Chromium 13 (0.14.10) / 28 (lfc-pack.js) / 19 (format1) ms; Firefox 18 / 31 / 21; WebKitGTK 21 / 32 / 31 in one run, 22 / 30 / 22 in another.
- test/format1.cjs (in run.js): same packBlock and pack bytes as lfc-pack.js, helpers, refusal. Full format 1 test set passes on the format1 file (scratch copy).
- Workbench: point its worker file's importScripts at lfc-pack-format1.js for helpers that only use format 1 (its Save via tables.packParallel needs lfc-pack.js).
- Next: owner card "Look for a cheaper trial first" (format 1 'M' number trial in fast saves).

## 1.3.1 (12.3): memory-compression 3.0.9 built in
- The owner picked "Look for a cheaper trial first", then "This thread does it", then "Chase the bigger Save slowdown". Findings: the M trial wins on nearly every non-trivial number column; its cost is spread over the V3 packer (bins DP, sorting, ALP search, runs), so only a small same-bytes gain was found: dpBins reads ln - lg(c) from a table (memory-compression 3.0.9). 3.0.8's faster page reader comes along (it had not been built into lfc-pack).
- Lead (not shipped): number columns that are not scaled whole numbers (only F tried) never try M, because mWant needs a best candidate. SEC num 'value' 770,698 -> 477,989 bytes with M (-38%); SEC num file -17%. Needs a time check.
- Workbench Save path is packBlock in its own helpers + packStream().pushPacked + finish (no summary sections). With the trial off, Chromium is +8% vs 0.14.10, Firefox +4%, WebKitGTK even; the gap is each fresh helper's first chunk (warm-up). Next: helper warm-up (also asked by the DuckDB part 3 thread for format 2 Save: tables.warm()).

## 1.3.2 (12.3 evening): M first, V/B screened
- Workbench gate of 1.3.1 (trial on, vs 0.14.10): Chromium e-com +5.0% taxi +11.2%; Firefox +6.2% / +8.8%; WebKitGTK -4.8% / +11.8%. Taxi cost is the number trial on the import path.
- mLead (flat.js): columns of 16,384+ values try M first; mScreen in addCand sizes a V/B frame that arrives while M is best from two 8 KB slices and drops it when the guess is over 1.3x M. Bytes identical on 7 sets + full e-commerce + full taxi. Taxi Save path 512k rows: Chromium 836 -> 822, Firefox 708 -> 655, WebKitGTK 1647 -> 1484 (0.14.10: 745 / 583 / 1193).
- Dropped: a fixed half-byte-a-value rule (SEC pre +4%: sorted id columns where V beats M above that rate). Remaining taxi cost is MCV3.pack itself (~30% of taxi pack).

## 1.4.0 (12.3 night): numberTrial option, screen fix
- Owner card 12.3 8:17 PM (Workbench thread): per-call option numberTrial: false. M_OFF in flat.js is set for one call in packMany (text, packStream), writeFlatBlock (columns, packRows) and helper column jobs (msg.mo). Bytes equal a __NOM build in every call type (test/numbertrial.cjs, which spawns itself with __NOM).
- Workbench Save packs 16,384-row batches (worker.js BATCH). Full taxi there, Chromium: 0.14.10 1403 ms, 1.3.2 trial off 1370, trial on 1606.
- Found: 1.3.2's mScreen misjudged V frames whose parts differ along their length (made-up skewed prices: guess 30,246 vs real 12,021) and dropped V; the block was 14% bigger than 1.3.1. Fix: two guesses at zstd level 1 (start+middle 8 KB, then 8 x 2 KB spread), drop only when both are over 1.3x M. Same bytes as 1.3.2 on every real set; the bad table is back to 1.3.1's size (regression check in numbertrial.cjs).
- Dropped after testing: skip V/B when M < 0.45 of the raw frame (15-18% faster one-thread taxi pack, same bytes on every real set, but a made-up repeating table 5.2x bigger); 2 x 2 KB samples (2.6x bigger on another). Lesson: test screens on made-up repeating and mixed tables, not only real sets.
- Trap: WebKitGTK's test runner has ONE page (tests/webkit-shim.js newPage just navigates it), so scripts that open one page per library at once measure only the last library there. Use one page at a time (rr/pb16s.cjs).
- Trap: an LCG written as (r * 1103515245 + 12345) % 2^31 in doubles loses precision and makes patterned data; use Math.imul.
- Native profile of V3 on 16,384-value taxi columns: ~430 us each; dictionary columns (most taxi columns) 200-330 us even with few values (dict hash + est + tANS of the index). Carrying the previous block's kind as a hint saves ~35% only on the heavy decimal columns, +0.6% bytes; not shipped yet. Next lead for Save: cheaper V3 dictionary path (skip the offset pass when every bin has width 0; direct bins for dictionary ranks).

## 1.4.1 (12.3 night): plain doubles try M
- Owner card 12.3 8:49 PM "Save fast, shrink when idle": Workbench Save uses numberTrial: false and the default runs in the idle repack, so trial time no longer shows in Save. This made the size lead worth shipping.
- encodeColumn0: plain doubles (only F was tried) now try M. sec_num -15.8% at 65,536-row blocks; every other set unchanged; standin-1group -0.01%. Pack and unpack time within noise in 3 browsers (M replaces F: F is only tried when nothing got under 4 bytes a value).
- Checked for the DuckDB part 3 thread: 0.14.10 packs standin-1group as one block in 11.1 s (Firefox) / 11.8 s (Chromium), because 30 negative zeros bail to the row path; 1.x (since 0.26.13) 1.67 / 1.66 s; one column at a time 1.51 / 1.35 s.

## 1.5.0 (12.3 night): format 2 Save warm-up, text as bytes
- Owner card 12.3 9:26 PM: "Both, warm-up first" (the DuckDB part 3 thread's two asks, report /mnt/project-files/duckdb-race/format2-save-2026.12.03/README.md).
- Found: lfc-pack loaded inside a worker (importScripts, as Workbench does) has no document.currentScript, so format 2 had no helper address and tables.packParallel packed on the calling thread. getPool now takes the library's own source (jfFactory.toString(), as format 1 helpers do), but only when warm() asks: helpers started by the first Save itself made it 19-23% slower than one thread.
- tables.warm(): a made-up 16,384-row Save per helper (numbers, codes, linked labels and numbers, mostly distinct text, dates), three times. One 4,096-row run left WebKitGTK's link search cold (first Save 382 ms vs 179). E-commerce first Save inside a worker, 1.4.1 / 1.5.0 cold / 1.5.0 warm ms: Chromium 241/265/118, Firefox 175/168/89, WebKitGTK 305/273/181. warm() 350-850 ms.
- Text as bytes ({ bytes, start, end }) in tables.pack/packParallel: bcCompact (checks offsets, one back-to-back copy unless already so), encTextB (wasm word finder on bytes, JS fallback), bcCheck (UTF-8 and value starts). Links compare by word codes (txtVals in finish, tryLink takes { codes, str }), templates turn them into strings first (bcTpl). Same bytes as strings: test/v2/textbytes.test.js and ecom/sec_pre/sba. Pack time same as strings; the gain is the caller's gather (DuckDB thread: 205-222 ms of string making).
- Not done: dictionary ({ kind: 'dict' }) and timestamp holders in format 2; packColumnsParallel still sends byte, dict and ts columns to format 1.
- Scripts: /tmp/claude-0/rr/f2w.cjs (Save inside a worker; modes cold, warm, warmb, coldx, warmx).

## 1.5.1 (12.3 late): Save never waits for warm-up; ts holders in format 2
- DuckDB part 3 re-measure of 1.5.0 inside Workbench (duckdb-race/format2-save-2026.12.03/lfc-pack-1.5.0/README.md): Save comes ~1 s after the table goes live while the import still stores; warm() then took 1,265 ms on 4 threads and Save waited 398 ms behind it. Asks: cheap warm-up, packParallel using helpers as they become ready.
- Pool: helpers post {ready} after init and get jobs only then; warm() jobs are low (a real Save drops the queued ones, WARM_STOP skips its later runs); pools started from source (inside a worker) let the calling thread steal queued jobs while no helper is ready. E-commerce Save 0.3 s after warm() inside a worker: Chromium 182 -> 127, Firefox 126 -> 92, WebKitGTK 481 -> 416 ms; WebKitGTK one thread with no warm is still 274 (helper start-up = parsing 1.46 MB per helper on 4 cores). Lead: a slim format 2 helper file (v2 encoders + zstd + MC only) to cut helper start-up.
- Dropped: number columns first; stealing while helpers busy; stealing on page pools (helpers stay cold, 2nd Save much slower); Save starting helpers itself inside a worker.
- ts holders ({kind:'ts'}) in tables.pack/packParallel via format 1 tsText: same bytes as the text.
- Rivals race of 1.5.0 (rr/race2.cjs, LP=...): beats Parquet and DuckDB everywhere; Arrow IPC Save faster on some tables (biggest: WebKitGTK SEC numbers 110 vs 179 ms). Firefox SEC filings timed out (protocol timeout; run sets one at a time). Format 2 Save base phase on SEC numbers is the page thread's preText of text columns (58-99 ms WebKitGTK) plus the helpers.

## 1.5.2 (12.3 night): faster word sort (same bytes)
- Next loss after 1.5.1 (orchestrater: take the largest remaining loss): Arrow IPC saves faster than format 2 on SEC and e-commerce (7-13x bigger files). Per column, one thread, WebKitGTK: the SEC presentation labels column (plabel, 66,596 distinct of 200,000) takes 155 ms and sets the Save's pace (Arrow's whole Save 170). Its split: wasm dedup 12, merge sort of words (sortw) 32, rest of word finding 15, frontWords 29 (prefix loop 7, suffix gather 10, zstd 11), code pages 8.
- sortw2 (wasm/v2-text.c): radix passes over 8-byte big-endian keys, then runs of equal keys go 8 bytes deeper (words ending inside the key first, shorter first); runs under 64 or past 512 bytes deep use a merge sort from that depth. Same order as sortw on 6 made-up sets (prefixes, zero bytes, 3,000-byte shared starts, Unicode) and all text columns of the 4 race tables; same file bytes (pack, packParallel, pairs) in WebKitGTK. 32 -> 12 ms. sortw removed (wasm 3,402 -> 5,691 bytes).
- Fast gate v2, 2 rounds of 9 (rr/g152): sec_pre Chromium -13.8, Firefox -11.0, WebKitGTK -11.5%; sec_num, sba, SEC read within 5%; ecom Chromium +4.3 (+5.1/+3.5, unchanged path: ecom has no big word list).
- Dropped this round: column order by estimated cost (biggest text first, then numbers): estimate picked tag over plabel on sec_pre (+50%); with a better estimate even. Yielding between job builds let the template search take the page thread first (sec_pre +50%).
- Leads: frontWords prefix and suffix gather in wasm (~17 ms on plabel); the page thread spends 60-70 ms building text jobs (preText Map analysis) before number columns reach helpers on SEC tables; Workbench (12.3 11:16 PM): Chromium format 2 Save in its worker 480-783 ms vs format 1 324-397 (format 1 pack 105-180).

## 1.5.3 (12.3 night): links compare word codes (same bytes)
- E-commerce WebKitGTK steady Save 54-62 ms vs Arrow 46: page thread builds text jobs 22 ms (preText Map), helpers end at ~41, link phase 13 (tryLink Description 8-9, CustomerID 4), layout 2.
- finish() txtVals: text given as strings now goes to tryLink as { codes: groups[c].codes, str } (the byte-text path): codes are equal exactly when the strings are (null and undefined share the null code). Description check 8-9 -> 3-4 ms. Same bytes on 4 tables (pack, packParallel, pairs) in WebKitGTK. Mixed-type text (1 vs '1') can now link where it made an exception before; both read back as the string '1'.
- Fast gate v2 vs 1.5.2: WebKitGTK SBA -11.4, ecom -5.7; Firefox sec_num -7.2; worst +3.4 (WebKitGTK sec_pre).
- Tried, not shipped yet: job order flat text, then numbers, then dictionary text (4,096-row distinct share > 0.4 = flat): ecom -22 / -15 / -10% (Chromium / Firefox / WebKitGTK), but sec_pre +6.4 Firefox, +6.8 WebKitGTK (tag, 61 ms of helper work, now waits behind 4 number jobs). Root cause: helpers get a new job only when the page thread is free (pump runs on its events), so while it preps text for 22-70 ms, helpers that finish sit idle. Next: give ready helpers jobs directly by estimated load.
- Dropped: tables.warm() before page Saves (after the gate page's own 15 warm-up Saves): under 3.3% either way (Chromium could not run: 4 frames out of wasm memory).

## 1.5.4 (12.3 near midnight): helpers get jobs at once (same bytes)
- Root cause found in 1.5.3 work: pool.pump() runs only on the page thread's events (a helper's answer), so while the page thread prepared text jobs (preText, 22-70 ms) helpers that finished sat idle with work queued.
- Pool run(job, low, cost): non-low jobs go straight to the ready helper with the least estimated posted cost (w._load), even busy; low (warm) jobs stay in the pool queue so a Save can still drop them; steal() unchanged (queue only, only while no helper is ready, inside a worker).
- Order: mostly distinct text (4,096-row distinct share > 0.4, sent joined) and byte text, then numbers, then repeating text by cost 0.3 + 3 x distinct share. Order alone (pool unchanged) was ecom -10 to -22% but sec_pre +6.4/+6.8 (tag waited behind numbers); with direct posting sec_pre is -0.2/-4.9/-7.0.
- Fast gate v2 vs 1.5.3 (rr/g152/gate154.out): ecom -20.5/-20.7/-20.2 (Chromium/Firefox/WebKitGTK), SBA -15.4/-10.2/-15.6, sec_num -13.0/+3.3/-19.4, sec_pre -0.2/-4.9/-7.0. Same bytes on 4 tables in WebKitGTK and Chromium.
- Steady page Save (f2t, 16+ rounds) e-commerce WebKitGTK 50-54 ms vs Arrow IPC 46 (Arrow file 14x bigger).
- Leads: page-thread preText (Map over every row) is now the main serial step; Firefox sec_num +3.3 within noise but watch.

## After 1.5.4 (12.4 just after midnight): what is left vs Arrow
- Race 1.5.4 (race2.cjs, 5 rounds, no warm): Firefox beats Arrow on every Save; Chromium loses SEC numbers 136 vs 125, ecom 55 vs 53; WebKitGTK loses SEC numbers 169 vs 109, SEC presentation 233 vs 185, ecom 66 vs 52. Save + read wins everywhere. Table: /mnt/project-files/codex-2026.11.29/race-lfc-pack-1.5.4-2026.12.03.md.
- Steady page Saves (f2t, 12+ rounds) WebKitGTK are much faster than the race's: SEC numbers 90-110, SEC presentation 143-158, ecom 38-47 ms. The race's early Saves are slow because helpers and the page thread are still cold (WebKitGTK SEC numbers round 2-5: 143-269 ms; value column 142-175 ms in a cold helper vs 29 warm).
- Page-thread text prep per SEC numbers column, WebKitGTK ms (Map analysis / join + lengths / structured clone of the array): tag 13/7/18, segments 17/15/18, adsh 3/3/13, others 1-4. Clone is never cheaper. Sending more columns joined (distinct share threshold 0.15 or 0.05 instead of 0.4) helped SEC numbers (80-90) but hurt ecom (65-75): not shipped (and tuning a threshold on 4 tables would be tuning to the race).
- Leads: early-Save warmness in WebKitGTK workers (JIT), a cheaper page-thread pass for repeating text.

## 1.5.5 (12.4, 12:50 AM): big text columns in wasm (same bytes)
- Workbench thread (12.4 12:34 AM): format 2 Save in its worker still loses to format 1 (taxi Firefox 861-919 vs 504-592 ms; packParallel 472-566 ms of it). Taxi: the 2 date-time columns (ts holders are written as text; 829k distinct of 1.5M) take ~730 ms each on a helper and set the pace; number columns 20-140 ms.
- Per date-time column (Firefox/WebKitGTK ms, before): flat on the caller 50-70; wasm word finding 285-309 (dedup 90, sortw2 125-144); frontWords 160-290 (prefix loop + suffix gather in JS); code pages 70; sample pricing ("early") 40-50; textMeta 25-67 (ASCII scan of all bytes).
- Done: front() in v2-text.c (front-coding plus both varint lists in one pass; frontWasm keeps the words in wasm memory between the sample and the full call of one encTextA, recopied if memory grew); rsort small runs (<64) insertion-sort on the 8-byte keys instead of byte merges (sortw 125 -> 97); A.ascii from the word finders (UTF-8 length = UTF-16 length) so textMeta skips the scan. Order checked equal to the old sort on made-up sets and every text column of 5 tables incl. taxi; same file bytes on 5 tables (WebKitGTK).
- Taxi Save (f2t, page, median-ish): Firefox 1452-1556 -> 1202-1268, WebKitGTK 1467-1836 -> 1189-1226, Chromium 1592-1691 -> 1288-1492 ms. Fast gate v2 vs 1.5.4: sec_pre -11.7/-14.0/-14.6, sec_num -6.9/-4.5/-5.0, ecom/SBA within noise, none slower.
- Left on a date-time column: dedup 90, sort 97, code pages 70, sample pricing 40, caller's join 50-70. A real date encoding (numbers) in format 2 would remove most of it but is a format change (readers in Python and Go): card if needed.

## 1.5.6 (12.4, 1:05 AM): number columns stop redoing work (same bytes)
- Taxi after 1.5.5 (Firefox page, 3 helpers): date-time columns 513 ms each on a helper; 17 number columns 50-120 ms each (1.4 s of helper work in all); link phase on the page thread 240 ms (tryLink 16-42 per checked link, full number groups 12-26 per source).
- encNum: each sample try (F64, int-delta) rebuilt the null mask and the packed values over all 1.5M rows, and the final encoding did it again and re-encoded the sample pages. numPre shares mask, values, mask piece and made pieces (per how and page start; MC pages too). Same pieces, so same decisions and bytes.
- wordBytes for big lists uses front() with blocks of one word (same varints and bytes). No measurable gain alone.
- Taxi page Save 1.5.5 / 1.5.6: Firefox 1178-1295 / 1107-1162, WebKitGTK 1213-1295 / 1141-1246, Chromium 1317-1505 / 1224-1321 ms. Fast gate v2 vs 1.5.5: sec_pre -4.5/-8.5/-3.8, sec_num -0.8/-2.8/-4.6, ecom/SBA noise.
- Workbench re-race of 1.5.5 (12.4 12:59 AM): format 2 still loses taxi (Firefox 703-764 vs 499-552, Chromium 886-988 vs 575-674) and WebKitGTK e-commerce (1017-1267 vs 448-451; not reproduced in rr/f2w.cjs: 150 ms warm). Owner card posted 1:01 AM: add a date-time encoding to format 2 (recommended) or keep dates as text.
- Leads: link phase overlap with helper work (page thread idle ~775 ms on taxi), number groups for sources made early.

## 1.5.7 (12.4): the date-free speedups split out of the 1.6.0 draft (orchestrater ask 12.4 3:20 AM: merge what does not need the owner's date-time card)
- Number groups (pairIds): the hash table starts at 4,096 slots and doubles when half full (it was 3 arrays of 2n slots, 48 MB on taxi, cleared on every call and read at random). The link check keeps each group's value in a small table (linkRepT, typed values only). Same ids, same bytes (taxi 1.5M rows, e-commerce, SBA, SEC numbers, SEC presentation: byte-identical to 1.5.6). A first try gave the row that grew the table its id from before the move (4 wrong ids in a 200,000-row test): caught by a full-taxi byte check, test added (formats.test.js number groups).
- Text given as bytes in packParallel: job cost was a flat 3, so every number column went to the helper with the least text and queued behind it. Cost is now 1 + bytes per row / 20.
- Tried and dropped: reusing the row before's code in analyzeMap (no gain in the fast gate).
- 1.6.0 (date-time format, waits on the owner's card) is rebuilt on top of 1.5.7 after it merges; its full notes stay in the branch history (commit 5d97652) and in /mnt/project-files/codex-2026.11.29/CODEX-2026.11.30-lfcp-rewrite.md.

## 1.6.0 (12.4, waits on the owner's date-time card): rebuilt on top of 1.5.7; notes carried over from the 1.6.0 draft (the link-step and byte-text items below shipped in 1.5.7)
## 1.6.0 (in progress 12.4 from 1:10 AM, branch only; owner card "Add a real date-time format to format 2 files?" not answered yet)
- Measured first: taxi with the two date-time text columns given as numbers saves in 0.69-0.79 s vs 1.13-1.62 s as text (3 browsers, warm helpers): the dates were about 45% of the Save.
- Encoding 14 (E_DATE, format minor 2): params [form, inner number encoding, inner params...]; pieces are the inner number encoding's. Forms are format 1's W forms (flat.js dateForm/dateAt/dateCol; bit 8 = whole seconds stored). Only for columns of which more than 40% of the first 4,096 values differ (the same rule that sends a column to helpers joined, so pack and packParallel choose the same) and every non-null value parses exactly (years 1970 on). Readers: JS decDate, Python _v2_dec, Go dec (eDate). Minor 2 is written only when a date encoding is in the file (writeEnc / edit oldEnc+newEnc track it).
- No word groups for date columns (counting them cost 60-130 ms per taxi column): the link search groups them from e.ticks on the sample like numbers; meta.distinct stays 0 (unknown), as for numbers.
- Parse in wasm (v2-text.c dates(): about 10 ms per 1.5M where JS took 100-190). Read: one text per distinct value (v2-text.c dedup8, ~40 ms) then dateCol: 1.5M strings cost 160-290 ms, the distinct ones 58-108.
- Tried and dropped for reads: building texts as day prefix + cached time-of-day (rope strings): made 130-310 ms and the first use flattened them for another 150-225 ms. Cutting one decoded string with substring instead of split: no gain.
- Taxi results (page Save, warm): about 10-15% faster; file 18.22 -> 14.19 MB (-22%); date column reads on par in Chromium, +15% Firefox, +40-80% WebKitGTK (still being worked).
- Found: after this the page thread limits the taxi Save (postMessage copies of 16 number columns ~110 ms, joining the two date columns 50-200 ms, link phase 220-370 ms). preGroups(): once nothing is left to take, the page groups number columns that may be link sources (sample distinct < half) while the helpers finish; finish() takes them (same groups, same file). Link phase 220-370 -> 100-140 ms in a first run; fast gate pending.
- Lead: timestamp holders (Workbench?) are turned into text by v2Ts and parsed again; passing their numbers straight through would skip both.
- Fast gate note (12.4 1:48 AM): taxi (1.5M rows, 289 MB columns file) is too big for fast gate v2: each browser run hit the 900 s timeout and the gate stalled 20 minutes with no output. Time taxi with back-to-back page runs (rr/f2tw.cjs) instead.
- Clock rule: every time in a post is pasted from now.sh at the moment of posting (a 1:48 reading was posted as 1:50; corrected).
- preGroups dropped (12.4 1:52 AM): fast gate v2 vs the date build, 4 tables: Chromium SBA +8.2%, sec_pre +5.3%, sec_num +4.0%; Firefox ecom +5.7%; WebKitGTK sec_num -7.4%. On a 4-core machine the page's extra grouping competes with the helpers. Only taxi-dn (all numbers) gained. Not shipped.
- Gate 1.5.6 vs date build (12.4 1:55-1:58 AM): 4 tables within noise (Chromium SBA recheck at 8 rounds +0.6%, ecom -2.0%). Taxi back to back, 8 Saves each (2:00 AM, quiet machine): Firefox 1115-1279 -> 726-879, Chromium 1199-1378 -> 864-971, WebKitGTK 1175-1317 -> 779-920 ms (about -30%). Earlier taxi runs that showed only 10-15% overlapped other work on the machine.
- Read path (12.4 2:15 AM): dtext() in wasm (calendar on 32-bit numbers, day/time split in doubles) for the distinct values, and the numbers unpacked straight into wasm memory (decNum into a view; ids read from wasm, no copies). Taxi whole-table read, 9 reads median, 1.5.6 -> 1.6.0: Chromium 651/643 -> 708/697, WebKitGTK 447/463 -> 531/506, Firefox 623/602 -> 610/608 ms. A 16-byte-slot dedup8 (key beside id) was not faster; dropped.
- Draft PR 1012 opened 2:07 AM, waits on the owner's date card.
- Timestamp holders (12.4 2:30 AM): the Workbench gives date columns as { kind: 'ts', unit: 's', values, fmt } (worker.js). v2Ts used to turn them into text (tsText) and 1.6.0 would parse that text back. Now v2TsCol keeps a holder that meets the date rule (more than 40% of its first 4,096 values differ) as { dtCol, a (stored numbers), f, n, strs() } and the core encodes it straight away (encDateA; helper job { dtj, a, f }); its text is made only if txtVals (link check) or a template Save needs it. Same bytes as its text given as strings (test/v2/dates.test.js checks pack and packParallel). Taxi Save with holders, 4 Saves each, 1.5.6 -> 1.6.0: Firefox 1661-1704 -> 683-702, Chromium 1833-1963 -> 765-874, WebKitGTK 1487-1863 -> 738-828 ms.
- pairIds in wasm (dedup8 on the pair as one key; same bytes on 5 tables): taxi Save no gain (Firefox, Chromium within noise, WebKitGTK +3-6%); dropped. The link phase on taxi with holders is 180-265 ms (links save 200 KB, 1.4%).
- Timestamp holders are now scaled and checked where the column is packed (tsTicks on the helper; the page only samples 4,096 values): v2TsCol was 35 ms per taxi column on the page. Taxi Save within noise (0-3%), same bytes, same error messages (checked through packParallel).
- Link step (taxi, 1.5 M rows): number groups' hash table now starts at 4,096 slots and doubles when half full (was 3 arrays of 2n slots, ~48 MB cleared and read at random), and the link check keeps each group's value in a small table (typed path linkRepT). Link step ~210 -> ~150 ms; taxi Save 8 runs each: Firefox 749-816 -> 688-755 ms, Chromium 858-1053 -> 760-930 ms, WebKitGTK 762-993 -> 757-859 ms; same bytes (taxi full, Node byte check). Fast gate v2 on sec_num, sec_pre, ecom, sba, 2 rounds: largest mean change 4.7% faster (WebKitGTK ecom), no slowdown over 1.6%. A first try put the row's id from before the table grew (4 wrong ids in a 200,000-row test); fixed and a test added (formats.test.js number groups).
- Taxi whole-table read (the last loss against 1.5.6): dedup8 now looks whole numbers within a cap-wide window (centered on the middle of 63 spread rows) up directly, hash table only for the rest (outliers, NaN, fractions; cleared only when one turns up); the read's output array is made dense. Date column read in Chromium: pick-up 119 -> 99-104 ms. Phases (Chromium pick-up): unpack 11-18, dedup 20-27, texts 55-144 (wasm dtext 15, TextDecoder 17-19, split 18-87: garbage collection), gather 4-8 ms. readAll taxi, both page orders, 1.5.6 vs now: Firefox 609/591 vs 569/591, Chromium 659/667 vs 667/664, WebKitGTK 453/526 vs 506/476 ms: even or ahead in all 3. Tried: windows-1252 TextDecoder (Firefox 31 vs 32 ms on 16.6 MB, not worth it).
- Text given as bytes (the Workbench's shape) in packParallel: job cost was a flat 3, so every number column went to the one helper with the least text and waited behind it (e-commerce: 3 number jobs done at 33, 41, 52 ms on one helper). Cost is now 1 + bytes per row / 20. Fast gate v2 with every text column as bytes (cellsbc.html), 4 rounds: e-commerce -24% Chromium, -23% Firefox, -13% WebKitGTK; SEC numbers -17/-24/-13%; SEC presentation -4/-9/-7%; SBA -0.4/-7/+0.4%. Dropped: reusing the row before's code in analyzeMap (fast gate: e-commerce +3.6/+3.1/-1.8%, no gain); its first version also gave leading empty cells a code (test added in formats.test.js).
- 12.4 after 1.5.7: dropped (fast gate, no gain): page-side word sort skipped for ASCII columns (helper sorts the bytes; same bytes; e-commerce -2.5/+1.3/-2.2%, noise); short text sent joined to helpers instead of word codes made on the page (e-commerce Save 40-60 -> 52-68 ms, worse in all 3).
- Rival race (race2.cjs) timed packColumnsParallel without warm(); race3.cjs adds tables.packParallel after tables.warm(). 1.6.0 draft, Save/read ms, cloud 4 threads: e-commerce WebKitGTK 49.2/8.6 vs Arrow 48.1/30.2 (Arrow file 14x bigger; the only Save not won), Chromium 48.5/8.6 vs Arrow 49.2/37.0, Firefox 38.0/9.5 vs Arrow 65.4/40.2. SEC numbers, SEC presentation, SBA: faster Save and read than Parquet, Arrow and both DuckDB builds in all 3 browsers.
- Dropped: warm() also running text as bytes and date-times (as text and as holder numbers). First e-commerce Save as bytes after warm: Chromium 138-147 -> 116-128 ms, Firefox 79-83 -> 67-85, WebKitGTK 157-198 -> 175-183, but the 2nd WebKitGTK Save got slower (88-95 -> 102-126). The first Save after warm stays about 1.5-2x a steady one; next lead: the helpers' first big job grows their wasm memory (warm uses 16,384 rows).
- Warm size tries (first e-commerce Save as bytes right after warm, WebKitGTK / Chromium / Firefox, ms): 3 runs of 16,384 rows (today) 157-210 / 132-147 / 69-83; 3 runs of 65,536: WebKitGTK 110-138, Chromium 124-140 (warm 4x longer); one run of 16,384 then one of 65,536: 185-221 / 127-130 / 78-79 and warm 200-250 ms longer. So the cold cost is not memory growth; dropped all three.
- Rival race summary for 1.5.7 / 1.6.0 draft: RACE-2026.12.04.md (moved to the private knowledge base archive 2026-12-23) (copy in /mnt/project-files/lfc-pack-races/) (taxi Chromium: Save 1205 ms vs Arrow 4825, Parquet 7008, DuckDB 7643-9976; read 854 vs Arrow 1206).

## State at the overnight hold (12.4, 4:15 AM Detroit)
- main: lfc-pack 1.5.7 (PR 1012, merged 3:35 AM). Draft PR 1013 = 1.6.0 (date-time format, format 2.2) on top of 1.5.7, branch claude/project-thread-lykxid; waits on the owner's card "Add a real date-time format to format 2 files?". Do not merge before the owner answers.
- Rival race: RACE-2026.12.04.md (moved to the private knowledge base archive 2026-12-23). Every Save and read won except e-commerce Save in WebKitGTK (49.2 vs Arrow 48.1 ms, a tie).
- Open leads (small):
  1. E-commerce Save in WebKitGTK: the page-side text preparation (word codes made on the page, preText/analyzeMap) is the critical path, about 25-30 of 50-60 ms. Tried and dropped: reusing the row before's code, helper-side word sort, short text sent joined, a Map vs object lookup (no difference in any browser).
  2. The first Save after warm() is 1.5-2x a steady one (WebKitGTK and Chromium, text as bytes). Most of it is the page-side link search running cold (WebKitGTK e-commerce 80 vs 24 ms) and cold helper code. opts.plan from an earlier Save skips the search. Tried and dropped: warm() with text as bytes and dates, a larger warm run, and 16,384 + 65,536 rows.
  3. Workbench in-race Save (the import still storing on 4 threads): byte-text gains vanish; suggested to the Workbench thread: warm({ workers: 2 }) and measuring the second Save with its view.f2plan.
  4. RULED OUT (12.4 4:24 AM): the possible Firefox Save hang was the race page, not lfc-pack. Its t_ec.html posts END when the import finishes without waiting for the Save, and the runner closes Firefox within a second, so a Save ending later never logged a line. With a page that waits for the Save (tw.html, 60 s cap) Firefox answered every Save: 1.6.0 22 of 22 (4 threads, and the worker reporting 16), live 1.5.7 8 of 8; the original page lost the line in 6 of 6. Files: /mnt/project-files/lfc-pack-races/firefox-save-hang-check-2026.12.04/. Robustness lead kept (not a seen bug): the Save helper pool has no time limit or re-send if a helper thread dies mid-job.
  5. Workbench re-race on PR 1013 (warm at live, Save awaits it), format 2 vs format 1 Save: after the import, Chromium and WebKitGTK even, Firefox 20-40% slower; during the import, format 2 is 1.1-2.6x slower in all 3.
- Handoff: HANDOFF-2026.12.04.md (moved to the private knowledge base archive 2026-12-23).

## 1.6.1 (12.4 evening, from the "Beat DuckDB on Save and import, part 3" thread's lookup): block-size guess without row objects (same bytes)
- What: packRowsBlocks guesses bytes per row with estCols(); it returned 0 for a { kind: 'ts' } column or any number typed array other than Float64Array, so every packBlock of such a column table built 1,024 row objects (and formatted every value) only for JSON.stringify. colTable also made 256 preview rows eagerly when a timestamp column was present. Workbench taxi Save blocks: about 15% of packing.
- Change (src/pool.js): estCols counts timestamp columns itself (text width fixed per fmt: 21 / 25 / 28 with quotes; NaN = 4; the same fit check as tsText, returning 0 so a bad value is still refused by the old path with the same message) and any non-BigInt number typed array (numTA); colTable formats only the timestamp columns' first 256 values for the check and makes preview rows when read.
- Same guess, same bytes: test/sizeguess.cjs (rows per block equal the row-object guess; passes on 1.6.0 too), 337 made-up tables, held-out e-commerce, SBA (first 60 MB), taxi (400k rows) byte-identical (Node check only).
- Fast gate v2, 2 rounds, 6 taxi blocks of 16,384 rows: timestamps Chromium -9.9 / Firefox -9.2 / WebKitGTK -7.8%; Int32Array whole numbers -10.3 / -4.8 / -8.9%; dates as text (path not touched) +6.0 / +0.8 / -2.2%, Chromium rerun at 4x x 4 rounds +0.3% with same-vs-same +1.0%.
- Lead (from the same thread, not done): date columns sent as seconds cost about 115 ns a value against 30-80 ns for plain numbers when packing; tsStore/dateMany/dateWrap are the place to look.

## 1.6.2 (12.4 evening, second cut from the same DuckDB part 3 request): seconds kept as seconds (same bytes)
- Format 1 tsCol: { unit: 's' } in a form without six digits, all whole and in range (no NaN), no SUMCAP: hands the seconds to dateWrap with dn.sec, which skips its remainder check and divide (the old path made ms, checked each with t % 1000, then divided back). Anything else takes the old path (same errors).
- Format 2 (my addition): tsSec does the same for timestamp holders (NaN allowed there, as tsTicks allows it); encDateA(..., sec) skips its check and divide.
- Same bytes: Node checks as for 1.6.1, plus format 2 (40 made-up tables, taxi 100k rows) and a sizeguess.cjs check that seconds give the same file as their milliseconds.
- Fast gate v2 at 4x, 4 rounds (format 1, 6 taxi blocks): date columns alone Chromium -21.7 / Firefox -3.9 / WebKitGTK -11.1%; whole table -6.3 / +0.0 / +0.8% (same-vs-same up to 2.5%). Format 2 tables.pack, 2 rounds: date columns -9.9 / -5.8 / -6.2%; whole table -1.9 / -1.8 / -1.3% (same-vs-same up to 2.0%).
- Lead left: a holder in ms (unit 'ms') still pays the remainder check (needed: a fraction of a second must be found); whole-second ms data could use an integer check on t / 1000 instead of %.

## 1.6.3 (12.4, 8:20-8:45 PM, orchestrater ask: Save packing cost for the Workbench race): date-holder cuts (same bytes)
- Where date time went after 1.6.2 (Node profile, direction only): taxi date column ~60-70 ns a value vs ~35 for the same seconds as plain numbers; skipping dateMany alone gave ~45. dateMany (hash on the double's halves, Int32 index table, compare by reading a[j]) was ~17-20 ns a value on taxi blocks.
- secMany (flat.js): for whole seconds >= 0 (tsCol's road only): bitmap over [lo, hi] when the range is under 64 bits a value (lo/hi gathered in the copy loop), else a Float64Array table of the values with -1 as empty and Math.imul(x | 0, ...) as hash. Same answer as dateMany (4,000 random arrays). Taxi blocks: about 6.5 vs 17 ns a value; some taxi blocks have outliers (range 28,000-40,000 x n) and take the table.
- Milliseconds: tsCol and format 2 tsSec take ms holders whose values are whole ms and whole seconds (q = t / 1000 exact for integer t in range; non-integer t is refused there, as t / 1000 could round to a whole number).
- Fast gate v2 at 4x, 4 rounds: date columns in seconds Chromium -9.0 / Firefox -17.0 / WebKitGTK -16.2%; in ms -32.3 / -21.9 / -18.8%; whole taxi table -2.7 / -3.9 / -0.4%; same-vs-same up to 2.5%.
- Left (date path): colTable still checks every value >= 0 and formats 256 values per call; estCols walks 1,024 values per date column; the number layouts (wasm) are now most of a date column's cost, as for numbers. Bigger lever for the Workbench race is not the date path any more: the race Save is one-thread packing while the import still stores.

## 1.6.4 (12.4 9:08 PM, DuckDB part 3 request for the Workbench after the owner's laptop run): opts._hold hook (same bytes)
- packRowsBlocks' yielding loop calls opts._hold() after each block but the last; a returned thenable holds the next block until it settles (either way, so a rejected hold cannot stall). Not a function: ignored. Only the yielding path (more than one block and MessageChannel present).
- Use: Workbench pauses background storing while a Save packs (that thread: cloud taxi Save 488-500 vs 560-650 ms).
- test/hold.cjs: same bytes, calls = blocks - 1, every hold settled. Fast gate v2 without the hook, 2 rounds: -3.1% to +1.0% (same-vs-same up to 3.6%).
- Owner card before merge (orchestrater 12.4 9:09 PM: new options go to the owner, precedent 12.3).

## 1.7.0 (12.4 10:11-10:30 PM, memory-compression thread hand-over): memory-compression 4.0.0 inside, kind 9 in the Python and Go readers
- Rebuilt with memory-compression 4.0.0 (PR 1018): V3 page kind 9 (context tables) can appear in format 1 'M' columns and format 2 number pages. Older readers (JS, Python, Go) stop with "unknown page kind" on such files; owner card needed before merge (1.6.0 precedent).
- Python: _v3_ctx in python/lfc_pack.py (dispatch in _v3_page). Go: v3ctx in go-reader/mcv3.go (case 9 in v3page); lfcpread binary rebuilt. Same double arithmetic as decodeIP in memory-compression/src/v3.js.
- Tests: vectors/numbers-v3-ctx.* (new vector, 12,000-row bursty walk, 1 kind 9 page); test/run.js writes ctx.lfc and test/pycases.py fails if no kind 9 page is read; test/v2/vectors.cjs adds 'ctx' (format 2). Note: `node test/vectors.cjs --update` is broken (summary() on the column-summary case throws, and it rewrites old vectors with different bytes); the new vector was written by hand with JF.pack.
- Checked value-exact in Python and Go: held-out taxi100k, SBA 60 MB, e-commerce (packRows), synthetic bursty, format 2 vectors (36 files each). Only the bursty column and a taxi number column actually produce kind 9; held-out SBA/e-commerce never do.
- Sizes: taxi numbers (98,304 rows) format 1 653,368 -> 650,756 (-0.40%), format 2 644,259 -> 638,289 (-0.93%); taxi 400k packBlock 3,875,045 -> 3,870,218; SBA, e-commerce identical.
- Fast gate v2, 2 rounds, 1.6.4 vs 1.7.0 (cells /tmp/claude-0/sg/g9/cells.html: tnum packBlock taxi numbers with M on, sba packBlock, t2 tables.pack taxi numbers, tread unpackColumns): Chromium -1.9/-0.9/-0.4/+2.7, Firefox +1.0/-1.1/+4.3/0.0, WebKitGTK -1.5/+1.1/-2.3/0.0. A/A (1.6.4 vs copy): Chromium +4.8/-0.4/-1.8/+5.6, Firefox +0.1/-0.3/-0.9/+0.6, WebKitGTK +3.9/-1.1/-0.9/-2.7. Not done: 4x rerun of Firefox t2 (+4.3), rival race.
- Leads from "Analyze LFCP ground-up redesign" (12.4 10:25 PM): (1) tryLink compares numbers with === so -0 inside a group of 0 may come back as 0 when a link is chosen; fix with Object.is keeping NaN equal; (2) higher exception cap 3-7% smaller on 6 of 11 slices (read cost untested); (3) smaller search sample enough on most slices. DESIGN.md 1.11, draft PR 1020.
