# lfc-regex developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-24

### Quick
First version.

### Deep
First version. Random patterns and official JavaScript tests in 3 browsers. Airport names with 1 or 2 typos, right name first: 98% (uFuzzy 60%). 70 pattern searches against each browser's own engine: quicker 27 / 49 / 23, slower by over 3 ms 0 / 0 / 4 (Chromium / Firefox / WebKitGTK). Raw numbers: /mnt/project-files/lfc-regex/
