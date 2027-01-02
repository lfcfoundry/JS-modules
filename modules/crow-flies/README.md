# Crow Flies

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Tells you how far apart two places are in a straight line over the Earth, in miles, kilometers or meters. One file, no dependencies, no connection needed.

- You give two places as longitude and latitude.
- It measures on the Earth's true, slightly flattened shape, not on the flat map and not on a perfect ball.

## Why it exists

Measuring on a flat map goes wrong over long distances, and treating the Earth as a ball was off by up to about 0.4 percent in our check of random trips within the lower 48 states. Every map app we make needs this number, so it lives in one tested place.

## Use

```js
CrowFlies.miles([-83.0458, 42.3314], [-118.2437, 34.0522]);   // 1983.36, Detroit to Los Angeles
CrowFlies.text({ lat: 42.3314, lng: -83.0458 }, { lat: 34.0522, lng: -118.2437 }, 'km');   // '3,192 km'
```

| Call | What it gives |
|---|---|
| `miles(a, b)`, `km(a, b)`, `meters(a, b)` | a number |
| `text(a, b, 'miles' or 'km')` | ready to show: feet below a tenth of a mile or meters below 1 km, then one decimal below 100, whole numbers above |

A place is `[longitude, latitude]`, or an object with `lon`, `lng` or `longitude` and `lat` or `latitude`.

## How it compares

| | Measures on | Near opposite sides of the Earth |
|---|---|---|
| crow-flies | the true shape | works |
| The common short formula (haversine) | a perfect ball | works |
| [GeographicLib](https://geographiclib.sourceforge.io/) | the true shape, more exact still | works |

Checked against GeographicLib 2.3.0 on more than 250,000 pairs, in the lower 48 states and over the whole Earth: never more than a tenth of a millimeter apart. GeographicLib also measures areas and finds points along a line. Use it if you need those.

## Limits

- It is not road distance. Road miles are longer.
- Hills and height are not counted.
- The order matters in a list: longitude first. A latitude past 90 is refused with a message that says so, but two swapped numbers that are both below 90 can't be noticed.

## Prior art and credits

- The method: T. Vincenty, "Direct and inverse solutions of geodesics on the ellipsoid with application of nested equations", Survey Review, 1975. Written new from the published formulas.
- Vincenty's method does not settle near the exact opposite side of the Earth. There, this module goes by way of a point a quarter of the way around and finds the direction that makes the whole trip shortest.
- The right answers in the tests come from GeographicLib by Charles Karney (MIT License). None of its code is used here.

## For AI agents

`CrowFlies` is the browser global; `require` works too. All calls are pure and throw on a bad place. Run `node test/run.js`.
