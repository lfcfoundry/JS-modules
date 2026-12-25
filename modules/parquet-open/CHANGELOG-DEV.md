# parquet-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.2.0 · API 0 · 2026-12-24

### Quick
Page checksums compared by default.

### Deep
Page checksums compared by default. One changed byte, 48 tries on 4 files: noticed 48 (11 before). Cost on a 25 to 43 MB wine table, on the page, Chromium/Firefox/WebKitGTK: ZSTD +4/-1/+7%, Snappy +8/+4/+10%, not packed +31/+34/+43%. Claimed sizes the bytes cannot hold are refused.

## 0.1.3 · API 0 · 2026-12-24

### Quick
Overlapping reads shared one scratch area, also at normal settings on small files (bug hunt, fix 8).

### Deep
Overlapping reads shared one scratch area, also at normal settings on small files (bug hunt, fix 8). Speed level after repeats.

## 0.1.2 · API 0 · 2026-12-23

### Quick
toRows() keeps a column named "__proto__" as an own property.

### Deep
toRows() keeps a column named __proto__ (defineProperty for that one name; every other name is written as before). A new line in test/run.js fails on the version before.

## 0.1.1 · API 0 · 2026-12-23

### Quick
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case.

### Deep
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case. A stopped helper is no longer asked. Checked by tests/helper-start-fails-browser.js.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module parquet-open 0.1.0, requested by the owner.

### Deep
New module parquet-open 0.1.0, requested by the owner. Reads a Parquet file into typed columns without a database engine: 110 KB WebAssembly (own page decoder, own Snappy and LZ4 unpackers, zstd 1.5.7 and libdeflate 1.25 unpacking parts) with a plain JavaScript twin (no ZSTD there), every current encoding but ALP, data pages v1 and v2, nested columns, INT96, long decimals, half floats, UUID, exact whole numbers beyond 2^53. From 2 MB, background helpers (real cores minus one, at most 8); a big column is cut by byte range, each helper finds the first page note in its stretch, and the page checks that the parts meet end to end, else reads the column again in one go. Each helper unpacks one page at a time, so its memory stays small (starts at 1 MB, limit 1 GB). Files up to 64 KB are read in one go.
Checks: 124 in Node; in browsers every cell of 14 files in 5 ways against pyarrow 27.0.0: Chromium 156 64 of 64, Firefox 158 69 of 69, WebKitGTK 2.54.5 64 of 64 (BROTLI only where the browser unpacks it), and 60 of 60 damaged files give the same answer in WebAssembly, plain JavaScript and helpers. Four real files, 11.4 million cells, equal to pyarrow cell for cell (Node). Apache parquet-testing: 76 of 96 files equal pyarrow, most of the rest are refused by pyarrow too; alp_extended is not read, empty_data_pages and int96_from_spark follow Apache's documented values where pyarrow differs, map_no_value differs in shape only.
ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 3, every value taken out: wine Snappy 288 / 203 / 297 against hyparquet 398 / 338 / 378 and DuckDB-Wasm 1,176 / 998 / 1,192; exoplanets 90 / 97 / 143 against 267 / 228 / 256 and 805 / 969 / 995; collisions ZSTD 203 / 111 / 167 against 640 / 483 / 511 and 1,392 / 1,310 / 1,849. Load into a table (DuckDB: create table): wine Snappy 153 / 148 / 170 against 244 / 264 / 385. Losses: the 8-row file, parquet-wasm 2.6 against 2.9 in Chromium. Not tried: files over 25 MB, phones.
