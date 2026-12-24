# lfc-regex developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.2.0 · API 0 · 2026-12-24

### Quick
Same API, same answers. List.find is about 10 times quicker, tables start small, text loads sooner.

### Details
List.find compares 16 words side by side: 25 / 36 / 26 ms to 2.4 / 2.6 / 2.4 (Firefox / Chromium / WebKitGTK), uFuzzy 5.9 / 6.2 / 8.6. Engine memory after a 4 MB text 17.6 to 6.0 MB, with 30 patterns 53.1 to 11.7 MB. Lines holding two words in WebKitGTK: worst gap to the browser's own engine 14.1 to 5.4 ms.

### Deep
Typo search with bit masks in 16 lanes, sorted by length; candidates in typed arrays. Text with letters beyond ASCII is fetched with the browser's js-string functions in Chromium and WebKitGTK (take.wat). Stretches that keep the search in one state are passed 16 bytes at a time; patterns that start with ^ in m mode take the line start. Tables start at 128 and 64 KB and grow when they fill. 56 searches old against new on the same page: Firefox none over 5% slower. 70 searches against each browser's own engine: quicker 48 / 29 / 19, slower by over 3 ms 0 / 0 / 3, wrong answers 0. Official tests 2,200: 2,161 of the browser's 2,162 / 2,162 of 2,163 / 2,185 against 2,182. Random patterns 80,000 and long-line patterns 9,982, none wrong. Raw numbers: /mnt/project-files/lfc-regex/runs-0.2.0/

## 0.1.0 · API 0 · 2026-12-24

### Quick
First version.

### Deep
First version. Random patterns and official JavaScript tests in 3 browsers. Airport names with 1 or 2 typos, right name first: 98% (uFuzzy 60%). 70 pattern searches against each browser's own engine: quicker 27 / 49 / 23, slower by over 3 ms 0 / 0 / 4 (Chromium / Firefox / WebKitGTK). Raw numbers: /mnt/project-files/lfc-regex/
