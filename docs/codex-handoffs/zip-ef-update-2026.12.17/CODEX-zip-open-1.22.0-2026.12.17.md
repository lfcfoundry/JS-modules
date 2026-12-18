Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX notes: zip-open 1.22.0 (2026-12-17)

Requested by the owner: "make the zip do the gzip stuff memory compression has" and "update the zip one with the latest improvements we have in the apps".

## What changed
- `gunzip(bytes, opts)`, `isGz(u8)`; `expand`/`expandBlob` open `.gz` files and `.gz` entries; a zip inside a `.gz` opens; `.tar` inside is noted.
  Rules from memory-compression 4.2.3 (PR 1039): every member, FHCRC checked, reserved flags refused, per-member CRC and ISIZE, maxSize counted on real output, trailing non-member bytes ignored.
- wasm/inflate.c: new export `inflateUsed()` (input bytes used by the deflate data). The gzip file is copied into wasm memory once; members unpack into one output area.
- From the LFCP Workbench (app/worker.js zipEntryStream): entries over 4 MB read from a File are wrapped as a gzip member, so the browser's DecompressionStream checks CRC and size; on failure the entry is read again the old way so results and reasons match 1.21.1 exactly.
- `entryStream(blob, entry, opts)`: one entry as a ReadableStream (stored entries are wrapped in stored deflate blocks so the same check applies).

## Tried and not used
- The browser's own gzip reader first: WebKitGTK 2.54.5 713 vs 357 ms; on joined members 517-624 vs 377-450 ms (it fails after the first member). Kept behind `_gzNative(true)` for timing only.

## Apps that could switch
- Netflow Map `src/unpack.js` (zip-open was cut from it on 10.16 and it never switched back).
- LFCP Workbench `app/worker.js` `unzipFile`/`gunzipFile`: `entryStream` and `gunzip` now cover what it does; its .gz path uses the browser's gzip reader, which refuses joined members and is 1.9x slower in WebKitGTK.

Numbers: modules/zip-open/CHANGELOG-DEV.md. Harness and raw results: /mnt/project-files/js-modules-research/zip-ef-update-2026.12.17/.
