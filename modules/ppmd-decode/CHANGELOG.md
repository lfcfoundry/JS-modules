# ppmd-decode changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.7.1 · API 1 · 2026-12-24
- Documentation: checked against the decoder in 7-Zip 26.06, nothing to change.

## 1.7.0 · API 1 · 2026-11-08
- New optional ppmd7Decode.warm({ order, memSize }) makes the first plain-JavaScript decode about 0.6 to 0.75 times as long.

## 1.6.1 · API 1 · 2026-11-08
- First decode a little faster in Chromium; same output.

## 1.6.0 · API 1 · 2026-11-07
- A second decode in the same page is 1.2 to 1.7 times faster; the last model, up to 16 MB, is kept for the next call.

## 1.5.1 · API 1 · 2026-11-07
- The plain JavaScript decoder is faster on its first file.

## 1.5.0 · API 1 · 2026-11-06
- New ppmd7DecodeWasm.async: decode without freezing the page

## 1.4.0 · API 1 · 2026-11-06
- WebAssembly decoding is 8 to 29% faster.

## 1.3.1 · API 1 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 1.3.0 · API 1 · 2026-10-18
- The wasm now compiles in the background when the file loads (ready() and module() added); the compile it saves is about 1 ms. Same bytes out.

## 1.2.0 · API 1 · 2026-10-18
- The default file is now ppmd-decode-with-wasm.js: ppmd7Decode tries WebAssembly first and uses the JavaScript decoder by itself when it cannot. About 1.4 to 1.8 times faster to open a page in the four test browsers.

## 1.1.0 · API 1 · 2026-10-17
- New optional WebAssembly version of the decoder, about twice as fast to open a page and with no warm-up. Same results.

## 1.0.0 · API 1 · 2026-10-16
- First labeled version. Nothing in the code changed.

## Before version labels

- 2026-10-15: New module: a PPMd (7-Zip's PPMd7) decoder in one ES5 function, checked byte for byte against the C reference encoder.
- 2026-10-16: Measured the cold start (about 20 ms extra on a 30 KB stream, none visible on a large page); no warm-up was added.
