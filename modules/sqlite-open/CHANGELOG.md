# sqlite-open changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.1.5 · API 0 · 2026-12-24
- Fixes wrong default values in text columns added to a table later.

## 0.1.4 · API 0 · 2026-12-24
- Fixes mixed-up rows when tables are read at the same time, and lost numbers in a column whose first words come far down.

## 0.1.3 · API 0 · 2026-12-23
- Fixed: a column named "__proto__" was left out of the rows from toRows().

## 0.1.2 · API 0 · 2026-12-23
- When a helper has no memory to start, the page reads its part instead of stopping with an error.

## 0.1.1 · API 0 · 2026-12-23
- Faster: big tables are read 6 to 13% sooner. Small and middle-size tables are level.

## 0.1.0 · API 0 · 2026-12-23
- New: reads the tables of an SQLite file into columns, no SQLite engine needed. 1 million rows in 0.6 to 0.7 seconds, 3.1 to 3.7 times faster than sql.js in the three test browsers.
