# netflow-plot changelog

What changed in each version, newest first, in plain words. The full details (numbers, test runs, browsers) are kept privately by the maintainers. The API number goes up only when someone using an older copy could be affected.

## 2.24.0 · API 2 · 2026-12-31
- Fixed: a beeswarm chart never hides a row or draws a dot outside the picture; when dots cannot fit, columns count the rows and a note says so.

## 2.23.1 · API 2 · 2026-12-24
- Fixed: columns and words named like built-in words are kept, and Infinity counts as a missing value.

## 2.23.0 · API 2 · 2026-11-21
- A table of summaries can carry all the values too (full): the chart draws from the summaries by default while they are fine enough for its width (runs at most half a pixel wide), and precision 'high' draws from every value.

## 2.22.0 · API 2 · 2026-11-21
- New: a line chart straight from a packed file's summaries (lowest and highest value of every run of rows), with no column unpacked; a 1,000,000-point line takes 2.5 ms in Chromium 156 instead of 14
- The picture matches the one from all the values on 99.3% of pixels; highest, lowest, first and last values are exact

## 2.21.0 · API 2 · 2026-11-21
- New: netflow-plot-line.min.js, one small file that draws line charts only and needs nothing else: 21.6 KB gzipped, against 22.0 KB for uPlot's script
- Same line charts, character for character, as the full files; anything else gives a plain error

## 2.20.1 · API 2 · 2026-11-21
- A long line builds faster with exactly the same picture: a finished 100,000-point chart costs 3.2 ms in Chromium 156 (was 3.7 to 4.0); in Firefox 158 one chart alone reaches the screen in 14 to 20 ms (was 23 to 24)

## 2.20.0 · API 2 · 2026-11-21
- A line over 5,000 points is drawn as a filled band, one piece per pixel column, in place of a zigzag stroke; 97.5% of the pixels are the same and spikes are kept
- A finished 100,000-point line chart costs 3.3 to 4.0 ms in Chromium 156 and Firefox 158 (was 4.0 to 5.5); one chart reaches the screen in 12 to 13 ms in Chromium (was 17)

## 2.19.0 · API 2 · 2026-11-20
- A table can be given as columns, { name: array } with plain or typed arrays (what lfc-pack's unpackColumns returns); the chart is the same as from rows, and a 100,000-point line builds in about 4 ms instead of 5 (Chromium 156)
- A Voronoi chart with an infinite value no longer hangs

## 2.18.1 · API 2 · 2026-11-20
- A line chart of many points builds about 3 times faster (100,000 points: 15 to 5 ms in Chromium 156, 20 to 5 in Firefox 158, 21 to 10 in WebKitGTK 2.52.6); the chart is exactly the same

## 2.18.0 · API 2 · 2026-11-20
- A line over 5,000 points draws one to four points per pixel column (first, lowest, highest, last); it looks the same. 100,000 points build in 16 ms (was 43) in Chromium 156, 19 (57) in Firefox 158, 16 (67) in WebKitGTK 2.52.6

## 2.17.1 · API 2 · 2026-11-20
- A line chart of many points builds its drawing 2.5 to 3.5 times faster (100,000 points: 42 to 17 ms in Chromium); the chart is the same

## 2.17.0 · API 2 · 2026-11-11
- A real category named Other, Others or Others, average keeps its own bar, line or wedge and its own name; the folded rest gets a name no shown category has.
- Very small donut shares are drawn at least 1 px wide at the rim and say so when pointed at; their text keeps the true value.
- Small donuts (under about 200 px tall) keep a real ring instead of one a few px across or drawn inside out; the total leaves the hole when it would cover the ring; a share of 99.5% or more reads ">99%" while other shares exist.

## 2.16.1 · API 2 · 2026-11-08
- Big area charts build 9 to 11% faster sooner: pointing text is made when you point.

## 2.16.0 · API 2 · 2026-11-08
- New optional NetflowPlot.warm(): call it from an idle callback and the first charts are 18 to 45% faster to draw (7-13 ms of idle work).

## 2.15.0 · API 2 · 2026-11-08
- Three groups in mauve, light green and orange; keys name all of 3 or fewer groups

## 2.14.9 · API 2 · 2026-11-07
- Long line names wrap onto two lines instead of being cut off; a dot plot with thin rows shows every k-th name, smaller dots and spaced numbers.

## 2.14.8 · API 2 · 2026-11-07
- Line-end names stand in one column after the last line end.

## 2.14.7 · API 2 · 2026-11-07
- Dot plots sort by value and carry their values, clean look.

## 2.14.6 · API 2 · 2026-11-07
- Grouped charts never mix two name pairs, even names that hold the separator

## 2.14.5 · API 2 · 2026-11-07
- Line and area charts build faster; same picture

## 2.14.4 · API 2 · 2026-11-07
- Averages that sit close together show as dots, with ticks that differ.

## 2.14.3 · API 2 · 2026-11-07
- A tree picked by auto() is sized by its real measure, not by the parent numbers.

## 2.14.2 · API 2 · 2026-11-07
- One unit on a whole number axis.

## 2.14.1 · API 2 · 2026-11-07
- Line-end names 14 px apart and clear of the corner year.

## 2.14.0 · API 2 · 2026-11-07
- auto() lays bars sideways when long names would tilt.

## 2.13.0 · API 2 · 2026-11-07
- Full numbers below 100,000, tick decimals from the step, tidy key titles.

## 2.12.2 · API 2 · 2026-11-07
- Years before 1800 print as 1600, not 1,600, when the column is named year.

## 2.12.1 · API 2 · 2026-11-07
- The takeaway sentence writes percents like the chart.

## 2.12.0 · API 2 · 2026-11-07
- Bars and boxes now use the same mauve colors as every other chart (navy and red stay for bars below zero); the Others bar is light gray; busy line charts name each line.

## 2.11.0 · API 2 · 2026-11-07
- Auto bar charts with more than 25 names show the 10 biggest plus one bar for the rest, sideways; fractions between 0 and 1 are written as percents.

## 2.10.1 · API 2 · 2026-11-07
- A bar chart given the number as x and the names as y now draws sideways bars instead of an empty chart.

## 2.10.0 · API 2 · 2026-11-07
- Busy flow tables where places both send and receive draw as a chord; small ones stay Sankeys.
- Line labels no longer collide and share one precision; date axes get round ticks and no redundant name.
- A scatter squashed by a few far values says so; the key's +N more no longer covers a name.

## 2.9.0 · API 2 · 2026-11-07
- toSvg(rows) picks the chart; auto() says why; opt-in takeaway

## 2.8.0 · API 2 · 2026-11-05
- Axis names read like words: sales_total shows as Sales total, and one-letter column names (r, v) are left out.

## 2.7.0 · API 2 · 2026-11-05
- Line charts follow the clean look: no number axis or gridlines, first and last values on each line.

## 2.6.0 · API 2 · 2026-11-05
- Line charts name each line at its end instead of in a key row, crowded bar names show on two rows not every other name, years print as 2015, not 2,015, and a highlight keeps the other series faint in their own colors instead of gray.

## 2.5.0 · API 2 · 2026-11-01
- One call draws a picture: NetflowPlot.toSvg(rows) makes a bar chart of the first text and number columns; chart and drawing words share one options object.

## 2.4.0 · API 2 · 2026-11-01
- Bar and box charts now show their numbers on the bars and boxes instead of a number axis and gridlines, in calmer colors; crowded two-word names wrap instead of tilting.

## 2.3.0 · API 2 · 2026-11-01
- Bar and box labels now stay flat and easy to read, and only tilt when two labels would really touch; long names wrap onto two lines, every bar gets its name when they all fit, and tilted names never sit under the axis name.

## 2.2.0 · API 2 · 2026-11-01
- Charts take an optional highlight: one series (or one bar) keeps its color and is drawn on top, the rest turn gray.

## 2.1.0 · API 2 · 2026-11-01
- Charts take an optional title, subtitle and source in their options, drawn above and below the chart and in the SVG.

## 2.0.0 · API 2 · 2026-11-01
- Removed: the pie chart type (a pie request now draws bars); donut stays.

## 1.0.0 · API 1 · 2026-11-01
- First version: 23 plain chart types from a table's columns (bars to word clouds), drawn as netflow-scene drawing lists; the charts of Netflow Map's Charts tab.
