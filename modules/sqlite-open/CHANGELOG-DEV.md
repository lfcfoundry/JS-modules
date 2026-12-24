# sqlite-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.5 · API 0 · 2026-12-24

### Quick
defaultOf read TRUE as an exponent number; large whole numbers and 1e21 also wrong.

### Deep
defaultOf read TRUE as an exponent number; large whole numbers and 1e21 also wrong.

## 0.1.4 · API 0 · 2026-12-24

### Quick
Fixes 8 and 9 of the 12.24 bug hunt.

### Deep
Fixes 8 and 9 of the 12.24 bug hunt. 90,000-row repeat: 52,429 numbers came back empty in 0.1.3. Speed level.

## 0.1.3 · API 0 · 2026-12-23

### Quick
toRows() keeps a column named "__proto__" as an own property.

### Deep
toRows() keeps a column named __proto__ (defineProperty for that one name; every other name is written as before). A new line in test/run.js fails on the version before.

## 0.1.2 · API 0 · 2026-12-23

### Quick
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case.

### Deep
A helper that finds no room for its WebAssembly memory hands its work back to the page; the page itself goes on in plain JavaScript in that case. A stopped helper is no longer asked. Checked by tests/helper-start-fails-browser.js.

## 0.1.1 · API 0 · 2026-12-23

### Quick
Each helper (and the page) reads the next 4 MB of leaf pages while it works on the current ones; two cores stay free in WebKit, where a third helper costs more than it gives.

### Deep
Each helper (and the page) reads the next 4 MB of leaf pages while it works on the current ones; two cores stay free in WebKit, where a third helper costs more than it gives. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 7, new against 0.1.0: SEC numbers 1 million rows 757 / 601 / 528 against 819 / 651 / 583; SEC presentation 500,000 rows 372 / 282 / 276 against 426 / 299 / 304; airports (middle of 12, two copies each) 89 / 83 / 102 and 89 / 82 / 104 against 87 / 79 / 105 and 88 / 81 / 110: level. Every value of four SEC tables (15.9 million cells) equal to 0.1.0 with helpers and on the page in each browser; 182 checks; browser test 180 of 180 in each browser.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module sqlite-open 0.1.0, requested by the owner.

### Deep
New module sqlite-open 0.1.0, requested by the owner. Reads the tables of an SQLite file into typed columns without the SQLite engine: 5.4 KB WebAssembly page decoder with a plain JavaScript twin, background helpers from 2 MB (real cores minus one), declared and guessed links, WITHOUT ROWID tables, added columns with defaults, UTF-16, overflow pages, damaged files. 180 of 180 table reads match Python's sqlite3 in each test browser. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 5: SEC numbers, 1 million rows, 677 / 604 / 602 against sql.js 1.17.0 2,108 / 2,102 / 2,210 and SQLite 3.55.0 5,309 / 5,548 / 6,656; airports 70 / 70 / 106 against 391 / 370 / 306 and 838 / 1,014 / 1,136. Three helpers instead of four on 4 cores: WebKitGTK 746 to 506 ms on the million rows, Firefox 518 to 542 (4% slower), Chromium 704 to 798 in that test (noisy; 677 in the final race). Not read: views, virtual tables, newer rows in a -wal file.
