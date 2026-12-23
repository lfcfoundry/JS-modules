**Measured on real files with known edits: Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, 2026.12.23.** Time from the call to the answer, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). "First" is the first compare after the page loads, with the helpers started inside the measured time and without `warm()`; "next" is a second compare on the same page. Middle of 3 page loads, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0 (DuckDB 2.0.1) with the fastest query we found: hash every line, or every row when columns moved, and count. Its engine was already loaded and started. DuckDB only says which rows differ; table-compare also pairs the changed rows and marks the changed cells.

Compared: table-compare against DuckDB-Wasm 1.33.1-dev136.0 (ms; Chromium / Firefox / WebKitGTK).

<!-- title: table-compare finds what changed 1.5 to 6.8 times faster than DuckDB-Wasm on four of six file pairs -->
| two files | table-compare, first | table-compare, next | DuckDB-Wasm, first | DuckDB-Wasm, next |
|---|---:|---:|---:|---:|
| Airports, 86,585 rows (2 x 13 MB) | 170 / 135 / 255 | 88 / 85 / 124 | 273 / 124 / 298 | 91 / 99 / 167 |
| Wine reviews, 129,971 rows (2 x 53 MB) | 232 / 207 / 351 | 139 / 174 / 182 | 467 / 416 / 526 | 217 / 298 / 329 |
| Crash reports, 418,812 rows (2 x 41 MB) | 273 / 254 / 415 | 151 / 204 / 213 | 771 / 716 / 1,114 | 468 / 603 / 831 |
| Taxi trips, 1.5 million rows (2 x 163 MB) | 465 / 578 / 817 | 370 / 523 / 475 | 1,055 / 1,172 / 1,982 | 714 / 1,008 / 1,752 |
| The same, columns in another order | 730 / 766 / 991 | 534 / 754 / 695 | 2,292 / 2,574 / 5,004 | 1,822 / 2,572 / 4,694 |
| The same, about half the rows changed | 1,290 / 1,337 / 1,641 | 1,258 / 1,311 / 1,670 | 1,164 / 1,354 / 2,121 | 811 / 1,117 / 1,939 |

On four of the six pairs table-compare is 1.5 to 5.1 times faster than DuckDB-Wasm the first time and 1.6 to 6.8 times faster the next time.

**Where it is level or slower:** airports are about level, and DuckDB is a little sooner there the first time in Firefox (124 against 135 ms). When about half of all rows changed, DuckDB answers its smaller question sooner in Chromium both times (811 against 1,258 ms on the next compare) and in Firefox on the next compare (1,117 against 1,311 ms). In WebKit, DuckDB runs its build without threads.

Against [daff](https://github.com/paulfitz/daff) 1.4.2 on the airports pair, with `id` as its key and splitting the text into cells included: daff 985 / 1,304 / 1,786 ms the first time and 834 / 1,246 / 1,665 the next. That is 5.8 to 9.7 times and 9.5 to 15 times as long. Both found the same 1,000 changed, 500 added and 500 removed rows.
