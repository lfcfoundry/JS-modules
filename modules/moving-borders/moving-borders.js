/* moving-borders 0.1.0 - land that changes hands as a front moving over the map, instead of one picture fading into another.
 * One file, no dependencies. The planning half runs anywhere (page, worker, Node); the painter needs WebGL2.
 * Version 0.1.0 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules
 *   const plan = MovingBorders.plan({ box: [w, s, e, n], perDegree: 40, zones, moments: [{ north: 'red', south: 'blue' }, ...], changes: [{ moves: [...] }] });
 *   const map = MovingBorders.painter(gl);  await map.add({ box, pictures, when: plan });  map.draw({ a: 0, p: .4, view: [w, s, e, n] });
 * Two ideas: every spot of land gets the time (0 to 1) at which it changes hands, and one number p then draws any picture of the change. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MovingBorders = make(); })(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, num = Number.isFinite, bad = s => { throw new Error('moving-borders: ' + s); };
const isPoint = q => Array.isArray(q) && q.length === 2 && num(q[0]) && num(q[1]), isSpot = q => Array.isArray(q) && q.length > 1 && num(q[0]) && num(q[1]);
function checkBox(b) { if (!Array.isArray(b) || b.length !== 4 || !b.every(num) || b[2] <= b[0] || b[3] <= b[1]) bad('box must be [west, south, east, north], with east above west and north above south'); return b; }

/* ---- grids: row 0 is the north edge, one cell after the other ---- */
/* outlines: an array of polygons, each an array of rings of [lon, lat]; also takes GeoJSON geometry, feature or collection */
function rings(g) {
  if (!g) bad('an outline is missing');
  if (g.type === 'FeatureCollection') return g.features.flatMap(rings); if (g.type === 'Feature') return rings(g.geometry); if (g.type === 'GeometryCollection') return g.geometries.flatMap(rings);
  if (g.type === 'Polygon') return [g.coordinates]; if (g.type === 'MultiPolygon') return g.coordinates; if (g.type) bad(`outlines must be areas, not ${g.type}`);
  if (Array.isArray(g) && isSpot(g[0])) return [[g]]; if (Array.isArray(g) && Array.isArray(g[0]) && isSpot(g[0][0])) return [g]; if (Array.isArray(g) && Array.isArray(g[0]) && Array.isArray(g[0][0]) && isSpot(g[0][0][0])) return g; bad('an outline must be GeoJSON or rings of [lon, lat] points');
}
/* marks the cells whose middle lies inside; one polygon at a time, so pieces that overlap stay filled and holes stay open */
function fill(g, box, w, h, put) {
  const sx = w / (box[2] - box[0]), sy = h / (box[3] - box[1]), rows = new Map();
  for (const poly of rings(g)) { rows.clear();
    for (const r of poly) for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; let x0 = (a[0] - box[0]) * sx - .5, y0 = (box[3] - a[1]) * sy - .5, x1 = (b[0] - box[0]) * sx - .5, y1 = (box[3] - b[1]) * sy - .5; if (y0 === y1) continue; if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      for (let y = Math.max(0, Math.ceil(y0)), e = Math.min(h - 1, Math.ceil(y1) - 1); y <= e; y++) { let q = rows.get(y); if (!q) rows.set(y, q = []); q.push(x0 + (x1 - x0) * (y - y0) / (y1 - y0)); } }
    for (const [y, q] of rows) { q.sort((a, b) => a - b); for (let i = 0; i + 1 < q.length; i += 2) for (let x = Math.max(0, Math.ceil(q[i])), e = Math.min(w - 1, Math.floor(q[i + 1])); x <= e; x++) put(y * w + x); } }
}
/* for every cell: how far the nearest marked cell is (in cells north to south) and which one. wide: how wide a cell is against its height on the ground */
function nearest(mark, w, h, wide = 1) {
  const INF = 1e20, n = Math.max(w, h), up = new Int32Array(w * h).fill(-1), dist = new Float32Array(w * h).fill(INF), from = new Int32Array(w * h).fill(-1);
  for (let x = 0; x < w; x++) { let last = -1; for (let y = 0; y < h; y++) { if (mark[y * w + x]) last = y; up[y * w + x] = last; } last = -1; for (let y = h - 1; y >= 0; y--) { const i = y * w + x; if (mark[i]) last = y; if (last >= 0 && (up[i] < 0 || last - y < y - up[i])) up[i] = last; } }
  const v = new Int32Array(n), z = new Float64Array(n + 1), W2 = wide * wide;
  for (let y = 0; y < h; y++) { let k = -1; const g = x => { const u = up[y * w + x]; return (u - y) * (u - y); };
    for (let x = 0; x < w; x++) { if (up[y * w + x] < 0) continue; let s = -INF; while (k >= 0) { const q = v[k]; s = (g(x) / W2 + x * x - g(q) / W2 - q * q) / (2 * x - 2 * q); if (s > z[k]) break; k--; s = -INF; } v[++k] = x; z[k] = s; z[k + 1] = INF; }
    if (k < 0) continue; for (let x = 0, j = 0; x < w; x++) { while (j < k && z[j + 1] < x) j++; const q = v[j]; dist[y * w + x] = Math.sqrt((x - q) * (x - q) * W2 + g(q)); from[y * w + x] = up[y * w + q] * w + q; } }
  return { dist, from };
}
function soften(a, w, h, r) { if (!(r > 0)) return a; const R = Math.floor(4 * r + .5), k = [], b = new Float32Array(a.length), c = new Float32Array(a.length); let t = 0; for (let i = -R; i <= R; i++) { k.push(Math.exp(-i * i / 2 / r / r)); t += k[i + R]; } for (let i = 0; i < k.length; i++) k[i] /= t;
  const back = (i, n) => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - 1 - i; return i; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -R; i <= R; i++) s += a[y * w + back(x + i, w)] * k[i + R]; b[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let i = -R; i <= R; i++) { const o = back(y + i, h) * w, f = k[i + R]; for (let x = 0, e = y * w; x < w; x++) c[e + x] += b[o + x] * f; } return c; }

/* who holds what: one number per cell, an index into `names` (0 is nobody). reach: gaps and coasts up to this many degrees go to the nearest owner, so no bare strip stays along the sea. A zone given to null is nobody's on purpose and stays empty */
function owners(zones, moment, { box, w, h, names, reach = .35 }) {
  const g = new Uint8Array(w * h), list = Array.isArray(moment) ? moment : Object.entries(moment);
  for (const [zone, who] of list) { if (!(zone in zones)) bad(`there is no zone "${zone}"`); if (who === null) { fill(zones[zone], box, w, h, i => { g[i] = 255; }); continue; } let k = names.indexOf(who); if (k < 1) { if (names.length > 254) bad('at most 254 owners'); k = names.push(who) - 1; } fill(zones[zone], box, w, h, i => { g[i] = k; }); }
  const o = g.slice(); if (reach > 0) { const tall = h / (box[3] - box[1]), { dist, from } = nearest(g, w, h, (box[2] - box[0]) / w * tall), far = reach * tall; for (let i = 0; i < g.length; i++) if (!g[i] && from[i] >= 0 && dist[i] <= far) o[i] = g[from[i]]; }
  for (let i = 0; i < o.length; i++) if (o[i] === 255) o[i] = 0; return o;
}

/* plan: when every cell changes hands.
   zones: { name: outline }; moments: one list of who holds each zone per moment (later entries win), or ready grids of numbers
   changes: one per step between moments: { moves: [{ zone, during: [a, b], from: [lon, lat] or several }], rest: [a, b] } or { along: [[lon, lat], ...] } or { from: [lon, lat] }.
   Without `from` a zone falls from the side the winner already holds. Without any rule the whole change runs 0 to 1 that way. */
function plan({ box, perDegree = 40, w, h, zones = {}, moments, changes = [], reach = .35, wide, soft = .9 } = {}) {
  checkBox(box); w = w || Math.round((box[2] - box[0]) * perDegree); h = h || Math.round((box[3] - box[1]) * perDegree); if (!(w > 1 && h > 1)) bad('the grid is too small; raise perDegree'); if (w * h > 3e7) bad('the grid is too large; lower perDegree');
  if (!Array.isArray(moments) || moments.length < 2) bad('give at least two moments'); if (changes.length > moments.length - 1) bad('there are more changes than steps between moments');
  const names = [null], N = w * h, px = h / (box[3] - box[1]), kx = Math.cos((box[1] + box[3]) * Math.PI / 360); if (wide === undefined) wide = kx * (box[2] - box[0]) / w * px;
  const grid = m => ArrayBuffer.isView(m) || Array.isArray(m) && typeof m[0] === 'number', held = moments.map((m, i) => { if (!grid(m)) { const g = owners(zones, m, { box, w, h, names, reach }); if (!g.some(Boolean)) bad(`moment ${i + 1}: none of its zones lies inside the box. Points are [longitude, latitude]`); return g; } if (m.length !== N) bad(`moment ${i + 1} has ${m.length} cells, not ${N}`); return m; }), lonAt = x => box[0] + (x + .5) * (box[2] - box[0]) / w, latAt = y => box[3] - (y + .5) / px;
  const toPoints = (P, name) => { const L = isPoint(P) ? [P] : P; if (!Array.isArray(L) || !L.length || !L.every(isPoint)) bad(`${name}: "from" must be [lon, lat] or a list of them`); return i => { const lo = lonAt(i % w), la = latAt(i / w | 0), k = Math.cos(la * Math.PI / 180); let d = Infinity; for (const q of L) d = Math.min(d, Math.hypot((lo - q[0]) * k, la - q[1])); return d; }; };
  const during = (d, name) => { if (!Array.isArray(d) || d.length !== 2 || !d.every(num) || d[0] < 0 || d[1] > 1 || d[1] < d[0]) bad(`${name}: times run from 0 to 1, like [0, 0.5]`); return d; };
  // cells in order of distance, stretched over the time given; the farthest half percent arrives together, so one far island does not slow the rest
  const spread = (t, cells, dist, [a, b]) => { if (!cells.length) return; const v = Float32Array.from(cells, dist), s = v.slice().sort(), q = (s.length - 1) * .995, lo = s[0], hi = s[Math.floor(q)] + (s[Math.ceil(q)] - s[Math.floor(q)]) * (q % 1); for (let i = 0; i < v.length; i++) t[cells[i]] = a + (b - a) * clamp((v[i] - lo) / (hi - lo + 1e-6)); };
  const line = P => { const D = [0]; for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return Array.from({ length: 301 }, (_, k) => { const d = D[D.length - 1] * k / 300; let i = 1; while (i < D.length - 1 && D[i] < d) i++; const u = (d - D[i - 1]) / (D[i] - D[i - 1] || 1); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u]; }); };
  const only = (o, keys, name) => { if (!o || typeof o !== 'object') bad(`${name} must be a list of settings`); for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`${name}: there is no setting "${k}"`); };
  // cells inside any outline; only cells outside all of them (gaps and coasts) join a zone nearby
  let inside = null; const known = () => { if (!inside) { inside = new Uint8Array(N); for (const k in zones) fill(zones[k], box, w, h, i => { inside[i] = 1; }); } return inside; };
  const when = held.slice(1).map((next, n) => { const was = held[n], rule = changes[n] || {}, t = new Float32Array(N), ch = new Uint8Array(N), step = `change ${n + 1}`; only(rule, ['moves', 'rest', 'from', 'along', 'during'], step); if ([rule.moves, rule.from, rule.along].filter(Boolean).length > 1) bad(`${step}: use one of moves, from and along`); let any = false; for (let i = 0; i < N; i++) if (was[i] !== next[i]) { ch[i] = 1; any = true; } if (!any) return t;
    const all = () => { const c = []; for (let i = 0; i < N; i++) if (ch[i]) c.push(i); return c; };
    // distance from each cell to the land its new owner holds by then (or, for an owner with no land yet, to land that does not change)
    const cur = Int32Array.from(was), fallen = new Uint8Array(N), front = cells => { const d = new Float32Array(N); for (const k of new Set(cells.map(i => next[i]))) { const own = new Uint8Array(N); let some = false; for (let i = 0; i < N; i++) if (cur[i] === k && (!ch[i] || fallen[i])) { own[i] = 1; some = true; } if (!some) for (let i = 0; i < N; i++) if (!ch[i] && was[i]) { own[i] = 1; some = true; } if (!some) bad(`${step}: the new owner holds no land yet, so say where it starts: from: [lon, lat]`); const q = nearest(own, w, h, wide).dist; for (const i of cells) if (next[i] === k) d[i] = q[i]; } return i => d[i]; };
    if (rule.along) { if (!Array.isArray(rule.along) || rule.along.length < 2 || !rule.along.every(isPoint)) bad(`${step}: "along" must be a line of [lon, lat] points`); const P = line(rule.along), cells = all(); spread(t, cells, i => { const lo = lonAt(i % w), la = latAt(i / w | 0), k = Math.cos(la * Math.PI / 180); let d = Infinity, at = 0; for (let j = 0; j < P.length; j++) { const q = Math.hypot((lo - P[j][0]) * k, la - P[j][1]); if (q < d) { d = q; at = j; } } return at / 300 + d * .06; }, during(rule.during || [0, 1], step)); }
    else { const moves = rule.moves || [], zi = new Int32Array(N); moves.forEach((m, k) => { only(m, ['zone', 'during', 'from'], `${step}, move ${k + 1}`); if (!(m.zone in zones)) bad(`${step}: there is no zone "${m.zone}"`); let hit = false; fill(zones[m.zone], box, w, h, i => { if (ch[i]) { zi[i] = k + 1; hit = true; } }); if (!hit) bad(`${step}: zone "${m.zone}" does not change hands here`); });
      if (moves.length) { const { dist, from } = nearest(zi, w, h), near = new Int32Array(N), lim = .6 * px, far = known(); for (let i = 0; i < N; i++) near[i] = zi[i] || (ch[i] && !far[i] && dist[i] < lim && from[i] >= 0 ? zi[from[i]] : 0);
        moves.forEach((m, k) => { const c = []; for (let i = 0; i < N; i++) if (near[i] === k + 1) c.push(i); if (!c.length) bad(`${step}: a later move covers all of "${m.zone}"`); spread(t, c, m.from ? toPoints(m.from, `${step}, ${m.zone}`) : front(c), during(m.during || [0, 1], `${step}, ${m.zone}`)); for (const i of c) { cur[i] = next[i]; fallen[i] = 1; } });
        const c = []; for (let i = 0; i < N; i++) if (ch[i] && !near[i]) c.push(i); if (c.length) spread(t, c, front(c), during(rule.rest || [0, 1], step)); }
      else { const c = all(); spread(t, c, rule.from ? toPoints(rule.from, step) : front(c), during(rule.during || [0, 1], step)); } }
    // cells that do not change take the time of the nearest one that does, so the front has no ragged rim at the coast
    const { from } = nearest(ch, w, h); const o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = t[from[i]]; return soften(o, w, h, soft); });
  return { box, w, h, when, held, names };
}

/* paint: one moment as a picture. picture: { width, height, data } of the plain land and sea, covering the plan's box; gives the same shape back with every owner's land tinted and outlined.
   colors: { owner: '#aa3322' or ['#aa3322', strength 0 to 1] }; owners without a color keep the plain land. land(i): 0 to 1, how much dot i is land (left out: everything) */
function paint(picture, { box, zones, moment, colors, land, reach, line = 2.2 }) {
  const { width: w, height: h } = picture, names = [null], g = owners(zones, moment, { box: checkBox(box), w, h, names, reach }), C = Float32Array.from({ length: w * h * 3 }, (_, i) => picture.data[(i / 3 | 0) * 4 + i % 3] / 255), out = new Uint8ClampedArray(w * h * 4), lum = new Float32Array(w * h); for (let i = 0; i < w * h; i++) lum[i] = C[i * 3] * .3 + C[i * 3 + 1] * .55 + C[i * 3 + 2] * .15;
  const plain = C.slice(); names.forEach((who, k) => { if (!k || !colors[who]) return; const [hex, s = .7] = [].concat(colors[who]), m6 = /^#([0-9a-f]{6})$/i.exec(hex); if (!m6) bad(`the color of ${who} must look like #aa3322`); const c = [0, 2, 4].map(j => parseInt(m6[1].slice(j, j + 2), 16) / 255), mark = new Float32Array(w * h), solid = new Uint8Array(w * h); let any = 0; for (let i = 0; i < mark.length; i++) if (g[i] === k) mark[i] = any = 1; if (!any) return;
    const m = soften(mark, w, h, 1.3); for (let i = 0; i < m.length; i++) { m[i] = clamp((m[i] - .5) * 3 + .5); solid[i] = m[i] > .5 ? 0 : 1; } const d = nearest(solid, w, h).dist, e = new Float32Array(w * h); for (let i = 0; i < e.length; i++) e[i] = d[i] > 0 && d[i] < 1e9 ? clamp(line + 1 - d[i]) : 0; const edge = soften(e, w, h, .7);
    for (let i = 0; i < m.length; i++) { const a = m[i], b = edge[i] * .85; if (!a && !b) continue; for (let j = 0; j < 3; j++) { const q = i * 3 + j, t = (plain[q] * .25 + lum[i] * .75) * (1 - s) + c[j] * (.55 + .9 * lum[i]) * s, v = C[q] * (1 - a) + t * a; C[q] = v * (1 - b) + c[j] * .42 * b; } } });
  for (let i = 0; i < w * h; i++) { const a = land ? land(i) : 1; for (let j = 0; j < 3; j++) out[i * 4 + j] = (plain[i * 3 + j] * (1 - a) + C[i * 3 + j] * a) * 255; out[i * 4 + 3] = 255; } return { width: w, height: h, data: out };
}

/* ---- the painter ---- */
const H = '#version 300 es\nprecision highp float;precision highp int;';
const VERT = H + 'uniform vec4 M;uniform vec2 A;layout(location=0)in vec2 p;layout(location=1)in vec2 t;out vec2 u;void main(){u=t;gl_Position=vec4(vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw,0.,1.);}';
// K is the picture before, K2 after, Q the time each spot changes hands: the front moves, the coast stays
const FRAG = H + 'in vec2 u;uniform sampler2D K,K2,Q;uniform float soft,al,P,warm;uniform vec4 b;uniform vec3 glow;out vec4 o;void main(){vec2 e=min(u,1.-u);float a=soft>0.?smoothstep(0.,soft,min(e.x,e.y)):1.;vec3 c=texture(K,u).rgb;if(P>=0.){float t=texture(Q,b.xy+u*b.zw).r,g=clamp(length(vec2(dFdx(t),dFdy(t))),.0002,.004),m=clamp((P-t)/(g*2.)+.5,0.,1.);vec3 c2=texture(K2,u).rgb;float dif=clamp(length(c-c2)*5.,0.,1.);c=mix(c,c2,m);c=mix(c,glow,warm*exp(-abs(t-P)/(g*7.))*dif*smoothstep(0.,.02,P)*smoothstep(1.,.98,P));}a*=al;o=vec4(c*a,a);}';
const rgb = (c, name) => { if (Array.isArray(c) && c.length === 3 && c.every(num)) return c; const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) bad(`${name} must look like #ffb85c`); return [0, 2, 4].map(j => parseInt(m[1].slice(j, j + 2), 16) / 255); };
/* place(points) -> flat [x, y, x, y, ...] (or a promise of it) in the map's own units; left out: longitude and latitude as they are. mesh: how many squares each way, for a map that bends them */
function painter(gl, { place, mesh = place ? 120 : 1, glow = [1, .72, .36], warm = .6 } = {}) {
  if (!gl || !gl.createVertexArray) bad('the painter needs a WebGL2 context'); glow = rgb(glow, 'glow');
  const sh = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); return q; }, pr = gl.createProgram(), sheets = [], textures = new Set(), buffers = []; gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) bad('the drawing program did not start: ' + gl.getProgramInfoLog(pr));
  const U = {}; for (const n of ['M', 'A', 'K', 'K2', 'Q', 'soft', 'al', 'P', 'b', 'glow', 'warm']) U[n] = gl.getUniformLocation(pr, n);
  const tex = (min, mag, load) => { const t = gl.createTexture(); textures.add(t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); for (const q of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL]) gl.pixelStorei(q, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); load(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag); for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE); gl.bindTexture(gl.TEXTURE_2D, null); return t; };
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE), room = (w, h, name) => { if (w > most || h > most) bad(`${name} is ${w} by ${h} dots; this graphics chip takes at most ${most}`); };
  const shape = async box => { const n = mesh, ll = [], ix = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) ll.push([box[0] + (box[2] - box[0]) * i / n, box[3] - (box[3] - box[1]) * j / n]); const f = place ? await place(ll) : ll.flat(), D = new Float32Array(ll.length * 4); ll.forEach((_, i) => D.set([f[i * 2], f[i * 2 + 1], i % (n + 1) / n, (i / (n + 1) | 0) / n], i * 4)); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, c = a + n + 1; ix.push(a, c, a + 1, a + 1, c, c + 1); }
    const v = gl.createVertexArray(), A = gl.createBuffer(), B = gl.createBuffer(); buffers.push(v, A, B); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, A); gl.bufferData(gl.ARRAY_BUFFER, D, gl.STATIC_DRAW); for (const [l, o] of [[0, 0], [1, 8]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 16, o); } gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, B); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW); gl.bindVertexArray(null); return { v, n: ix.length }; };
  /* add a sheet: pictures of one box, one per moment (null where a moment has none). Later sheets lie on top. soft: how much of the edge fades, 0 to 0.5. when: a plan; a sheet without one uses the first sheet's */
  async function add({ id = 'main', box, pictures, when, soft = sheets.length ? .1 : 0 }) {
    checkBox(box); if (sheets.some(q => q.id === id)) bad(`there are two sheets called "${id}"`); if (!Array.isArray(pictures) || !pictures.some(Boolean)) bad(`sheet "${id}" needs pictures`);
    if (!when && !sheets[0] && pictures.length > 1) bad('the first sheet needs a plan in "when"');
    const q = { id, box, soft }; sheets.push(q); q.shape = await shape(box);
    q.t = pictures.map((p, i) => { if (!p) return null; const w = p.width || p.videoWidth, h = p.height || p.videoHeight; room(w, h, `picture ${i + 1} of "${id}"`); return tex(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, () => { if (p.data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.data instanceof Uint8Array ? p.data : new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.byteLength)); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, p); gl.generateMipmap(gl.TEXTURE_2D); }); });
    if (when) { room(when.w, when.h, `the plan of "${id}"`); q.plan = { box: when.box, t: when.when.map(g => g ? tex(gl.LINEAR, gl.LINEAR, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, when.w, when.h, 0, gl.RED, gl.FLOAT, g)) : null) }; } return q; }
  /* a plain color under everything, for the edge of the map */
  async function under(box, color) { const c = rgb(color, 'the color under the map').map(v => Math.round(v * 255)); under.q = { shape: await shape(checkBox(box)), t: tex(gl.NEAREST, gl.NEAREST, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...c, 255]))) }; }
  /* a: the moment before, p: how far the change to moment a + 1 has come (-1 or left out: none). show: { sheet: 0 to 1 }, left out: every sheet solid.
     Where to draw: view [w, s, e, n] fills the canvas; or M [scale x, scale y, shift x, shift y] and A [cos, sin] from a map engine */
  function draw({ a = 0, p = -1, show = {}, view, M, A = [1, 0] }) {
    if (view) { const w = view[2] - view[0], h = view[3] - view[1]; M = [2 / w, 2 / h, -1 - 2 * view[0] / w, -1 - 2 * view[1] / h]; } if (!M) bad('say where to draw: view or M');
    const put = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); }, go = s => { gl.bindVertexArray(s.v); gl.drawElements(gl.TRIANGLES, s.n, gl.UNSIGNED_INT, 0); }; let missing = 0;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(pr); gl.uniform4fv(U.M, M); gl.uniform2fv(U.A, A); gl.uniform1i(U.K, 0); gl.uniform1i(U.K2, 5); gl.uniform1i(U.Q, 6); gl.uniform3fv(U.glow, glow); gl.uniform1f(U.warm, warm); gl.uniform1f(U.soft, 0); gl.uniform1f(U.al, 1); gl.uniform1f(U.P, -1); if (under.q) { put(0, under.q.t); go(under.q.shape); }
    for (const q of sheets) { const al = show[q.id] === undefined ? 1 : show[q.id]; if (!(al > 0) || !q.t) continue; const plan = q.plan || sheets[0].plan, two = p >= 0 && !!plan; if (!q.t[a] || two && (!q.t[a + 1] || !plan.t[a])) { missing++; continue; } gl.uniform1f(U.soft, q.soft); gl.uniform1f(U.al, al); gl.uniform1f(U.P, two ? p : -1); if (two) { const b = q.box, B = plan.box; gl.uniform4f(U.b, (b[0] - B[0]) / (B[2] - B[0]), (B[3] - b[3]) / (B[3] - B[1]), (b[2] - b[0]) / (B[2] - B[0]), (b[3] - b[1]) / (B[3] - B[1])); } put(5, two ? q.t[a + 1] : null); put(6, two ? plan.t[a] : null); put(0, q.t[a]); go(q.shape); }
    put(6, null); put(5, null); put(0, null); gl.bindVertexArray(null); return missing; }
  return { add, under, draw, sheets, free() { for (const t of textures) gl.deleteTexture(t); for (const b of buffers) b instanceof WebGLVertexArrayObject ? gl.deleteVertexArray(b) : gl.deleteBuffer(b); gl.deleteProgram(pr); sheets.length = 0; } };
}

return { version: '0.1.0', plan, owners, paint, painter };
});
