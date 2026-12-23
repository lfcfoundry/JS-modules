**Measured on real tables: Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, 2026.12.23.** Time to read whole tables into columns with every value taken out, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). Middle of 5 runs (3 for all four SEC tables), one browser at a time on a 4-core cloud machine, 2026.12.23. All three gave the same values. sqlite-open starts its helpers inside the measured time; the other two were already loaded, which itself takes 13 to 108 ms once per page.

Compared: sqlite-open against sql.js 1.17.0 and the official SQLite WebAssembly build 3.55.0 (ms; Chromium / Firefox / WebKitGTK).

<!-- title: sqlite-open reads 1 million rows from an SQLite file in 0.60 to 0.68 seconds, 3.1 to 3.7 times faster than sql.js -->
| job | sqlite-open 0.1.0 | sql.js 1.17.0 | Official SQLite 3.55.0 |
|---|---:|---:|---:|
| Chinook sample (11 tables, 15,607 rows) | 4 / 5 / 9 | 12 / 12 / 14 | 46 / 56 / 73 |
| SEC companies (6,169 rows of a 247 MB file) | 8 / 9 / 11 | 285 / 527 / 269 | 300 / 499 / 283 |
| Airports (86,585 rows) | 70 / 70 / 106 | 391 / 370 / 306 | 838 / 1,014 / 1,136 |
| SEC numbers (1 million rows) | 677 / 604 / 602 | 2,108 / 2,102 / 2,210 | 5,309 / 5,548 / 6,656 |
| All 4 SEC tables | 1,302 / 945 / 1,014 | 3,716 / 2,933 / 4,264 | 9,302 / 9,477 / 11,824 |

**Read ahead since 0.1.1.** Each helper reads its next part of the file while it works on the current one. Middle of 7 runs (airports 12), ms, same machine and browsers:

| job | sqlite-open 0.1.1 | sqlite-open 0.1.0 |
|---|---:|---:|
| SEC numbers (1 million rows) | 757 / 601 / 528 | 819 / 651 / 583 |
| SEC presentation (500,000 rows) | 372 / 282 / 276 | 426 / 299 / 304 |
| Airports (86,585 rows) | 89 / 83 / 102 | 87 / 79 / 105 |

Airports is level: a second pair of runs gave 89 / 82 / 104 against 88 / 81 / 110.
