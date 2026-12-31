# netflow-plot developer changelog

## 2.24.0 · API 2 · 2026-12-31

### Quick
Fixed: a beeswarm chart never hides a row or draws a dot outside the picture; when dots cannot fit, columns count the rows and a note says so.

### Details
Dots shrink or sit side by side on their value until every one fits. Over 20,000 rows, counted columns. Charts that fitted before are unchanged.

### Deep
Beeswarm: 1,000 ratings of 1 to 5 drew 85 dots outside the picture; now 0 outside and 0 touching in 24 test tables. 200 random charts that fitted before are byte-identical. 50,000 rows no longer hold the page.

## 2.23.1 · API 2 · 2026-12-24

### Quick
Bug-hunt faults 11 and 12, 2026.12.24 (js-modules-bughunt-2026.12.24/BUGS-js-modules.md).

### Deep
Bug-hunt faults 11 and 12, 2026.12.24 (js-modules-bughunt-2026.12.24/BUGS-js-modules.md). 0 wrong in the joined copy in the three browsers, ordinary pictures the same, times level. The lines-only file is now about 2% larger than uPlot minified because of netflow-scene 1.15.0.

## 2.23.0 · API 2 · 2026-11-21

### Quick
Owner request 2026.11.21: summaries are the default layout method where they do not pass the visual threshold; apps opt in to high precision.

### Deep
Owner request 2026.11.21: summaries are the default layout method where they do not pass the visual threshold; apps opt in to high precision. make(): when the table is summaries, runs < 2 * width or o.precision === 'high' switch to sumFull() (full on each summary: list or lazy function; row-number x built from n). precision high with no full throws HIGH_ERR. Output with precision high is character for character the full-columns chart; default output unchanged from 2.22.0. Chromium picture match of summaries vs all values at 1,000,000 points, 900 px: 4.3 runs per px 99.26% (random walk), 98.9% (noise), 97.3% (rare spikes); 2.3 runs per px 99.0 / 98.7 / 95.2; 1.1 runs per px 98.3 / 98.1 / 86.8. 8 new tests.

## 2.22.0 · API 2 · 2026-11-21

### Quick
New input for line charts: a table of summaries, { name: { min, max, first, last, n, bin } } (lfc-pack's per-256-row pyramids); x may be just { n, bin }. toSvg() and make() only, type line, no color. Rows and columns input unchanged (lines-only test set identical). Nothing breaks.

### Details
1,000,000-point line, call with the SVG in the page and layout, median (ms): from summaries Chromium 156 2.2 to 2.5, Firefox 158 3, WebKitGTK 2.52.6 4 to 6; from the two full Float64Array columns 13.6 to 14, 15 to 17, 17 to 19; uPlot 1.6.32 (constructor and its deferred draw, no paint) 18 to 18.5, 21 to 23, 29 to 31. 5,000,000 points: 2.8, 3, 7 against 57.3, 73, 83. Summary size at 256 rows per run: 16 bytes per run, 62,512 bytes per million rows.
Picture against the chart from all values (920 x 520, exact pixel compare): 99.26% the same in Chromium and Firefox, 99.76% in WebKitGTK at 1,000,000 points; 99.57%, 99.57% and 99.93% at 5,000,000. Label texts are the same; the highest and lowest value labels can sit up to one run to the side.
Shape: min and max are arrays of equal length (plain or typed); first, last, n, bin optional except that an x given without min and max needs n and bin. A summaries table always draws the band and never a dot per point. Errors are plain: wrong type, color, missing column, mixed with plain columns, unequal lengths, auto(), guess(), takeaway(), title 'auto'.

### Deep
Requested by the owner on a card (2026-11-21 10:37 AM Detroit) after the LFCP research thread measured pyramid-fed drawing. sumCols() turns the two summaries into two point columns: the first value, then for every run its low and high at a quarter and three quarters of the run's x span, in the order the line most likely ran (the end nearer the previous point first), then the last value. The normal column path draws them, forced to the band (as for lines over 5,000 points) and with no per-point dots. Placing both ends of a run at the run's edges was tried and matched only 95.6%; the quarter points gave 99.26%. A finer run (64 rows) gave 99.69% at the same draw time. The lines-only file leaves summaries out (with them it grew to 22.3 KB gzipped, over uPlot's 22.0); it gives its plain error for them.

## 2.21.0 · API 2 · 2026-11-21

### Quick
New file netflow-plot-line.min.js (global NetflowLine, toSvg(data, options)): line charts only, self-contained, 21.6 KB gzipped. Built by test/make-line.js from netflow-plot.js and netflow-scene.js. netflow-plot.js itself is unchanged. Nothing breaks.

### Details
Size: 51,730 bytes, 21,638 gzipped (gzip -9), against uPlot 1.6.32 uPlot.iife.min.js 22,009 (plus uPlot.min.css 772) and Chart.js 4.6.1 70.9 KB; the full pair is 62.6 KB.
Speed, 100,000-point line, steady redraw per chart from rows (ms): Chromium 156 3.4 to 3.8 against uPlot 11.0 to 11.6; Firefox 158 2.5 to 2.9 against 7.4 to 8.7; WebKitGTK 2.52.6 7.0 to 7.6 against 15.9 to 18.4. From columns: Chromium 1.7 to 2.0, Firefox 1.9. One chart from the call to the shown frame: Chromium 12.1 to 13.1 rows, 10.2 to 11.3 columns, uPlot 22.6 to 24.3; Firefox 21 to 22 rows, 10 to 20 columns, uPlot 21 to 22. Same speed as the full files within noise.
Options kept: x, y, color, agg, top, index, zero, smooth, highlight, palette, theme, width, height, title, subtitle, source, clean, percent, get; rows or columns. Left out: every other chart type, auto(), guess(), takeaway(), title: 'auto', make().

### Deep
Requested by the owner on a card (2026-11-21): a lines-only small file to beat uPlot on size. test/make-line.js joins netflow-scene.js and netflow-plot.js inside one function, draws the 2,712 line charts of test/line-uses.js while the engine's precise coverage counts which functions and braced blocks run, replaces each one that never ran with a call that throws a plain error, checks that every one of those charts is still identical, minifies with terser (ecma 2020, 3 passes) and checks the minified file again. 211 functions and 20 blocks are emptied. The header carries a build stamp (a hash of netflow-plot.js, line-uses.js and make-line.js); run.js fails when the stamp is old, when any of 1,472 line charts on other random data differs from the full files, when the version differs, or when the file reaches uPlot's 22,009 bytes gzipped. 10,848 more charts on four other seeds were identical. A newer netflow-scene.js alone does not make the file stale; the picture check catches a scene change that alters a line chart. A first race seemed 1 ms slower from rows in Chromium; that was the test page's own sameness check running before the timing, and without it the small file and the full files time the same.

## 2.20.1 · API 2 · 2026-11-21

### Quick
Speed only, same drawing lists and SVG (800 random long lines against 2.20.0, 0 differences). No API change.

### Details
A long line whose x rises no longer makes thinned points: lineCols() finds each pixel column's end on x by doubling steps and takes the lowest and highest value before mapping to pixels; reading rows also answers whether x rises. Steady redraw per chart, rows, 2 passes (ms): Chromium 156 3.16 and 3.16 against 3.67 and 3.97 for 2.20.0; Firefox 158 2.79 and 2.95 against 2.86 and 3.11; WebKitGTK 2.52.6 on 30 charts a frame 7.0 to 8.2 against 7.4 to 8.5. Columns input: Chromium 1.84 to 2.06 against 1.81 to 1.99, Firefox 2.16 to 2.54 against 2.27 to 2.53 (no change).
One chart from the call to the shown frame: Firefox rows 14 to 20 ms against 23 to 24 (uPlot 1.6.32: 21 to 22); in a 24-try run columns input was shown one screen refresh early 18 times (uPlot 0). Chromium 12.4 to 13.5 against 12.7 to 13.2 (no change).

### Deep
Firefox shows a chart one screen refresh sooner (about 10 ms after the call, not 22) when the script before the page update takes under about 3 ms (found with a fixed busy wait before a prebuilt chart: 2 ms early 15 times in 16, 3 ms 7 in 16, 4 ms 1 in 16). 2.20.0 took about 4.5 ms from rows in that test; this version about 4.1, and 3.1 from columns. Cuts: (1) lineCols() builds the band's columns straight from the two number columns when x rises, with no thinned points array; the end of each pixel column is found by doubling then halving steps on x and fixed up with the same sum the points are mapped with, so the columns are exactly those of 2.20.0; (2) lowest and highest per column use Math.min and Math.max on a line with no gaps (0.17 ms less in Firefox, 0.04 more in Chromium, 0.13 more in WebKitGTK on 100,000 values); (3) reader.pre() answers colUp() for the x column while it reads the rows. bandCols() keeps the old route for other long lines. Tests: 4 new checks (uneven x, gaps, repeated x, points on pixel edges); 751 pass.

## 2.20.0 · API 2 · 2026-11-21

### Quick
Look change (approved by the owner on a card): a line that was thinned (over 5,000 points) is now drawn with F.band as filled quads, one per whole-pixel column, 2 px thick at least, in place of a 2 px stroked curve. Lines of 5,000 points or fewer are unchanged. No new setting, no API change; code that reads the long line from the scene's curves list must read polys instead.

### Details
Finished 100,000-point line chart, steady redraw, ms per chart (2 passes, rows input): Chromium 156 3.3 to 3.5 (2.19.0: 5.5; uPlot 1.6.32: 10.8 to 11.9), Firefox 158 3.9 to 4.0 (4.0; uPlot 7.5 to 7.8), WebKitGTK 2.52.6 7.3 to 7.8 against 7.3 to 8.1 for 2.19.0 on 30 charts a frame (a tie; uPlot 17.1 to 17.5 in the standard run). Columns input: Chromium 2.0 to 2.3, Firefox 2.5 to 2.6, WebKitGTK 4.3 to 5.1.
One chart from the call to the shown frame: Chromium 11.7 to 12.7 ms rows, 10.2 to 11.4 columns (2.19.0: 16.6; uPlot 21.7 to 24.5). Firefox 21 to 23 rows and 10 to 22 columns against uPlot 21 to 22: still a tie inside one screen refresh.
Size: 144.0 KB, 45.9 KB gzipped (minified and gzipped 30.0 KB; with netflow-scene 62.5 KB).

### Deep
The browser's painting of the 3,200-segment 2 px zigzag stroke was the largest cost left in a 100,000-point line chart (about 5.2 ms a chart in Chromium 156, 2.0 in Firefox 158, 2.4 to 3.5 in WebKitGTK 2.52.6, measured with a prebuilt SVG). A filled band paints in 0.6, 0.5 and 1.7 to 2.0 ms. lineBand() takes the thinned points (first, lowest, highest, last per pixel column), keeps each column's lowest and highest, widens them to the midpoint of the join to each neighbor column so steep joins stay covered, grows 1 px up and down for the 2 px stroke, and joins columns across a gap through the joining points themselves. It returns nothing when x ever runs backward, and the line is then stroked as before. The band goes through the existing F.band, so netflow-scene is unchanged. Picture against 2.19.0: 97.4 to 97.6% of pixels identical, below the 99.5% gate, so the owner chose the look on a card (option C of three, 2026-11-21 12:00 AM Detroit). Tests: the two 2.18.0 checks that read the long curve now read the band (piece count, left to right, joined, never thinner than 2 px, every sampled point inside, spike kept, same from rows and columns); 747 checks pass. WebKitGTK steady redraw was noisy on short samples (6 to 8 frames); with 28 to 31 frames of 30 charts each the frame took 267 to 275 ms against 272 to 292 for 2.19.0.

## 2.19.0 · API 2 · 2026-11-20

### Quick
New input: toSvg(), make(), auto(), guess() and takeaway() also take a table of columns ({ name: array }, plain or typed arrays). Same drawing lists as the same table given as rows, for all 22 types. make() and toSvg() with type and columns named read the columns directly; the chart picked for you, flows, trees and the takeaway turn them into rows first. Rows input is unchanged (200 random charts against 2.18.0, 0 differences). Fix: voronoiCells() gives an empty cell for a point that is not finite; before, -Infinity made the neighbor walk endless. Nothing breaks.

### Details
100,000-point line from two Float64Array columns against the same from rows, 2 passes each (ms): call with the SVG in the page and layout, Chromium 156 3.8 against 5, Firefox 158 5 against 6 to 7 (1 ms clock), WebKitGTK 2.52.6 8 to 11 against 13 to 14. Warm stage split, make() only: 0.94 against 2.84 (Chromium), 1.12 against 2.38 (Firefox), 0.87 against 2.2 (WebKitGTK). One chart to the shown frame in Chromium: 15.3 to 16 against 18 to 18.8 (uPlot 1.6.32: 22.6 to 23.6); Firefox 22 for all three (one screen refresh). Steady redraw per chart is unchanged within noise (Chromium 5.3 to 5.5 against 4.9 to 5.1, Firefox 2.9 to 3.7 against 3.0 to 3.2, WebKitGTK 4.3 to 5.2 against 4.5 to 4.7): there the browser's painting of the line path is the limit, not the script.
A Float64Array column is used through a view of its own (subarray), so the facts kept on a column never land on the caller's array and a changed value is seen by the next chart. Other typed arrays are copied to Float64Array; plain arrays are read value by value like row values (text numbers and dates work). Columns of unequal length: the table is as long as the longest, missing values are empty. get is not used with columns.

### Deep
Owner approved the new input on a card (2026.11.20, 'Yes, add columns input'); the shape follows lfc-pack's unpackColumns so Workbench can hand its columns over without making rows.\ncolsOf() tells a table of columns from rows (an object, not an array, no numeric length, every own value an array or typed array); colReader() is the reader over it (raw, num, cat, label, an empty pre); rowsOf() makes rows for the row-by-row paths.\nChecks added: all 22 types from columns against rows at 7, 300 and 2,500 rows (drawing lists as JSON), toSvg, the picked chart, a flow, guess and takeaway; a 20,000-point line from Float64Array, plain arrays, Int32Array with Float32Array; nothing written on the caller's arrays; a changed value is seen; unequal, missing and empty columns draw.\nVoronoi: a -Infinity value mapped to an infinite pixel, floor() of it gave an infinite grid cell and the ring walk around it never moved. Such a point now has no place on the grid and an empty cell. Other chart types returned already. An infinite value still stretches the axis as before (not changed here).

## 2.18.1 · API 2 · 2026-11-20

### Quick
A long plain line (one line, no colors, no smoothing, 2,000 rows or more, x rising) reads its two number columns in one walk of the rows, gathers the column facts (lowest, highest, size classes, decimals) once, and builds the kept points straight from the columns. Same SVG text and same drawing lists as 2.18.0 (398 random charts compared, 0 differences). No API change, no new setting.

### Details
100,000-point line, toSvg() plus the SVG into the page plus layout, fresh page per library, median of 10 calls, 2 passes (ms): Chromium 156 15.4 to 5.6, Firefox 158 20.5 to 5, WebKitGTK 2.52.6 21 to 10.5. Steady redraw (every frame throws away and rebuilds 5 or 20 charts, cost per chart from the slope, so script, layout, paint and raster all count): Chromium 15.5 to 4.9, Firefox 17.1 to 3.5, WebKitGTK 14.3 to 5.5; uPlot 1.6.32 on the same test 11.4, 8.2, 17.2; Chart.js 4.6.1 with min-max decimation 13.4, 12.3, 14.7, all points 41.7, 36.1, 32.6.
uPlot's 1 ms in earlier entries was only its constructor returning: it draws in a microtask afterward. Through the microtask it is 5.5 ms in Chromium and 9.5 in Firefox, and through a pixel readback 10.9 in Chromium.
Time until the frame is shown (Chromium element timing, Firefox MozAfterPaint), one chart: Chromium 16.7 against uPlot 21.5 to 23.5; Firefox 22.5 against 21 to 21.5 (a tie inside one screen refresh). Per extra chart in the same frame: Chromium 8.3 against 11 to 13, Firefox 6.5 against 7.1 to 9.2. Of ours, about 5 ms (Chromium) and 2.4 ms (Firefox) is the browser painting the line path.

### Deep
Where 2.18.0 spent its 15 ms (Chromium profile): reading rows 5.5 ms (a list of raw values per column, then a number per value), CH.line 4.7 ms (copies of both columns, the number-format walk with a string-keyed table per value), axis and percent walks, pixelColumns on a 200,000-number list. Only about 1.4 ms was the SVG going into the page and layout.\nNow: reader.pre() reads both columns in one walk of the rows when every value is a plain number (else nothing is kept and num() works as before; num() itself reads a plain-number column without the raw list). colStat() gathers lowest, highest and their places, a -0 flag, the size classes fmtFor needs, decimals and the 0..1 share test in short separate loops and keeps them on the column; colUp() does the same for strictly rising. fmtFor, axisFor, fractionCol and the high/low labels read those. series() hands the columns over without copies (a copy only when a sum would turn a -0 into 0). linePts() maps and thins in one walk (same arithmetic as linear() and pixelColumns(), so the same doubles); linear() keeps lo, k and a on the function for it.\nOne loop that gathers everything was 3 to 5 times slower than the short loops (branch misses on the rising test of a random walk), so the facts are split.\nChecks: old against new on 398 random charts (285 lines of 3 to 20,000 rows with gaps, -0, text numbers, dates, attrs rows, get, colors, smoothing, all aggregates; 113 of the other 21 types), SVG text and drawing lists as JSON, 0 differences. New run.js checks: numbers against number text, attrs rows, get, a second call, each aggregate, gaps, -0 at the end, shares as percents, millions as M.\nFound on the way, not changed here: 2.18.0 never returns on a voronoi whose values include Infinity.\nNot done: taking columns directly (a table of typed arrays) would cut about 1.5 ms more; that is a new input and waits for the owner. The browser's paint of the line path is now the largest part in Chromium.

## 2.18.0 · API 2 · 2026-11-20

### Quick
A line chart with over 5,000 points on a line keeps, for each whole-pixel column, its first, lowest, highest and last point (in their original order). Below 5,000 points nothing changes. Approved by the owner on a card (11.20, "Yes, above 5,000 points"). No API change, no new setting.

### Details
100,000-point line, finished SVG into the page plus layout, alternating pages, median of 5 (WebKitGTK 2): Chromium 156 42.5 to 16.4 ms (0.42x), Firefox 158 57.2 to 18.6 (0.33x), WebKitGTK 2.52.6 67 to 16 (0.28x). Chart.js 4.6.1 same data (rivals test): 26 to 34 ms to call plus 11 to 16 ms paint, uPlot about 1 ms. SVG text 1.38 MB to 39 KB. make() alone is about the same (within the 1 ms clock). Picture: the stroke edges differ by a few shades on part of the line at 2x zoom; checked on a picture in the thread.

### Deep
pixelColumns() walks the mapped points once: a run of points in one floor(x) column becomes at most four (first, lowest, highest, last, deduplicated and sorted by position), so every peak and dip within the column is still drawn. Colors, smoothing and index lines all go through the same step; dots and tooltips exist only up to 400 points and are not affected. Test: a one-point spike in a 20,000-point line stays; a 5,000-point line keeps all points; kept points stay in order.

## 2.17.1 · API 2 · 2026-11-20

### Quick
A single plain line (no colors, no smoothing, no index, over 400 points, x strictly rising) skips the grouping step, and the line points are built into arrays of the right size. Same drawing lists (120 random charts compared, 0 differences), no API change, no new setting.

### Details
make() of a 100,000-point line, alternating pages, median of 5 (WebKitGTK 2): Chromium 156 41.6 to 16.6 ms (0.39x), Firefox 158 53.2 to 23.3 ms (0.49x), WebKitGTK 2.52.6 46 to 13 ms (0.29x). toSvg() into the page plus layout: Chromium 72.6 to 45.8 (0.65x), Firefox 88.2 to 63 (0.71x), WebKitGTK 93 to 63 (0.68x). Chart.js 4.6.1 on the same line (rivals test 11.20): 34, 39, 27 ms; uPlot 1.

### Deep
Profile of make(): series() 14% (a Map of every x, per-x arrays, a sort), CH.line 11%, F.line 9% (push of six numbers per segment), garbage collection 18%. The fast path returns the same lists as the full path would for rows with strictly rising x: values go through the one-value aggregate (count gives 1, empty stays NaN, sum and others add to 0 so -0 becomes 0, min, max and median keep the value). Compared as JSON (ms field ignored) on lines with empty x or y, -0, colors, smoothing, other aggregates, 10 to 5,000 rows. What is left of the full call is the SVG text in netflow-scene toSvg (a straight-line check and number formatting per segment).

## 2.17.0 · API 2 · 2026-11-11

### Quick
The folded rest of a long list is now its own identity (a frozen String object, === to no string, its own gk() key) instead of the string "Other". A real Other / Others / Others, average stays separate with its literal label; the rest takes "Other", "Others" or "Others, average" unless a shown category already reads that, then "All other(s)...", then a number. Donut wedges: every positive share is drawn at least 1 px at the rim (plus the gap), width taken in proportion from the larger wedges; wedges are cut into equal pieces (no sliver piece). Texts keep true values; shares under 0.05% read "<0.1%"; a widened wedge adds "drawn at minimum size".

### Details
Fixes the review blockers from the 2026.11.11 handoff: in count mode, rows of a real "Others" were lost into the rest's "Others" mark (5 of 7 rows covered); a 1,000,000:1 share rounded to a zero-area SVG polygon. The earlier candidate's rename of a real Other to "Other (category)" is removed. New test/rest-and-wedges.js (179 checks) reads wedge areas back from the written SVG (two-decimal coordinates). Parent 2.16.1 fails 57 of them, the November 10 candidate 75. Node pass/fail only; no speed numbers; browser raster visibility not measured.

### Deep
Distortion bound: with n wedges at most n x (1/r1 + 0.006) rad is not to scale; 12 wedges on a 150 px ring is under 2.5%. Unwidened wedges keep exact ratios (span + gap proportional to value). Ratios 1e3 to 1e300 and sizes 123x679 to 1000x1000 tested; 1,000 categories fold to 11 + rest.

Browser raster check (tests/netflow-plot-wedges-raster-browser.js; Chromium 156, Firefox 158, WebKitGTK 2.52.6): each wedge is repainted magenta alone and its changed pixels counted. It found two more faults, both older than 2.17.0: r1 = room/2 - 30 left a 5 px ring at 200 x 150 and a negative radius (ring drawn inside out) at 160 x 120; and the 22 px total in the hole covered the top of a small ring, hiding the tiny wedges there. Now r1 = max(room/2 - 30, room/4) (no change when room >= 120 px) and the total is drawn only when its estimated width fits 90% of the hole. The on-chart label of a share >= 99.5% reads ">99%" when n > 1. Every other donut SVG tested (3 data sets x 4 sizes >= 300 x 220 x 2 themes) is byte-identical to before. Fewest visible pixels per wedge: 4 (160 x 120), 7-8 (200 x 150), 17 (300 x 220), 38-41 (400 x 300); the 2.16.1 parent wrote 1 of 6 wedges in the same sets.

## 2.16.1 · API 2 · 2026-11-08

### Quick
Area charts no longer build the pointing text of every column up front; it is made when you point at a column. Same text and pictures. make() of a 20,000-row, 3-series area chart, first open: Chromium 156 0.89, Firefox 158 0.91, WebKitGTK 2.52.6 0.89 (lower is better); no change at 2,000 rows.

### Details
Each column's mark gets a getter for its text (same string as before). Owner approved ('Yes, ship it'). 11 paired fresh pages per browser, make() only: 20,000 rows 0.89 / 0.91 / 0.89 (10, 10, 9 of 11 faster), 2,000 rows 1.07 / 1.06 / 0.82 (noise). Anything that copies a mark by value still gets the same text.

### Deep
netflow-plot 2.16.1: lazy area pointing text (H43). 20,000 rows, 3 series, make() first open, 11 pairs: Chromium 156 0.89 (23.7 to 87.6 ms base), Firefox 158 0.91, WebKitGTK 2.52.6 0.89; 2,000 rows 1.07 / 1.06 / 0.82 noise. Same SVG and text. Source: aesthetics-usability/area-hover-lazy-2026.11.08/FINDINGS.md

## 2.16.0 · API 2 · 2026-11-08

### Quick
Adds NetflowPlot.warm(), opt-in, never automatic: it draws four small made-up charts once so the engine has optimized the drawing code before your first real chart. Charts come out the same with or without it.

### Details
First four charts (auto, bar, scatter, line; 300 rows) on a fresh page after 300 ms idle, warm-up vs none, paired, 11 pairs: ungoogled Chromium 156.0.8078.79-1 22.8 ms, 0.55x (11 of 11 faster, idle cost 12.9 ms); Firefox 158.0 12.0 ms, 0.82x (10 of 11, 9.0 ms); WebKitGTK 2.52.6 13.0 ms, 0.64x (10 of 11, 7.0 ms). Needs netflow-scene.js loaded first; returns false without it. No change for existing calls.

### Deep
2.16.0: NetflowPlot.warm() (opt-in). Owner approved on the card 'Add an opt-in NetflowPlot.warm() for faster first charts?' (11.08 6:21 AM Eastern). Gate runs 11.08: fresh page per sample, 11 pairs, first auto+bar+scatter+line on 300 rows after 300 ms idle: Chromium 156.0.8078.79-1 none 22.8 ms, warm/none 0.55, 11/11, idle 12.9 ms; Firefox 158.0 none 12.0 ms, 0.82, 10/11, idle 9.0 ms; WebKitGTK 2.52.6 none 13.0 ms, 0.64, 10/11, idle 7.0 ms. Earlier prototype run (same-shape warm-up): 0.53 / 0.67 / 0.73. Plot tests 437 passed (3 new). Phone pending.

## 2.15.0 · API 2 · 2026-11-08

### Quick
Charts with three color groups use mauve, light green and orange, and the key always names every group when there are three or fewer.

### Details
Exactly three color groups on the built-in colors use scene 1.12.0's threeGroups set (mauve, light green, orange; light and dark). A key row with three names or fewer never folds them into +N more: it starts at the left edge, then leaves out its title, then shortens the names. A 300-wide penguins scatter now shows Adelie, Gentoo and Chinstrap instead of Adelie +2 more. Node timing unchanged (0.95-0.99x old).

### Deep
Requested by the owner.

## 2.14.9 · API 2 · 2026-11-07

### Quick
line names wrap; thin dot plots stay readable

### Details
Line-end names longer than 16 letters wrap at a space onto a second line (each name keeps its own 14 px rows), when all names still fit; otherwise they are cut as before. In a dot plot whose rows are thinner than 13 px, every k-th name is written, dots shrink to fit their row, and the number axis writes every 2nd (3rd, ...) number when two would touch. Charts with roomy rows and short names draw the same as before.

### Deep
Requested by the owner (visuals review of 2.14.5).

## 2.14.8 · API 2 · 2026-11-07

### Quick
When lines end at different places, their names used to start at each line's own end and could sit on a line that runs on (birdstrikes C 0 on the yellow line); now all names start in one column after the last line end.

### Details
tags x = max tag x before spacing. 1 new check (427).

### Deep
Lead from the 2.14.1 review sheet.

## 2.14.7 · API 2 · 2026-11-07

### Quick
A dot plot with one dot per name sorts biggest first by the drawn value (an average sorts by the average), writes each value beside its dot one decimal finer than the scale, drops gridlines and the number axis in the clean look, and names the values at the top with a note when the scale does not start at zero. clean:false keeps the old axis.

### Details
CH.dotplot: sort xc.list by cell value when no color and no sort; dv = clean && !ck && step >= 11; val axis ends 44 px early for the values; vt from step decimals + 1; header 'Average lat, scale starts at 47.658'. 1 new check (426).

### Deep
Follow-up to 2.14.4 dots.

## 2.14.6 · API 2 · 2026-11-07

### Quick
Collision-safe keys for (x, color) cells; same pictures.

### Details
Cells of grouped charts (bars, dot plots, heatmaps, donuts, mosaics, slopes) were keyed by x + NUL + color, so a name holding NUL could merge two cells. Keys now put the first name's length in front, which no two pairs can share. Rows are grouped in two maps (x, then color) and the key is made once a cell, so make() is no slower (Node 22, 50,000-row grouped bar: 11.1-19.3 ms to 9.8-11.3 ms). 1,203 charts on the vega-datasets tables draw the same SVG bytes. Two tests ported from an earlier repair branch (2026.11.01): NUL inside names keeps 1 and 10 apart; the donut cap keeps every value with one folded Other (the current choice, kept).

### Deep
Requested by the owner (review card: port the ideas, close the old branches).

## 2.14.5 · API 2 · 2026-11-07

### Quick
Big line charts build faster; nothing looks different.

### Details
series() made two small lists for every x of every line, so 20,000 rows made 40,000 lists to collect. Each x now keeps its first value and row as plain numbers, and a list is made only when a second row lands on the same x; the rows are kept only for charts small enough to get dots. Same SVG on 84,000 random line and area charts (sum, mean, median, count, min, max, with repeats, blanks and -0) and on every test chart. make() on a 20,000-row line, repeated: Chromium 11.4 to 8.2 ms, Firefox 11.0 to 8.7 ms, WebKitGTK 10.5 to 9.2 ms; whole first page draw Chromium 66.8 to 47.1 ms, Firefox and WebKitGTK about even (0.89 to 1.01).

### Deep
speed only

## 2.14.4 · API 2 · 2026-11-07

### Quick
auto() turns a bar chart of averages into a dot plot when the averages are within 3% of each other (19 bars of 47.7 became dots that show the differences); number ticks closer than 1 apart get the decimals they need below 100 too (47.660, 47.662, not 47.7 six times); the dot plot axis uses the axis format.

### Details
guess(): bar with agg mean, no color, lo > 0 and hi - lo <= 0.03 hi -> dotplot + why; axisFor: decimals also when two ticks would print the same; CH.dotplot ticks use val.fmt. 2 new checks (425).

### Deep
udistrict.json drew 19 identical-looking bars.

## 2.14.3 · API 2 · 2026-11-07

### Quick
guess()/auto() size a treemap by a column named size/value/count/amount/total (or the first other number), never by the parent or id column; flare.json was sized by parent ids. The reason now says what sizes it.

### Details
treemap put: tn = nums minus par, id and G_ID names; tsz = first G_ADD or size-like name, else tn[0]; why gets ', sized by X'. 1 new check (423).

### Deep
flare.json tiles were sized by parent id numbers (query looked big, vis small).

## 2.14.2 · API 2 · 2026-11-07

### Quick
Number axes at 10,000 or more use one unit set by the biggest tick (5k ... 40k, 0.5B ... 3.0B), with the decimals the step needs; was 5,000 next to 10k and 500M next to 1B.

### Details
axisFor: tu from max(|lo|,|hi|) (1e9/1e6/1e3 at >= 1e4), ud = fewest decimals that keep every tick exact to step/1000, 0 written as 0.

### Deep
Lead from the test-set review.

## 2.14.1 · API 2 · 2026-11-07

### Quick
Line-end names are spaced 14 px (was 13, their boxes touched by half a pixel) and the lowest name and first value stay above the bottom edge (were 4 px below, touching the last year). A single line's low value beside its point stays above the bottom edge too (weather.csv's 0 sat on 2012).

### Details
tags spacing 13 -> 14; tags hi and starts hi2 F.B + 4 -> F.B - 1. Touching pairs on the 53-chart sheet: disasters 4 -> 0, unemployment 3 -> 0.

### Deep
Leads from the touching-label check (ovl).

## 2.14.0 · API 2 · 2026-11-07

### Quick
auto() picks horizontal bars when a third of the names are longer than 12 letters and they would not fit upright; sideways bars thin their numbers when two would touch.

### Details
auto: names <= 26, long*3 >= n and sum(min(14,len)*6.05+9) > (width-100)*1.6 -> horizontal; CH.bar horizontal value ticks: every hev-th label so neighbors keep 10 px. 2 new checks (421).

### Deep
burtin.json tilted and clipped 16 long bacteria names.

## 2.13.0 · API 2 · 2026-11-07

### Quick
Values on marks below 100,000 are written in full (10,048 not 10k); ticks closer than 1 apart at 100+ keep their decimals (la-riots longitude printed -118 four times); the key title goes through axisName.

### Details
fmtFor: kAt = Infinity when the biggest value < 1e5, commas for whole numbers >= 1e4; axisFor: ax.fmt with toFixed(ceil(-log10(step))) when step < 1 and |lo|,|hi| >= 100; F.legend title = axisName(title). 3 new checks (419).

### Deep
Leads from the 53-chart test-set review (2026.11.07).

## 2.12.2 · API 2 · 2026-11-07

### Quick
A number column named year (or yr) reads as years from 1000 to 2200: no thousands comma, whole-year ticks, no Year axis title. Other columns keep the 1800-2200 rule.

### Details
reader num() tags out.yearName for /year|^yr$/ columns; axisFor accepts lo >= 1000 and a span up to 1200 when tagged; line chart carries the tag onto allX. 2 new checks (416).

### Deep
Fixes the old open item: wheat.json years before 1800 printed as 1,600.

## 2.12.1 · API 2 · 2026-11-07

### Quick
takeaway() and title:'auto' write fraction values as percents and gaps in points, matching the chart (was 0.201 and '34% more than'); options as third argument honors percent:false.

### Details
takeaway wraps takeaway0 in a PCT scope from fractionCol on the takeaway spec; tLead and the line change use percentage points (tPts) when PCT. auto() and autoTitle pass their options. 6 new checks (414).

### Deep
Fixes the known 2.11.0 gap: the takeaway sentence printed 0.201 while the chart printed 20.1%.

## 2.12.0 · API 2 · 2026-11-07

### Quick
One color family everywhere; gray Others; up to 16 named lines; crowded sideways names thinned; swapped 50-name bars get top 10.

### Details
Owner card 'Mauve bars, one color everywhere' (12:26 PM ET 11.07): F.calm() no longer called for bar and box; navy (CALM[0]) kept for single-series bars with values below zero. Visuals check leads: Others bar F.gray with ink picked on the bar's own color; horizontal names at least 13 px apart (every k-th); our own x/y swap applies top 10 above 25 names; line-end names up to min(16, plot height / 14) lines; no start values when lines are not named; a real category named Other folds into the rest (no two series called Other). 11 of 61 vega-datasets auto charts change (color and the line names). SVG identical to Node in Firefox 158, Chromium 155 and WebKitGTK 2.52.6 for 6 cases in light and dark (12 of 12). 408 checks pass.

### Deep
Mauve bars everywhere, gray Others, named busy lines, thinned sideways names.

## 2.11.0 · API 2 · 2026-11-07

### Quick
Busy auto bar charts: top 10 plus Others; rates as percents. top: false and percent: false keep the old look.

### Details
New spec key top and drawing option percent. Auto: bar picks with more than 25 names and no negative values get top 10 and horizontal. Others is the sum, or the average for a measure whose name does not add up (G_ADD). Percents: bar, dotplot, line with all y in 0..1, at least half not whole, no color or stack, one row per x or mean/median, name not p-value, corr, coef, r2, index, score, lat, lon, x, y. Of 61 vega-datasets tables, 2 auto charts change (obesity, income). Same SVG in Firefox 158, Chromium 155 and WebKitGTK 2.52.6 as in Node (5 of 5). 406 checks pass. Look goes to the owner's picture card.

### Deep
Top 10 plus Others for busy auto bar charts, and percents for fractions. Look change, picture card.

## 2.10.1 · API 2 · 2026-11-07

### Quick
Bar and dot charts with x and y swapped draw correctly.

### Details
When type is bar or dotplot, y is not mostly numbers and x is (80% of filled values), x and y are swapped; bars also turn horizontal. Same SVG in Firefox 158, Chromium 155 and WebKitGTK 2.52.6 as in Node (5 of 5 cases). 403 checks pass.

### Deep
Swapped x and y on bar and dot charts used to draw a flat line with axes from -1 to 1. Now detected and fixed by swapping and laying bars sideways.

## 2.10.0 · API 2 · 2026-11-07

### Quick
Fixes from the visual review of the auto-chart sheet; picks and labels change look, no API change for calls that name a type

### Details
auto()/guess(): many-to-many flow tables (over 40 links, at least 30% of places both send and receive, counted on up to 5,000 rows spread over the table) pick type 'chord' (netflow-circular, 40 biggest links), Sankey next. type: 'chord' in toSvg. A scatter whose points nearly all sit in 1/150 of a column's range says so in why.
Lines: first values stay within 7 px of their line, ones that would touch are left out, later-starting lines get none; one precision per unit per chart. Axes: fewer, rounder number and date ticks when labels touch; month steps align (Jan, Apr, Jul, Oct) and the first month label keeps its year; no Date/Year axis name under a date or year axis; a first label at the corner starts at the axis. Key row keeps room for +N more.
Contact sheet of 53 public tables: touching label pairs 295 to 13 (Chromium text boxes). 402 checks (10 new; 9 fail on 2.9.0). 39 of 39 and 15 of 15 tables still right (flight tables relabeled to also accept chord).

### Deep
Requested by the owner via the visuals review (RESCORE-AUTO-CHART-SHEET-2026.11.07.md). The empty-looking health scatter came from the test loader splitting quoted CSV names on their commas; loader fixed, the squash rule added anyway. Tried: moving start labels apart (old way) overflowed with 11 lines; greedy keep within 7 px reads cleaner. Thinning every 2nd time tick dropped the January-with-year labels, so time ticks are rebuilt with fewer steps instead.

## 2.9.0 · API 2 · 2026-11-07

### Quick
Charts picked from the data with a plain reason, plus an opt-in takeaway sentence and screen-reader text

### Details
toSvg(rows) with no type, x or y picks the chart from the shape of the rows (Sankey, treemap, map-like scatter, line, scatter, bar, histogram, counts). auto(rows, options) returns { svg, type, spec, why, others, takeaway, alt }; others gives up to three more picks for a one-click change. guess(rows) gives the pick alone. On 54 real public tables (vega-datasets): 39 of 39 and 15 of 15 held out (the prototype: 20 of 39, 10 of 15). takeaway(rows, spec) returns one sentence worked out from the rows and an alt text; title: 'auto' draws it. Percents only on a fair base; ties, negatives, zeros and missing values handled. The same SVG in Node and all three browsers. A call with type, x or y draws as before.

### Deep
Requested by the owner (auto-chart and takeaway yeses, 2026.11.07).

## 2.8.0 · API 2 · 2026-11-05

### Quick
Owner's card "Tidy the column name" (2026.11.05 10:47 PM ET): an axis name taken from a column name is tidied (underscores, dashes and camelCase become spaces, first letter capital; words with capitals of their own such as GDP keep them),…

### Deep
Owner's card "Tidy the column name" (2026.11.05 10:47 PM ET): an axis name taken from a column name is tidied (underscores, dashes and camelCase become spaces, first letter capital; words with capitals of their own such as GDP keep them), and a one-letter name such as r or v is left out. Also opt-in Economist frame through netflow-scene 1.8.0 (frame: true or theme 'editorial').

## 2.7.0 · API 2 · 2026-11-05

### Quick
Clean look (default) now covers line charts per the owner's 11.01 rule (no gridlines, no numbered axis ticks, values on the marks): the y number axis, horizontal and vertical gridlines are gone; each line's first value is written left of i…

### Deep
Clean look (default) now covers line charts per the owner's 11.01 rule (no gridlines, no numbered axis ticks, values on the marks): the y number axis, horizontal and vertical gridlines are gone; each line's first value is written left of its start and its last value after its name at the right end; a single line also gets its high and low (beside the point when above or below would leave the plot). clean: false keeps the old axis.

## 2.6.0 · API 2 · 2026-11-05

### Quick
Economist checklist item 4a and the owner's no-dropped-labels rule (card 2026.11.05).

### Deep
Economist checklist item 4a and the owner's no-dropped-labels rule (card 2026.11.05). Clean look only (clean: false keeps the old look): line charts with a color column and up to 10 lines get bold names at the right end of each line, moved 13 px apart and inside the chart, in the line color mixed toward the text color until it reads at 4.5:1; room is kept on the right; more than 10 lines bring the key row back. Band axes that would drop every other name show all names on two staggered rows with a short tick; the axis name is left out when there is no room under them. Number axes over whole numbers 1800-2200 (span up to 300) print years without a thousands separator and only whole-year ticks (also in point tooltips). Sheet: js-modules-research/aesthetics-usability/economist-look-sheet-2026.11.05.html.

## 2.5.0 · API 2 · 2026-11-01

### Quick
toSvg(rows, o): chart words (type, x, y, color, size, agg, stack, horizontal, bins, smooth, index, cols, sort) and drawing words (theme, width, height, title, subtitle, source, highlight, clean) in one object; with no x/y the first text co…

### Deep
toSvg(rows, o): chart words (type, x, y, color, size, agg, stack, horizontal, bins, smooth, index, cols, sort) and drawing words (theme, width, height, title, subtitle, source, highlight, clean) in one object; with no x/y the first text column and first number column (rows plain or { attrs }); NetflowScene found automatically. One-call toSvg(data, options) (owner's 11:55 AM ET 11.01 name card; CONSISTENT-SYNTAX-PROPOSAL). Old forms keep working (told apart by shape). Checked in Chromium 155, Firefox 158, WebKitGTK 2.52.6 from page scripts: all six one-call pictures drawn. Requested by the owner.

## 2.4.0 · API 2 · 2026-11-01

### Quick
Clean look as the default (owner's card 1:06 PM ET 11.01, 'Make it the default').

### Deep
Clean look as the default (owner's card 1:06 PM ET 11.01, 'Make it the default'). Bar: every bar end gets its value (stack totals above, parts inside when the number fits, % for normalize, values at the right end for horizontal bars); the number axis, its gridlines and the bold axis name go, and the axis name sits small at the top left unless a value would touch it. Falls back to the number axis when any end value would not fit beside its bar. Box: median written over each box (or beside the median line, with the middle half's ends, when the gaps allow); one calm color for every box. Calm colors (bar and box only): #1f4e79, #4f8cc9, #9cc3e6, #2a8c82, #c99a2e, #b4533c, ... (dark set lighter). Labels: crowded two-word names go on two lines before any name tilts; end names never run past the number axis or the picture edge. New option clean: false for the old look. 80 of 440 sample pictures change (every bar and box picture); the other 360 (other chart types) are byte-identical. Overlapping text across 52 changed charts: none in Chromium 155 and WebKitGTK 2.52.6; Firefox 158 flags only the two lines of a wrapped name (line boxes, letters apart). Requested by the owner.

## 2.3.0 · API 2 · 2026-11-01

### Quick
Band-axis labels (bar, box, dotplot and the like) used to tilt whenever more than about half the axis room was in use (labels > maxN/2).

### Deep
Band-axis labels (bar, box, dotplot and the like) used to tilt whenever more than about half the axis room was in use (labels > maxN/2). They now tilt only when two shown labels would really touch, measured at about 6.05 px a character at 11 px with a 6 px gap. Of 440 sample pictures (11 types x 5 category sets x light/dark x widths 400, 640, 900, 1,400), 66 changed, all from tilted to flat; the other 374 are byte-identical. Measured gap between flat labels in the 33 changed light pictures: at least 11.8 px in Chromium 155 and Firefox 158, 11.2 px in WebKitGTK 2.52.6; none touch. Tilted labels also no longer run into the axis name. Requested by the owner.

## 2.2.0 · API 2 · 2026-11-01

### Quick
options.highlight: a value of the color column (or of x on bar charts with no color column).

### Deep
options.highlight: a value of the color column (or of x on bar charts with no color column). The other series share one gray (theme muted mixed 45% toward the background); the chosen series is moved last in the shape lists so it is drawn over them; a highlighted name past the color limit keeps its own place instead of joining Other. An unknown name changes nothing.

## 2.1.0 · API 2 · 2026-11-01

### Quick
make(rows, spec, o, NS) calls NS.addTitles(S, o) last when netflow-scene 1.4.0 is loaded.

### Deep
make(rows, spec, o, NS) calls NS.addTitles(S, o) last when netflow-scene 1.4.0 is loaded. Option words follow the shared list (type, theme, width, height, title, subtitle, source, highlight).

## 2.0.0 · API 2 · 2026-11-01

### Quick
pie type removed (owner's call); donut unchanged.

### Details
TYPES, NEEDS and the drawing code lose pie; pieCore renamed donutCore and only the donut calls it; donut SVG identical to 1.0.0 (counts, sums and means, both themes). Major version because a type an existing user might pass is gone; an unknown type draws bars, as before.

### Deep
netflow-plot 2.0.0: pie chart removed (owner's call); donut kept.

## 1.0.0 · API 1 · 2026-11-01
- **Quick:** first version, cut from Netflow Map's Charts tab (src/plot.js); 23 types, 328 checks.
- **Details:** global renamed NFMPlot to NetflowPlot; characters above U+007F written as escapes; number text no longer calls toLocaleString('en-US') per mark (about 25 microseconds a call in Chromium: a 2,000 dot scatter built in 52.7 ms, now 3.2 ms; same text on 600,025 values); a date text column reads each distinct date once; a plain number string skips the cleaning step; hexbin cells keyed by one number. Same scene, SVG and marks as the Netflow Map copy on 276 charts (23 types, 6 sizes, 2 themes). Race against Observable Plot, ECharts and Vega-Lite in the README.
