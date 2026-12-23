# table-compare developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.1.0 · API 0 · 2026-12-23

### Quick
New module table-compare 0.1.0, requested by the owner.

### Deep
New module table-compare 0.1.0, requested by the owner. Row fingerprints (88 bits) of both files in up to 4 helpers, matched in parts; ID column found by itself, look-alike pairing without one. ms, first / next compare, Chromium 156, Firefox 158, WebKitGTK 2.54.5, middle of 3: taxi 465 / 370, 578 / 523, 817 / 475 against DuckDB-Wasm 2.0.1 1,055 / 714, 1,172 / 1,008, 1,982 / 1,752. Slower than DuckDB with about half the rows changed (Chromium 1,258 against 811, next). 300 random awkward tables in Node and 200 per browser against a separate slow checker, 0 wrong. Helpers are reused between compares: Chromium ran out of WebAssembly room after about 130 sets of new ones.
