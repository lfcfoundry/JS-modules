**Measured on real tables: Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, 2026.12.23.** Time to read whole files of 5 to 25 MB, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). Middle of 3 runs, one browser at a time on a 4-core cloud machine, 2026.12.23. All readers gave the same values. parquet-open starts its helpers inside the measured time; the others were already loaded.

Compared: parquet-open against hyparquet 1.35.3, parquet-wasm 0.9.0 and DuckDB-Wasm 1.33.1-dev136.0 (DuckDB 2.0.1), plain and threads builds (ms; Chromium / Firefox / WebKitGTK).

<!-- title: parquet-open reads whole Parquet files 1.3 to 4.7 times faster than the fastest other reader -->
| every value taken out | parquet-open 0.1.0 | hyparquet 1.35.3 | parquet-wasm 0.9.0 | DuckDB-Wasm 2.0.1 | DuckDB-Wasm, threads |
|---|---:|---:|---:|---:|---:|
| Wine reviews (130,000 rows, 14 columns), Snappy | 288 / 203 / 297 | 398 / 338 / 378 | 1,139 / 1,055 / 1,048 | 1,176 / 998 / 1,192 | 1,267 / 1,193 / not run |
| Wine reviews (130,000 rows, 14 columns), ZSTD | 363 / 171 / 276 | 921 / 732 / 781 | 1,060 / 941 / 1,292 | 1,132 / 1,053 / 1,181 | 1,068 / 1,024 / not run |
| Airports (86,585 rows, 19 columns), Snappy | 84 / 71 / 100 | 309 / 166 / 294 | 710 / 548 / 563 | 674 / 576 / 756 | 712 / 604 / not run |
| Airports (86,585 rows, 19 columns), ZSTD | 71 / 89 / 100 | 335 / 239 / 345 | 578 / 580 / 669 | 688 / 681 / 717 | 601 / 774 / not run |
| Exoplanets (10,000 rows, 356 columns), Snappy | 90 / 97 / 143 | 267 / 228 / 256 | 860 / 781 / 766 | 805 / 969 / 995 | 825 / 929 / not run |
| NYC collisions (150,000 rows, 29 columns), ZSTD | 203 / 111 / 167 | 640 / 483 / 511 | 1,379 / 1,232 / 1,483 | 1,392 / 1,310 / 1,849 | 1,458 / 1,538 / not run |

On a tiny file (8 rows) all but DuckDB are about level: parquet-open 2.9 / 2.1 / 4.6 ms, parquet-wasm 2.6 / 2.7 / 5.2, hyparquet 4.3 / 3.5 / 4.8, DuckDB-Wasm 10.2 / 7.7 / 14.4 (middle of 9). parquet-wasm is a third of a millisecond sooner in Chromium.
