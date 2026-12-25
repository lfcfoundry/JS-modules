# zstd-kit changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.2.0 · API 1 · 2026-12-24
- Now uses Zstandard 1.6.0.
- Refuses a packed file that claims to unpack to more than it can hold; new optional maxSize on decompress.

## 1.1.1 · API 1 · 2026-12-17
- Text of 2 MB or more now saves faster: the tuner looks at a 64 KB sample instead of 32 KB.

## 1.1.0 · API 1 · 2026-11-30
- New decompressInto(frame, size, dst) unpacks into a buffer you keep, so a reader can reuse one buffer for many frames; lfc-pack 1.0.0's table reader uses it.

## 1.0.1 · API 1 · 2026-11-22
- The encoder's setting search is smaller and quicker to run.

## 1.0.0 · API 1 · 2026-11-14
- First release: Zstandard compress and decompress, XXH64 and CRC-32 from one WebAssembly build, split out of lfc-pack with its own tests and credits; a decode-only file too.
