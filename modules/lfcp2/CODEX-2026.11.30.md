# CODEX-2026.11.30: LFCP format 2 rewrite, current state for a handoff at any moment

Kept current by the "Rewrite LFCP from scratch" build thread at each finished step. Last update: 9:35 AM Detroit, Mon Nov 30 2026.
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

## In flight (9:35 AM)
- **e-commerce "read every column" in WebKitGTK**: 1.38x today's (14.5 vs 10.5 ms). Firefox is now 1.03 (noise).
  - Per column in WebKitGTK (ms): Description link 2.96, StockCode 2.26, InvoiceNo 1.86, CustomerID link 1.72, InvoiceDate 1.60, Quantity 1.34, UnitPrice 1.32, Country 1.00.
  - Microbench `bench/harness` page `arrb.html`: `new Array(n)` filled in order beats `new Array(n).fill(null)` in all 3 browsers (WebKitGTK at 540k rows: 1.14 vs 3.52 ms).
  - A fast gate is running on `denseArray` = `new Array(n)` (build `lfcp2bare.js`, output `gate-bare1.txt`, read cells only). Keep it only if no read cell gets slower.

## What Codex could pick up next (in order)
1. Whatever the dense-array gate leaves: cut WebKitGTK time in the link fast path (`readCol`, `c.link === 1` branch) and `decText` (dict branch).
2. Full gate after the metadata change. Hot paths are unchanged, but it is not gated yet.
3. Streams: time `lfcp2-stream.js` in the 3 browsers; link tables that grow page by page.
4. A list kind for Typeface Studio outlines; page-level stats for static files.
5. Ship plan: a JS-modules PR. Fetch origin main first and check `git merge-base --is-ancestor origin/main HEAD`. Keep the diff to `modules/lfcp2`, `modules/zstd-kit`, plus the shared CHANGELOG.md, README.md, demos.html, llms.txt and modules.json. Run `tools/module-pages/build.py --all` if the README changes. At most 3 open JS-modules PRs. Nothing ships while any measure is over ~1.05 of today's format without an owner card.
