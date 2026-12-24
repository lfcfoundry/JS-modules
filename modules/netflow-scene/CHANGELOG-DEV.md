# netflow-scene developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 1.15.0 · API 1 · 2026-12-24

### Quick
toSvg: from 1,000 dots with colors taking turns, dots go out as layered paths. The SVG text changes; edges of overlapping dots differ very slightly.

### Deep
Requested by the owner (issue 1054). 20,000 dots in 3 colors, make+text+show, medians of 5: Chromium 156 168 to 88 ms, Firefox 158 196 to 111, WebKitGTK 2.54.5 238 to 128. Elements 20,015 to 422. One color output is byte-identical.

## 1.14.3 · API 1 · 2026-12-24

### Quick
pick(): on equal paint order the later item wins, in the grid and the position index. Old code does not break.

### Deep
Requested by the owner (issue 1056). pick() in netflow-scene and netflow-scene-index broke exact paint-order ties by cell walk order, so neither matched what is drawn on top. Both now take the later item. Ties need a host that sets o itself; the module's own ranks are unique. Test: 15,000 picks on 300 made-up maps with ties.

## 1.14.2 · API 1 · 2026-11-21

### Quick
make(): for a layout with dotFills and no links, an item that gets no dot, name or icon swap no longer builds a look record or is looked up by name. Same scene, same SVG. Old code keeps working.

### Details
networkScene: the name-to-record table is filled only when something asks for it when L.dotFills is true, the map is flat and has no links; an item whose dot is not built takes a short path that stores only its color in S.dotFills (the start item's accent mix and the 0.92 opacity floor as before), its choke dot and its icon. Items with a shown name, an icon in place of the dot, or a map big enough for move-by-hand lists take the old path.

### Deep
netflow-hierarchy 1.8.1 scene step, 1.14.2 as a share of 1.14.1, median of 31 paired rounds at 50,000 items: treemap Chromium 156 0.87, Firefox 158 0.84, WebKitGTK 2.52.6 0.80; icicle 0.72, 0.68, 0.62; sunburst 0.72, 0.66, 0.59. At 1,000 items: no change (Chromium treemap 1.00, 1.20, 1.02, 0.97, 1.02 over five runs of 61 rounds; icicle 0.98 to 1.00; Firefox 1.00; WebKitGTK 0.80 to 1.00). Same S.nodes count, dots, labels, icons, dotFills, bounds and SVG text on 912 charts (7 views, plain and decorated items: start, choke, end, shown names, icons, hidden, styled; duplicate names; typedRects).

## 1.14.1 · API 1 · 2026-11-20

### Quick
toSvg writes the numbers of line and curve segments straight from whole hundredths (fix2s) instead of converting a double to text. Same SVG text (150 random charts, 3.0 million characters, 0 differences), no API change.

### Details
toSvg() of the 100,000-point line only (min of 25, alternating pages): Chromium 156 16.4 to 13.5 ms (0.82x, 5 pages), Firefox 158 20.5 to 17.2 ms (0.82x, 5 pages), WebKitGTK 2.52.6 22 to 17 ms (0.77x, 4 pages). fix2s agrees with fix2 on 400,000 random values and the edge cases (0.005 steps, -0, 1e15, 1e17, 0.1+0.2).

### Deep
The profile showed number-to-text conversion of 200,000 doubles as the largest part of toSvg. For a number within 1e15 and not near a half hundredth, the shortest text of round(n*100)/100 is the integer part, then one or two digits, so it is built from the integer count. Other numbers still go through toFixed. Only the L and C pieces of a curve use it; other callers keep fix2. netflow-scene-index.js is unchanged (1.14.0).

## 1.14.0 · API 1 · 2026-11-15

### Quick
New: makeRectsT, pushRectT, endRectsT, rectTAt; style() and toSvg() handle S.rectsT.

### Deep
New: makeRectsT, pushRectT, endRectsT, rectTAt; style() and toSvg() handle S.rectsT. Tiles kept as typed arrays instead of one object each; the picture text is identical. Used by netflow-hierarchy typedRects: true.

## 1.13.1 · API 1 · 2026-11-14

### Quick
A layout may set dotFills: true (flat map, no 3D plan): the scene then records each item's color in S.dotFills by item record and builds no dot for items that show no name or icon; a choke item still gets its gold marker.

### Deep
A layout may set dotFills: true (flat map, no 3D plan): the scene then records each item's color in S.dotFills by item record and builds no dot for items that show no name or icon; a choke item still gets its gold marker. Without the flag nothing changes. Used by netflow-hierarchy 1.6.1; results as there.

## 1.13.0 · API 1 · 2026-11-08

### Quick
A run of touching band pieces under a line is written as one outline (at most 128 pieces each). The SVG is 2.7x smaller on 20,000 rows. Look change: the faint seams between pieces are gone and dense areas show the true fill color instead of a paler one.

### Details
Area chart, 20,000 rows, set the SVG, lay it out, paint two frames and a timer, new vs old, paired, fresh page: ungoogled Chromium 156.0.8078.79-1 0.15 (129 to 19 ms), Firefox 158.0 0.13 (192 to 32 ms), WebKitGTK 2.52.6 0.20 (385 to 78 ms). 2,000 rows: 0.85, 0.85, 0.49. SVG text 2.10 MB to 0.75 MB at 20,000 rows. Pixels: sparse areas (60 rows) differ on 3% of pixels by up to 22 of 255 levels; areas with more than about 1 row per pixel differ on 30% of pixels (the whole fill) by 17 to 64 levels, because the old pieces overlapped at the edges and stacked their see-through fill. No API change.

### Deep
1.13.0: S.polys runs of four-corner pieces that touch (next starts on the right edge of the previous), same fill, see-through stroke and dimming are written as one outline, capped at 128 pieces since one long outline paints about 5x slower in WebKitGTK (research 11.07, aesthetics-usability/poly-text-2026.11.07). Gate runs 11.08 on current main (1.12.1): 20,000-row area page time new/old Chromium 156.0.8078.79-1 0.15 (11 pairs), Firefox 158.0 0.13 (9 pairs), WebKitGTK 2.52.6 0.20 (7 pairs); 2,000 rows 0.85, 0.85, 0.49. 7 test charts compared in Chromium: sparse 0.968 of pixels identical, dense about 0.68 identical with the whole fill darker (the single-fill true color). LOOK CHANGE: needs the owner's look card; pictures in js-modules-research/aesthetics-usability/area-band-merge-2026.11.08/. Firefox and WebKit pictures not compared yet. Phone pending.

## 1.12.1 · API 1 · 2026-11-08

### Quick
A look shared by one or two dots in a row now sits on the dots instead of in a group of its own. The picture is the same; the SVG has far fewer elements on big scatters whose colors are mixed.

### Details
20,000-dot scatter in 4 mixed colors: 40,000 elements became 20,000 and the SVG text 1.61 MB became 1.43 MB. Page time to set the SVG, lay it out and paint two frames, new vs old, paired, fresh page, ungoogled Chromium 156.0.8078.79-1 0.72 (15 pairs), WebKitGTK 2.52.6 0.62 (11 pairs). Screenshots of 43 changed test charts (scatter, sized scatter, network; 1, 3 and 12 colors; 40 to 20,000 dots; light and dark) were byte-identical PNGs in both browsers. No API change.

### Deep
1.12.1: groups of one or two plain circles carry fill and stroke on the circles. 63 test SVGs, 43 changed, all 43 identical PNGs in Chromium 156.0.8078.79-1 and WebKitGTK 2.52.6 (0 differing pixels). 20k scatter: elements 40,016 to 20,016; SVG 1,613,354 to 1,433,354 bytes; innerHTML+layout+2 frames new/old 0.72 Chromium (208 to 136 ms median, 15 pairs), 0.62 WebKit (411 to 251 ms, 11 pairs). Firefox 158 pending (puppeteer-core card). Phone pending.

## 1.12.0 · API 1 · 2026-11-08

### Quick
Charts and maps with exactly three groups now color them mauve, light green and orange, the set easiest to tell apart for every kind of color vision.

### Details
With exactly three groups and the built-in colors, groups take places 0, 8 and 11 of the set: mauve, light green and orange (dark: #c797bb, #a3d6a3, #f6a04d). Worst simulated color-vision gap (CIELAB, deuteranopia, protanopia, tritanopia and normal) 32.1 light and 28.1 dark, against 18.8 and 17.4 for the first three. Four or more groups and chosen palettes keep their order. New threeGroups(groups) export. Test: test/run.js three-groups case.

### Deep
Requested by the owner.

## 1.11.0 · API 1 · 2026-11-07

### Quick
SVG with 1,000 or more plain dots in one look opens much faster in the browser.

### Details
toSvg wrote one <circle> per dot, and a browser spends most of a big scatter's time reading and laying out those elements (about 150 ms for 20,000). From 1,000 plain dots in a row with one look, the dots now go in a few <path> layers (about 30 for 20,000), and no two dots in a layer touch, so each dot is blended as its own circle would be. Whole page draw, 20,000 dots: Chromium 173 to 83 ms, Firefox 183 to 83 ms, WebKitGTK 209 to 83 ms; 2,000 dots Chromium 32.5 to 25.7 ms, Firefox 38 to 19 ms, WebKitGTK 26 to 21 ms. The layers are found on a flat grid of typed arrays (20,000 dots: about 19 ms of SVG writing, against 12 ms for the old circles). Pixels: 87 to 99 percent identical at 2,000 to 20,000 dots (differences sit on dot edges; WebKitGTK lowest); 999 dots or fewer are byte-identical. The SVG text is about 30 percent longer.

### Deep
look kept, speed

## 1.10.6 · API 1 · 2026-11-07

### Quick
SVG line charts are about a third the text and open faster.

### Details
Line charts (and gridlines) reach toSvg as curve pieces whose two handles sit a third and two thirds of the way along, which is a straight line. toSvg now writes those pieces as L instead of C: the same line in a third of the text. Whole page draw of a 20,000-point line: Chromium 73.9 to 52.2 ms, Firefox 63 to 38 ms, WebKitGTK 76 to 47 ms; 2,000 points 1.1 to 1.3 times faster. Pixels on the 24 label-check charts plus the 20,000-point line: 99.1 to 100 percent identical in all three browsers (antialiasing on line edges); text 825 KB to 276 KB for the big line.

### Deep
speed, same lines (was 1.10.2 before 1.10.3 merged first)

## 1.10.5 · API 1 · 2026-11-07

### Quick
Shapes whose outline is fully see-through no longer write stroke and stroke-width. Same pixels in 3 browsers. Text: hexbin 85 to 61 KB, density 31 to 24 KB, 20k-row area 353 to 269 KB. 20k-row area page time 0.82 Chromium, 0.85 Firefox; others level.

### Details
toSvg polys: stroke attributes only when the stroke's alpha is above 0 (no stroke is the SVG default). No API change.

### Deep
Less SVG text for shapes with no visible outline.

## 1.10.4 · API 1 · 2026-11-07

### Quick
Solid opaque lines over 8,000 segments are written as pieces of 2048 that overlap by one segment, without building the full path text. 20k-point line: WebKitGTK 0.63, Firefox 0.88, Chromium 1.01; 10k: 0.86, 0.91, 0.93. At or below 8,000 segments nothing changes. Pixels: 99.6% the same for a 3-series 20k line, 98.3-98.7% for a dense self-crossing zigzag (edge pixels only).

### Details
toSvg curves: the piece path is chosen before the full d string is built (building both was what made an earlier 128-piece try 1.12-1.17x slower in Chromium and Firefox). WebKitGTK pays a fixed cost per path, so 512-piece splits made 5k-10k lines slower; 2048 above 8,000 segments is faster or level at every size tried. Approved by the owner on a card.

### Deep
Faster long line charts in WebKit.

## 1.10.3 · API 1 · 2026-11-07

### Quick
frame: no rule above the source

### Details
With frame: true (or theme 'editorial'), the thin dark rule under the picture is gone and the source sits where it sits without a frame (15 units under the picture). The red tag stays. Pictures without a frame are unchanged.

### Deep
Requested by the owner (Economist frame card, 2026.11.07).

## 1.10.1 · API 1 · 2026-11-07

### Quick
toSvg is faster on big charts; output unchanged.

### Details
toSvg wrote every coordinate with +n.toFixed(2), most of a 20,000-dot scatter's SVG time. A plain hundredths rounding gives the same number; values within 0.0001 of a half, or too big for exact hundredths, still go through toFixed. Same SVG bytes on 5 million random numbers and on every test chart.

### Deep
speed only

## 1.10.0 · API 1 · 2026-11-06

### Quick
Notes: {top} adds the amount, new {topbox}

### Details
Same words as netflow-sankey 2.12.0.

### Deep
Requested by the owner (card: Offer both).

## 1.9.0 · API 1 · 2026-11-06

### Quick
sk.valueLabel 'none' | 'under' (as nodeValues) | 'inline' | 'percent' | 'both'; sk.unit with sk.unitAt; sk.percentOf 'total' | 'column'.

### Deep
sk.valueLabel 'none' | 'under' (as nodeValues) | 'inline' | 'percent' | 'both'; sk.unit with sk.unitAt; sk.percentOf 'total' | 'column'. notes: [{ text, x, y, anchor, size, color, bold, align }] with live words {total}, {value:id}, {share:id}, {flow:from>to}, {top}; drawn as S.labels and S.curves with note: true (Economist style: no box, a thin leader line). labelText overrides still work. Asked for by the Netflow Map thread after the owner's card 'Values in names plus text notes'.

## 1.8.0 · API 1 · 2026-11-05

### Quick
Owner's card (2026.11.05 10:30-10:33 PM ET), approved mock: the title block now draws a small red tag (#e3120b) top-left and a thin rule in the text color under the picture by default, for every chart that uses it (netflow-plot, netflow-hi…

### Deep
Owner's cards (2026.11.05): the Economist frame from the approved mock, kept opt-in (card "Keep it opt-in", 10:47 PM ET). frame: true or theme 'editorial' makes the title block draw a small red tag (#e3120b) top-left and a thin rule in the text color under the picture, for every chart that uses it (netflow-plot, netflow-hierarchy, netflow-circular, netflow-engine toSvg); the source then sits under the rule. Without it every picture is exactly as before. The shapes carry frame: 'tag' or 'rule'.

## 1.7.0 · API 1 · 2026-11-05

### Quick
Owner's card A (Halo).

### Deep
Owner's card A (Halo). Labels of Sankey bars in a middle column carry halo: the theme background; toSvg draws it as stroke with paint-order stroke (width max(2.5, 0.28 x size), round joins). Canvas renderers should draw strokeText in l.halo before fillText. sk.midLabels: 'halo' (default), 'plate' (existing pale backing, l.bg), 'above' (over the bar's top edge), 'side' (plain, as before).

## 1.6.0 · API 1 · 2026-11-05

### Quick
make(L, { families: true }) gives groups that share a name prefix (before ':' or '/', or a separator given as text) one list color in HSL lightness steps (darker in light theme, lighter in dark), saturation raised a little so steps do not…

### Deep
make(L, { families: true }) gives groups that share a name prefix (before ':' or '/', or a separator given as text) one list color in HSL lightness steps (darker in light theme, lighter in dark), saturation raised a little so steps do not turn gray; steps never lose contrast on the background. New familyColors(groups, theme, families). Default colors unchanged.

## 1.5.1 · API 1 · 2026-11-05

### Quick
One explicit font list, approved by the owner 11.01 (DECISIONS-AND-HANDOFF item).

### Deep
One explicit font list, approved by the owner 11.01 (DECISIONS-AND-HANDOFF item). SVG font-family is now Inter, 'Segoe UI', Roboto, system-ui, sans-serif in netflow-scene (also the look editor's Standard family), netflow-sankey and netflow-layers; plot, hierarchy and circular draw through netflow-scene. Cloud browsers resolve both old and new lists to Inter: text widths identical in all three. Machines with Inter installed now match across browsers; Windows keeps Segoe UI.

## 1.5.0 · API 1 · 2026-11-05

### Quick
Light groups reordered (owner's card 'Reorder default colors', 1:44 AM ET 11.05; FINDINGS-9): #b07aa1, #edc948, #8868ac, #ff9da7, #59a14f, #936e59, #5fa2ce, #c84d4f, #86bc86, #4e79a7, #76b7b2, #f28e2b.

### Deep
Light groups reordered (owner's card 'Reorder default colors', 1:44 AM ET 11.05; FINDINGS-9): #b07aa1, #edc948, #8868ac, #ff9da7, #59a14f, #936e59, #5fa2ce, #c84d4f, #86bc86, #4e79a7, #76b7b2, #f28e2b. Worst deuteranopia/protanopia gap among the first 6 and all neighbors (CIE76 on Machado 2009 full severity, higher is better) 6.1 -> 16.0; normal vision 20.9. Dark groups in the same hue order (searched here: that order is also the best found, 7.2 -> 14.4; normal vision 19.1). Also checked a blue-and-orange-first order: light 14.3, dark 11.4 and two greens side by side, so not used. The first group color of most charts changes (approved look change); netflow-plot's bar and box charts keep their calm set; netflow-sankey keeps its own list. All netflow module checks pass. Requested by the owner.

## 1.4.1 · API 1 · 2026-11-01

### Quick
Light theme groups: red #e15759 to #c84d4f, brown #9c755f to #936e59, purple #8c6bb1 to #8868ac, so all 12 default fills pass 4.5:1 for text (owner's card A on the research thread, FINDINGS-6-label-contrast-all-palettes).

### Deep
Light theme groups: red #e15759 to #c84d4f, brown #9c755f to #936e59, purple #8c6bb1 to #8868ac, so all 12 default fills pass 4.5:1 for text (owner's card A on the research thread, FINDINGS-6-label-contrast-all-palettes). netflow-sankey keeps its own 8-color list for now (changing it would move its 1.0.0 picture pins; ask first). Requested by the owner.

## 1.4.0 · API 1 · 2026-11-01

### Quick
addTitles(S, o): o.title (20 px bold, fg), o.subtitle (13 px, fg mixed 25% toward bg), o.source (11 px, 32% toward bg, under the picture); sizes scale with pictures wider than 3,000.

### Deep
addTitles(S, o): o.title (20 px bold, fg), o.subtitle (13 px, fg mixed 25% toward bg), o.source (11 px, 32% toward bg, under the picture); sizes scale with pictures wider than 3,000. Contrast on bg: light 14.4/6.6/5.3, dark 15.0/8.8/7.5. Labels are put first in S.labels so the 2,500-name export limit never drops them; S.y0, S.h (and S.w when the title is wider) grow; S.titles records the text. Nothing changes without the words.

## 1.3.4 · API 1 · 2026-11-01

### Quick
Item ranking by link count uses a counting pass for whole-number counts (same order as the stable sort).

### Deep
Item ranking by link count uses a counting pass for whole-number counts (same order as the stable sort). Without a kept 3D plan, the name-to-record map already built answers the item lookup (one 100k Map less). Group fills are made once per group and shared; the at-least-0.92-opacity fill once per fill; the default dot outline once per picture. A dot's name color and text are skipped when the name cannot show. Same scene lists and SVG bytes on 112 map pictures (every map view, lens, hulls, names, item styles, 3D with a kept plan) and 3,080 view pictures. Node: network map 300 / 2,500 / 20,000 items 0.785 / 0.785 / 0.818; flow 60-200 items 0.98-0.99.

## 1.3.3 · API 1 · 2026-11-01

### Quick
toSvg groups same-look dots in one <g>; same pixels, about 20% less SVG text.

### Details
toSvg: consecutive dots with the same fill, stroke and width share one <g> that carries the look; dimming (opacity) stays on each dot; no stroke attributes when the width is 0 or the stroke is clear. 52 pictures (23 plot chart types at 300 and 3,000 rows, maps of 400 and 3,000 items with and without dimmed dots): same pixels in all three browsers, 10,770 KB of SVG instead of 13,362. toSvg time on the plot charts 2,301 to 1,605 ms in Node (look text kept between same-look dots).

### Deep
netflow-scene 1.3.3: SVG export groups same-look dots (same pixels, about 20% less text).

## 1.3.2 · API 1 · 2026-10-31

### Quick
Characters above U+00FF in the source are written as \uXXXX escapes (the same strings at run time), so the file is Latin-1 only.

### Deep
Characters above U+00FF in the source are written as \uXXXX escapes (the same strings at run time), so the file is Latin-1 only. Browsers store a script's text at 1 byte per character only when every character is at most U+00FF; research round 33 measured 9% less renderer memory for Netflow Map in Chromium once its whole file was Latin-1. Tests pass.

## 1.3.1 · API 1 · 2026-10-26

### Quick
Big maps with plain links build their link looks once per group pair and width, a little faster in the first picture; the picture is the same.

### Deep
Firefox profile follow-up (link loop 58 vs 34 ms). Container unguarded, 30,000 items: plain links Firefox 105 to 94 ms, WebKitGTK 86 to 73, Chromium 77 to 62 to 79 (noise); other cases within noise.

## 1.3.0 · API 1 · 2026-10-25

### Quick
New optional file netflow-scene-index.js: on maps of 100,000+ items, box selects and picks read a sorted Z-order index (Elias-Fano): small boxes about 150x faster, picks 3 to 4x. Nothing changes under 100,000 items.

### Deep
Added netflow-scene-index.js (Morton codes of item centers, 3-pass radix sort, kept as Elias-Fano) and the o.spatial option: make() builds the index instead of the grid when it applies; pick and inRect use it (inRect declines boxes over 10% of the area and the scan answers). refreshGrid rebuilds either after moves. Design from the Netflow Map thread's brief 2026.10.26; the radix sort replaced a float sort and cut the build to about the grid's cost (Firefox +20 ms, Chromium and WebKitGTK faster). 1,000,000 items, Firefox/Chromium/WebKitGTK: 3000 picks 76/51/49 -> 18/16/19 ms; 20 small boxes 398/596/391 -> 2/3/3 ms; big boxes fall back to the scan (588/621/603 vs 562/648/604). Answers equal the scan and grid in test/index.js. Memory 1.8 MB codes + 4 MB order vs ~1.25 M grid entries.

## 1.2.0 · API 1 · 2026-10-25

### Quick
Optional look-settings file: one small object says how a map is colored and set in type.

### Deep
Shipped in JS-modules PR 179.
New optional file netflow-scene-look.js (global NetflowSceneLook), cut from Netflow Map: a look object sets background and other color slots, the 12 group colors, a color ramp, the font and the node size; clean() makes any outside object safe, register() puts it into this module's theme, palette and ramp tables under a name made from a hash of the look (no change to netflow-scene.js needed), 12 presets, and warnings when text contrast is under 4.5 or link contrast under 2. netflow-scene.js itself is unchanged.

## 1.1.1 · API 1 · 2026-10-24

### Quick
Rebuilding a big map after a move keeps arrowhead work out of the per-link path, to remove a small slowdown Netflow Map saw in one browser; the picture is the same.

### Deep
netflow-scene 1.1.1: in the flat link writer, the flag word is written as in 1.0.0 (no per-link arrow test inside the long expression) and the rare arrowhead is recorded by a small separate function (flatArrow) only when a link has an arrow; output unchanged (Node: 4,385 and 4,607 links equal the object build, 754 arrowheads packed; page check passes in Firefox 158.0, Chromium 155.0.8059.39-1, WebKitGTK 2.52.6). Why: Netflow Map measured a rebuild of 30,000 items 8 to 12% slower in WebKitGTK with 1.1.0 (old/new 0.88 to 0.92, controls 1.00 to 1.01) and asked for this change. Measured here in WebKitGTK 2.52.6, old 1.0.0 against 1.1.1 alternating in one page, 21 turns, rebuild with look plan on a plain 93,211 link map, lower is better: 1.07, 1.06 and 0.93 times (127 to 119, 138 to 130, 124 to 134 ms), plain map without plan 0.94, 1.10, 0.96; the same bench on 1.1.0 gave 0.81, 0.99 and 1.07. A separate fresh-page bench was too noisy to use: even 1.0.0 against itself read 0.87 in WebKitGTK (14 fresh pages each). So a steady 8 to 12% slowdown could not be reproduced or proven gone here; Netflow Map's own page bench (bench/rebuild-ab.js) is the judge and should be run on 1.1.1 before it adopts.

Shipped in JS-modules PR 169.

## 1.1.0 · API 1 · 2026-10-24

### Quick
Big maps now also keep link rules, dashes, arrowheads and bent links in fast lists, so rebuilding such a map after a move is faster; the picture is the same.

### Deep
netflow-scene 1.1.0 (brief from Netflow Map, applied on 1.0.0): a flat map of 2,000 or more links is also built straight into the packed typed lists when it has link rules (linkStyle), dashes, arrowheads or bent (curve) links; the lists gain a TIP list (flag bit 32) for arrowhead tips; plainLink accepts a 2-number tip; makeOne and eachCurveView restore and provide tip; an internal option flat:false forces the object build (the tests use it). curvesStraight() stays false for any dash, arrow or bend, so WebGL tessellation of such maps still wakes the objects as before (reading them from the lists in tessellate is the next stage). Links equal the object build to 32-bit precision: Node tests 4,385 links (rules) and 4,607 links (bends, and both) equal, 754 arrowheads packed; the same equality passes as a page check in Firefox 158.0, ungoogled Chromium 155.0.8059.39-1 and WebKitGTK 2.52.6. Speed, make() of a 30,000 item network (88,741 links with rules and arrowheads; 93,211 bent), old 1.0.0 against 1.1.0 taking turns, median of 7, lower is better: Chromium 155 rules+arrows 139 to 121 ms (1.15 times faster; a second run of 11 turns 191 to 164 and 136 to 125), bent 103 to 98 (1.05); Firefox 158 rules+arrows 345 to 304 (1.13), bent 245 to 202 (1.21); WebKitGTK 2.52.6 rules+arrows 216 to 201 (1.07), bent 190 to 186 (1.02). Control, a plain map that takes the unchanged path: 0.96 to 1.09 in Chromium across three runs, 1.02 Firefox, 1.04 WebKitGTK, so differences under about 10% are noise here. Nothing is more than 5% slower beyond that noise. Pictures were not compared here (the link lists are equal, a stronger check); Netflow Map checks pictures when it adopts this version.

Shipped in JS-modules PR 168 (replaces PR 167).

## 1.0.0 · API 1 · 2026-10-24

### Quick
New module: turns a laid-out Netflow Map into plain drawing lists for Canvas, WebGL or SVG, with fast rebuilds of big maps after a move.

### Deep
New module netflow-scene 1.0.0: the whole Netflow Map scene builder (src/scene.js at netflow-map 06d88de, 114 KB, all scenes) as a single file with no dependencies, wrapped as a browser global (NetflowScene) and CommonJS. Code is unchanged except the UMD wrapper and a number-format lookup that uses netflow-engine's formatter when NFMColumns is absent. Includes Netflow Map's look cache (PR 55 there: 1.11 to 1.24 times faster rebuilds at 30,000 items in three browsers, identical pictures) and flat link lists (PR 57 there: 1.19 to 1.41 times faster at 30,000 items, identical pictures); those timings were measured in Netflow Map, not re-timed here. Public link accessors: curveCount, curvesPacked, curvesStraight, eachCurveView, curveView, curveAt, curveFlat, packNow, autoPack. Checks: Node run.js 3 pass (look plan 3,661 looks once then 0; 4,607 flat links equal a styled build; accessors read without waking the list); equal output to Netflow Map's own scene.js on 12 scenes (6 views x light and dark) in Node; browser page check in Firefox 158.0, Chromium 155, WebKitGTK 2.52.6 passes (4,607 links equal, 4,607 looks then 0). Demo opened in Chromium 155.

Shipped in JS-modules PR 164.
