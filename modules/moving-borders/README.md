# Moving Borders

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (drawing, 11 checks each), Node (planning, 18 checks); Chromium on the real 3D land; not run: phones

## What it is and how it works

Shows land changing hands as a front that moves over the map, instead of one picture fading into another. One file, no dependencies. The planning half runs anywhere; the painter needs WebGL2.

- You give outlines of zones, who holds each one at each moment, and how each change happens.
- It works out, for every spot of land, when that spot changes hands (0 to 1).
- One number then draws any picture of the change. The border moves; the coast and the hills stay.
- Closer, sharper pictures of a smaller area can lie on top and fade in when the camera dives.

## Why it exists

Our first long history film worked this out with a Python helper and drew it with code tied to that film. This is both halves, in plain JavaScript, with no story in them.

## Use

```js
const box = [0, 0, 16, 9];      // west, south, east, north
const moments = [{ west: 'Red', middle: 'Blue', east: 'Blue' }, { west: 'Red', middle: 'Red', east: 'Blue' }];
const plan = MovingBorders.plan({ box, perDegree: 40, zones, moments, changes: [{ moves: [{ zone: 'middle', during: [0, 1] }] }] });
const pictures = moments.map(moment => MovingBorders.paint(plainLand, { box, zones, moment, colors: { Red: '#b2402a', Blue: ['#35589c', 0.6] } }));
const map = MovingBorders.painter(canvas.getContext('webgl2'));
await map.add({ box, pictures, when: plan });
map.draw({ a: 0, p: 0.4, view: box });      // picture 0, with 40 percent of the change to picture 1 done
```

**How a change happens** (one entry per step between moments)

| Entry | What it does |
|---|---|
| nothing, or `{}` | land falls from the side its new owner already holds (a new owner with no land needs `from`) |
| `{ from: [lon, lat] }` | spreads from a place, or from several: `[[lon, lat], ...]` |
| `{ along: [[lon, lat], ...] }` | follows a road, like a marching army |
| `{ moves: [{ zone, during: [0, 0.4], from }], rest: [0.5, 1] }` | zones fall one after the other; `rest` is when every other change happens |

`from` and `along` also take `during`.

**Calls**

- `plan({ box, perDegree, zones, moments, changes, reach, soft })`. Zones are GeoJSON or rings of `[lon, lat]`. In a moment, later zones win where two overlap, and a zone given to `null` stays nobody's. `reach` (0.35 degrees) fills narrow gaps and coasts with the nearest owner, so no bare strip stays along the sea. Ready-made grids of numbers work as moments too, with `w` and `h`.
- `paint(picture, { box, zones, moment, colors, land })` tints and outlines each owner's land on a plain picture. `land(i)` says how much dot `i` is land, so the sea keeps its color.
- `painter(gl, { place, glow, warm })`, then `await add({ id, box, pictures, when, soft })`, `under(box, color)`, `draw({ a, p, show, view })` and `free()`. `show: { near: 0.5 }` makes the sheet called `near` half see-through. `draw` gives the number of sheets it had to leave out because a picture is missing.
- `place` turns `[lon, lat]` points into another map's own flat units; then pass `M` and `A` to `draw` instead of `view`.

With Narrative Camera, `changes([...], 1.01)` gives `a` and `p` for any second. The extra 0.01 carries the front off the map at the end.

**In LFC-Gatlas's map engine,** `gatlas-layer.js` plugs it in as a layer, also under the 3D land. Its first lines show how. Call the map's `redraw()` after `set(...)`.

## Limits

- Places are `[longitude, latitude]`. Across the date line, write longitudes that run on past 180.
- Land outside every zone (gaps, coasts) joins the nearest zone in `moves` within 0.6 degrees. On a map of a small area, give such strips a zone of their own.
- An owner without a color in `paint` keeps the plain land, without a warning.
- Every picture of a sheet must cover the same box. They stay in graphics memory, so give `null` for moments you don't need yet.
- The order comes from distance, not history. Put the real dates in `during`.
- `view` shows plain longitude and latitude. For a real map projection use `place`.
- In a narrow strait the nearest owner may be the one across the water. Name such strips as zones of their own.
- `paint` is meant for getting pictures ready, not for every frame.

## Try it and test it

`demo.html` plays a made-up island with three kinds of change. `node test/run.js` checks the planning, and `test/browser.html` checks the real dots in a browser.

## For AI agents

Keep story facts in `zones`, `moments` and `changes`. Draw with `a` and `p` only; never step a picture forward from the last one. A misspelled zone, or a zone that does not change hands in that step, fails at once and is named.

## Credits

All code is ours. The nearest-land search uses the distance method of Pedro Felzenszwalb and Daniel Huttenlocher ([Distance Transforms of Sampled Functions](https://theoryofcomputing.org/articles/v008a019/)).
