# calm-labels developer changelog

What changed in each version, newest first, for developers, in three depths: Quick (what changed and whether old code breaks), Details (API, numbers with the browser named, how to upgrade) and Deep (design reasons, tests, what was tried). Users read CHANGELOG.md. The API number goes up only when someone using an older copy could be affected.

## 0.6.0 · API 0 · 2027-01-02

### Quick
New option `host` for `CalmLabels.map`: nothing is drawn; `list`, `work`, `busy`, `wearing`, `firm` and `places` answer the map's own drawing. Needed: `zoom` and `measure`; the rest is optional. Old calls run unchanged.

### Details
For an engine that settles overlaps itself, `each(x0, y0, x1, y1, k, f)` hands out every candidate with the zoom it starts at, its side and its look, and `seat(place, side, look)` gives its box; neighbors of names set by hand may touch there, `list` leaves those out. Also: `again(f)` (the letters changed, or the scale by f), `near(text, x, y, far)`, `start(key)`, `coat(key)`, `firmly(key)`, `where(key)`, `plain()`, `held()`. `CalmLabels.ranges.offs(box, side)` gives the middle of a name on a side. With `host`, `edit(key, { kept: true })` keeps a name from .3 of the zoom at hand on without changing it. Without `host`, `find` also finds a renamed place by its old name; nothing else differs.

### Deep
Taken from the LFC-Gatlas map, where it runs over 32,063 places. Against 0.5.1 without `host`: 1,400 pictures of a moving map with edits, rules, steps back and a reload, and twelve trips with random changes, all drawn the same. While zooms are worked out again after an edit, the old ones stay in use and `list` leaves out what would touch; names set by hand come first, so a change shows at once. A new list of places keeps the zooms of places that stay, by key. Repaired against map 2027.01.02.1350: with a name of one's own on the map, a new list of the same length lost the keys of all other places.

## 0.5.1 · API 0 · 2027-01-02

### Quick
Added names hold their room from `from` on (left out: .7 of the zoom at hand). New looks `by`, `small`, `large`. Place fields `note`, `short`, `values`. Editor options `measures` and `more`. Old calls run unchanged.

### Details
`find` gives `note` and `from` too. `from` of an added name is kept per shared unit, so a file works on a map with other units. `CalmLabels.ranges` gives the same zooms and sides as before, bit for bit, on 4,000 and 31,017 places, in a third and about a quarter of the steps.

### Deep
Ranges: names are kept in one flat grid per doubling of their start zoom, so a new name only meets those that can touch it; the one most in the way is asked first. `plan` asks a grid whose cells list names by start zoom instead of walking all names in every plan. Adding a name no longer builds all others again.

## 0.5.0 · API 0 · 2027-01-02

### Quick
`CalmLabels.map` now gives every name one zoom from which it shows and one side, worked out ahead. New: looks, rules, changes by hand, undo, save and load on the same object, and the panel `calm-labels-editor.js`. Old calls run unchanged; `ranges: false` keeps the old way of choosing. `draw` returns true until the zooms are worked out.

### Details
New on a map: `wear`, `style`, `rules`, `edit`, `move`, `add`, `remove`, `undo`, `redo`, `can`, `save`, `load`, `hit`, `pick`, `get`, `box`, `find`, `place`, `wears`, `ranges`, `resting`, `refresh`. New looks: `font`, `px`, `spacing`, `edge`, `edgeWidth`, `shadow`, `plate`, `plateRound`, `second`, `secondSize`, `secondColor`. Sides: 0 right, 1 left, 2 above, 3 below, 4 to 7 corners, 8 to 10 area names, 11 to 14 above and below moved by a quarter of the width, 15 by hand. Names gone within a second, six kinds of trips to or at four cities, 4,000 places, 0.4.0 to 0.5.0: 1536 x 864 whole country 210 to 58, two steps 278 to 24, zoom out 108 to 7, pan 83 to 0, hard pinches 420 to 161, zoom on the pointer 288 to 0; 412 x 800 250 to 42, 421 to 44, 224 to 11, 64 to 0, 584 to 91, 381 to 0 (Firefox 158; ungoogled Chromium 156 within one). Mean names showing while moving on 412 x 800: two steps 84.5 to 53.6, pointer 53.0 to 29.1, hard pinches 31.4 to 20.8. Longest `draw` of a trip, middle of 4 runs, turns taken: whole country Firefox 158 3.39 to 5.15 ms (173 to 364 names), Chromium 2.23 to 1.46; two steps 3.78 to 3.11 and 2.54 to 1.20. Chromium also showed 2 to 3 pictures late by one refresh at the start of the whole-country trip (364 names), 0.4.0 none. Any setting changed 60 times a second: 95 of 100 pictures under 4.3 ms, longest 10.0 (Firefox) and 6.2 ms (Chromium). WebKitGTK 2.54.5: works, not timed.

### Deep
Been, Daiches and Yap's active ranges, worked out greedily by importance in a grid of cells and counted in comparisons instead of milliseconds, so the same trip always looks the same. Tried and dropped: a 3 px gap (names at rest fell 22 to 35% on a phone-sized map), eight sides instead of twelve, timing the work by the clock. Edge names take a free side only at rest and slide back when a neighbor needs the room. A name is let in only if it will last half a second of the zoom and stay inside the picture for a second; a pause between two pinches still counts as zooming (before that, hard pinches were worse than 0.4.0: 420 to 589). While a control is dragged, the old zooms are used, scaled by the largest growth, and the new ones are worked out five pictures after the last change. Changes live in one plain object that is never changed in place, so a step back is the object from before. `load` takes only settings of the right sort.

## 0.4.0 · API 0 · 2026-12-25

### Quick
New `CalmLabels.film`, `CalmLabels.along` and `boxes()`. Names slide on and off whole screen dots instead of jumping. Old code runs unchanged; `draw` returns true for about 0.4 s longer after a move.

### Details
`film(labels, { w, h, from, to, at(i, t), avoid, pad, gap, step, slide, write })` gives `at(t)`, `draw(ctx, t, look)`, `left`, `runs(i)`. `along(lines, { size, join, every, apart, bend, cap, write, weight })` gives `draw(ctx, view, o)`, `clear`, `shown`; `o.keepOff` takes `labels.boxes()`.

### Deep
Film: 56 spots per dot plus hidden, sampled every 0.1 s, cheapest way through time by dynamic programming, 3 rounds by importance; a less important name counts 0.12 in the price, a dot whose name is hidden 120 (without it a neighbor's dot could stay covered for good: 18.9 to 20.6 names shown, names over a strange dot 3.0 to 0.5 per picture). Steps become glides by a cosine mean over 1 s. Along: spots at the middle, quarters and so on, choice for 0.38 and 2 s ahead, at most 160 layouts per tick. Road names under a second in the test zoom: 205 of 450 in the first build, 35 of 204 now. Pictures of turned letters took 10 to 30 times as long as writing them in all three browsers (34 ms a picture in Firefox); a finished name is now one picture, made again when its bend changed by 0.34 px, at most five at a time. Shake: names rounded to whole dots the moment they rested; now eased over 0.22 and 0.26 s (repair first made for LFC-Gatlas); sudden steps in the new check 17 to 0. Ordinary map names, 4,000 places on 1000 x 700, 0.3.1 to 0.4.0, versions taking turns: Firefox 158 5.17 to 5.09 ms, ungoogled Chromium 156 5.92 to 5.72 (middle of 7), WebKitGTK 2.54.5 19.8 to 18.0 (middle of 3).

Tested in: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (36 checks in Node, 8 in each browser); not run: phones

## 0.3.1 · API 0 · 2026-12-25

### Quick
`place` takes `areaOf`. Without it every spot is the same as in 0.3.0 (240 made-up sets, all four settings).

### Details
`areaOf(x, y)` gives the index in `labels` of the named area at a point, or -1. Read once per 8 pixels. Labels then sit in their own area when they fit; lines and names avoid other named areas, and lines keep 24 pixels from other dots when they can.

### Deep
Reason: in a film of 13 Texas counties one line ran across a named neighbor beside its dot and seemed to point there. Costs: 2 per pixel plus 80 per entry over another named area, up to 162 near another dot, 8 per grid point of a name on another named area. Nine map pictures with 5 to 24 names, 0.3.0 against 0.3.1 with `areaOf`: other named areas crossed 31 to 8; lines still in the way 2 to 1. A 16-pixel halo was tried: worse (17 areas, 5 in the way). Same spots in all three browsers. All nine pictures together, middle of 5 rounds, versions taking turns: Firefox 158 2037 to 1768 ms, ungoogled Chromium 156 2013 to 2017, WebKitGTK 2.54.5 2199 to 1904.

## 0.3.0 · API 0 · 2026-12-25

### Quick
Label work from LFC-Gatlas and Netflow Map brought into the module. New options; one change in behavior: maps hold back new names in very fast movement (`swift: false` gives 0.2.0's names).

### Details
`look` option and `labels.look(fn)`; `CalmLabels.rules(list)`; places take `wide`, `tall`, `level`, `people`, `value`; items take `stay`, `wide` and sides 8 to 10; `draw` takes `pass`, `land`, `swift`.

### Deep
Swift: over .9 screens a second or a zoom that doubles in .6 s, until slow for 110 ms. Names that came and went within a second, simulated trips over 4,000 places: quick zoom in 189 to 70, quick zoom out 41 to 35, flicks 200 to 179, calm trip 21 and 21; names on screen in the quick zoom in 58.9 to 48.0 on average. With `swift: false` all five trips gave the same counts as 0.2.0. Time per picture, 4,000 places on 1000 x 700, 0.2.0 to 0.3.0 (middle of 5 runs in Firefox and Chromium, 7 in WebKitGTK, versions taking turns): Firefox 158 steady 5.98 to 5.06 ms, zoom 5.71 to 3.34; ungoogled Chromium 156 7.06 to 7.06, 7.25 to 4.84; WebKitGTK 2.54.5 2.02 to 1.77, 1.54 to 1.17. The zoom gain comes from the names held back.

Tested in: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (21 checks in Node, 6 in each browser); not run: phones

## 0.2.0 · API 0 · 2026-12-25

### Quick
New `CalmLabels.place(labels, o)`: one-time placement with leader lines. `CalmLabels()` and `CalmLabels.map` are unchanged.

### Details
Labels: `x`, `y`, `w`, `h`, `p`, `fixed`. `o`: `w`, `h`, `pad`, `avoid`, `busy`, `crowded` ('bend', 'move', 'break', 'hide'), `gap`, `reach`, `work` (most pair checks, 4e6). Result has `.crossings`: pairs still in each other's way.

### Deep
Each name gets up to 420 spots (8 beside the dot, the rest on a grid with straight or bent lines). Cost: line length plus its square over 400, map covered, other dots covered or passed. Pairs: name on name 9000, line through name 3000, lines crossing or touching a dot 1500. Up to 16 fixed orders, each improved name by name and then pair by pair (the neighbor swap of netflow-layers). 'bend' then routes leftover lines over the corners of the names in the way (Mind Mapper's route.js), at most 35% longer, and bridges what still crosses. Spots are identical in the three browsers. Texas counties: 7, 24 and 36 names tried.

Tested in: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (16 checks in Node; 16 sizes and settings in each browser); not run: phones

## 0.1.3 · API 0 · 2026-12-25

### Quick
Pinch zoom works in the demo; new README section for LFC-Gatlas maps. The module itself is unchanged.

### Deep
The map engine in the demo had a semicolon in place of a comma in its two-finger handler, so every pinch threw "zz is not defined" and the map did not zoom. Checked with a real two-finger touch in phone mode: errors before, none after.

Tested in: ungoogled Chromium 156 (pinch in phone mode; 9 checks in Node); not run: phones

## 0.1.2 · API 0 · 2026-12-24

### Quick
The demo moves evenly: its map is drawn by LFC-Gatlas and follows the frame time. The module works as before; its example does the same.

### Deep
Demo at 1536 x 827, sharpness 1.25, first zoom of the trip (4.6 s), one run each. How far one step of the zoom is from its neighbors, slowest 5% and worst: Firefox 158 23 and 64% to 0 and 2%; ungoogled Chromium 156 89 and 122% to 0 and 3%; WebKitGTK 2.54.5 (1024 x 730) 6 and 22% to 0 and 2%. Cause: the demo placed the map by performance.now() when its drawing began, not by the time of the frame. Work per picture: Firefox 3.6 to 1.3 ms, Chromium 1.5 to 1.3 ms (late pictures 96 to 62), WebKitGTK 4.2 to 5.6 ms (worst picture 10 to 37 ms). The page grows from 193 to 509 KB (about 95 to 240 KB zipped), and needs WebGL2: there is no plain drawing any more. The map is drawn by LFC-Gatlas 2026.12.24.2246 with the states as its one level; dots and names are a layer in the same picture.

Tested in: Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (9 checks in Node; demo buttons, drag, trip and rest in each browser); not run: phones

## 0.1.1 · API 0 · 2026-12-24

### Quick
New names are held against their neighbors only (a grid), and letter widths are added up instead of measured name by name.

### Deep
New names are held against their neighbors only (a grid), and letter widths are added up instead of measured name by name. Longest choice of names on the demo's trip at 1536 x 827, sharpness 1.25: 9.9 and 10.2 to 4.5 and 5.7 ms in ungoogled Chromium 156; Firefox 158 5.1 and 4.5 to 7.7 and 3.4 ms, no clear change in the longest, while the next longest fell from about 4.6 to 2.9 ms. Work per picture in the map race, average of two runs: Firefox 158 2.74 to 2.59 ms, Chromium 1.31 to 1.22 ms (old side one run), WebKitGTK 2.54.5 1.38 ms. The grid picks exactly the same names (two flights of 960 pictures); the summed letter widths move names that leave within a second from 4.1 to 4.4 a second on the Philadelphia trip and 3.2 to 3.3 on Chicago. clear() also resets the clock. Demo: land, state lines and dots by WebGL2, with a plain canvas where that is missing or slow; work per picture, whole demo at laptop size in Firefox 158 4.8 to 3.0 ms; loading screen of about 1.5 s warms up the first moves. Not run: phones.

## 0.1.0 · API 0 · 2026-12-24

### Quick
New module: CalmLabels() for dots you place yourself, CalmLabels.map() for a map that pans and zooms.

### Details
Names that come and leave within a second, middle of three trips over 8,000 places: 4.0 a second, MapLibre GL JS 6.23.1 39. Names touching: 0% of pictures against 32%. Names showing at once: 51 against 64. Work per picture: 2.9 ms in Firefox 158, 1.5 ms in ungoogled Chromium 156, 1.7 ms in WebKitGTK 2.54.5.

### Deep
Two rules came last and only apply to maps: showing names are judged before newcomers, and the 12 most important places in view may glide to a free side of their dot. Together with looking further ahead they cut names that leave within a second from 7.4 to 3.9 a second over five trips, two of them never tuned on, for 2% fewer names on screen (5% on the worst trip). Letting every name glide was tried and dropped: 6 to 8 glides a second, more movement than it saved.
