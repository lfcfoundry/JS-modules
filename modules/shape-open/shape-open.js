/* shape-open 0.1.0. MIT, Copyright (c) 2026 LFC Foundry.
   Version 0.1.0 (API 0)
   Opens map files: GeoJSON, TopoJSON, Google Earth KML, GPS tracks (GPX, TCX), shapefiles, GeoPackage and shapes written as text (WKT). Grew out of the map's "Your shapes" reader.
   ShapeOpen.openText(text) -> { kind, label, layers: [{ name, features }], notes }. A feature is { name, props, polys, lines, pts } in longitude and latitude. */
(function (G) {
'use strict';
const good = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(+p[1]) <= 90 && Math.abs(+p[0]) <= 360;
const pt = p => [+p[0], +p[1]];
const line = a => { const o = []; for (const p of a || []) if (good(p)) { const q = pt(p); const l = o[o.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) o.push(q); } return o; };
const ring = a => { const o = line(a); if (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop(); return o.length >= 3 ? o : null; };
const poly = rs => { const r = (rs || []).map(ring).filter(Boolean); return r.length ? r : null; };
const NAMES = ['name', 'title', 'label', 'store', 'site', 'place', 'city', 'id'];
const nameOf = (props, fallback) => { const keys = Object.keys(props || {}); for (const n of NAMES) { const k = keys.find(k => k.toLowerCase() === n); if (k && props[k] != null && String(props[k]).trim() !== '') return String(props[k]); } return fallback; };
const blank = (name, props) => ({ name, props: props || {}, polys: [], lines: [], pts: [] });
function geom(g, f) { // adds one GeoJSON geometry to feature f
  if (!g || typeof g !== 'object') return;
  const c = g.coordinates;
  switch (g.type) {
    case 'Point': if (good(c)) f.pts.push(pt(c)); break;
    case 'MultiPoint': for (const p of c || []) if (good(p)) f.pts.push(pt(p)); break;
    case 'LineString': { const l = line(c); if (l.length > 1) f.lines.push(l); break; }
    case 'MultiLineString': for (const a of c || []) { const l = line(a); if (l.length > 1) f.lines.push(l); } break;
    case 'Polygon': { const p = poly(c); if (p) f.polys.push(p); break; }
    case 'MultiPolygon': for (const a of c || []) { const p = poly(a); if (p) f.polys.push(p); } break;
    case 'GeometryCollection': for (const x of g.geometries || []) geom(x, f); break;
  }
}
function fromGeoJSON(j) {
  const list = j.type === 'FeatureCollection' ? j.features : Array.isArray(j) ? j : j.type === 'Feature' ? [j] : [{ type: 'Feature', properties: {}, geometry: j }];
  const out = []; let n = 0;
  for (const x of list || []) { if (!x || typeof x !== 'object') continue; n++; const g = x.type === 'Feature' ? x.geometry : x, props = x.type === 'Feature' && x.properties && typeof x.properties === 'object' ? x.properties : {};
    const f = blank(nameOf(props, x.id != null ? String(x.id) : 'Shape ' + n), props); geom(g, f); if (f.polys.length || f.lines.length || f.pts.length) out.push(f); }
  return out;
}
// ---- small XML reader (no page needed, so it also runs in a helper): { n: name without prefix, a: attributes, c: children, t: text }
const XT = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:\[[\s\S]*?\]|[^>\[])*(?:\[[\s\S]*?\])?[^>]*>|<(\/)?([^\s>\/]+)((?:"[^"]{0,20000}"|'[^']{0,20000}'|[^<>"']){0,20000}?)(\/)?>/g;
const un = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCodePoint(Math.min(0x10ffff, e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))));
function xml(text) {
  const root = { n: '', a: {}, c: [], t: '' }, st = [root]; let m, last = 0; XT.lastIndex = 0;
  while ((m = XT.exec(text))) { const top = st[st.length - 1]; if (m.index > last) { const x = text.slice(last, m.index); if (x.trim()) top.t += un(x); } last = XT.lastIndex;
    if (m[1] !== undefined) top.t += m[1]; else if (m[3]) { const n = m[3].replace(/^.*:/, ''); if (m[2]) { for (let i = st.length - 1; i > 0; i--) if (st[i].n === n) { st.length = i; break; } } else { const e = { n, a: {}, c: [], t: '' }; if (m[4]) for (const q of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.a[q[1].replace(/^.*:/, '')] = un(q[2] ?? q[3]); top.c.push(e); if (!m[5]) st.push(e); } } }
  return root;
}
const all = (e, n, o = []) => { for (const c of e.c) { if (c.n === n) o.push(c); all(c, n, o); } return o; }, one = (e, n) => e.c.find(c => c.n === n), words = e => e ? (e.t + e.c.map(words).join(' ')).trim() : '';
const plain = s => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
function fromKML(text) {
  const root = xml(text), out = [], coords = e => { const c = e.n === 'coordinates' ? e : all(e, 'coordinates')[0]; return c ? c.t.trim().replace(/\s*,\s*/g, ',').split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2) : []; };
  for (const p of all(root, 'Placemark')) { const props = {};
    for (const x of all(p, 'Data')) props[x.a.name] = words(one(x, 'value')); for (const x of all(p, 'SimpleData')) props[x.a.name] = x.t.trim();
    const d = words(one(p, 'description')); if (d && !('description' in props)) props.description = plain(d).slice(0, 300);
    const f = blank(words(one(p, 'name')) || nameOf(props, 'Shape ' + (out.length + 1)), props);
    for (const g of all(p, 'Polygon')) { const rs = all(g, 'outerBoundaryIs').slice(0, 1).concat(all(g, 'innerBoundaryIs')).map(coords), q = poly(rs); if (q) f.polys.push(q); }
    for (const g of all(p, 'LineString')) { const l = line(coords(g)); if (l.length > 1) f.lines.push(l); }
    for (const g of all(p, 'Track')) { const l = line(all(g, 'coord').map(c => c.t.trim().split(/\s+/).map(Number))); if (l.length > 1) f.lines.push(l); }
    for (const g of all(p, 'Point')) { const c = coords(g)[0]; if (c && good(c)) f.pts.push(pt(c)); }
    if (f.polys.length || f.lines.length || f.pts.length) out.push(f); }
  return out;
}
// GPS tracks: GPX (watches, phones, hiking apps) and TCX (Garmin training files)
function fromGPX(text) {
  const root = xml(text), out = [], at = e => [+e.a.lon, +e.a.lat], info = e => { const o = {}; for (const k of ['desc', 'cmt', 'time', 'ele', 'type', 'sym']) { const v = words(one(e, k)); if (v) o[k] = v; } return o; };
  for (const w of all(root, 'wpt')) { const f = blank(words(one(w, 'name')) || 'Point ' + (out.length + 1), info(w)); if (good(at(w))) { f.pts.push(pt(at(w))); out.push(f); } }
  for (const [tag, seg, p] of [['rte', null, 'rtept'], ['trk', 'trkseg', 'trkpt']]) for (const t of all(root, tag)) { const f = blank(words(one(t, 'name')) || (tag === 'trk' ? 'Track ' : 'Route ') + (out.length + 1), info(t)); let first = '', last = '';
    for (const s of seg ? all(t, seg) : [t]) { const ps = all(s, p), l = line(ps.map(at)); if (l.length > 1) f.lines.push(l); if (ps.length) { first ||= words(one(ps[0], 'time')); last = words(one(ps[ps.length - 1], 'time')) || last; } }
    if (first) { f.props.started = first; f.props.ended = last; } if (f.lines.length) out.push(f); }
  return out;
}
function fromTCX(text) { const out = []; for (const a of all(xml(text), 'Activity')) { const f = blank((a.a.Sport || 'Activity') + ' ' + words(one(a, 'Id')).slice(0, 10), { started: words(one(a, 'Id')) }), l = line(all(a, 'Position').map(p => [+words(one(p, 'LongitudeDegrees')), +words(one(p, 'LatitudeDegrees'))])); if (l.length > 1) { f.lines.push(l); out.push(f); } } return out; }
// TopoJSON: shared borders are stored once, as steps
function fromTopoJSON(j) {
  const T = j.transform, arcs = (j.arcs || []).map(a => { let x = 0, y = 0; return a.map(p => T ? [(x += p[0]) * T.scale[0] + T.translate[0], (y += p[1]) * T.scale[1] + T.translate[1]] : p); }), P = p => T ? [p[0] * T.scale[0] + T.translate[0], p[1] * T.scale[1] + T.translate[1]] : p;
  const join = is => { const o = []; for (const i of is) { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; if (!a) throw Error('This TopoJSON file points at a border it does not hold.'); for (let k = o.length ? 1 : 0; k < a.length; k++) o.push(a[k]); } return o; };
  const geo = g => { switch (g.type) { case 'Point': return { type: g.type, coordinates: P(g.coordinates) }; case 'MultiPoint': return { type: g.type, coordinates: g.coordinates.map(P) }; case 'LineString': return { type: g.type, coordinates: join(g.arcs) }; case 'MultiLineString': case 'Polygon': return { type: g.type, coordinates: g.arcs.map(join) }; case 'MultiPolygon': return { type: g.type, coordinates: g.arcs.map(p => p.map(join)) }; default: return null; } };
  const layers = []; for (const k in j.objects || {}) { const o = j.objects[k], list = o.type === 'GeometryCollection' ? o.geometries : [o], f = fromGeoJSON({ type: 'FeatureCollection', features: list.map(g => ({ type: 'Feature', id: g.id, properties: Object.assign(g.id != null ? { id: g.id } : {}, g.properties), geometry: geo(g) })) }); if (f.length) layers.push({ name: k, features: f }); }
  return layers;
}
// WKT ("POLYGON ((...))") and WKB, the two ways tables and databases hold a shape in a cell
function fromWKT(s) {
  s = String(s).replace(/^\s*SRID=\d+;/i, ''); const m = /^\s*(MULTI)?(POINT|LINESTRING|POLYGON)\s*(?:Z|M|ZM)?\s*(\(.*\))\s*$/is.exec(s); if (!m) return null;
  let c; try { c = JSON.parse(m[3].replace(/\(/g, '[').replace(/\)/g, ']').replace(/(-?[\d.]+(?:e[-+]?\d+)?)\s+(-?[\d.]+(?:e[-+]?\d+)?)(?:\s+-?[\d.]+(?:e[-+]?\d+)?)*/gi, '[$1,$2]')); } catch { return null; }
  const M = !!m[1], t = m[2].toUpperCase(); if (t === 'POINT') return { type: M ? 'MultiPoint' : 'Point', coordinates: M ? c.map(p => Array.isArray(p[0]) ? p[0] : p) : c[0] }; return { type: (M ? 'Multi' : '') + (t === 'POLYGON' ? 'Polygon' : 'LineString'), coordinates: c };
}
function fromWKB(u8, p = 0) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), S = { p };
  const geo = () => { const le = v.getUint8(S.p) === 1, r = v.getUint32(S.p + 1, le); S.p += 5; if (r & 0x20000000) S.p += 4; const k = (r & 0xffff) % 1000, z = Math.floor((r & 0xffff) / 1000), dims = 2 + (r & 0x80000000 ? 1 : 0) + (r & 0x40000000 ? 1 : 0) + (z === 3 ? 2 : z ? 1 : 0);
    const P = () => { const o = [v.getFloat64(S.p, le), v.getFloat64(S.p + 8, le)]; S.p += 8 * dims; return o; }, N = () => { const n = v.getUint32(S.p, le); S.p += 4; if (n * 4 > u8.length) throw Error('damaged'); return n; }, many = f => { const n = N(), o = []; for (let i = 0; i < n; i++) o.push(f()); return o; };
    if (k === 1) return { type: 'Point', coordinates: P() }; if (k === 2) return { type: 'LineString', coordinates: many(P) }; if (k === 3) return { type: 'Polygon', coordinates: many(() => many(P)) };
    if (k >= 4 && k <= 6) return { type: ['MultiPoint', 'MultiLineString', 'MultiPolygon'][k - 4], coordinates: many(() => geo().coordinates) }; if (k === 7) return { type: 'GeometryCollection', geometries: many(geo) }; return null; };
  return geo();
}
const moved = (g, f) => { if (!g) return g; if (g.geometries) return { type: g.type, geometries: g.geometries.map(x => moved(x, f)) }; const go = c => typeof c[0] === 'number' ? f(c[0], c[1]) : c.map(go); return { type: g.type, coordinates: go(g.coordinates) }; };
// GeoPackage: an SQLite database with one table per layer. Needs the sqlite-open module.
async function fromGeoPackage(blob, sql) {
  sql = sql || G.SqliteOpen; if (!sql) throw Error('Opening a GeoPackage needs the sqlite-open module.'); const db = await sql.open(blob), names = db.tables.map(t => t.name || t), has = n => names.some(x => x.toLowerCase() === n); if (!has('gpkg_geometry_columns')) return null;
  const rows = async n => (await db.read(n)).toRows(), cols = await rows('gpkg_geometry_columns'), refs = new Map((await rows('gpkg_spatial_ref_sys')).map(r => [+r.srs_id, r])), layers = [], notes = [];
  for (const c of cols) { try { const t = await db.read(c.table_name), ref = refs.get(+c.srs_id), def = String(ref && ref.definition || ''), w = +c.srs_id === 4326 || +c.srs_id <= 0 ? null : wkt(def), inv = w ? inverse(w) : null, gi = t.names.findIndex(n => n.toLowerCase() === String(c.column_name).toLowerCase()), feats = [];
      for (let i = 0; i < t.count; i++) { const b = t.columns[gi].get(i); if (!(b instanceof Uint8Array) || b[0] !== 0x47 || b[1] !== 0x50) continue; const env = [0, 32, 48, 48, 64][(b[3] >> 1) & 7] || 0; if (b[3] & 16) continue; let g; try { g = fromWKB(b, 8 + env); } catch { continue; } const props = {}; t.columns.forEach((x, k) => { if (k !== gi) { const q = x.get(i); props[x.name] = q instanceof Uint8Array ? '' : q; } }); feats.push({ type: 'Feature', properties: props, geometry: inv ? moved(g, inv) : g }); }
      const f = fromGeoJSON({ type: 'FeatureCollection', features: feats }); if (f.length) layers.push({ name: c.table_name, features: f }); } catch (e) { notes.push('Layer "' + c.table_name + '": ' + e.message); } }
  return { layers, notes };
}
function table(text) { // quoted CSV or TSV into rows
  const first = text.slice(0, 2000).split('\n')[0], sep = (first.match(/\t/g) || []).length >= (first.match(/;/g) || []).length && (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let r = [], v = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; }
    else if (c === '"') q = true; else if (c === sep) { r.push(v); v = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; r.push(v); v = ''; if (r.length > 1 || r[0] !== '') rows.push(r); r = []; } else v += c; }
  if (v !== '' || r.length) { r.push(v); rows.push(r); } return rows;
}
const LAT = ['lat', 'latitude', 'y', 'lat_deg', 'point_y'], LON = ['lon', 'lng', 'long', 'longitude', 'x', 'lon_deg', 'point_x'];
function fromTable(text) {
  const rows = table(text.replace(/^\uFEFF/, '')); if (rows.length < 2) throw Error('That table has no rows.');
  const head = rows[0].map(h => h.trim()), low = head.map(h => h.toLowerCase()), la = low.findIndex(h => LAT.includes(h)), lo = low.findIndex(h => LON.includes(h));
  if (la < 0 || lo < 0) throw Error('A table needs a latitude column and a longitude column (named lat and lon, latitude and longitude, or lat and lng).');
  const out = []; let bad = 0;
  for (let i = 1; i < rows.length; i++) { const r = rows[i], a = parseFloat(r[la]), b = parseFloat(r[lo]); if (!good([b, a])) { bad++; continue; }
    const props = {}; head.forEach((h, k) => { if (k !== la && k !== lo && h) props[h] = r[k] === undefined ? '' : r[k]; });
    const f = blank(nameOf(props, 'Point ' + i), props); f.pts.push([b, a]); out.push(f); }
  out.bad = bad; return out;
}
/* ---- shapefiles: .shp shapes, .dbf columns, .prj map projection (Snyder's inverse formulas; datum shifts are not applied) ---- */
const RAD = Math.PI / 180;
function wkt(txt) { // the few numbers a projection needs out of a .prj
  const num = (re, d) => { const m = re.exec(txt); return m ? +m[1] : d; }, par = n => num(new RegExp('PARAMETER\\["(?:' + n.replace(/_/g, '[ _]') + ')",\\s*([-\\d.eE+]+)', 'i'), undefined);
  const g = /^\s*GEOG(CS|CRS)/i.test(txt) || !/PROJ(CS|CRS)/i.test(txt) && /GEOG/i.test(txt); if (g) return null;
  const pj = (/PROJECTION\["([^"]+)"/i.exec(txt) || /METHOD\["([^"]+)"/i.exec(txt) || [])[1] || '', sp = /SPHEROID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i.exec(txt) || /ELLIPSOID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i.exec(txt);
  const unit = /UNIT\["[^"]*",\s*([\d.]+)\]\s*(,\s*AUTHORITY\[[^\]]*\])?\s*\]\s*$/i.exec(txt.replace(/\s+/g, ' ').replace(/,\s*AXIS\[[^\]]*\]/gi, '')); const last = [...txt.matchAll(/LENGTHUNIT\["[^"]*",\s*([\d.]+)/gi)].pop() || [...txt.matchAll(/UNIT\["[^"]*",\s*([\d.]+)/gi)].pop();
  return { name: pj.trim().replace(/[\s()-]+/g, '_').replace(/_+$/, ''), web: /Pseudo[- _]Mercator|Web[ _]Mercator|EPSG",\s*"?3857/i.test(txt), a: sp ? +sp[1] : 6378137, f: sp && +sp[2] ? 1 / +sp[2] : 0, unit: last ? +last[1] : 1, fe: par('False_Easting|Easting_at_false_origin') ?? 0, fn: par('False_Northing|Northing_at_false_origin') ?? 0, lon0: (par('Central_Meridian|Longitude_Of_Center|Longitude_Of_Origin|Longitude_of_natural_origin|Longitude_of_false_origin') ?? NaN) * RAD,
    lat0: (par('Latitude_Of_Origin|Latitude_Of_Center|Latitude_of_natural_origin|Latitude_of_false_origin') ?? 0) * RAD, k0: par('Scale_Factor|Scale_factor_at_natural_origin') ?? 1, p1: par('Standard_Parallel_1|Latitude_of_1st_standard_parallel'), p2: par('Standard_Parallel_2|Latitude_of_2nd_standard_parallel') };
}
function inverse(P) { // returns (x, y) in the file's units to [lon, lat] in degrees
  const { a } = P, f = P.f, e2 = f * (2 - f), e = Math.sqrt(e2), ep2 = e2 / (1 - e2), n0 = P.name.toLowerCase(); if (!Number.isFinite(P.lon0)) { if (P.web) P.lon0 = 0; else throw Error('The .prj file of this shapefile does not say where its map grid is centered, so the shapes cannot be placed. In your mapping program, save a copy in WGS 84 (longitude and latitude) and add that.'); }
  const mm = p => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2), tt = p => Math.tan(Math.PI / 4 - p / 2) / (e ? ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2) : 1);
  const xy = (x, y) => [(x - P.fe) * P.unit, (y - P.fn) * P.unit];
  if (/^(transverse_mercator|gauss_kruger|gauss_krueger)$/.test(n0)) { const c0 = 1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256, M0 = a * (c0 * P.lat0 - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * P.lat0) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * P.lat0) - 35 * e2 ** 3 / 3072 * Math.sin(6 * P.lat0)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    return (X, Y) => { const [x, y] = xy(X, Y), mu = (M0 + y / P.k0) / (a * c0), p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + 151 * e1 ** 3 / 96 * Math.sin(6 * mu) + 1097 * e1 ** 4 / 512 * Math.sin(8 * mu);
      const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * P.k0);
      const lat = p1 - N1 * Math.tan(p1) / R1 * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
      const lon = P.lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1); return [lon / RAD, lat / RAD]; }; }
  if (/^lambert_(conformal_conic|conic_conformal)(_[12]sp)?$/.test(n0)) { const two = P.p2 != null && P.p1 != null && Math.abs(P.p1 - P.p2) > 1e-9, s1 = (P.p1 ?? P.lat0 / RAD) * RAD, s2 = (P.p2 ?? P.p1 ?? P.lat0 / RAD) * RAD,
      n = two ? (Math.log(mm(s1)) - Math.log(mm(s2))) / (Math.log(tt(s1)) - Math.log(tt(s2))) : Math.sin(s1), k = two ? 1 : P.k0, F = mm(s1) / (n * tt(s1) ** n), r0 = a * F * k * tt(P.lat0) ** n;
    return (X, Y) => { const [x, y] = xy(X, Y), sg = Math.sign(n), r = sg * Math.hypot(x, r0 - y), t = (r / (a * F * k)) ** (1 / n), th = Math.atan2(sg * x, sg * (r0 - y)); let lat = Math.PI / 2 - 2 * Math.atan(t);
      for (let i = 0; i < 8; i++) lat = Math.PI / 2 - 2 * Math.atan(t * (e ? ((1 - e * Math.sin(lat)) / (1 + e * Math.sin(lat))) ** (e / 2) : 1)); return [(th / n + P.lon0) / RAD, lat / RAD]; }; }
  if (/^albers(_conic)?(_equal_area)?(_conic)?$/.test(n0)) { const q = p => (1 - e2) * (Math.sin(p) / (1 - e2 * Math.sin(p) ** 2) - (e ? Math.log((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) / (2 * e) : 0)), s1 = (P.p1 ?? 0) * RAD, s2 = (P.p2 ?? P.p1 ?? 0) * RAD, n = (mm(s1) ** 2 - mm(s2) ** 2) / (q(s2) - q(s1)) || Math.sin(s1), C = mm(s1) ** 2 + n * q(s1), r0 = a * Math.sqrt(C - n * q(P.lat0)) / n;
    return (X, Y) => { const [x, y] = xy(X, Y), r = Math.hypot(x, r0 - y), th = Math.atan2(x, r0 - y), qq = (C - r * r * n * n / (a * a)) / n; let p = Math.asin(Math.max(-1, Math.min(1, qq / 2)));
      for (let i = 0; i < 12 && e; i++) { const s = Math.sin(p); p += (1 - e2 * s * s) ** 2 / (2 * Math.cos(p)) * (qq / (1 - e2) - s / (1 - e2 * s * s) + Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); } return [(th / n + P.lon0) / RAD, p / RAD]; }; }
  if (/^(mercator(_1sp|_auxiliary_sphere|_variant_a)?|popular_visualisation_pseudo_mercator)$/.test(n0) && !P.p1) { const sphere = P.web || /auxiliary|pseudo/.test(n0) || !e; return (X, Y) => { const [x, y] = xy(X, Y); let lat = Math.PI / 2 - 2 * Math.atan(Math.exp(-y / (a * (sphere ? 1 : P.k0)))); if (!sphere) { const t = Math.exp(-y / (a * P.k0)); for (let i = 0; i < 8; i++) lat = Math.PI / 2 - 2 * Math.atan(t * ((1 - e * Math.sin(lat)) / (1 + e * Math.sin(lat))) ** (e / 2)); } return [(x / (a * (sphere ? 1 : P.k0)) + P.lon0) / RAD, lat / RAD]; }; }
  throw Error('This shapefile uses the projection "' + P.name.replace(/_/g, ' ') + '", which this page cannot undo yet. In your mapping program, save a copy in WGS 84 (longitude and latitude) and add that.');
}
function parseShp(buf) {
  const v = new DataView(buf), out = []; let p = 100; const end = Math.min(buf.byteLength, v.getUint32(24) * 2);
  while (p + 12 <= end) { const len = v.getUint32(p + 4) * 2, q = p + 8, t = v.getInt32(q, true); p = q + len; const rec = { t, parts: [] };
    if (t === 0) { out.push(rec); continue; }
    try { if (t === 1 || t === 11 || t === 21) rec.parts.push([[v.getFloat64(q + 4, true), v.getFloat64(q + 12, true)]]);
    else if (t === 8 || t === 18 || t === 28) { const n = v.getInt32(q + 36, true), a = []; for (let i = 0; i < n; i++) a.push([v.getFloat64(q + 40 + i * 16, true), v.getFloat64(q + 48 + i * 16, true)]); rec.parts.push(a); }
    else if (t === 3 || t === 13 || t === 23 || t === 5 || t === 15 || t === 25) { const np = v.getInt32(q + 36, true), n = v.getInt32(q + 40, true), at = q + 44 + np * 4, st = []; for (let i = 0; i < np; i++) st.push(v.getInt32(q + 44 + i * 4, true)); st.push(n);
      for (let i = 0; i < np; i++) { const a = []; for (let j = st[i]; j < st[i + 1]; j++) a.push([v.getFloat64(at + j * 16, true), v.getFloat64(at + j * 16 + 8, true)]); rec.parts.push(a); } }
    else throw Error('This shapefile holds a shape type (' + t + ') this page cannot read.');
    } catch (x) { if (!(x instanceof RangeError)) throw x; out.cut = true; break; }
    out.push(rec); }
  if (p > buf.byteLength) out.cut = true; return out;
}
function parseDbf(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), n = v.getUint32(4, true), hl = v.getUint16(8, true), rl = v.getUint16(10, true), fields = [];
  for (let p = 32; p < hl - 1 && u8[p] !== 0x0d; p += 32) { let nm = ''; for (let i = 0; i < 11 && u8[p + i]; i++) nm += String.fromCharCode(u8[p + i]); fields.push({ name: nm, type: String.fromCharCode(u8[p + 11]), len: u8[p + 16] }); }
  let dec; try { dec = new TextDecoder('utf-8', { fatal: true }); } catch (e) { dec = null; } const rows = [];
  for (let r = 0; r < n; r++) { const base = hl + r * rl; if (u8[base] === 0x2a) { rows.push(null); continue; } let o = base + 1; const row = {};
    for (const f of fields) { const raw = u8.subarray(o, o + f.len); o += f.len; let s; try { s = (dec || new TextDecoder('windows-1252')).decode(raw); } catch (e) { s = new TextDecoder('windows-1252').decode(raw); } s = s.trim();
      row[f.name] = (f.type === 'N' || f.type === 'F') && s !== '' && Number.isFinite(+s) ? +s : s; } rows.push(row); }
  return rows;
}
const orient = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a; };
function fromShapefile(shp, dbf, prj) {
  const P = prj ? wkt(prj) : null, inv = P ? inverse(P) : null, recs = parseShp(shp), rows = dbf ? parseDbf(dbf) : [], out = []; let off = 0;
  // no .prj and numbers that cannot be degrees: say so
  const map = a => inv ? a.map(p => inv(p[0], p[1])) : a;
  out.cut = recs.cut; recs.forEach((rec, i) => { const props = rows[i] || {}, f = blank(nameOf(props, 'Shape ' + (i + 1)), props); if (rec.t === 0) return;
    if ([1, 11, 21, 8, 18, 28].includes(rec.t)) for (const a of rec.parts) for (const p of map(a)) { if (good(p)) f.pts.push(pt(p)); }
    else if ([3, 13, 23].includes(rec.t)) for (const a of rec.parts) { const l = line(map(a)); if (l.length > 1) f.lines.push(l); }
    else { let cur = null; for (const a of rec.parts) { const r = ring(map(a)); if (!r) continue; const cw = orient(a) < 0; if (cw || !cur) { cur = [r]; f.polys.push(cur); } else cur.push(r); } }
    if (f.polys.length || f.lines.length || f.pts.length) out.push(f); });
  if (!inv && recs.slice(0, 50).some(r => r.parts.some(a => a.some(p => !good(p))))) throw Error('This shapefile has no .prj file, so its map projection is unknown. Add the .prj file to the zip, or save a copy in WGS 84 (longitude and latitude).');
  return out;
}
// What kind of map file this text is, from its first characters. null = not a map file.
function kind(text) {
  const t = text.slice(0, 20000).replace(/^\uFEFF/, '').trimStart();
  if (t[0] === '<') return /<(\w+:)?kml\b/i.test(t) ? 'kml' : /<(\w+:)?gpx\b/i.test(t) ? 'gpx' : /<(\w+:)?TrainingCenterDatabase\b/.test(t) ? 'tcx' : null;
  if (t[0] === '{' || t[0] === '\x1e') { if (/"type"\s*:\s*"Topology"/.test(t)) return 'topojson'; if (/"type"\s*:\s*"(FeatureCollection|Feature)"/.test(t) || /^\{\s*"type"\s*:\s*"(Multi)?(Point|LineString|Polygon)"/.test(t) || /^\{\s*"type"\s*:\s*"GeometryCollection"/.test(t)) return /\n\s*\x1e?\{\s*"type"\s*:\s*"Feature"/.test(t) && !/FeatureCollection/.test(t) ? 'geojsonl' : 'geojson'; if (/"features"\s*:\s*\[/.test(t) && /"geometry"/.test(t)) return 'geojson'; }
  if (t[0] === '[' && /^\[\s*\{\s*"type"\s*:\s*"Feature"/.test(t)) return 'geojson';
  return /^\s*(SRID=\d+;)?\s*(GEOMETRYCOLLECTION|(MULTI)?(POINT|LINESTRING|POLYGON))\s*(ZM|Z|M)?\s*\(/i.test(t) ? 'wkt' : null;
}
const TITLE = { kml: 'Google Earth (KML)', gpx: 'GPS track (GPX)', tcx: 'Garmin training file', geojson: 'GeoJSON', geojsonl: 'GeoJSON lines', topojson: 'TopoJSON', wkt: 'shapes as text (WKT)', shp: 'shapefile', gpkg: 'GeoPackage' };
function crsNote(j) { const n = j && j.crs && j.crs.properties && String(j.crs.properties.name || ''); return n && !/CRS84|4326|4269|4979/.test(n) ? n : ''; }
// Text of a map file -> { kind, label, layers: [{ name, features }], notes }
// every shape in a WKT text, also when one runs over several lines or sits inside a collection
function wktAll(t, notes) { const out = [], re = /(MULTI)?(POINT|LINESTRING|POLYGON)\s*(?:ZM|Z|M)?\s*\(/gi; let m, bad = 0; while ((m = re.exec(t))) { let d = 1, i = re.lastIndex; while (i < t.length && d) { const c = t[i++]; if (c === '(') d++; else if (c === ')') d--; } const g = d ? null : fromWKT(t.slice(m.index, i)); if (g) out.push(g); else bad++; re.lastIndex = i; } const odd = (t.match(/\b(CURVEPOLYGON|CIRCULARSTRING|COMPOUNDCURVE|TIN|POLYHEDRALSURFACE)\b/gi) || []).length; if (bad + odd) notes.push((bad + odd) + (bad + odd > 1 ? ' shapes' : ' shape') + ' could not be read and ' + (bad + odd > 1 ? 'were' : 'was') + ' left out.'); return out; }
// GeoJSON with latitude first, or in the web map grid, is turned the right way; the person is told
function upright(j, notes) { const all = [], walk = c => { if (!Array.isArray(c)) return; if (typeof c[0] === 'number' || typeof c[0] === 'string' && c[0] !== '' && Number.isFinite(+c[0])) all.push(c); else for (const x of c) walk(x); }, g = x => { if (!x) return; if (x.geometries) x.geometries.forEach(g); else if (x.coordinates) walk(x.coordinates); }, fs = j.type === 'FeatureCollection' ? j.features || [] : Array.isArray(j) ? j : [j]; for (const f of fs) g(f && f.type === 'Feature' ? f.geometry : f);
  if (!all.length) return; const us = (x, y) => y > 17 && y < 72 && (x > -180 && x < -64 || x > 172 && x < 180), n = f => all.reduce((s, c) => s + (f(+c[0], +c[1]) ? 1 : 0), 0) / all.length, crs = crsNote(j);
  if (/3857|900913/.test(crs)) { const R = 6378137; for (const c of all) { const x = +c[0] / R / RAD, y = (Math.PI / 2 - 2 * Math.atan(Math.exp(-c[1] / R))) / RAD; c[0] = x; c[1] = y; } notes.push('This file used the web map grid; it was turned into longitude and latitude.'); return; }
  if (!crs && (n((x, y) => us(x, y)) < .1 && n((x, y) => us(y, x)) > .9 || n((x, y) => Math.abs(y) > 90 && Math.abs(y) <= 180 && Math.abs(x) <= 90) > .3 && n((x, y) => Math.abs(x) <= 90 && Math.abs(y) <= 180) > .99)) { for (const c of all) { const x = c[0]; c[0] = c[1]; c[1] = x; } notes.push('Latitude and longitude were the wrong way around in this file, so they were switched.'); return; }
  const off = n((x, y) => !(Math.abs(y) <= 90 && Math.abs(x) <= 360)); if (off) { if (off > .5) throw Error('The numbers in this GeoJSON file are not longitude and latitude' + (crs ? ' (it uses the map grid ' + crs + ')' : '') + '. Save a copy in WGS 84 and add that.'); notes.push('Some points in this file are outside the world and were left out.'); } }
function openText(text, name) {
  const k = kind(text), notes = [], t = text.replace(/^\uFEFF/, ''); if (!k) throw Error('No map shapes were found in ' + (name || 'this text') + '.'); let layers, f;
  if (k === 'kml') f = fromKML(t); else if (k === 'gpx') f = fromGPX(t); else if (k === 'tcx') f = fromTCX(t);
  else if (k === 'topojson') { let j; try { j = JSON.parse(t); } catch { throw Error('This looks like TopoJSON, but it is cut short or damaged.'); } layers = fromTopoJSON(j); } else if (k === 'geojsonl') f = fromGeoJSON({ type: 'FeatureCollection', features: t.split(/\r?\n/).map(s => s.replace(/^\x1e/, '').trim()).filter(Boolean).map(s => JSON.parse(s)) });
  else if (k === 'wkt') f = fromGeoJSON({ type: 'FeatureCollection', features: wktAll(t, notes).map(g => ({ type: 'Feature', properties: {}, geometry: g })) });
  else { let j; try { j = JSON.parse(t); } catch (e) { throw Error('This looks like GeoJSON, but it is cut short or damaged.'); } upright(j, notes); f = fromGeoJSON(j); if (!f.length) { const q = j.type === 'FeatureCollection' && (j.features || []).filter(x => x && x.properties); if (q && q.length > 1) { const e = Error('The shapes in this GeoJSON file are empty.'); e.rows = q.map(x => x.properties); throw e; } } const c = crsNote(j); if (c && !/3857|900913/.test(c)) { if (!f.length || f.some(x => [...x.pts, ...x.lines.flat(), ...x.polys.flat(2)].some(p => Math.abs(p[1]) > 90))) throw Error('This GeoJSON file uses the map grid ' + c + ' instead of longitude and latitude. Save a copy in WGS 84 and add that.'); } }
  layers = layers || [{ name: '', features: f }]; layers = layers.filter(l => l.features.length); if (!layers.length) throw Error('This ' + TITLE[k] + ' file holds no shapes, lines or points that can go on a map.'); return { kind: k, label: TITLE[k], layers, notes };
}
// A shapefile is three files with one name; parts is { shp, dbf, prj, cpg } as bytes (dbf, prj and cpg may be missing)
function openShapefile(parts, name) {
  const buf = u => u instanceof ArrayBuffer ? u : u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength), notes = []; if (!parts.dbf) notes.push('The .dbf file is missing, so the shapes have no names or columns.');
  const f = fromShapefile(buf(parts.shp), parts.dbf ? buf(parts.dbf) : null, parts.prj ? new TextDecoder().decode(parts.prj) : null); if (!f.length) throw Error(new Uint8Array(buf(parts.shp)).length > 108 ? 'The shapes in this shapefile land outside the world when its .prj file is used, so the two may not belong together.' : 'This shapefile holds no shapes.'); if (f.cut) notes.push('This shapefile is cut short, so its last shapes are missing.'); return { kind: 'shp', label: TITLE.shp, layers: [{ name: name || '', features: f }], notes };
}
// The columns of a layer as rows, so its numbers can be used like any table. Points get longitude and latitude.
function toRows(features) { const names = [], seen = new Set(); for (const f of features) for (const k in f.props) if (!seen.has(k)) { seen.add(k); names.push(k); } const pts = features.length && features.every(f => f.pts.length === 1 && !f.polys.length && !f.lines.length), head = names.concat(pts && !seen.has('longitude') ? ['longitude', 'latitude'] : []);
  return [head].concat(features.map(f => names.map(n => { const v = f.props[n]; return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v; }).concat(pts && !seen.has('longitude') ? f.pts[0] : []))); }
function toGeoJSON(features) { const close = r => r.concat([r[0]]); return { type: 'FeatureCollection', features: features.map(f => { const gs = []; if (f.polys.length) gs.push(f.polys.length === 1 ? { type: 'Polygon', coordinates: f.polys[0].map(close) } : { type: 'MultiPolygon', coordinates: f.polys.map(p => p.map(close)) }); if (f.lines.length) gs.push(f.lines.length === 1 ? { type: 'LineString', coordinates: f.lines[0] } : { type: 'MultiLineString', coordinates: f.lines }); if (f.pts.length) gs.push(f.pts.length === 1 ? { type: 'Point', coordinates: f.pts[0] } : { type: 'MultiPoint', coordinates: f.pts }); return { type: 'Feature', properties: Object.assign({ name: f.name }, f.props), geometry: gs.length === 1 ? gs[0] : { type: 'GeometryCollection', geometries: gs } }; }) }; }
const API = { version: '0.1.0', kind, openText, openShapefile, fromGeoPackage, fromGeoJSON, fromKML, fromGPX, fromTCX, fromTopoJSON, fromWKT, fromWKB, fromTable, fromShapefile, toRows, toGeoJSON, xml };
G.ShapeOpen = API; if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
