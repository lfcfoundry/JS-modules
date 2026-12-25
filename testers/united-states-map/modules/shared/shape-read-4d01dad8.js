/* Reads a person's own shapes: GeoJSON, KML, CSV/TSV with latitude and longitude, or a .zip holding one of those. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
/* Everything is read in the browser; nothing is sent anywhere. Result of read(): { features, note } where each feature is
   { name, props, polys: [[ring, hole, ...], ...], lines: [[[lon,lat],...], ...], pts: [[lon,lat], ...] } and a ring is [[lon,lat], ...]. */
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
function fromKML(text) {
  const d = new DOMParser().parseFromString(text, 'application/xml'); if (d.querySelector('parsererror')) throw Error('That file is not readable as KML.');
  const coords = e => String(e.textContent).trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2);
  const out = [];
  for (const p of d.getElementsByTagName('Placemark')) {
    const props = {}, nm = p.getElementsByTagName('name')[0]; for (const x of p.getElementsByTagName('Data')) { const v = x.getElementsByTagName('value')[0]; props[x.getAttribute('name')] = v ? v.textContent : ''; }
    for (const x of p.getElementsByTagName('SimpleData')) props[x.getAttribute('name')] = x.textContent;
    const ds = p.getElementsByTagName('description')[0]; if (ds && !('description' in props)) props.description = ds.textContent.trim().slice(0, 300);
    const f = blank(nm ? nm.textContent.trim() : 'Shape ' + (out.length + 1), props);
    for (const g of p.getElementsByTagName('Polygon')) { const rs = []; const o = g.getElementsByTagName('outerBoundaryIs')[0]; if (o) rs.push(coords(o.getElementsByTagName('coordinates')[0] || o)); for (const h of g.getElementsByTagName('innerBoundaryIs')) rs.push(coords(h.getElementsByTagName('coordinates')[0] || h)); const q = poly(rs); if (q) f.polys.push(q); }
    for (const g of p.getElementsByTagName('LineString')) { const l = line(coords(g.getElementsByTagName('coordinates')[0] || g)); if (l.length > 1) f.lines.push(l); }
    for (const g of p.getElementsByTagName('Point')) { const c = coords(g.getElementsByTagName('coordinates')[0] || g); if (c[0] && good(c[0])) f.pts.push(pt(c[0])); }
    if (f.polys.length || f.lines.length || f.pts.length) out.push(f);
  }
  return out;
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
// zip: read the directory at the end, then inflate each wanted file with the browser's own decompressor
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65600); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw Error('That zip file is damaged.');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const out = [];
  for (let i = 0; i < n; i++) { if (v.getUint32(p, true) !== 0x02014b50) break; const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), len = v.getUint16(p + 28, true), ex = v.getUint16(p + 30, true), cm = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + len));
    p += 46 + len + ex + cm; out.push({ name, how, size, at }); }
  return out.map(f => ({ name: f.name, bytes: async () => { const h = f.at, s = h + 30 + v.getUint16(h + 26, true) + v.getUint16(h + 28, true), raw = u8.subarray(s, s + f.size);
    if (f.how === 0) return raw; if (f.how !== 8) throw Error('That zip uses a packing this page cannot open.');
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); } }));
}

/* ---- shapefiles: .shp shapes, .dbf columns, .prj map projection (Snyder's inverse formulas; datum shifts are not applied) ---- */
const RAD = Math.PI / 180;
function wkt(txt) { // the few numbers a projection needs out of a .prj
  const num = (re, d) => { const m = re.exec(txt); return m ? +m[1] : d; }, par = n => num(new RegExp('PARAMETER\\["' + n + '",\\s*([-\\d.eE+]+)\\]', 'i'), undefined);
  const g = /^\s*GEOG(CS|CRS)/i.test(txt) || !/PROJ(CS|CRS)/i.test(txt) && /GEOG/i.test(txt); if (g) return null;
  const pj = (/PROJECTION\["([^"]+)"/i.exec(txt) || /METHOD\["([^"]+)"/i.exec(txt) || [])[1] || '', sp = /SPHEROID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i.exec(txt) || /ELLIPSOID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i.exec(txt);
  const unit = /UNIT\["[^"]*",\s*([\d.]+)\]\s*(,\s*AUTHORITY\[[^\]]*\])?\s*\]\s*$/i.exec(txt.replace(/\s+/g, ' ').replace(/,\s*AXIS\[[^\]]*\]/gi, '')); const last = [...txt.matchAll(/UNIT\["[^"]*",\s*([\d.]+)/gi)].pop();
  return { name: pj, a: sp ? +sp[1] : 6378137, f: sp && +sp[2] ? 1 / +sp[2] : 0, unit: last ? +last[1] : 1, fe: par('False_Easting') ?? 0, fn: par('False_Northing') ?? 0, lon0: (par('Central_Meridian') ?? par('Longitude_Of_Center') ?? par('Longitude_Of_Origin') ?? 0) * RAD,
    lat0: (par('Latitude_Of_Origin') ?? par('Latitude_Of_Center') ?? 0) * RAD, k0: par('Scale_Factor') ?? 1, p1: par('Standard_Parallel_1'), p2: par('Standard_Parallel_2') };
}
function inverse(P) { // returns (x, y) in the file's units to [lon, lat] in degrees
  const { a } = P, f = P.f, e2 = f * (2 - f), e = Math.sqrt(e2), ep2 = e2 / (1 - e2), n0 = P.name.toLowerCase();
  const mm = p => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2), tt = p => Math.tan(Math.PI / 4 - p / 2) / (e ? ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2) : 1);
  const xy = (x, y) => [(x - P.fe) * P.unit, (y - P.fn) * P.unit];
  if (/transverse_mercator|gauss_kruger/.test(n0)) { const c0 = 1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256, M0 = a * (c0 * P.lat0 - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * P.lat0) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * P.lat0) - 35 * e2 ** 3 / 3072 * Math.sin(6 * P.lat0)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    return (X, Y) => { const [x, y] = xy(X, Y), mu = (M0 + y / P.k0) / (a * c0), p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + 151 * e1 ** 3 / 96 * Math.sin(6 * mu) + 1097 * e1 ** 4 / 512 * Math.sin(8 * mu);
      const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * P.k0);
      const lat = p1 - N1 * Math.tan(p1) / R1 * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
      const lon = P.lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1); return [lon / RAD, lat / RAD]; }; }
  if (/lambert_conformal_conic/.test(n0)) { const two = P.p2 != null && P.p1 != null && Math.abs(P.p1 - P.p2) > 1e-9, s1 = (P.p1 ?? P.lat0 / RAD) * RAD, s2 = (P.p2 ?? P.p1 ?? P.lat0 / RAD) * RAD,
      n = two ? (Math.log(mm(s1)) - Math.log(mm(s2))) / (Math.log(tt(s1)) - Math.log(tt(s2))) : Math.sin(s1), k = two ? 1 : P.k0, F = mm(s1) / (n * tt(s1) ** n), r0 = a * F * k * tt(P.lat0) ** n;
    return (X, Y) => { const [x, y] = xy(X, Y), sg = Math.sign(n), r = sg * Math.hypot(x, r0 - y), t = (r / (a * F * k)) ** (1 / n), th = Math.atan2(sg * x, sg * (r0 - y)); let lat = Math.PI / 2 - 2 * Math.atan(t);
      for (let i = 0; i < 8; i++) lat = Math.PI / 2 - 2 * Math.atan(t * (e ? ((1 - e * Math.sin(lat)) / (1 + e * Math.sin(lat))) ** (e / 2) : 1)); return [(th / n + P.lon0) / RAD, lat / RAD]; }; }
  if (/albers/.test(n0)) { const q = p => (1 - e2) * (Math.sin(p) / (1 - e2 * Math.sin(p) ** 2) - (e ? Math.log((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) / (2 * e) : 0)), s1 = (P.p1 ?? 0) * RAD, s2 = (P.p2 ?? P.p1 ?? 0) * RAD, n = (mm(s1) ** 2 - mm(s2) ** 2) / (q(s2) - q(s1)) || Math.sin(s1), C = mm(s1) ** 2 + n * q(s1), r0 = a * Math.sqrt(C - n * q(P.lat0)) / n;
    return (X, Y) => { const [x, y] = xy(X, Y), r = Math.hypot(x, r0 - y), th = Math.atan2(x, r0 - y), qq = (C - r * r * n * n / (a * a)) / n; let p = Math.asin(Math.max(-1, Math.min(1, qq / 2)));
      for (let i = 0; i < 12 && e; i++) { const s = Math.sin(p); p += (1 - e2 * s * s) ** 2 / (2 * Math.cos(p)) * (qq / (1 - e2) - s / (1 - e2 * s * s) + Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); } return [(th / n + P.lon0) / RAD, p / RAD]; }; }
  if (/mercator/.test(n0)) { const sphere = /auxiliary/.test(n0) || !e; return (X, Y) => { const [x, y] = xy(X, Y); let lat = Math.PI / 2 - 2 * Math.atan(Math.exp(-y / (a * (sphere ? 1 : P.k0)))); if (!sphere) { const t = Math.exp(-y / (a * P.k0)); for (let i = 0; i < 8; i++) lat = Math.PI / 2 - 2 * Math.atan(t * ((1 - e * Math.sin(lat)) / (1 + e * Math.sin(lat))) ** (e / 2)); } return [(x / (a * (sphere ? 1 : P.k0)) + P.lon0) / RAD, lat / RAD]; }; }
  throw Error('This shapefile uses the projection "' + P.name + '", which this page cannot undo yet. In your mapping program, save a copy in WGS 84 (longitude and latitude) and add that.');
}
function parseShp(buf) {
  const v = new DataView(buf), out = []; let p = 100; const end = Math.min(buf.byteLength, v.getUint32(24) * 2);
  while (p + 12 <= end) { const len = v.getUint32(p + 4) * 2, q = p + 8, t = v.getInt32(q, true); p = q + len; const rec = { t, parts: [] };
    if (t === 0) { out.push(rec); continue; }
    if (t === 1 || t === 11 || t === 21) rec.parts.push([[v.getFloat64(q + 4, true), v.getFloat64(q + 12, true)]]);
    else if (t === 8 || t === 18 || t === 28) { const n = v.getInt32(q + 36, true), a = []; for (let i = 0; i < n; i++) a.push([v.getFloat64(q + 40 + i * 16, true), v.getFloat64(q + 48 + i * 16, true)]); rec.parts.push(a); }
    else if (t === 3 || t === 13 || t === 23 || t === 5 || t === 15 || t === 25) { const np = v.getInt32(q + 36, true), n = v.getInt32(q + 40, true), at = q + 44 + np * 4, st = []; for (let i = 0; i < np; i++) st.push(v.getInt32(q + 44 + i * 4, true)); st.push(n);
      for (let i = 0; i < np; i++) { const a = []; for (let j = st[i]; j < st[i + 1]; j++) a.push([v.getFloat64(at + j * 16, true), v.getFloat64(at + j * 16 + 8, true)]); rec.parts.push(a); } }
    else throw Error('This shapefile holds a shape type (' + t + ') this page cannot read.');
    out.push(rec); }
  return out;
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
  recs.forEach((rec, i) => { const props = rows[i] || {}, f = blank(nameOf(props, 'Shape ' + (i + 1)), props); if (rec.t === 0) return;
    if ([1, 11, 21, 8, 18, 28].includes(rec.t)) for (const a of rec.parts) for (const p of map(a)) { if (good(p)) f.pts.push(pt(p)); }
    else if ([3, 13, 23].includes(rec.t)) for (const a of rec.parts) { const l = line(map(a)); if (l.length > 1) f.lines.push(l); }
    else { let cur = null; for (const a of rec.parts) { const r = ring(map(a)); if (!r) continue; const cw = orient(a) < 0; if (cw || !cur) { cur = [r]; f.polys.push(cur); } else cur.push(r); } }
    if (f.polys.length || f.lines.length || f.pts.length) out.push(f); });
  if (!inv && out.length && out.slice(0, 50).some(f => [...f.pts, ...f.lines.flat(), ...f.polys.flat(2)].some(p => !good(p)))) throw Error('This shapefile has no .prj file, so its map projection is unknown. Add the .prj file to the zip, or save a copy in WGS 84 (longitude and latitude).');
  return out;
}
const KIND = n => { const l = n.toLowerCase(); return /\.(geo)?json$/.test(l) ? 'json' : /\.kml$/.test(l) ? 'kml' : /\.(csv|tsv|txt)$/.test(l) ? 'table' : /\.shp$/.test(l) ? 'shp' : null; };
function readText(text, name) {
  const t = text.replace(/^\uFEFF/, '').trimStart(); let f, note = '';
  if (t[0] === '{' || t[0] === '[') { let j; try { j = JSON.parse(t); } catch (e) { throw Error('That file looks like GeoJSON but is not valid: ' + e.message); } f = fromGeoJSON(j); }
  else if (t[0] === '<') f = fromKML(t);
  else { f = fromTable(t); if (f.bad) note = f.bad + ' rows had no usable latitude and longitude and were skipped.'; }
  if (!f.length) throw Error('No shapes or points were found in ' + (name || 'that file') + '.');
  return { features: f, note };
}
// bytes is an ArrayBuffer (a file) and name is its file name; text may be given instead (pasted)
async function read(bytes, name, text) {
  if (text != null) return readText(text, name);
  const u8 = new Uint8Array(bytes);
  if (u8[0] === 0x50 && u8[1] === 0x4b) { const files = (await unzip(bytes)).filter(f => !/(^|\/)(__MACOSX|\.)/.test(f.name));
    const shp = files.find(f => /\.shp$/i.test(f.name));
    if (shp) { const base = shp.name.replace(/\.shp$/i, ''), sib = x => files.find(f => f.name.toLowerCase() === (base + x).toLowerCase());
      const [a, d, p] = await Promise.all([shp.bytes(), sib('.dbf') && sib('.dbf').bytes(), sib('.prj') && sib('.prj').bytes()]); const buf = u => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
      const f = fromShapefile(buf(a), d ? buf(d) : null, p ? new TextDecoder().decode(p) : null); if (!f.length) throw Error('No shapes were found in ' + shp.name + '.');
      return { features: f, note: ('Read ' + shp.name + (d ? '' : ' (no .dbf, so no names or columns)') + (p ? '' : ' (no .prj)') + ' from the zip.') }; }
    for (const f of files) { const k = KIND(f.name); if (k && k !== 'shp') { const r = readText(new TextDecoder().decode(await f.bytes()), f.name); r.note = (r.note + ' Read ' + f.name + ' from the zip.').trim(); return r; } }
    throw Error('No shapefile, GeoJSON, KML or table file was found inside that zip.'); }
  return readText(new TextDecoder().decode(u8), name);
}
G.gatlasShapeRead = { fromShapefile, read, readText, fromGeoJSON, fromKML, fromTable, table, unzip };
if (typeof module !== 'undefined') module.exports = G.gatlasShapeRead;
})(typeof window !== 'undefined' ? window : globalThis);
