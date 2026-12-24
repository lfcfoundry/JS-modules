# json-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.6 · API 0 · 2026-12-24

### Quick
wasm/jo.c waited for six more bytes after a high surrogate.

### Deep
wasm/jo.c waited for six more bytes after a high surrogate. 150,000 rows 30.9 to 32.2 ms Firefox, 30.8 to 31.0 ms Chromium (bug hunt).

## 0.1.5 · API 0 · 2026-12-24

### Quick
Overlapping reads shared one scratch area (12.24 bug hunt, fix 8).

### Deep
Overlapping reads shared one scratch area (12.24 bug hunt, fix 8). Speed level after repeats.

## 0.1.4 · API 0 · 2026-12-23

### Quick
toRows() keeps a column named "__proto__" as an own property.

### Deep
toRows() keeps a column named __proto__ (defineProperty for that one name; every other name is written as before). A new line in test/run.js fails on the version before.

## 0.1.3 · API 0 · 2026-12-23

### Quick
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case.

### Deep
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case. A stopped helper is no longer asked. Checked by tests/helper-start-fails-browser.js.

## 0.1.2 · API 0 · 2026-12-23

### Quick
A .gz file is unpacked and cut between rows in one helper while the others read the pieces (2 MB each, at most 16 on their way), handed over through the page without copying.

### Deep
A .gz file is unpacked and cut between rows in one helper while the others read the pieces (2 MB each, at most 16 on their way), handed over through the page without copying. In WebKit the browser's unpacker is fed 256 KB at a time, because it gives everything at the very end otherwise. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 7, new against 0.1.1: airports .gz 131 / 136 / 190 against 222 / 239 / 271; indented list 133 / 126 / 174 against 243 / 210 / 259; weather 111 / 131 / 148 against 193 / 215 / 173; wine 406 / 445 / 417 against 503 / 607 / 555; exoplanets 374 / 365 / 360 against 519 / 578 / 479; health records 191 / 237 / 213 against 240 / 295 / 290. Each part alone did little in WebKit: feeding 0 to 13%, splitting -17 to 11%, together 21 to 31%. Small files (0.7 MB packed): level or sooner. Falls back to one helper for UTF-16, no cut, a wrong cut or closed helpers. Dropped: a BYOB stream reader for picked files (level, and it hung in Chromium).

## 0.1.1 · API 0 · 2026-12-23

### Quick
A .gz file is unpacked and read as one stream in one helper instead of being unpacked on the page, copied and split between helpers.

### Deep
A .gz file is unpacked and read as one stream in one helper instead of being unpacked on the page, copied and split between helpers. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 7, new against 0.1.0: airports .gz 239 / 204 / 270 against 301 / 261 / 359; wine .gz 495 / 574 / 596 against 632 / 634 / 838. Not zipped: airports 113 / 123 / 163 against 114 / 117 / 160, health records 157 / 172 / 195 against 150 / 169 / 190: level (largest difference 5%, spreads overlap). Fix: two keys whose broken UTF-8 bytes differ but read the same were two columns in WebAssembly and the later one replaced the earlier; they are now joined, as in plain JavaScript. 485 checks; browser test 46 of 46 in each browser, now with .gz.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module json-open 0.1.0, requested by the owner.

### Deep
New module json-open 0.1.0, requested by the owner. JSON rows (lines, list, list inside an object, .gz, UTF-16 with a mark) to typed columns: 14 KB WebAssembly reader with a plain JavaScript twin, helpers from 2 MB (real cores minus one, minus two in WebKit: a third helper cost 30% there), each helper reads the next 4 MB while it works on the current ones (wine reviews on one thread in WebKitGTK 448 to 249 ms). Every cell of 9 real files equals JSON.parse in each test browser; 459 checks in test/run.js with 3,000 damaged files. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 5: airports JSON lines 153 / 126 / 200 against JSON.parse to columns 282 / 385 / 514 and DuckDB-Wasm 1.33.1-dev136.0 (faster build, into its own table) 385 / 490 / 631; wine 298 / 284 / 297 against 609 / 734 / 798 and 432 / 577 / 735; exoplanets 356 columns 327 / 282 / 300 against 1,233 / 1,021 / 1,228 and 2,651 / 3,036 / 3,677. Narrowest win: airports .gz in Chromium 320 against 347. Not done: overlapping the unzip of .gz with the reading; dates stay text.
