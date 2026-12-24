**Measured in Firefox 158.0, Chromium 156.0.8078.79 and WebKitGTK 2.54.5, one browser at a time, on a 4-core cloud machine, 2026.12.24.** Times are the middle of the searches, in ms (Firefox / Chromium / WebKitGTK; lower is better).

81,947 airport names, 200 searches with 1 or 2 typos. fzi got 100 of the searches and Fuse.js 12, because of its speed; LFC-regex also got all of those 12 right.

<!-- title: lfc-regex puts the right name first 99% of the time -->
| tool | right name first | time |
|---|---:|---:|
| lfc-regex | 99% | 2.2 / 2.2 / 2.2 |
| uFuzzy 1.0.19 | 60% | 6.6 / 6.4 / 8.4 |
| fzi 1.5.0 | 16% | 12 / 13 / 12 |
| fuzzysort 4.1.0 | 6% | 0.9 / 1.2 / 0.8 |
| Fuse.js 7.5.0 | 100% of 12 | 2,362 / 825 / 1,176 |

3,000 real misspellings by school pupils and students, out of 82,833 words. This list was never used while building. SymSpell was given word counts, and Fuse.js got the first 300.

<!-- title: lfc-regex guesses the right word first more often than the others -->
| tool | right word first |
|---|---:|
| lfc-regex, told which words are common | 47% |
| lfc-regex | 42% |
| SymSpell | 38% |
| Fuse.js 7.5.0 | 32% |
| uFuzzy 1.0.19 | 16% |

**Where it loses:** fuzzysort answers sooner, and so does SymSpell, about twice as quick on words. In WebKitGTK, 2 of 70 pattern searches were slower than the browser's own engine by over 3 ms.
