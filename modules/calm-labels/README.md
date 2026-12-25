# calm-labels

**Version 0.4.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (36 checks in Node, 8 in each browser); one Android phone ran the demo smoothly, by its owner's word; phone speed not measured

## What it is and how it works

Writes names beside dots on a canvas and keeps them calm while a map or chart moves. One file, no dependencies.

- While a map moves too fast to read, only the most important names come in; the rest wait until it slows down (`swift: false` turns this off).
- It looks about 0.4 seconds ahead and picks names for where the dots will be. Two names are let in together only if they stay apart on the way there.
- A name writes itself in letter by letter, from left to right. It stays on its dot and never changes size.
- A showing name stays until something is about to reach it, and folds away just in time.
- On a map, the 12 most important places in view get their room first. One of them that is in the way glides to a free side of its dot instead of leaving, and a new name never pushes out one that is showing.

For a still picture or a movie whose names sit beside the map, `CalmLabels.place` finds each name a spot once, with a line to its dot. Lines keep off other names, other dots and each other, and a setting says what to do when there is no room. For a film whose camera flies or tilts, `CalmLabels.film` plans every name's way through the whole film ahead of time. `CalmLabels.along` writes names that bend along roads.

## Why it exists

Names on maps and charts usually pop in and out while you move, and that is the part people notice. This grew out of a map tour whose first viewer called the names "jarring" and "like debris getting moved around".

**Where it helps**

- Your own canvas map with hundreds or thousands of named places.
- Networks and dot charts whose dots move.
- Films of a map, also with a moving, tilted camera.
- Highways, rail lines and trails that need their names along them.

**Not for:** a finished street map with tiles (use MapLibre), or names that must all show at once.

## Try it and test it

**Try it:** `demo.html`, a map of the lower 48 states with 4,000 cities and towns to drag, zoom and travel. After a trip it says how smooth it was on your device.
**Test it:** `node modules/calm-labels/test/run.js` (36 checks on the rules), and open `test/browser.html` in a browser (8 checks on what is really drawn).

## Use

On a map:

```js
var labels = CalmLabels.map(places);   // [{ text, x, y, p }], most important first
function frame(now) {   // the time the browser hands you: move the map by it, or the steps come out uneven
  // move the map, clear the canvas, draw your dots, then the names:
  var more = labels.draw(ctx, { x: x, y: y, k: k }, { w: w, h: h, dpr: devicePixelRatio, now: now, fg: '#222', bg: '#fff' });
  if (more) requestAnimationFrame(frame);
}
```

`x, y` are flat map units (project longitude and latitude first), the view's `x, y` is the place at the middle of the screen, and `k` is how many pixels one unit takes. `p` is importance, below 500; for cities `40 * Math.log10(people)` works well.

On a map drawn by [LFC-Gatlas](https://github.com/lfcfoundry/LFC-Gatlas), the city names are calm already: pass `calm: true` and your `places` to `openZoomMap`. To write your own names, add a layer, so they move in the same picture as the map:

```js
map.add({ smooth: true, draw(now) {   // now is the time of the frame
  // call labels.draw with map.tools.view and now, then put that picture on the map
  return moving;   // true while names are still being written
} });
```

`demo.html` is a full working example of this.

On a chart or network with up to a few hundred dots:

```js
var labels = CalmLabels();
labels.draw(ctx, [{ id: 1, x: 120, y: 80, r: 4, p: 10, text: 'Oslo' }], { w: w, h: h, dpr: devicePixelRatio, now: performance.now(), fg: '#222', bg: '#fff' });
```

Scale the canvas by `dpr` before you draw (`ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`); all places and sizes are in page pixels.

### Rules for names

Give each name its own look, or leave it out. `look` is asked once for every name; an empty answer means "as usual", and `null` means "don't show".

```js
var labels = CalmLabels.map(places, { look: function (place) { return place.p < 100 ? null : place.level === 'state' ? { color: '#8b1e1e', caps: true } : {}; } });
labels.look(newRule);   // change the rules later; names that stay keep their place
```

The answer may hold `color`, `size` (1.3 is larger), `weight`, `italic` and `caps`. For rules a person sets in a form, `CalmLabels.rules` turns a plain list into that function. A later rule wins:

```js
labels.look(CalmLabels.rules([
  { for: 'state', when: 'always', color: '#8b1e1e', caps: '1' },
  { for: 'city', when: 'people', op: 'under', value: '50k', show: '0' }
]));   // places carry level, people and value
```

### Names of whole areas

Give a place `wide` and `tall`, the room of its area in map units. Its name is written in the middle, only when it fits. In a tall area it can move one line down or up when a neighbor has the middle, so California and Nevada both keep theirs.

### Names with lines, for pictures and movies

```js
var spots = CalmLabels.place(labels, {   // [{ x, y, w, h, p }]: the dot, the room its longest text needs, importance
  w: 960, h: 720,                        // size of the picture
  avoid: [[0, 0, 230, 190]],             // boxes to keep clear: x, y, width, height
  busy: function (x, y) { return overTheMap(x, y) ? 1 : 0; },   // what names should rather not cover
  areaOf: function (x, y) { return whichCounty(x, y); },   // if the names are for areas: which label's area is here, or -1
  crowded: 'bend'                        // what to do when lines get in the way
});
spots.forEach(function (s, i) {
  if (!s.shown) return;
  s.parts.forEach(function (line) { ctx.beginPath(); line.forEach(function (p, k) { k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.stroke(); });
  ctx.fillText(text[i], s.x, s.y + s.h * .75);
});
```

Call it once, then draw the same spots in every picture of the movie: nothing moves. Size each label for its longest text, so a changing number still fits. If that number comes and goes, give the width of the lasting part as `fixed` (`{ x, y, w: 120, fixed: 62, h, p }` for "Comal" in "Comal +43%"): the line then always meets the name, never the empty room beside it. Draw all lines first and the names last.

If the names are for areas, such as counties, pass `areaOf`: for a point it gives the place in `labels` of the area that lies there, or -1. A name then sits inside its own area when it fits, and lines go around other named areas and wide of their dots when there is a way, so no line seems to point at the wrong place. `ctx.isPointInPath` answers it in one line.

| `crowded` | When a line gets in the way |
| --- | --- |
| `'bend'` (default) | The line bends around names. If it must still cross another line, it goes over it in a small bridge. |
| `'move'` | Lines stay straight; names move farther away. |
| `'break'` | The less important line stops for a short gap where it meets a name or a line. |
| `'hide'` | The less important name is left out. |

With very many names in a small space, `'bend'` and `'move'` can still leave a few lines in the way; `spots.crossings` counts them. `'hide'` leaves none.

### Names in a film with a moving camera

```js
var names = CalmLabels.film(labels, {   // [{ text, w, h, p }]: the text, the room it needs, importance
  w: 960, h: 600, from: 0, to: 20,      // size of the picture, seconds of the film
  at: function (i, t) { return onScreen(i, t); }   // where label i's place is at second t: [x, y], or null when out of sight
});
names.draw(ctx, t, { font: '600 18px system-ui' });   // for every picture: dots, lines and names
```

The whole film is known ahead, so each name gets one calm way through it: it stays beside its dot, glides to a better side when it must, and takes a line when it is crowded. The more important name has the better place. The same second always gives the same picture, so pictures can be drawn in any order. `names.at(t)` gives the plain numbers if you draw them yourself: `x`, `y`, `dot`, `line`, `faint`, `part` (how much is written, 0 to 1) and `shown`. A label may also hold `from` and `to` (seconds it is wanted) and `fixed`, as above. `avoid` takes boxes to keep clear, or a function of the time.

### Names along roads

```js
var roads = CalmLabels.along(lines);   // [{ text, xy: [x, y, x, y, ...], p }], flat map units
roads.draw(ctx, view, { w: w, h: h, dpr: devicePixelRatio, now: now, fg: '#333', bg: '#fff', keepOff: cities.boxes() });
cities.draw(ctx, view, o);             // place names from CalmLabels.map, drawn last
```

A name stands at a fixed spot of its road and bends with it. Zooming in adds names between the ones already there; a name that shows never slides along its road. Pieces of one road that meet end to end count as one. `cities.boxes()` gives the room of the place names, so that road names keep off them. A line may hold `size`, `ink` and `from`, the zoom (pixels per map unit) at which your map starts to draw that road.

## API

| Call | What it does |
| --- | --- |
| `CalmLabels.map(places)` | Names for a map that pans and zooms. Each place: `text`, `x`, `y`, `p`, and if you like `r` (size of its dot, 2), `size` (of the letters, 12), `ink` (color of a part in brackets). |
| `CalmLabels()` | Names for dots you place yourself each frame. |
| `draw(ctx, view or items, o)` | Draws one frame. Returns true while a name is still changing or the map has just moved. |
| `look(fn)` | Sets the rule for how each name looks and whether it shows; `null` takes it off. |
| `CalmLabels.rules(list)` | Turns a list of plain rules into that function. |
| `clear()` | Takes every name away at once, and lets the clock start again from anywhere. |
| `shown()` | The ids of the names that are showing (for a map, the row number in `places`). |
| `boxes()` | The room of every name that shows, as `[[x1, y1, x2, y2]]`. |
| `CalmLabels.film(labels, o)` | Plans names for a film with a moving camera, once. Gives `draw(ctx, t, look)` and `at(t)`. |
| `CalmLabels.along(lines, opt)` | Names that bend along lines. `draw`, `clear` and `shown` as above. `opt`: `size`, `every` (pixels between two names on one line, 420), `bend` (degrees a name may turn, 70), `cap` (most names at once, 60). |
| `CalmLabels.place(labels, o)` | Finds spots with lines for a still picture or a movie, once. Gives, in the same order, `x`, `y`, `w`, `h` (the text's box), `line`, `parts` (the pieces to draw) and `shown`. |

`o` needs `w`, `h`, `dpr`, `now` (milliseconds), `fg` (letters) and `bg` (their outline). It may hold `keepOff` (boxes to keep clear, such as buttons or a headline: `[[x1, y1, x2, y2]]`) and `dots` (more dots that names should not cover). For dots that travel, `pass: true` lets two names cross each other, with the younger one faint for that moment, and `land` (pixels) holds a new name back until its dot has nearly arrived. `stay: true` on an item keeps a followed name inside the picture. Every other field is explained above `draw` in the file.

A reader who asked their device for less motion gets plain fades and no glides.

## How it compares

The same trips over 8,000 US places on a map of 443 x 760 pixels, on a fixed clock in Chromium. MapLibre GL JS 6.23.1 used its own collision rules, 12 pixel letters and four sides per dot. A name counts once it is more than half drawn.

| Middle of three trips (Philadelphia to Boston, California, Houston to New Orleans) | calm-labels | MapLibre GL JS 6.23.1 |
| --- | --- | --- |
| Names that come and leave within a second, per second (smaller is better) | **4.0** | 39 |
| Pictures with two names touching (smaller is better) | **0%** | 32% |
| Ten biggest places in view that have their name (bigger is better) | 84.9% | **85%** |
| Names showing at once (bigger is better) | 51 | **64** |

So it is calmer, and it shows fewer names. MapLibre is a complete map engine, and this only writes names. Speed against MapLibre: not measured.

**Work per picture on the first trip, on the real clock** (average; smaller is better): Firefox 158 2.6 ms, ungoogled Chromium 156 1.2 ms, WebKitGTK 2.54.5 1.4 ms. Frame rate, middle: 61, 60 and 59 FPS. In the slowest 5% of pictures WebKitGTK fell to 46 FPS.

**Names with lines** (`place`), checked by a separate counter on 18 made-up sets of names on a 960 x 720 picture: with 7, 15 or 25 names no line runs through a name and no lines cross, under all four settings. The same spots came out in Firefox 158, ungoogled Chromium 156 and WebKitGTK 2.54.5. Longest time for one picture in any of the three: 0.27 seconds, once per movie.

**Names in a film** (`film`), a 20 second tilted flight over 34 US cities on 960 x 600, counted from the outside in all 1,200 pictures: no name touches another. The usual way, with every name to the right of its dot, has about 38 overlaps in each picture; it shows 28 names on average, `film` 21. Planning the film takes 2.9 seconds in Firefox 158, 2.4 in ungoogled Chromium 156 and 2.5 in WebKitGTK 2.54.5, once; drawing the names takes 0.9, 0.3 and 2.5 ms a picture.

**Names along roads** (`along`), a hard 17 second zoom over all US interstates and US highways on 960 x 600 at double sharpness: no name touches another or a city name. 204 names came and 35 of them left within a second. Middle time per picture: Firefox 158 3.9 ms, ungoogled Chromium 156 3.7 ms, WebKitGTK 2.54.5 11 ms. Not compared with other map engines yet.

## Prior art and credits

- Names that never blink while a map zooms: Ken Been, Eli Daiches and Chee Yap, ["Dynamic Map Labeling"](https://doi.org/10.1109/TVCG.2006.136) (2006).
- Choosing names along a path that is known ahead: Andreas Gemsa, Benjamin Niedermann and Martin Noellenburg, ["Trajectory-Based Dynamic Map Labeling"](https://arxiv.org/abs/1309.3963) (2013).
- Moves in stages: Jeffrey Heer and George Robertson, ["Animated Transitions in Statistical Data Graphics"](https://doi.org/10.1109/TVCG.2007.70539) (2007).
- Names with lines: the way around a box and the small bridge over a line come from our own [Mind Mapper](https://github.com/lfcfoundry/mind-mapper), moving two clashing names together from our netflow-layers module.
- Waiting names in fast movement and moving an area's name by a line were first built for [LFC-Gatlas](https://github.com/lfcfoundry/LFC-Gatlas); names that cross softly for [Netflow Map](https://github.com/lfcfoundry/netflow-map).
- All code here is our own. Demo data: US Census Bureau, 2020 Census and 2020 [cartographic boundary files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) (public domain).

## Limits

- It shows fewer names at once than MapLibre, mostly while the map moves fast.
- One line per name; no right-to-left writing checked. Road names are written letter by letter, so scripts whose letters join, such as Arabic, are not for `along`.
- `film` needs the whole camera way ahead of time; for a map a person moves, use `CalmLabels.map`.
- Three or more dots crowded together can leave one without a name.
- Letters use the system font.
- A screen reader does not see names on a canvas; give the page its own list.
- Not measured on phones.

## For AI agents

- Call `draw` once per picture with a clock that only goes forward. Keep one instance; making a new one each frame throws the names away.
- Keep calling `draw` while it returns true, and after every move of the map.
- Don't change the order of `places` in a living instance: the row number is the name's identity.
- `glide`, `first` and the other timing values inside the file are not public options and may change.
- To test, pass your own `now`; the same moves then give the same names. See `test/run.js`.
