# netflow-layers changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 1.13.2 · API 1 · 2026-12-25
- Fixed: in top-to-bottom maps, links between items in one row now dip under the row instead of running through the boxes.

## 1.13.1 · API 1 · 2026-12-24
- Fixed: items named like built-in words or the number 0, and characters that made the SVG unreadable.

## 1.13.0 · API 1 · 2026-11-14
- New sift option: fewer link crossings than Graphviz on big maps for about a fifth to a third more layout time (off by default)

## 1.12.3 · API 1 · 2026-11-06
- Fixed: the demo page no longer freezes on a line with a long run of spaces (a pattern took minutes; now 2 ms for a megabyte).

## 1.12.2 · API 1 · 2026-11-06
- Flow pictures: back links use a darker amber (#9a6a00) that reads at 4.5:1 on white.

## 1.12.1 · API 1 · 2026-11-06
- Flow pictures: a back link that spans several rows no longer doubles back over itself.

## 1.12.0 · API 1 · 2026-11-05
- Opt-in highlight: one box and its links keep their colors, the rest fade.

## 1.11.0 · API 1 · 2026-11-05
- Flow charts can take a title, subtitle and source line (opt-in), drawn the same way as in the other chart modules.

## 1.10.1 · API 1 · 2026-11-05
- Labels use one shared font list (Inter, Segoe UI, Roboto, then the system font) in every chart module; pictures stay the same where those fonts match.

## 1.10.0 · API 1 · 2026-11-01
- One call draws a picture: NetflowLayers.toSvg(links) makes and sizes the items from the links.

## 1.9.0 · API 1 · 2026-11-01
- Layouts are 7 to 34% faster with the same picture, and better: true never ends with more line crossings than the usual search.

## 1.8.0 · API 1 · 2026-10-31
- Tidier by default: the lighter crossing search runs until 4 rounds bring no gain (was 2), matching deep: true on every map tested. 1,000 items: 112 ms (was 73) in Chromium 155, 118 (90) Firefox 158, 117 (83) WebKitGTK 2.52.6.

## 1.7.2 · API 1 · 2026-10-31
- Same behavior, lighter in memory: the characters above U+00FF in the code (arrows, an ellipsis, curly quotes) are now written as escapes, so a page that bundles the file can keep its text at 1 byte per character.

## 1.7.1 · API 1 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 1.7.0 · API 1 · 2026-10-31
- Fewer crossings by default (deep: false and rows: 'route' keep the old picture): 3 to 11% fewer than dagre and ELK on random maps; 1,000 items take 77 to 83 ms instead of 11 to 39.

## 1.6.0 · API 1 · 2026-10-31
- New options, all off by default: deep: true untangles links further, rows: 'best' tries both row choices, orderRounds: 0 skips the order search. Deep with 'best' cuts crossings 17 to 37%, below dagre and ELK.

## 1.5.1 · API 1 · 2026-10-27
- maxVertices: 0 is now a real cap (it used to fall back to 90000), and a bad value (NaN, negative, fractional, not a number) throws a clear error; Infinity still means no cap.

## 1.5.0 · API 1 · 2026-10-24
- The row-order search and row placement now run in WebAssembly (8 KB embedded, 'wasm-unsafe-eval' only), 18-48% faster at 100 to 5,000 pages in three browsers; same pictures to the last digit; plain JavaScript stays as the fallback.

## 1.4.0 · API 1 · 2026-10-22
- Same layouts, up to 77% less time (moderate 3000 boxes: 47 to 37 ms in Chromium). The lane option is now called once per stop and must give the same answer each time.

## 1.3.1 · API 1 · 2026-10-22
- Layouts are 1.2 to 2.1 times faster on maps of 2,000 to 20,000 pages in all four test browsers; the drawing is exactly the same. Inner work now runs on flat number lists instead of many small lists.

## 1.3.0 · API 1 · 2026-10-18
- New tight or wide option: wide draws a looser, more tree-like picture that reads better on wide screens. Tight stays the same as before.

## 1.2.0 · API 1 · 2026-10-17
- Advanced entry points for apps that run the layered engine themselves. Nothing changes for other users.

## 1.1.0 · API 1 · 2026-10-17
- New bundling option shares stand-in stops between links that start or end in the same place, which means fewer crossings and less clutter on big maps.

## 1.0.0 · API 1 · 2026-10-17
- New module, cut from Netflow Map's layered engine, which draws story maps top to bottom, left to right, and more. Extra options are all off by default.
