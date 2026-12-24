# sprite-baker changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## Unreleased

- Documentation: how long one picture holds the page, by size, in the current test browsers. No code change.

## 1.11.0 · API 1 · 2026-11-07
- Opt-in release() frees the wasm engine's 16 MB of memory between bakes

## 1.10.0 · API 1 · 2026-11-06
- Faster fast: true: one shade a pixel inside a bake (a 12-frame roll 0.47x to 0.58x of the default time); the default fill tests only the columns a triangle can cover (same pixels).

## 1.9.0 · API 1 · 2026-11-06
- New option fast: true uses cheaper shading in the plain JavaScript fill (a short series for the normal length, the highlight skipped where it adds under a third of a level, a table for the rim-light power).

## 1.8.0 · API 1 · 2026-11-06
- New option edge: true fills each pixel once and fills again with ss by ss samples only the pixels on an edge.

## 1.7.2 · API 1 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 1.7.1 · API 1 · 2026-10-24
- With the WebAssembly add-on loaded, outlines are drawn in WebAssembly: about 1.6 to 1.9 times as fast per call (0.3 to 2 ms down to 0.15 to 1.1 ms), with the very same pixels. Without it nothing changes.

## 1.7.0 · API 1 · 2026-10-18
- The wasm now compiles in the background when the file loads (ready() and module() added); the compile it saves is about 1 ms. Same pictures.

## 1.6.1 · API 1 · 2026-10-18
- Fix: the WebAssembly add-on drew drawMesh(..., null) with the wrong back-face cut (about 79 pixels per picture went missing in one game); now identical to the plain code.

## 1.6.0 · API 1 · 2026-10-18
- New optional add-on sprite-baker-wasm.js fills triangles in WebAssembly with the very same pixels: baking is about 1.1 to 1.4 times faster in Chromium and Firefox, mixed in WebKit browsers. Plain JavaScript is the fallback.

## 1.5.0 · API 1 · 2026-10-17
- New trimming tool writes a smaller copy without the parts a game does not use. The full file draws the same pixels as before.

## 1.4.0 · API 1 · 2026-10-17
- Can now draw Fancy Banana's pictures: textures, two more numbers per point, and a pose function. Existing code works as before.

## 1.3.0 · API 1 · 2026-10-17
- Faster, with the same pictures: baking a rolling animation is 1.1 to 1.6 times faster in Chromium 155, Firefox 158 and WebKitGTK 2.52.6.

## 1.2.0 · API 1 · 2026-10-15
- First labeled version. Nothing in the code changed.

## Before version labels

- Early October 2026: First version: a tiny software 3D rasterizer that bakes toon-shaded shapes into 2D sprites.
- 2026-10-15: A triangle with a NaN height is skipped instead of corrupting later triangles; a size limit (`maxPixels`, default 4,194,304) stops a huge bake.
