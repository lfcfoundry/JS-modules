# zstd-kit developer changelog

## 1.2.0 · API 1 · 2026-12-24

### Quick
Zstandard 1.5.7 to 1.6.0: same packed bytes on 5 files at levels 3 and 19, same speed, old frames open.

### Deep
Zstandard 1.5.7 to 1.6.0: same packed bytes on 5 files at levels 3 and 19, same speed, old frames open. Decoder 58,465 to 59,151 bytes, full 376,461 to 377,907. A claimed size the packed bytes cannot hold is refused before memory is taken; optional maxSize.

## 1.1.1 · API 1 · 2026-12-17

### Quick
Tuner samples 64 KB of text of 2 MB or more (was 32 KB): cricket 4 MB 10-15% faster, that file 0.47% bigger; other cases same bytes.

### Deep
Requested by the owner. From an outside code review lead (tuner cap). zstd-core.js: sample 64 KB when the input is 2 MB or more, else 32 KB as before. Level 3 compress of NDJSON text, 5 race tables + held-out SEC and grants, 1 MB and 4 MB, two copies of each build, rounds 2-10 of 10: cricket 4 MB vs 1.1.0 -15% Chromium 156, -15% Firefox 158, -10% WebKitGTK 2.54.5 (no DMA-BUF); 3-5% faster than 1.0.0. Other 13 cases -7.4% to +3.1% (same build twice up to 10%), byte-identical. Cricket 4 MB file +0.47% vs 1.1.0, -2.44% vs 1.0.0. Tried and dropped: drop the mm7 candidate (cricket unchanged, taxi +3.7% size), 64 KB at all sizes (1 MB cases +5-10%), hashLog 16/18.

## 1.1.0 · API 1 · 2026-11-30

### Quick
Adds decompressInto(frame, size, dst). Additive; old code unchanged.

### Details
decompressInto(frame, size, dst): dst must be a Uint8Array of exactly size bytes; returns dst. Used by lfc-pack 1.0.0 format 2 reads (read arena, no garbage per piece).

### Deep
Adds decompressInto(frame, size, dst), which writes the original bytes into a buffer the caller keeps (dst must be exactly size bytes). Additive: nothing else changed. Used by the lfc-pack 1.0.0 format 2 reader so one reused buffer serves every piece of a read. Speed is measured as part of lfc-pack 1.0.0 (fast gate, 3 browsers, 2026-11-30).

## 1.0.1 · API 1 · 2026-11-22

### Quick
The tuner tries 3 settings on a 32 KB sample instead of more; output stays standard zstd.

### Deep
The encoder's setting search now tries three candidates on a 32 KB sample, so the tuning step costs less. Size note: files come out 0.08 to 0.44 percent larger on the test set. Output is still standard zstd and decodes everywhere. Found in an outside code review (round 3).

## 1.0.0 (2026-11-14)
Split out of lfc-pack (owner picked the name zstd-kit on a card, 2026-11-14, under the standing credits rule). Moved from lfc-pack: wasm/build.sh, zstd-glue.c, zstd-freestanding.h, stubs/, zstd-full.wasm, zstd-dec.wasm and src/zstd.js (now src/zstd-core.js, shared; lfc-pack/build.py reads it and the two wasm files from here, lfc-pack.js differs only in one comment line). New public wrapper src/api.js; build.py writes zstd-kit.js and zstd-kit-dec.js. Tests: 156 checks incl. both directions against Node 22's libzstd. Bench (4 MB logs JSON, 3 fresh pages): decompress warm 7 / 9 / 8 ms (ungoogled Chromium 156 / Firefox 158 / WebKitGTK 2.52.6) vs fzstd 0.1.1 24.5 / 24 / 26 and browser gzip 18.2 / 22 / 20; compress level 3 33.4 / 31 / 52 vs CompressionStream gzip 100.3 / 91 / 94; level-3 frames 5-10% larger than gzip on these logs.
