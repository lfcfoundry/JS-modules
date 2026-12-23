# lfc-pack changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.0.0 · API 1 · 2026-12-23 (format 3)
- Tables now save in format 3 by default. Every 1.x reader refuses a format 3 file with a plain message.
- Format 2 is retired: 2.0.0 no longer saves or opens it, and the Python and Go readers refuse it too. Opening a format 2 file gives one plain sentence that names lfc-pack 1.8.9, the last version that opens it; open the file there and save it again. `oldestReader: '1.x'` now throws the same message. Format 1 is unchanged.
- Every stored piece now has a damage check, so a damaged file stops with a clear error instead of reading wrong values.
- Big tables keep their first 64 rows as a small part, so the first page of a big file shows at once.
- Big tables also keep each column's top 64 rows sorted both ways, so a sorted first page shows at once. Files grow 0.7% (taxi) to 13% (wide grants table).
- Long text is squeezed in parts, so the first screen of a big text file unsqueezes only what it shows.
- Big number columns keep jump points, so reading a few scattered rows skips most of each page (taxi 2.2-2.7x faster; files up to 1.1% bigger).
- Reading a few scattered rows of linked, plain text and template columns no longer builds every row in between (grants about 2x faster, same files).
- A sorted first page of a wide table shows 11 to 21% sooner (grants file 0.6% bigger).
- Linked columns that follow a word list are numbered by that list's own codes, so reading scattered rows looks each row up directly (grants 9-12% faster in Chromium and Firefox, files about 0.5% smaller).
- Scattered-row reads keep the pieces they unpack while the file is open in the page, so later scattered reads of the same file are 30-40% faster (grants holds about 23 MB; whole-column reads keep nothing).
- Right after a file opens, the helpers build a row view (every column once, as flat lists), so reading scattered rows from an open file is faster than Apache Arrow in the test browsers. Same files; memory held while the file is open is under half of Arrow's (grants 18.9 MB vs Arrow 52.3 MB). Date-time text is held as seconds (taxi row view 47.5 -> 20.3 MB vs Arrow 86.8 MB), a start shared by every value is held once, and a column with one value is held as that value. It is built as one job per helper; on a phone, a sort or filter started right after open can take a few milliseconds longer.
- The row view keeps up to 512 words per text column once they are made, so later scattered reads are quicker on tables with repeated text (at most about 1 MB more on the test tables).
- The row view is ready sooner on tables with long text (wine reviews: 0.7 to 1.1 seconds before, about 0.4 to 0.45 now).
- Save is 22 to 39% faster on tables with many columns, with the same files: the search for columns that follow one another now runs while the helpers pack.
- New Save option `quickOpen: true`: columns are stored unlinked, in layouts where any row is read on its own, so scattered rows can be read the moment a file opens. Files are 1.8 to 4 times bigger than a normal repack on the test tables, still smaller than Apache Arrow. Off by default; any format 3 reader reads them. The damage check of these pieces runs right after a scattered read (`tables._core.checked(h)` says when it is done).
- Short tables with many columns also keep their first 64 rows, so their first page opens fast (a 356-column table: about 100 ms before, 6 to 9 ms now; the file is about 2% bigger).
- Right after a file opens, its squeezed pieces and link row numbers are prepared on the helpers, so the first scattered read is 1.6 to 4.7 times faster (grants holds about 18.5 MB; Arrow holds 52 MB). Link numbers wait while a Save runs.
- Reading scattered rows of plain text with empty rows, and of templates built from other columns, skips work it did before (grants 9-21% faster, taxi 12-14%, same files).
- Date and time columns keep jump points too, so scattered rows of the taxi table read about 25% faster (file 0.24% bigger).
- Health records saved as JSON rows open 14 to 22% faster than plain rows in Chromium and WebKitGTK, even right after Save.
- Saving a table with 64 or more columns takes about half the time; the file is about 1.5 to 1.7 times bigger until the background squeeze, which writes the same file as before.
- Reading a few scattered rows of number columns with empty rows right after opening no longer builds the whole column (up to about a third sooner, same files).
- A few scattered rows read right after opening take less time on tables with many columns, because each stored piece is unsqueezed into the same memory (same files; about 1 MB of memory kept).
- Saving right after opening a file takes up to 40% less time, because the helpers prepare the opened file in small steps and let a Save go first. Preparing takes 0 to 30 ms longer.
- A few scattered rows of long or varied text columns are found without listing the length of every row above them (text-heavy quickOpen files read 26 to 49% sooner right after opening, same files).
- `quickOpen` files keep most number columns in a simpler layout where any row is read directly, so scattered rows of tables with many columns read about 2 to 3 times faster right after opening, and that Save is 12 to 41% faster on the test tables. Those files are 11 to 135% bigger than before and still smaller than Apache Arrow. JavaScript, Python and Go read the new layout.
- The first scattered read after a page loads is faster (up to about two thirds on the test tables), because the reading code is started when the page loads and `warm()` now ends with a short practice read. `warm()` takes 20 to 125 ms longer in the background.
- `quickOpen: true` files: text columns are read from saved starting points, and a number column with a few odd values is now read directly too. Text columns with empty rows are read faster, and the first file opened after a page loads opens faster. Files are 0.5 to 4% bigger on the test tables.
- `quickOpen: true` files are 6 to 47% smaller: text and word codes are squeezed value by value, so any value is still read on its own. Copies from before this change skip those columns and name them.
- Saving a table with one long text column and other text beside it takes 18 to 27% less time (UFO sightings), because the helpers now share the text columns by size (same file).
- Saving with `quickOpen: true` takes 9 to 69% less time on five test tables, the same file, and holds the page 2 to 8 times shorter. Keep the columns unchanged until the Save is done.
- Date-times that end in Z, or lie before 1970, are now stored as dates instead of text, and read back exactly as written (UFO sightings: quick open file 12% smaller). A copy of lfc-pack from before this change skips those columns and names them.
- Saving with `quickOpen: true` no longer holds the page for long: long text goes to the helpers in slices and the file is put together a little at a time.
- Fixed: a plain text column whose first value starts with a byte order mark (U+FEFF) read back with every value moved by one letter.
## 1.8.9 · API 1 · 2026-12-22
- Fixed: text starting with the hidden byte order mark (U+FEFF) read back wrong. In table files a whole block could come back shifted by one letter; those files are fine and now read right.
- Fixed: saving records with accents or escapes, or linked text columns given as bytes, dropped that hidden mark from the file. No visible text was lost.

## 1.8.8 · API 1 · 2026-12-17
- Rebuilt with memory-compression 4.2.4 and zstd-kit 1.1.1 inside; same files.

## 1.8.7 · API 1 · 2026-12-17
- Saving on helper threads is 34 to 38% quicker for tables with long text that never repeats (like Wikipedia articles). Files are byte-identical to 1.8.6.

## 1.8.6 · API 1 · 2026-12-12
- Saving tables with long text that never repeats (like Wikipedia articles) is 1.7 to 2.6 times quicker; health records Save 14 to 19% quicker. Files are byte-identical to 1.8.5.

## 1.8.5 · API 1 · 2026-12-11
- Reading values one at a time with readRows() is 4 to 267 times quicker: each open file keeps what it already unpacked (up to 64 MB per file, the last 4 files; LfcPack.clearCache() frees it). Files are unchanged.
- Built on the same memory-compression code as 1.8.4 (4.1.0); 4.2.0 is not included yet.

## 1.8.4 · API 1 · 2026-12-11
- Saving taxi data in the Workbench is 20 to 29% faster, because small blocks (up to 4,096 rows) skip the slow layout search. The rows are the same and old readers read the files.
- The idle repack squeezes harder: files are 4 to 13% smaller (very large text pieces are unchanged), and a loans table opens 17 to 21% faster.
- The idle repack may keep links with up to 5% odd rows where that pays. Old readers read the files.
- Reading a page of rows from a wide file is 13 to 22% faster.
- ID columns are checked on 256 values spread over a block, not the first 8, and ID columns given as bytes are packed directly. Files are unchanged.
- One loss: WebKitGTK e-commerce Save is about 6% slower (158 vs 149 ms).
- Built on memory-compression 4.1.0. Files are unchanged.

## 1.8.3 · API 1 · 2026-12-05
- New option tier: 'quick' for the quickest Save: in the full app it beats Arrow on taxi in all 3 test browsers and on e-commerce in Chromium and Firefox. Files stay smaller than Parquet.
- Dates in other layouts (like 'M/D/YYYY H:MM') are written in WebAssembly. Files are unchanged.
- Built on memory-compression 4.0.2. Files are unchanged.

## 1.8.2 · API 1 · 2026-12-05
- New LfcPack.warmShared(): call it once at page load and every helper's first Save starts warm in Chromium and WebKitGTK. E-commerce Save now beats DuckDB in all 3 test browsers. Same files.
- Text columns, id checks and number columns with empty cells now run in WebAssembly, so a fresh helper's first Save is faster. Same files.
- Fixed: LfcPack.version said 1.8.0 in 1.8.1.
- Built on memory-compression 4.0.1: number columns read faster, by up to 24% in WebKitGTK. Same files.

## 1.8.1 · API 1 · 2026-12-05
- Saving text columns is faster on a fresh page: first Save 5 to 9% faster in Chromium and Firefox, about the same in WebKitGTK. Files are unchanged.
- New option evenBlocks: true for column tables saved as format 1: equal blocks instead of full ones plus a small last one. Files change only when you set it.

## 1.8.0 · API 1 · 2026-12-05
- New option tier: 'save' packs number columns about a fifth faster for Save, with files about 0.3% bigger. Files packed without it are unchanged.
- Saving tables with text is faster in the 3 test browsers, with or without the option: e-commerce 12 to 20%, SBA awards 5 to 12%. Files are unchanged.
- New LfcPack.modules(): build the WebAssembly once and hand it to your workers with init({ modules }). 16 workers in WebKitGTK pack 3 times faster. The library's own helpers do this by themselves. Files are unchanged.
- Timestamp columns can now use other layouts, such as fmt 'M/D/YYYY H:MM' or 'DD.MM.YYYY hh:MM:SS A'. The file is the same as packing that text, without making the text first.
- Saving date columns written with six zero fraction digits (like 00:57:55.000000) is faster: taxi Save 1 to 5% faster in the 3 test browsers. Files are unchanged.

## 1.7.2 · API 1 · 2026-12-04
- Saving tables given as whole-number arrays is 7 to 10% faster in the 3 test browsers. Files are unchanged.

## 1.7.1 · API 1 · 2026-12-04
- Opening a whole table is faster: 18 to 28% on taxi and 7 to 14% on SBA awards in the 3 test browsers. Files are unchanged.

## 1.7.0 · API 1 · 2026-12-04
- Number columns that grow in bursts can use a new, smaller number page (held-out taxi numbers 0.4 to 0.9% smaller; speed within noise). Files using it need lfc-pack 1.7.0 or newer.
- Fixed: in format 2 tables, a -0 in a number column that follows another column could read back as 0. Held-out files are unchanged.

## 1.6.4 · API 1 · 2026-12-04
- Apps can pause their own background work between the blocks of a Save (packBlock option _hold). Files are unchanged.

## 1.6.3 · API 1 · 2026-12-04
- Date-time columns save faster again: 9 to 17% for dates given in seconds, 19 to 32% for dates given in milliseconds. Files are unchanged.

## 1.6.2 · API 1 · 2026-12-04
- Date-time columns given as seconds save faster (format 1 date columns 4 to 22% faster, format 2 6 to 10%). Files are unchanged.

## 1.6.1 · API 1 · 2026-12-04
- Saving column tables with date-time columns, or whole-number columns given as Int32Array and similar arrays, is 5 to 10% faster. Files are unchanged.

## 1.6.0 · API 1 · 2026-12-04
- Date-time columns in format 2

## 1.5.7 · API 1 · 2026-12-04
- Faster Save: quicker column linking, and fairer helper sharing for text given as bytes (same files)

## 1.5.6 · API 1 · 2026-12-04
- Format 2 Save of number columns no longer redoes work between its trial encodings: taxi Save 4-7% faster, same bytes

## 1.5.5 · API 1 · 2026-12-04
- Format 2 Save on big text columns is faster (more of it in wasm): taxi 16-19% and SEC labels 12-15% faster, same bytes

## 1.5.4 · API 1 · 2026-12-03
- Format 2 Save gives helpers work at once: e-commerce 20% and SBA 10-16% faster in all 3 browsers, same bytes

## 1.5.3 · API 1 · 2026-12-03
- Format 2 Save checks links by word codes instead of text: SBA 11% and e-commerce 6% faster in WebKitGTK, same bytes

## 1.5.2 · API 1 · 2026-12-03
- Faster word sort in format 2 Save: SEC labels table 11-14% faster, same bytes

## 1.5.1 · API 1 · 2026-12-03
- Format 2 Save no longer waits for warm-up, and takes dates as timestamp holders.

## 1.5.0 · API 1 · 2026-12-03
- Format 2 Save: new tables.warm() starts helpers ahead (also inside a worker), and text columns can be given as bytes.

## 1.4.1 · API 1 · 2026-12-03
- Number columns of plain decimals (no fixed number of places) now try the small number format too: the SEC numbers file is 16% smaller.

## 1.4.0 · API 1 · 2026-12-03
- New option numberTrial: false packs number columns faster for an app's own short-lived copies (bigger files); the default is unchanged. Fixed: 1.3.2 could keep a bigger number format on some columns.

## 1.3.2 · API 1 · 2026-12-03
- Saving big number columns is faster when the number format clearly wins. Files are unchanged.

## 1.3.1 · API 1 · 2026-12-03
- Number columns pack a little faster on small blocks and read faster, from memory-compression 3.0.9. Files are unchanged.

## 1.3.0 · API 1 · 2026-12-03
- New lfc-pack-format1.js: lfc-pack without format 2 tables, 1.0 MB instead of 1.45 MB, for helper workers that only use format 1; each fresh worker loads it 8 to 10 ms faster. Same format 1 bytes.

## 1.2.4 · API 1 · 2026-12-03
- The idle repack (pairs: true) now compresses harder (Zstandard level 9): files 3 to 9% smaller on six tables, the repack 1.3 to 1.7 times longer, reading as fast as before. The normal Save is unchanged.

## 1.2.3 · API 1 · 2026-12-03
- lfc-pack.js is 23% smaller (1.88 MB to 1.45 MB): it now keeps only the parts of memory-compression that format 2 uses, with the same bytes. Workers start 4 to 12 ms faster in three browsers.

## 1.2.2 · API 1 · 2026-12-03
- Workers start faster again: init() no longer sets up the format 2 code; it gets ready on its first use. A worker that loads lfc-pack.js and calls init() starts in 65 to 78 ms instead of 82 to 104 ms in three browsers. Same files.

## 1.2.1 · API 1 · 2026-12-03
- Helper threads start faster: format 1 saves and reads no longer set up the format 2 code they do not use (setup 5 to 9 ms instead of 15 to 28 ms per helper in three browsers). Same files.

## 1.2.0 · API 1 · 2026-12-03
- A column that follows another stays linked when a few cells break the rule: 100 edited cells no longer make a file up to 43% bigger.
- The Python and Go readers now read every number column, including computed and noisy numbers they refused before (checked bit for bit on 19 more test columns).
- lfc-pack.js no longer holds a stray zero byte, so plain-text tools read it as text.

## 1.1.0 · API 1 · 2026-11-30
- New row templates: in the idle repack (pairs: true, or templates: true), text columns built from other columns, such as links holding an id, are stored as patterns: SBA awards files 33% smaller, two never-seen tables 18% and 30% smaller.
- Reading a templated file takes about the same time; the normal Save is unchanged. Files with templates need 1.1.0 or later (Python and Go readers included); older copies refuse them with a plain message.

## 1.0.1 · API 1 · 2026-11-30
- Python and Go readers, the viewer and the Parquet tester read format 2 tables; a 3-browser test set for them.

## 1.0.0 · API 1 · 2026-11-30
- Tables saved from columns now use format 2: files are 0.61 to 0.68 of Parquet zstd 3 size (format 1: 0.93 to 0.96) on four held-out tables, and saves take 6 to 58% less time than 0.27.
- Opening a table file takes about 0.01 ms, reading every column is even with or up to 36% faster than 0.27, and 4 to 7 times faster than reading Parquet with hyparquet.
- New LfcPack.tables: metadata at the start of every file and stream, cell edits saved as small patches (8 to 17 ms for 20 cells), streams, and several tables in one file.
- JSON rows and the geo, views, graph and sortBy extras keep format 1 until 1.1; 0.x, Python and Go readers cannot open format 2 files.

## 0.27.2 · API 0 · 2026-11-29
- Saves of wide tables use the helper threads: SBA awards (116 columns) saves 12 to 19% faster in three browsers; same bytes.

## 0.27.1 · API 0 · 2026-11-29
- Built with memory-compression 3.0.5 (number bins from a sample on large pages). Same file format and sizes; README size claim now uses held-out data.

## 0.27.0 · API 0 · 2026-11-29
- New number column type M (memory-compression's number format): files smaller than Parquet zstd 3 on all three held-out sets; saves of wide number tables up to 13% slower. Files need 0.27.0 or later to open.

## 0.26.18 · API 0 · 2026-11-29
- Wide tables saved from columns or row objects get full-size blocks: files 3-6% smaller and reads up to 24% faster on held-out sets.

## 0.26.17 · API 0 · 2026-11-29
- UUID text columns read faster: 6.5% in Chromium, 8% in Firefox, 12.5% in WebKitGTK.

## 0.26.16 · API 0 · 2026-11-29
- The save summary of text columns is faster: held-out SBA columns 11-31% faster in Chromium, 36-40% in Firefox.

## 0.26.15 · API 0 · 2026-11-29
- UUID text columns pack faster: FHIR write 12% faster in Chromium, 5.5% in WebKitGTK.

## 0.26.14 · API 0 · 2026-11-28
- Text columns stored as a dictionary read faster: e-commerce text read 18% faster in Chromium, 12% in Firefox.

## 0.26.13 · API 0 · 2026-11-28
- Saving columns that hold -0 is much quicker (one such value no longer sends the whole block down the slow text path); same values read back

## 0.26.12 · API 0 · 2026-11-27
- Reading bit-packed whole-number columns is quicker (taxi file 11-20%); files unchanged

## 0.26.11 · API 0 · 2026-11-27
- Reading whole-number columns is quicker again (about 15-20% on the retail file); files unchanged

## 0.26.10 · API 0 · 2026-11-27
- Packing text given as bytes is quicker (about 1-7%, more on nearly-distinct columns); files unchanged

## 0.26.9 · API 0 · 2026-11-27
- Reading number columns is quicker (about 4-42% depending on browser and file); files unchanged

## 0.26.8 · API 0 · 2026-11-27
- Saving number columns is a little quicker (about 2%); files unchanged

## 0.26.7 · API 0 · 2026-11-27
- Packing text with accented or non-Latin characters is quicker (the UTF-8 check no longer builds a string); files unchanged

## 0.26.6 · API 0 · 2026-11-27
- summary: exact value tables (every value with its count) for columns of up to 4,096 different values that repeat, with saves no slower

## 0.26.5 · API 0 · 2026-11-27
- summary: estimate(key) and exact(key) for exact answers

## 0.26.4 · API 0 · 2026-11-27
- p95 to p99.75 (and p0.25 to p5) read exact

## 0.26.3 · API 0 · 2026-11-27
- Less summary work per save; file a little smaller

## 0.26.2 · API 0 · 2026-11-27
- Counts at shared values (prices, fares) read right

## 0.26.1 · API 0 · 2026-11-27
- Fast saves of text columns skip most text decoding in the nearly-all-different test; same bytes.

## 0.26.0 · API 0 · 2026-11-26
- Far percentiles and counts above a value from the summary are now close to exact (count above 50 on a million-row test column: 5,912 against 5,862, was 6,497).

## 0.25.0 · API 0 · 2026-11-26
- Parallel packing and reading start helpers by the shared core-plan rule: one per real core (minus one where the page works too), at most 8.

## 0.24.1 · API 0 · 2026-11-22
- Tail estimates from sampled summaries are no longer biased high.

## 0.24.0 · API 0 · 2026-11-21
- Quantile grid gets 40 tail points: 99.9th percentile within 5% (was 57-542% off); cheaper summaries for sorted and small-integer columns

## 0.23.0 · API 0 · 2026-11-21
- Geo saves 13-22% faster and 9% smaller; views saves up to 10% faster; sortBy reorder 2-3x faster

## 0.22.0 · API 0 · 2026-11-21
- Two-way views (section 22): exact pair counts and sums read in about 2 ms

## 0.21.0 · API 0 · 2026-11-21
- New graph option pack: true keeps the stored graph 2.5 to 3 times smaller; reading it takes 26 to 38 ms instead of 9, still 2 to 4 times faster than rebuilding it. Raw stays the default (owner's choice).

## 0.20.0 · API 0 · 2026-11-21
- New geo save option for map data: rows sorted along a Hilbert curve, a heat grid in the footer, and box reads that read only nearby blocks (2.8 to 6.7 times faster than reading everything). Off by default.

## 0.19.0 · API 0 · 2026-11-21
- New scramble save option: rows saved in a seeded random order so every block is a fair sample, and open().progressive gives running estimates block by block (first block 9 to 18 ms vs 45 to 100 ms for all, mean 0.1% off). Off by default.

## 0.18.0 · API 0 · 2026-11-21
- summary() can now answer percentiles and counts above or below a value from the stored grid, with nothing decoded (about 100 times faster than decoding and sorting).

## 0.17.0 · API 0 · 2026-11-21
- Graphs stored ready to use: a graph option keeps the links as CSR arrays that graph() reads as typed views with no parse or build.

## 0.16.0 · API 0 · 2026-11-21
- Sorted saves (sortBy, keepOrder with original order back), chart bins doubled to 4,096 with an optional full() for wide charts, and column tables with empty number cells save 3 to 4 times faster.

## 0.15.0 · API 0 · 2026-11-21
- Saved column tables now carry a summary of every column (range, order, a 257-point quantile grid, the most common labels) and chart bins for number and date columns, read without unpacking anything.
- New: LfcPack.summary(bytes) and LfcPack.pyramids(bytes), also open().summary() and open().pyramids(key); options summary: false, pyramids: false or { bins }, quantiles: false.
- Reads can fill arrays you keep in more places: unpackColumnsParallel into, and text as bytes into a holder.

## 0.14.12 · API 0 · 2026-11-21
- The version the library reports about itself now matches the release (it still said 0.14.8). No other change.

## 0.14.11 · API 0 · 2026-11-21
- New opts.onBlock on unpackColumnsParallel: each block's columns reach your function as soon as that block is read, so a first picture can draw while the rest reads. Same final result.

## 0.14.10 · API 0 · 2026-11-21
- Packing a table with many columns skips two per-column costs: preview rows are made only when read, and whole numbers are counted without making their text. 120 columns, 700 rows: 0.6 to 0.7 of the time in three browsers. Same bytes.

## 0.14.9 · API 0 · 2026-11-21
- Reading text columns as bytes (text: 'bytes') cuts the values apart in one wasm pass: a 320,000-row title column reads 1.6 times faster in Chromium 156 and WebKitGTK 2.52.6, Firefox 158 the same. Same values.

## 0.14.8 · API 0 · 2026-11-21
- Text columns with long, nearly all different values (page titles, URLs) pack 6 to 9% faster: the checking and joining of the values runs 16 bytes at a time in wasm. 320,000 titles, Chromium 156, Firefox 158, WebKitGTK 2.52.6. Same bytes.

## 0.14.7 · API 0 · 2026-11-21
- Packing text columns scans and hashes short values faster in wasm: 0.96x (Chromium 156) and 0.91x (Firefox 158) the pack time, WebKitGTK 2.52.6 unchanged (44 columns, 20,000 rows). Same bytes.

## 0.14.6 · API 0 · 2026-11-21
- Text columns that get a dictionary compress their label bytes once instead of twice while the layouts are tried: 0.96x to 0.97x the pack time (44 text columns, 20,000 rows, Chromium 156, Firefox 158, WebKitGTK 2.52.6). Same bytes.

## 0.14.5 · API 0 · 2026-11-21
- Packing many text columns given as bytes (CSV imports) takes 0.79x to 0.88x the time (44 columns, 20,000 rows, Chromium 156, Firefox 158, WebKitGTK 2.52.6): the block-size estimate no longer builds a string per cell. Same bytes.

## 0.14.4 · API 0 · 2026-11-21
- Date-time text columns (like 2024-01-31 10:15:07) pack faster, as the date math runs once per day: 12% less time in Chromium 156, 34% in Firefox 158, 8 to 13% in WebKitGTK 2.52.6 (two 200,000-row columns). Same bytes.

## 0.14.3 · API 0 · 2026-11-20
- Number columns of decimals (like 12.35) find their whole-number form in wasm instead of a JavaScript loop; same bytes. Not yet timed in browsers.

## 0.14.2 · API 0 · 2026-11-20
- text: 'bytes' also returns date columns as byte views (fixed width): 1,500,000 taxi timestamps read in about half the time in Chromium, Firefox and WebKitGTK; the default read is unchanged

## 0.14.1 · API 0 · 2026-11-20
- packBlock text columns given as bytes with mid-size values (16 to 23 bytes on average) pack faster: 6 to 16% less time on a 60,000-row column of about 17-byte values in Chromium, Firefox and WebKitGTK; same bytes

## 0.14.0 · API 0 · 2026-11-20
- New opt-in read option text: 'bytes' (unpackColumns, open().columns): text columns come back as byte views instead of strings; default unchanged. Not yet timed in browsers.

## 0.13.9 · API 0 · 2026-11-20
- packBlock with timestamp columns ({ kind: 'ts' }) has less fixed cost per call: 6 to 15% less time for 16,384-row batches of real taxi columns in Chromium, Firefox and WebKitGTK; same bytes

## 0.13.8 · API 0 · 2026-11-20
- packBlock date and timestamp columns pack faster: the check for more than half different values uses a typed table, 10 to 27% less time for a 100,000-row block with two timestamp columns in Chromium, Firefox and WebKitGTK; same bytes

## 0.13.7 · API 0 · 2026-11-20
- packBlock text columns given as bytes with long values (24 bytes or more on average) pack faster: about 0.7x on 100 to 180 byte descriptions, same bytes; short values are unchanged

## 0.13.6 · API 0 · 2026-11-15
- unpackColumns can return date columns as numbers (dates: 'numbers'): 0.24 to 0.36 of the read time on a taxi-like file

## 0.13.5 · API 0 · 2026-11-15
- packBlock number columns pack faster: decimal counting and NaN check no longer format or rescan every value; same bytes

## 0.13.4 · API 0 · 2026-11-15
- packBlock takes timestamp columns as numbers ({ kind: 'ts', unit, values }): same bytes as the text, taxi-like pack about 0.5x on the first call

## 0.13.3 · API 0 · 2026-11-15
- packBlock on plain string arrays: low-variety text columns of a piece cut into blocks share one label table (NYC 311 Save piece 15% smaller, pack steady 5-13% faster)

## 0.13.2 · API 0 · 2026-11-15
- shared label tables skip columns where they would grow the file (taxi fares and tolls); NYC 311 stays 15% smaller

## 0.13.1 · API 0 · 2026-11-15
- warm({ rows }) also runs your own first rows through the save paths, so the first real save in Chromium is up to 19% faster; same bytes

## 0.13.0 · API 0 · 2026-11-15
- wide tables with many repeated-text columns, saved as pieces of several blocks, write each column's label list once: NYC 311 files are 15% smaller; format minor 4

## 0.12.3 · API 0 · 2026-11-15
- date columns whose values are all whole seconds (taxi timestamps, plain date-times) are stored as seconds: the taxi file is 0.6x the size of the same text; format minor 3

## 0.12.2 · API 0 · 2026-11-15
- date and time text with a space and six fraction digits (taxi timestamps) is saved as numbers and read back as the same text; files with them are format minor 3

## 0.12.1 · API 0 · 2026-11-15
- fast now also applies to text and dictionary columns given as bytes (live import); typed number columns with empty cells (NaN) pack 4 to 6 times faster, same bytes as an array with nulls

## 0.12.0 · API 0 · 2026-11-15
- saves are faster by default for text-heavy tables (fast is now on; pass fast: false for the old layout); Workbench-style files are 0.60x the size, logs 0.2% larger

## 0.11.3 · API 0 · 2026-11-15
- saving date columns that stay text and dictionary columns with non-ASCII text is faster; same bytes

## 0.11.2 · API 0 · 2026-11-15
- saving mid-size tables (5k to about 230k rows) is 1.4 to 2.8x faster; files with mostly new strings gain a small first block (about 10% larger on a 100k-row Workbench-style table)

## 0.11.1 · API 0 · 2026-11-15
- Firefox: dictionary codes in a reused typed array

## 0.11.0 · API 0 · 2026-11-15
- dates saved as numbers: files half size, saves 16-27% faster

## 0.10.42 · API 0 · 2026-11-14
- Firefox joins every text column and fills by index

## 0.10.41 · API 0 · 2026-11-14
- text columns given as bytes go to the string path only when they look like unique ids

## 0.10.40 · API 0 · 2026-11-14
- saving rows faster in Firefox

## 0.10.39 · API 0 · 2026-11-14
- wasm byteCol kernel for text columns given as bytes

## 0.10.38 · API 0 · 2026-11-14
- packBlock takes dictionary columns

## 0.10.37 · API 0 · 2026-11-14
- saving rows a little faster in Chromium

## 0.10.36 · API 0 · 2026-11-14
- Saving rows is up to 8% faster in Firefox and 4% faster in Chromium (same files).

## 0.10.35 · API 0 · 2026-11-14
- Faster saves of text columns in Firefox (up to 29% on table-like data).

## 0.10.34 · API 0 · 2026-11-14
- New fast: true option: quicker saves of text-heavy rows.
- Saves with templates: true are 5-12% faster.

## 0.10.33 · API 0 · 2026-11-14
- unpackColumns({ into }) fills number columns into arrays you keep: 1M-row reads 0.75-0.87 of the time in Chromium and Firefox

## 0.10.32 · API 0 · 2026-11-14
- Saves with templates: true take 0.52 to 0.60 of the old time in Chromium, Firefox and WebKitGTK (cloud); files are unchanged. templates: true is still opt-in.

## 0.10.31 · API 0 · 2026-11-14
- Row saves now get the same per-column checks as text saves

## 0.10.30 · API 0 · 2026-11-14
- Faster saves of ASCII text columns in Chromium and WebKitGTK (B51), same bytes

## 0.10.29 · API 0 · 2026-11-14
- Faster first aggregate: branchless empty-value skip, wasm presence counts, kernel warm-up in warm() (init() unchanged)

## 0.10.28 · API 0 · 2026-11-14
- Fix: a file with one block in the nested layout (for example after an empty first number cell) can be read by columns again instead of being refused.

## 0.10.27 · API 0 · 2026-11-14
- New: packBlock(columns) packs a block from columns you hold; text as UTF-8 bytes plus offsets takes 0.32 to 0.58 of the time of string columns in Chromium, Firefox and WebKitGTK (cloud).

## 0.10.26 · API 0 · 2026-11-14
- New: open().block(i, { rows }) reads only the rows you ask for from a block: 0.38 to 0.41 of the whole-block read for 2 rows from each of 46 blocks in Chromium, Firefox and WebKitGTK (cloud).

## 0.10.25 · API 0 · 2026-11-14
- Reading whole number columns that have empty values, with nulls: 'NaN', is about a sixth faster in Chrome and Edge and a quarter faster in Firefox.

## 0.10.24 · API 0 · 2026-11-14
- Flat blocks use zstd level 2 by default (was 3): log saves take 0.86 to 0.90 of the time (cloud browsers) for 0.4% more bytes, but big text columns of mostly different values are up to 10% larger. level: 3 gives the old bytes.

## 0.10.23 · API 0 · 2026-11-14
- Faster saves of tables with text columns such as logs: 0.61 to 0.78 of the old time in Chromium, Firefox and WebKitGTK (cloud), with the same file bytes.

## 0.10.22 · API 0 · 2026-11-14
- Faster first aggregate and column read on a page (warm() covers them, a second column skips re-checking the file); files now carry per-column XXH64 checks by default (about 85 bytes more per block)

## 0.10.21 · API 0 · 2026-11-14
- New LfcPack.aggregate (sum, count, average of a number column, by group): 0.05 to 0.15 of the column-loop time on laptops in Chrome 157 and Firefox 161. unpackColumns nulls: 'NaN'; faster number reads in Chrome, Edge and Firefox.

## 0.10.20 · API 0 · 2026-11-14
- Tables of 32 rows or fewer are stored about 20 to 50% smaller; one-block files under 100 rows have no zone maps, so zone() returns null for them

## 0.10.19 · API 0 · 2026-11-14
- unpack(file, { equals or range, positions: true }) returns row numbers instead of rows

## 0.10.18 · API 0 · 2026-11-14
- unpackRowsParallel reads a whole table as rows on helper workers with short page pauses

## 0.10.17 · API 0 · 2026-11-13
- Equality reads are 8 to 18% faster in Chromium on files with many small blocks

## 0.10.16 · API 0 · 2026-11-13
- pool().unpack with equals or anyOf now returns only the matching rows, as unpack does

## 0.10.15 · API 0 · 2026-11-13
- New unpackColumnsParallel(bytes) reads a table as columns on helper workers, no row objects: later reads take 0.30 to 0.67 of unpackRows in Chromium, Firefox and WebKitGTK (cloud, 300,000 rows).

## 0.10.14 · API 0 · 2026-11-13
- Reading whole tables is up to 15% faster in Firefox 158 (rows built in chunks of 1,024); a WebKitGTK sensors first read is 1.2 times slower. Chrome and Edge are unchanged.

## 0.10.13 · API 0 · 2026-11-13
- Saving sparse tables and tables of repeated labels is 0.46 to 0.93 of the old time on an owner laptop (Chrome, Firefox). Tables of many different strings are unchanged.

## 0.10.12 · API 0 · 2026-11-13
- New packColumnsParallel({ key: array }) saves columns you hold without row objects: later saves of number tables take 0.42 to 0.74 of packRowsParallel in Chromium, Firefox and WebKitGTK (cloud).

## 0.10.11 · API 0 · 2026-11-13
- Random-access files skip blocks that cannot hold the value: a value not in the file returns in about a quarter of the time (Chromium, Firefox, WebKitGTK). Files grow about 0.4%; older readers still open them.

## 0.10.10 · API 0 · 2026-11-13
- packRowsParallel hands control back to the page between blocks: the longest pause on the main thread drops from 178 to 214 ms to 27 to 53 ms in Chromium, Firefox and WebKitGTK (cloud).

## 0.10.9 · API 0 · 2026-11-13
- packParallel now takes a File or Blob without reading it whole first (less memory, shorter main-thread pause). Nested equality and range reads take one pass instead of two.

## 0.10.8 · API 0 · 2026-11-13
- New packRowsParallel(rows) saves big row arrays on helper workers: later saves take 0.54 to 0.64 of the time in Chromium, Firefox and WebKitGTK (cloud). Nested range reads are faster.

## 0.10.7 · API 0 · 2026-11-13
- Filtered, range and row-window reads of tables with 20 or more keys where some rows lack keys are faster in Chrome and Edge.

## 0.10.6 · API 0 · 2026-11-13
- Fixes a slowdown in 0.10.5 for tables with 16 to 23 keys where most rows lack some keys.

## 0.10.5 · API 0 · 2026-11-13
- Reading whole tables of 24 or more keys where some rows lack some keys is up to five times faster in Chrome and Edge. Tables of 16 to 23 keys with few complete rows could be up to 1.4 times slower; 0.10.6 fixes that.

## 0.10.4 · API 0 · 2026-11-13
- Saving big number tables is up to twice as fast in Chromium and Firefox (cloud runs).

## 0.10.3 · API 0 · 2026-11-13
- Opening a big file in blocks uses 32 to 39% less memory at 1 to 4 MB blocks (counted by the module's memory counters, same in every browser).

## 0.10.2 · API 0 · 2026-11-12
- Saves are up to 11% faster (Chromium, Firefox, WebKitGTK), big files show their first rows in 6 to 15% of the time, searching for several values at once is one call, and some filtered reads are faster.

## 0.10.1 · API 0 · 2026-11-12
- Searching a file for rows with one exact text, ID or address value is about twice as fast.

## 0.10.0 · API 0 · 2026-11-11
- Columns with some empty (null) values are stored compactly: such files are smaller and faster to read. Older versions cannot open these files.

## 0.9.6 · API 0 · 2026-11-12
- Saving a small change can write only what changed (opt-in delta saves).

## 0.9.5 · API 0 · 2026-11-12
- Asking for the rows with one exact value is faster (unpack with equals), and reading columns is faster.

## 0.9.4 · API 0 · 2026-11-12
- Packs NDJSON into small column files and reads the rows back, exactly if you ask.

## 0.9.3 · API 0 · 2026-11-11
- Reading a time range is faster: only the matching rows are built.

## 0.9.2 · API 0 · 2026-11-11
- Packing UUID columns is about twice as fast again.

## 0.9.1 · API 0 · 2026-11-11
- Packing is faster when a column mixes numbers with empty (null) or text values.

## 0.9.0 · API 0 · 2026-11-11
- Helper-worker reads copy a Buffer's blocks so the caller's memory is never handed away; new opt-in memory limits (stable, maxInflightBytes), cancelling (signal) and pool.stats().

## 0.8.3 · API 0 · 2026-11-11
- Packing is faster for rows with long or exponent numbers.

## 0.8.2 · API 0 · 2026-11-11
- Packing UUID columns is faster. Packing picks each column's layout faster.

## 0.8.1 · API 0 · 2026-11-08
- Reading only some keys of nested rows is up to 2 times faster in Chromium 156, Firefox 158 and WebKitGTK 2.52.6; output unchanged.

## 0.8.0 · API 0 · 2026-11-08
- New LfcPack.packParallelStream(): push text in pieces while it is read, workers pack the blocks, same file bytes as pack.

## 0.7.2 · API 0 · 2026-11-08
- Fixes a 0.7.1 bug where text with accents or emoji could fail to read back.

## 0.7.1 · API 0 · 2026-11-08
- Packing flat rows is 4 to 11% faster, same file bytes.

## 0.7.0 · API 0 · 2026-11-08
- packBlock() and packStream().pushPacked(): pack chunks in workers, same file bytes

## 0.6.2 · API 0 · 2026-11-07
- packStream is faster when it is fed many small pieces.

## 0.6.1 · API 0 · 2026-11-07
- New opt-in warm() makes the first save and open faster.

## 0.6.0 · API 0 · 2026-11-07
- New opt-in unpack(file, { rows: 'lazy' | 'lazycols' }): rows read their values when used, so opening a big file and reading a few fields is much faster. Off by default.

## 0.5.9 · API 0 · 2026-11-07
- open(): columns(i) and zone(i, key) for column work

## 0.5.8 · API 0 · 2026-11-07
- Firefox: faster first reads of IP-address columns

## 0.5.7 · API 0 · 2026-11-06
- Smaller tokenizer program

## 0.5.6 · API 0 · 2026-11-06
- Fixed: packing one very big JSON document (for example an array of 30,000 or more items in one piece) stopped with an error. It is now kept whole and reads back exactly.

## 0.5.5 · API 0 · 2026-11-06
- Fixed: packing text with a long run of blank lines no longer slows to a crawl (80,000 blank lines: 5 s before, 0.04 s now).

## 0.5.4 · API 0 · 2026-11-06
- The first big read on a page is 2 to 3 times faster: a fixed rule replaces the one-time timing probe for building rows.

## 0.5.3 · API 0 · 2026-11-06
- Firefox: row reads about 13% faster on IP address columns.

## 0.5.2 · API 0 · 2026-11-06
- Chromium: row reads about 7% faster on dense blocks (columns decoded one at a time, table-built IP text).

## 0.5.1 · API 0 · 2026-11-05
- pack, unpack and the other calls now work without calling init() first.

## 0.5.0 · API 0 · 2026-11-05
- New LfcPack.open(file): read big files a block at a time from a File or Blob.

## 0.4.24 · API 0 · 2026-11-05
- Saving tables of row objects (packTables, packRows), such as a 20,000-item Netflow map, takes 7 to 32% less time in Firefox and 3 to 17% less in Chromium (WebKitGTK about the same); files are byte-identical.

## 0.4.23 · API 0 · 2026-11-05
- The first pack of logs or event tables after a page opens is 1.6 to 2 times as fast (36 to 51% less time) in Firefox and WebKitGTK (Chromium about the same); files are byte-identical.

## 0.4.22 · API 0 · 2026-11-05
- The first big read after a page opens is 3 to 34% faster for flat files with hex ids, addresses or number columns; same rows.

## 0.4.21 · API 0 · 2026-11-05
- Text columns that start with empty strings now keep them (0.4.15 to 0.4.20 dropped them in flat blocks).

## 0.4.20 · API 0 · 2026-11-05
- The first pack after a page opens is faster, and packing holds far less memory (a 20,000-item map uses 66 MB instead of 384 MB).

## 0.4.19 · API 0 · 2026-11-01
- unpackText (rows back as text) is 1.4 to 2.2 times as fast (29 to 54% less time), and the first pack of number-heavy files after a page loads is quicker; files and text come out the same.

## 0.4.18 · API 0 · 2026-11-01
- Packing is 8 to 26% faster on files with text columns and IPv4 fields; files come out the same.

## 0.4.17 · API 0 · 2026-11-01
- Packs logs in about a third of the time (laptop Firefox 0.33 to 0.34), and logs with escaped quotes up to 40 times faster at 256 KB blocks. Same files, except escaped-text logs, which come out 0.04 to 0.2% smaller.

## 0.4.16 · API 0 · 2026-11-01
- Reading is a little faster in Firefox: unpacking bit-packed number codes no longer reads past the end of the buffer (events 0.725 of the time in a cloud A/B). Same rows.

## 0.4.15 · API 0 · 2026-10-31
- Packing event tables takes 14 to 25% less time and logs 10 to 16% less (laptop): more columns are built in WebAssembly, and log template slots are found in one pass. Files are byte-identical.

## 0.4.14 · API 0 · 2026-10-31
- Packing logs takes 10 to 14% less time (hex ids such as 1789c0bf1b now fill one template slot), and event tables with long hex id columns up to a third less. Files are byte-identical (Firefox).

## 0.4.13 · API 0 · 2026-10-31
- Smaller file, same results: lfc-pack.js is now 353 KB instead of 789 KB, because its built-in WebAssembly programs are stored compressed and unpacked by the browser while they compile. Load to first result takes 3 to 11% less time.

## 0.4.12 · API 0 · 2026-10-31
- The fast writer's scanner tries keys in the last row's order first and reads digits 8 at a time: packs take 8 to 16% less time than 0.4.10 in Chromium and Firefox; same files.

## 0.4.11 · API 0 · 2026-10-31
- Packing with the fast writer is faster again: its sizing pass reads 8 bytes at a time. With 0.4.10, packs take 7 to 28% less time than 0.4.9 in Chromium and Firefox; same files.

## 0.4.10 · API 0 · 2026-10-31
- Packing numbers with up to 9 decimals takes the fast path: sensor-style data packs in 21 to 36% less time in Firefox and WebKitGTK (Chromium about the same); same files, byte for byte.

## 0.4.9 · API 0 · 2026-10-31
- Reading decimal number lists (such as map coordinates) is 5 to 8% faster in Firefox; same rows.
- Each pack uses 2.5 MB less scratch memory for grouping numbers; same files, same speed.

## 0.4.8 · API 0 · 2026-10-31
- Opening files takes up to 14% less time (real FHIR records 1 to 10% less on a laptop). One small buffer (3.7 MB for a 48 MB FHIR file) is kept 4 s after the last open; trim() frees it.

## 0.4.7 · API 0 · 2026-10-31
- Fixed: warmPack(n) now keeps n helpers ready even when some were already waiting (it kept fewer before), and overlapping packParallel calls never share a helper.

## 0.4.6 · API 0 · 2026-10-31
- Files of records with many paths, like FHIR health records, are 6 to 12% smaller and read 13 to 22% faster. Other data is unchanged.

## 0.4.5 · API 0 · 2026-10-31
- packParallel is 7 to 25% faster when called again within 3 seconds: helpers keep their memory until they close.

## 0.4.4 · API 0 · 2026-10-31
- Packing records with many shapes, like FHIR, is 10 to 15% faster: each shape's string paths are worked out once instead of once per block. Same files byte for byte.

## 0.4.3 · API 0 · 2026-10-31
- After 30 seconds without packing, the packer gives its memory back on its own (about 38 MB after a 66.6 MB pack, up to about 250 MB with big blocks). Reading memory is kept. Same files byte for byte.

## 0.4.2 · API 0 · 2026-10-31
- The first pack after trim() is no longer slower (laptop Chromium 4% slower before, now 2% faster): the packer keeps its warmed-up code. Same files byte for byte.

## 0.4.1 · API 0 · 2026-10-31
- Packing nested rows is 6 to 21% faster on a 16-core laptop (Chromium and Firefox), with the same files byte for byte.

## 0.4.0 · API 0 · 2026-10-31
- Smaller nested files by default: strings are kept per path (`paths: false` turns it off), 5 to 14% smaller. Older readers refuse such blocks.
- New pack options: `share: true` (one string and shape table for the whole file) and `access: 'random'` (256 KB blocks plus share, for fast small reads).
- New `trim()` gives back grown WebAssembly memory (80 to 90 MB after a 66.6 MB job); idle `packParallel` helpers give back theirs.
- Faster packing, same files byte for byte (3 to 25% for number-heavy files, up to 3.7x with small blocks); readers refuse more damaged files.

## 0.3.2 · API 0 · 2026-10-31
- Packing with small blocks is 1.3-3.7x faster: the string and shape tables are cleared only as far as each block used them. Same bytes.

## 0.3.1 · API 0 · 2026-10-30
- Map coordinates and other decimal lists read faster: 0.38 to 0.86x the time of 0.3.0, now faster than before the decimal format too (Chromium, Firefox and WebKitGTK).

## 0.3.0 · API 0 · 2026-10-30
- Much smaller files for decimal numbers and map coordinates (map lines 0.30x the size, prices 0.78x), plus new row-range reads, file stats, metadata and hashing. Files that use the new number columns need this version's reader.

## 0.2.1 · API 0 · 2026-10-30
- Text-heavy files come out smaller (web logs 3.4% smaller, FHIR records 1.0%) with the same pack and read speed; older readers open them as before.

## 0.2.0 · API 0 · 2026-10-30
- Default block size 13 MB (was 21 MB): parallel pack 34-36% faster on a 16-core laptop, same size; `packParallel` hands out one block at a time (7 to 27% faster); `warmPack(n)`.
- New `meta` option with `LfcPack.metadata(bytes)`, `LfcPack.unpackRows(bytes, {from, count})` (decodes only the blocks it needs, builds only those rows) and `LfcPack.stats(bytes)` (column facts from the footer).
- Faster one-column reads and wide row objects (WebKit 200-key whole read 1,324 to 580 ms).
- New `LfcPack.hash(bytes, kind)`, a file viewer (viewer.html), readers that refuse damaged blocks with a plain message, and an optional `check: 'xxh64'` block check with per-column checks (one-column reads about 40 to 50% faster).

## 0.1.11 · API 0 · 2026-10-30
- New packStream: feed text in pieces and write each block as it is ready, so packing a big file holds one block of text at a time

## 0.1.10 · API 0 · 2026-10-29
- New experimental unpackColumns reads flat-row files as typed columns without building row objects.

## 0.1.9 · API 0 · 2026-10-27
- New opt-in `packParallel(bytes, { workers })`: helper Web Workers pack runs of whole blocks at the same time (at most min(cores, 8)); the file has the same bytes as `pack`. Exact mode and small inputs stay on one thread.

## 0.1.8 · API 0 · 2026-10-27
- The unpack pool starts 2 helpers when you do not say how many (it used to start up to 16): at 105 MB more helpers did not read faster and ran Firefox out of memory. Ask for more with workers.

## 0.1.7 · API 0 · 2026-10-27
- Flat number-list columns decode to small integers (variant 19), faster hex, address and dictionary checks when packing text; files and rows unchanged.

## 0.1.6 · API 0 · 2026-10-26
- Flat writer also reads strings, true/false and null in wasm; flat list columns read faster (number decoder, Firefox and WebKitGTK builders); output files unchanged.

## 0.1.5 · API 0 · 2026-10-26
- Dense rows (many keys per row) read much faster in Chromium and WebKitGTK; a one-time timing check keeps the old way where cloning would not help.

## 0.1.4 · API 0 · 2026-10-26
- New Python writer (python/lfc_pack_write.py): packs NDJSON from Python into files that open in lfc-pack.js, with the byte-exact switch.

## 0.1.3 · API 0 · 2026-10-26
- Faster pack for rows of plain numbers, and for link lists packed with { block: "flat" } (a small WebAssembly scanner); such files are also smaller.

## 0.1.2 · API 0 · 2026-10-26
- Log-template columns read about 1.7 to 2.7 times faster (a small WebAssembly rebuild; the old code stays as the fallback).

## 0.1.1 · API 0 · 2026-10-26
- Link-list columns (357,110 down to 211,344 bytes on 30,000 nodes). Nested blocks 8 to 9% smaller. Log templates only when smaller and not slower to read. New decoder-only lfc-pack-read.js (51 KB gzipped, was 214 KB).

## 0.1.0 · API 0 · 2026-10-26
- First version: packs NDJSON into LFC-pack (.json.lfc) and reads it back with JSON.parse values, in WebAssembly.
- Nested and flat column layouts, automatic log templates, byte-exact switch, archive level, key and time-range reads, helper workers, Python reader.
- `packRows(rows)` takes row objects directly; `packTables({ nodes, links, view, ... })` / `unpackTables(file)` keep several tables and plain values in one file.
- The format is not frozen: 0.x files may not open in later versions.
