/*! story-glide.js: part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 0.1.0 (API 0)
 *
 * Tells a story with data: the same dots glide from one view to the next (map, timeline, boxes, network),
 * inside a timed tour with Back, Pause and Forward.
 *
 *   StoryGlide.create({ root: '#app', count: 200, layout: function (box) { return { map: {x: .., y: .., r: ..}, .. }; },
 *     scenes: [{ title: 'Each dot is a country', text: 'Gold means online.', view: 'map', ms: 8000 }, ..] });
 *
 * Parts that also work alone: StoryGlide.mover, StoryGlide.painter, StoryGlide.stacks, StoryGlide.boxes.
 * Ideas this builds on (details and links in README.md, "Prior art and credits"): slow start and stop and one change at a
 * time (Heer and Robertson), groups that travel together (Du and others; Chalbi and others). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoryGlide = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FONT = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  function F(n) { return new Float32Array(n); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function slow(u) { return u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (u * 6 - 15) + 10); }   // slow start, slow stop

  /* ---------- 1. The mover: n dots, each with x, y, r (radius) and a (0 hidden to 1 shown) ---------- */
  function mover(n) {
    var m = { n: n, x: F(n), y: F(n), r: F(n), a: F(n), busy: false, end: 0 };
    var fx = F(n), fy = F(n), fr = F(n), fa = F(n), tx = F(n), ty = F(n), tr = F(n), ta = F(n);
    var vx = F(n), vy = F(n), px = F(n), py = F(n), wait = F(n), grp = null, cf = null, ct = null, t0 = 0, dur = 1, lt = 0, dt = 0, mode = 0, drift = false;
    function aim(v) { var i; tx.set(v.x); ty.set(v.y); tr.set(v.r); if (v.a) ta.set(v.a); else for (i = 0; i < n; i++) ta[i] = 1; }
    m.set = function (v) { aim(v); m.finish(); };
    m.finish = function () { m.x.set(tx); m.y.set(ty); m.r.set(tr); m.a.set(ta); m.busy = false; };
    /* Starts a move and says how long it takes. o.ms, o.group (a group number per dot), o.gap (ms between groups; only when their
       order means something), o.carry (each group gathers, travels as a block, then opens), o.plain (straight and even, to compare). */
    m.go = function (v, now, o) {
      o = o || {}; var g = o.group || null, top = 0, i, k;
      drift = m.busy && !o.plain && dt > 0;                  // a move that is interrupted keeps the speed it had
      for (i = 0; i < n; i++) { if (g && g[i] > top) top = g[i]; vx[i] = drift ? px[i] / dt : 0; vy[i] = drift ? py[i] / dt : 0; wait[i] = g && o.gap ? g[i] * o.gap : 0; }
      fx.set(m.x); fy.set(m.y); fr.set(m.r); fa.set(m.a); aim(v);
      dur = o.ms || 1200; t0 = lt = now; dt = 0; mode = o.plain ? 2 : o.carry && g ? 1 : 0; grp = g;
      if (mode === 1) {
        cf = new Float64Array((top + 1) * 3); ct = new Float64Array((top + 1) * 3);
        for (i = 0; i < n; i++) { k = g[i] * 3; cf[k] += fx[i]; cf[k + 1] += fy[i]; cf[k + 2]++; ct[k] += tx[i]; ct[k + 1] += ty[i]; }
        for (k = 0; k < cf.length; k += 3) if (cf[k + 2]) { cf[k] /= cf[k + 2]; cf[k + 1] /= cf[k + 2]; ct[k] /= cf[k + 2]; ct[k + 1] /= cf[k + 2]; }
      }
      m.end = now + dur + (g && o.gap ? top * o.gap : 0); m.busy = true; return m.end - now;
    };
    m.tick = function (now) {
      if (!m.busy) return; if (now >= m.end) { m.finish(); return; }
      if (now > lt) dt = now - lt; else if (!dt) dt = 16; lt = now;
      var w = (now - t0) / dur, q = w < 1 ? (now - t0) * (1 - w) * (1 - w) * (1 - w) : 0, staged = !!grp, u = clamp(w, 0, 1), e = mode === 2 ? u : slow(u), o = slow(u / .55), c = slow((u - .3) / .7), i, k, X, Y;
      for (i = 0; i < n; i++) {
        if (staged && wait[i]) { u = clamp((now - t0 - wait[i]) / dur, 0, 1); e = mode === 2 ? u : slow(u); o = slow(u / .55); c = slow((u - .3) / .7); }
        else if (staged) { u = clamp(w, 0, 1); e = mode === 2 ? u : slow(u); if (mode === 1) { o = slow(u / .55); c = slow((u - .3) / .7); } }
        if (mode === 1) {
          k = grp[i] * 3;
          X = cf[k] + (ct[k] - cf[k]) * c + (fx[i] - cf[k]) * (1 - o) + (tx[i] - ct[k]) * o;
          Y = cf[k + 1] + (ct[k + 1] - cf[k + 1]) * c + (fy[i] - cf[k + 1]) * (1 - o) + (ty[i] - ct[k + 1]) * o;
        } else { X = fx[i] + (tx[i] - fx[i]) * e; Y = fy[i] + (ty[i] - fy[i]) * e; }
        if (drift) { X += vx[i] * q; Y += vy[i] * q; }
        px[i] = X - m.x[i]; py[i] = Y - m.y[i]; m.x[i] = X; m.y[i] = Y;
        m.r[i] = fr[i] + (tr[i] - fr[i]) * e; m.a[i] = fa[i] + (ta[i] - fa[i]) * e;
      }
    };
    return m;
  }

  /* ---------- 2. Layouts ---------- */
  /* Stacks of dots over a line, one stack per step (years, sizes, steps of any kind). col: the stack number of each dot.
     box: left, width, base (the line's y), height, gap (between stacks, 3), max (largest dot width). order: which dots go in first (at the bottom). */
  function stacks(col, count, box, order) {
    var n = col.length, v = { x: F(n), y: F(n), r: F(n), counts: new Int32Array(count), heights: [], labels: [] }, cw = box.width / count, gap = box.gap === undefined ? 3 : box.gap, per = 1, p = cw, most = 0, i, j, k, s, seen = new Int32Array(count);
    for (i = 0; i < n; i++) if (col[i] >= 0) v.counts[col[i]]++;
    for (k = 0; k < count; k++) most = Math.max(most, v.counts[k]);
    for (per = 2; per < 400; per++) { p = (cw - gap) / per; if (Math.ceil(most / per) * p < box.height) break; }
    if (box.max && p > box.max) { p = box.max; }
    for (j = 0; j < n; j++) {
      i = order ? order[j] : j; k = col[i]; if (k < 0) continue; s = seen[k]++;
      v.x[i] = box.left + k * cw + (cw - per * p) / 2 + (s % per + .5) * p; v.y[i] = box.base - ((s / per | 0) + .5) * p; v.r[i] = p * .43;
    }
    for (k = 0; k < count; k++) v.heights.push(Math.ceil(v.counts[k] / per) * p);
    v.pitch = p; v.across = per; v.step = cw; return v;
  }
  /* A box of dots per group. group: the group number of each dot. box: left, top, width, height, cols (boxes per row).
     groups: the group numbers in reading order. order: which dots come first inside a box. head: room for a name (17). */
  function boxes(group, groups, box, order) {
    var n = group.length, v = { x: F(n), y: F(n), r: F(n), cells: [], labels: [] }, total = [], slot = [], seen = [], most = 1, i, j, k, a, nc, head = box.head === undefined ? 17 : box.head;
    for (k = 0; k < groups.length; k++) { slot[groups[k]] = k; total[groups[k]] = 0; seen[groups[k]] = 0; }
    for (i = 0; i < n; i++) if (slot[group[i]] !== undefined) most = Math.max(most, ++total[group[i]]);
    var cols = box.cols || Math.ceil(Math.sqrt(groups.length * box.width / box.height)), rows = Math.ceil(groups.length / cols), bw = box.width / cols, bh = (box.height - 4) / rows;
    var side = Math.min(bw - 4, bh - head - 2), wide = Math.ceil(Math.sqrt(most)), p = side / wide;
    for (j = 0; j < n; j++) {
      i = order ? order[j] : j; k = group[i]; a = slot[k]; if (a === undefined) continue; nc = clamp(Math.ceil(Math.sqrt(total[k])), 1, wide);
      var s = seen[k]++, x = box.left + (a % cols) * bw + (bw - nc * p) / 2, y = box.top + (a / cols | 0) * bh + head + (side - Math.ceil(total[k] / nc) * p) / 2;
      v.x[i] = x + (s % nc + .5) * p; v.y[i] = y + ((s / nc | 0) + .5) * p; v.r[i] = p * .44;
    }
    for (k = 0; k < groups.length; k++) v.cells.push({ group: groups[k], count: total[groups[k]], left: box.left + (k % cols) * bw, top: box.top + (k / cols | 0) * bh, width: bw, height: Math.min(bh, side + head + 7), middle: box.left + (k % cols + .5) * bw });
    v.pitch = p; return v;
  }

  /* ---------- 3. The painter: dots, links and rings with WebGL2, or plain canvas where that is missing ---------- */
  var HEAD = '#version 300 es\nprecision highp float;';
  var DOT_V = 'layout(location=0)in vec3 p;layout(location=1)in vec4 c;layout(location=2)in float b;uniform vec2 R;uniform float d,h;out vec4 v;out float s,g;void main(){gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0,1);g=h*b;s=p.z*d;gl_PointSize=2.*(s*(1.+2.2*g)+1.);v=vec4(c.rgb,c.a);if(c.a<=0.)gl_Position=vec4(2,2,2,1);}';
  var DOT_F = 'in vec4 v;in float s,g;out vec4 o;void main(){float e=s*(1.+2.2*g)+1.,r=length(gl_PointCoord-.5)*2.*e,a=clamp(s-r+.5,0.,1.),q=clamp(r/e,0.,1.),z=.15*g*(1.-q)*(1.-q);a=max(a,z)*v.a;o=vec4(v.rgb*a,a);}';
  var LINE_V = 'layout(location=0)in vec2 p;layout(location=1)in float e;uniform vec2 R;out float s;void main(){s=e;gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0,1);}';
  var LINE_F = 'in float s;uniform vec4 c;uniform float d;out vec4 o;void main(){float a=c.a*clamp(max(.5*d,.5)+.5-abs(s)*d,0.,1.);o=vec4(c.rgb*a,a);}';
  var RING_V = 'layout(location=0)in vec3 p;uniform vec2 R;uniform float d;out float s;void main(){gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0,1);s=p.z*d;gl_PointSize=2.*(s+d+1.);}';
  var RING_F = 'in float s;uniform vec3 k;uniform float d;out vec4 o;void main(){float r=length(gl_PointCoord-.5)*2.*(s+d+1.),a=clamp(d+.5-abs(r-s),0.,1.);o=vec4(k*a,a);}';
  function css(c) { return 'rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')'; }
  function painter(canvas, o) {
    // antialias off on purpose: the shaders smooth the edges, which took Chromium from 20 to 60 FPS on sharp screens
    var gl = o && o.plain ? null : canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }), c2 = gl ? null : canvas.getContext('2d'), P = {}, B, lost = false, buf = F(0), seg = F(0);
    function program(vs, fs, names) {
      var p = gl.createProgram(), u = { p: p }, i;
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (a) { var s = gl.createShader(a[0]); gl.shaderSource(s, HEAD + a[1]); gl.compileShader(s); gl.attachShader(p, s); });
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
      for (i = 0; i < names.length; i++) u[names[i]] = gl.getUniformLocation(p, names[i]); return u;
    }
    function build() {
      P.dot = program(DOT_V, DOT_F, ['R', 'd', 'h']); P.line = program(LINE_V, LINE_F, ['R', 'd', 'c']); P.ring = program(RING_V, RING_F, ['R', 'd', 'k']);
      B = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()]; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    function onLost(e) { e.preventDefault(); lost = true; }
    function onBack() { lost = false; build(); if (o && o.restored) o.restored(); }
    if (gl) { build(); canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onBack); }
    function load(which, data, len, parts, stride) {
      gl.bindBuffer(gl.ARRAY_BUFFER, B[which]); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, len);
      for (var i = 0, at = 0; i < 3; i++) if (parts[i]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, parts[i], gl.FLOAT, false, stride * 4, at * 4); at += parts[i]; } else gl.disableVertexAttribArray(i);
    }
    /* f: width, height, scale (screen dots per CSS pixel), x, y, r, a, color (3 numbers from 0 to 1 per dot), bright (0 to 1 per dot),
       glow (0 or 1), order, links ([from, to, from, to, ..]), grow, linkColor, linkAlpha, rings ([x, y, r, ..]), ringColor */
    function draw(f) {
      var n = f.x.length, W = f.width, H = f.height, d = f.scale, i, j, k, L, x, y, X, Y, l, e, a, b, g = f.grow === undefined ? 1 : f.grow;
      if (lost) return;
      if (gl) { gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } else { c2.setTransform(d, 0, 0, d, 0, 0); c2.clearRect(0, 0, W, H); }
      if (f.links && f.linkAlpha > .01) {
        L = f.links; if (gl) { if (seg.length < L.length * 9) seg = F(L.length * 9); } else { c2.globalAlpha = f.linkAlpha; c2.strokeStyle = css(f.linkColor); c2.lineWidth = 1; c2.beginPath(); }
        for (j = k = 0; j < L.length; j += 2) {
          a = L[j]; b = L[j + 1]; x = f.x[a]; y = f.y[a]; X = x + (f.x[b] - x) * g; Y = y + (f.y[b] - y) * g; l = Math.sqrt((X - x) * (X - x) + (Y - y) * (Y - y)); if (l < .01) continue;
          if (!gl) { c2.moveTo(x, y); c2.lineTo(X, Y); continue; }
          e = .5 + 1 / d; a = (y - Y) / l * e; b = (X - x) / l * e;
          seg[k++] = x + a; seg[k++] = y + b; seg[k++] = e; seg[k++] = x - a; seg[k++] = y - b; seg[k++] = -e; seg[k++] = X + a; seg[k++] = Y + b; seg[k++] = e;
          seg[k++] = X + a; seg[k++] = Y + b; seg[k++] = e; seg[k++] = x - a; seg[k++] = y - b; seg[k++] = -e; seg[k++] = X - a; seg[k++] = Y - b; seg[k++] = -e;
        }
        if (gl) { gl.useProgram(P.line.p); gl.uniform2f(P.line.R, W, H); gl.uniform1f(P.line.d, d); gl.uniform4f(P.line.c, f.linkColor[0], f.linkColor[1], f.linkColor[2], f.linkAlpha); load(0, seg, k, [2, 1], 3); gl.drawArrays(gl.TRIANGLES, 0, k / 3); } else c2.stroke();
      }
      if (gl) {
        if (buf.length < n * 8) buf = F(n * 8);
        for (j = k = 0; j < n; j++) { i = f.order ? f.order[j] : j; if (!(f.a[i] > 0)) continue; e = f.bright ? f.bright[i] : 1; buf[k] = f.x[i]; buf[k + 1] = f.y[i]; buf[k + 2] = f.r[i]; buf[k + 3] = f.color[i * 3]; buf[k + 4] = f.color[i * 3 + 1]; buf[k + 5] = f.color[i * 3 + 2]; buf[k + 6] = f.a[i] * (.86 + .14 * e); buf[k + 7] = e; k += 8; }
        gl.useProgram(P.dot.p); gl.uniform2f(P.dot.R, W, H); gl.uniform1f(P.dot.d, d); gl.uniform1f(P.dot.h, f.glow || 0); load(1, buf, k, [3, 4, 1], 8); if (k) gl.drawArrays(gl.POINTS, 0, k / 8);
        if (f.rings && f.rings.length) { gl.useProgram(P.ring.p); gl.uniform2f(P.ring.R, W, H); gl.uniform1f(P.ring.d, d); gl.uniform3f(P.ring.k, f.ringColor[0], f.ringColor[1], f.ringColor[2]); load(2, f.rings, f.rings.length, [3], 3); gl.drawArrays(gl.POINTS, 0, f.rings.length / 3); }
      } else {
        for (j = 0; j < n; j++) { i = f.order ? f.order[j] : j; if (!(f.a[i] > .01)) continue; c2.globalAlpha = f.a[i] * (.86 + .14 * (f.bright ? f.bright[i] : 1)); c2.fillStyle = css([f.color[i * 3], f.color[i * 3 + 1], f.color[i * 3 + 2]]); c2.beginPath(); c2.arc(f.x[i], f.y[i], f.r[i], 0, 7); c2.fill(); }
        c2.globalAlpha = 1; if (f.rings) for (c2.strokeStyle = css(f.ringColor), c2.lineWidth = 2, j = 0; j < f.rings.length; j += 3) { c2.beginPath(); c2.arc(f.rings[j], f.rings[j + 1], f.rings[j + 2], 0, 7); c2.stroke(); }
      }
    }
    return { draw: draw, webgl: !!gl, destroy: function () { if (!gl) return; canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack); var x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } };
  }

  /* ---------- 4. The tour ---------- */
  var NIGHT = { bg: '#0c1220', ink: '#f3efe4', dim: '#a3aec4', warm: '#ffc857', cold: '#7f9fe6', line: '#34405c', button: '#1b2540', dot: '#7f9fe6' };
  var PAPER = { bg: '#f8f5ee', ink: '#1d1f24', dim: '#5b616c', warm: '#c8430f', cold: '#3f6791', line: '#c9c2b3', button: '#ebe5d8', dot: '#3f6791' };
  var WORDS = { back: 'Back', pause: 'Pause', play: 'Play', forward: 'Forward', replay: 'Replay', close: 'Close', about: 'About the data', start: 'Start the tour', part: 'Go to part {n} of {all}' };
  var STYLE = [
    '.sg{overflow:hidden;background:var(--sg-bg);color:var(--sg-ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent;overscroll-behavior:none}',
    '.sg *{box-sizing:border-box}.sg>canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y pinch-zoom}',
    '.sg-head{position:absolute;left:18px;right:18px;top:max(14px,env(safe-area-inset-top));pointer-events:none}',
    '.sg-head h2{font-size:24px;line-height:1.16;margin:0;font-weight:750;letter-spacing:-.01em;min-height:58px;text-wrap:balance}',
    '.sg-head p{font-size:15px;line-height:1.35;margin:7px 0 0;color:var(--sg-dim);min-height:41px}',
    '.sg button{font:600 15px system-ui,sans-serif;color:var(--sg-ink);background:var(--sg-button);border:0;border-radius:12px;min-height:46px;padding:0 14px;cursor:pointer}',
    '.sg button:focus-visible{outline:3px solid var(--sg-warm)}',
    '.sg-bar{position:absolute;left:12px;right:12px;bottom:max(10px,env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}',
    '.sg-bar>button{flex:1 1 0;padding:0 4px}.sg-bar>.sg-info{flex:0 0 46px;min-width:46px;padding:0}.sg-bar>button:disabled{opacity:.35;cursor:default}',
    '.sg-parts{flex:0 0 100%;display:flex;gap:3px}.sg-parts button{flex:1;min-height:26px;padding:0;background:none;border-radius:4px;position:relative}',
    '.sg-parts button::before,.sg-parts b{content:"";position:absolute;left:0;top:10px;height:6px;border-radius:3px;background:var(--sg-button)}.sg-parts button::before{width:100%}.sg-parts b{width:0;background:var(--sg-dim)}',
    '.sg-side .sg-bar{flex-wrap:nowrap}.sg-side .sg-parts{flex:1;order:3}.sg-side .sg-parts button{min-height:46px}.sg-side .sg-parts button::before,.sg-side .sg-parts b{top:20px}.sg-side .sg-bar>button{flex:0 0 92px}.sg-side .sg-bar>.sg-info{flex:0 0 46px;order:4}',
    '.sg-tip{position:absolute;left:14px;right:14px;bottom:92px;background:var(--sg-button);border-radius:14px;padding:12px 14px;display:none;font-size:14px;color:var(--sg-dim)}.sg-tip strong{display:block;font-size:18px;color:var(--sg-ink)}.sg-side .sg-tip{bottom:70px;left:auto;width:43%}',
    '.sg-box{background:var(--sg-bg);color:var(--sg-ink);border:1px solid var(--sg-line);border-radius:16px;max-width:min(440px,calc(100vw - 28px));max-height:92vh;overflow:auto;padding:18px;font-size:15px;line-height:1.45}.sg-box::backdrop{background:#000a}',
    '.sg-box h2{font-size:19px;margin:0 0 8px}.sg-box p{margin:0 0 10px}.sg-box a{color:var(--sg-cold)}.sg-hello button{display:block;width:100%;margin-top:8px}.sg-hello .sg-begin{background:var(--sg-warm);color:var(--sg-bg);font-size:17px;min-height:52px}.sg-hello .sg-note{font-size:13px;color:var(--sg-dim);margin:8px 0 0;text-align:center}',
    '@media(max-height:480px){.sg-head h2{min-height:0;font-size:20px}.sg-head p{min-height:0;font-size:13px;margin-top:3px}.sg-hello{max-width:680px;padding:14px 18px;font-size:14px;line-height:1.35}.sg-hello[open]{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px}.sg-hello>h2,.sg-hello>p{grid-column:1/-1;margin:0}.sg-hello button{margin:0}.sg-hello .sg-note{display:none}}'
  ].join('\n');

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function rgb(c) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c), h; if (typeof c !== 'string') return c;
    if (!m) throw Error('story-glide: colors are #rrggbb, #rgb or a palette name, not "' + c + '"');
    h = m[1]; if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; h = parseInt(h, 16); return [(h >> 16) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
  }
  /* Safe text: "{warm|words}" is bold in a palette color, "{https://..|words}" is a link. Nothing is ever read as HTML. */
  function rich(into, text, palette) {
    var re = /\{([^{}|]+)\|([^{}]*)\}/g, at = 0, m, e; into.textContent = '';
    if (typeof Node !== 'undefined' && text instanceof Node) { into.appendChild(text); return into; }
    text = String(text === undefined || text === null ? '' : text);
    while ((m = re.exec(text))) {
      into.appendChild(document.createTextNode(text.slice(at, m.index))); at = re.lastIndex;
      if (/^https?:\/\//.test(m[1])) { e = el('a', '', m[2]); e.href = m[1]; e.rel = 'noreferrer'; } else { e = el('b', '', m[2]); if (palette[m[1]]) e.style.color = 'var(--sg-' + m[1] + ')'; }
      into.appendChild(e);
    }
    into.appendChild(document.createTextNode(text.slice(at))); return into;
  }

  function create(o) {
    var root = typeof o.root === 'string' ? document.querySelector(o.root) : o.root, N = o.count, SC = o.scenes, mq = function (q) { return typeof matchMedia === 'function' && matchMedia(q).matches; };
    if (!root) throw Error('story-glide: root was not found'); if (!(N > 0)) throw Error('story-glide: count must be the number of dots'); if (!SC || !SC.length) throw Error('story-glide: scenes is empty');
    var paper = o.look === 'paper' || o.look !== 'night' && !mq('(prefers-color-scheme: dark)'), still = o.still === undefined ? mq('(prefers-reduced-motion: reduce)') : !!o.still, say = {}, pal = {}, key;
    for (key in WORDS) say[key] = o.words && o.words[key] || WORDS[key];
    [paper ? PAPER : NIGHT, o.palette && (o.palette.paper || o.palette.night ? o.palette[paper ? 'paper' : 'night'] : o.palette)].forEach(function (p) { for (key in p) pal[key] = p[key]; });

    // the page parts
    if (!document.getElementById('sg-style')) { var st = el('style'); st.id = 'sg-style'; if (o.nonce) st.nonce = o.nonce; st.textContent = STYLE; document.head.appendChild(st); }
    var cs = root.className, box = [], mv = mover(N), off = [];
    root.classList.add('sg'); if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    for (key in pal) root.style.setProperty('--sg-' + key, pal[key]);
    function add(e) { root.appendChild(e); box.push(e); return e; }
    function on(t, type, f, opt) { t.addEventListener(type, f, opt); off.push(function () { t.removeEventListener(type, f, opt); }); }
    var back = add(el('canvas')), main = add(el('canvas')), front = add(el('canvas')), head = add(el('div', 'sg-head')), H2 = head.appendChild(el('h2')), sub = head.appendChild(el('p')), tipBox = add(el('div', 'sg-tip'));
    back.setAttribute('aria-hidden', 'true'); front.setAttribute('aria-hidden', 'true'); main.setAttribute('role', 'img'); main.setAttribute('aria-label', o.label || SC[0].title); H2.setAttribute('aria-live', 'polite'); tipBox.setAttribute('aria-live', 'polite');
    var bar = add(el('div', 'sg-bar')), parts = bar.appendChild(el('div', 'sg-parts')), bInfo = null, bBack, bPlay, bNext;
    function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
    if (o.about) { bInfo = bar.appendChild(btn('sg-info', 'i')); bInfo.setAttribute('aria-label', say.about); }
    bBack = bar.appendChild(btn('sg-back', say.back)); bPlay = bar.appendChild(btn('sg-play', say.pause)); bNext = bar.appendChild(btn('sg-next', say.forward));
    var bx = back.getContext('2d'), tx = front.getContext('2d'), paint = painter(main, { plain: o.webgl === false, restored: function () { wake(); } });

    // what moves
    var S = { links: 0, grow: 1, outline: 0 }, tweens = [], cues = [], words = [], now = 0, scene = -1, sceneAt = 0, playing = false, frozen = false, rest = 0, headAt = null, letters = [], landed = 0, picked = -1, V = null, cur = o.start || SC[0].view, textBusy = false, begun = false, dead = false, drawn = 0;
    for (key in o.state) S[key] = o.state[key];
    var color = F(N * 3), colorFrom = F(N * 3), colorTo = F(N * 3), bright = F(N), brightFrom = F(N), brightTo = F(N), colorAt = 0, colorMs = 0, order = o.order ? Array.prototype.slice.call(o.order) : null, links = o.links ? flat(o.links) : null, rings = F((o.follow || []).length * 3), linkColor = rgb(pick(o.linkColor || 'warm'));
    function flat(a) { if (!Array.isArray(a) || !Array.isArray(a[0])) return a; var r = new Int32Array(a.length * 2); a.forEach(function (p, i) { r[i * 2] = p[0]; r[i * 2 + 1] = p[1]; }); return r; }
    function pick(c) { return typeof c === 'string' && pal[c] || c; }
    var g = { state: S, mover: mv, r: F(N), a: F(N), color: color, bright: bright, order: order, follow: true, palette: pal, paper: paper, still: still, webgl: paint.webgl, root: root, ctx: tx };

    /* Eases a number in g.state to a new value. */
    function ease(k, to, ms, delay, even) {
      for (var i = tweens.length; i--;) if (tweens[i].k === k) tweens.splice(i, 1);
      if (still) S[k] = to; else tweens.push({ k: k, to: to, ms: Math.max(1, ms || 600), at: now + (delay || 0), from: null, even: even }); rest = 0;
    }
    function stopEase(k) { for (var i = tweens.length; i--;) if (tweens[i].k === k) tweens.splice(i, 1); }
    function later(ms, f) { cues.push({ t: now + ms, f: f }); }
    /* Glides every dot to a color. fn(i) gives "#rrggbb" or a palette name. */
    function paintDots(fn, ms) {
      var known = {}, i, c, warm = pal.warm;
      for (i = 0; i < N; i++) { c = pick(fn(i)); if (!known[c]) known[c] = rgb(c); colorTo.set(known[c], i * 3); brightTo[i] = o.glow ? o.glow(i) : c === warm ? 1 : 0; }
      colorFrom.set(color); brightFrom.set(bright); colorAt = now; colorMs = still ? 0 : ms === undefined ? 900 : ms; if (!colorMs) { color.set(colorTo); bright.set(brightTo); } rest = 0;
    }
    function tickColor() { if (!colorMs) return; var u = clamp((now - colorAt) / colorMs, 0, 1), e = u * u * (3 - 2 * u), i; for (i = 0; i < color.length; i++) color[i] = colorFrom[i] + (colorTo[i] - colorFrom[i]) * e; for (i = 0; i < N; i++) bright[i] = brightFrom[i] + (brightTo[i] - brightFrom[i]) * e; if (u >= 1) colorMs = 0; }

    /* Sends the dots to a view. m: ms, group, gap, carry, delay. Its words are written in once the dots have landed. */
    function fold() { for (var i = 0; i < words.length; i++) if (!words[i].out) words[i].out = now; }
    function write(list, at) { fold(); (list || []).forEach(function (l) { words.push({ l: l, at: at, out: 0 }); }); }
    function view(name, m) {
      if (!V[name]) throw Error('story-glide: no view named "' + name + '"'); m = m || {};
      function run() { cur = name; var d = mv.go(V[name], now, m); if (still) mv.finish(); write(V[name].labels, still ? now : now + d - 150); rest = 0; }
      fold(); if (m.delay && !still) later(m.delay, run); else run();
    }
    /* The calm route between two unlike views: back through the familiar one (o.home) first. Views marked home:true are already there. */
    function home(f, m) { if (!o.home || cur === o.home || V[cur].home) { f(); return false; } view(o.home, m || { ms: 1500 }); later(((m && m.ms) || 1500) + 250, f); return true; }

    function title(c) { return typeof c.title === 'function' ? c.title(g) : c.title; }
    function setHead(c) {
      var t = title(c); H2.textContent = ''; H2.setAttribute('aria-label', t); letters = [];
      t.split(' ').forEach(function (w) { var s = el('span'), i, l; s.style.whiteSpace = 'nowrap'; s.setAttribute('aria-hidden', 'true'); for (i = 0; i < w.length; i++) { l = el('span', '', w[i]); s.appendChild(l); letters.push(l); } H2.appendChild(s); H2.appendChild(document.createTextNode(' ')); });
      rich(sub, typeof c.text === 'function' ? c.text(g) : c.text, pal); headAt = now; tickHead();
    }
    function tickHead() { if (headAt === null) return; var f = still ? 99 : (now - headAt) / 650, i; for (i = 0; i < letters.length; i++) letters[i].style.opacity = clamp((f - i / letters.length) / .3, 0, 1); sub.style.opacity = clamp(f * 1.2 - .5, 0, 1); if (f > 1.5) headAt = null; }
    function tallest() { var m = 0; SC.forEach(function (c) { H2.textContent = title(c); rich(sub, typeof c.text === 'function' ? c.text(g) : c.text, pal); m = Math.max(m, head.getBoundingClientRect().bottom); }); return m - root.getBoundingClientRect().top; }

    function go(k) {
      var c, move; if (dead) return; scene = clamp(k, 0, SC.length - 1); c = SC[scene]; rest = 0; cues = []; tip(-1); sceneAt = now; setHead(c);
      if (c.view) {
        move = function () { if (c.color) paintDots(c.color, c.colorMs); if (links) { ease('links', c.links ? 1 : 0, 500); if (c.links) { if (!still) S.grow = 0; ease('grow', 1, 1300); } } ease('outline', c.outline === undefined ? (c.view === o.home || V[c.view].home ? 1 : 0) : +c.outline, 700); view(c.view, c.move); };
        if (c.home) { if (links) ease('links', 0, 300); home(move); } else move();
      }
      if (c.enter) c.enter(g, scene);
      frozen = false; bBack.disabled = !scene; bNext.disabled = scene === SC.length - 1; setPlay(playing);
      for (var i = 0; i < parts.children.length; i++) parts.children[i].firstChild.style.width = i < scene ? '100%' : '0';
      if (o.onScene) o.onScene(scene, g); wake();
    }
    function jump(k) { if (k >= 0 && k < SC.length && k !== scene) go(k); }
    /* Pause stops the clock, so everything holds still. Back and Forward run it again for the new scene, which then waits if the tour is paused. */
    function setPlay(p) { var end = scene === SC.length - 1, was = playing; playing = p; if (p || end) frozen = false; else if (was) frozen = true; bPlay.textContent = end ? say.replay : p ? say.pause : say.play; wake(); }

    function names() {
      if (mv.busy || !g.follow) landed = now; if (!g.follow || mv.busy) return;
      (o.follow || []).forEach(function (w, k) {
        var t = w.name, i = w.item, x = mv.x[i], y = mv.y[i], R = Math.max(g.r[i] + 3, 6), f = still ? 1 : (now - landed) / 420, W, at, c; if (!t || !(g.a[i] > .01)) return;
        tx.font = '700 14' + FONT; W = tx.measureText(t).width; at = w.place ? w.place(cur, x, y, R, W, k) : null; if (at === false) return; if (f < 1) textBusy = true;
        at = at || [clamp(x - W / 2, 6, g.width - 6 - W), y - R - 6 < g.top + 12 ? y + R + 16 : y - R - 6]; c = t.slice(0, Math.ceil(Math.min(1, f) * t.length));
        tx.globalAlpha = 1; tx.lineJoin = 'round'; tx.strokeStyle = pal.bg; tx.lineWidth = 5; tx.strokeText(c, at[0], at[1]); tx.fillStyle = pal.ink; tx.fillText(c, at[0], at[1]);
      });
    }
    /* Words are written in from left to right, and folded away the same way. */
    function drawWords() {
      tx.setTransform(g.scale, 0, 0, g.scale, 0, 0); tx.clearRect(0, 0, g.width, g.height); textBusy = false; words = words.filter(function (w) { return !w.out || !still && now < w.out + 260; });
      words.forEach(function (w) {
        var l = w.l, t = String(l.text), life = now - w.at, full, x, f, q, k, a, fold_; if (life < 0) { textBusy = true; return; }
        tx.font = (l.bold ? '700 ' : '500 ') + (l.size || 13) + FONT; tx.fillStyle = pick(l.color || 'ink'); full = tx.measureText(t).width;
        x = clamp(l.align === 'center' ? l.x - full / 2 : l.align === 'right' ? l.x - full : l.x, 4, Math.max(4, g.width - 4 - full)); f = still ? 9 : life / Math.min(620, 140 + t.length * 16); fold_ = w.out ? 1 - (now - w.out) / 260 : 1;
        if (f >= 1.35 && fold_ >= 1) { tx.globalAlpha = 1; tx.fillText(t, x, l.y); return; } textBusy = true;
        for (k = 0; k < t.length; k++) { q = k / t.length; a = clamp((f - q) / .35, 0, 1) * clamp((fold_ * 1.4 - q) / .4, 0, 1); if (a > 0) { tx.globalAlpha = a; tx.fillText(t[k], x + tx.measureText(t.slice(0, k)).width, l.y); } }
      }); tx.globalAlpha = 1;
    }
    function step(t) {
      var i, w, u, c, part; if (dead || !V) return; if (!playing) sceneAt += t - now; now = t; g.now = t;
      for (i = 0; i < cues.length; i++) if (now >= cues[i].t) { c = cues.splice(i--, 1)[0]; c.f(g); }
      for (i = tweens.length; i--;) { w = tweens[i]; if (now < w.at) continue; if (w.from === null) w.from = S[w.k]; u = Math.min(1, (now - w.at) / w.ms); S[w.k] = w.from + (w.to - w.from) * (w.even ? u : u * u * (3 - 2 * u)); if (u >= 1) tweens.splice(i, 1); }
      if ((tweens.length || mv.busy || cues.length || textBusy || colorMs || headAt !== null) && !frozen) rest = 0;
      if (rest < 3) {
        rest++; drawn++; mv.tick(now); tickColor(); g.r.set(mv.r); g.a.set(mv.a); if (o.frame) o.frame(g);
        back.style.opacity = o.outline ? S.outline : 1; w = o.follow || []; for (i = 0; i < w.length; i++) { c = w[i].item; rings[i * 3] = mv.x[c]; rings[i * 3 + 1] = mv.y[c]; rings[i * 3 + 2] = Math.max(g.r[c] + 3, 6); if (!(g.a[c] > .01)) rings[i * 3 + 2] = -9; }
        paint.draw({ width: g.width, height: g.height, scale: g.scale, x: mv.x, y: mv.y, r: g.r, a: g.a, color: color, bright: bright, glow: paper ? 0 : 1, order: g.order, links: links, grow: S.grow, linkColor: linkColor, linkAlpha: S.links * (paper ? .5 : .42), rings: g.follow && w.length ? rings : null, ringColor: rgb(pal.ink) });
        drawWords(); if (picked >= 0) { tx.strokeStyle = pal.ink; tx.lineWidth = 2.5; tx.beginPath(); tx.arc(mv.x[picked], mv.y[picked], g.r[picked] + 6, 0, 7); tx.stroke(); }
        if (o.over) o.over(tx, g); names(); tx.globalAlpha = 1; tickHead();
      }
      if (scene < 0) return; u = SC[scene].ms || 8000; part = parts.children[scene]; if (part) part.firstChild.style.width = Math.min(100, (now - sceneAt) / u * 100) + '%';
      if (playing && now - sceneAt > u) { if (scene < SC.length - 1) go(scene + 1); else { setPlay(false); if (o.onEnd) o.onEnd(g); } }
    }
    function tip(i) {
      picked = i; rest = 0; if (i < 0) { tipBox.style.display = 'none'; return; } var r = o.pick(i, g); tipBox.textContent = ''; if (!r) { picked = -1; tipBox.style.display = 'none'; return; }
      if (r instanceof Node) tipBox.appendChild(r); else { tipBox.appendChild(el('strong', '', r.title)); tipBox.appendChild(rich(el('div'), r.text, pal)); } tipBox.style.display = 'block'; wake();
    }
    function resize() {
      var b = root.getBoundingClientRect(), W = b.width, H = b.height, d = Math.min(3, window.devicePixelRatio || 1), side = W > H * 1.15 && W > 560; if (!W || !H) return;
      g.width = W; g.height = H; g.scale = d; g.side = side; root.classList.toggle('sg-side', side);
      [back, main, front].forEach(function (c) { c.width = Math.round(W * d); c.height = Math.round(H * d); });
      g.top = tallest() + 8; g.bottom = H - (side ? 68 : 88); g.left = 14; g.inner = W - 28; if (scene >= 0) { setHead(SC[scene]); if (headAt !== null) headAt = now - 9999; tickHead(); }
      V = o.layout(g); g.views = V; if (!V[cur]) throw Error('story-glide: layout() did not return the view "' + cur + '"');
      bx.setTransform(d, 0, 0, d, 0, 0); bx.clearRect(0, 0, W, H); if (o.outline) o.outline(bx, g);
      mv.set(V[cur]); if (scene >= 0) { words = []; write(V[cur].labels, now - 9999); } rest = 0; wake();
    }

    // the clock: real time, minus every pause. It sleeps when nothing changes.
    var raf = 0, last = 0, clock = 0, ticking = false;
    function idle() { return !playing && rest >= 3; }
    function frame(t) { raf = 0; if (dead) return; if (last && !frozen) clock += Math.min(250, t - last); last = t; ticking = true; step(clock); ticking = false; if (raf) return; if (idle()) last = 0; else raf = requestAnimationFrame(frame); }   // a scene change inside step() may already have asked
    function wake() { rest = 0; if (o.clock !== 'hand' && begun && !raf && !dead) { if (!ticking) last = 0; raf = requestAnimationFrame(frame); } }

    // buttons, keys, swipes, taps
    function toggle() { if (scene === SC.length - 1) { playing = true; go(0); } else setPlay(!playing); }
    on(bNext, 'click', function () { jump(scene + 1); }); on(bBack, 'click', function () { jump(scene - 1); }); on(bPlay, 'click', toggle);
    SC.forEach(function (c, k) { var b = btn(''); b.setAttribute('aria-label', say.part.replace('{n}', k + 1).replace('{all}', SC.length)); b.appendChild(el('b')); b.onclick = function () { go(k); }; parts.appendChild(b); });
    if (o.keys !== false) on(window, 'keydown', function (e) {
      var t = e.target; if (!begun || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'ArrowRight') jump(scene + 1); else if (e.key === 'ArrowLeft') jump(scene - 1); else if (e.key === ' ' && !/^(BUTTON|A)$/.test(t && t.tagName)) toggle(); else return; e.preventDefault();
    });
    var sx = 0, sy = 0, sAt = 0, held = null, hx = 0, hy = 0;
    on(front, 'touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; sAt = e.touches.length === 1 ? e.timeStamp : 0; }, { passive: true });
    on(front, 'touchend', function (e) { var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; if (sAt && e.timeStamp - sAt < 1500 && Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) jump(scene + (dx < 0 ? 1 : -1)); }, { passive: true });
    // a finger lifting off a button counts at once: browsers can drop the click that follows a swipe
    on(bar, 'touchstart', function (e) { held = e.touches.length === 1 ? e.target.closest('button') : null; hx = e.touches[0].clientX; hy = e.touches[0].clientY; }, { passive: true });
    on(bar, 'touchend', function (e) { var t = e.changedTouches[0], b = held; held = null; if (b && !b.disabled && e.cancelable && Math.abs(t.clientX - hx) + Math.abs(t.clientY - hy) < 20) { e.preventDefault(); b.click(); } }, { passive: false });
    if (o.pick) on(front, 'click', function (e) { var b = front.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, best = -1, d = 22 * 22, i, z; if (g.noPick) return; for (i = 0; i < N; i++) { z = (mv.x[i] - x) * (mv.x[i] - x) + (mv.y[i] - y) * (mv.y[i] - y); if (z < d && g.a[i] > .01) { d = z; best = i; } } setPlay(false); tip(best); });
    if (typeof ResizeObserver === 'function') { var ro = new ResizeObserver(function () { var b = root.getBoundingClientRect(); if (b.width !== g.width || b.height !== g.height) resize(); }); ro.observe(root); off.push(function () { ro.disconnect(); }); }
    on(window, 'resize', function () { if ((window.devicePixelRatio || 1) !== g.scale || root.getBoundingClientRect().width !== g.width || root.getBoundingClientRect().height !== g.height) resize(); });

    g.go = go; g.play = function () { if (!begun) begin(0); else setPlay(true); }; g.pause = function () { setPlay(false); }; g.begin = begin; g.view = view; g.home = home; g.ease = ease; g.stopEase = stopEase; g.later = later; g.paintDots = paintDots; g.write = write; g.tip = tip; g.step = step; g.resize = resize; g.wake = wake;
    g.info = function () { return { scene: scene, view: cur, playing: playing, paused: frozen, drawn: drawn, asleep: !raf, moving: mv.busy }; };
    g.destroy = function () { dead = true; cancelAnimationFrame(raf); off.forEach(function (f) { f(); }); paint.destroy(); box.forEach(function (e) { e.remove(); }); root.className = cs; };

    // the start screen and the about box
    var hello = null;
    function fill(d, h, lines) { if (h) d.appendChild(el('h2', '', h)); (Array.isArray(lines) ? lines : lines ? [lines] : []).forEach(function (l) { d.appendChild(typeof Node !== 'undefined' && l instanceof Node ? l : rich(el('p'), l, pal)); }); }
    if (o.about) { var about = add(el('dialog', 'sg-box sg-about')), was = false, shut = btn('', say.close); fill(about, o.about.title || say.about, o.about.lines); about.appendChild(shut); shut.onclick = function () { about.close(); }; bInfo.onclick = function () { was = playing; setPlay(false); about.showModal(); }; about.onclose = function () { if (was) setPlay(true); }; }
    function begin(k) { if (begun) return; begun = true; if (hello && hello.open) hello.close(); playing = true; go(k || 0); }
    now = 0; resize(); if (SC[0].color) { paintDots(SC[0].color, 0); } else paintDots(function () { return 'dot'; }, 0);
    H2.textContent = title(SC[0]); rich(sub, typeof SC[0].text === 'function' ? SC[0].text(g) : SC[0].text, pal); bBack.disabled = true;
    if (o.hello !== false) {
      var hi = o.hello || {}; hello = add(el('dialog', 'sg-box sg-hello')); fill(hello, hi.title || o.label || title(SC[0]), hi.lines);
      var b1 = hello.appendChild(btn('sg-begin', hi.start || say.start)); b1.onclick = function () { begin(0); }; if (hi.skip) { var b2 = hello.appendChild(btn('sg-skip', hi.skip)); b2.onclick = function () { begin(SC.length - 1); }; } if (hi.note) hello.appendChild(el('p', 'sg-note', hi.note));
      // closed with Escape or the phone's Back button: the next tap anywhere starts the tour
      hello.addEventListener('close', function () { if (!begun) root.addEventListener('click', function (e) { if (!begun) { e.stopPropagation(); begin(0); } }, { capture: true, once: true }); });
    }
    step(0);
    if (hello && o.clock !== 'hand') hello.showModal(); else begin(0);

    return g;
  }

  return { version: '0.1.0', create: create, mover: mover, painter: painter, stacks: stacks, boxes: boxes };
});
