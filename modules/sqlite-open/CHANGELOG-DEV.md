# sqlite-open developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module sqlite-open 0.1.0, requested by the owner.

### Deep
New module sqlite-open 0.1.0, requested by the owner. Reads the tables of an SQLite file into typed columns without the SQLite engine: 5.4 KB WebAssembly page decoder with a plain JavaScript twin, background helpers from 2 MB (real cores minus one), declared and guessed links, WITHOUT ROWID tables, added columns with defaults, UTF-16, overflow pages, damaged files. 180 of 180 table reads match Python's sqlite3 in each test browser. ms, Chromium 156 / Firefox 158 / WebKitGTK 2.54.5, middle of 5: SEC numbers, 1 million rows, 677 / 604 / 602 against sql.js 1.17.0 2,108 / 2,102 / 2,210 and SQLite 3.55.0 5,309 / 5,548 / 6,656; airports 70 / 70 / 106 against 391 / 370 / 306 and 838 / 1,014 / 1,136. Three helpers instead of four on 4 cores: WebKitGTK 746 to 506 ms on the million rows, Firefox 518 to 542 (4% slower), Chromium 704 to 798 in that test (noisy; 677 in the final race). Not read: views, virtual tables, newer rows in a -wal file.
