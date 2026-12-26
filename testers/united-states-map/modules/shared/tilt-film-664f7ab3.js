// Tilted film pictures of any part of the world: a flat picture laid on land heights, seen by a moving camera. Copyright (c) 2026 LFC Foundry. MIT License. No outside libraries.
// Needs tilt-view.js (camera, land) and tilt.js (TiltMap.curve). The same second and the same flat picture always give the same film picture, so pictures can be drawn in any order.
(function (G) {
'use strict';
const D2R = Math.PI / 180, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/* o: w, h: size of the film in dots
   heights: a grid view { cells, width, height, step, west, north } in meters and degrees, or a function (lon, lat) => meters
   project(lon, lat) => [x, y] with y growing north, project.inv(x, y) => [lon, lat]; meters: meters in one unit of x
   box: [x0, y0, x1, y1] in those units, the stretch that is drawn; detail: dots across the baked heights
   tall: how much taller than real the mountains are; sun: { az, up }, light: { sunC, skyC, shade, relief, snow }, haze: [r, g, b] 0 to 1; land(lon, lat, meters) => is it land */
async function world(o) {
  const { w, h, project, box } = o, inv = o.inverse || project.inv, M = o.meters || 6371000, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) throw Error('This browser cannot draw with WebGL2');
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE), low = o.low ?? -500, high = o.high ?? 9000, L = TiltView.land(gl, { low, high }), Y = y => -y;
  const b = [box[0], Y(box[3]), box[2], Y(box[1])], bw = b[2] - b[0], bh = b[3] - b[1], hw = Math.min(most, o.detail || 4096), hh = Math.min(most, Math.round(hw * bh / bw)), tall = o.tall || 12;
  const g = o.heights, sample = typeof g === 'function' ? g : (lon, lat) => { let d = (lon - g.west) % 360; if (d < 0) d += 360; const x = clamp(d / g.step - .5, 0, g.width - 1.001), y = clamp((g.north - lat) / g.step - .5, 0, g.height - 1.001), i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * g.width + i, c = g.cells; return (c[k] * (1 - fx) + c[k + 1] * fx) * (1 - fy) + (c[k + g.width] * (1 - fx) + c[k + g.width + 1] * fx) * fy; };
  // heights and land, north first, packed the way tilt-view reads them
  const px = new Uint8Array(hw * hh * 4), sw = Math.ceil(hw / 32), sh = Math.ceil(hh / 32), sum = new Float32Array(sw * sh), num = new Float32Array(sw * sh); let rest = performance.now();
  for (let j = 0; j < hh; j++) { const y = b[1] + (j + .5) * bh / hh; for (let i = 0; i < hw; i++) { const x = b[0] + (i + .5) * bw / hw, q = inv(x, Y(y)), m0 = sample(q[0], q[1]), dry = o.land ? o.land(q[0], q[1], m0, x, Y(y)) : m0 > 0, m = dry ? Math.max(0, m0) : 0, v = clamp((m - low) / (high - low)) * 65535, t = Math.floor(v / 256), k = (j * hw + i) * 4; px[k] = t; px[k + 1] = v - t * 256; px[k + 2] = dry ? 255 : 0; px[k + 3] = 255; const s = (j >> 5) * sw + (i >> 5); sum[s] += m; num[s]++; }
    if (performance.now() - rest > 40) { if (o.say) o.say(j / hh); await new Promise(r => setTimeout(r)); rest = performance.now(); } }
  const flip = v => gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, v); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const raw = L.tex(hw, hh, gl.RGBA8, gl.NEAREST); flip(false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, hw, hh, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const S0 = { az: 315, up: 42, ...o.sun }, sun = [Math.sin(S0.az * D2R) * Math.cos(S0.up * D2R), -Math.cos(S0.az * D2R) * Math.cos(S0.up * D2R), Math.sin(S0.up * D2R)], lit = { sunC: [1.03, 1, .95], skyC: [.72, .80, .93], shade: .55, relief: .92, snow: 0, ...o.light }, haze = o.haze || [.82, .87, .9];
  const copy = L.build(L.H + 'out vec2 u;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1);u=p*2.;gl_Position=vec4(p*4.-1.,0.,1.);}', L.H + 'uniform sampler2D T;out vec4 o;void main(){o=texelFetch(T,ivec2(gl_FragCoord.xy),0);}'), none = gl.createVertexArray();
  const A = L.heights({ box: b, w: hw, h: hh, meters: M, ex: tall, sun, paint() { gl.useProgram(copy.p); L.bind(0, raw); gl.uniform1i(copy.u.T, 0); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); } }); A.step(true); gl.deleteTexture(raw); gl.deleteProgram(copy.p);
  // the broad height of the land, so the camera flies over plains and high ground alike without jumping at each peak
  for (let i = 0; i < sum.length; i++) sum[i] /= num[i] || 1; for (let n = 0; n < 6; n++) { const t = sum.slice(); for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { const at = (x, y) => t[clamp(y, 0, sh - 1) * sw + clamp(x, 0, sw - 1)]; sum[j * sw + i] = (at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1) + at(i, j) * 2) / 6; } }
  const broad = (x, y) => { const X = clamp((x - b[0]) / bw * sw - .5, 0, sw - 1.001), Q = clamp((y - b[1]) / bh * sh - .5, 0, sh - 1.001), i = X | 0, j = Q | 0, fx = X - i, fy = Q - j, k = j * sw + i; return (sum[k] * (1 - fx) + sum[k + 1] * fx) * (1 - fy) + (sum[k + sw] * (1 - fx) + sum[k + sw + 1] * fx) * fy; };
  const exact = (x, y) => { const i = clamp(Math.floor((x - b[0]) / bw * hw), 0, hw - 1), j = clamp(Math.floor((y - b[1]) / bh * hh), 0, hh - 1), k = (j * hw + i) * 4; return (px[k] * 256 + px[k + 1]) / 65535 * (high - low) + low; };
  let keys = null; const wide = gl.getExtension('EXT_texture_filter_anisotropic'), pieces = new Map(), base = {}, over = {};
  // a picture that covers box, kept on the graphics chip; clear: see-through
  const put = (s, c, clear) => { if (c.width > most || c.height > most) throw Error('This picture is larger than this device can hold: ' + most + ' dots'); gl.activeTexture(gl.TEXTURE0); if (s.w !== c.width || s.h !== c.height) { if (s.t) gl.deleteTexture(s.t); s.w = c.width; s.h = c.height; s.t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, s.t); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(s.w, s.h))) + 1, gl.RGBA8, s.w, s.h); for (const [q, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, q, v); if (wide) gl.texParameterf(gl.TEXTURE_2D, wide.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(wide.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); }
    gl.bindTexture(gl.TEXTURE_2D, s.t); flip(true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!clear); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); flip(false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D); s.c = c; };
  /* keys: { t: seconds, lon, lat, km: width of the view, tilt: degrees, turn: degrees }: smooth through each of them */
  const path = list => { const p = list.map(q => project(q.lon, q.lat)), c = f => list.map((q, i) => [q.t, f(q, i)]), x = c((q, i) => p[i][0]), y = c((q, i) => Y(p[i][1])), z = c(q => Math.log(q.km)), a = c(q => q.tilt || 0), r = c(q => (q.turn || 0) * D2R), at = TiltMap.curve; keys = t => ({ x: at(x, t), y: at(y, t), km: Math.exp(at(z, t)), tilt: at(a, t), turn: at(r, t) }); return S; };
  const seenAt = t => { const v = typeof t === 'number' ? keys(t) : { ...t, turn: (t.turn || 0) * D2R, ...(t.lon === undefined ? {} : (p => ({ x: p[0], y: Y(p[1]) }))(project(t.lon, t.lat))) }, k = w * M / 1000 / v.km; return { ...v, k, cam: TiltView.camera(w, h, v.tilt), up: tall * k / M, base: broad(v.x, v.y) }; };
  const S = { canvas: cv, gl, path, meters: M, tall, quick: false, /* quick: true while a film is only being looked at, false to save it */
    /* paint the whole flat picture again: call it only when the base was repainted, it is large */
    base(c) { put(base, c); return S; },
    height: (lon, lat) => { const p = project(lon, lat); return exact(p[0], Y(p[1])); },
    /* a place that can be lifted. rings: [[[lon, lat], ...], ...], needed once; the rest can change before every picture: lift: share of the film's height, off: [east, north] in map units, grow, thick: height of its walls in dots, color, tint 0 to 1, rim: [r, g, b] on the walls, glow: [r, g, b, dots] along the top's edge, shade 0 to 1, soft: dots */
    raise(id, q = {}) { const had = pieces.get(id); if (q.rings) { if (had) had.piece.free(); pieces.set(id, { ...had, ...q, rings: 0, piece: L.piece(q.rings.map(r => r.map(e => { const p = project(e[0], e[1]); return [p[0], Y(p[1])]; })), q.dots || 2048) }); } else if (!had) throw Error('Unknown place: ' + id); else Object.assign(had, q); return S; },
    /* draws second t (or one view { lon, lat, km, tilt, turn }). flat: the base picture, sent to the graphics chip only the first time or after base(); clear: a see-through canvas over it, sent each time it is given; leave it out to keep the last one, null for none */
    draw(t, flat, clear) { if (flat && base.c !== flat) put(base, flat); if (clear) put(over, clear, true); else if (clear === null) over.c = null; if (!base.t) throw Error('Hand over a flat picture first'); const v = seenAt(t), view = { x: v.x, y: v.y, k: v.k, a: v.turn }, pw = w * 3.2, ph = h * 3.6;
      L.draw({ cam: v.cam, w, h, high: h, picture: base.t, over: over.c && over.t, pw, ph, tx: pw / 2, ty: ph * .76, view, seen: { x: b[0], y: b[1], k: 1, a: 0 }, flat: [1 / bw, -1 / bh, 0, 1], A, B: null, mixed: 0, up: v.up, base: v.base, cell: S.quick ? 10 : o.cell || 5, smooth: !S.quick, dots: S.quick ? .6 : 1,
        pieces: [...pieces.values()].filter(q => q.lift > 0).map(q => ({ ...q, lift: q.lift * h, off: q.off ? [q.off[0], -q.off[1]] : [0, 0] })), light: { ex: tall, sun, ...lit, relief: lit.relief * clamp(v.tilt / 12), haze, far: o.far || [1.5, 2.6] } });
      return cv; },
    /* where a place stands on the picture of second t: x, y in dots from the top left, size: 1 at the looked-at place and smaller far away, seen: in the picture and not behind a mountain. on: a raised place it rides on */
    at(lon, lat, t, meters = 0, on) { const v = seenAt(t), p = project(lon, lat), X = p[0], Q = Y(p[1]), c = Math.cos(v.turn), s = Math.sin(v.turn), r = on && pieces.get(on), up = r && r.lift > 0 ? r.lift * h : 0, put = (x, y, m, z = 0) => { const dx = x - v.x, dy = y - v.y; return v.cam.front((dx * c - dy * s) * v.k, (dx * s + dy * c) * v.k, (m - v.base) * v.up + z); };
      let x0 = X, y0 = Q; if (up) { const g = r.grow || 1, f = r.off || [0, 0], e = r.piece.c; x0 = (X - e[0]) * g + e[0] + f[0]; y0 = (Q - e[1]) * g + e[1] - f[1]; } const f = put(x0, y0, exact(X, Q) + meters, up);
      let seen = f[2] > .28 && f[2] < 12 && f[0] >= 0 && f[1] >= 0 && f[0] <= w && f[1] <= h; if (seen && v.tilt > 1 && !up) { const near = v.cam.d * v.cam.s, dx = v.x + near * s / v.k - X, dy = v.y + near * c / v.k - Q; for (let i = 1; i <= 24 && seen; i++) { const q = i / 24 * .22, x = X + dx * q, y = Q + dy * q; if (put(x, y, exact(x, y))[1] < f[1] - 4) seen = false; } } return { x: f[0], y: f[1], size: f[2], seen }; },
    close() { A.free(); for (const p of pieces.values()) p.piece.free(); for (const s of [base, over]) if (s.t) gl.deleteTexture(s.t); L.free(); const e = gl.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); } };
  return S;
}
G.TiltFilm = { version: '0.1.0', world };
})(window);
