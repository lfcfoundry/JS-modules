# CODEX-2026.11.30: LFCP format 2 rewrite, current state for a handoff at any moment

Kept current by the "Rewrite LFCP from scratch" build thread at each finished step. Last update: 11:08 AM Detroit, Mon Nov 30 2026.
Read this first. For harness commands, bug-hunting places, traps, rules and how to report back, sections 5-9 of
`CODEX-2026.11.29.md` (same folder) still apply. Where the two files differ, this one wins.

## Where things are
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
