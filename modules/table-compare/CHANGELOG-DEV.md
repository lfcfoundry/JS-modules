# table-compare developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.2.0 · API 0 · 2026-12-24

### Quick
open(old, new, { loose: true }) counts other ways of writing a value as the same. Off by default; results without it are unchanged. Such rows are counted in spelled.

### Deep
From the rebuilt Workbench. Rows are first compared as written; only rows left over are read again with small letters, single spaces, dates as 2024-01-02 (1/2/2024 is read month first) and money without $ and commas, so the option costs nothing on files that match. Races of two file pairs of 13 to 53 MB each with 1% of rows changed: old and new version level in Chromium, Firefox and WebKitGTK (Firefox airports repeated 25 times: next compare 70.8 / 72.2 ms). The first build put the new rules in the main loop and Firefox lost up to 9%; they now sit in a separate function. WebAssembly part 13 to 19 KB. Checks: 200 random tables against a separately written slow checker for the option, on top of the 322 before.

## 0.1.1 · API 0 · 2026-12-23

### Quick
Files without an ID column where many rows changed are read once instead of twice. No API change; old code keeps working.

### Deep
A few thousand records from the start of both files now tell which columns change (only when the first 200 records are not found among the other file's first 400), so the files are read once with that ID. Rows known by ID are matched and paired in one step (matchk in tc.c). Row lists are put in order by place instead of by sorting. With over 20,000 changed rows the first cell count covers 2,000 pairs; the rest still arrives through onCells. ms on the half-changed taxi pair, 0.1.0 against 0.1.1 side by side, middle of 3: Chromium 1,656 to 857, Firefox 1,585 to 956, WebKitGTK 1,988 to 1,224. New option for tests: early.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module table-compare 0.1.0, requested by the owner.

### Deep
New module table-compare 0.1.0, requested by the owner. Row fingerprints (88 bits) of both files in up to 4 helpers, matched in parts; ID column found by itself, look-alike pairing without one. ms, first / next compare, Chromium 156, Firefox 158, WebKitGTK 2.54.5, middle of 3: taxi 465 / 370, 578 / 523, 817 / 475 against DuckDB-Wasm 2.0.1 1,055 / 714, 1,172 / 1,008, 1,982 / 1,752. Slower than DuckDB with about half the rows changed (Chromium 1,258 against 811, next). 300 random awkward tables in Node and 200 per browser against a separate slow checker, 0 wrong. Helpers are reused between compares: Chromium ran out of WebAssembly room after about 130 sets of new ones.
