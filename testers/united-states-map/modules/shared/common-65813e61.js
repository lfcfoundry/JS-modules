/* What several layer modules use: card helpers, the kept picture, grid files on a bent mesh, small key parts. */
/* Copyright (c) 2026 LFC Foundry, MIT. */
(function (G) {
'use strict';
const H = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp isampler2D;';
const PLACE = 'uniform vec4 M;uniform vec2 A;vec2 at(vec2 p){return vec2(p.x*A.x-p.y*A.y,p.x*A.y+p.y*A.x)*M.xy+M.zw;}';
const KEPT = [H + PLACE + 'layout(location=0)in vec2 p;layout(location=1)in vec2 t;out vec2 u;void main(){u=t;gl_Position=vec4(at(p),0.,1.);}', H + 'in vec2 u;uniform sampler2D K;out vec4 o;void main(){o=texture(K,u);}'];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
// helper job: county or tract rings, projected and cut into triangles once
const ringsJob = `mapPlugs.rings = async (d, { f, packed, breathe }) => { const L = await packed(d.file), v = await L.view(d.area || null, d.ppd), o = Geo.outlines(v), xy = o.xy.slice(), st = o.start.slice(), place = Array.from(v.place), polys = v.polys.slice(), rings = v.rings.slice(), ids = (await L.rows(place, [L.about.id]))[L.about.id];
  const cut = typeof earcut === 'function' ? earcut : earcut.default, q = [0, 0], pos = [], idx = [], out = []; let n = 0;
  for (let i = 0; i < place.length; i++) { for (let g = polys[i]; g < polys[i + 1]; g++) { const flat = [], holes = [], ends = []; let on = null; for (let r = rings[g]; r < rings[g + 1]; r++) { if (r > rings[g]) holes.push(flat.length / 2); for (let j = st[r]; j < st[r + 1]; j++) { f(xy[j * 2] / 1e6, xy[j * 2 + 1] / 1e6, q); if (on === null) on = f.on ?? -1; flat.push(q[0], q[1]); } ends.push(flat.length / 2); }
    if (flat.length < 6) continue; const tri = cut(flat, holes); let P = out[on + 1] ||= { on, roof: [], rix: [], wall: [] }, base = P.roof.length / 3; for (let j = 0; j < flat.length; j += 2) P.roof.push(flat[j], flat[j + 1], i); for (const t of tri) P.rix.push(base + t);
    let a0 = 0; for (const e of ends) { let area = 0; for (let j = a0, p = e - 1; j < e; p = j++) area += flat[p * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[p * 2 + 1];
      for (let j = a0, p = e - 1; j < e; p = j++) { const ax = flat[p * 2], ay = flat[p * 2 + 1], bx = flat[j * 2], by = flat[j * 2 + 1]; (P.edge ||= []).push(ax, ay, bx, by); const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, s = area > 0 ? 1 : -1, nx = s * dy / l, ny = -s * dx / l; if (ny <= .05) continue; const sh = .55 + .2 * Math.max(0, -nx); P.wall.push(ax, ay, 0, i, sh, bx, by, 0, i, sh, bx, by, 1, i, sh, ax, ay, 0, i, sh, bx, by, 1, i, sh, ax, ay, 1, i, sh); } a0 = e; } }
    if (++n % 200 === 0) await breathe(); }
  const sets = out.filter(Boolean).map(P => ({ on: P.on, roof: new Float32Array(P.roof), rix: new Uint32Array(P.rix), wall: new Float32Array(P.wall), edge: new Float32Array(P.edge || []) }));
  return { out: { sets, ids: Array.from(ids) }, move: sets.flatMap(s => [s.roof.buffer, s.rix.buffer, s.wall.buffer, s.edge.buffer]) }; };`;
function tools(ctx) {
  const m = ctx.map, { gl } = m, T = ctx.tools, F = ctx.figures;
  const eachPart = (fn, v = T.view) => { for (const P of T.parts) { if (P !== T.parts[0] && P.on === false) continue; fn(P, T.own4(P, v)); } T.aim(v); };
  /* While the map moves, a costly layer is drawn once into a picture a little bigger than the screen, and that picture is moved with the map.
     It is drawn again only when the screen leaves it or the zoom has changed by a third. The frame after the map stops is drawn in full. */
  const kept = (o = {}) => { const [low, high] = o.zoom || [.75, 1.34], grow = o.grow || 1.3, res = o.res || 1, clip = o.clip !== false; let db = null, fb = null, tex = null, quad = null, size = '', held = null, last = '', went = -1e9;
    const free = () => { if (fb) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); if (db) gl.deleteRenderbuffer(db); fb = tex = db = null; } if (quad) { quad.free(); quad = null; } held = null; };
    /* is the map on the move? Drawn twice at one place on the way isn't rest yet. A layer asks this before it fetches more detail */
    const moved = () => { const v = T.view, [W, H] = T.size, now = [v.x, v.y, v.k, v.a, W, H].join(), clock = performance.now(); if (last !== '' && now !== last) went = clock; last = now; return clock - went < 320; }; /* a slow frame is not a stop */
    return { free, moved, draw(key, paint) { const v = T.view, [W, H] = T.size, moving = moved() && !T.whole;
      if (!moving) { T.ashore(clip); paint(v, 1); T.ashore(false); return false; }
      const a = v.a || 0, c = Math.cos(a), si = Math.sin(a), pw = Math.min(4096, Math.ceil(W * grow * res)), ph = Math.min(4096, Math.ceil(H * grow * res));
      // where the screen's four corners fall on the flat map, and whether the kept picture still covers them
      const covers = h => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => { const qx = v.x + i * v.w, qy = v.y + j * v.h, px = qx * c + qy * si, py = qy * c - qx * si, x = px * h.c - py * h.s, y = px * h.s + py * h.c; return Math.abs(x - h.v.x) <= h.v.w && Math.abs(y - h.v.y) <= h.v.h; });
      if (!held || held.key !== key || size !== pw + 'x' + ph || v.k / held.v.k > high || v.k / held.v.k < low || !covers(held)) {
        const screen = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        if (size !== pw + 'x' + ph || !fb) { free(); size = pw + 'x' + ph; tex = bmp(null, pw, ph, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); if (o.depth) { db = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, db); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, pw, ph); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, db); gl.bindRenderbuffer(gl.RENDERBUFFER, null); } }
        const big = { ...v, w: v.w * grow, h: v.h * grow };
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, pw, ph); gl.disable(gl.STENCIL_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); paint(big, grow, res);
        gl.bindFramebuffer(gl.FRAMEBUFFER, screen); gl.viewport(0, 0, W, H);
        const q = []; for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const qx = big.x + i * big.w, qy = big.y + j * big.h; q.push(qx * c + qy * si, qy * c - qx * si, (i + 1) / 2, (1 - j) / 2); }
        if (quad) quad.free(); quad = vao([[new Float32Array(q), [[0, 2, 16, 0], [1, 2, 16, 8]]]]); held = { key, v: big, c, s: si }; }
      T.aim(v); const u = T.use('kept'); over(); T.ashore(clip); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.K, 0); gl.bindVertexArray(quad.v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null); T.ashore(false);
      return true; } }; };
  const partOf = i => T.parts.find(P => P.i === i) || (i < 0 ? T.parts[0] : null);
  // county figures by id, worked out once
  let counties = null; const county = () => counties ||= m.load('county').then(all => { const by = new Map(); for (const d of all) for (let i = 0; i < d.N; i++) by.set(String(d.ids[i]), { d, i }); return by; });
  const figure = (k, d, i) => F[k].value('county', d.cols, i, d.ids[i]);
  const thirds = async k => { const v = []; for (const { d, i } of (await county()).values()) { const x = figure(k, d, i); if (x === x) v.push(x); } v.sort((a, b) => a - b); return [v[v.length / 3 | 0], v[v.length * 2 / 3 | 0]]; };
  const bmp = (data, w, h, internal, format, type, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data); return t; };
  const vao = (parts, index) => { const v = gl.createVertexArray(), made = []; gl.bindVertexArray(v); for (const [data, list] of parts) { const b = gl.createBuffer(); made.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); for (const [loc, n, stride, off, type, norm] of list) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type || gl.FLOAT, !!norm, stride, off); } } if (index) { const b = gl.createBuffer(); made.push(b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); } gl.bindVertexArray(null); return { v, free() { gl.deleteVertexArray(v); made.forEach(b => gl.deleteBuffer(b)); } }; };
  const over = () => { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); };

  /* ---- shared by the layers that read a file for what is on screen ---- */
  // where on the map each half degree lies, to turn a stretch of screen back into longitudes and latitudes
  let atlas = null; const spots = () => atlas ||= (async () => { const ll = []; for (let y = 23; y <= 50.5; y += .5) for (let x = -126; x <= -65; x += .5) ll.push([x, y]); const r = await T.place0(ll); return { ll, p: r.points, on: r.on }; })();
  const lonlat = (S, v) => { const [x0, y0, x1, y1] = T.box4(v), pad = 1.6 * 111 / T.KM, box = [999, 999, -999, -999];
    for (let n = 0; n < S.ll.length; n++) { const x = S.p[n * 2], y = S.p[n * 2 + 1]; if (S.on[n] >= 0 || x < x0 - pad || x > x1 + pad || y < y0 - pad || y > y1 + pad) continue; const [lo, la] = S.ll[n]; box[0] = Math.min(box[0], lo); box[1] = Math.min(box[1], la); box[2] = Math.max(box[2], lo); box[3] = Math.max(box[3], la); }
    return box[0] > box[2] ? null : box; };
  const micro = box => box.map(x => Math.round(x * 1e6)), wrap = x => x > 180 ? x - 360 : x;
  const holds = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
  const grown = box => { const w = (box[2] - box[0]) * .25, h = (box[3] - box[1]) * .25; return [box[0] - w, box[1] - h, box[2] + w, box[3] + h]; };
  const sides = () => T.parts.slice(1).filter(P => P.is);
  const fail = ctx.fail || (e => { window.err = String(e.stack || e); });
  // a picture made from a grid file, on a mesh bent to the map. The main country follows the view; the side maps are small and read once
  const draped = (E, S, how) => { const made = new Map(); let have = null, asking = false, dead = false, turn = 0, fetched = 0;
    const patch = async (P, box, ppd) => { const mine = turn, v = await E.view(micro(box), ppd); if (dead || mine !== turn) return null;
      const NX = 96, NY = 64, ll = []; for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) ll.push([wrap(v.west + v.step * v.width * i / NX), v.north - v.step * v.height * j / NY]);
      const r = await T.place0(ll); if (dead || mine !== turn) return null; const D = new Float32Array(ll.length * 4), ix = [];
      for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const k = j * (NX + 1) + i; D.set([r.points[k * 2], r.points[k * 2 + 1], v.width * i / NX - .5, v.height * j / NY - .5], k * 4); }
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, c = a + NX + 1, on = r.on[a]; if (r.on[a + 1] !== on || r.on[c] !== on || r.on[c + 1] !== on || partOf(on) !== P) continue; ix.push(a, c, a + 1, a + 1, c, c + 1); }
      const tex = await how.picture(v, P); if (dead || mine !== turn) { if (tex) gl.deleteTexture(tex); return null; }
      return { tex, n: ix.length, cell: v.step * 111000, a: vao([[D, [[0, 2, 16, 0], [1, 2, 16, 8]]]], new Uint32Array(ix)) }; };
    const free = t => { if (t) { t.a.free(); gl.deleteTexture(t.tex); } };
    let stamp = 0; const keep = (P, t) => { if (!t) return; free(made.get(P)); made.set(P, t); stamp++; T.repaint(); };
    const beside = () => { for (const P of sides()) patch(P, P.is, P.is[2] - P.is[0] > 20 ? 16 : 64).then(t => keep(P, t)).catch(fail); };
    beside();
    return { get: P => made.get(P), get busy() { return asking; }, get stamp() { return stamp; },
      again() { turn++; have = null; asking = false; beside(); },
      follow(v, moving) { const box = lonlat(S, v); if (!box || asking) return; const want = how.fine(v), inside = have && holds(have.box, box); if (inside && (moving || have.want === want)) return; /* finer detail waits for the map to stop; past the edge it is fetched at most twice a second */ if (moving && have && performance.now() - fetched < 500) return; fetched = performance.now(); const big = grown(box); asking = true; const mine = turn;
        patch(T.parts[0], big, want).then(t => { if (mine !== turn) return; asking = false; if (!t) return; have = { want, box: big }; keep(T.parts[0], t); }).catch(e => { asking = false; fail(e); }); },
      close() { dead = true; made.forEach(free); made.clear(); } }; };
  const step2 = (x, lo, hi) => Math.min(hi, Math.max(lo, 2 ** Math.ceil(Math.log2(Math.max(1, x)))));
  const perDegree = v => v.k * 111 / T.KM; // dots of the screen for one degree
  const short = k => F[k].title.replace('Where America lives', 'People per square mile');
  const el = (tag, text, css) => { const e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; };
  const strip = colors => { const e = el('span', '', 'display:inline-flex'); for (const c of colors) e.append(el('i', '', 'background:' + c)); return e; };
  // a module's key: lines of swatches and words
  const keyBox = () => { const o = el('div', '', 'display:contents'); o.line = (...parts) => { const d = el('div'); d.className = 'key'; d.append(...parts); o.append(d); }; return o; };
  return { m, gl, T, F, eachPart, kept, partOf, county, figure, thirds, bmp, vao, over, spots, lonlat, micro, holds, grown, sides, fail, draped, step2, perDegree, short, el, strip, keyBox };
}
G.gatlasShared = { H, PLACE, KEPT, rgb, ringsJob, tools };
})(window);
