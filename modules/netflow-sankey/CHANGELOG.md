# netflow-sankey changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.17.0 · API 2 · 2026-12-24
- Long names no longer run into each other

## 2.16.1 · API 2 · 2026-12-24
- Fixed: names like toString are accepted, and characters that made the SVG unreadable are handled.

## 2.16.0 · API 2 · 2026-11-26
- Charts above 150 items stop the order search after three restarts in a row that find nothing better: about 2 times faster at 500 links, same picture on the real flows tried. stall: 0 runs every restart.

## 2.15.0 · API 2 · 2026-11-22
- Warms itself while the page is idle, so the first layout no longer pays the start-up cost.

## 2.14.0 · API 2 · 2026-11-15
- Dragging a bar: layout() can resume from the last result (opts.resume), so a move at 10,000 items takes 0.32 (Chromium), 0.22 (Firefox) and 0.28 (WebKitGTK) of the time. Same picture.

## 2.13.0 · API 2 · 2026-11-07
- New warm(): an idle warm-up so the first Sankey draws sooner

## 2.12.0 · API 2 · 2026-11-06
- {topbox} note word, amount on {top}

## 2.11.0 · API 2 · 2026-11-06
- toSvg: amounts and shares beside the names (valueLabel, unit, percentOf), and notes with live numbers and a thin line to what they are about.

## 2.10.1 · API 2 · 2026-11-06
- Fixed: the demo page no longer freezes on a line with a long run of spaces (a pattern took minutes; now 2 ms for a megabyte).

## 2.10.0 · API 2 · 2026-11-05
- Opt-in quick: true skips the extra order-search restarts: small charts lay out faster than d3-sankey and still with fewer crossings.

## 2.9.0 · API 2 · 2026-11-05
- Opt-in Economist frame for the Sankey picture: frame: true (or theme 'editorial') adds the red tag and thin rule, with the source under it.

## 2.8.0 · API 2 · 2026-11-05
- Opt-in highlight: one item and its bands keep their colors, the rest fade.

## 2.7.0 · API 2 · 2026-11-05
- Default colors are the 12 color-blind-safe group colors of the other chart modules, so no two parts share a color until there are more than 12.

## 2.6.1 · API 2 · 2026-11-05
- Labels use one shared font list (Inter, Segoe UI, Roboto, then the system font) in every chart module; pictures stay the same where those fonts match.

## 2.6.0 · API 2 · 2026-11-01
- One call draws a picture: NetflowSankey.toSvg(links); value, weight or count name the amount.

## 2.5.0 · API 2 · 2026-11-01
- toSvg draws the title above the picture, with optional subtitle and source lines, like the other charts.

## 2.4.1 · API 2 · 2026-10-31
- Starts a little faster: the built-in WebAssembly program is decoded by the browser's own base64 decoder (Uint8Array.fromBase64) in 0.08 to 0.18 of the old time (cloud tests); older browsers use the old way. Same bytes.

## 2.4.0 · API 2 · 2026-10-31
- Big flow charts lay out 8 to 20% faster (20% at 1,500 items) with the same pictures. New stopCap / stopCapFrom options (off by default) draw more long links straight on big maps for a much faster layout (Chromium).

## 2.3.3 · API 2 · 2026-10-31
- Bars settle into place in WebAssembly too: the same pictures in 3 to 26% less time for big flow charts (3 to 14% in cloud browsers, 7 to 26% on a laptop).

## 2.3.2 · API 2 · 2026-10-30
- Small graphs lay out about 15% faster with the same pictures.

## 2.3.1 · API 2 · 2026-10-30
- The order search skips repeating itself: same pictures, up to 2x faster when you ask for many restarts.

## 2.3.0 · API 2 · 2026-10-18
- Small and medium flow charts lay out up to 1.9 times faster in Chromium and Firefox with WebAssembly, same pictures; the two WebKit browsers are about even. The wasm compiles in the background at load. Needs 'wasm-unsafe-eval'.

## 2.2.1 · API 2 · 2026-10-18
- Fix: an empty drawing now has height 0 instead of -Infinity. Drawings with items are unchanged.

## 2.2.0 · API 2 · 2026-10-18
- Very long links no longer blow up big charts: past a limit, the lightest long links are drawn as one straight band. The crossing count is now always a real number.

## 2.1.0 · API 2 · 2026-10-18
- Two new calls so a flow chart can be wired into Netflow Map's engine, one for settings and one for applying a result.

## 2.0.0 · API 2 · 2026-10-17
- Renamed to netflow-sankey (new folder, file and browser name), so a project using 1.x only has to change those three names.
- Faster, with the same pictures.

## 1.0.0 · API 1 · 2026-10-17
- New module: lays out a flow chart (Sankey diagram) and draws it as SVG, with no libraries. Backward links are drawn instead of causing an error, and it leaves far fewer crossings than d3-sankey.
