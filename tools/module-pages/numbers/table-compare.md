**Measured on real files with known edits: Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, 2026.12.23.** Time from the call to the answer, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). "First" is the first compare after the page loads, with the helpers started inside the measured time and without `warm()`; "next" is a second compare on the same page. Middle of 3 page loads, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0 (DuckDB 2.0.1) with the fastest query we found: hash every line, or every row when columns moved, and count. Its engine was already loaded and started. DuckDB only says which rows differ; table-compare also pairs the changed rows and marks the changed cells.

Compared: table-compare against DuckDB-Wasm 1.33.1-dev136.0 (ms; Chromium / Firefox / WebKitGTK).

<!-- title: table-compare finds what changed sooner than DuckDB-Wasm in 35 of 36 races -->
| two files | table-compare, first | table-compare, next | DuckDB-Wasm, first | DuckDB-Wasm, next |
|---|---:|---:|---:|---:|
| Airports, 86,585 rows (2 x 13 MB) | 215 / 154 / 334 | 104 / 104 / 142 | 302 / 148 / 364 | 117 / 118 / 183 |
| Wine reviews, 129,971 rows (2 x 53 MB) | 281 / 287 / 422 | 177 / 227 / 233 | 614 / 489 / 658 | 276 / 400 / 407 |
| Crash reports, 418,812 rows (2 x 41 MB) | 405 / 308 / 489 | 216 / 248 / 269 | 1,090 / 879 / 1,244 | 593 / 729 / 936 |
| Taxi trips, 1.5 million rows (2 x 163 MB) | 616 / 728 / 969 | 454 / 619 / 580 | 1,446 / 1,450 / 2,615 | 920 / 1,278 / 2,244 |
| The same, columns in another order | 1,054 / 889 / 1,171 | 677 / 838 / 810 | 3,109 / 3,516 / 6,066 | 2,543 / 2,880 / 5,508 |
| The same, about half the rows changed | 971 / 976 / 1,299 | 894 / 941 / 1,205 | 1,402 / 1,551 / 2,578 | 982 / 1,601 / 2,254 |

table-compare is sooner than DuckDB-Wasm in 35 of these 36 races: up to 5.2 times as fast the first time and 1.1 to 6.8 times the next time. The smallest leads are on airports, and in Chromium when about half of all rows changed (894 against 982 ms on the next compare).

**Where it is level:** airports, the first time in Firefox (154 against DuckDB's 148 ms). In WebKit, DuckDB runs its build without threads.

Against [daff](https://github.com/paulfitz/daff) 1.4.2 on the airports pair, with `id` as its key and splitting the text into cells included: daff 1,225 / 1,703 / 2,196 ms the first time and 1,124 / 1,371 / 1,914 the next. That is 5.7 to 11.1 times and 10.8 to 13.5 times as long. Both found the same 1,000 changed, 500 added and 500 removed rows.
