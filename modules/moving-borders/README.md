# Moving Borders

**Version 0.2.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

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
| `{ together: true }` | for front lines with dates: the front leaves one line and reaches the next all at once, long and short stretches together |
| `{ moves: [{ zone, during: [0, 0.4], from }], rest: [0.5, 1] }` | zones fall one after the other; `rest` is when every other change happens |

`from`, `along` and `together` also take `during`.

**Calls**

- `plan({ box, perDegree, zones, moments, changes, reach, soft })`. Zones are GeoJSON or rings of `[lon, lat]`. In a moment, later zones win where two overlap, and a zone given to `null` stays nobody's. `reach` (0.35 degrees) fills narrow gaps and coasts with the nearest owner, so no bare strip stays along the sea. Ready-made grids of numbers work as moments too, with `w` and `h`.
- `paint(picture, { box, zones, moment, colors, land })` tints and outlines each owner's land on a plain picture. `land(i)` says how much dot `i` is land, so the sea keeps its color.
- `painter(gl, { place, glow, warm })`, then `await add({ id, box, pictures, when, soft })`, `under(box, color)`, `draw({ a, p, show, view })`, `swap(id, pictures)` and `free()`. `show: { near: 0.5 }` makes the sheet called `near` half see-through. `draw` gives the number of sheets it had to leave out because a picture is missing.
- `place` turns `[lon, lat]` points into another map's own flat units; then pass `M` and `A` to `draw` instead of `view`.

With Narrative Camera, `changes([...], 1.01)` gives `a` and `p` for any second. The extra 0.01 carries the front off the map at the end.

**A war front with dates**

```js
const box = [0, 0, 16, 9];
const zones = { all: [[0, 0], [16, 0], [16, 9], [0, 9]], june: [[0, 0], [4, 0], [4, 9], [0, 9]], fall: [[0, 0], [9, 0], [7, 9], [0, 9]], winter: [[0, 0], [11, 0], [12, 9], [0, 9]] };
const moments = ['june', 'fall', 'winter'].map(held => [['all', 'Blue'], [held, 'Red']]);     // one per date; later entries win
const plan = MovingBorders.plan({ box, zones, moments, changes: [{ together: true }, { together: true }] });
const front = MovingBorders.front(plan, 'Red');                      // Red's line against whoever it trades land with
const plainLand = { width: 1280, height: 720, data: new Uint8ClampedArray(1280 * 720 * 4).fill(150) };      // your map picture
const pictures = moments.map(moment => MovingBorders.paint(plainLand, { box, zones, moment, colors: { Red: '#b2402a', Blue: '#35589c' } }));
const map = MovingBorders.painter(canvas.getContext('webgl2'), { warm: 0 });
await map.add({ box, pictures, when: plan, front });
const clock = MovingBorders.calendar([{ date: '1941-06-22', at: 2 }, { date: '1941-09-30', at: 6, until: 8 }, { date: '1942-02-01', at: 12 }]);
const arrow = front.follow([[1, 5], [14, 5]], { ahead: 0.1 });      // a road that starts on Red's land
const now = clock.at(5);                                             // second 5: { a, p, day, month, year }
map.draw({ ...now, view: box, lit: 1 });                             // the line glows, moving or not
const share = arrow(now);                                            // how much of the road the arrow has walked
```

- `front(plan, who, { against })`. `who` can be several names that count as one side. Borders with neighbors who never fight are left out. `front.at([lon, lat], now)` says how many degrees a place is from the front; below 0 is held.
- `follow(road, { ahead, soft, from, where })` takes points or a Narrative Marks road (`where` turns its points into `[lon, lat]`). It must start on land the side holds. The head never runs backward: when the front falls back it waits. `from: 2` is for an army that sets off at the third moment. In a Narrative Marks list: `{ kind: 'arrow', road, share: t => arrow(clock.at(t)), ... }`.
- `calendar(stops, { gentle })` keeps the front, the arrows and the date on one clock. `until` holds a date.
- `lit` (brightness, 0 to 1) and `thick` (dots) belong to `draw`. For this line alone, give `painter` `warm: 0`; `glow` is the color of its halo and `core` of its middle.
- Under 3D Land the sun would dim the line. Draw once without `lit` for `picture`, then once with `lit: 1, lightOnly: true` for `shine`.
- `paint(..., { stripes: [{ who: 'Red', on: ['blueHome'], color: '#9a9896', line: '#5f5d5b', thick: 4, every: 11, slant: 45 }] })` gives occupied land its own gray with fine lines, and keeps its old border in sight. `color` is the gray, `line` the color of the lines, `thick` their width and `every` their distance in dots, `slant` their angle in degrees. Also `strength` (how much the gray hides the map) and `border` (a color, or `null` for none). Only `who` is needed.
- `map.swap(id, pictures)` shows new pictures at once, for settings a person changes while watching.
- `front.html` lets anyone set all of this by hand and copy the result.

**In LFC-Gatlas's map engine,** `gatlas-layer.js` plugs it in as a layer, also under the 3D land. Its first lines show how. Call the map's `redraw()` after `set(...)`.

## Limits

- Places are `[longitude, latitude]`. Across the date line, write longitudes that run on past 180.
- Land outside every zone (gaps, coasts) joins the nearest zone in `moves` within 0.6 degrees. On a map of a small area, give such strips a zone of their own.
- An owner without a color in `paint` keeps the plain land, without a warning.
- Every picture of a sheet must cover the same box. They stay in graphics memory, so give `null` for moments you don't need yet.
- The order comes from distance, not history. Put the real dates in `during`.
- `together` measures straight lines, also over water and mountains, and moves evenly between two dates. Give a date in between where that is wrong.
- `follow` uses the first spot of the road that is not held yet. Let a road run against the front, not along it.
- `view` shows plain longitude and latitude. For a real map projection use `place`.
- In a narrow strait the nearest owner may be the one across the water. Name such strips as zones of their own.
- `paint` is meant for getting pictures ready, not for every frame.

## Try it and test it

`demo.html` plays a made-up island with three kinds of change, and `front.html` a dated war front with its stripes and its line to style. `node test/run.js` checks the planning, and `test/browser.html` checks the real dots in a browser.

## For AI agents

Keep story facts in `zones`, `moments` and `changes`. Draw with `a` and `p` only; never step a picture forward from the last one. A misspelled zone, or a zone that does not change hands in that step, fails at once and is named.

## Credits

All code is ours. The nearest-land search uses the distance method of Pedro Felzenszwalb and Daniel Huttenlocher ([Distance Transforms of Sampled Functions](https://theoryofcomputing.org/articles/v008a019/)).
