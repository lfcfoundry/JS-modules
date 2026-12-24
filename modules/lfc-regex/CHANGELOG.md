# lfc-regex changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.2.0 · API 0 · 2026-12-24
- Searching a list with typos takes about a tenth of the time (2 to 3 ms in 82,000 names), and searching text needs about a third of the memory.

## 0.1.0 · API 0 · 2026-12-24
- New: finds text by pattern or close spelling without freezing the page. With typos in 82,000 airport names, the right one comes first 98% of the time; the next best full test got 60%.
