# gif-writer changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.7.3 · API 1 · 2026-12-31
- A GIF keeps its full length: 90 pictures of 33 ms now last 2.97 seconds, not 2.7.

## 1.7.2 · API 1 · 2026-12-31
- Finishing a big GIF now uses much less memory and time. Same files, byte for byte.

## 1.7.1 · API 1 · 2026-12-25
- Fixed: "1,500 KB" now means 1.5 MB, and a file size needs a unit such as KB or MB.

## 1.7.0 · API 1 · 2026-12-25
- New: ask for a file size, such as 6 MB, and the GIF is made to fit it. Nothing changes if you do not ask.

## 1.6.4 · API 1 · 2026-11-06
- Making repeat GIFs is a little faster again: the color search now reuses the same working memory as the writer, about 5 to 10% less time per GIF after the first. Same files.

## 1.6.3 · API 1 · 2026-11-06
- Making a second or later GIF on the same page is faster: 0.33 to 0.8 of the old time, most of all in WebKit on pages holding a lot of data. The first GIF and the file bytes are unchanged.

## 1.6.2 · API 1 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 1.6.1 · API 1 · 2026-10-30
- Picture effects (blur, sharpen, glow, color grade) run faster: 0.67 to 0.92x the time, with exactly the same pictures.

## 1.6.0 · API 1 · 2026-10-30
- Optional thorough palette: counts every pixel for slightly smaller files.

## 1.5.1 · API 1 · 2026-10-27
- A frame delay above 655,350 ms is capped instead of wrapping in the GIF's 16-bit field.

## 1.5.0 · API 1 · 2026-10-25
- Optional picture filters, animation timing, a worker and a size tolerance, cut from Netflow Map.

## 1.4.0 · API 1 · 2026-10-24
- Faster palette search on big inputs (3x fewer pixels looked at above 100,000 pixels, from 143-152 ms to about 55 ms for 8 pictures of 160x160). A GIF made from such pictures is not byte-identical to one from 1.3.0.

## 1.3.0 · API 1 · 2026-10-22
- The WebAssembly program now starts compiling in the background when the file loads; adds wasmReady() and wasmModule().

## 1.2.0 · API 1 · 2026-10-18
- Pictures are written 1.1 to 2.3 times faster and palettes up to 1.7 times faster with WebAssembly, same colors and bytes. Flat-picture palettes are up to 11% slower in the two WebKit browsers. The fast path needs 'wasm-unsafe-eval'.

## 1.1.0 · API 1 · 2026-10-17
- Busy, photo-like animations now make their GIF about 1.3 to 3 times faster to prepare in the four test browsers, and the pictures are written faster too.

## 1.0.0 · API 1 · 2026-10-17
- New module: turns pictures drawn on a canvas into an animated GIF in the browser or in Node, with no libraries. Colors stay steady from picture to picture and only the changed part of each picture is written, so files stay small.
