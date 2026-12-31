/* City streets, state by state: only the pieces on the screen are fetched. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function () {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;';
// w: width in dots
const LINE = [H + 'uniform vec4 M;uniform vec2 A,S;uniform sampler2D C;uniform float w;uniform int b0;out vec2 v;flat out float L;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}void main(){int n=(gl_VertexID/6)+b0,k=gl_VertexID%6,m=k<3?k:k==3?2:k==4?1:3;vec4 s=texelFetch(C,ivec2(n&2047,n>>11),0);vec2 q=vec2(m&1,(m&2)-1),a=at(s.xy)*S*.5,b=at(s.zw)*S*.5,d=b-a;float l=length(d);d=l>1e-4?d/l:vec2(1,0);float h=w*.5+.55;vec2 p=mix(a,b,q.x)+d*(q.x*2.-1.)*h+vec2(-d.y,d.x)*q.y*h;v=vec2(q.x<.5?-h:l+h,q.y*h);L=l;gl_Position=vec4(p/S*2.,0,1);}',
  H + 'in vec2 v;flat in float L;uniform vec4 c;uniform float w;out vec4 o;void main(){float x=v.x<0.?v.x:max(v.x-L,0.),d=length(vec2(x,v.y)),a=clamp(min(d+.5,w*.5)-max(d-.5,-w*.5),0.,1.)*c.a;o=vec4(c.rgb*a,a);}'];
// street names: x, y on the map, which way the street runs there, and the corner of the word in dots
const NAME = [H + 'uniform vec4 M;uniform vec2 A,S;layout(location=0)in vec4 p;layout(location=1)in vec4 q;out vec2 v;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}void main(){vec2 a=at(p.xy)*S*.5,d=normalize(at(p.xy+p.zw)*S*.5-a),n=vec2(d.y,-d.x);v=q.zw;gl_Position=vec4((a+d*q.x+n*q.y)/S*2.,0,1);}', H + 'in vec2 v;uniform sampler2D K;uniform float a;out vec4 o;void main(){o=texture(K,v)*a;}'];
/* By importance: 1 the longest city roads, 2, 3, 4 side streets, 5 ramps, 6 service roads and paths.
   from, full: at which width of land (km across a laptop screen) they begin and are fully there. wide: points at 40 km across; they grow as you come closer */
const LEVELS = [null, { from: 420, full: 150, wide: 2 }, { from: 220, full: 85, wide: 1.4 }, { from: 110, full: 42, wide: 1.05 }, { from: 48, full: 24, wide: .6 }, { from: 70, full: 26, wide: .55 }, { from: 12, full: 6, wide: .4 }];
// lighter and quieter by importance. A look brings its own with streets: { inner: [6 colors], wide: [6 widths] }
const DARK = ['#f4f4f4', '#d6d6d6', '#b4b4b4', '#8a8a8a', '#8a8a8a', '#5e5e5e'], LIGHT = ['#33434b', '#44545c', '#57676f', '#74838a', '#74838a', '#9aa6ab'];
// white streets keep a dark rim on the longer roads, so they hold on pale land too
const WHITE = { inner: ['#ffffff', '#ffffff', '#f2f6f8', '#d3dee4', '#d3dee4', '#b4c3cb'], solid: Array(6).fill(1), rim: '#12303c' };

/* Runs in the module's own helper. index: which states have streets where. open: where every piece of a state lies on the map. read: these pieces, placed on the map and ready to draw */
const JOB = `const files_ = new Map(); let index_ = null, ready_ = null;
mapPlugs.streets = async (d, { f, breathe }) => { const q = [0, 0], where = b => { const by = new Map(); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { f(b[2] - b[0] > 180 ? b[i ? 2 : 0] : b[0] + (b[2] - b[0]) * i / 2, b[1] + (b[3] - b[1]) * j / 2, q); const on = f.on ?? -1; let r = by.get(on); if (!r) by.set(on, r = [1e9, 1e9, -1e9, -1e9, 0, on]); r[0] = Math.min(r[0], q[0]); r[1] = Math.min(r[1], q[1]); r[2] = Math.max(r[2], q[0]); r[3] = Math.max(r[3], q[1]); r[4]++; } return [...by.values()].sort((a, b) => b[4] - a[4])[0]; };
  // each reading asks past the browser's own store: with it, several readings of one file wait for each other
  const get = url => async (a, z) => { const r = await fetch(url, { headers: { range: 'bytes=' + a + '-' + (z - 1) }, cache: 'no-store' }); if (r.status !== 206) throw Error('streets: the site answered ' + r.status); return new Uint8Array(await r.arrayBuffer()); };
  ready_ ||= GeoStreets.ready(WASM_);
  if (d.job === 'index') { index_ = await (await fetch(d.url)).json(); const ids = Object.keys(index_.states), out = []; ids.forEach((id, s) => { const c = index_.states[id].cells; for (let i = 0; i < c.length; i += 2) { const r = where([c[i] / 2, c[i + 1] / 2, c[i] / 2 + .5, c[i + 1] / 2 + .5]); out.push(s, r[5], r[0], r[1], r[2], r[3]); } }); await ready_; return { out: { ids, cells: new Float64Array(out) }, move: [] }; }
  await ready_;
  // names for one view: the longest roads first, each on a stretch straight enough to carry it, none on top of another, the same name not twice nearby
  if (d.job === 'words') { const out = [], grid = new Set(), said = new Map(), c = Math.cos(d.a), s = Math.sin(d.a), all = [];
    for (const [id, list, part, k, V] of d.list) { const S = files_.get(id), v = await S.parts(list, { names: true }); await breathe(); for (const p of v.parts) all.push([p.level === 7 ? 1.5 : p.level, p, part, k, V]); }
    for (const [x, y, w, h, k] of d.keep) { const X = (x * c - y * s) * k, Y = (x * s + y * c) * k; for (let a = Math.floor((X - w) / 9); a <= (X + w) / 9; a++) for (let b = Math.floor((Y - h) / 9); b <= (Y + h) / 9; b++) grid.add(a + ' ' + b); }
    all.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id); let n = 0;
    for (const [level, p, part, k, V] of all) for (let i = 0; i < p.start.length - 1 && out.length < 400; i++) { const name = p.names[i]; if (!name) continue; if (!(++n & 255)) await breathe(); const size = level < 2 ? 13 : level < 4 ? 12 : 11, wide = name.length * size * .56 + 8, X = [], Y = [], Q = [0]; let len = 0;
      for (let j = p.start[i]; j < p.start[i + 1]; j++) { f(p.xy[j * 2] / 1e6, p.xy[j * 2 + 1] / 1e6, q); if ((f.on ?? -1) !== part) { X.length = 0; break; } const x = (q[0] * c - q[1] * s) * k, y = (q[0] * s + q[1] * c) * k; if (X.length) Q.push(len += Math.hypot(x - X[X.length - 1], y - Y[Y.length - 1])); X.push(x); Y.push(y); }
      if (X.length < 2 || len < wide) continue; const spots = Math.max(1, Math.floor((len - wide) / 60)), order = Array.from({ length: Math.min(60, spots + 1) }, (_, j) => j).sort((a, b) => Math.abs(a - spots / 2) - Math.abs(b - spots / 2)), on = said.get(name) || []; let made = on.length;
      const at = t => { let a = 0, b = Q.length - 1; while (b - a > 1) { const h = a + b >> 1; Q[h] <= t ? a = h : b = h; } const w = Q[b] > Q[a] ? (t - Q[a]) / (Q[b] - Q[a]) : 0; return [X[a] + (X[b] - X[a]) * w, Y[a] + (Y[b] - Y[a]) * w, a]; };
      for (const o of order) { const t = spots > 1 || len > wide + 20 ? (len - wide) * o / spots : (len - wide) / 2, e = at(t), z = at(t + wide); let dx = z[0] - e[0], dy = z[1] - e[1]; const l = Math.hypot(dx, dy), mx = (e[0] + z[0]) / 2, my = (e[1] + z[1]) / 2; if (l < wide * .985) continue; dx /= l; dy /= l; const ux = (mx * c + my * s) / k, uy = (my * c - mx * s) / k; const r = wide / 2 + 3; if (Math.abs(mx - V[0] * k) + r * Math.abs(dx) + 8 > V[2] * k || Math.abs(my - V[1] * k) + r * Math.abs(dy) + 8 > V[3] * k) continue; /* the whole word fits on the screen */
        if (on.some(a => Math.hypot(a[0] - mx, a[1] - my) < 380)) continue; let bent = 0; for (let j = e[2] + 1; j <= z[2]; j++) bent = Math.max(bent, Math.abs((X[j] - e[0]) * dy - (Y[j] - e[1]) * dx)); if (bent > 3) continue;
        const cells = []; let free = true; for (let u = -wide / 2; u <= wide / 2 + 4 && free; u += 6) { const gx = Math.floor((mx + dx * u) / 9), gy = Math.floor((my + dy * u) / 9); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (grid.has((gx + a) + ' ' + (gy + b))) free = false; cells.push(gx + ' ' + gy); } if (!free) continue; for (const g of cells) grid.add(g);
        if (dx < 0) { dx = -dx; dy = -dy; } on.push([mx, my]); said.set(name, on); out.push([name, ux, uy, dx * c + dy * s, dy * c - dx * s, size, part]); if (++made > 5) break; } }
    return { out: { list: out }, move: [] }; }
  // states are read in together but placed one after another: the helper's own pause (breathe) serves one caller at a time, two at once wait forever
  const inTurn = async (list, place) => { const out = []; for (const [id, S] of list) out.push(await place(id, await S)); return out; };
  if (d.job === 'open') return { out: { got: await inTurn(d.list.map(id => { const e = index_.states[id]; return [id, GeoStreets.open({ size: e.size, get: get(new URL(e.file, d.url).href) }, { head: e.head, keep: 200 }).catch(x => x)]; }), async (id, S) => {
      if (!S.groups) { if (d.beside) return { id, gone: true, box: new Float32Array(0), info: new Int8Array(0) }; throw S; } /* a page opened from a folder may hold only some states: the others stay empty */ files_.set(id, S); const G = S.groups, box = new Float32Array(G * 4), info = new Int8Array(G * 2); for (let g = 0; g < G; g++) { const r = where(S.box(g).map(x => x / 1e6)); box.set(r.slice(0, 4), g * 4); info[g * 2] = S.level(g); info[g * 2 + 1] = r[5]; if (!(g & 1023)) await breathe(); } return { id, box, info }; }) }, move: [] };
  // every piece is placed as it comes in, while the others are still on their way
  const t0 = performance.now(), sets = await Promise.all(d.list.map(async ([id, list, part]) => { const S = files_.get(id), made = []; let N = 0;
    const each = p => { const n = p.start.length - 1, D = new Float32Array((p.xy.length / 2 - n) * 4); let k = 0; for (let i = 0; i < n; i++) { let px = 0, py = 0, on0 = -9; for (let j = p.start[i]; j < p.start[i + 1]; j++) { f(p.xy[j * 2] / 1e6, p.xy[j * 2 + 1] / 1e6, q); const on = f.on ?? -1; if (on0 === part && on === part) { D[k++] = px; D[k++] = py; D[k++] = q[0]; D[k++] = q[1]; } px = q[0]; py = q[1]; on0 = on; } } made.push([p.id, D.subarray(0, k)]); N += k / 4; };
    const seen = new Set(), v = await S.parts(list, { each: p => { seen.add(p.id); each(p); } }); for (const p of v.parts) if (!seen.has(p.id)) each(p);
    made.sort((a, b) => a[0] - b[0]); const rows = Math.max(1, Math.ceil(N / 2048)), D = new Float32Array(rows * 8192), runs = new Int32Array(made.length * 3); let s = 0; made.forEach(([g, a], i) => { D.set(a, s * 4); runs[i * 3] = g; runs[i * 3 + 1] = s; s += a.length / 4; runs[i * 3 + 2] = s; }); return { id, rows, N, D, runs }; }));
  return { out: { sets, took: performance.now() - t0, bytes: [...files_.values()].reduce((a, S) => a + S.bytes, 0) }, move: sets.flatMap(p => [p.D.buffer, p.runs.buffer]) }; };`;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = x => x * x * (3 - 2 * x), near = (Q, km) => smooth(clamp(Math.log(Q.from / km) / Math.log(Q.from / Q.full), 0, 1));

gatlasModule({ api: 1, kind: 'layer', id: 'streets', version: '1.0.3', name: 'City streets',
  needs: ['common', 'streets-read'], data: { streets: '../geo-streets/us-streets.json' }, credit: 'Streets: U.S. Census Bureau, 2025',
  get jobs() { return GeoStreets.source + `const WASM_='${GeoStreets.wasm}';` + JOB; },
  start: { show: 'all', names: 'yes', numbers: 'no', color: 'auto', wide: 1 },
  options: () => [['show', 'Show', [['main', 'Main streets'], ['all', 'All streets'], ['paths', 'Service roads too']]], ['names', 'Street names', [['yes', 'Up close'], ['no', 'Off']]], ['numbers', 'Numbers on places', [['no', 'Off'], ['yes', 'On, without street names']]], ['color', 'Color', [['auto', 'Set by the map'], ['white', 'White'], ['dark', 'Dark']]], ['wide', 'Width', [[.7, 'Thin'], [1, 'Normal'], [1.5, 'Wide']]]],
  async open(ctx) {
    const { m, gl, T, eachPart, kept, over, vao, keyBox, el, fail } = gatlasShared.tools(ctx), st = { show: 'all', names: 'yes', numbers: 'no', color: 'auto', wide: 1, ...ctx.options }, base = { plug: 'streets', url: ctx.data.streets, beside: location.protocol === 'file:' }, gone = [];
    T.prog('street', LINE); T.prog('streetname', NAME); const still = kept({ grow: 1.25 }), states = new Map(), sets = new Set(); // states: id to { box, info, at: Map piece to [set, from, to], asked: Set }
    let dead = false, index = null, frame = 0, short = false, calm = 0, last = '', zoomed = 0, lastK = 0, owed = false, came = 0, bytes = 0, held = 0, timer = 0, busy = 0;
    const kmOf = v => 1100 / v.k * m.unitKm, top = () => st.show === 'main' ? 3 : st.show === 'all' ? 5 : 6, shown = km => { const r = []; for (let l = 1; l <= 6; l++) if ((l <= top()) && near(LEVELS[l], km) > .02) r.push(l); return r; };
    const run = (d, use) => { busy++; ctx.run({ ...base, ...d }).then(r => { busy--; if (dead || !r) return; came++; use(r); short = true; want(T.view, kmOf(T.view)); T.ask(); }).catch(e => { busy--; if (!dead) fail(e); }); };
    const touch = (b, i, B, g) => b[i] <= B[2] + g && b[i + 2] >= B[0] - g && b[i + 1] <= B[3] + g && b[i + 3] >= B[1] - g;

    // what a view needs and does not have yet is put on one list, which goes to the helper as a whole
    const need = new Map(); let doors = new Set();
    const want = (v, km) => { const on = shown(km); if (!on.length) return true; if (!index) { index = 1; run({ job: 'index' }, r => { index = r; }); return false; } if (index === 1) return false; let all = true;
      for (const P of T.parts) { if (!P.on) continue; const w = T.own4(P, v), B = T.box4(w), c = index.cells;
        for (let i = 0; i < c.length; i += 6) { if (c[i + 1] !== P.i || !touch(c, i + 2, B, 0)) continue; const id = index.ids[c[i]]; if (!states.has(id)) { states.set(id, null); doors.add(id); } }
        for (const [id, s] of states) { if (!s) { all = false; continue; } const g = 6 / w.k; for (let i = 0; i < s.info.length; i += 2) { if (s.info[i + 1] !== P.i || !on.includes(s.info[i]) || s.at.has(i >> 1) || !touch(s.box, i * 2, B, g)) continue; all = false; if (s.asked.has(i >> 1)) continue; s.asked.add(i >> 1); const k = id + ' ' + P.i; let l = need.get(k); if (!l) need.set(k, l = [id, [], P.i]); l[1].push(i >> 1); } } }
      if ((doors.size || need.size) && !timer) timer = setTimeout(send); return all; };
    const send = () => { timer = 0; if (dead) return; if (doors.size) { const list = [...doors]; doors = new Set(); run({ job: 'open', list }, r => { for (const s of r.got) { if (s.gone) gone.push(s.id); states.set(s.id, { ...s, at: new Map(), asked: new Set() }); } if (gone.length) ctx.key(key()); }); }
      if (need.size) { const list = [...need.values()]; need.clear(); run({ job: 'read', list }, r => { bytes = r.bytes; for (const q of r.sets) { const s = states.get(q.id), a = { s, seen: frame, rows: q.rows, runs: q.runs, t: T.texture(() => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 2048, q.rows); for (let y = 0; y < q.rows; y += 16) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, 2048, Math.min(16, q.rows - y), gl.RGBA, gl.FLOAT, q.D, y * 8192); }) };
        sets.add(a); held += q.rows; for (let i = 0; i < q.runs.length; i += 3) s.at.set(q.runs[i], [a, q.runs[i + 1], q.runs[i + 2]]); } tidy(); }); } };
    // about 64 MB of streets stay; the ones not seen for the longest time go first
    const tidy = () => { if (held <= 2048) return; for (const a of [...sets].sort((x, y) => x.seen - y.seen)) { if (held <= 1600 || frame - a.seen < 90) break; for (let i = 0; i < a.runs.length; i += 3) { a.s.at.delete(a.runs[i]); a.s.asked.delete(a.runs[i]); } gl.deleteTexture(a.t); held -= a.rows; sets.delete(a); } };

    // a look's own colors first; else white over figures (deep colors) and on dark land, dark on plain light land
    const bright = h => { const c = T.hex(h); return c[0] * .3 + c[1] * .59 + c[2] * .11; };
    const colors = () => { const spec = ctx.look && ctx.look(), own = spec && spec.streets, land = bright(T.S.land), pal = m.style().palette || [], deep = pal.length && bright(pal[Math.floor(pal.length * .7)]) < .5, wide = own && own.wide || LEVELS.slice(1).map(q => q.wide), solid = Array(6).fill(1);
      if (st.color === 'dark') return { inner: LIGHT, solid, wide }; if (st.color === 'white') return { ...WHITE, wide }; if (own && own.inner) return { inner: own.inner, solid: own.solid || solid, rim: own.rim, wide };
      return land < .35 && !deep ? { inner: DARK, solid, wide } : deep ? { ...WHITE, wide } : { inner: LIGHT, solid, wide }; };
    // the lines of one part of the country for one view, as a list of [cost, draw]
    const lines = (o, P, v, km, res = 1) => { const on = shown(km), K = colors(), dpr = T.size[2] * res, B = T.box4(v), grow = clamp((40 / km) ** .6, .45, 9) * dpr * st.wide;
      const by = new Map(); for (const [, s] of states) { if (!s) continue; const g = 8 / v.k; for (let i = 0; i < s.info.length; i += 2) { if (s.info[i + 1] !== P.i || !on.includes(s.info[i]) || !touch(s.box, i * 2, B, g)) continue; const q = s.at.get(i >> 1); if (!q) continue; q[0].seen = frame; let l = by.get(s.info[i]); if (!l) by.set(s.info[i], l = []); const e = l[l.length - 1]; if (e && e[0] === q[0] && e[2] === q[1] && e[2] - e[1] < 6000) e[2] = q[2]; else l.push(q.slice()); } }
      const put = (l, w, c) => { for (const [q, s, e] of by.get(l)) o.push([(e - s) * 6, () => { const u = T.use('street'); gl.uniform1f(u.w, w); gl.uniform4fv(u.c, c); gl.uniform1i(u.b0, s); gl.bindTexture(gl.TEXTURE_2D, q.t); gl.bindVertexArray(T.none); gl.drawArrays(gl.TRIANGLES, 0, (e - s) * 6); }]); };
      if (K.rim) for (const l of [3, 2, 1]) if (by.has(l) && K.wide[l - 1] * grow > 1.1 * dpr) put(l, K.wide[l - 1] * grow + 1.4 * dpr, T.hex(K.rim, near(LEVELS[l], km) * .55));
      for (const l of [6, 5, 4, 3, 2, 1]) { if (!by.has(l)) continue; const a = near(LEVELS[l], km), w = K.wide[l - 1] * grow, c = T.hex(K.inner[l - 1], a * K.solid[l - 1]); put(l, w, c); } };

    /* Names are chosen when the map stands still, and then ride along with it at their own size. */
    let tags = null, asked = '', shownAt = 0; const pen = document.createElement('canvas').getContext('2d'), NAMES = [0, 30, 15, 9, 5.5]; const drop = () => { if (tags) { gl.deleteTexture(tags.t); tags.a.free(); tags = null; } };
    const words = (v, km, now) => { const on = [1, 2, 3, 4].filter(l => l <= top() && km < NAMES[l]); if (st.names !== 'yes' || st.numbers === 'yes' || !on.length) { if (tags) { drop(); T.repaint(); } asked = ''; return; }
      const id = [v.k, v.x, v.y, v.a, came - (words.own || 0), st.show, T.S.nameColor, T.size.join()].join(); if (id === asked || now - calm < 200) return; asked = id; if (km < NAMES[1]) on.push(7); const list = []; let all = true;
      for (const P of T.parts) { if (!P.on) continue; const w = T.own4(P, v), B = T.box4(w); for (const [k, s] of states) { if (!s) continue; const l = []; for (let i = 0; i < s.info.length; i += 2) if (s.info[i + 1] === P.i && on.includes(s.info[i]) && touch(s.box, i * 2, B, 0)) l.push(i >> 1); if (l.length) list.push([k, l, P.i, w.k, [w.x, w.y, w.w, w.h]]); } }
      // city names stay readable: no street name goes there
      const keep = []; for (const c of ctx.cities()) if (c.x !== undefined && Math.abs(c.x - (v.x * Math.cos(v.a || 0) + v.y * Math.sin(v.a || 0))) < v.w + v.h && Math.abs(c.y - (v.y * Math.cos(v.a || 0) - v.x * Math.sin(v.a || 0))) < v.w + v.h) keep.push([c.x, c.y, c[0].length * 4.6 + 8, 16, v.k]);
      if (!list.length) return; busy++; ctx.run({ ...base, job: 'words', list, keep, a: v.a || 0 }).then(r => { busy--; if (dead || !r) return; if (asked === id) letter(r.list); T.repaint(); }).catch(e => { busy--; if (!dead) fail(e); }); };
    const letter = list => { drop(); if (!list.length) return; const d = T.size[2], W = 1024 * Math.min(2, Math.ceil(d)), rows = []; let x = 0, y = 0; const h = Math.ceil(19 * d), font = s => `600 ${s * d}px ${T.S.nameFont || 'Inter'},system-ui,sans-serif`;
      for (const t of list) { pen.font = font(t[5]); const w = Math.ceil(pen.measureText(t[0]).width + 6 * d); if (x + w > W) { x = 0; y += h; } rows.push([t, x, y, w]); x += w; } const Hh = Math.min(4096, y + h); pen.canvas.width = W; pen.canvas.height = Hh; pen.textBaseline = 'middle'; pen.lineJoin = 'round'; pen.lineWidth = 5.4 * d; pen.strokeStyle = T.S.nameEdge; pen.fillStyle = T.S.nameColor;
      const D = new Float32Array(rows.length * 48), by = []; let k = 0; rows.sort((a, b) => a[0][6] - b[0][6]); for (const [t, x, y, w] of rows) { if (y + h > Hh) continue; pen.font = font(t[5]); pen.strokeText(t[0], x + 3 * d, y + h / 2); pen.fillText(t[0], x + 3 * d, y + h / 2); const e = by[by.length - 1]; if (e && e[0] === t[6]) e[2] += 6; else by.push([t[6], k / 8, 6]);
        for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) { D.set([t[1], t[2], t[3] / 100, t[4] / 100, (i - .5) * w, (j - .5) * h, (x + i * w) / W, (y + j * h) / Hh], k); k += 8; } }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); const t = bmp2(pen.canvas); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); tags = { t, by, a: vao([[D, [[0, 4, 32, 0], [1, 4, 32, 16]]]]), n: list.length, list, k: T.view.k }; shownAt = performance.now(); };
    const bmp2 = c => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); return t; };
    // they fade away when the zoom has moved far from where they were chosen
    const say = v => { if (!tags) return; const off = Math.abs(Math.log2(v.k / tags.k)), a = clamp(2 - off * 2.5, 0, 1); if (a <= 0) return; over(); eachPart((P, w) => { const e = tags.by.find(e => e[0] === P.i); if (!e) return; T.aim(w); const u = T.use('streetname'); gl.uniform1f(u.a, a); gl.uniform1i(u.K, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tags.t); gl.bindVertexArray(tags.a.v); gl.drawArrays(gl.TRIANGLES, e[1], e[2]); gl.bindVertexArray(null); }, v); };

    const L = { smooth: true,
      // into the map's ready pictures, under the state lines and the names: moving costs nothing extra
      flat(list, v, within) { if (L.veil || T.bare) return; const km = kmOf(v); if (!shown(km).length) return; /* streets are asked for once the zoom stands still, and only for pictures near the one on the screen */ const here = kmOf(T.view); if (performance.now() - zoomed < 160) owed = true; else if (km < here * 3 && km > here / 2.2 && !want(v, km)) short = true; for (const P of T.parts) if (P.on) within(list, P, v, (l, w) => lines(l, P, w, km)); },
      draw(now) { frame++; const v = T.view, k = v.k + ' ' + v.x + ' ' + v.y + ' ' + v.a; if (k !== last) { last = k; calm = now; if (v.k !== lastK) { lastK = v.k; zoomed = performance.now(); } }
        const km = kmOf(v); if (!shown(km).length) { drop(); return false; } if (performance.now() - zoomed < 160) { T.ask(); if (!(L.veil || T.bare)) { say(v); return true; } } else if (owed) { owed = false; short = true; }
        const all = performance.now() - zoomed < 160 || want(v, km); if (all && !busy) words(v, km, now);
        // over a layer that hides the land, or see-through: drawn here, on top
        if (L.veil || T.bare) { const paint = (view, grow, res) => { over(); eachPart((P, w) => { const q = []; lines(q, P, w, km, res || 1); T.aim(w); for (const x of q) x[1](); }, view); }; const more = still.draw([came, st.show, st.wide, colors().inner[0]].join(), paint); say(v); return more || !all || busy > 0; } say(v);
        // at rest, streets that came meanwhile go into the ready pictures
        if (short && now - (calm ||= now) > 120 && !busy && !timer) { short = false; T.again(); return true; } return short || !all || busy > 0; },
      close() { dead = true; clearTimeout(timer); still.free(); drop(); for (const a of sets) gl.deleteTexture(a.t); sets.clear(); states.clear(); } };
    const key = () => { const o = keyBox(), c = colors().inner, rim = colors().rim, line = (i, t) => { const e = el('i', '', `${rim ? 'box-shadow:0 0 0 1px ' + rim + '88;' : ''}display:inline-block;width:22px;height:${[4, 3, 2][i]}px;border-radius:2px;vertical-align:middle;margin-right:5px;background:${c[[0, 2, 3][i]]}`), s = el('small'); s.append(e, t); o.append(s); }; line(0, 'Long city roads'); line(1, 'Shorter roads'); line(2, 'Side streets'); o.append(el('small', 'Zoom in to a city to see them. Highways have their own switch.')); if (gone.length) o.append(el('small', 'Some states on the screen have no street file in this folder.')); return o; };
    // the numbers on counties and tracts would sit on the street names, so they step aside while streets are on
    const quiet = () => { if (m.labels) m.labels(st.numbers === 'yes' ? null : q => /^(county|tract|block group|block|figure|context)$/.test(q.level) ? null : 0); }; quiet();
    m.add(L); ctx.key(key()); ctx.streets = L;
    window.streetsNow = () => ({ states: [...states.keys()], pieces: [...states.values()].reduce((a, s) => a + (s ? s.at.size : 0), 0), held, bytes, busy, short, gone, names: tags ? tags.n : 0 });
    return { set(q) { Object.assign(st, q); quiet(); asked = ''; T.again(); T.repaint(); }, restyle() { ctx.key(key()); T.again(); }, close() { m.remove(L); m.labels && m.labels(null); ctx.key(null); delete window.streetsNow; } };
  } });
})();
