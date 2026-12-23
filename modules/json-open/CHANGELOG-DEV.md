# json-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module json-open 0.1.0, requested by the owner.

### Deep
New module json-open 0.1.0, requested by the owner. JSON rows (lines, list, list inside an object, .gz, UTF-16 with a mark) to typed columns: 14 KB WebAssembly reader with a plain JavaScript twin, helpers from 2 MB (real cores minus one, minus two in WebKit: a third helper cost 30% there), each helper reads the next 4 MB while it works on the current ones (wine reviews on one thread in WebKitGTK 448 to 249 ms). Every cell of 9 real files equals JSON.parse in each test browser; 459 checks in test/run.js with 3,000 damaged files. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 5: airports JSON lines 153 / 126 / 200 against JSON.parse to columns 282 / 385 / 514 and DuckDB-Wasm 1.33.1-dev136.0 (faster build, into its own table) 385 / 490 / 631; wine 298 / 284 / 297 against 609 / 734 / 798 and 432 / 577 / 735; exoplanets 356 columns 327 / 282 / 300 against 1,233 / 1,021 / 1,228 and 2,651 / 3,036 / 3,677. Narrowest win: airports .gz in Chromium 320 against 347. Not done: overlapping the unzip of .gz with the reading; dates stay text.
