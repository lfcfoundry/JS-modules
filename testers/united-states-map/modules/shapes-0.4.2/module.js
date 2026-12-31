/* Your shapes: bring your own polygons, lines or points (GeoJSON, KML, CSV with latitude and longitude, or a zip of those) as a layer. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const PICK = 'uniform sampler2D C;vec4 pick(float who){int i=int(who);return texelFetch(C,ivec2(i&1023,i>>10),0);}';
const TAIL = H + 'flat in vec4 c;out vec4 o;void main(){o=vec4(c.rgb*c.a,c.a);}';
const FILL = [H + PLACE + PICK + 'layout(location=0)in vec2 p;layout(location=1)in float who;flat out vec4 c;void main(){c=pick(who);gl_Position=vec4(at(p),0.,1.);}', TAIL];
const LINE = [H + PLACE + PICK + 'uniform vec2 px;uniform float w;layout(location=0)in vec2 p;layout(location=1)in vec2 q;layout(location=2)in vec2 ts;layout(location=3)in float who;flat out vec4 c;void main(){c=pick(who);vec2 a=at(p),b=at(q);vec2 d=(b-a)/px;d=length(d)>1e-6?normalize(d):vec2(1.,0.);vec2 n=vec2(-d.y,d.x);vec2 base=mix(a,b,ts.x)+d*(ts.x*2.-1.)*w*.5*px;gl_Position=vec4(base+n*ts.y*w*.5*px,0.,1.);}', TAIL];
const DOT = [H + PLACE + PICK + 'uniform float size;layout(location=0)in vec2 p;layout(location=1)in float who;flat out vec4 c;void main(){c=pick(who);gl_PointSize=size;gl_Position=vec4(at(p),0.,1.);}',
  H + 'flat in vec4 c;out vec4 o;void main(){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);if(r>1.)discard;vec3 k=r>.62?c.rgb*.45:c.rgb;o=vec4(k*c.a,c.a);}'];
const JOBS = `mapPlugs.shapes = async (d, { breathe }) => { const cut = typeof earcut === 'function' ? earcut : earcut.default, out = [], move = [];
  for (let i = 0; i < d.polys.length; i++) { const p = d.polys[i], t = Uint32Array.from(cut(p.flat, p.holes)); out.push(t); move.push(t.buffer); if (i % 400 === 399) await breathe(); } return { out, move }; };`;
const HUES = ['#e4572e', '#2e86ab', '#3fa34d', '#8e5bb5', '#f0a202', '#d1495b', '#00798c', '#6a994e', '#b56576', '#4361ee', '#bc6c25', '#2a9d8f'];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const shade = (h, k) => '#' + rgb(h).map(v => Math.round(v * k).toString(16).padStart(2, '0')).join('');
const nice = v => Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : String(+v.toPrecision(3));
const CSS = '.shp{position:fixed;z-index:30;left:10px;top:10px;width:300px;max-height:calc(100vh - 20px);overflow:auto;background:#fffffff5;color:#14333c;border-radius:14px;box-shadow:0 8px 30px #0f2a3a40;font:14px system-ui,sans-serif;padding:10px;box-sizing:border-box}@media(min-width:641px){.shp{left:auto;right:10px}}.shp h3{margin:0 0 6px;font-size:15px;display:flex;justify-content:space-between;align-items:center}.shp button,.shp select{font:inherit;min-height:34px;border-radius:8px;border:1px solid #9ab;background:#f4f8fa;color:inherit;padding:2px 8px}.shp button.go{background:#14333c;color:#fff;border-color:#14333c}.shp .r{display:flex;gap:6px;margin:6px 0;align-items:center;flex-wrap:wrap}.shp textarea{width:100%;height:60px;box-sizing:border-box;font:12px monospace}.shp .lay{border-top:1px solid #cfdde3;padding-top:6px;margin-top:6px}.shp .st{font-size:13px;min-height:18px;color:#34545c}.shp .bad{color:#9b1c1c}.shp .drop{border:2px dashed #9ab;border-radius:10px;padding:10px;text-align:center;font-size:13px}.shp .drop.on{background:#e6f2f6}.shn{position:fixed;left:0;top:0;will-change:transform;z-index:7;pointer-events:none;font:600 12px system-ui,sans-serif;color:#102a33;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff;white-space:nowrap}.shp .info{font-size:13px;background:#eef5f8;border-radius:8px;padding:6px 8px;margin-top:6px;display:none}';

const SAMPLE = { type: 'FeatureCollection', features: [
  { type: 'Feature', properties: { name: 'East sales area', region: 'East', sales: 1200 }, geometry: { type: 'Polygon', coordinates: [[[-77, 39.5], [-74, 39.5], [-74, 42], [-77, 42], [-77, 39.5]], [[-76, 40.3], [-75, 40.3], [-75, 41], [-76, 41], [-76, 40.3]]] } },
  { type: 'Feature', properties: { name: 'West sales area', region: 'West', sales: 300 }, geometry: { type: 'MultiPolygon', coordinates: [[[[-122.6, 45], [-120, 45], [-120, 47], [-122.6, 47], [-122.6, 45]]], [[[-119, 34], [-116, 34], [-117, 36], [-119, 34]]]] } },
  { type: 'Feature', properties: { name: 'Central sales area', region: 'East', sales: 800 }, geometry: { type: 'Polygon', coordinates: [[[-90, 35], [-86, 35], [-86, 38], [-90, 38], [-90, 35]]] } },
  { type: 'Feature', properties: { name: 'Delivery route', sales: 50 }, geometry: { type: 'LineString', coordinates: [[-87, 33], [-84, 36], [-80, 34], [-77, 38]] } },
  ...[[-75.16, 39.95], [-87.6, 41.88], [-118.2, 34.05], [-95.4, 29.76], [-104.99, 39.74], [-122.3, 47.6]].map((c, i) => ({ type: 'Feature', properties: { name: 'Store ' + (i + 1), region: i % 2 ? 'West' : 'East', sales: 100 * (i + 1) * (i + 1) }, geometry: { type: 'Point', coordinates: c } }))] };
// the person's layers, kept in their own browser (IndexedDB) so they come back next visit; nothing leaves the device
const store = (() => { let db = null; const open = () => db ||= new Promise((ok, no) => { try { const r = indexedDB.open('gatlas-shapes', 1); r.onupgradeneeded = () => r.result.createObjectStore('layers', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } });
  const go = (mode, f) => open().then(d => new Promise((ok, no) => { const t = d.transaction('layers', mode), q = f(t.objectStore('layers')); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }));
  return { all: () => go('readonly', s => s.getAll()), put: rec => go('readwrite', s => s.put(rec)), del: id => go('readwrite', s => s.delete(id)), clear: () => go('readwrite', s => s.clear()) }; })();
const KEEP_MAX = 40e6, TEST = new URLSearchParams(location.search); // ?shapesSample=1 and ?shapesUrl=FILE are test switches for the bench
gatlasModule({ api: 1, kind: 'layer', id: 'shapes', version: '0.4.2', name: 'Your shapes', needs: ['common', 'shape-read', 'shape-catch'], jobs: JOBS,
  credit: 'Shapes: your own files, kept in this browser',
  start: { fill: .55, line: 2 },
  options: () => [['fill', 'Fill', [[.3, 'Light'], [.55, 'Medium'], [.85, 'Strong']]], ['line', 'Line width', [[1, 'Thin'], [2, 'Medium'], [3.5, 'Thick']]]],
  async open(ctx) {
    const m = ctx.map, { gl } = m, T = ctx.tools, K = gatlasShared.tools(ctx), R = window.gatlasShapeRead, SC = window.gatlasShapeCatch, cv = gl.canvas, { el } = K;
    T.prog('shpfill', FILL); T.prog('shpline', LINE); T.prog('shpdot', DOT); T.prog('kept', gatlasShared.KEPT);
    const st = { fill: .55, line: 2, names: new URLSearchParams(location.search).get('shapesNames') !== '0', ...(ctx.options || {}) }, still = K.kept({ clip: false, grow: 1.5, res: .6, zoom: [.55, 1.8] });
    const layers = []; let sets = [], tex = null, rev = 0, dead = false, nFeat = 0, tags = [], lastView = '', picked = null;
    const part = on => T.parts.find(P => P.i === on) || (on < 0 ? T.parts[0] : null);
    const ui = el('div'); ui.className = 'shp';
    const say = (t, bad) => { status.textContent = t; status.className = 'st' + (bad ? ' bad' : ''); };

    // colors: numbers in five steps, words in up to twelve colors, else one color
    const colorize = L => { const col = L.colorBy, vals = L.features.map(f => col ? f.props[col] : undefined); L.legend = null; L.cols = new Array(L.features.length).fill(L.color);
      if (!col) return;
      const nums = vals.map(v => v == null || v === '' ? NaN : Number(String(v).replace(/[,$%\s]/g, ''))), have = nums.filter(Number.isFinite);
      if (have.length >= vals.filter(v => v != null && v !== '').length * .9 && have.length > 1 && new Set(have).size > 6) {
        const s = have.slice().sort((a, b) => a - b), cuts = [1, 2, 3, 4].map(i => s[Math.floor(s.length * i / 5)]), ramp = ctx.ramp(5);
        L.cols = nums.map(v => Number.isFinite(v) ? ramp[cuts.filter(c => v >= c).length] : '#999999'); L.legend = ramp.map((c, i) => [c, i === 0 ? 'under ' + nice(cuts[0]) : i === 4 ? nice(cuts[3]) + ' and over' : nice(cuts[i - 1]) + ' to ' + nice(cuts[i])]);
        return; }
      const names = [...new Set(vals.map(v => v == null || v === '' ? '(none)' : String(v)))];
      if (names.length > 1 && names.length <= 12) { L.cols = vals.map(v => HUES[names.indexOf(v == null || v === '' ? '(none)' : String(v))]); L.legend = names.map((n, i) => [HUES[i], n]); } };

    const paintTex = () => { const total = nFeat * 3, rows = Math.max(1, Math.ceil(total / 1024)), px = new Uint8Array(4096 * rows); let g = 0;
      for (const L of layers) for (let i = 0; i < L.features.length; i++, g++) { const c = rgb(L.cols[i]), d = rgb(shade(L.cols[i], .55)); px.set([...c, Math.round(st.fill * 255)], g * 4); px.set([...d, 255], (nFeat + g) * 4); px.set([...c, 255], (2 * nFeat + g) * 4); }
      if (tex) gl.deleteTexture(tex); tex = K.bmp(px, 1024, rows, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST); };

    // everything of every layer, placed on the map and cut into triangles, kept on the graphics card
    const build = async () => { const mine = ++rev; for (const s of sets) for (const k of ['fill', 'strokes', 'dots', 'cents']) s[k] && s[k].free && s[k].free(); sets = []; nFeat = layers.reduce((n, L) => n + L.features.length, 0);
      if (!nFeat) { if (door) m.names(null); T.repaint(); return; }
      const ll = [], slots = []; let g = 0;
      for (const L of layers) for (const f of L.features) { const at = ll.length; for (const p of f.polys) for (const r of p) for (const v of r) ll.push(v); for (const l of f.lines) for (const v of l) ll.push(v); for (const v of f.pts) ll.push(v); slots.push({ f, g: g++, at }); }
      const pts = new Float32Array(ll.length * 2), on = new Int16Array(ll.length);
      for (let a = 0; a < ll.length; a += 100000) { const r = await T.place0(ll.slice(a, a + 100000)); if (dead || mine !== rev) return; pts.set(r.points.subarray(0, (Math.min(ll.length, a + 100000) - a) * 2), a * 2); for (let i = 0; i < r.on.length; i++) on[a + i] = r.on[i]; }
      const by = new Map(), get = P => { let s = by.get(P); if (!s) by.set(P, s = { P, poly: [], tri: [], fillPts: [], fillWho: [], seg: [], dot: [] }); return s; };
      const jobs = [], plan = []; const items = [];
      for (const { f, g: gi, at } of slots) { let k = at; f.hit = { rings: [], lines: [], pts: [], P: null }; f.sides = new Map(); const side = P => { let q = f.sides.get(P.i); if (!q) f.sides.set(P.i, q = { P, rings: [], lines: [], pts: [] }); return q; }; let cx = 0, cy = 0, ca = 0, any = false;
        for (const p of f.polys) { const P = part(on[k]); const flat = [], holes = []; let outer = true;
          for (const r of p) { if (!outer) holes.push(flat.length / 2); const first = flat.length; for (let i = 0; i < r.length; i++, k++) flat.push(pts[k * 2], pts[k * 2 + 1]); const ring = flat.slice(first);
            if (P) { const s = get(P); for (let i = 0, j = ring.length / 2 - 1; i < ring.length / 2; j = i++) s.seg.push(ring[j * 2], ring[j * 2 + 1], ring[i * 2], ring[i * 2 + 1], gi); }
            if (outer && ring.length >= 6) { let a2 = 0, sx = 0, sy = 0; for (let i = 0, j = ring.length / 2 - 1; i < ring.length / 2; j = i++) { const q = ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1]; a2 += q; sx += (ring[j * 2] + ring[i * 2]) * q; sy += (ring[j * 2 + 1] + ring[i * 2 + 1]) * q; } if (Math.abs(a2) > 1e-18 && Math.abs(a2) > ca) { ca = Math.abs(a2); cx = sx / (3 * a2); cy = sy / (3 * a2); any = true; } }
            if (P === T.parts[0]) f.hit.rings.push(ring); else if (P) side(P).rings.push(ring); outer = false; }
          if (P && flat.length >= 6) { items.push({ P, gi, flat: new Float32Array(flat), holes }); } if (P === T.parts[0]) f.hit.P = P; }
        for (const l of f.lines) { const P = part(on[k]), a = []; for (let i = 0; i < l.length; i++, k++) a.push(pts[k * 2], pts[k * 2 + 1]); if (P) { const s = get(P); for (let i = 1; i < a.length / 2; i++) s.seg.push(a[i * 2 - 2], a[i * 2 - 1], a[i * 2], a[i * 2 + 1], -gi - 1); } if (P && P !== T.parts[0]) side(P).lines.push(a); if (P === T.parts[0]) { f.hit.lines.push(a); f.hit.P = P; if (!any && a.length) { cx = a[0]; cy = a[1]; any = true; } } }
        for (const v of f.pts) { const P = part(on[k]); if (P) { const s = get(P); s.dot.push(pts[k * 2], pts[k * 2 + 1], 2 * nFeat + gi); if (P !== T.parts[0]) side(P).pts.push([pts[k * 2], pts[k * 2 + 1]]); if (P === T.parts[0]) { f.hit.pts.push([pts[k * 2], pts[k * 2 + 1]]); f.hit.P = P; } if (!any) { cx = pts[k * 2]; cy = pts[k * 2 + 1]; any = true; } } k++; }
        f.mid = any ? [cx, cy] : null; for (const q of f.sides.values()) { const r0 = q.rings[0] || q.lines[0], p0 = q.pts[0]; if (r0) { let sx = 0, sy = 0, n = r0.length / 2; for (let i = 0; i < r0.length; i += 2) { sx += r0[i]; sy += r0[i + 1]; } q.mid = [sx / n, sy / n]; } else if (p0) q.mid = p0.slice(); } }
      const cut = items.length ? await ctx.run({ plug: 'shapes', polys: items.map(i => ({ flat: i.flat, holes: i.holes })) }) : []; if (dead || mine !== rev || !cut) return;
      // a big file is cut into 16 by 16 tiles so that only the tiles on the screen are drawn
      const pb = new Map(); for (let k = 0; k < ll.length; k++) { const P = part(on[k]); if (!P) continue; let b = pb.get(P); if (!b) pb.set(P, b = [1e9, 1e9, -1e9, -1e9, 0]); const x = pts[k * 2], y = pts[k * 2 + 1]; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
      const GT = items.length > 3000 || slots.length > 3000 ? 16 : 1, tileAt = (P, x, y) => { const b = pb.get(P); if (!b || GT === 1) return 0; return Math.min(GT - 1, Math.max(0, Math.floor((y - b[1]) / (b[3] - b[1] + 1e-9) * GT))) * GT + Math.min(GT - 1, Math.max(0, Math.floor((x - b[0]) / (b[2] - b[0] + 1e-9) * GT))); };
      for (const it of items) { it.t = tileAt(it.P, it.flat[0], it.flat[1]); const b = pb.get(it.P); if (b) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let j = 0; j < it.flat.length; j += 2) { if (it.flat[j] < x0) x0 = it.flat[j]; if (it.flat[j] > x1) x1 = it.flat[j]; if (it.flat[j + 1] < y0) y0 = it.flat[j + 1]; if (it.flat[j + 1] > y1) y1 = it.flat[j + 1]; } b[4] = Math.max(b[4], x1 - x0, y1 - y0); } }
      const order = items.map((_, i) => i); if (GT > 1) order.sort((a, b) => items[a].t - items[b].t);
      for (const i of order) { const it = items[i], s = get(it.P), base = s.fillPts.length / 2, start = s.tri.length; if (GT > 1) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let j = 0; j < it.flat.length; j += 2) { if (it.flat[j] < x0) x0 = it.flat[j]; if (it.flat[j] > x1) x1 = it.flat[j]; if (it.flat[j + 1] < y0) y0 = it.flat[j + 1]; if (it.flat[j + 1] > y1) y1 = it.flat[j + 1]; } (s.cent ||= []).push((x0 + x1) / 2, (y0 + y1) / 2, it.gi); s.sumExt = (s.sumExt || 0) + Math.max(x1 - x0, y1 - y0); } for (let j = 0; j < it.flat.length; j += 2) { s.fillPts.push(it.flat[j], it.flat[j + 1]); s.fillWho.push(it.gi); } for (const t of cut[i]) s.tri.push(base + t);
        const fr = s.fr ||= [], l = fr[fr.length - 1], n = s.tri.length - start; if (l && l[0] === it.t) l[2] += n; else fr.push([it.t, start, n]); }
      for (const s of by.values()) { s.box = [1e9, 1e9, -1e9, -1e9]; for (const a of [s.fillPts, s.dot]) for (let i = 0, st_ = a === s.dot ? 3 : 2; i < a.length; i += st_) { const x = a[i], y = a[i + 1]; if (x < s.box[0]) s.box[0] = x; if (y < s.box[1]) s.box[1] = y; if (x > s.box[2]) s.box[2] = x; if (y > s.box[3]) s.box[3] = y; }
        for (let i = 0; i < s.seg.length; i += 5) for (let j = 0; j < 4; j += 2) { const x = s.seg[i + j], y = s.seg[i + j + 1]; if (x < s.box[0]) s.box[0] = x; if (y < s.box[1]) s.box[1] = y; if (x > s.box[2]) s.box[2] = x; if (y > s.box[3]) s.box[3] = y; }
        if (s.tri.length) s.fill = K.vao([[new Float32Array(s.fillPts), [[0, 2, 8, 0]]], [new Float32Array(s.fillWho), [[1, 1, 4, 0]]]], new Uint32Array(s.tri));
        s.GT = GT; s.pb = pb.get(s.P) || null; if (s.pb) for (let i = 0; i < s.seg.length; i += 5) s.pb[4] = Math.max(s.pb[4], Math.abs(s.seg[i + 2] - s.seg[i]), Math.abs(s.seg[i + 3] - s.seg[i + 1]));
        if (s.seg.length) { const n = s.seg.length / 5, f = new Float32Array(n * 6 * 7), Q = [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]]; let o = 0, ord = null;
          if (GT > 1) { const t = new Uint16Array(n), cnt = new Uint32Array(GT * GT + 1); for (let i = 0; i < n; i++) { t[i] = tileAt(s.P, (s.seg[i * 5] + s.seg[i * 5 + 2]) / 2, (s.seg[i * 5 + 1] + s.seg[i * 5 + 3]) / 2); cnt[t[i] + 1]++; } for (let i = 0; i < GT * GT; i++) cnt[i + 1] += cnt[i]; const at = cnt.slice(); ord = new Uint32Array(n); for (let i = 0; i < n; i++) ord[at[t[i]]++] = i; s.sr = []; for (let q = 0; q < GT * GT; q++) if (cnt[q + 1] > cnt[q]) s.sr.push([q, cnt[q], cnt[q + 1] - cnt[q]]); }
          for (let ii = 0; ii < n; ii++) { const i = ord ? ord[ii] : ii, x = s.seg[i * 5], y = s.seg[i * 5 + 1], u = s.seg[i * 5 + 2], v = s.seg[i * 5 + 3], w = s.seg[i * 5 + 4], who = w >= 0 ? nFeat + w : 2 * nFeat + (-w - 1); for (const [t, side] of Q) { f.set([x, y, u, v, t, side, who], o); o += 7; } }
          s.strokes = K.vao([[f, [[0, 2, 28, 0], [1, 2, 28, 8], [2, 2, 28, 16], [3, 1, 28, 24]]]]); s.nStroke = n * 6; }
        if (s.cent) { s.cents = K.vao([[new Float32Array(s.cent), [[0, 2, 12, 0], [1, 1, 12, 8]]]]); s.nCent = s.cent.length / 3; s.mext = s.sumExt / s.nCent; s.cent = null; }
        if (s.dot.length) { s.dots = K.vao([[new Float32Array(s.dot), [[0, 2, 12, 0], [1, 1, 12, 8]]]]); s.nDot = s.dot.length / 3; } }
      sets = [...by.values()]; heavy = sets.reduce((n, s) => n + (s.tri ? s.tri.length : 0) + (s.nStroke || 0) + (s.nDot || 0), 0) > 120000; paintTex(); sendNames(); T.repaint(); };

    // draw the pieces of a set that are on the screen; neighbors that follow each other are drawn in one call
    const ranges = (s, list, v, mul, draw, all) => { if (!list || !list.length || s.GT === 1 || v.a || !s.pb) return all(); const b = s.pb, tw = (b[2] - b[0]) / s.GT, th = (b[3] - b[1]) / s.GT, pad = b[4] + Math.max(tw, th) * .02; let a = -1, n = 0;
      for (const [t, start, count] of list) { const x0 = b[0] + (t % s.GT) * tw, y0 = b[1] + ((t / s.GT) | 0) * th; if (x0 - pad > v.x + v.w || x0 + tw + pad < v.x - v.w || y0 - pad > v.y + v.h || y0 + th + pad < v.y - v.h) continue;
        if (a >= 0 && a + n === start * mul) n += count * mul; else { if (a >= 0) draw(a, n); a = start * mul; n = count * mul; } } if (a >= 0) draw(a, n); };
    const paint = (view, grow = 1, res = 1) => { if (!tex) return; K.over(); gl.disable(gl.DEPTH_TEST);
      K.eachPart((P, pv) => { for (const s of sets) { if (s.P !== P) continue; if (s.box && !pv.a && (s.box[0] > pv.x + pv.w || s.box[2] < pv.x - pv.w || s.box[1] > pv.y + pv.h || s.box[3] < pv.y - pv.h)) continue; T.aim(pv);
        const px = s.cents ? s.mext / (2 * pv.w) * T.size[0] : 1e9, tiny = s.cents && px < 1.4; // a parcel under 1.4 pixels is one dot
        if (tiny) { const u = T.use('shpdot'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.C, 0); gl.uniform1f(u.size, Math.max(1.5, px * 1.6) * res); gl.bindVertexArray(s.cents.v); gl.drawArrays(gl.POINTS, 0, s.nCent); }
        if (s.fill && !tiny) { const u = T.use('shpfill'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.C, 0); gl.bindVertexArray(s.fill.v); ranges(s, s.fr, pv, 1, (a, n) => gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, a * 4), () => gl.drawElements(gl.TRIANGLES, s.tri.length, gl.UNSIGNED_INT, 0)); }
        if (s.strokes && !tiny) { const u = T.use('shpline'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.C, 0); gl.uniform2f(u.px, 2 / (T.size[0] * grow * res), 2 / (T.size[1] * grow * res)); gl.uniform1f(u.w, st.line * T.size[2] * res); gl.bindVertexArray(s.strokes.v); ranges(s, s.sr, pv, 6, (a, n) => gl.drawArrays(gl.TRIANGLES, a, n), () => gl.drawArrays(gl.TRIANGLES, 0, s.nStroke)); }
        if (s.dots) { const u = T.use('shpdot'); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.C, 0); gl.uniform1f(u.size, (5 + st.line * 2.2) * T.size[2] * res); gl.bindVertexArray(s.dots.v); gl.drawArrays(gl.POINTS, 0, s.nDot); } } }, view);
      gl.bindVertexArray(null); };

    const toScreen = (v, x, y, r) => { const c = Math.cos(v.a || 0), s = Math.sin(v.a || 0); return [r.left + ((x * c - y * s - v.x) / v.w + 1) / 2 * r.width, r.top + ((x * s + y * c - v.y) / v.h + 1) / 2 * r.height]; };
    const toMap = (v, sx, sy, r) => { const c = Math.cos(v.a || 0), s = Math.sin(v.a || 0), qx = v.x + ((sx - r.left) / r.width * 2 - 1) * v.w, qy = v.y + ((sy - r.top) / r.height * 2 - 1) * v.h; return [qx * c + qy * s, qy * c - qx * s]; };
    const isPt = f => !f.polys.length && !f.lines.length; const place = () => { const v = T.view, r = cv.getBoundingClientRect(), shown = []; if (st.names) for (const L of layers) for (const f of L.features) { if (!f.mid || !f.hit || !f.hit.P || (door && !isPt(f))) continue; const [x, y] = toScreen(v, f.mid[0], f.mid[1], r); if (x > r.left && x < r.right && y > r.top && y < r.bottom) shown.push([f, x, y]); }
      if (st.names) for (const L of layers) for (const f of L.features) { if (f.sides) for (const q of f.sides.values()) { const vs = q.mid && viewOfPart(q.P); if (!vs) continue; const [x, y] = toScreen(vs, q.mid[0], q.mid[1], r); if (x > r.left && x < r.right && y > r.top && y < r.bottom) shown.push([f, x, y]); } }
      const few = shown.length <= 70 ? shown : [];
      while (tags.length < few.length) { const e = el('div'); e.className = 'shn'; document.body.append(e); tags.push(e); }
      tags.forEach((e, i) => { const s = few[i]; if (!s) { e.style.display = 'none'; return; } if (e.style.display) e.style.display = ''; if (e.textContent !== s[0].name) e.textContent = s[0].name; e.style.transform = 'translate(' + Math.round(s[1] + 9) + 'px,' + Math.round(s[2] + 9) + 'px)'; }); clear(few, r); };
    // a tag takes the first spot by its dot that is free of the map's own names and of the tags before it
    const clear = (few, r) => { if (!m.wordBoxes || !few.length) return; const taken = m.wordBoxes().map(b => [b[0] + r.left, b[1] + r.top, b[2], b[3]]), sizes = few.map((s, i) => [tags[i].offsetWidth, tags[i].offsetHeight]);
      few.forEach(([, x, y], i) => { const [w, h] = sizes[i], spots = [[x + 9, y + 9], [x + 9, y - 9 - h], [x - 9 - w, y + 9], [x - 9 - w, y - 9 - h], [x - w / 2, y + 16], [x - w / 2, y - 16 - h], [x + 9, y + 24], [x + 9, y - 24 - h]];
        const free = ([a, b]) => !taken.some(t => a < t[0] + t[2] && a + w > t[0] && b < t[1] + t[3] && b + h > t[1]); const at = spots.find(free) || spots[0]; taken.push([at[0], at[1], w, h]); tags[i].style.transform = 'translate(' + Math.round(at[0]) + 'px,' + Math.round(at[1]) + 'px)'; }); };
    const door = !!m.names; let heavy = false;
    const L = { smooth: true, draw() { window.shapesDraws = (window.shapesDraws || 0) + 1; if (draft.length) showDraft(); if (!sets.length) return false; { const v = T.view, key = [v.x, v.y, v.k, v.a, ...T.size, st.names].join(); if (key !== lastView) { lastView = key; if (tagsUp) { for (const e of tags) e.style.visibility = 'hidden'; tagsUp = false; } clearTimeout(tagWait); tagWait = setTimeout(() => { if (dead) return; place(); for (const e of tags) e.style.visibility = ''; tagsUp = true; clearTimeout(tagAgain); tagAgain = setTimeout(() => dead || place(), 900); }, 130); } }
        if (!heavy && !TEST.get('shapesHeavy')) { paint(T.view, 1); return false; }
        const v = T.view, key = [v.x, v.y, v.k, v.a, ...T.size].join(), now = performance.now(); if (key !== lastKey) { lastKey = key; went = now; }
        if (now - went < 140 || T.whole) return still.draw('shp' + rev + ':' + st.fill, paint); return resting(v); }, close() {} };
    // at rest the engine still asks for the layer every frame: a big file is drawn once into a picture of the screen and that picture is shown again until something changes
    let lastKey = '', went = 0; const rest = { fb: null, tex: null, quad: null, key: '', size: '' };
    const freeRest = () => { if (rest.fb) { gl.deleteFramebuffer(rest.fb); gl.deleteTexture(rest.tex); rest.fb = rest.tex = null; } if (rest.quad) { rest.quad.free(); rest.quad = null; } rest.key = rest.size = ''; };
    const resting = v => { const [W, H] = T.size, key = [rev, st.fill, st.line, v.x, v.y, v.k, v.a, W, H].join();
      if (rest.key !== key) { const screen = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        if (rest.size !== W + 'x' + H || !rest.fb) { freeRest(); rest.size = W + 'x' + H; rest.tex = K.bmp(null, W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); rest.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, rest.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rest.tex, 0); }
        gl.bindFramebuffer(gl.FRAMEBUFFER, rest.fb); gl.viewport(0, 0, W, H); gl.disable(gl.STENCIL_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); paint(v, 1); gl.bindFramebuffer(gl.FRAMEBUFFER, screen); gl.viewport(0, 0, W, H);
        const c = Math.cos(v.a || 0), si = Math.sin(v.a || 0), q = []; for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const qx = v.x + i * v.w, qy = v.y + j * v.h; q.push(qx * c + qy * si, qy * c - qx * si, (i + 1) / 2, (1 - j) / 2); }
        if (rest.quad) rest.quad.free(); rest.quad = K.vao([[new Float32Array(q), [[0, 2, 16, 0], [1, 2, 16, 8]]]]); rest.key = key; }
      T.aim(v); const u = T.use('kept'); K.over(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rest.tex); gl.uniform1i(u.K, 0); gl.bindVertexArray(rest.quad.v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null); return false; };
    // the person's names go into the map's own name placement, so they keep off each other and off the map's names
    const sendNames = () => { lastView = ''; if (!door) return; const list = []; if (st.names) for (const Ly of layers) { if (Ly.features.length > 3000) continue; const order = Ly.features.map((f, i) => i); const nums = Ly.colorBy ? Ly.features.map(f => Number(String(f.props[Ly.colorBy]).replace(/[,$%\s]/g, ''))) : null;
        if (nums && nums.filter(Number.isFinite).length > nums.length / 2) order.sort((a, b) => (Number.isFinite(nums[b]) ? nums[b] : -1e18) - (Number.isFinite(nums[a]) ? nums[a] : -1e18));
        order.forEach((fi, r) => { const f = Ly.features[fi]; if (f.mid && f.hit && f.hit.P && f.name) { if (isPt(f)) return; list.push([f.name, f.mid[0], f.mid[1], r < 25 ? 1.2e6 : r < 200 ? 5e5 : 3e5]); } }); }
      window.shapesNames = [!!m.names, list.length]; m.names(list.length ? list : null); };

    // tap a shape to see what it says
    const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length / 2 - 1; i < r.length / 2; j = i++) { const xi = r[i * 2], yi = r[i * 2 + 1], xj = r[j * 2], yj = r[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const segDist = (a, b, x, y) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y); };
    const viewOfPart = P => P && P.on !== false && T.own4 ? T.own4(P, T.view) : null;
    const whoAt = (sx, sy) => { const r = cv.getBoundingClientRect(); let best = null, bd = 1e9;
      const test = (f, h, v) => { const [x, y] = toMap(v, sx, sy, r), tol = 10 / r.width * 2 * v.w;
        for (const q of h.pts) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < tol * 1.3 && d < bd) { bd = d; best = f; } }
        for (const a of h.lines) for (let i = 1; i < a.length / 2; i++) { const d = segDist([a[i * 2 - 2], a[i * 2 - 1]], [a[i * 2], a[i * 2 + 1]], x, y); if (d < tol && d < bd) { bd = d; best = f; } }
        if (!best || bd > 0) { let inside = false; for (const rg of h.rings) if (inRing(rg, x, y)) inside = !inside; if (inside && bd > 0) { bd = 0; best = f; } } };
      for (const Ly of layers) for (const f of Ly.features) { if (f.hit) test(f, f.hit, T.view); if (f.sides) for (const q of f.sides.values()) { const v = viewOfPart(q.P); if (v) test(f, q, v); } } return best; };
    let down = null; const onDown = e => { down = e.target === cv ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; };
    const onUp = e => { if (!down || e.target !== cv || tool.name !== 'move') return; const d = down; down = null; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return; const f = whoAt(e.clientX, e.clientY); picked = f; showInfo(); };
    window.addEventListener('pointerdown', onDown, true); window.addEventListener('pointerup', onUp, true);
    const info = el('div'); info.className = 'info';
    const showInfo = () => { if (!picked) { info.style.display = 'none'; return; } info.style.display = 'block'; info.replaceChildren(); const b = el('b', picked.name); info.append(b); for (const [k, v] of Object.entries(picked.props).slice(0, 8)) { const d = el('div'); d.textContent = k + ': ' + String(v).slice(0, 80); info.append(d); } };

    // the panel
    let hidden = false; const body = el('div'), fold = el('button', 'Hide'), status = el('div'), keepNote = el('div', '', 'font-size:12px;color:#5a7077;margin-top:6px'), wipe = el('button', 'Forget everything I saved'); status.className = 'st'; wipe.type = 'button'; wipe.style.display = 'none'; wipe.onclick = async () => { try { await store.clear(); } catch (e) { console.error(e); } for (const Ly of layers) Ly.id = undefined; keeps(); say('Everything saved in this browser was deleted. Layers on the map stay until you close the page.'); };
    const file = el('input'); file.type = 'file'; file.accept = '.geojson,.json,.kml,.csv,.tsv,.txt,.zip,.shp,.dbf,.prj'; file.multiple = true; file.style.display = 'none';
    const drop = el('div', 'Drop a file here or tap to choose one'); drop.className = 'drop'; drop.tabIndex = 0; drop.setAttribute('role', 'button');
    const box = el('textarea'); box.placeholder = 'Or paste GeoJSON, KML, or a table with lat and lon columns'; box.setAttribute('aria-label', 'Paste shapes');
    const list = el('div'), key = K.keyBox();
    const fresh = () => { key.replaceChildren(); for (const Ly of layers) { if (!Ly.legend) continue; const t = el('div'); t.className = 'key'; t.append(el('b', Ly.name + ' by ' + Ly.colorBy)); key.append(t); for (const [c, n] of Ly.legend) { const d = el('div'); d.className = 'key'; const sw = el('i', '', 'display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:' + c); d.append(sw, n); key.append(d); } } ctx.key(layers.some(Ly => Ly.legend) ? key : null); };
    const draw = () => { list.replaceChildren(); layers.forEach((Ly, i) => { const keys = new Set(); for (const f of Ly.features.slice(0, 500)) for (const k of Object.keys(f.props)) keys.add(k);
        const sel = el('select'); sel.setAttribute('aria-label', 'Color by'); sel.append(new Option('One color', '')); for (const k of keys) sel.append(new Option(k, k)); sel.value = Ly.colorBy || ''; sel.onchange = () => { Ly.colorBy = sel.value; colorize(Ly); paintTex(); fresh(); sendNames(); rev++; T.repaint(); remember(Ly); };
        const col = el('input'); col.type = 'color'; col.value = Ly.color; col.setAttribute('aria-label', 'Color'); col.oninput = () => { Ly.color = col.value; if (!Ly.colorBy) { colorize(Ly); paintTex(); rev++; T.repaint(); } }; col.onchange = () => remember(Ly);
        const gone = el('button', 'Remove'); gone.type = 'button'; gone.onclick = () => { forget(Ly); layers.splice(i, 1); picked = null; showInfo(); draw(); fresh(); build(); say(layers.length ? '' : 'Removed.'); };
        const kinds = Ly.features.reduce((a, f) => [a[0] + f.polys.length, a[1] + f.lines.length, a[2] + f.pts.length], [0, 0, 0]);
        const d = el('div'); d.className = 'lay'; const t = el('div'); t.append(el('b', Ly.name)); t.append(document.createTextNode(' ' + [kinds[0] && kinds[0] + ' areas', kinds[1] && kinds[1] + ' lines', kinds[2] && kinds[2] + ' points'].filter(Boolean).join(', ').replace(/\b1 (area|line|point)s/g, '1 $1')));
        const r = el('div'); r.className = 'r'; r.append(col, sel, gone); d.append(t, r); list.append(d); }); };
    const addFeatures = async (name, features, note, src, back) => { try { const r = { features, note };
        const Ly = { name: back ? back.name : name.replace(/\.[^.]+$/, '') || 'Shapes', features: r.features, color: back ? back.color : HUES[layers.length % HUES.length], colorBy: back ? back.colorBy : '', src: src || null, id: back ? back.id : undefined }; colorize(Ly); layers.push(Ly); draw(); fresh(); say('Placing ' + r.features.length.toLocaleString('en-US') + ' shapes...'); const t0 = performance.now(); await build();
        if (dead) return; if (innerWidth < 641) { hidden = true; body.style.display = 'none'; fold.textContent = 'Show'; } say(r.features.length.toLocaleString('en-US') + ' shapes shown in ' + Math.round(performance.now() - t0) + ' ms. ' + r.note + (heavy ? ' This file is very big, so the map may feel slower while you move it. It sharpens when you stop.' : '') + ' To keep your work, save it as an LFCP-geo file or its own web page.'); if (!back) { if (!TEST.get('shapesSample') && !TEST.get('shapesUrl')) { zoomTo(Ly); await remember(Ly); } } }
      catch (e) { console.error(e); window.shapesError = String(e.stack); say(String(e.message || e), true); } };
    const add = async (bytes, name, text) => { say('Reading ' + name + '...'); try { const r = await R.read(bytes, name, text); await addFeatures(name, r.features, r.note, [{ name, buf: bytes || new TextEncoder().encode(text).buffer }]); } catch (e) { console.error(e); window.shapesError = String(e.stack); say(String(e.message || e), true); } };
    let keepOn = true, kept = 0; const sizeOf = Ly => (Ly.src || []).reduce((n, f) => n + f.buf.byteLength, 0);
    const remember = async Ly => { if (!keepOn || !Ly.src || Ly.name === 'Sample') return; if (sizeOf(Ly) > KEEP_MAX) { say(status.textContent + ' This file is too big to keep for next time, so it will be gone when you close the page.'); return; }
      try { Ly.id = await new Promise((ok, no) => store.put({ ...(Ly.id ? { id: Ly.id } : {}), name: Ly.name, color: Ly.color, colorBy: Ly.colorBy, src: Ly.src, saved: Date.now() }).then(r => ok(r), no)); keeps(); } catch (e) { console.error(e); } };
    const forget = async Ly => { if (Ly.id) try { await store.del(Ly.id); } catch (e) { console.error(e); } Ly.id = undefined; };
    const keeps = async () => { try { const all = await store.all(), n = all.length, mb = all.reduce((t, r) => t + r.src.reduce((q, f) => q + f.buf.byteLength, 0), 0) / 1e6; kept = n; keepNote.textContent = n ? 'Kept in this browser: ' + n + (n === 1 ? ' layer, ' : ' layers, ') + mb.toFixed(1) + ' MB.' : 'Nothing is kept in this browser.'; wipe.style.display = n ? '' : 'none'; } catch (e) { keepNote.textContent = ''; wipe.style.display = 'none'; } };
    const restore = async () => { let all = []; try { all = await store.all(); } catch (e) { return; } if (!all.length) { keeps(); return; } say('Bringing back your saved layers...');
      for (const rec of all) { if (dead) return; try { let feats; const shp = rec.src.find(f => /\.shp$/i.test(f.name));
          if (shp && rec.src.length > 0 && !/\.zip$/i.test(shp.name)) { const base = shp.name.replace(/\.shp$/i, '').toLowerCase(), pick = x => rec.src.find(f => f.name.toLowerCase() === base + x); const d = pick('.dbf'), p = pick('.prj'); feats = R.fromShapefile(shp.buf, d ? d.buf : null, p ? new TextDecoder().decode(p.buf) : null); }
          else feats = (await R.read(rec.src[0].buf, rec.src[0].name)).features;
          await addFeatures(rec.name, feats, '', rec.src, { id: rec.id, name: rec.name, color: rec.color, colorBy: rec.colorBy }); } catch (e) { console.error(e); } }
      if (layers.length) say('Brought back ' + layers.length + (layers.length === 1 ? ' saved layer' : ' saved layers') + ' from this browser.'); keeps(); };
    const zoomTo = Ly => { if (!m.at) return; const B = [1e9, 1e9, -1e9, -1e9], eat = (x, y) => { if (x < B[0]) B[0] = x; if (y < B[1]) B[1] = y; if (x > B[2]) B[2] = x; if (y > B[3]) B[3] = y; };
      for (const f of Ly.features) { const h = f.hit; if (!h) continue; for (const r of h.rings.concat(h.lines)) for (let i = 0; i < r.length; i += 2) eat(r[i], r[i + 1]); for (const p of h.pts) eat(p[0], p[1]); }
      if (B[0] > B[2]) return; const cur = m.at(), vw = T.view.w, vh = T.view.h, bw = Math.max((B[2] - B[0]) * .9, vw / 40), bh = Math.max((B[3] - B[1]) * .9, vh / 40);
      try { m.at({ k: cur.k * Math.min(vw / bw, vh / bh), x: (B[0] + B[2]) / 2, y: (B[1] + B[3]) / 2 }); m.nudge && m.nudge(0, 1); m.redraw && m.redraw(); } catch (e) { console.error(e); } };
    const take = async files => { const by = n => files.find(f => f.name.toLowerCase() === n.toLowerCase());
      for (const f of files) { if (/\.(dbf|prj|shx|cpg)$/i.test(f.name) && by(f.name.replace(/\.[^.]+$/, '.shp'))) continue;
        if (/\.shp$/i.test(f.name)) { const base = f.name.replace(/\.shp$/i, ''), d = by(base + '.dbf'), p = by(base + '.prj'); say('Reading ' + f.name + '...');
          try { const feats = R.fromShapefile(await f.arrayBuffer(), d ? await d.arrayBuffer() : null, p ? await p.text() : null); if (!feats.length) throw Error('No shapes were found in ' + f.name + '.'); await addFeatures(base, feats, (d ? '' : 'No .dbf chosen, so no names or columns. ') + (p ? '' : 'No .prj chosen. '), [{ name: f.name, buf: await f.arrayBuffer() }, ...(d ? [{ name: d.name, buf: await d.arrayBuffer() }] : []), ...(p ? [{ name: p.name, buf: await p.arrayBuffer() }] : [])]); } catch (e) { console.error(e); window.shapesError = String(e.stack); say(String(e.message || e), true); } continue; }
        await add(await f.arrayBuffer(), f.name); } };
    drop.onclick = () => file.click(); drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
    file.onchange = () => { take([...file.files]); file.value = ''; };
    for (const ev of ['dragover', 'dragenter']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('on'); });
    for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('on'); });
    drop.addEventListener('drop', e => take([...e.dataTransfer.files]));

    // ---- drawing by hand: tap points, tap a line or an area, drag a box or a circle ----
    const GRID = { lon: [], lat: [], pts: null };
    const grid = async () => { if (GRID.pts) return GRID; const ll = []; for (let y = 23; y <= 51; y += 1.4) for (let x = -127; x <= -65; x += 1.55) { ll.push([x, y]); } const r = await T.place0(ll); GRID.ll = ll; GRID.pts = r.points; GRID.on = r.on; return GRID; };
    // flat map units to longitude and latitude: start at the nearest known place, then correct three times
    const unplace = async list => { const G = await grid(), n = list.length, cur = list.map(([x, y]) => { let b = 0, bd = 1e30; for (let i = 0; i < G.ll.length; i++) { const dx = G.pts[i * 2] - x, dy = G.pts[i * 2 + 1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = i; } } return G.ll[b].slice(); });
      for (let it = 0; it < 4; it++) { const q = []; for (const [lo, la] of cur) q.push([lo, la], [lo + .01, la], [lo, la + .01]); const r = await T.place0(q);
        for (let i = 0; i < n; i++) { const x0 = r.points[i * 6], y0 = r.points[i * 6 + 1], ax = (r.points[i * 6 + 2] - x0) / .01, ay = (r.points[i * 6 + 3] - y0) / .01, bx = (r.points[i * 6 + 4] - x0) / .01, by = (r.points[i * 6 + 5] - y0) / .01, ex = list[i][0] - x0, ey = list[i][1] - y0, det = ax * by - ay * bx;
          if (Math.abs(det) > 1e-18) { cur[i][0] += (ex * by - ey * bx) / det; cur[i][1] += (ax * ey - ay * ex) / det; } } }
      return cur; };
    const tool = { name: 'move' }, draft = [], sheet = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sheet.setAttribute('style', 'position:fixed;inset:0;width:100%;height:100%;z-index:29;pointer-events:none'); document.body.append(sheet);
    const nameBox = el('input'); nameBox.placeholder = 'Name for the next shape'; nameBox.setAttribute('aria-label', 'Name for the next shape'); nameBox.style.cssText = 'width:100%;box-sizing:border-box;min-height:34px;border-radius:8px;border:1px solid #9ab;padding:2px 8px;font:inherit';
    let drawn = null, count = 0, tagsUp = false, tagWait = 0, tagAgain = 0;
    const toGeo = Ly => ({ type: 'FeatureCollection', features: Ly.features.map(f => ({ type: 'Feature', properties: { ...f.props, name: f.name }, geometry: f.polys.length ? { type: 'MultiPolygon', coordinates: f.polys.map(p => p.map(r => [...r, r[0]])) } : f.lines.length ? { type: 'MultiLineString', coordinates: f.lines } : { type: 'MultiPoint', coordinates: f.pts } })) });
    const keep = async Ly => { Ly.src = [{ name: 'Drawn shapes.geojson', buf: new TextEncoder().encode(JSON.stringify(toGeo(Ly))).buffer }]; await remember(Ly); };
    const put = async f => { if (!drawn || !layers.includes(drawn)) { drawn = { name: 'Drawn shapes', features: [], color: HUES[layers.length % HUES.length], colorBy: '', src: null, drawn: true }; colorize(drawn); layers.push(drawn); }
      f.name = nameBox.value.trim() || (f.polys.length ? 'Area ' : f.lines.length ? 'Line ' : 'Point ') + (++count); nameBox.value = ''; f.props = { name: f.name, drawn: 'by hand' }; drawn.features.push(f); colorize(drawn); draw(); fresh(); await build(); if (dead) return; await keep(drawn); listMine(); say('Added ' + f.name + '.'); };
    const finish = async () => { if (!draft.length) return; const pts = draft.map(p => p.slice()); draft.length = 0; showDraft(); const ll = await unplace(pts), f = { name: '', props: {}, polys: [], lines: [], pts: [] };
      if (tool.name === 'point') { for (const p of ll) { const g = { name: '', props: {}, polys: [], lines: [], pts: [p] }; await put(g); } return; }
      if (tool.name === 'line') { if (ll.length < 2) { say('A line needs at least two points.', true); return; } f.lines.push(ll); } else { if (ll.length < 3) { say('An area needs at least three points.', true); return; } f.polys.push([ll]); } await put(f); };
    const showDraft = () => { sheet.replaceChildren(); if (!draft.length) return; const r = cv.getBoundingClientRect(), pts = draft.map(p => toScreen(T.view, p[0], p[1], r)), mk = (tag, a) => { const e = document.createElementNS(sheet.namespaceURI, tag); for (const k in a) e.setAttribute(k, a[k]); sheet.append(e); };
      if (pts.length > 1) mk(tool.name === 'area' ? 'polygon' : 'polyline', { points: pts.map(p => p.join(',')).join(' '), fill: tool.name === 'area' ? '#e4572e33' : 'none', stroke: '#e4572e', 'stroke-width': 2.5, 'stroke-dasharray': '6 4' }); for (const p of pts) mk('circle', { cx: p[0], cy: p[1], r: 5, fill: '#fff', stroke: '#e4572e', 'stroke-width': 2.5 }); };
    const edges = () => ['box', 'circle'].includes(tool.name);
    let dDown = null; const dn = e => { if (e.target !== cv || tool.name === 'move' || e.button > 0) return; dDown = { x: e.clientX, y: e.clientY, t: performance.now() }; };
    const catcher = SC.drag({ el: cv, tool: () => edges() ? tool.name : null, onDone: async g => { const r = cv.getBoundingClientRect(), v = T.view, ll = await unplace(SC.shape(g).outline(48).map(([x, y]) => SC.toMap(v, x, y, r))); await put({ name: '', props: {}, polys: [[ll]], lines: [], pts: [] }); } });
    const up = async e => {
      if (!dDown || tool.name === 'move' || e.target !== cv || edges()) return; const d = dDown; dDown = null; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return;
      const r = cv.getBoundingClientRect(); draft.push(toMap(T.view, e.clientX, e.clientY, r)); if (tool.name === 'point') { await finish(); return; } showDraft(); say(draft.length + (draft.length === 1 ? ' point' : ' points') + ' so far. Tap "Finish" when done.'); };
    for (const [k, f] of [['pointerdown', dn], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(k, f, true);
    const tools = el('div'); tools.className = 'r'; const tb = {};
    for (const [id, label] of [['move', 'Move'], ['point', 'Point'], ['line', 'Line'], ['area', 'Area'], ['box', 'Box'], ['circle', 'Circle']]) { const b = el('button', label); b.type = 'button'; tb[id] = b; b.onclick = () => { tool.name = id; if (id !== 'move') window.dispatchEvent(new CustomEvent('gatlas-tool', { detail: 'shapes' })); draft.length = 0; showDraft(); for (const k in tb) tb[k].classList.toggle('go', k === id); say(id === 'move' ? 'Drawing is off. Drag moves the map.' : id === 'box' || id === 'circle' ? 'Drag on the map to draw a ' + id + '.' : 'Tap the map to add points.'); }; tools.append(b); } tb.move.classList.add('go');
    const yield_ = e => { if (e.detail !== 'shapes' && tool.name !== 'move') tb.move.onclick(); }; window.addEventListener('gatlas-tool', yield_);
    const mine = el('div'); mine.className = 'mine';
    const listMine = () => { mine.replaceChildren(); if (!drawn || !layers.includes(drawn)) return; drawn.features.forEach((f, i) => { const r = el('div'); r.className = 'r'; const nm = el('input'); nm.value = f.name; nm.setAttribute('aria-label', 'Rename ' + f.name); nm.style.cssText = 'flex:1;min-width:0;min-height:34px;border-radius:8px;border:1px solid #9ab;padding:2px 8px;font:inherit';
        nm.onchange = async () => { f.name = nm.value.trim() || f.name; f.props = { ...f.props, name: f.name }; sendNames(); lastView = ''; T.repaint(); await keep(drawn); say('Renamed to ' + f.name + '.'); };
        const x = el('button', 'Remove'); x.type = 'button'; x.onclick = async () => { drawn.features.splice(i, 1); colorize(drawn); if (!drawn.features.length) { forget(drawn); layers.splice(layers.indexOf(drawn), 1); drawn = null; } else await keep(drawn); draw(); fresh(); await build(); listMine(); say('Removed ' + f.name + '.'); };
        r.append(nm, x); mine.append(r); }); };
    const fin = el('button', 'Finish'); fin.type = 'button'; fin.onclick = finish; const undo = el('button', 'Undo'); undo.type = 'button';
    undo.onclick = async () => { if (draft.length) { draft.pop(); showDraft(); return; } if (drawn && drawn.features.length) { drawn.features.pop(); colorize(drawn); if (!drawn.features.length) { forget(drawn); layers.splice(layers.indexOf(drawn), 1); drawn = null; } else await keep(drawn); draw(); fresh(); await build(); listMine(); say('Removed the last drawn shape.'); } };
    const drawBox = el('details'); drawBox.append(el('summary', 'Draw your own'), tools, mine, (() => { const r = el('div'); r.className = 'r'; r.append(fin, undo); return r; })(), nameBox);
    const demo = el('button', 'Try a sample'); demo.type = 'button'; demo.onclick = () => add(null, 'Sample', JSON.stringify(SAMPLE));
    const go = el('button', 'Add pasted shapes'); go.type = 'button'; go.className = 'go'; go.onclick = () => { if (box.value.trim()) { add(null, 'Pasted shapes', box.value); box.value = ''; } };
    const names = el('label'); const nb = el('input'); nb.type = 'checkbox'; nb.checked = st.names; nb.onchange = () => { st.names = nb.checked; lastView = ''; sendNames(); T.repaint(); }; names.append(nb, ' Show names');
    fold.type = 'button';
    fold.onclick = () => { hidden = !hidden; body.style.display = hidden ? 'none' : ''; fold.textContent = hidden ? 'Show' : 'Hide'; };
    const head = el('h3'); head.append(el('span', 'Your shapes'), fold);
    const pasteBox = el('details'); pasteBox.append(el('summary', 'Paste text instead'), box, go); body.append(drop, file, (() => { const r = el('div'); r.className = 'r'; r.append(demo, names); return r; })(), pasteBox, el('div', 'Your file stays in this browser. Nothing is sent anywhere. Your layers are kept here for next time; Remove deletes a layer for good.', 'font-size:12px;color:#5a7077'), status, drawBox, list, info, keepNote, wipe);
    ui.append(el('style', CSS), head, body); document.body.append(ui);
    m.add(L); keeps(); if (new URLSearchParams(location.search).get('shapesSample')) await add(null, 'Sample', JSON.stringify(SAMPLE)); else if (TEST.get('shapesUrl')) { const r = await fetch(TEST.get('shapesUrl')); const t0 = performance.now(); await add(await r.arrayBuffer(), TEST.get('shapesUrl').split('/').pop()); window.shapesLoadMs = Math.round(performance.now() - t0); } else restore();
    window.gatlasShapes = { add, st, layers, whoAt, unplace, place0: l => T.place0(l), mapAt: (x, y) => toMap(T.view, x, y, cv.getBoundingClientRect()), forgetAll: () => store.clear(), saved: () => store.all(), restore, view: () => T.view, get cv() { return cv; }, read: R.read, get ready() { return sets.length > 0 && !!tex; }, get sets() { return sets.length; } };
    return { set(q) { Object.assign(st, q); if ('fill' in q) paintTex(); rev++; T.repaint(); }, restyle() { for (const Ly of layers) colorize(Ly); paintTex(); fresh(); rev++; T.repaint(); },
      close() { dead = true; rev++; window.removeEventListener('gatlas-tool', yield_); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('pointerup', onUp, true); for (const [k, f] of [['pointerdown', dn], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(k, f, true); catcher.off(); sheet.remove(); if (door) m.names(null); m.remove(L); ui.remove(); for (const e of tags) e.remove(); for (const s of sets) for (const k of ['fill', 'strokes', 'dots', 'cents']) s[k] && s[k].free && s[k].free(); if (tex) gl.deleteTexture(tex); still.free(); freeRest(); ctx.key(null); delete window.gatlasShapes; } };
  } });
})();
