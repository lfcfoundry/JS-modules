# LFCP format 2: clean-slate design, draft 1 (2026.11.29)

Owner, 9:35 AM Detroit: "Full rewrite from scratch". 9:36 AM: "I'd rather see what you can come up with with nothing holding you back."
Design owner: thread "Analyze LFCP ground-up redesign". Build, browser timing, old-file reader and gates: thread "Rewrite LFCP from scratch".
Status: draft 1. The size results are measured with a working prototype that round-trips every value. Speed is not measured yet; it goes through the build thread's harness in the 3 test browsers.

Update 2026.12.04, 10:30 PM Detroit: the design shipped as lfc-pack 1.0.0 and later (format 2). The follow-up results from Tasks A to F and the 12.3 measurements are in section 1.11. The older sections below are kept as written on 11.29, so where they differ, section 1.11 is newer.
Update 2026.12.05: section 1.11.9 adds the Codex follow-up (PR 1019), and section 1.11.10 adds the Codex Task G review, the corrections made from it, and local read-time diagnostics for higher exception caps. The cap question stays open.

## 0. What makes it next generation (summary, 10:22 AM Detroit)

One format for every LFC Foundry app that stores data: the base format for LFCP Workbench, and usable by Netflow Map, Story Editor and Typeface Studio. It does seven things together that no single rival format does:
1. **Smaller than Parquet everywhere we measured:** 0.60 to 0.99 of Parquet zstd-3 on 11 held-out slices, and smaller than today's LFCP on every one (sections 1, 1.1, 1.3).
2. **Columns that decide each other are stored once** (links), the main new idea. Up to 466 of 703 columns on the exoplanet table.
3. **Headstart metadata:** exact types, formats and facts in the file, so apps skip guessing, dictionary building and text comparisons when sorting (section 1.5).
4. **Read, edit and save while compressed:** in memory it stays packed, edits touch only their pages, and saves write only what changed (section 1.6).
5. **Static or streaming with one reader:** streaming costs 0 to 4% in size on most tables (section 1.7).
6. **Less memory:** text kept as word lists plus codes uses 1.3 to 4.5 times less memory than plain strings, and up to 17 times less in WebKitGTK (section 1.4).
7. **One file holds whatever the app has:** tables, graphs, nested documents, number lists and binary blobs, each stored its best way (section 1.8).

## 1. Result first

A prototype built on the ideas below stores the held-out tables in **0.60 to 0.74 of Parquet zstd-3's size** (draft 1.1, with links on two columns: 0.596 to 0.737; see 1.1). Today's lfc-pack, as Workbench saves it, is 0.95 to 1.05. Every value of every column was decoded back and compared; no column failed.

| Held-out slice | Rows x columns | Parquet zstd-3 (bytes) | lfc-pack 0.26.18 as Workbench saves it | lfc-pack, table data only | **Clean-slate prototype** |
|---|---|---|---|---|---|
| e-commerce | 100,000 x 8 | 557,011 | 1.049 | 0.970 | **0.597** |
| SEC num | 200,000 x 10 | 1,976,326 | 0.954 | 0.907 | **0.644** |
| SEC pre | 200,000 x 10 | 2,178,854 | 0.951 | 0.920 | **0.671** |
| SBA (rows 1 to 25,000) | 25,000 x 116 | 2,492,435 | 0.999 | 0.880 | **0.696** |
| SEC tag (new, unseen while designing) | 91,794 x 9 | 3,864,950 | 0.953 | 0.954 | **0.737** |
| SBA rows 200,001 to 225,000 (new, unseen) | 25,000 x 116 | 2,295,374 | 1.031 | 0.903 | **0.671** |

- Labels: sizes are **measured** (exact bytes, nothing timed). The prototype total includes an **estimated** binary index (24 bytes of statistics per page per column plus the column names). The quick-look extras for the first screen are not in the total; draft 1 caps them at about 1% of the file (**estimated**).
- At the archive setting (zstd level 19 on both sides) it is still **0.59 / 0.68 / 0.69** of Parquet at level 19 (e-commerce, SEC num, SBA; **measured**).
- No data-specific tuning. The only fixed numbers are general ones: pages of 65,536 values, links may carry up to 1% exceptions, a word list is tried when there are fewer distinct values than 90% of the rows, and a link source must have fewer distinct values than half the rows. The two "new" rows of the table were run once, after the design was set, and land in the same range.

### 1.1 Update 9:47 AM Detroit: links decided by two columns (prototype proto4.cjs, all values round-trip)

| Slice | Draft 1 | **Draft 1.1** | Columns linked (of which on two columns) |
|---|---|---|---|
| e-commerce | 0.597 | **0.596** | 5 (1) |
| SEC num | 0.644 | **0.636** | 4 (2) |
| SEC pre | 0.671 | **0.664** | 3 (2) |
| SBA rows 1 to 25,000 | 0.696 | **0.639** | 68 (16) |
| SEC tag (unseen) | 0.737 | **0.737** | 2 (0) |
| SBA rows 200,001 to 225,000 (unseen) | 0.671 | **0.629** | 66 (9) |

Pair sources are ranked on a 4,096-row sample by how many rows break the rule, and only pairs among the best 6 are checked in full (the same sampling the writer will use).

### 1.2 First-screen part size (measured, ql.cjs)
- Quantile grid (317 points per number column, stored through memory-compression) plus top 16 labels per text column: 0.1 to 1.6% of the clean-slate file.
- Chart bins at 512 per number column would add 0.6 to 3.7% on the small tables, so bins are only written for tables where reading the column itself would be slow. Reading one whole column of a 25,000 to 200,000 row table already takes 2 to 8 ms in all 3 test browsers (measured this morning), which is fast enough to draw from directly. Rule for draft 1.1: bins only when the table has more than about 1 million rows, sized to fit the 1% budget.


## 1.3 Update 10:12 AM Detroit: five fresh data sets never seen while designing (sizes, all values round-trip)

| Fresh slice | Rows x columns | Parquet zstd-3 | lfc-pack 0.26.18 as saved | lfc-pack table data | **Clean-slate** |
|---|---|---|---|---|---|
| IPL ball by ball (Cricsheet, hidden H8) | 200,000 x 27 | 658,507 | 0.850 | 0.759 | **0.731** |
| UK Land Registry 2023 (hidden H3) | 200,000 x 16 | 4,566,970 | 0.978 | 0.961 | **0.797** |
| Wikipedia page views, one hour (hidden H4) | 200,000 x 4 | 2,076,134 | 0.880 | 0.877 | **0.855** |
| Wikipedia articles, long text (holdout folder) | 5,000 x 4 | 7,870,165 | 1.136 | 1.136 | **0.993** |
| NASA exoplanets, 703 columns (hidden H6) | 6,473 x 703 | 8,257,543 | 0.918 | 0.883 | **0.665** |

Across all 11 slices the clean-slate design is **0.60 to 0.99 of Parquet's size**, and smaller than today's lfc-pack on every one. The gain depends on how much the columns decide each other: wide, linked tables (SBA, exoplanets with 466 of 703 columns linked, e-commerce) land at 0.60 to 0.67, while long free text (Wikipedia articles) only ties Parquet, because there is little to link and zstd already does most of the work. The first-6 range of 0.60 to 0.74 was on the friendly side.

## 1.4 Memory, measured in the 3 test browsers (memory/ folder)

114 text columns (SBA, e-commerce, SEC num, Land Registry; 112 MB of text). Each form was built once and twice in fresh browser launches; the growth from one copy to two is the memory one copy really holds (this removes leftover garbage from building it).

| Form in memory | Chromium 156 (its own memory gauge) | Firefox 158 (process memory, 2 copies minus 1) | WebKitGTK 2.52.6 (process memory, 2 copies minus 1) |
|---|---|---|---|
| Plain strings, one per row (today) | 59 MB | 158 MB | 654 MB |
| Word list plus codes | 46 MB (0.78x) | 43 MB (0.27x) | 146 MB (0.22x) |
| Word list plus codes for repeating columns, raw bytes plus offsets for mostly-distinct ones | 33 MB (0.55x) | about 0 to 40 MB (too noisy to read) | 39 MB (0.06x) |

So the earlier "4 to 20 times less" guess holds in WebKitGTK (4.5x to 17x) and partly in Firefox (3.7x for codes), but only 1.3x to 1.8x in Chromium, which already stores repeated short text compactly and whose gauge may not count all text memory. Chromium's process-memory method was too noisy to use (it grew only 13 to 29 MB per copy for every form). Labels: measured, one launch per form and browser, 4-core cloud machine.

## 1.5 Headstart metadata (owner, 10:09 AM Detroit)

Owner's words: "make sure to include the headstart metadata in the save file format so that whether it's used as a static save file or a streaming data format that the metadata allows the readers and editors to import and sort it super fast. Offload as much guessing onto metadata in the file so the apps and devices can use this format faster than any other."

Design (where each piece lives):
1. **Start head (first bytes of the file; enough for streaming).** Magic and major at the start too. Per column: name, exact logical type (whole number with bit width, decimal with its scale, double, date-time with unit, time zone and the original text format so dates rebuild exactly, true/false, text, label, JSON), nullable, whether text is all ASCII, the longest value, decimals to show, the link source(s) and the encoding plan. Row count if known. App state (column order, widths, last sort, filters) as optional JSON so an editor reopens exactly where the user left off.
2. **Page header (in front of every page; a stream can use each page as it arrives).** Rows, encoding, length, check, null count, distinct count, min and max (for text: the smallest and largest word codes), flags: sorted inside the page, all distinct, all ASCII.
3. **Column facts (in the end index; also in the start head when the writer already knows them, as on a re-save).** Whole-column min, max, null count, distinct count, sorted direction, unique (a key column), "rows are sorted by" list, word list sorted (so **codes equal sort ranks**), and per-word counts for label columns (instant group counts and filter lists).
4. **Ready-made sort orders (optional, opt-in per column).** The row order for a column the user sorted by, stored packed.

What it removes from the app (no guessing left): type and date-format guessing at import (exact types in the head), building dictionaries at import (the word list and codes are the dictionary, already numbered), sorting text with string compares (codes are ranks, so sorting a text column is a counting sort over small integers), the first sort of a sorted table (the "rows are sorted by" list), and scanning for min, max, null and distinct counts (column facts).

Measured size cost (head.cjs, on the clean-slate files):

| Part | e-commerce | SEC num | SBA (116 columns) |
|---|---|---|---|
| Start head | 0.06% | 0.02% | 0.30% |
| Page headers | 0.11% | 0.07% | 0.16% |
| Column facts plus per-word counts | 3.53% | 1.07% | 1.21% |
| One ready-made sort order (median column) | 17.7% (0.59 bytes a row) | 3.6% (0.22) | 0.3% (0.17) |
| Ready-made orders for every column | 140% | 79% | 76% |

Rule from this: start head, page headers and column facts always (about 1.3 to 3.7% in total, and per-word counts are capped to fit a 1% budget, keeping the most frequent words first, which should bring e-commerce near 1.5%; estimated, not yet measured); ready-made sort orders only for the columns the user actually sorted by. Text columns never need one, because their codes already are their order. Every number here is a size; the import, sort and first-screen times with and without the headstart are being built and timed by the build thread in the 3 test browsers.

## 1.6 Read, edit and save in the compressed state (owner, 10:16 AM Detroit)

Later: the real edit code was measured in 1.11.2 (sizes and round-trips) and 1.11.3 (memory, local diagnostic only).

Owner's words: "make sure the format is very compressible and can be read, edited, and saved in that highly compressed state, static or streaming".

Design (agreed with the build thread, which builds and times it):
1. **In memory the file stays packed.** Pages open on demand and the least recently used ones close again (as memory-compression's pager already does). Word lists and codes stay packed, so a 1 GB table never has to exist unpacked.
2. **Edits batch in memory.** Each touched page keeps a short change list (row to new value). Reads merge it on the fly. The page is re-encoded only on save, or when its list passes about 5% of its rows, so typing in a cell never re-encodes anything.
3. **New text values** go into a small "extra words" piece for the column; existing codes never change. The "codes equal sort order" flag turns off for that column until the repack, and a rank table covers sorting meanwhile.
4. **Links survive edits.** A value that breaks a link becomes an exception. If a page passes 1% exceptions, that column falls back to its own encoding for the touched pages only. An edit to a source column re-checks only its dependents' touched pages.
5. **Inserted and deleted rows:** pages carry their own row counts, so a page can grow or shrink with no renumbering of later pages.
6. **Saving writes only what changed.** Changed pages are re-encoded and appended, followed by a new index. Unchanged pages are copied byte for byte (or not rewritten at all, for an append save in browser storage). The index counts the dead bytes, and a repack at idle (when dead space passes 20%, or on "save compact") brings the file back to full compression.
7. Static and stream files use the same page and word mechanism, so editing works on both.

Size cost: none after the repack. Between repacks, dead space is capped at 20% of the file. Times for read, edit and save in the 3 test browsers: being built and timed by the build thread.

## 1.7 Streaming, measured (clean-slate/proto7.cjs with STREAM=1; all values round-trip)

In stream mode the writer can't see the whole column before writing, so each page carries the new words first seen in it (sorted and front-coded inside that page) and link tables grow page by page. A rank table at the end restores sort order.

| Slice | Static | Stream | Stream cost |
|---|---|---|---|
| e-commerce | 331,893 | 333,423 | +0.5% |
| SEC num | 1,257,078 | 1,281,735 | +2.0% |
| SEC pre | 1,447,357 | 1,559,106 | +7.7% |
| SBA | 1,593,545 | 1,593,779 | 0.0% |
| SEC tag | 2,847,193 | 2,969,778 | +4.3% |
| SBA rows 200,001 to 225,000 | 1,442,746 | 1,404,961 | -2.6% |
| IPL | 481,319 | 487,569 | +1.3% |
| UK Land Registry | 3,638,242 | 3,755,148 | +3.2% |

Without the per-page sorting the cost reached +34% (SEC pre), so the page-level sort is part of the design. A stream file can be turned into a static one by the idle repack.

## 1.8 One format for all the apps (owner, 10:17 and 10:20 AM Detroit)

Owner's words: "Look at this rebuild project at an attempt to define and create a truly next generation data format" and "It should be able to be used in all most of our apps where it makes sense like netflow map, LFC story editor, typeface app, and be the base format for LFCP Workbench, etc."

| App | What it stores today | How format 2 holds it |
|---|---|---|
| LFCP Workbench | big flat tables | the core case: pages, links, headstart, edit in place |
| Netflow Map | `packTables({meta, nodes, links})`: node and link tables plus layout positions | several named tables in one file; a link list part (node starts plus targets, the graph section idea from format 1) stored through the number encodings; positions as number columns |
| Story Editor | one small nested document (35 to 46 KB of JSON: passages, blocks of text, items) | a whole-document piece. **Measured:** shredding these tiny documents into columns gives 19.5 to 19.9 KB because of per-column overhead, while one zstd piece gives 8.3 to 10.1 KB (zstd level 19: 7.2 to 8.8 KB; today's lfc-pack 8.6 to 10.2 KB). So the writer compares "shredded" against "one piece" per table and keeps the smaller; small documents stay one piece. |
| Typeface Studio | glyphs with contours of points, plus exported font files | a list type (list lengths plus flattened values, with differences between neighboring points through the number encodings) and a blob type for already-compressed bytes (fonts, images), stored as-is with no second compression |

New registry entries for this: list (lengths plus inner column), blob (raw bytes, never recompressed), document piece (canonical JSON in one zstd piece), and graph (node starts plus targets). A file is a set of named tables, each with its own kind. Measured (sizes in bytes; every value round-trips; prototype clean-slate/proto7.cjs, graph.cjs, glyphs.py):

| App data | JSON | JSON + zstd-3 | Today's lfc-pack | **Format 2 design** |
|---|---|---|---|---|
| Netflow test map (30,000 nodes, 94,597 links; generated test data) | 7,544,508 | 742,814 | 370,401 (`packTables`) | **259,366** (0.70 of today; links sorted by source, stored as node numbers) |
| Netflow SBA recipient-to-ZIP map (50,000 nodes, 41,938 links; built from the held-out SBA upload) | 6,495,880 | 1,184,883 | 1,369,337 (`packTables`) | **888,582** (0.65 of today) |
| Typeface: Nunito outlines (383 glyphs, 6,672 points) | 95,595 | 24,551 (zstd-19: 20,248) | n/a | **14,375** (0.59 of zstd-3; the font's own uncompressed outline table is 24,836) |
| Typeface: Fraunces outlines (367 glyphs, 9,900 points) | 140,320 | 39,732 (zstd-19: 32,110) | n/a | **21,486** (0.54 of zstd-3; the font's own outline table is 34,079) |
| Story Editor stories (2 examples) | 35,168 to 45,742 | 8,264 to 10,128 | 8,580 to 10,202 | **8,264 to 10,128** (one-piece document; shredding would give 19.5 to 19.9 KB) |

Netflow links sorted by source and stored as node numbers are 2 to 14% smaller than in their original order, so the graph part keeps links sorted by source and writes the original link order only if the app needs it. Typeface points are stored as the step from the previous point in the same contour.

## 1.9 Long free text (measured, Wikipedia articles, 21.3 MB of text in 5,000 rows)

Later: Task A and the whole-file level-19 test are in 1.11.1 and 1.11.2. The level choice is an owner decision.

Sizes of the article text column (bytes): zstd-3 whole 7,698,987; zstd-19 whole 5,719,125 (4 MB pages 6,144,679); xz 4 MB pages 6,003,985; brotli-11 whole 5,747,319; PPMd order 8 whole 4,757,596 (4 MB pages 4,937,794; 1 MB pages 5,371,396). Parquet file: zstd-3 7,870,165, zstd-19 6,240,371.

Decode time of one 4 MB page, ms, median of 5 (text/tx.html):

| | Chromium 156 | Firefox 158 | WebKitGTK 2.52.6 |
|---|---|---|---|
| zstd-3 | 16.8 | 13 | 12 |
| zstd-19 | 13.2 | 11 | 11 |
| PPMd order 6 (wasm) | 577 | 526 | 470 |
| PPMd order 8 (wasm) | 832 | 794 | 800 |

Design rule from this:
- **Save** writes long text with zstd-3, same speed as Parquet (ties on size).
- **The idle repack** re-compresses long-text pages with zstd-19 at 4 MB pages: the text drops to about 0.80 of Parquet zstd-3 (about 0.98 of Parquet at zstd-19) and reads slightly faster than zstd-3. The user never waits for the slow compression.
- **Archive option** (not default): PPMd order 8 at 4 MB pages gives about 0.64 of Parquet zstd-3, but reads 40 to 60 times slower (0.5 to 0.8 s per 4 MB page). Only for cold archives; read only the pages on screen. Needs an owner card before it ships, since it is slower to read.
- Still open: beating Parquet zstd-19 clearly on long text at zstd-like read speed. Ideas: a trained zstd dictionary per text column, and sorting or grouping similar rows before compression when the app allows reordering.

## 1.10 Speed trade-offs, sized (clean-slate/proto8.cjs, all values round-trip)

Later: the bounded link-search sweep is in 1.11.5.

Size change against the full design (positive = bigger):

| Setting | e-com | SEC num | SEC pre | SBA | IPL | Land Registry |
|---|---|---|---|---|---|---|
| No two-column links | +0.1% | +1.3% | +1.1% | +9.0% | +3.8% | +0.0% |
| A link must save at least 10% of the column and 2 KB | +0.5% | +0.2% | +0.2% | +0.9% | +1.2% | +0.0% |
| memory-compression only when over 5% smaller | 0 | 0 | 0 | +0.03% | 0 | 0 |
| All fast settings together (no pairs, link minimum, both margins) | +0.5% | +1.4% | +1.1% | +9.8% | +4.7% | +0.0% |

Recommendation: keep pair links but find them in idle time (first Save on a new table uses single links only, which costs up to 9% on SBA until the idle repack). Use the 10% / 2 KB link minimum always: it costs at most 1.2% and drops the links that cost the most read time per byte saved. The memory-compression margin costs nothing, so use it.

Where the gain comes from (measured per column, see `clean-slate/*.json`):
1. **Links between columns**, the biggest new idea. Many columns are decided by another column: an e-commerce product's Description by its StockCode, an invoice's date, customer and country by the InvoiceNo, and SBA county names, agency names and office codes by their code columns. A linked column stores only a lookup table from the source column's distinct values, plus a short list of rows that break the rule (at most 1%). e-commerce: 4 of 8 columns link, about 170 KB saved of 500 KB. SBA: 52 of 116 columns link (57 on the unseen rows).
2. **Numbers through memory-compression 3.x pages**, or plain whole-number differences when those are smaller. The SEC `value` column goes from 778 KB to 511 KB.
3. **Text as a sorted, shared word list**: each distinct value is stored once for the whole column, sorted and with shared starts cut ("front coding"), and the pages hold only small codes.
4. **A chooser** tries each candidate on every column and keeps the smallest.

## 1.11 Follow-up results, 2026.12.01 to 12.04 (folded in 2026.12.04, 10:30 PM Detroit)

This section adds the Task A to F results without changing the older numbers above, which stay as history. Every item is labeled with one of these:
- **Measured**: exact byte counts or exact read-back checks.
- **Estimate**: the prototype's own totals, which include a guessed index. These are not built files.
- **Local diagnostic**: browser runs on the 4-core cloud machine with few repeats. They are not owner-device results.
- **Limit**: what a result does not show.

Reports are in `results/`. The B to F reports arrived in pull request 1019, which is not merged at the time of writing, so their links resolve only once it merges.

### 1.11.1 Long free text (Task A, Codex, `results/RESULTS-A-2026-12-01.md`)

Data: Wikipedia, 5,000 articles (21,347,267 bytes), plus a new set never used before: Open Food Facts `ingredients_text`, the first 50,000 non-empty values (10,831,823 bytes).

**Limit, Open Food Facts sample:** it is a fixed prefix taken from source records 1 to 51,602, not a random sample, and its entries are much shorter than Wikipedia articles (median 177 bytes per row). Its results may not hold for other parts of that data set or for long articles.

**Measured, compressed text only.** These are frame totals with no container, page index or headers. The Parquet figures are text-only Parquet files.

| Candidate | Wikipedia vs Parquet zstd-3 / zstd-19 | Open Food Facts vs Parquet zstd-3 / zstd-19 |
|---|---|---|
| First 1 MiB at zstd-3, then 4 MiB pages at zstd-19 | 0.80 / 1.02 | 0.64 / 0.87 |
| 4 MiB pages of PPMd order 8 | 0.68 / 0.86 | 0.52 / 0.71 |
| Trained zstd dictionary | bigger than plain zstd-3 | not tried |
| Rows grouped inside 4 MiB pages | 0.1% smaller than whole-file zstd-3 | not tried |

**Local diagnostic:**
- The zstd-19 pages decode at close to zstd-3 speed, at 1.4 to 3.6 ms per MiB across the runs.
- PPMd 4 MiB pages decode 32.2 to 66.4 times slower than zstd-3 (Wikipedia 61.1x, 66.4x and 62.2x in Firefox, Chromium and WebKitGTK; Open Food Facts 32.6x and 32.2x in Chromium and WebKitGTK). These ratios come from median cloud browser times.
- Browser coverage: Wikipedia ran in all 3 browsers. Open Food Facts ran in Chromium and WebKitGTK only, because Firefox reported 162 partway through and those runs were dropped.

**Limits:**
- Parquet decode time was not measured. These are payload sizes, not whole files.
- The Open Food Facts results come from the fixed-prefix sample described above, not a random sample.

### 1.11.2 Whole-file level 19, edits and a link bug (Claude, 2026.12.03, `results/RESULTS-CLAUDE-2026-12-03.md`)

**Measured, idle repack at zstd level 19.** This used a scratch copy of lfc-pack 1.1.0 with only the zstd level changed.
- Whole files were 6 to 27% smaller on 11 held-out sets.
- Wikipedia went from 0.987 to 0.735 of Parquet zstd-3.
- Every value round-tripped.

**Local diagnostic, read-all time.** Medians of 7 runs in alternating order, each with an A/A arm (the same file read twice) to show noise.
- Results were within noise on 5 sets in all 3 browsers, except Firefox on Wikipedia: +12.6%, against an A/A of 0.7%.
- Writes at level 19 are much slower. The build thread measured the repack at 5 to 16 times as long in browsers.

**Owner decision record (the follow-up results below do not change it):**
- 2026.12.03, 1:18 AM: the owner picked "Level 19 everywhere".
- The build thread then measured the browser repack cost and put a second card to the owner.
- lfc-pack 1.2.4 (PR 995) ships the idle repack at level 9: 3 to 9% smaller, at 1.2 to 1.8 times the repack time.
- Whether to go further toward level 19 stays the owner's call.

**Measured, edit-in-place with the real edit code (`LfcPack.tables.edit`).**
- Runs covered 0.1%, 1% and 10% of cells, over 10 to 100 saves, on 4 sets.
- A compacting repack had the same size as a fresh write.
- No value was lost.
- A save wrote 1 to 2% of the file for small edits.

**Bug, fixed in lfc-pack 1.2.0 (PR 990).**
- What went wrong: a link used each group's first row as its value. If that row was an odd one, the link broke. Copying values into 100 cells of e-commerce made a fresh write 43% bigger.
- The fix: try the majority value when the first-row value fails the limit.
- This was Task F item 5.

### 1.11.3 Memory during edits (Task B, Codex, `results/RESULTS-B-2026-12-04.md`)

**Local diagnostic, one fresh launch per copy count, no repeats.** This used the real edit code on lfc-pack 1.3.2 files: 114 text columns and 7,080 edits per copy over 10 saves. Process memory figures are in MiB.

| Browser | Copies | Start | Highest sample | End | Page heap, highest / final |
|---|---|---|---|---|---|
| Chromium 156.0.8078.79 | 1 | 869 | 1,187 | 1,181 | 196 / 178 |
| Chromium 156.0.8078.79 | 2 | 882 | 1,271 | 1,238 | 224 / 170 |
| WebKitGTK 2.52.6 | 1 | 452 | 844 | 661 | not exposed |
| WebKitGTK 2.52.6 | 2 | 454 | 829 | 724 | not exposed |

**Limits:**
- Firefox was not run. The installed copy reported 162.0b4, and the test pin is 158.0.
- With one run each, the second copy shows as +56 to +84 MiB in Chromium and -14 to +64 MiB in WebKitGTK, depending on the reading. That spread means **no stable per-copy memory figure** can be taken from this.
- These figures are not comparable with section 1.4, which built different in-memory forms.
- No owner device was used.
- The page did not re-check the edited values. Value round-trips come from section 1.11.2.

Repeated paired runs, including Firefox 158, are needed before quoting memory during edits.

The repeated runs (Task B2) are in section 1.11.9.

### 1.11.4 Wider app checks (Task C, Codex, `results/RESULTS-C-2026-12-03.md`)

**Measured** (Parquet and lfc-pack 1.3.2) and **estimate** (proto8), on 44 tables. Every table read back exactly from Parquet and lfc-pack, and proto8 reported 0 bad columns.

| Asset | proto8 estimate (bytes) | Parquet zstd-3 (bytes) | lfc-pack 1.3.2 (bytes) | proto8 / Parquet | lfc-pack / Parquet |
|---|---|---|---|---|---|
| IPL batter to bowler graph | 91,077 | 111,022 | 91,722 | 0.82 | 0.83 |
| Land Registry town to district graph | 28,380 | 43,659 | 28,994 | 0.65 | 0.66 |
| SBA agency to recipient graph | 358,597 | 505,913 | 359,240 | 0.71 | 0.71 |
| Story: The Drowned Archive | 23,397 | 52,937 | 21,926 | 0.44 | 0.41 |
| Story: The Keeper's Light | 22,216 | 53,943 | 19,862 | 0.41 | 0.37 |
| Fraunces | 38,834 | 64,268 | 39,899 | 0.60 | 0.62 |
| Nunito | 24,642 | 41,311 | 25,602 | 0.60 | 0.62 |
| Roboto Flex | 18,873 | 33,552 | 19,832 | 0.56 | 0.59 |
| Roboto Mono | 29,314 | 48,168 | 31,086 | 0.61 | 0.65 |
| Roboto Serif | 30,213 | 50,156 | 31,370 | 0.60 | 0.63 |
| Roboto Slab | 20,750 | 36,302 | 21,841 | 0.57 | 0.60 |
| 6 small LFC prototype fonts, summed | 11,318 | 32,400 | 16,684 | 0.35 | 0.51 |

**Limits:**
- These test sizes and value round-trips in app-shaped tables. They are not imports into the Netflow Map, Story Editor or Typeface Studio apps.
- The graphs are aggregated from real rows by a stated edge rule.
- The story rows are a projection made for this check, not the editor's own save path.
- Composite glyphs are not expanded.
- No speed or memory was measured.

This widens each app's check from 2 files to 3 graphs, 2 stories and 12 fonts. It replaces the "2 files each" caveat in section 1.8 for size only.

### 1.11.5 Cost of the link search (Task D, Codex, `results/RESULTS-D-2026-12-04.md`)

**Estimate.** All 594 requested settings ran: 11 slices x 6 exception caps x 3 ranking samples x 3 pair-candidate limits.
- Each slice and cap is compared with the **largest setting in this grid** (a 16,384-row sample and 10 candidates). That is a bounded reference, not an exhaustive or best-possible search.
- Some smaller settings came out smaller than the reference (up to 2.4% smaller on IPL).
- "Pair attempts" counts link tries that reached the full data. It stands in for effort and is not a time.

**What it shows:**
- **Most slices need little search.** The cheapest setting within 0.5% of the reference used a 1,024 or 4,096-row sample with only 3 candidates on SEC num, SEC tag, Land Registry, page views and Wikipedia at every cap, and on e-commerce at caps up to 10%.
- SBA and exoplanets need the larger settings at some caps: exoplanets used 16,384 / 10 at 5 of the 6 caps, with 11,933 to 16,273 pair attempts.
- **A higher exception cap is smaller in the prototype.** This is the bounded reference at a 25% cap against a 1% cap:

| Slice | SBA | SBA late | Exoplanets | e-commerce | Land Registry | IPL | SEC pre | SEC num | SEC tag | Page views | Wikipedia |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 25% cap vs 1% | -6.8% | -7.0% | -7.4% | -5.3% | -4.5% | -3.3% | -3.0% | -0.6% | 0.0% | 0.0% | 0.0% |

The best cap is not always the largest. SEC num and SEC pre are smallest at 5 to 10%.

**Limits:**
- The defaults were not changed.
- A higher cap means more exception rows to read, which is a read-time question for the 3 browsers, and it changes which links are chosen.
- These are prototype totals with an estimated index, not lfc-pack files.

The exception-row counts per cap (Task D2) are in section 1.11.9.

### 1.11.6 Three more held-out sets (Task E, Codex, `results/RESULTS-E-2026-12-03.md`)

Snapshots fetched 2026.12.03 and pinned by SHA-256 in the report. Nothing was tuned on them.

| Set | Rows x columns | proto8 estimate / Parquet zstd-3 | lfc-pack 1.3.2 / Parquet zstd-3 (measured) |
|---|---|---|---|
| GeoNames cities over 15,000 people | 34,258 x 19 | 0.797 | 0.806 |
| USGS earthquakes, one month | 9,870 x 22 | 0.770 | 0.774 |
| Chicago Food Inspections, first 50,000 by id | 50,000 x 17 | 0.860 | 0.869 |

All three read back exactly from Parquet and lfc-pack, and proto8 reported 0 bad columns. The built lfc-pack files were within 0.6 to 1.2% of the prototype estimate. These three sets do not establish a general margin, and no speed was measured.

### 1.11.7 Prototype bug checks and real index sizes (Task F, Codex, `results/RESULTS-F-2026-12-04.md`)

**Prototype defect (reproduced):**
- `encLink` in proto8 builds its keys from strings, so -0 and +0 share a key.
- A forced link on `[-0, 0, -0, 0, ...]` brought back the wrong sign on 4 of 8 rows.
- The proposed fix: keep the sign in the key, for example by checking `Object.is(v, -0)`, and add a signed-zero test. This affects the research prototype only. No module code changed.
- The prototype fix and the later shipped fix are in section 1.11.9.
- A related note for the shipped code: lfc-pack 1.6.4's link check also compares numbers with `===`, which treats -0 and 0 as equal. A quick check on two constructed tables kept every sign, but a link may not have been chosen there, so this does not prove the shipped link path is safe. It was passed to the build thread as a lead.

**Passed, on the constructed inputs only:**
- NaN and null follow the null convention.
- Text that looks like a number stays text.
- The pair-link loop check rejected a built cycle.
- Stream word lists decoded across page edges.
- Null link sources with exceptions round-tripped.
- Front coding cut inside a multi-byte UTF-8 character and still rebuilt the text exactly.
- A new decoder for `shred.cjs` rebuilt both story row files byte for byte. These are the generated JSON-lines rows, not the original `.story.json` files.

**Index sizes.** The prototype guessed 24 bytes per page per column. The real lfc-pack 1.1.0 index measured 0.36 to 0.72 of that guess. For example, SBA came to 3,249 bytes against a guess of 7,118, and exoplanets to 14,162 against 31,007.
- Swapping the real index into the Task D matrix left the chosen search setting the same in all 66 slice-and-cap groups.
- **Limit:** this is an outside size swap, prototype data plus another writer's index. It is not an exact proto8 file layout. The original Task D estimates stay as history.

### 1.11.8 What stays open

**Owner decisions (cards, not settled here):**
1. **Long text at zstd level 19 versus level 9 in the idle repack.** Level 19 means a smaller file, but a slower repack and Firefox long-text reads that measured +12.6% slower. Level 9 is what ships now.
2. **Any change to the 1% exception cap** that turns out slower to read. This first needs browser read timing from the build thread.

**Leads for the build thread (no card unless a measured loss appears):**
- A higher exception cap, at 5 to 25%. At a 25% cap the prototype was 3.3% to 7.4% smaller than at 1% on 6 of 11 slices (IPL 3.3%, Land Registry 4.5%, e-commerce 5.3%, SBA 6.8%, SBA late 7.0%, exoplanets 7.4%), and SEC pre was 3.0% smaller. These are size-only prototype figures; the read cost is still open (section 1.11.10).
- Signed zero in the link check (fixed in lfc-pack 1.7.0; see 1.11.9).
- A smaller default link search (a 1,024 or 4,096-row sample with 3 candidates) where Task D shows it stays within 0.5%. SBA and exoplanets still need the larger search.

**Measurements still needed:**
- Memory during edits on owner devices. The repeated cloud runs (1.11.9) still give no stable per-copy figure.
- Read time of exception rows at higher caps, in the 3 browsers (1.11.9 gives the counts).
- App checks inside the real apps.
- Parquet decode time on long text.

### 1.11.9 Follow-up, 2026.12.05: signed zero, repeated edit memory, exception rows (Codex, PR 1019)

This section adds the follow-up results and changes nothing above it. The labels mean:
- **Measured**: exact byte counts or exact checks.
- **Local diagnostic**: cloud browser runs, not owner devices.
- **Reused**: earlier outputs read again, not rerun.
- **Limit**: what a result does not show.

**Signed zero, research prototypes only (measured).**
- Codex changed `scripts/proto8.cjs` and `scripts/proto7.cjs` so that link keys keep -0 apart from +0. It made no change under `modules/`.
- `scripts/task-f-probes.cjs` now passes 8 of 8 checks. One is a linked round trip with 4 signed-zero exceptions and 0 wrong-sign rows out of 8. NaN still maps to null under the documented convention.
- The proto8 sizes are unchanged: e-commerce 332,034 bytes and SEC num 1,256,610 bytes.
- **Evidence for the post-fix checks:** PR 1019 itself carries no dated results report for these post-fix probe and size checks. Claude reran them at PR 1019 head `07dcc4c` on 2026.12.05 (about 9:14 to 9:16 AM Detroit) and recorded the commands and exact output lines in `results/RESULTS-CLAUDE-2026-12-05-signed-zero.md`. These are Node pass/fail and byte-count checks only, with no timing.

**Signed zero, the separate shipped fix (from current main, not from PR 1019).**
- lfc-pack 1.7.0 (PR 1021, merged 2026.12.04) changed the number comparison in its link check so that -0 and +0 no longer compare equal.
- Its changelog says that before this fix, a -0 in a number column that follows another column could read back as 0, and that the held-out files are unchanged.
- This answers the lead in section 1.11.7. It was not re-measured here.

**Task B2, repeated memory during edits (local diagnostic, `results/RESULTS-B2-2026-12-05.md`).**
- There were 5 one-copy and 5 two-copy runs in each browser, and every run completed every save step.
- Copy counts alternated within each browser, with a fresh browser process for every run.
- Figures are paired "two copies minus one copy" in MiB, as the median followed by the range in brackets:

| Browser | End process RSS | Highest sampled RSS | Highest RSS growth from start | Final page JS heap |
|---|---|---|---|---|
| Firefox 158.0 | +134.09 (103.99 to 267.60) | +118.72 (-49.40 to 153.85) | +98.16 (-4.75 to 186.36) | not exposed |
| Ungoogled Chromium 156.0.8078.79 | +49.75 (8.95 to 77.83) | +76.53 (36.98 to 113.79) | +77.52 (25.17 to 108.46) | +1.21 (-50.86 to 56.38) |
| WebKitGTK 2.52.6 | +69.43 (63.21 to 74.96) | +9.24 (-13.59 to 28.00) | +9.65 (-13.08 to 26.18) | not exposed |

**Limits:**
- These are not owner-device measurements, not a performance comparison, and not a stable per-copy memory figure. Several ranges cross zero.
- The process memory gauges cover different processes in each browser. Firefox's process tree includes geckodriver. Only Chromium exposed the page-heap measure.
- The installed Firefox binary reported 158.0b5.
- The browser-policy README used for each run came from the cached `knowledge-base` `browsers` ref `64968b0023fbaa054b5e8d8426511737496793bb`. A live refresh of that branch failed on DNS at the time, so its current remote tip was not verified.
- These figures are not comparable with section 1.4.

**Task D2, exception rows per cap (size-only, `results/RESULTS-D2-2026-12-04.md`, `results/EXCEPTION-ROWS-D2-2026-12-04.csv`).**
- It covers 11 slices x 4 caps, 44 combinations in all, at one fixed Task D grid setting: a 1,024-row sample with 3 pair candidates.
- The CSV gives a count for every linked target column, including linked columns with no exceptions.
- **Reused:** 40 cells were read from the matching Task D outputs, because those ten inputs contain no negative zero.
- **Recomputed:** the 4 exoplanet cells, with the fixed prototype, because that set contains negative zero.
- **Excluded:** an earlier attempt at 4,096 / 6 stopped after 32 cells and is not part of the final inventory.

Each cell is the number of linked columns, then the total exception rows stored:

| Slice | 1% cap | 5% | 10% | 25% |
|---|---|---|---|---|
| SEC num | 4 / 2,214 | 5 / 19,112 | 5 / 19,112 | 5 / 54,230 |
| SEC pre | 2 / 0 | 3 / 9,589 | 4 / 36,327 | 4 / 74,593 |
| e-commerce | 5 / 2,013 | 5 / 2,013 | 5 / 2,013 | 5 / 2,013 |
| SBA | 66 / 2,165 | 70 / 10,491 | 73 / 22,409 | 77 / 48,572 |
| SEC tag | 2 / 0 | 3 / 2,147 | 3 / 2,147 | 3 / 12,734 |
| SBA late | 65 / 886 | 73 / 9,700 | 73 / 12,747 | 77 / 43,898 |
| IPL | 12 / 1,831 | 16 / 35,508 | 17 / 62,994 | 17 / 76,201 |
| Land Registry | 3 / 285 | 5 / 25,367 | 6 / 50,993 | 8 / 120,303 |
| Exoplanets | 451 / 4,524 | 512 / 25,350 | 530 / 41,205 | 547 / 111,523 |
| Page views | 1 / 0 | 1 / 0 | 1 / 0 | 1 / 0 |
| Wikipedia | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |

**Limit:** this is size-only evidence. It does not measure decode time or establish the read cost of a higher cap.

**Unchanged by these results:**
- The Task A zstd-19 trade-off stays an owner decision (section 1.11.8).
- No broader performance or memory gain follows from this follow-up.

### 1.11.10 Review and cap read-cost diagnostics, 2026.12.05 (Task G, Codex, branch `codex/lfcp-design-G-2026-12-05`, not merged)

This section adds dated notes and changes nothing above it, except the corrections listed here.

**Review of this section (Task G1, `results/REVIEW-1020-2026-12-05.md` on that branch).** Claude checked each item against the cited reports and made these corrections on 2026.12.05:
- The 1.11.5 cap table had "Page views, Wikipedia" as one column. It now has two columns. Both are 0.0% in `results/RESULTS-D-2026-12-04.md`.
- "3 to 7% smaller" in 1.11.8 is now the exact 3.3% to 7.4%, taken from the same Task D report.
- The Open Food Facts fixed-prefix limit (records 1 to 51,602, not random, much shorter entries than Wikipedia) now sits beside the 1.11.1 results, as `results/RESULTS-A-2026-12-01.md` states it.
- "PPMd decodes 30 to 66 times slower" is now the exact 32.2 to 66.4 times from the same report.
- The 1.11.9 post-fix signed-zero checks had no dated results report. Claude's own rerun output is now recorded in `results/RESULTS-CLAUDE-2026-12-05-signed-zero.md`. Codex did not produce that file.
- The review also asked whether the D2 exception-row table was missing. It is present in 1.11.9, so no change was needed there.

**Read cost of a higher cap (Task G2, `results/RESULTS-G-2026-12-05.md` on that branch, local diagnostic).**
- Codex packed scratch copies of lfc-pack 1.8.1 at 1%, 5%, 10% and 25% caps with `packColumnsParallel` and pair links on, 44 files in all, every value checked exact.
- **Measured sizes, 25% cap vs 1%:** SBA -8.2%, SBA late -7.9%, IPL -6.8%, Land Registry -3.7%, exoplanets -3.5%, SEC pre -1.0%, SEC tag -0.3%, the other slices 0.0%.
- **Local diagnostic, whole-file read time against the 1% cap, 7 paired runs per cell:** mixed and noisy.
  - SBA read 10 to 17% faster and SBA late 25 to 39% faster at the 5% and 10% caps, but both read 17 to 27% slower at 25%.
  - IPL read 16 to 70% slower at every higher cap. Exoplanets read 25 to 40% slower at 5%. Land Registry read 10 to 30% slower at 10% and 25%.
  - Of the 33 comparisons per browser, 24 in Chromium, 23 in Firefox and 16 in WebKitGTK fell inside that slice's same-versus-same range. That range is a rough noise check, not a confidence interval.
- **Limits:** cloud browsers, not owner devices. Codex measured no owner-device result. These runs do not show that the read cost is acceptable and do not justify a new default.

**Still open:**
- Whether to raise the 1% exception cap. The default stays at 1%. It needs the build thread's browser read timing first, and any slower read is an owner card.
- Level 19 versus level 9 for long text in the idle repack (section 1.11.8) stays an owner decision.

## 2. Principles

1. **Every byte earns its place.** No JSON inside the data path, no repeated names, no fixed-size extras that ignore the row count.
2. **Read only what you need.** The index is read in small parts. Pages are small enough for partial reads, bounded memory and splitting work across helper threads.
3. **Store it the way the app will use it.** Codes, word lists and packed whole numbers can be used straight from memory without full unpacking. zstd is an optional last layer, never forced.
4. **Exploit the table as a whole**, not one column at a time (links).
5. **Grow without breaking:** a new encoding is a new id in a registry, readable by newer readers and refused by name by older ones.

## 3. File layout

```
[ column pages ... ][ statistics part ][ quick-look part ][ index parts ][ head ][ 8-byte trailer ]
```
- **Trailer (last 8 bytes):** u16 major = 2, u16 flags, then magic `LFC1`. Bytes -8 to -7 hold the major as today, so lfc-pack 0.26, the Python reader and the Go reader all refuse the file with "unsupported format major 2" and need no update (build thread's request).
- **Head:** fixed binary record: head length, checks (XXH64), the offset and length of every index part, the row count, the column count and the table count.
- **Index parts** (each its own small piece, read only when needed, binary, zstd-compressed when that helps):
  - *Schema:* per column: name, logical type (whole number to 64 bits, decimal number, double, date-time with unit, true/false, text, label, JSON), nullable flag, source column for a link, and sort order if any.
  - *Page table:* per column, per page: offset, length, row count, encoding tree id, check. 16 to 20 bytes per page.
  - *App metadata:* JSON, at most 64 KB, never used for decoding.
- **Statistics part:** per page: null count, min, max, and distinct count when it comes for free. The writer already has these while encoding, so it costs no extra pass. Stored packed (number columns of statistics through the same number encodings). It replaces today's block ranges, equality filters and geo zones.
- **Quick-look part:** the first-screen answers (quantile grid, top labels, two-way views, chart bins). Bins are built from page statistics, with finer bins only where they fit a budget of about 1% of the file. The part is read only when the app wants the first screen.
- **Column pages:** each column's pages are back to back, every page starts on an 8-byte boundary, and a column's shared word list (if any) is the column's first piece.

Blocks go away. The page is the unit of reading. A writer can still stream: pages go out as soon as they are full, and everything after the pages is written at the end.

## 4. Encodings (a stack, picked per column)

Each column has one **encoding tree**: an id plus parameters, and inner pieces that are themselves encodings. Registry for draft 1:

| Id | Name | What it stores | Inner pieces |
|---|---|---|---|
| 1 | raw | fixed-width values (8-byte aligned) | none |
| 2 | zstd | any bytes | one |
| 3 | varint | whole numbers, 7 bits per byte | none |
| 4 | delta | differences from the previous value (zigzag) | one (usually varint) |
| 5 | bitpack | whole numbers at a fixed width with a frame of reference | none |
| 6 | runs | value plus repeat count | two |
| 7 | numbers | memory-compression 3.x page (decimals, runs, dictionary, lookback) | none |
| 8 | words | shared word list: lengths plus bytes, or sorted and front-coded | two or three |
| 9 | codes | indexes into the column's word list | one |
| 10 | link | lookup table from the source column's distinct values, plus exception rows and values | two or three |
| 11 | nulls | one null map per page (or "no nulls") | one |
| 12 | text | lengths plus bytes, for columns of mostly distinct strings | two |
| 13 to 31 | reserved | FSST-style text, ALP-style decimals, dates as seconds or days, cross-page dictionaries | |

A reader that meets an unknown id refuses that column with its name, and can still read the others.

## 5. Writer

1. Types come from the app (Workbench already knows them) or from a quick look at a sample.
2. **Choosing on a sample, not on everything.** For speed, the writer tries the candidate encodings on a sample of pages (for example 1 in 16, plus the first) and encodes only the winner on the rest. The prototype tried every candidate on every page; that is the size ceiling, not the Save plan.
3. **Links on a sample too.** Candidate pairs are found from distinct counts on a sample (a source must have more distinct values than the column it decides). Only the best few are checked on every row. Workbench can pass in links it already knows (from import or the last save), so a re-save skips the search.
4. Pages are encoded on helper threads, column by column and page by page, with no block cutting needed for parallel work.
5. Statistics come out of the page encoder; the quick-look part is built from them plus one quantile pass that only needs the sample.

## 6. Reader and memory

- **Open:** read the trailer, the head and the schema (a few hundred bytes for most files), then the quick-look part. That is the first screen.
- **One column:** read its page-table slice, then its pages. For a link, read the source column's codes first; the index names the source and links never form a loop.
- **Memory:** a text column can stay in memory as a word list plus codes (1 to 4 bytes a row instead of one JavaScript string per row), a linked column as a lookup table on its source's codes, and a number column as packed pages that open on demand. Peak wasm memory is about one page per working helper thread, instead of one whole 13 MB block. **Estimated**: label and linked columns take 4 to 20 times less memory than JavaScript strings. Workbench has to adopt the in-memory form to get this (its "dictionary ids" setting is a start).
- **Using values in place:** filters on a label column compare codes; counting and grouping work on codes; sums over pages written without zstd can use the packed form.

## 7. JSON input, exact files and old files

- **JSON rows:** shredded into the same typed columns, one column per path, plus a structure column that rebuilds each row's shape (in the spirit of Dremel-style repetition levels). Sized in draft 1.1 on the FHIR training set (Observation.000, 50,903 rows, 206 paths, 16 shapes), with no FHIR-specific settings: **1,049,673 bytes**, against today's lfc-pack 1,109,458 (0.946 of it) and Parquet zstd-3 via pyarrow 1,593,066 (**0.659**). The shapes take 409 bytes. 200 of the 206 path columns link to another column. The leaf columns round-trip; the shape rebuild was not decoded back in the prototype (clean-slate/shred.cjs). Because FHIR is training data, this number shows the design also fits JSON; it is not a held-out claim.
- **Byte-exact mode:** stays, as an optional exceptions part (rows whose original text is not the canonical form). Dropping it would be a lost feature and would need an owner card. Not planned.
- **Old files:** major 1 files go to today's reader, split out into a separate file that loads only when an old file is opened (build thread).

## 8. What is not settled (next experiments, in this order)

Update 2026.12.04: the current open list is in section 1.11.8. The list below is the 11.29 one.

1. **Save cost of the chooser and the link search**, using sampling as in section 5. It must come in under today's Save in the 3 test browsers (build thread's harness).
2. **Decode speed** of words, codes and links against today's columns in the 3 test browsers.
3. ~~Links on two source columns at once~~ done in draft 1.1 (section 1.1).
4. **A quick-look part within 1%** that keeps today's first-screen accuracy (quantile tails as in round 8).
5. **FSST-style text** for the columns that stay plain text (SBA permalinks and keys). They are already 0.69 to 0.76 of Parquet.
6. **Row order** (measured, clean-slate/sortrows.cjs then proto4): sorting rows by their label columns, fewest distinct values first, makes SEC num 15% smaller (1,257,078 to 1,068,313) and SBA 7% smaller (1,593,545 to 1,480,170). e-commerce gets 1.6% bigger, because its rows are already in invoice order. Keeping the original order would cost about 17 to 18 bits a row (440 KB on SEC num), more than the gain. So it only pays when the app says row order doesn't matter, and the writer must try it and keep the smaller result. Owner card 2026.11.29 (tapped about 9:55 AM Detroit): "Only when asked". Rows keep their order by default; a save option lets the app allow reordering, and the writer keeps whichever result is smaller.

## 9. Files

- Follow-up reports (section 1.11): `results/RESULTS-A-2026-12-01.md`, `results/RESULTS-CLAUDE-2026-12-03.md`, and `results/RESULTS-B-2026-12-04.md`, `-C-2026-12-03.md`, `-D-2026-12-04.md`, `-E-2026-12-03.md`, `-F-2026-12-04.md` (B to F, B2 and D2 come from PR 1019); `results/RESULTS-CLAUDE-2026-12-05-signed-zero.md` (Claude's post-fix rerun, section 1.11.9); Task G review and results on branch `codex/lfcp-design-G-2026-12-05` (section 1.11.10).

- Prototype: `clean-slate/proto3.cjs` (Node, sizes only; real encode and decode, checks every value). `proto.cjs` and `proto2.cjs` are the earlier steps. Results: `clean-slate/proto3-*.json` (per column: encoding picked and bytes). New slices: `clean-slate/prep2.py`.
- Baselines and Parquet sizes: `harness/` and `harness/rivals.json` (pyarrow 26.0.1, zstd 3 and 19).
- Data: held-out owner uploads (SEC 2026q1 zip, e-commerce CSV, SBA assistance zip). FHIR training set not used.
