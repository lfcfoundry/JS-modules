# Shape Open

**Version 0.1.0 · API 0**

**Tested in:** Firefox 158, ungoogled Chromium 156, WebKitGTK 2.54.5

## What it is and how it works

Opens map files and hands back one simple list of named shapes in longitude and latitude.

- Shapefile, GeoJSON (also one shape per line), TopoJSON, Google Earth KML, GPS tracks (GPX, TCX), GeoPackage, and shapes written as text (WKT).
- Shapefiles drawn on a common flat map grid are turned back into longitude and latitude.
- Latitude and longitude the wrong way around are noticed and switched, with a note.

## Why it exists

Every map program saves its own kind of file. A person who got one by email should not have to convert it first.

## Use

```js
const r = ShapeOpen.openText(await file.text());           // KML, GPX, GeoJSON, TopoJSON, WKT
r.layers[0].features[0];                                   // { name, props, polys, lines, pts }
ShapeOpen.openShapefile({ shp, dbf, prj });                // each one as bytes; only shp is needed
ShapeOpen.toRows(r.layers[0].features);                    // a table of what the file says about each shape
```
| Call | For |
|---|---|
| `openText(text)`, `kind(text)` | text files |
| `openShapefile(parts)` | a shapefile's parts |
| `fromGeoPackage(blob, SqliteOpen)` | a GeoPackage |
| `toRows(features)`, `toGeoJSON(features)` | handing shapes on |

## How it compares

| | Shapefile | KML and GPX | GeoPackage | License |
|---|---|---|---|---|
| shape-open | yes | yes | yes | MIT |
| [shpjs](https://www.npmjs.com/package/shpjs) | yes | no | no | MIT |
| [togeojson](https://www.npmjs.com/package/@tmcw/togeojson) | no | yes | no | BSD 2-Clause |

shpjs knows many more map grids, and togeojson keeps KML styles. Speed: not measured.

## Limits

- KML folders, colors and icons are not kept.
- A map grid it does not know is refused with its name.
- Heights are dropped.

## Prior art and credits

- Written from the public descriptions: Esri's shapefile paper, RFC 7946 (GeoJSON), OGC KML, GeoPackage and WKT, Topografix GPX 1.1, and the TopoJSON specification by Mike Bostock.

## For AI agents

`ShapeOpen` is the browser global; `require` works too. It needs: sqlite-open for GeoPackage, otherwise none. Everything runs in the page or in a worker, and nothing is sent anywhere. Run `node modules/shape-open/test/run.js`.
