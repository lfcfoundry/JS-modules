Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX notes: zip-open 1.23.0 (2026-12-17)

Requested by the owner after 1.22.0 lost inside the LFCP Workbench to the browser's own .gz stream and the rebuild's unzipper ("not good enough"). Rivals now include the browser's built-in reader and the app's own code.

## What changed
- `gunzipStream(src, opts)`: a ReadableStream that hands out bytes while it unpacks. It reads every member and applies the same checks as `gunzip`.
- Chromium and Firefox (1 MB and up): the browser's DecompressionStream runs in a helper thread, fed 1 MB slices. Pieces of 64 KB or more are transferred back, at most 32 MB ahead of the reader, and the helper closes 5 s after the last stream. `entryStream` does the same for deflate entries, wrapped as a gzip member.
- WebKit: our WebAssembly decoder as a stream (it already beat the browser's reader there).
- Joined members or stray bytes: the browser reader's error hands over to our decoder, skipping bytes already sent.
- `gunzip()` takes a File or Blob. New test hooks: `_gzEngine('wasm'|'native'|'off')`, `_wkEngine`, `_offSpawn`.

## Numbers (123 MB taxi, ms Chromium/Firefox/WebKitGTK)
- Parse-like reader: .gz 307/261/470 vs the browser stream 396/394/678. zip 298/255/505 vs the Workbench rebuild 434/438/548.
- Light reader: .gz 287/263/352 vs 270/236/495. That is still a loss in Chromium (6%) and Firefox (11%).

## Ideas not done
- A light-reader fix for Chromium and Firefox .gz.
- A faster joined-member fallback (today it re-unpacks the first member).
- Parallel pieces for 8+ threads (rb/pinf.c).
- A smaller streaming-only build.
