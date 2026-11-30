# zstd-kit changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.1.0 · API 1 · 2026-11-30
- New `decompressInto(frame, size, dst)`: decompresses into a buffer you give, so readers can reuse one buffer for many frames (used by the LFCP format 2 reader).

## 1.0.1 · API 1 · 2026-11-22
- The encoder's setting search is smaller and quicker to run.

## 1.0.0 · API 1 · 2026-11-14
- First release: Zstandard compress and decompress, XXH64 and CRC-32 from one WebAssembly build, split out of lfc-pack with its own tests and credits; a decode-only file too.
