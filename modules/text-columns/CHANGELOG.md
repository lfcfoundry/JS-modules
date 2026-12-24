# text-columns changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.12.0 · API 0 · 2026-12-24
- The first CSV file of 4 to 14 MB on a page (to 32 MB in Safari-family browsers) no longer freezes the page; small first files may finish up to 52 ms later.

## 0.11.4 · API 0 · 2026-12-24
- Fixes mixed-up rows or a false damaged-file error when several files are read at the same time.

## 0.11.3 · API 0 · 2026-12-24
- CSV files of 14 to 32 MB open 5 to 42% sooner in Firefox and Chromium, because the helpers now start for them too.

## 0.11.2 · API 0 · 2026-12-24
- CSV files saved in older encodings such as Windows-1252 open 31 to 73% sooner when big, and zipped CSV files (.csv.gz) of about 13 to 28 MB of text open 8 to 43% sooner.

## 0.11.1 · API 0 · 2026-12-23
- A file read no longer waits forever when the helpers have stopped.

## 0.11.0 · API 0 · 2026-12-23
- Zipped CSV files (.csv.gz) can be opened directly, most of them sooner than unpacking first.

## 0.10.2 · API 0 · 2026-12-23
- Faster: the first big CSV file read on a page finishes 22 to 52% sooner in WebKitGTK.
- Faster: files with line breaks inside cells are read about a quarter sooner with helpers.

## 0.10.1 · API 0 · 2026-12-23
- Faster: big CSV files with accented text are read in about half the time with helpers (33 to 54% sooner on two real files).
- Fix: text could be cut a few letters off when a part of the file began with a byte order mark.
- Fix: columns picked by number out of file order could keep numbers among their text.

## 0.10.0 · API 0 · 2026-12-23
- Files with stray quote marks (12" pizza) or line breaks inside quotes are now read by the background helpers, so the page freezes far less: 0.16 instead of 0.70 seconds on a real 41 MB file in Chromium.

## 0.9.0 · API 0 · 2026-11-26
- The default number of helper workers now follows the shared core-plan rule: one per real core (threads / 2 from 8 threads up), at most 8, fewer on low memory.

## 0.8.1 · API 0 · 2026-11-22
- Empty fields skip the substring call: wide text tables parse 15 to 25% faster.

## 0.8.0 · API 0 · 2026-11-22
- Files with accents or other non-ASCII text read 2 to 4 times faster (text is decoded once instead of per field); lazy columns stay lazy.

## 0.7.1 · API 0 · 2026-11-21
- onPiece read time against without it (15 MB): 0.96 in Chromium 156 (noisy, 0.92 to 1.20), 1.10 Firefox 158, 1.01 WebKitGTK 2.52.6; 0.7.0 was 1.09 in Chromium. Helpers send a copy of each number column for the piece.

## 0.7.0 · API 0 · 2026-11-21
- New opts.onPiece on parseParallel: each piece's columns reach your function as soon as its helper answers (about 30 ms in on 15 MB), so a first picture can draw before the whole table is joined. Opt-in; without it nothing changes.

## 0.6.5 · API 0 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 0.6.4 · API 0 · 2026-10-31
- Parsing big files with number columns again is 1 to 17% faster (45 MB, three browsers): the page prepares the number arrays for the next parse in idle time.

## 0.6.3 · API 0 · 2026-10-31
- Repeated text values are kept once, so a parsed file keeps 42 to 63% less memory (16 MB file in Chromium: 29.4 to 10.9 MB). Parse speed is unchanged.

## 0.6.2 · API 0 · 2026-10-31
- The page builds text columns in short steps (longest stall 3-10x lower); big inputs are read in 4 MB windows (45 MB file: page 161 to 10.5 MB, helpers 120 to 45 MB); opt-in idleTrim(ms, keep).

## 0.6.1 · API 0 · 2026-10-31
- Big files with number columns: the page no longer copies them, so it stays responsive (Chromium 42 to 7 ms pause, up to 1.4x faster).

## 0.6.0 · API 0 · 2026-10-31
- New: parseParallel takes a picked file directly; each helper reads its own piece, so the page never holds the whole file (1.0 to 1.75x faster).

## 0.5.2 · API 0 · 2026-10-31
- parseParallel reads files with accented or other non-ASCII text up to 4.8x faster.

## 0.5.1 · API 0 · 2026-10-30
- Parallel parsing now starts at 4 MB once its helpers are running (it was 32 MB), about 0.6 to 0.9x the time on mid-size files.

## 0.5.0 · API 0 · 2026-10-30
- New, opt-in: types option turns YYYY-MM-DD columns into dates (milliseconds) and true/false columns into booleans. Without it nothing changes.

## 0.4.0 · API 0 · 2026-10-30
- New: columns can be a function that says yes or no for each column name. Nothing else changed; same speed.

## 0.3.0 · API 0 · 2026-10-30
- New: `columns` reads only the columns you name; `lazy: true` cuts text strings only when read (or one cell with `get(i)`). Big files with quotes split faster; a 150 MB number file reads up to 3 times faster.

## 0.2.0 · API 0 · 2026-10-30
- New: `parseParallel` reads a big CSV in Web Workers and gives the same table as `parse` (up to 2.9 times as fast on number columns of a 150 MB file). `warm` and `closeHelpers` start and stop the helpers. Under 32 MB it reads directly.

## 0.1.1 · API 0 · 2026-10-27
- toRows() keeps a column named __proto__ as its own data, and a header with a repeated name now throws instead of silently dropping a column. Same speed.

## 0.1.0 · API 0 · 2026-10-27
- First version: reads CSV and TSV into Float64Array number columns and text columns with a WebAssembly SIMD scan (3 to 11 times faster than common parsers in the container), plain JavaScript fallback with the same answers.
