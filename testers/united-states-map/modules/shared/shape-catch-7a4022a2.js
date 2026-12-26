/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Shape Catch 1.0.0 (name chosen by the owner): drag a box or a circle on a map and find what is inside.
 * One piece for every app: Gatlas layers, the territory builder, and any page with a canvas and a view {x,y,w,h,a}.
 *
 *   const C = gatlasShapeCatch;
 *   const h = C.drag({ el: canvas, tool: () => 'box' | 'circle' | null, onMove(g), onDone(g) });   // g = { tool, x0, y0, x1, y1 } in screen pixels
 *   h.off();
 *   const s = C.shape(g);                      // { inside(sx, sy), bbox: [minX, minY, maxX, maxY] in pixels, outline(n) }
 *   const idx = C.index(xs, ys);               // points in map coordinates (Float32Array/Array); built once, any size
 *   C.points(idx, s, view, rect)               // -> indices of points inside (picks a straight scan for small sets, a grid for big ones)
 *   C.areas({ cx, cy, box, vertices }, s, view, rect, 'center' | 'touch', skip)  // -> indices of areas whose center (or any corner, or whose box holds the shape's middle) is inside
 *   C.toScreen(view, x, y, rect), C.toMap(view, sx, sy, rect)
 * view: x, y = centre, w, h = half extents, a = rotation (radians); rect = canvas.getBoundingClientRect().

 * Switch point set from timings in Chromium 156, Firefox 158 and WebKitGTK 2.54.5 (a box over a fifth of the view): at 5,000 points a plain scan takes 0.17 to 0.30 ms in all three, so no grid; at 10,000 the grid is 1.4x (Chromium), 7x (Firefox) and 3x (WebKitGTK) faster; at 50,000 it is 1.4x to 5x faster.
 * "Best tool for the job": under 5,000 points a plain scan wins (no grid to build); above that a grid of cells is built once and only
 * the cells under the shape's map-space bounding box are looked at, so a small shape on a 10-million-point set costs the same as on a small one.
 */
(function (G) {
'use strict';
const toScreen = (v, x, y, r) => { const c = Math.cos(v.a || 0), s = Math.sin(v.a || 0); return [r.left + ((x * c - y * s - v.x) / v.w + 1) / 2 * r.width, r.top + ((x * s + y * c - v.y) / v.h + 1) / 2 * r.height]; };
const toMap = (v, sx, sy, r) => { const c = Math.cos(v.a || 0), s = Math.sin(v.a || 0), qx = v.x + ((sx - r.left) / r.width * 2 - 1) * v.w, qy = v.y + ((sy - r.top) / r.height * 2 - 1) * v.h; return [qx * c + qy * s, qy * c - qx * s]; };

function shape(g) {
  if (g.tool === 'box') {
    const a = Math.min(g.x0, g.x1), b = Math.min(g.y0, g.y1), c = Math.max(g.x0, g.x1), d = Math.max(g.y0, g.y1);
    return { tool: 'box', bbox: [a, b, c, d], mid: [(a + c) / 2, (b + d) / 2], inside: (x, y) => x >= a && x <= c && y >= b && y <= d,
      outline: () => [[a, b], [c, b], [c, d], [a, d]] };
  }
  const R = Math.hypot(g.x1 - g.x0, g.y1 - g.y0), R2 = R * R;
  return { tool: 'circle', bbox: [g.x0 - R, g.y0 - R, g.x0 + R, g.y0 + R], mid: [g.x0, g.y0], inside: (x, y) => (x - g.x0) * (x - g.x0) + (y - g.y0) * (y - g.y0) <= R2,
    outline: (n = 48) => { const o = []; for (let i = 0; i < n; i++) o.push([g.x0 + R * Math.cos(i / n * 2 * Math.PI), g.y0 + R * Math.sin(i / n * 2 * Math.PI)]); return o; } };
}

// the shape's bounding box in map coordinates (a turned map makes it larger than the pixel box)
function mapBox(s, v, r) {
  const [a, b, c, d] = s.bbox, q = [toMap(v, a, b, r), toMap(v, c, b, r), toMap(v, c, d, r), toMap(v, a, d, r)];
  return [Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1])), Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))];
}

const SMALL = 5000;
function index(xs, ys) {
  const n = ys.length, idx = { xs, ys, n, grid: null };
  if (n <= SMALL) return idx;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = xs[i], y = ys[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const side = Math.max(1, Math.min(1024, Math.round(Math.sqrt(n / 4)))), w = (x1 - x0) || 1, h = (y1 - y0) || 1;
  const cell = new Int32Array(n), count = new Int32Array(side * side + 1);
  for (let i = 0; i < n; i++) { const cx = Math.min(side - 1, ((xs[i] - x0) / w * side) | 0), cy = Math.min(side - 1, ((ys[i] - y0) / h * side) | 0), c = cy * side + cx; cell[i] = c; count[c + 1]++; }
  for (let i = 0; i < side * side; i++) count[i + 1] += count[i];
  const fill = count.slice(0, side * side), order = new Int32Array(n);
  for (let i = 0; i < n; i++) order[fill[cell[i]]++] = i;
  idx.grid = { x0, y0, w, h, side, start: count, order };
  return idx;
}

function points(idx, s, v, r) {
  const out = [], test = i => { const p = toScreen(v, idx.xs[i], idx.ys[i], r); if (s.inside(p[0], p[1])) out.push(i); };
  if (!idx.grid) { for (let i = 0; i < idx.n; i++) test(i); return out; }
  const G = idx.grid, m = mapBox(s, v, r);
  const ca = Math.max(0, Math.floor((m[0] - G.x0) / G.w * G.side)), cb = Math.min(G.side - 1, Math.floor((m[2] - G.x0) / G.w * G.side));
  const ra = Math.max(0, Math.floor((m[1] - G.y0) / G.h * G.side)), rb = Math.min(G.side - 1, Math.floor((m[3] - G.y0) / G.h * G.side));
  for (let y = ra; y <= rb; y++) for (let x = ca; x <= cb; x++) { const c = y * G.side + x; for (let k = G.start[c]; k < G.start[c + 1]; k++) test(G.order[k]); }
  return out.sort((a, b) => a - b);
}

// A = { cx, cy: area centers (map), box: [x0,y0,x1,y1 per area] (optional), vertices(i, cb) calls cb(x, y) for each corner (optional, "touch" only) }
function areas(A, s, v, r, mode, skip) {
  const out = [], n = A.cx.length, m = mode === 'touch' ? mapBox(s, v, r) : null;
  for (let i = 0; i < n; i++) {
    if (skip && skip(i)) continue;
    const p = toScreen(v, A.cx[i], A.cy[i], r);
    if (s.inside(p[0], p[1])) { out.push(i); continue; }
    if (!m) continue;
    if (A.box && (A.box[i * 4 + 2] < m[0] || A.box[i * 4] > m[2] || A.box[i * 4 + 3] < m[1] || A.box[i * 4 + 1] > m[3])) continue;
    let hit = false;
    if (A.vertices) A.vertices(i, (x, y) => { if (hit) return; const q = toScreen(v, x, y, r); if (s.inside(q[0], q[1])) hit = true; });
    if (!hit && A.box) { const [mx, my] = toMap(v, s.mid[0], s.mid[1], r); hit = mx >= A.box[i * 4] && mx <= A.box[i * 4 + 2] && my >= A.box[i * 4 + 1] && my <= A.box[i * 4 + 3] && (!A.holds || A.holds(i, mx, my)); }
    if (hit) out.push(i);
  }
  return out;
}

// pointer drag with a dashed preview; the drag never moves the map. Tap (under minPx) is passed to onTap, if given.
function drag(o) {
  const el = o.el, min = o.minPx == null ? 6 : o.minPx, NS = 'http://www.w3.org/2000/svg', sheet = document.createElementNS(NS, 'svg');
  sheet.setAttribute('style', 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:25'); document.body.append(sheet);
  let g = null;
  const show = () => { sheet.replaceChildren(); if (!g) return; const s = shape(g), e = document.createElementNS(NS, g.tool === 'box' ? 'rect' : 'circle');
    const a = g.tool === 'box' ? { x: s.bbox[0], y: s.bbox[1], width: s.bbox[2] - s.bbox[0], height: s.bbox[3] - s.bbox[1] } : { cx: g.x0, cy: g.y0, r: (s.bbox[2] - s.bbox[0]) / 2 };
    for (const [k, v] of Object.entries({ ...a, fill: '#14333c18', stroke: '#14333c', 'stroke-width': 2, 'stroke-dasharray': '7 5' })) e.setAttribute(k, v); sheet.append(e); };
  const down = e => { const t = o.tool(); if (!t || e.target !== el || e.button > 0) return; g = { id: e.pointerId, tool: t, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY }; e.stopPropagation(); e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) {} };
  const move = e => { if (!g || e.pointerId !== g.id) return; g.x1 = e.clientX; g.y1 = e.clientY; e.stopPropagation(); show(); o.onMove && o.onMove(g); };
  const up = e => { if (!g || e.pointerId !== g.id) return; const d = g; g = null; show(); if (e.type === 'pointercancel') return; e.stopPropagation(); if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < min) { o.onTap && o.onTap(d); return; } o.onDone && o.onDone(d); };
  const ev = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]];
  for (const [k, f] of ev) window.addEventListener(k, f, true);
  return { off() { for (const [k, f] of ev) window.removeEventListener(k, f, true); sheet.remove(); } };
}

G.gatlasShapeCatch = { shape, index, points, areas, drag, toScreen, toMap, mapBox };
if (typeof module !== 'undefined') module.exports = G.gatlasShapeCatch;
})(typeof window !== 'undefined' ? window : globalThis);
