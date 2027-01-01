# Narrative Camera

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5 (14 checks in Node; the demo in WebKitGTK, its answers used by the Narrative Marks demo in all three); not run: phones

## What it is and how it works

Decides where an animated map looks at every second of a story, and runs the story's clock. One file, no dependencies. It draws nothing.

- You list the stops: from second, to second, place, width of the view in kilometers, tilt.
- It flies smoothly between stops and creeps in a little while it holds. On a big zoom the target stays in sight.
- Every answer depends only on the second you ask for, so pictures can be drawn in any order, in parts, or again.
- The clock slows or speeds a stretch without changing the story's own times.

## Why it exists

Each clip of our first long history film carried its own copy of the camera code, so a fix in one never reached the others. This is that code, once, with no story in it.

## Use

```js
const cam = NarrativeCamera.create({ stops: [
  { from: 0, to: 3, lon: 10, lat: 45, km: 4000, still: true },
  { from: 7, to: 12, lon: 16.4, lat: 48.2, km: 900, tilt: 34 }
] });
cam.at(5);        // { t, lon, lat, km, tilt, turn }
cam.holding(8);   // the stop it stands on, or null while it flies
```

| Call | What it gives |
|---|---|
| `create({ stops, push, over })` | `at(t)`, `holding(t)`, `path(perSecond)`, `seconds`, `stops`. `push` 0.045 and `over` 9 mean it creeps in about 4.5 percent in 9 seconds. `still: true` on a stop turns that off. In a very long hold it levels off at three times `push`. |
| `clock([[story, film], ...])` | a function from film seconds to story seconds; `.film(s)` goes the other way |
| `track([[from, to, a, b], ...], 'line' or 'soft')` | a number that runs from a to b and holds in between: a year, a count, a height |
| `changes([{ from, to, steps }])` | which picture of a changing map to show, and how far the change has come |
| `show([in, full, leave, gone], t)`, `ease`, `glide`, `part` | 0 to 1 helpers for fades and arrows |

## Limits

- Stops must be in order and may not overlap; it says so if they do.
- Places are longitude and latitude. Flights cross the date line the short way, and longitude then runs on past 180 so nothing jumps.
- After a long hold and a short flight the width can arrive 1 or 2 percent closer than asked, and then settles.
- Settle the pace before you draw. Picking finished pictures at 1.5 times speed makes moving things jerk.

## Try it and test it

`demo.html` shows the view on a made-up map. `node test/run.js` runs the checks.

## For AI agents

Call `at(t)` for every picture; never keep a position and add to it. Put pace changes in `clock`, and only where the camera stands still or starts and ends still.

## Credits

All code is ours. The smooth start and stop is Ken Perlin's "smootherstep" curve from [Improving Noise (2002)](https://mrl.cs.nyu.edu/~perlin/paper445.pdf).
