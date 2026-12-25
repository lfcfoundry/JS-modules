# gpu-blur changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.5.1 · API 1 · 2026-12-24
- Blurring a very large picture no longer fails when it runs without helpers.

## 1.5.0 · API 1 · 2026-11-26
- The helpers route starts one helper per real core by default (shared core-plan rule), at most 16; the threads route leaves one core free.

## 1.4.2 · API 1 · 2026-11-07
- Small drawn pictures pick the faster way on a phone, and Firefox keeps big drawn results in memory

## 1.4.1 · API 1 · 2026-11-07
- Auto uses the helpers for big bytes-out pictures: cloud 2048 x 2048 first call 80 to 61 ms in Chromium

## 1.4.0 · API 1 · 2026-11-06
- New out: 'bitmap' hands the browser a finished bitmap: Firefox laptop 2048 x 2048 27 ms against 50 ms drawn

## 1.3.6 · API 1 · 2026-11-06
- Small and mid-size drawn pictures pick the faster way: Chrome laptop 960 x 540 9.8 to 4.8 ms

## 1.3.5 · API 1 · 2026-11-06
- Wide blurs (radius 24 and up) on the card way finish sooner: Firefox laptop 1080p drawn canvas, radius 24 23 to 21 ms, radius 50 31 to 22 ms. Same picture byte for byte.

## 1.3.4 · API 1 · 2026-11-06
- Big pictures blur on the card way on a laptop: Firefox 1080p 38 to 17 ms, 4K 174 to 65 ms. Small ones stay on WebAssembly.

## 1.3.3 · API 1 · 2026-11-06
- Fixed: on a phone, small pictures (480 x 270) went to the card although WebAssembly was faster (10.9 against 12.7 ms). Small ones now use the card only when the start-up probe found it strictly faster.

## 1.3.2 · API 1 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 1.3.1 · API 1 · 2026-10-31
- Fixed: two blurs on the helpers at once no longer close the helpers under the longer one (it used to drop back to the slower one-thread route).

## 1.3.0 · API 1 · 2026-10-31
- New: opts.into takes your own pixel array for out 'pixels', so blurring every frame makes no new memory; 1.1 to 1.7x faster with the helpers.

## 1.2.3 · API 1 · 2026-10-31
- The helpers route is up to 1.34x faster on repeat blurs.

## 1.2.2 · API 1 · 2026-10-30
- Fixed: blurring a canvas bigger than about 0.5 megapixel no longer leaves the top of the result blank.

## 1.2.1 · API 1 · 2026-10-30
- The opt-in helpers route now uses every core by default, about 10% faster on most picture sizes, same picture.

## 1.2.0 · API 1 · 2026-10-30
- New opt-in threads route for web pages served with the isolation headers: big pictures blur on several cores sharing one memory, often a little faster than the helpers route, with the same picture.

## 1.1.0 · API 1 · 2026-10-30
- New opt-in helpers route: big pictures blur on several cores at once, about 0.5 to 0.85x the time in Chromium and Firefox, with the same picture.

## 1.0.1 · API 1 · 2026-10-30
- Blurring in WebAssembly is about a third faster (0.60 to 0.80x the time) with exactly the same picture (Chromium, Firefox and WebKitGTK).

## 1.0.0 · API 1 · 2026-10-23
- New: GpuBlur, a picture blur that uses WebGL 2 where the device is fast at it, then WebAssembly, then plain JavaScript. All three give the same picture, and big jobs run in short slices.
