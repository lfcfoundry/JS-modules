**Measured on real files: Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, 2026.12.23.** Time to read a whole file, in ms (Chromium 156 / Firefox 158 / WebKitGTK 2.54.5; lower is better). Middle of 5 runs, taking turns, one browser at a time on a 4-core cloud machine, 2026.12.23. DuckDB-Wasm is 1.33.1-dev136.0, the newest on npm that day, and each figure is the faster of its two builds. json-open starts its helpers inside the measured time; DuckDB was already loaded, which is a download of about 34 MB.

Compared: json-open against the browser's own JSON.parse and DuckDB-Wasm (ms; Chromium / Firefox / WebKitGTK).

<!-- title: json-open reads JSON rows 1.1 to 4.4 times faster than JSON.parse and 1.4 to 12 times faster than DuckDB-Wasm loads them -->
| file | json-open 0.1.0 | JSON.parse, then columns | DuckDB-Wasm, into its own table | DuckDB-Wasm, to columns |
|---|---:|---:|---:|---:|
| Airports, JSON lines (35 MB) | 153 / 126 / 200 | 282 / 385 / 514 | 385 / 490 / 631 | 861 / 800 / 1,069 |
| Airports, indented list (46 MB) | 156 / 138 / 183 | 304 / 308 / 475 | 543 / 607 / 737 | 997 / 917 / 1,188 |
| Airports, JSON lines .gz (5 MB) | 320 / 246 / 432 | 347 / 431 / 613 | 645 / 699 / 927 | 1,147 / 966 / 1,341 |
| Weather, 249,566 rows (32 MB) | 117 / 123 / 188 | 253 / 291 / 299 | 323 / 386 / 376 | 662 / 725 / 840 |
| Wine reviews, 129,971 rows (77 MB) | 298 / 284 / 297 | 609 / 734 / 798 | 432 / 577 / 735 | 1,311 / 1,011 / 1,341 |
| Exoplanets, 356 columns (87 MB) | 327 / 282 / 300 | 1,233 / 1,021 / 1,228 | 2,651 / 3,036 / 3,677 | 3,236 / 3,611 / 4,434 |
| Health records, nested (51 MB) | 193 / 174 / 206 | 463 / 760 / 498 | 619 / 682 / 995 | 838 / 989 / 1,114 |

**Zipped files since 0.1.2.** One helper unpacks a `.gz` file and cuts it between rows while the other helpers read the pieces. Middle of 7 runs (14 for 0.1.1), ms, same machine and browsers:

| file, as .gz | json-open 0.1.2 | json-open 0.1.1 | JSON.parse, then columns |
|---|---:|---:|---:|
| Airports, JSON lines (35 MB unpacked) | 131 / 136 / 190 | 222 / 239 / 271 | 367 / 403 / 533 |
| Airports, indented list (46 MB) | 133 / 126 / 174 | 243 / 210 / 259 | not run |
| Weather (32 MB) | 111 / 131 / 148 | 193 / 215 / 173 | 237 / 329 / 238 |
| Wine reviews (77 MB) | 406 / 445 / 417 | 503 / 607 / 555 | 690 / 902 / 934 |
| Exoplanets, 356 columns (87 MB) | 374 / 365 / 360 | 519 / 578 / 479 | 1,195 / 1,188 / 1,158 |
| Health records, nested (51 MB) | 191 / 237 / 213 | 240 / 295 / 290 | 495 / 787 / 484 |

Files that are not zipped read the same way as in 0.1.1.
