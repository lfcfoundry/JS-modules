# netflow-engine changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.7.1 · API 2 · 2026-12-24
- Fixed: items named like built-in words (constructor, toString) were left out or drawn wrong.

## 2.7.0 · API 2 · 2026-11-26
- Force pictures score better than Cytoscape and d3-force on real maps and keep fans close to their center; dense maps lay out about 2x faster. Pictures move.

## 2.6.5 · API 2 · 2026-11-21
- Network maps (Distances layout) build in 15% less time in the middle case and up to 49% less on maps under 4,000 items. Items land in different spots than in 2.6.4; stress and link crossings stay within a few percent.

## 2.6.4 · API 2 · 2026-11-21
- Big maps build a little faster in Chromium-based browsers (about 7% less time in the middle case, up to 19% less) with exactly the same output; Firefox gains about 2%, WebKitGTK is unchanged.

## 2.6.3 · API 2 · 2026-11-21
- Big Network maps shaped like a mesh or a tree (Distances layout) build in about a fifth less time (9 to 26% less), with exactly the same picture as 2.6.2. Other maps are unchanged within measuring noise.

## 2.6.2 · API 2 · 2026-11-21
- Big Network maps (Distances layout) build in about a tenth less time again (up to 31% less), with exactly the same picture as 2.6.1. The saving is in the work around the layout.

## 2.6.1 · API 2 · 2026-11-21
- Big Network maps (Distances layout) build in about a fifth less time again (up to 47% less), with exactly the same picture as 2.6.0.

## 2.6.0 · API 2 · 2026-11-21
- Big Network maps (Distances layout) build in 12 to 73% less time, most about 60% less, with the same or lower stress, fewer link crossings and no touching items. Items now spread more evenly instead of packing into a dense middle.

## 2.5.0 · API 2 · 2026-11-21
- New quickNetwork(graph): a rough first picture of a partly read map to draw while the rest arrives. 10,000 items: 5.9 ms Chromium 156, 4.6 Firefox 158, 6 WebKitGTK 2.52.6; 50,000 items: 23.5, 39.5, 60 ms.

## 2.4.1 · API 2 · 2026-11-06
- Smaller force layout program

## 2.4.0 · API 2 · 2026-11-05
- toSvg(links, options): links in, a finished picture out, in one call.

## 2.3.0 · API 2 · 2026-11-01
- New: the Chord, Bundles, Treemap, Sunburst, Icicle, Circle pack and Tree views, from the new netflow-circular and netflow-hierarchy add-ons; other views are unchanged.

## 2.2.3 · API 2 · 2026-10-31
- Number labels are made in 95 to 98% less time (21 to 43 times as fast), with the same text.

## 2.2.2 · API 2 · 2026-10-22
- 2.2.2: Flow, Down, Spine and Lanes build layered drawings up to 250,000 stops (was 90,000), so maps of about 5,000 to 6,500 pages now draw in 0.5 to 1.6 s instead of being refused.

## 2.2.1 · API 2 · 2026-10-22
- The two-pair Distances sweeps no longer stop at 20,000 items: they run at any size (1.02 to 1.10 times faster at 30,000 and 60,000 items in the four test browsers), same positions.

## 2.2.0 · API 2 · 2026-10-18
- A page can keep finished Network map positions and put them back: reopening a big map is 2.4 to 14.9 times faster (higher is better), same picture.
- Distances sweeps run two pairs of items at a time in WebAssembly up to 20,000 items: 1.0 to 1.44 times faster, same positions.

## 2.1.0 · API 2 · 2026-10-18
- More of the engine runs as WebAssembly, there is a new Distances 3D arrangement, and big flat Force maps are 1.5 to 2.4 times faster at 5,000 to 10,000 items (higher is better).

## 2.0.0 · API 2 · 2026-10-18
- The sixth view is now called "sankey" (the old name is gone), so a page that typed the old name by hand must change it.
- New tight or wide spread for the story views.

## 1.0.0 · API 1 · 2026-10-18
- The engine code arrives: the engine of Netflow Map as one file you can adapt, with nine map views and layouts for networks of any size.

## 0.1.0 · API 0 · 2026-10-18
- Placeholder with no engine code yet.
