# parquet-open changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## Demo · 2026-12-25
- The demo now pages through a whole file, 200 rows at a time.

## 0.2.0 · API 0 · 2026-12-24
- Now notices damaged files that carry checksums and refuses them; checksums: false reads them anyway.
- Files with checksums open a little slower (up to 10% packed, up to 43% not packed).

## 0.1.3 · API 0 · 2026-12-24
- Fixes mixed-up rows when several files, small ones too, are read at the same time.

## 0.1.2 · API 0 · 2026-12-23
- Fixed: a column named "__proto__" was left out of the rows from toRows().

## 0.1.1 · API 0 · 2026-12-23
- When a helper has no memory to start, the page reads its part instead of stopping with an error.

## 0.1.0 · API 0 · 2026-12-23
- New: reads a Parquet file into columns, no database engine needed. 1.3 to 4.7 times faster than the fastest other reader on six files in the three test browsers.
