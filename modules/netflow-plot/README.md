# netflow-plot

**Version 2.24.0 · API 2**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

Part of [JS-modules](../../README.md). MIT License, Copyright (c) 2026 LFC Foundry.

## What it is and how it works

**Load order:** `netflow-scene.js`, then `netflow-plot.js` (this module draws through [netflow-scene](../netflow-scene/README.md)).

Plain charts from a table's columns: 22 chart types, drawn as the same drawing lists a [netflow-scene](../netflow-scene/README.md) map picture uses (rects, dots, curves, polys, labels).

- `make(rows, spec, options, NetflowScene)` reads the columns named in `spec` and returns a scene.
- One call draws a picture: `NetflowPlot.toSvg(rows)` returns SVG text (see Use). To draw it yourself, the scene works with any netflow-scene renderer or `NetflowScene.toSvg`. Themes, palettes and export are the map's own.
- `markAt(scene, x, y)` finds the bar, dot, slice or cell under the pointer, with the rows behind it and a tooltip text.
- No page, no DOM, no dependencies beyond netflow-scene.

## Why it exists

Netflow Map's Charts tab draws these charts from a map's table of items or links, with the map's own look and export. Keeping the chart code here means the app and any other page use one tested copy.

**Where it helps**

- Charts of a map's items or links, drawn with the map's look.
- Quick charts in an offline, single-file page.
- A chart picture that exports to SVG with its own key.

**Not for:** animated or interactive chart editing; it draws one chart from one spec.

## Use

Load `netflow-scene.js` first, then `netflow-plot.js`. One call, data only (since 2.9.0 the chart is picked from the shape of the rows; see below):

```js
// netflow-scene.js, then netflow-plot.js
svgElement.outerHTML = NetflowPlot.toSvg([{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }]);
containerDiv.innerHTML = NetflowPlot.toSvg([{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }]);   // the same call into a <div> you already have
svgElement.outerHTML = NetflowPlot.toSvg(rows, { type: 'line', x: 'day', y: 'sales', color: 'region', title: 'Sales' });
```

Name your own columns in the same options: `{ type: 'bar', x: 'Region', y: 'Sales', color: 'Channel' }` (rows straight from a CSV work; numbers written as text are read as numbers). `toSvg` returns SVG text (a string): put it in the page with `element.outerHTML = ...` or save it as a `.svg` file. `title` is optional: it draws a bold title above the picture and names the picture for screen readers; leave it out for none.

### A table as columns (since 2.19.0)

The table can also be given as columns, one array per column name, plain or typed, which is the shape `LfcPack.unpackColumns` returns:

```js
containerDiv.innerHTML = NetflowPlot.toSvg({ day: days, sales: sales }, { type: 'line', x: 'day', y: 'sales' });   // days, sales: arrays or Float64Array
```

The chart is the same as from the same table given as rows. With the type and columns named, nothing is turned into rows, so a long line is quicker: 100,000 points build in about 4 ms in Chromium 156 against 5 from rows. The chart picked for you, flows, trees and the takeaway text read rows, so for those the columns are turned into rows first. Nothing is written on your arrays, and `get` is not used with columns.

### A line from a file's summaries (since 2.22.0)

A packed file can keep, for every number column, the lowest and highest value of each run of rows (lfc-pack's pyramids: one pair per 256 rows). A line chart can be drawn from those alone, so the column is never unpacked:

```js
var svg = NetflowPlot.toSvg({
  t: { n: 1000000, bin: 256 },                                   // x is the row number: row count and rows per run are enough
  v: { min: lows, max: highs, first: 0.12, last: -345.2 }        // y: one low and one high per run (plain or typed arrays), and the column's first and last value
}, { type: 'line', x: 't', y: 'v' });
```

**Summaries by default, all values on request (since 2.23.0).** An app can hand over both, and the chart picks: add `full` to each summary, either the list of all values or a function that returns it (the function is called only when the values are needed, so nothing is unpacked otherwise).

```js
var data = { t: { n: 1000000, bin: 256 }, v: { min: lows, max: highs, first: 0.12, last: -345.2, full: function () { return unpack('v'); } } };
NetflowPlot.toSvg(data, { type: 'line', x: 't', y: 'v' });                       // default: from the summaries
NetflowPlot.toSvg(data, { type: 'line', x: 't', y: 'v', precision: 'high' });    // every value, the same chart as the full columns
```

The default draws from the summaries while every run is at most half a pixel wide on the chart (two runs or more per pixel of `width`), so nothing sits more than half a pixel from its place: under the one arcminute a sharp eye resolves, as a CSS pixel is about 1.3 arcminutes at arm's length. When the runs are wider than that and `full` is there, the chart is drawn from all the values. `precision: 'high'` always uses all the values and throws a plain error when there are none. When x is the row number it needs no `full`; an x summary with `min` and `max` does.

x may also be a summary of its own (`{ min, max }`, the first and last x of each run for a rising column). `first` and `last` put the right values at the line's two ends; without them the ends come from the first and last run. A run with no numbers has NaN for both. The summaries are read, never changed.

A 1,000,000-point line takes 2.2 to 2.5 ms in Chromium 156 against 14 from the two full columns (Firefox 158: 3 against 15 to 17; WebKitGTK 2.52.6: 4 to 6 against 17 to 19), and 5,000,000 points take 2.8 ms against 57. The picture matches the one from all the values on 99.26% of pixels (99.76% in WebKitGTK): highest, lowest, first and last are exact, and inside a run the line is its low-to-high band. It suits long columns, about two runs or more per pixel of chart width (500,000 rows at 256 rows per run on a 900 px chart); for shorter ones unpack the column. Summaries draw line charts only: another type, a color column, `auto()`, `guess()` and `takeaway()` throw a plain error. The small lines-only file leaves summaries out to stay under uPlot's size; use the full files for them.

### The small lines-only file (since 2.21.0)

`netflow-plot-line.min.js` is one file that draws line charts only: 53.5 KB, 22.5 KB gzipped as `netflow-plot-line.min.js`, about 2% over the 22.0 KB of uPlot 1.6.32's minified script (22.8 KB with its style sheet). It needs no other file, not even netflow-scene.

```html
<script src="netflow-plot-line.min.js"></script>
<script>
  el.innerHTML = NetflowLine.toSvg(rows, { x: 'day', y: 'sales' });                 // rows, or columns: { day: [...], sales: Float64Array }
  el.innerHTML = NetflowLine.toSvg(rows, { x: 'day', y: 'sales', color: 'region', title: 'Sales by region', theme: 'dark' });
</script>
```

`NetflowLine.toSvg(data, options)` takes the same data and the same line options as `NetflowPlot.toSvg` (x, y, color, agg, top, index, zero, smooth, highlight, palette, theme, width, height, title, subtitle, source, clean, percent, get) and returns the same SVG text, character for character. The type is always a line. Anything else, such as another chart type's option, `title: 'auto'` or a table of summaries, throws an error that says to use `netflow-plot.js` with `netflow-scene.js`.

It is made by a script, `test/make-line.js`, from `netflow-plot.js` and `netflow-scene.js`: the script draws 2,712 line charts, keeps the functions that ran and empties the rest, then minifies. The tests draw 1,472 more line charts on other data with both and fail if one differs or if the small file was not rebuilt after a change.

**After any change to `netflow-plot.js`, rebuild the small file** or the tests fail: `TERSER=/path/to/terser node modules/netflow-plot/test/make-line.js` (terser 5; `--check` only says whether the file is current). A change to `netflow-scene.js` needs a rebuild only when the tests say a line chart's picture differs.

### The chart picked for you (since 2.9.0)

With no `type`, `x` or `y`, `toSvg(rows)` looks at the columns and picks the chart a person would most likely pick:

- `from` and `to` columns: a Sankey (needs netflow-sankey.js; the 40 biggest links). When there are more than 40 links and most places both send and receive (flights between airports), a chord of the 40 biggest links instead, with the Sankey as the next pick (needs netflow-hierarchy.js and netflow-circular.js; since 2.10.0). `type: 'chord'` with `from`, `to` and `value` asks for one.
- A `parent` column: a treemap (needs netflow-hierarchy.js).
- Latitude and longitude: a scatter.
- A time column (dates, or a whole-number year column) with one value per time step: a line, one per group. When a value that adds up repeats per time step: the total per step.
- Two number columns: a scatter, colored by a small group column.
- One number and names: a bar.
- One number alone: a histogram.
- No numbers: the rows counted per group.

Month names (Jan, Feb) stay in order as categories. Columns named like `id`, `zip` or `code` are never read as values.

`NetflowPlot.auto(rows, options)` draws the same pick and also says why. It returns `{ svg, type, spec, why, others, takeaway, alt }`:

- `why` is a plain sentence, such as `it has a time column "date" with one "price" per time step for each "symbol"`.
- `others` holds up to three more good picks, each with its own `why`. A one-click change is `NetflowPlot.toSvg(rows, result.others[0].spec)`.
- `NetflowPlot.guess(rows)` gives the pick without drawing it.
- A scatter where nearly every point sits on one thin line, because a few values are far out, says so in `why` (since 2.10.0).

We checked it on 54 real public tables (vega-datasets). It picked a chart a person would accept for 39 of 39 tables used to set the rules. It also did so for 15 of 15 held-out tables that were labeled before the rules ran on them. The research prototype got 20 of 39 and 10 of 15. In 2.10.0 the three flight tables were relabeled to also accept a chord, after a visual review found their Sankeys a tangle.

### Tidier labels (since 2.10.0)

- A line's first value stays beside its line. One that would touch another is left out, and lines that start later get none.
- Values on a line chart share one precision: -0.1, 4.3 and -10.8, not -0.079, 4.31 and -10.8; 10M next to 144M, not 9.7M.
- Number and date axes use fewer, rounder ticks when labels would touch (2005, 2010; Jan 1855, Jul). The first month label carries its year. A date or year axis has no "Date" or "Year" name under it.
- The key row's "+N more" never sits on the last name.

On the 53 public tables of the contact sheet, touching label pairs went from 295 to 13 (measured with the browser's own text boxes in Chromium; most of the 13 are tilted labels, whose boxes the count reads unturned).

### Takeaway and screen-reader text (since 2.9.0, opt-in)

`NetflowPlot.takeaway(rows, spec)` returns `{ text, alt }`. `text` is one plain sentence worked out from the rows, such as "West leads sales total with 1,227, 14% more than East (1,080)". `alt` lists the values for a screen reader. `auto()` returns both as `takeaway` and `alt`. Since 2.14.2, a number axis uses one unit, set by its biggest number (0, 5k, 10k ... 40k; 0.5B, 1.0B), instead of 5,000 next to 10k. Since 2.14.0, `auto()` lays bars sideways when at least a third of the names are long (more than 12 letters) and they would not fit upright, so every name reads flat; the numbers under sideways bars thin out when two would touch. Since 2.13.0, values on a chart whose biggest value is below 100,000 are written in full (10,048 next to 8,287, not 10k), axis ticks closer than 1 apart keep their decimals (-118.4, -118.2), and the key title is tidied like axis names (Incumbent challenger status, not Incumbent_Challenger_Status). Since 2.12.1, when the chart writes its values as percents (fractions between 0 and 1), the takeaway does too and gives the gap in points, such as "A leads rate with 20.1%, 5.1 points more than B (15%)". Pass the chart's options as a third argument, `takeaway(rows, spec, options)`, so `percent: false` keeps plain numbers.

`title: 'auto'` draws the takeaway as the title. Nothing changes unless a call asks for it.

Because the numbers come from the rows, the sentence cannot claim what the data does not show:

- Ties, negatives, zeros and missing values are handled.
- A percent is given only on a base above zero that is at least a tenth of the bigger value. Otherwise the sentence says "3 times as much as" or gives both values.
- Column names read as words ("sales_total" reads "sales total").
- The wording is English only.

The steps below keep the scene, for pointing at marks.

## Use

```js
// netflow-scene.js first, then netflow-plot.js
var S = NetflowPlot.make(rows, { type: 'bar', x: 'region', y: 'sales', color: 'kind' }, { theme: 'dark', width: 900, height: 560 }, NetflowScene);
svgElement.outerHTML = NetflowScene.toSvg(S, 'Sales by region');
var hit = NetflowPlot.markAt(S, x, y);   // { rows, t } or null
```

- `rows`: plain objects. A column is read from `row.attrs[key]`, then `row[key]`; pass `options.get(row, key)` to read it another way.
- `spec`: `type` (one of `NetflowPlot.TYPES`), `x`, `y`, `color`, `size`, `agg` (`sum`, `mean`, `count`, `min`, `max`, `median`), `stack` (`stack`, `group`, `normalize`, `stream`, `none`), `horizontal`, `top` (bars: the N biggest plus one bar for the rest, named Others; for a value that does not add up, such as a rate, that bar is the average and is named "Others, average"), `bins`, `smooth` (moving average window), `index` (lines from 100), `cols` (parallel lines and scatter matrix), `sort` (`value`, `name`, `none`).
- Auto charts (since 2.11.0): a bar pick with more than 25 names and no values below zero becomes the 10 biggest plus Others, laid sideways so every name fits; pass `top: false` to keep every bar. Bar, dot and line charts whose values are all fractions between 0 and 1 (each bar one row or an average, and a name that is not a p-value, correlation, score or index) are written as percents; pass `percent: false` to keep plain numbers.
- Colors (since 2.12.0): bars and boxes use the same mauve-first colors as every other chart; a bar chart that goes below zero keeps navy above and red below. The Others bar of a top-N chart is light gray. Up to 16 lines are named at their ends when each has 14 px of height; with more, the key row comes back and the start values are left out.
- Three groups (since 2.15.0): when a chart has exactly three groups and uses the built-in colors, they are mauve, light green and orange, the three colors easiest to tell apart for every kind of color vision. Four or more groups, and any palette you choose, keep their usual order. A key with three names or fewer always shows all of them, shortening the names last.
- `options`: `theme`, `palette`, `width`, `height`, `get`, and the optional `title`, `subtitle`, `source`, `highlight`, and `frame: true` (or `theme: 'editorial'`) for the opt-in Economist frame: a small red tag at the top left and the source under the picture, with no rule above the source.
- Clean look (on by default): bar and box charts write their values on the bars (and inside stacked parts that have room) and the median over each box, with no number axis or gridlines, in a calm blue-first color set. When the values would not fit, the number axis comes back on its own. Line charts (since 2.7.0) have no number axis or gridlines either: each line's first value sits at its left end and its last value after its name at the right end; a single line also gets its high and low. `clean: false` keeps the number axis and gridlines.
- Title block (optional, off unless given): `title` (bold, top left), `subtitle` (under it) and `source` (small, under the picture), set in the `options` options. The block sits outside the picture, so nothing in the picture moves, and the SVG export draws it.
- `highlight` (optional): a series name from the `color` column (or, with no color column, one bar) keeps its color and is drawn on top; the rest turn one gray. Works on every type that colors by a column. A name that is not there changes nothing, and a highlighted name is never folded into Other.
- `NetflowPlot.warm()` (optional, since 2.16.0): call it from an idle callback, after `netflow-scene.js` has loaded. It draws four small made-up charts once and throws them away, so the engine has already optimized the drawing code when your first real chart comes. 7 to 13 ms of work; the first four charts then took 0.55 (ungoogled Chromium 156), 0.82 (Firefox 158) and 0.64 (WebKitGTK 2.52.6) of the time without it. Returns `true`, or `false` when `NetflowScene` is missing. Charts are the same with or without it.
- `NetflowPlot.NEEDS` lists which columns each type needs (a number, a category, text, or any).
- Helpers: `ticks`, `timeTicks`, `kde`, `normInv`, `voronoiCells`, `quant`, `fmtNum`.

**Chart types:** bar, line, area, scatter, connected, beeswarm, dotplot, hist, box, density, ridgeline, hexbin, heat, donut, radialbar, parallel, splom, qq, slope, marimekko, voronoi, words. A date column gives a calendar heat map.

**Beeswarm** never hides a row: dots get smaller, or sit side by side on their value, until every one fits. When they cannot fit (or there are more than 20,000 rows) the chart becomes columns that count the rows, and a note on the chart says so.

A chart colored by a column keeps a 44 px key row at the top, so its picture and SVG carry their own key.

## Limits

- A line over 5,000 points is drawn from each pixel column's lowest and highest point (first and last too), as a filled band at least 2 px thick (since 2.20.0; a stroked line before). A one-point spike is kept. Lines of 5,000 points or fewer draw every point as a stroke.
- Text sizes are estimated, not measured, so very long labels are cut with an ellipsis.
- A scatter of tens of thousands of dots makes one SVG element per dot, which is slow for a page to read; see the race below.

## How it compares

Rows to an SVG on the page, each library drawing the same rows (cloud test machine, median of 7, after 2 warm-up runs). netflow-plot is `make` plus `NetflowScene.toSvg` put into the page; Observable Plot 0.6.17 builds its SVG in the page; ECharts 5.6.0 uses its SVG renderer with animation off; Vega-Lite 5.21.0 compiles and renders to SVG with Vega 5.30.0. n/a means the library has no such chart built in. Firefox and WebKitGTK time in whole milliseconds.

**2,000 rows** (ms, lower is better; Chromium / Firefox / WebKitGTK)

<!-- title: At 2,000 rows netflow-plot is fastest on 5 of 7 chart kinds, up to 5.3 times faster -->
<!-- chart: libs=cols use=1,2,3,4 unit=ms -->
| Chart | netflow-plot | Observable Plot | ECharts | Vega-Lite |
|---|---|---|---|---|
| bar | 1.2 / 1 / 1 | 2.2 / 2 / 4 | 4.6 / 6 / 7 | 11.1 / 12 / 12 |
| line | 4.9 / 4 / 6 | 4.1 / 6 / 9 | 6.9 / 8 / 13 | 18 / 28 / 29 |
| scatter | 16 / 14 / 16 | 11.6 / 12 / 18 | 35.2 / 39 / 65 | 47.7 / 48 / 47 |
| hist | 1.2 / 1 / 2 | 2 / 3 / 3 | n/a | 6.9 / 12 / 12 |
| box | 1.3 / 1 / 2 | 6.9 / 6 / 9 | n/a | 13.6 / 21 / 22 |
| hexbin | 6.6 / 8 / 10 | 5.3 / 6 / 8 | n/a | n/a |
| density | 5.4 / 5 / 9 | n/a | n/a | 21.2 / 29 / 24 |

**20,000 rows** (ms, lower is better; Chromium / Firefox / WebKitGTK)

<!-- title: At 20,000 rows netflow-plot is fastest on 5 of 7 kinds; scatter takes 2.5 times as long -->
<!-- chart: libs=cols use=1,2,3,4 unit=ms -->
| Chart | netflow-plot | Observable Plot | ECharts | Vega-Lite |
|---|---|---|---|---|
| bar | 3.7 / 5 / 5 | 3.7 / 6 / 8 | 4.4 / 8 / 13 | 9.9 / 21 / 22 |
| line | 11 / 15 / 15 | 10 / 13 / 26 | 9.2 / 14 / 16 | 30.9 / 56 / 70 |
| scatter | 129.4 / 206 / 179 | 84.7 / 126 / 165 | 40.2 / 108 / 72 | 295.1 / 298 / 402 |
| hist | 2.2 / 3 / 4 | 7.2 / 7 / 12 | n/a | 13 / 19 / 28 |
| box | 7.2 / 5 / 9 | 45.7 / 41 / 55 | n/a | 44 / 53 / 77 |
| hexbin | 11.8 / 14 / 16 | 19.6 / 19 / 23 | n/a | n/a |
| density | 12.5 / 10 / 20 | n/a | n/a | 138.2 / 221 / 104 |

netflow-plot is the fastest of the four on bars, histograms, box plots and density charts at both sizes (at 20,000 rows it ties Observable Plot on bars in Chromium). Lines take up to 1.2 times the fastest library's time. Hexbins are the fastest at 20,000 rows and take 1.25 to 1.33 times Observable Plot's time at 2,000. Scatters are slower: at 2,000 rows up to 1.4 times Observable Plot (faster in WebKitGTK), and at 20,000 rows 1.9 to 3.2 times ECharts. Most of that time is the page reading 20,000 dots of SVG text; building the chart itself takes about 6 ms.

## Prior art and credits

The code is Netflow Map's own (LFC Foundry); no code from other projects. The chart types are the common ones of plotting libraries; the Voronoi cells are cut by half-planes with a grid of nearby dots, a textbook method.

## For AI agents

One file, global `NetflowPlot` (also `module.exports`). Load netflow-scene first and pass it as the fourth argument. Tests: `node modules/netflow-plot/test/run.js` (314 checks: every type at 0, 1, 7 and 2,000 rows and with missing columns draws finite shapes; pointer lookup; ticks, density and the normal quantile).
