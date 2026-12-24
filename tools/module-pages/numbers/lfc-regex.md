**Measured in Firefox 158.0, Chromium 156.0.8078.79 and WebKitGTK 2.54.5, one browser at a time, on a 4-core cloud machine, 2026.12.24.** Times are the middle of the searches, in ms (Firefox / Chromium / WebKitGTK; lower is better).

81,947 airport names, 200 searches with 1 or 2 typos. fzi got 100 of the searches and Fuse.js 12, because of its speed; LFC-regex also got all of those 12 right.

<!-- title: lfc-regex puts the right name first 99% of the time -->
| tool | right name first | time |
|---|---:|---:|
| lfc-regex | 99% | 2.4 / 2.6 / 2.4 |
| uFuzzy 1.0.19 | 60% | 5.9 / 6.2 / 8.6 |
| fzi 1.5.0 | 16% | 12 / 13 / 12 |
| fuzzysort 4.1.0 | 6% | 0.9 / 1.2 / 0.8 |
| Fuse.js 7.5.0 | 100% of 12 | 2,362 / 825 / 1,176 |

**Where it loses:** fuzzysort answers sooner, and uFuzzy's slowest single search is quicker (16 to 20 ms against 26 to 39). In WebKitGTK, 3 of 70 pattern searches were slower than the browser's own engine by over 3 ms.
