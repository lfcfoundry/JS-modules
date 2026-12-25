# calm-labels

**Version 0.1.3 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (9 checks in Node, 6 in each browser); one Android phone ran the demo smoothly, by its owner's word; phone speed not measured

## What it is and how it works

Writes names beside dots on a canvas and keeps them calm while a map or chart moves. One file, no dependencies.

- It looks about 0.4 seconds ahead and picks names for where the dots will be. Two names are let in together only if they stay apart on the way there.
- A name writes itself in letter by letter, from left to right. It stays on its dot and never changes size.
- A showing name stays until something is about to reach it, and folds away just in time.
- On a map, the 12 most important places in view get their room first. One of them that is in the way glides to a free side of its dot instead of leaving, and a new name never pushes out one that is showing.

## Why it exists

Names on maps and charts usually pop in and out while you move, and that is the part people notice. This grew out of a map tour whose first viewer called the names "jarring" and "like debris getting moved around".

**Where it helps**

- Your own canvas map with hundreds or thousands of named places.
- Networks and dot charts whose dots move.

**Not for:** a finished street map with tiles (use MapLibre), names along roads, or names that must all show at once.

## Try it and test it

**Try it:** `demo.html`, a map of the lower 48 states with 4,000 cities and towns to drag, zoom and travel. After a trip it says how smooth it was on your device.
**Test it:** `node modules/calm-labels/test/run.js` (9 checks on the rules), and open `test/browser.html` in a browser (6 checks on what is really drawn).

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

## API

| Call | What it does |
| --- | --- |
| `CalmLabels.map(places)` | Names for a map that pans and zooms. Each place: `text`, `x`, `y`, `p`, and if you like `r` (size of its dot, 2), `size` (of the letters, 12), `ink` (color of a part in brackets). |
| `CalmLabels()` | Names for dots you place yourself each frame. |
| `draw(ctx, view or items, o)` | Draws one frame. Returns true while a name is still changing or the map has just moved. |
| `clear()` | Takes every name away at once, and lets the clock start again from anywhere. |
| `shown()` | The ids of the names that are showing (for a map, the row number in `places`). |

`o` needs `w`, `h`, `dpr`, `now` (milliseconds), `fg` (letters) and `bg` (their outline). It may hold `keepOff` (boxes to keep clear, such as buttons or a headline: `[[x1, y1, x2, y2]]`) and `dots` (more dots that names should not cover). Every other field is explained above `draw` in the file.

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

## Prior art and credits

- Names that never blink while a map zooms: Ken Been, Eli Daiches and Chee Yap, ["Dynamic Map Labeling"](https://doi.org/10.1109/TVCG.2006.136) (2006).
- Choosing names along a path that is known ahead: Andreas Gemsa, Benjamin Niedermann and Martin Noellenburg, ["Trajectory-Based Dynamic Map Labeling"](https://arxiv.org/abs/1309.3963) (2013).
- Moves in stages: Jeffrey Heer and George Robertson, ["Animated Transitions in Statistical Data Graphics"](https://doi.org/10.1109/TVCG.2007.70539) (2007).
- All code here is our own. Demo data: US Census Bureau, 2020 Census and 2020 [cartographic boundary files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) (public domain).

## Limits

- It shows fewer names at once than MapLibre, mostly while the map moves fast.
- One line per name. No names along lines, no right-to-left writing checked.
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
