# table-compare changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 0.2.0 · API 0 · 2026-12-24
- New option for messy files: capitals, stray spaces, and date and money styles no longer count as changes when you turn it on.

## 0.1.1 · API 0 · 2026-12-23
- Faster: files where about half the rows changed compare up to twice as fast, now also sooner than DuckDB-Wasm.

## 0.1.0 · API 0 · 2026-12-23
- New: shows which rows and cells changed between two versions of a CSV file. 1.5 to 6.8 times faster than DuckDB-Wasm on four of six file pairs; slower when about half the rows changed.
