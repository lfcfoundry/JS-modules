# json-open changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.1.6 · API 0 · 2026-12-24
- Fixes refusing a good file that ends near half an emoji.

## 0.1.5 · API 0 · 2026-12-24
- Fixes mixed-up rows when several files are read at the same time.

## 0.1.4 · API 0 · 2026-12-23
- Fixed: a column named "__proto__" was left out of the rows from toRows().

## 0.1.3 · API 0 · 2026-12-23
- When a helper has no memory to start, the page reads its part instead of stopping with an error.

## 0.1.2 · API 0 · 2026-12-23
- Faster: zipped .gz files are read 15 to 45% sooner.

## 0.1.1 · API 0 · 2026-12-23
- Faster: zipped .gz files are read 10 to 29% sooner.
- Fix: in a damaged file, two column names with different broken letters that look the same could lose values.

## 0.1.0 · API 0 · 2026-12-23
- New: reads JSON lines or a list of objects straight into columns, no object per row. 1.1 to 4.4 times faster than JSON.parse in the three test browsers.
