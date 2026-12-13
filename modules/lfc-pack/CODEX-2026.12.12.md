# CODEX notes: lfc-pack 1.8.5 (Dec 11-12, 2026)

Requested by the owner. For a reviewer working only from this repository.

- What changed: format 2 `readRows()` keeps, per open file, what it unpacked (number pages, text pages as bytes plus an offsets list, word lists, code pages, whole columns that cannot be cut, link columns read whole once, template rows, patch lists). Least recently used goes first past 64 MB per file; the last 4 files keep a cache. A caller without a handle gets one kept per file bytes, checked against the file's last 24 bytes each call. `LfcPack.clearCache()` also drops it. Source: src/v2/core.js (rcOpen, rcGet, rcPut, readRows, linkState, wordBlock); test: test/v2/readcache.test.js.
- Files: unchanged (byte-identical to 1.8.4).
- Build: built with modules/memory-compression/src as of 4.1.0 (commit before da14fb6), the same code 1.8.4 embeds, because the 4.2.0 source breaks lfc-pack's build (fixed in memory-compression 4.2.1, PR 1036).
- Please review: the cache key for whole-column reads includes the patch state; link sources are read unpatched; the 24-byte tail check is the only guard against a caller changing file bytes in place.
- Known miss: 10 runs of 1,000 rows from taxi linked columns, hyparquet 1.35.1 is level or quicker, because a link column is read whole on first use.
