**Measured in Chromium 156.0.8078.79, Firefox 158.0 and WebKitGTK 2.54.5, one browser at a time, on a 4-core cloud machine, 2026.12.23 and 2026.12.24.** Times are the middle of the searches, in ms (Chromium / Firefox / WebKitGTK; lower is better).

81,947 airport names, 200 searches with 1 or 2 typos. fzi got 100 of the searches and Fuse.js 12, because of its speed; LFC-regex also got all of those 12 right.

<!-- title: lfc-regex puts the right name first 98% of the time -->
| tool | right name first | time |
|---|---:|---:|
| lfc-regex | 98% | 36 / 25 / 26 |
| uFuzzy 1.0.19 | 60% | 7 / 7 / 11 |
| fzi 1.5.0 | 16% | 13 / 11 / 14 |
| fuzzysort 4.1.0 | 6% | 1.5 / 1.3 / 1.2 |
| Fuse.js 7.5.0 | 100% of 12 | 907 / 3,410 / 1,574 |

**Where it loses:** uFuzzy and fuzzysort answer sooner. In WebKitGTK, 4 of 70 pattern searches are slower than the browser's own engine by over 3 ms, up to 14 ms.
