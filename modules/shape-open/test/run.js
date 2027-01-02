// Copyright (c) 2026 LFC Foundry. MIT License
// node modules/shape-open/test/run.js
const fs = require('fs'), A = require('assert'), F = __dirname + '/../../open-any/test/files/', blob = f => new Blob([fs.readFileSync(F + f)]);
globalThis.SqliteOpen = require('../../sqlite-open/sqlite-open.js'); globalThis.ShapeOpen = require('../shape-open.js');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok', name); };
(async () => {
  const S = ShapeOpen, text = f => fs.readFileSync(F + f, 'utf8');
  for (const [f, k, n] of [['a.kml', 'kml', 1], ['a.gpx', 'gpx', 2], ['a.topojson', 'topojson', 1], ['a.wkt', 'wkt', 2]]) await ok(f, () => { const r = S.openText(text(f)); A.equal(r.kind, k); A.equal(r.layers[0].features.length, n); });
  await ok('a KML shape keeps its name and corners', () => { const f = S.openText(text('a.kml')).layers[0].features[0]; A.equal(f.name, 'Zone'); A.deepEqual(f.polys[0][0], [[-83, 42], [-84, 42], [-84, 43]]); });
  await ok('GeoPackage', async () => { const g = await S.fromGeoPackage(blob('a.gpkg'), SqliteOpen); A.deepEqual(S.toRows(g.layers[0].features)[1], [1, 'A', 5, -83.7, 42.3]); });
  await ok('shapefile points and their table', () => { const pts = [[-83.05, 42.33], [-85.67, 42.96]], shp = new DataView(new ArrayBuffer(100 + 28 * 2)); shp.setInt32(0, 9994); shp.setInt32(24, 78); shp.setInt32(28, 1000, true); shp.setInt32(32, 1, true); pts.forEach((p, i) => { const o = 100 + 28 * i; shp.setInt32(o, i + 1); shp.setInt32(o + 4, 10); shp.setInt32(o + 8, 1, true); shp.setFloat64(o + 12, p[0], true); shp.setFloat64(o + 20, p[1], true); }); const r = S.openShapefile({ shp: new Uint8Array(shp.buffer) }); A.deepEqual(r.layers[0].features.map(f => f.pts[0]), pts); });
  await ok('there and back through GeoJSON', () => { const a = S.openText(text('a.kml')).layers[0].features, b = S.openText(JSON.stringify(S.toGeoJSON(a))).layers[0].features; A.deepEqual(a[0].polys, b[0].polys); });
  await ok('a damaged file says so', () => A.throws(() => S.openText('{"type":"FeatureCollection","features":['), /cut short|damaged|No map shapes/));
  console.log(n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
