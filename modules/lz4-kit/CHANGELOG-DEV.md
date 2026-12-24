# lz4-kit developer changelog

## 1.2.0 · API 1 · 2026-12-24

### Quick
Optional maxSize on decompress.

### Deep
Optional maxSize on decompress. 1,341 checks pass.

## 1.1.4 · API 1 · 2026-12-24

### Quick
Research fixes of 2026.12.24, group A.

### Deep
Research fixes of 2026.12.24, group A. Issue 1061. 1,338 checks.

## 1.1.3 · API 1 · 2026-11-26

### Quick
unframe without a size: the room is now the content size recorded in the frame header (trusted only up to the input length x 256 + 64 KiB, the most LZ4 can expand), instead of a guess of 8x the input that made frames shrinking more than 8x…

### Deep
unframe without a size: the room is now the content size recorded in the frame header (trusted only up to the input length x 256 + 64 KiB, the most LZ4 can expand), instead of a guess of 8x the input that made frames shrinking more than 8x decode twice. Real 4 MiB slices, frame decode 1.1.3 / 1.1.2 ms (2 runs): SBA Chromium 156 3.5-3.6 / 5.8-7.4, Firefox 158 3-4 / 6, WebKitGTK 2.52.6 4 / 5; FHIR training Chromium 4.5 / 4.9-6.4, Firefox 3-4 / 5-6, WebKitGTK 2 / 4. Tests: 1,335 (new: frames shrinking 3,000x and 700x at levels 0 and 9; a header claiming 2 GB throws damaged without taking that memory).

## 1.1.2 · API 1 · 2026-11-21

### Quick
Default-speed frames of 64 KiB and more use the kit's own compressor: 23 to 26% faster and 12% smaller on 4 MiB of logs, nothing slower.

### Deep
Asked for by the orchestrater after 1.1.1: give frames the same compressor. Lz4Kit.compress at level 0 on 64 KiB and more now writes the frame in wasm/lz4-glue.c: independent blocks of up to 4 MiB, each through the kit's own block compressor from 1.1.1 (hard data still goes to LZ4_compress_fast inside it), a block that does not shrink is stored as it is, content size and XXH32 content checksum as before. LZ4F wrote linked 64 KiB blocks. Frames under 64 KiB and levels 1 to 12 still go through LZ4F and give the same bytes as 1.1.1. frame_bound grew so each block has the room the compressor needs. Paired on one page, 1.1.1 and 1.1.2 taking turns, order swapped every round, 24 rounds on each of 2 pages (1 page in WebKitGTK), whole call with the copy in and a view out, median ms new / old: 4 MiB of logs Chromium 156.0.8078.79 6.40 / 8.47 (26% faster, quartiles of the paired ratio 0.713 to 0.787), Firefox 158.0 6.35 / about 8.3 (23%), WebKitGTK 2.52.6 6.25 / 8.50 (24%); frame 722,000 bytes against 821,391. 64 calls of 64 KiB: 13%, 10% and 15% faster. Other files in Chromium (new/old time): number CSV 0.95, machine code 0.94, store CSV 0.81, random bytes 0.65; Firefox number CSV 0.93, machine code 0.92; WebKitGTK 0.86 and 0.87. Nothing slower. Reading the new frames back is 5 to 14% faster. The public tester page passes its 64 checks in Chromium 156 with wasm-lz4 2.0.0 reading the new frames (847,281 bytes on its logs against 955,395). 65 new checks (1,332 in all): LZ4F and the independent parser read frames at 9 sizes around 64 KiB, 4 MiB and 9 MiB, stored blocks, mixed data, joined frames, same bytes whatever was packed before, a wrong checksum throws. wasm 98,236 to 98,819 bytes. Not measured: phone, owner laptop.

## 1.1.1 · API 1 · 2026-11-20

### Quick
Own fast block compressor for data that packs well: 20 to 22% faster and 6 to 12% smaller on logs, JSON and CSV; hard data and small calls unchanged.

### Deep
Requested by the owner: clearly beat gorhill/lz4-wasm on compress in Chromium (1.1.0 was level with it, 6.8 against 6.7 ms). New in wasm/lz4-glue.c: the kit's own fast block compressor, used by compressBlock at level 0 with acceleration 1 on inputs of 64 KiB and more. It hashes 6 bytes into a 65,536-entry table (LZ4_compress_fast: 4 bytes, 4,096 entries), so on data that packs well it finds longer matches and writes fewer sequences. The input is worked through in pieces (4, 8, 16, then 32 KiB); a first piece that packs above 60%, or two 32 KiB pieces in a row above 34%, hand everything after the last match to LZ4_compress_fast, which continues in the same block, so data that packs poorly keeps its old speed and size. Table entries are positions counted from a base that moves past 64 KiB after every call, so nothing is cleared per call and the output depends on the input alone. LZ4 1.11.1 itself is compiled unchanged; the wasm grew from 96,617 to 98,236 bytes. Measured on one page with the old build, the new build and gorhill/lz4-wasm (master) taking turns, order swapped every round, 30 rounds on each of 2 pages (1 page in WebKitGTK), 4 MiB of the bench generator's log lines, whole call with the copy in and a view out. Median ms, new / old / gorhill: Chromium 156.0.8078.79 5.46 / 6.88 / 7.26 (new is 24.5% faster than gorhill, quartiles of the paired ratio 0.716 to 0.775; old was 5% faster); Firefox 158.0 5.50 / 6.93 / 9.46 (42% faster than gorhill); WebKitGTK 2.52.6 5.20 / 6.80 / 7.60 (32% faster). Block size 721,973 bytes against 820,633 before and 841,663 for gorhill. 64 calls of 64 KiB: 5.30 / 6.02 / 8.18 in Chromium, 5.35 / 6.03 / 12.70 in Firefox, 5.20 / 6.00 / 8.60 in WebKitGTK. 1024 calls of 4 KiB: unchanged (5.67 against 5.70 in Chromium). Reading the new blocks back is 7 to 14% faster than reading the old ones (1.11 against 1.27 ms in Chromium, 1.26 against 1.38 in Firefox, 1.07 against 1.27 in WebKitGTK), because there are fewer sequences. Ten other files of 0.6 to 4 MiB in Chromium 156 (new time / old time, new size / old size): store CSV 0.87 / 0.943, map JSON 0.87 / 0.940, C source 1.00 / 1.002, HTML game 1.00 / 1.001, Markdown 1.02 / 1.002, machine code 1.00 / 1.000, number CSV 1.00 / 1.000, doubles 1.01 / 0.999, base64 JSON 1.02 / 1.000, random bytes unchanged; nothing is slower beyond the 2% noise of the run. Tried and dropped: a 64-bit build of LZ4 itself (no gain on logs, 9% larger on number CSV), a second small-table mode inside the new compressor (8 to 13% slower than LZ4 on hard data), handing over with LZ4_compress_fast_continue and the bytes before as history (5 to 8% slower than plain LZ4_compress_fast), 5, 7 and 8-byte hashes and 16,384 and 131,072-entry tables (slower or larger). gorhill's own method (65,536-entry table, every position hashed, byte-by-byte compare; read from its WAT source) is where the larger table idea comes from. 325 new checks (1,267 in all): both decoders and the end-of-block rules on logs, random, text, pattern and zeros at 8 sizes around 64 KiB and up, easy and hard data in every order, 120 inputs built from random pieces, the same bytes whatever was packed before, and the same bytes after more than 4 GB of input in one page. Not measured: phone, owner laptop, frames (unchanged code).

## 1.1.0 · API 1 · 2026-11-20

### Quick
Zero-copy view option and a laptop tester page.

### Deep
Owner asked to beat the wasm LZ4 rivals on speed (not size) and to test on a laptop. Profile (Node, Chromium 156): the compress call itself is about 7.3 ms of a 4 MiB block call; the copy in is 0.4 ms and the copy out of the result 0.5 to 2.5 ms (a fresh 4 MiB buffer costs page faults). Compiler flags did nothing: -O3 and -msimd128 against -O2 are inside the noise (7.1 to 7.5 ms compress), so the wasm build is unchanged. gorhill/lz4-wasm and lz4-wasm return views into their own memory, which is where the copy gap came from. New option `{ view: true }` (card "Add view option", 2026-11-20): the default copy path is untouched, so bytes and behavior stay the same; API number stays 1 because older callers are not affected. 8 new tests (942 in all): same bytes as the copy, the default stays a private copy and is not changed by later calls, empty or false options give the copy, damaged input still throws.
Measured with the tester page (medians of 3 pages, batches of 60 ms or more, 4 MiB logs): see the README. View compress 5.8 to 6.9 ms against gorhill 6.7 to 8.9, lz4-wasm 8.6 to 9.9; view decompress 1.5 to 1.7 against 3.4 to 4.2 (gorhill), 3.0 to 4.4 (wasm-lz4). Default copy: compress 7.2 to 7.3, decompress 2.1 to 3.8. Small calls (1024 x 4 KiB) widen the compress gap: 5.4 to 5.9 ms (view) against gorhill 11.8 to 21.7. Size work was dropped by the owner: LZ4 is expected to be bigger than gzip. The numbers page is now two charts (compress, decompress) in place of five.
Tester: loads the four other libraries from jsDelivr at pinned versions (gorhill/lz4-wasm has no release, so master, with a SHA-256 of each file in the results); swaps one bundler-only import line in lz4-wasm's published file; patches `fetch` for gorhill's same-origin request; passes in Chromium 156, Firefox 158 and WebKitGTK 2.52.6 with 64 checks each, and with the real CDN in Chromium. Rival code is not in this repository.
Not measured: phone, owner laptop.

## 1.0.0 · API 1 · 2026-11-19

### Quick
First release: LZ4 blocks and .lz4 frames in WebAssembly built from the fixed LZ4 1.11.1 release.

### Deep
New module on the owner's request (card "Fixed LZ4 build, ready to use", 2026-11-19; name lz4-kit chosen under the names rule, matching zstd-kit). Built from the LZ4 1.11.1 release tarball (SHA-256 checked in wasm/build.sh). The tarball's NEWS file for 1.11.1 says: `LZ4_resetStreamHC()` could write out of bounds at levels >= 10, on a state containing garbage (since v1.11.0). Checked here: this repo's other modules do not use liblz4 (lfc-pack embeds Zstandard; memory-compression has its own LZ4-style coder), so nothing in JS-modules was affected; lz4-kit is for people who want the fixed library in a page.
Layout follows zstd-kit: wasm/lz4-glue.c (allocator and exports, plus a compress_hc_stream export that runs the 1.11.0 bug's call on a dirty state), wasm/stubs, wasm/build.sh, src/head.js + src/api.js joined by build.py into lz4-kit.js (wasm embedded as base64). No change to the LZ4 sources.
Tests (test/run.js, 934 checks, about 4 s): round trips for blocks and frames at 9 sizes, 3 data kinds and levels 0 to 12; an independent decoder written from the format spec (block decoder, frame parser, XXH32 content checksum); levels 9 to 12 on a stream state filled with different bytes must give the same output; concatenated frames; every error path.
Measured (cloud, Chromium 156, Firefox 158, WebKitGTK 2.52.6): see the README table. Rivals (owner's install card, scratch folder only): lz4js 0.2.0 is 1.2 to 1.7 times slower to compress and 2.6 to 3.1 times slower to decompress; lz4-wasm 0.9.2 is a tie within noise (its own block format, no levels). gorhill/lz4-wasm (master, 2026-11-19) wasm flavor is a tie to slightly faster than the kit's block calls (the kit copies its output); its JS flavor is 1.4 to 2 times slower; wasm-lz4 2.0.0 (decompress only) ties the kit's frame decompress. Not measured: phone, owner laptop.

Measured (private changelog numbers): First release. New module on the owner's request (card, 2026-11-19). LZ4 1.11.1 compiled unchanged (SHA-256 checked); 934 checks including an independent decoder and the 1.11.0 dirty-state case at levels 9 to 12. 4 MB log lines, fresh page, median of 3, Chromium 156 / Firefox 158 / WebKitGTK 2.52.6: fast compress 11.6 / 10.9 / 13 ms against browser gzip 41.8 / 39.3 / 51; decompress 4.8 / 5.4 / 6 against 8.5 / 10.4 / 14; fast frame 955,395 bytes against gzip 511,510 to 549,465. Not measured: rival LZ4 libraries (install card pending), phone, laptop.
