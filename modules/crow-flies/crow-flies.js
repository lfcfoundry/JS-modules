/* crow-flies 0.1.0 - how far apart two places are in a straight line over the Earth. One file, no dependencies.
 * Version 0.1.0 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules
 *   CrowFlies.miles([-83.0458, 42.3314], [-118.2437, 34.0522]) -> 1983.36     places are [longitude, latitude]
 * Measured on the Earth's true, slightly flattened shape (the WGS 84 measurements that GPS uses). Method: T. Vincenty, 1975. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.CrowFlies = make(); })(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const A = 6378137, F = 1 / 298.257223563, B = A * (1 - F), R = Math.PI / 180, MILE = 1609.344;
const bad = s => { throw new Error('crow-flies: ' + s); };
/* a place: [longitude, latitude], or an object with lon, lng or longitude, and lat or latitude */
const place = (p, which) => {
  const list = Array.isArray(p) || ArrayBuffer.isView(p), lon = list ? p[0] : p && (p.lon ?? p.lng ?? p.longitude), lat = list ? p[1] : p && (p.lat ?? p.latitude);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) bad(`the ${which} place needs a longitude and a latitude, both numbers`);
  if (Math.abs(lat) > 90) bad(`the ${which} place has latitude ${lat}, which is past the pole. Places are [longitude, latitude], in that order`);
  return [lon, lat];
};
/* Vincenty's method. NaN when it does not settle, which happens only close to the exact opposite side of the Earth. */
const line = (x1, y1, x2, y2) => {
  const L = (((x2 - x1) % 360 + 540) % 360 - 180) * R; if (y1 === y2 && L === 0) return 0;
  const U = Math.atan((1 - F) * Math.tan(y1 * R)), V = Math.atan((1 - F) * Math.tan(y2 * R)), su = Math.sin(U), cu = Math.cos(U), sv = Math.sin(V), cv = Math.cos(V);
  let l = L;
  for (let i = 0; i < 60; i++) {
    const sl = Math.sin(l), cl = Math.cos(l), s = Math.hypot(cv * sl, cu * sv - su * cv * cl); if (s === 0) return Math.abs(L) < 1 ? 0 : NaN;
    const c = su * sv + cu * cv * cl, g = Math.atan2(s, c), a = cu * cv * sl / s, k = 1 - a * a, m = k > 1e-15 ? c - 2 * su * sv / k : 0;
    const C = F / 16 * k * (4 + F * (4 - 3 * k)), was = l; l = L + (1 - C) * F * a * (g + C * s * (m + C * c * (2 * m * m - 1)));
    if (Math.abs(l) > Math.PI) return NaN;
    if (Math.abs(l - was) < 1e-12) {
      const u = k * (A * A - B * B) / (B * B), P = 1 + u / 16384 * (4096 + u * (-768 + u * (320 - 175 * u))), Q = u / 1024 * (256 + u * (-128 + u * (74 - 47 * u)));
      return B * P * (g - Q * s * (m + Q / 4 * (c * (2 * m * m - 1) - Q / 6 * m * (4 * s * s - 3) * (4 * m * m - 3))));
    }
  }
  return NaN;
};
/* Nearly opposite places: go by way of a point a quarter of the way around, and find the direction that makes the trip shortest. Each half settles. */
const opposite = (x1, y1, x2, y2) => {
  const sy = Math.sin(y1 * R), cy = Math.cos(y1 * R);
  const by = d => { const la = Math.asin(Math.max(-1, Math.min(1, cy * Math.cos(d)))) / R, lo = x1 + Math.atan2(Math.sin(d) * cy, -sy * Math.sin(la * R)) / R; return line(x1, y1, lo, la) + line(lo, la, x2, y2); };
  const N = 48, near = []; for (let i = 0; i < N; i++) near.push(by(i / N * 2 * Math.PI));
  let best = Infinity;
  near.forEach((v, i) => { if (v > near[(i + 1) % N] || v > near[(i + N - 1) % N]) return; let a = (i - 1) / N * 2 * Math.PI, b = (i + 1) / N * 2 * Math.PI; for (let j = 0; j < 60; j++) { const p = a + (b - a) * .382, q = a + (b - a) * .618; if (by(p) < by(q)) b = q; else a = p; } best = Math.min(best, by((a + b) / 2)); });
  return best;
};
const meters = (from, to) => { const a = place(from, 'first'), b = place(to, 'second'), d = line(a[0], a[1], b[0], b[1]); return d === d ? d : opposite(a[0], a[1], b[0], b[1]); };
const miles = (from, to) => meters(from, to) / MILE, km = (from, to) => meters(from, to) / 1000;
/* text(from, to, 'miles' or 'km'): ready to show. Short distances in feet (below a tenth of a mile) or meters (below 1 km), one decimal below 100, whole numbers above. */
const text = (from, to, unit = 'miles') => { if (unit !== 'miles' && unit !== 'km') bad("the unit is 'miles' or 'km'"); const m = meters(from, to), f = Math.round(m / .3048); if (unit === 'miles' ? f < 528 : Math.round(m) < 1000) return unit === 'miles' ? f + (f === 1 ? ' foot' : ' feet') : Math.round(m) + (Math.round(m) === 1 ? ' meter' : ' meters'); const v = unit === 'km' ? km(from, to) : miles(from, to), n = v < 99.95 ? 1 : 0; return v.toFixed(n).replace(/\B(?=(\d{3})+$)/g, ',') + ' ' + (unit === 'miles' && v.toFixed(n) === '1.0' ? 'mile' : unit); };
return { version: '0.1.0', api: 0, meters, miles, km, text };
});
