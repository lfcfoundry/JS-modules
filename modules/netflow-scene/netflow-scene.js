/*!
 * netflow-scene.js: turns a Netflow Map layout into plain drawing lists (dots, links, labels, ribbons, shapes) that Canvas 2D, WebGL2, WebGPU or SVG can draw the same way. No page, no DOM, no dependencies.
 * Big flat maps keep their links in typed lists and reuse each link's look between pictures, so rebuilding after a move is faster with the same pixels.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 1.15.0 (API 1)
 *
 *   var L = NetflowEngine.build(graph, { view: 'network' });          // netflow-engine 2.2.2 or newer
 *   var S = NetflowScene.make(L, { theme: 'light', colorBy: 'group' }); // S.dots, S.curves, S.labels ...
 *   svgText = NetflowScene.toSvg(S, 'My map');
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NetflowScene = factory();
}(typeof self !== 'undefined' ? self : this, function () {
/*
 * Netflow Map scene: turns an engine layout into plain drawing lists that every drawing backend (Canvas2D, WebGL2, WebGPU)
 * and the SVG export read the same way. No DOM. Copyright (c) 2026 LFC Foundry. MIT License.
 *
 * World units are the engine's. Colors are [r, g, b, a] with 0..1 numbers.
 * scene = { x0, y0, w, h, rects, dots, curves, ribbons, polys, icons, labels, nodes, legend, grid }
 *
 * Options (all optional) the page can pass to make(L, o):
 *   theme, colorBy, palette, ramp, groupColors {group: '#hex'}, groupOrder (all the data's groups, sorted, so hiding some does not recolor the rest), story (bool),
 *   families (opt-in: true, or the text that ends a family name, default ':' or '/'; groups that share the part before it, like 'EU: France' and 'EU: Spain', share one hue in steps),
 *   nodeStyle(n) -> { fill, stroke, sw, shape, scale, opacity, icon, image, iconMode, hide, labelShow, labelColor, labelSize, labelBold, labelText }
 *   linkStyle(e) -> { color, w, wmul, opacity, dash, hide, arrow, label, bend }
 *   labelFn(n) -> text,  linkLabelFn(e) -> text,  chName(channel) -> words
 *   lab { items: {show, scale, color, fixed, topN}, links: {show, scale}, groups: {show} }
 *   widthScale 'sqrt' | 'linear' | 'log', widthMul, hulls (bool), cam {yaw, pitch, persp}, lens {x, y, r, d}, curve (0..1 bend for network links)
 */
var NFMScene = (function () {
  'use strict';
  var HEAD = 9;
  var engineTried = false, engineMod = null;
  function engineFile() { if (!engineTried) { engineTried = true; try { if (typeof require === 'function') engineMod = require('../netflow-engine/netflow-engine.js'); } catch (e) { engineMod = null; } } return engineMod; }
  var PICTURE_PAD = 30;   /* empty space kept around the picture */

  /* ---------------------------------------------------------------- colors */
  function hex(h, a) {
    h = String(h || '#888888').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (r !== r || g !== g || b !== b) { r = g = b = 136; }
    return [r / 255, g / 255, b / 255, a === undefined ? 1 : a];
  }
  function toHex(c) { var f = function (v) { var s = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16); return s.length < 2 ? '0' + s : s; }; return '#' + f(c[0]) + f(c[1]) + f(c[2]); }
  /** families: groups whose names share the part before ':' or '/' (or before o.families when it is text) share one color of the list, in steps from the color toward the text color (marks only get stronger on the background). gs: the groups in color order. Returns Map group -> color, or null when families is off. */
  /* one color made lighter (d > 0) or darker (d < 0) in HSL lightness, hue and saturation kept, so a family reads as one hue */
  function shade(c, d) {
    var r = c[0], g = c[1], b = c[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, q, p;
    if (mx !== mn) { var e = mx - mn; s = l > 0.5 ? e / (2 - mx - mn) : e / (mx + mn); h = mx === r ? (g - b) / e + (g < b ? 6 : 0) : mx === g ? (b - r) / e + 2 : (r - g) / e + 4; h /= 6; }
    l = Math.max(0.05, Math.min(0.95, l + d)); s = Math.min(1, s * (1 + 2 * Math.abs(d)));   /* a little more color in the darker steps, so they do not turn gray */
    var f = function (t) { t = t < 0 ? t + 1 : t > 1 ? t - 1 : t; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    if (!s) return [l, l, l, c[3]];
    q = l < 0.5 ? l * (1 + s) : l + s - l * s; p = 2 * l - q;
    return [f(h + 1 / 3), f(h), f(h - 1 / 3), c[3]];
  }
  function lumOf(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function familyColors(gs, T, fam) {
    if (!fam) return null;
    var key = function (g) { g = String(g); var i = typeof fam === 'string' ? g.indexOf(fam) : g.search(/[:\/]/); return i > 0 ? g.slice(0, i).trim() : g; };
    var order = [], mem = new Map(), out = new Map();
    gs.forEach(function (g) { var k = key(g); if (!mem.has(k)) { mem.set(k, []); order.push(k); } mem.get(k).push(g); });
    order.forEach(function (k, fi) {
      var base = T.groups[fi % T.groups.length], list = mem.get(k);
      list.forEach(function (g, j) { out.set(g, list.length === 1 ? base : shade(base, (lumOf(T.bg) > 0.5 ? -0.24 : 0.2) * j / (list.length - 1))); });
    });
    return out;
  }
  function mix(a, b, t) { t = Math.max(0, Math.min(1, t)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; }
  function alpha(c, a) { return [c[0], c[1], c[2], a]; }
  function css(c) { return 'rgba(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ',' + (+c[3].toFixed(3)) + ')'; }
  var THEMES = {
    light: { bg: '#f6f5f1', box: '#ffffff', boxLine: '#aeb4c2', fg: '#1d2330', muted: '#7b8294', line: '#6f778a', good: '#2c9a69', bad: '#d1495b', neutral: '#8590a8', accent: '#2563d6', gold: '#d99a00', lane0: '#ecebe5', lane1: '#f6f5f1',
      groups: ['#b07aa1', '#edc948', '#8868ac', '#ff9da7', '#59a14f', '#936e59', '#5fa2ce', '#c84d4f', '#86bc86', '#4e79a7', '#76b7b2', '#f28e2b'] },   /* red, brown and purple a shade darker so names on them read at 4.5:1 (owner's card, 11.01); ordered so no two neighbors and none of the first six look alike to red-green color-blind eyes (owner's card, 11.05) */
    dark: { bg: '#14171f', box: '#222735', boxLine: '#4a5266', fg: '#e8ebf2', muted: '#8d95a8', line: '#8a93a8', good: '#4cc38a', bad: '#f06a7b', neutral: '#8f9ab3', accent: '#6ea0ff', gold: '#f2b632', lane0: '#1b1f2a', lane1: '#14171f',
      groups: ['#c797bb', '#f0d36a', '#a58bcc', '#ffb3bb', '#74c06b', '#b8917a', '#7bbbe6', '#f0787a', '#a3d6a3', '#6a9fd1', '#8bd0cb', '#f6a04d'] }   /* the same hue order as the light set */
  };
  /** Color sets the person can choose between for groups and categories. */
  var PALETTES = {
    standard: null,
    colorblind: ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#56B4E9', '#CC79A7', '#F0E442', '#999999', '#332288', '#88CCEE', '#117733', '#AA4499'],
    vivid: ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#9a6324', '#469990', '#800000', '#808000'],
    soft: ['#a6cee3', '#b2df8a', '#fb9a99', '#fdbf6f', '#cab2d6', '#ffff99', '#8dd3c7', '#fccde5', '#bebada', '#80b1d3', '#d9d9d9', '#bc80bd'],
    earth: ['#6b705c', '#a5a58d', '#b7b7a4', '#cb997e', '#ddbea9', '#ffe8d6', '#3f4238', '#8f5d43', '#c9ada7', '#9a8c98', '#4a4e69', '#22223b'],
    mono: ['#2b3a55', '#4d5f82', '#6f82a8', '#92a3c7', '#b5c3e0', '#d4dcee', '#1b2438', '#3a4a6b', '#5c6e94', '#7f90b5', '#a3b3d3', '#c6d1e6']
  };
  var RAMPS = {
    warm: ['#fbe9a8', '#f4a259', '#d1495b', '#5b1a3a'], cool: ['#eaf3fb', '#8fb8de', '#3b7bbf', '#14406e'], green: ['#f0f7e6', '#a8d08d', '#4a9d5b', '#14532d'],
    viridis: ['#fde725', '#5ec962', '#21918c', '#3b528b', '#440154'], plasma: ['#f0f921', '#f89540', '#cc4778', '#7e03a8', '#0d0887'],
    diverging: ['#2c7bb6', '#abd9e9', '#f7f7f7', '#fdae61', '#d7191c'], gray: ['#f2f2f2', '#bdbdbd', '#737373', '#252525']
  };
  var RAMP_NAMES = { warm: 'Warm', cool: 'Cool', green: 'Green', viridis: 'Viridis', plasma: 'Plasma', diverging: 'Blue to red', gray: 'Gray' };
  function rampAt(name, t) {
    var stops = (RAMPS[name] || RAMPS.warm).map(function (h) { return hex(h); });
    t = Math.max(0, Math.min(1, t === t ? t : 0));
    var x = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
    return mix(stops[i], stops[i + 1], x - i);
  }
  function palette(name, pal) {
    var T = THEMES[name] || THEMES.light, P = { name: name };
    Object.keys(T).forEach(function (k) { if (k !== 'groups') P[k] = hex(T[k]); });
    var list = pal && PALETTES[pal] ? PALETTES[pal] : T.groups;
    P.hex = T; P.groups = list.map(function (g) { return hex(g); }); P.std = list === T.groups;
    return P;
  }
  /* exactly three groups on the built-in set: mauve, light green and orange (places 0, 8 and 11), the three most apart for every kind of color vision
     (worst color-vision gap 32.1 light, 28.1 dark, against 18.8 and 17.4 for the first three; owner's card, 11.08); the rest keep their order after them */
  var THREE = [0, 8, 11];
  function threeGroups(groups) { return THREE.map(function (i) { return groups[i]; }).concat(groups.filter(function (g, i) { return THREE.indexOf(i) < 0; })); }

  /* ---------------------------------------------------------------- icons: small outline pictures in a 24 x 24 box */
  var ICONS = {
    person: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 3-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2.2.7 3.5 2.6 3.5 5',
    building: 'M5 21V4h9v17M14 9h5v12M2 21h20M8 8h3M8 12h3M8 16h3',
    house: 'M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6',
    factory: 'M2 21V10l6 4V10l6 4V6h4v15zM2 21h20',
    database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01',
    cloud: 'M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5 4 4 0 0 1 17.5 18z',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1.2-2-3.4-2.2.8-1.8-1L14.6 4h-4l-.4 3.2-1.8 1-2.2-.8-2 3.4L5 12l-2 1.2 2 3.4 2.2-.8 1.8 1 .4 3.2h4l.4-3.2 1.8-1 2.2.8 2-3.4z',
    document: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
    flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
    star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.2 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
    heart: 'M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.3 12 20 12 20z',
    cart: 'M3 4h2l2.4 11h11l2-8H6M9 20h.01M17 20h.01',
    truck: 'M2 6h12v10H2zM14 9h4l3 3v4h-7M6 19h.01M17 19h.01',
    money: 'M12 2v20M17 6.5c-1-1.5-3-2-5-2-2.5 0-4 1.2-4 3s1.5 2.4 4 3 4 1.2 4 3-1.5 3-4 3c-2.2 0-4-.6-5-2',
    chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
    box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
    book: 'M4 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H4zM20 4h-6M20 4v15h-6',
    key: 'M8 14a4 4 0 1 1 3.9-5H21v3h-3v3h-3v-3h-3.1A4 4 0 0 1 8 14z',
    skull: 'M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14zM9 12h.01M15 12h.01M11 16h2',
    door: 'M6 21V3h12v18M3 21h18M14 12h.01'
  };
  var SHAPE_KIND = { square: 0, rounded: 0, dot: 1, circle: 1, diamond: 2, hexagon: 3, triangle: 4 };
  var SHAPE_NAMES = { dot: 'Circle', square: 'Square', rounded: 'Rounded box', diamond: 'Diamond', hexagon: 'Hexagon', triangle: 'Triangle' };
  /** Points (flat) of a diamond, hexagon or triangle inside a circle of radius r. */
  function shapePts(kind, cx, cy, r) {
    if (kind === 2) return [cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy];
    if (kind === 3) { var p = []; for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; p.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); } return p; }
    if (kind === 4) return [cx, cy - r, cx + r * 0.866, cy + r * 0.5, cx - r * 0.866, cy + r * 0.5];
    return [];
  }

  /* ---------------------------------------------------------------- small helpers */
  function wrap(text, maxChars, maxLines) {
    text = String(text || '');
    if (text.length <= maxChars) return [text];
    var words = text.split(/\s+/), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      while (w.length > maxChars) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, maxChars - 1) + '\u2026'); w = ''; if (lines.length >= maxLines) break; }
      if (!w) continue;
      if ((cur + ' ' + w).trim().length <= maxChars) cur = (cur + ' ' + w).trim();
      else { lines.push(cur); cur = w; }
      if (lines.length >= maxLines) break;
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length > maxLines) lines.length = maxLines;
    var joined = lines.join(' ');
    if (joined.length < text.length - 1 && lines.length) { var l = lines[lines.length - 1]; if (l.slice(-1) !== '\u2026') lines[lines.length - 1] = (l.length >= maxChars ? l.slice(0, maxChars - 1) : l) + '\u2026'; }
    return lines;
  }
  function bez(P, t) { /* point on a flat control list at t in 0..1 (start, then c1 c2 p per segment) */
    var segs = (P.length - 2) / 6, s = Math.min(segs - 1, Math.floor(t * segs)), u = t * segs - s, o = s * 6;
    var x0 = P[o], y0 = P[o + 1], x1 = P[o + 2], y1 = P[o + 3], x2 = P[o + 4], y2 = P[o + 5], x3 = P[o + 6], y3 = P[o + 7], m = 1 - u;
    return [m * m * m * x0 + 3 * m * m * u * x1 + 3 * m * u * u * x2 + u * u * u * x3, m * m * m * y0 + 3 * m * m * u * y1 + 3 * m * u * u * y2 + u * u * u * y3];
  }
  function fmtNum(v) {
    if (typeof NFMColumns !== 'undefined') return NFMColumns.fmt(v);
    var NE = typeof NetflowEngine !== 'undefined' ? NetflowEngine : engineFile();
    if (NE && NE.columns && NE.columns.fmt) return NE.columns.fmt(v);
    return String(Math.round(v * 100) / 100);
  }
  function clip(s, n) { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
  function hull(pts) { /* convex hull of flat [x, y, ...] (monotone chain) */
    var p = []; for (var i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
    if (p.length < 3) return pts.slice();
    p.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }, lo = [], up = [];
    p.forEach(function (q) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); });
    for (var j = p.length - 1; j >= 0; j--) { var q2 = p[j]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q2) <= 0) up.pop(); up.push(q2); }
    lo.pop(); up.pop();
    var h = lo.concat(up), out = []; h.forEach(function (q3) { out.push(q3[0], q3[1]); });
    return out;
  }

  /* ---------------------------------------------------------------- the scene */
  /* ---------------------------------------------------------------- scene links kept packed while nobody reads them
   * A big network is hundreds of thousands of link objects (about 340 bytes each). Once the picture is up and nothing has read S.curves for a while, S.autoPack() copies every plain link into typed arrays (about 93 bytes each) and lets the objects go;
   * the next S.curves read makes the objects again (everything at once, so writers such as style() still see ordinary objects), S.curveAt(i) makes one without waking the rest and S.eachCurve(fn) streams them without keeping any.
   * Only links with the usual 13 fields and nothing else are packed (anything unusual, such as a selected link painted in the accent color, stops the pack and the objects stay). All numbers are kept as 32-bit floats, which is what the card gets anyway. */
  var PLAIN_KEYS = { P: 1, w: 1, color: 1, arrow: 1, line: 1, tip: 1, edge: 1, from: 1, to: 1, dash: 1, base: 1, a: 1, bb: 1 }, PACK_SLICE = 20000;
  function plainLink(c) {
    var k, p = c.P, q = c.color, b = c.bb, bs = c.base;
    for (k in c) if (!PLAIN_KEYS[k]) return false;
    if (!p || p.length !== 8 || !q || q.length !== 4 || (c.tip !== undefined && (!c.tip || c.tip.length !== 2)) || (b !== undefined && (!b || b.length !== 4))) return false;
    if (typeof c.w !== 'number' || typeof c.edge !== 'number' || typeof c.dash !== 'number' || (c.a !== undefined && typeof c.a !== 'number') || typeof c.arrow !== 'boolean' || typeof c.line !== 'boolean' || typeof c.from !== 'string' || typeof c.to !== 'string') return false;
    if (bs !== undefined) { if (!bs || typeof bs.w !== 'number' || bs.color !== q) return false; for (k in bs) if (k !== 'w' && k !== 'color') return false; }
    return true;
  }
  /* a big flat map built straight into the packed lists, no object per link (ids = the name of each item in L.nodes order): the view fills it in, curveStore takes it over as S.flatPending */
  function flatWriter(M, nodeIds) { return { M: M, n: 0, ids: nodeIds, P: new Float32Array(M * 8), BB: new Float32Array(0), COL: new Float32Array(M * 4), W: new Float32Array(M), BW: new Float32Array(M), DASH: new Float32Array(M), A: new Float32Array(M), EDGE: new Int32Array(M), FR: new Int32Array(M), TO: new Int32Array(M), FL: new Uint8Array(M), TIP: new Float32Array(M * 2) }; }
  function flatArrow(F, i, tx, ty) { F.FL[i] |= 1 | 32; F.TIP[i * 2] = tx; F.TIP[i * 2 + 1] = ty; }
  function curveStore(S, L) {
    var objs = S.curves, pk = null, touch = 0, touchedAt = 0, timer = 0, job = null, auto = null, refused = -1, ids = null, idList = null;
    function makeOne(i) {
      var q = i * 4, o = i * 8, f = pk.FL[i], P = pk.P, col = [pk.COL[q], pk.COL[q + 1], pk.COL[q + 2], pk.COL[q + 3]], c = { P: [P[o], P[o + 1], P[o + 2], P[o + 3], P[o + 4], P[o + 5], P[o + 6], P[o + 7]], w: pk.W[i], color: col, arrow: !!(f & 1), line: !!(f & 2), tip: undefined, edge: pk.EDGE[i], from: pk.ids[pk.FR[i]], to: pk.ids[pk.TO[i]], dash: pk.DASH[i] };
      if (f & 4) c.base = { w: pk.BW[i], color: col };
      if (!(f & 8)) c.a = pk.A[i];
      if (!(f & 16)) c.bb = [pk.BB[q], pk.BB[q + 1], pk.BB[q + 2], pk.BB[q + 3]];
      if (f & 32) c.tip = [pk.TIP[i * 2], pk.TIP[i * 2 + 1]];
      return c;
    }
    function unpack() { var n = pk.M, out = new Array(n), i; for (i = 0; i < n; i++) out[i] = makeOne(i); objs = out; pk = null; }
    function start() {
      var M = objs.length, byId = new Map(), i; idList = []; (L && L.nodes || []).forEach(function (n, k) { byId.set(n.id, k); idList.push(n.id); }); ids = byId;
      job = { at: touch, i: 0, M: M, ids: idList, P: new Float32Array(M * 8), BB: new Float32Array(M * 4), COL: new Float32Array(M * 4), W: new Float32Array(M), BW: new Float32Array(M), DASH: new Float32Array(M), A: new Float32Array(M), EDGE: new Int32Array(M), FR: new Int32Array(M), TO: new Int32Array(M), FL: new Uint8Array(M), TIP: new Float32Array(M * 2) };
    }
    /* copies the next slice; true when the whole list is packed and the objects are let go, false when it must stop (touch tells it was read, or a link is not plain) */
    function step(max) {
      var j = job, end = Math.min(j.M, j.i + max), i, c, p, q, o, b, f, bs, fr, to;
      for (i = j.i; i < end; i++) {
        c = objs[i]; if (!plainLink(c)) return null;
        p = c.P; o = i * 8; j.P[o] = p[0]; j.P[o + 1] = p[1]; j.P[o + 2] = p[2]; j.P[o + 3] = p[3]; j.P[o + 4] = p[4]; j.P[o + 5] = p[5]; j.P[o + 6] = p[6]; j.P[o + 7] = p[7];
        q = i * 4; b = c.bb; f = (c.arrow ? 1 : 0) | (c.line ? 2 : 0) | (c.base ? 4 : 0) | (c.a === undefined ? 8 : 0) | (b === undefined ? 16 : 0) | (c.tip !== undefined ? 32 : 0);
        if (c.tip !== undefined) { j.TIP[i * 2] = c.tip[0]; j.TIP[i * 2 + 1] = c.tip[1]; }
        if (b !== undefined) { j.BB[q] = b[0]; j.BB[q + 1] = b[1]; j.BB[q + 2] = b[2]; j.BB[q + 3] = b[3]; }   /* a link without a box gets none back; the renderer makes it */
        j.COL[q] = c.color[0]; j.COL[q + 1] = c.color[1]; j.COL[q + 2] = c.color[2]; j.COL[q + 3] = c.color[3];
        bs = c.base; j.W[i] = c.w; j.BW[i] = bs ? bs.w : 0; j.DASH[i] = c.dash; j.A[i] = c.a === undefined ? 1 : c.a; j.EDGE[i] = c.edge; j.FL[i] = f;
        fr = ids.get(c.from); to = ids.get(c.to); if (fr === undefined || to === undefined) return null; j.FR[i] = fr; j.TO[i] = to;
      }
      j.i = end; return end >= j.M;
    }
    function finish() { var j = job; job = null; pk = j; objs = null; if (auto && auto.packed) auto.packed(S); }
    function tick() {
      timer = 0; if (!auto || pk) return; if (auto.alive && !auto.alive()) return;
      var idle = Date.now() - touchedAt; if (idle < auto.delay) { timer = setTimeout(tick, auto.delay - idle + 5); if (timer && timer.unref) timer.unref(); return; }
      if (objs.length < auto.min || refused === touch) return;
      if (auto.hold && auto.hold()) { timer = setTimeout(tick, auto.delay); if (timer && timer.unref) timer.unref(); return; }
      start(); slice();
    }
    function slice() {
      if (!job) return; if (job.at !== touch) { job = null; arm(); return; }
      var r = step(PACK_SLICE); if (r === null) { job = null; refused = touch; return; }
      if (r) { finish(); return; }
      timer = setTimeout(slice, 0); if (timer && timer.unref) timer.unref();
    }
    function arm() { touchedAt = Date.now(); if (auto && !timer && !job && !pk) { timer = setTimeout(tick, auto.delay); if (timer && timer.unref) timer.unref(); } }
    if (S.flatPending) { pk = S.flatPending; S.flatPending = null; objs = null; }
    Object.defineProperty(S, 'curves', { configurable: true, enumerable: true,
      get: function () { touch++; if (pk) unpack(); arm(); return objs; },
      set: function (v) { touch++; pk = null; job = null; objs = v; arm(); } });
    S.curveCount = function () { return pk ? pk.M : objs.length; };
    S.curveAt = function (i) { return pk ? (i >= 0 && i < pk.M ? makeOne(i) : undefined) : objs[i]; };
    S.eachCurve = function (fn) { var i, n; if (!pk) { objs.forEach(fn); return; } for (i = 0, n = pk.M; i < n; i++) fn(makeOne(i), i); };
    S.curvesPacked = function () { return !!pk; };
    S.curveFlat = function () { return pk; };   /* the packed lists themselves (null when the links are objects): for loops that must not make an object per link */
    /* for moving items on a big map without waking the packed list: which two items each link joins (positions in L.nodes; null when a link names an unknown item), whether every link is a plain straight line, whether a link has a box, and a write of one link's line (and box) that goes into whichever form the list is in */
    S.curveEnds = function (idxOf) {
      var M = pk ? pk.M : objs.length, out = new Int32Array(M * 2), i, c, a, b;
      if (pk) { for (i = 0; i < M; i++) { out[i * 2] = pk.FR[i]; out[i * 2 + 1] = pk.TO[i]; } return out; }
      for (i = 0; i < M; i++) { c = objs[i]; a = idxOf.get(c.from); b = idxOf.get(c.to); if (a === undefined || b === undefined) return null; out[i * 2] = a; out[i * 2 + 1] = b; }
      return out;
    };
    S.curvesStraight = function () {
      var M = pk ? pk.M : objs.length, i, c;
      if (pk) { for (i = 0; i < M; i++) if ((pk.FL[i] & 3) !== 2 || pk.DASH[i] !== 0) return false; return true; }
      for (i = 0; i < M; i++) { c = objs[i]; if (!(c.line && !c.dash && !c.arrow && c.w1 === undefined && c.P.length === 8)) return false; }
      return true;
    };
    /* one link for reading at once (the renderer's changed links): the live object when the list is not packed, otherwise a single object filled in again on every call, so it makes no garbage; do not keep it */
    var VIEW = { P: [0, 0, 0, 0, 0, 0, 0, 0], color: [0, 0, 0, 0], w: 0, a: undefined };
    /* every link for drawing with Canvas 2D without waking the packed list: the live objects when it is not packed, otherwise one object filled in again for each link (valid only inside the callback), so a picture drawn from a packed list makes no per-link objects */
    var V2 = { tip: undefined, P: [0, 0, 0, 0, 0, 0, 0, 0], color: [0, 0, 0, 0], bb: [0, 0, 0, 0], w: 0, a: undefined, dash: 0, arrow: false, line: false, edge: -1, from: null, to: null };
    S.eachCurveView = function (fn) {
      var v = V2, i, k, o, q, f, n, x0, y0, x1, y1;
      if (!pk) { objs.forEach(fn); return; }
      for (i = 0, n = pk.M; i < n; i++) {
        o = i * 8; q = i * 4; f = pk.FL[i];
        for (k = 0; k < 8; k++) v.P[k] = pk.P[o + k]; for (k = 0; k < 4; k++) v.color[k] = pk.COL[q + k];
        if (f & 16) { x0 = Math.min(v.P[0], v.P[2], v.P[4], v.P[6]); x1 = Math.max(v.P[0], v.P[2], v.P[4], v.P[6]); y0 = Math.min(v.P[1], v.P[3], v.P[5], v.P[7]); y1 = Math.max(v.P[1], v.P[3], v.P[5], v.P[7]); v.bb[0] = x0; v.bb[1] = y0; v.bb[2] = x1; v.bb[3] = y1; }
        else { v.bb[0] = pk.BB[q]; v.bb[1] = pk.BB[q + 1]; v.bb[2] = pk.BB[q + 2]; v.bb[3] = pk.BB[q + 3]; }
        v.w = pk.W[i]; v.a = (f & 8) ? undefined : pk.A[i]; v.dash = pk.DASH[i]; v.arrow = !!(f & 1); v.line = !!(f & 2); v.edge = pk.EDGE[i]; v.tip = (f & 32) ? (v.tipA || (v.tipA = [0, 0])) : undefined; if (f & 32) { v.tip[0] = pk.TIP[i * 2]; v.tip[1] = pk.TIP[i * 2 + 1]; }
        fn(v, i);
      }
    };
    S.curveView = function (i) {
      var v = VIEW, o, q, k;
      if (!pk) return objs[i];
      o = i * 8; q = i * 4; for (k = 0; k < 8; k++) v.P[k] = pk.P[o + k]; for (k = 0; k < 4; k++) v.color[k] = pk.COL[q + k];
      v.w = pk.W[i]; v.a = (pk.FL[i] & 8) ? undefined : pk.A[i]; return v;
    };
    S.curveHasBox = function (i) { return pk ? !(pk.FL[i] & 16) : objs[i].bb !== undefined; };
    S.setCurveLine = function (i, P, bb) {
      var k, o, q, c;
      if (pk) { o = i * 8; for (k = 0; k < 8; k++) pk.P[o + k] = P[k]; if (bb) { q = i * 4; for (k = 0; k < 4; k++) pk.BB[q + k] = bb[k]; } return; }
      touch++; c = objs[i]; for (k = 0; k < 8; k++) c.P[k] = P[k]; if (bb) c.bb = bb;
    };
    S.autoPack = function (o) { auto = { delay: o.delay === undefined ? 4000 : o.delay, min: o.min === undefined ? 20000 : o.min, hold: o.hold, alive: o.alive, packed: o.packed }; arm(); };
    /* packs everything now (tests, and callers that want the memory back at once); true when done, false when something is not a plain link */
    S.packNow = function () { if (pk) return true; if (!objs || !objs.length) return false; if (timer) { clearTimeout(timer); timer = 0; } start(); var r = step(job.M); if (r === null) { job = null; refused = touch; return false; } finish(); return true; };
  }
  function make(L, o) {
    o = o || {};
    var T = palette(o.theme || 'light', o.palette), view = L.view || 'flow', colorBy = o.colorBy || 'group', CH = L.ch || {};
    var S = { rects: [], dots: [], curves: [], ribbons: [], polys: [], icons: [], labels: [], nodes: [], legend: [], legendTitle: '', theme: T, view: view, x0: 0, y0: 0, w: 100, h: 100, kind: L.kind, is3d: !!L.is3d, widthCh: CH.width ? CH.width.ch : '', story: !!o.story };
    var story = !!o.story, chName = o.chName || function (c) { return String(c || '').replace(/^(col|sys):/, ''); };
    var groupIdx = new Map(), gOver = o.groupColors || {};
    if (L.nodes) {
      var gs = Array.from(new Set(L.nodes.map(function (n) { return n.group || ''; }))).sort();
      if (o.groupOrder && o.groupOrder.length) {   /* colors follow the group's place among ALL the groups of the data, so hiding some groups does not recolor the others */
        var all = o.groupOrder.slice(), seenG = new Set(all); gs.forEach(function (g) { if (!seenG.has(g)) all.push(g); }); gs = all;
      }
      gs.forEach(function (g, i) { groupIdx.set(g, i); });
      var famC = familyColors(gs.filter(function (g) { return g !== '(none)'; }), T, o.families);
      var real = gs.filter(function (g) { return g !== '(none)'; }), G3 = null;
      if (T.std && real.length === 3) { var t3 = threeGroups(T.groups); G3 = new Map(real.map(function (g, k) { return [g, t3[k]]; })); }
    }
    var gcol = function (g) {
      if (g !== undefined && Object.prototype.hasOwnProperty.call(gOver, g) && gOver[g]) return hex(gOver[g]);
      if (famC && famC.has(g || '')) return famC.get(g || '');
      var i = groupIdx.get(g || '') || 0; if (g === '(none)') return T.neutral;
      if (G3 && G3.has(g || '')) return G3.get(g || '');
      return T.groups[i % T.groups.length];
    };
    var maxVisits = 0, maxTraffic = 0.0001;
    (L.nodes || []).forEach(function (n) { if (n.visits > maxVisits) maxVisits = n.visits; if (n.traffic > maxTraffic) maxTraffic = n.traffic; });
    maxVisits = maxVisits || 1;
    var rampName = o.ramp || 'warm', HEAT = 'warm';
    var heat = function (t) { return rampAt(HEAT, t); };
    var valCol = function (v) { return v === 'good' ? T.good : v === 'bad' ? T.bad : T.neutral; };
    var colRange = CH.color && CH.color.kind === 'num' ? CH.color : null, numMode = !!colRange || colorBy === 'sim' || /^sys:/.test(colorBy);
    var diverging = colRange && colRange.min < 0 && colRange.max > 0;
    var colT = function (v) {
      if (v !== v) return NaN;
      if (diverging) { var m = Math.max(Math.abs(colRange.min), Math.abs(colRange.max)); return 0.5 + 0.5 * v / m; }
      var lo = colRange ? colRange.min : 0, hi = colRange ? colRange.max : 1; return hi > lo ? (v - lo) / (hi - lo) : 0.5;
    };
    var nodeRamp = diverging ? 'diverging' : rampName;
    var classes = L.flow && L.flow.classes, nonStoryOdds = colorBy === 'odds' && !story && classes && classes.length;
    var classCol = function (k) { return k >= 0 ? T.groups[k % T.groups.length] : T.neutral; };
    var endCol = function (n) { /* color a box by where flow ends up */
      if (nonStoryOdds) return n.dom >= 0 ? mix(T.box, classCol(n.dom), 0.3 + 0.65 * Math.min(1, n.domP)) : null;
      var s = n.pGood + n.pBad; return s > 0.001 ? mix(T.bad, T.good, n.pGood / s) : null;
    };
    var gFill = new Map();
    var fillOf = function (n) {
      var f, st = n._st;
      if (st && st.fill) f = hex(st.fill);
      else if (colorBy === 'choke') f = n.choke ? alpha(T.gold, 0.55) : T.box;
      else if (colorBy === 'traffic') f = mix(T.box, T.accent, 0.12 + 0.8 * Math.sqrt(n.traffic / maxTraffic));
      else if (colorBy === 'heat') f = n.visits > 0 ? heat(Math.sqrt(n.visits / maxVisits)) : T.box;
      else if (colorBy === 'odds') { var c = endCol(n); if (c) { var s = nonStoryOdds ? 1 : n.pGood + n.pBad; f = nonStoryOdds ? c : mix(T.box, c, 0.25 + 0.7 * Math.min(1, s)); } else f = T.box; }
      else if (numMode) { var t = colT(n.colorV); f = t === t ? rampAt(nodeRamp, t) : alpha(T.neutral, 0.35); }
      else if (colorBy === 'none') f = T.box;
      else { f = gFill.get(n.group); if (f === undefined) gFill.set(n.group, f = mix(T.box, gcol(n.group), n.group && n.group !== '(none)' ? 0.55 : 0)); }   /* one color array per group, shared by its items (nothing changes these arrays in place) */
      if (n.ghost) f = alpha(f, 0.35);
      if (n.unreached) f = alpha(f, Math.min(f[3], 0.5));
      if (st && st.opacity !== undefined) f = alpha(f, Math.min(f[3], st.opacity));
      return f;
    };
    var legendSet = new Set();
    var legend = function (c, t, key) { if (!legendSet.has(t)) { legendSet.add(t); S.legend.push({ k: 'swatch', c: c, t: t, key: key || t }); } };

    /* per-item looks the person asked for */
    (L.nodes || []).forEach(function (n) { n._st = o.nodeStyle ? o.nodeStyle(n) : null; });
    var edgeCats = null, edgeCatIdx = null, ecR = CH.ecolor && CH.ecolor.kind === 'num' ? CH.ecolor : null, widthR = CH.width && CH.width.n ? CH.width : null;
    if (CH.ecolor && CH.ecolor.kind === 'cat') {
      var cnt = new Map(); (L.edges || []).forEach(function (e) { if (e.colorC) cnt.set(e.colorC, (cnt.get(e.colorC) || 0) + 1); });
      edgeCats = Array.from(cnt.keys()).sort(function (a, b) { return cnt.get(b) - cnt.get(a) || (a < b ? -1 : 1); });
      edgeCatIdx = new Map(); edgeCats.forEach(function (c, ix) { edgeCatIdx.set(c, ix); });
    }
    var wmul = o.widthMul || 1, wscale = o.widthScale || 'sqrt';
    var m0 = (L.edges || []).length;
    var autoA = Math.max(0.1, Math.min(0.65, 1.1 - Math.log10(Math.max(10, m0)) * 0.28));
    /** How to draw one link: width, color, dash, arrow, hide, label. */
    var look = function (e, ei, def) {
      var w = def.w, c = def.color, r = { w: w, color: c, dash: 0, arrow: def.arrow, hide: false, label: null, bend: o.curve || 0 };
      if (widthR) {
        var v = e.widthV, t = v === v && widthR.max > 0 ? Math.max(0, v) / widthR.max : 0;
        if (wscale === 'linear') t = t; else if (wscale === 'log') t = widthR.max > 0 && v === v ? Math.log1p(Math.max(0, v) / Math.max(1e-12, widthR.max) * 100) / Math.log1p(100) : 0; else t = Math.pow(t, 0.55);
        r.w = v === v ? 0.9 + 9.5 * t : 0.9;
        if (v !== v) r.color = alpha(c, c[3] * 0.4);
      }
      if (ecR) { var te = e.colorV === e.colorV ? (ecR.max > ecR.min ? (e.colorV - ecR.min) / (ecR.max - ecR.min) : 0.5) : NaN; r.color = te === te ? alpha(rampAt('plasma', 1 - te), Math.max(0.45, c[3])) : alpha(T.neutral, 0.3); }
      else if (edgeCats && e.colorC) { var ix = edgeCatIdx.has(e.colorC) ? edgeCatIdx.get(e.colorC) : -1; r.color = alpha(ix >= 0 ? T.groups[(ix + 3) % T.groups.length] : T.neutral, Math.max(0.55, c[3])); }
      var ls = o.linkStyle ? o.linkStyle(e, ei) : null;
      if (ls) {
        if (ls.hide) r.hide = true;
        if (ls.color) r.color = alpha(hex(ls.color), ls.opacity !== undefined ? ls.opacity : Math.max(0.6, r.color[3]));
        else if (ls.opacity !== undefined) r.color = alpha(r.color, ls.opacity);
        if (ls.w) r.w = ls.w; if (ls.wmul) r.w *= ls.wmul;
        if (ls.dash) r.dash = ls.dash === 'dot' ? 1 : ls.dash === 'long' ? 3 : 2;
        if (ls.arrow !== undefined) r.arrow = !!ls.arrow;
        if (ls.label !== undefined) r.label = ls.label;
        if (ls.bend !== undefined) r.bend = ls.bend;
      }
      r.w = Math.min(60, r.w * wmul);
      return r;
    };
    /* labels */
    var LC = { items: { show: true, scale: 1, color: 'auto', fixed: '#222222', topN: 0 }, links: { show: true, scale: 1 }, groups: { show: false, scale: 1 } };
    if (o.lab) ['items', 'links', 'groups'].forEach(function (k) { if (o.lab[k]) Object.assign(LC[k], o.lab[k]); });
    var tx = function (n) { var st = n._st; if (st && st.labelText) return st.labelText; return o.labelFn ? o.labelFn(n) : n.label; };
    var labColor = function (n, fill) {
      var st = n._st; if (st && st.labelColor) return hex(st.labelColor);
      var m = LC.items.color;
      if (m === 'group') return mix(T.fg, gcol(n.group), 0.65);
      if (m === 'fill' && fill) return mix(T.fg, fill, 0.7);
      if (m === 'value' && numMode) { var t = colT(n.colorV); return t === t ? mix(T.fg, rampAt(nodeRamp, t), 0.6) : T.fg; }
      if (m === 'fixed') return hex(LC.items.fixed);
      return T.fg;
    };
    var addNode = function (n, x, y, w, h, extra) {
      var rec = { i: S.nodes.length, key: n.id, nodeId: n.nodeId, x: x, y: y, w: w, h: h, deg: n.deg || 0, label: n.label, n: n };
      if (extra) for (var k in extra) rec[k] = extra[k];
      S.nodes.push(rec);
      return rec;
    };
    var lab = function (x, y, t, size, c, op) {
      var item = op && op.node >= 0 && !op.sub, st = item && S.nodes[op.node] && S.nodes[op.node].n ? S.nodes[op.node].n._st : null;
      if (item) {
        if (!LC.items.show && !(st && st.labelShow)) return null;
        if (st && st.labelShow === false) return null;
        size = size * LC.items.scale * (st && st.labelSize ? st.labelSize : 1);
      }
      var l = { x: x, y: y, t: t, size: size, color: c, align: 'c', bold: !!(st && st.labelBold), rot: 0, minK: 0, node: -1 };
      if (op) for (var k in op) l[k] = op[k];
      if (item && LC.items.fixedMin !== undefined) l.minK = Math.min(l.minK, LC.items.fixedMin);
      S.labels.push(l);
      return l;
    };
    var pad = PICTURE_PAD;
    var nodeLabel = function (n, rec, size) {
      var maxChars = Math.max(6, Math.floor((n.w - 16) / (size * 0.56))), lines = wrap(tx(n), maxChars, n.sub ? 1 : 2);
      var total = lines.length * (size + 3) + (n.sub ? 12 : 0), y0 = n.y + n.h / 2 - total / 2 + size, col = labColor(n, fillOf(n));
      lines.forEach(function (ln, i) { lab(n.x + n.w / 2, y0 + i * (size + 3) - 2, ln, size, col, { bold: true, node: rec.i, minK: 0.18 }); });
      if (n.sub) lab(n.x + n.w / 2, y0 + lines.length * (size + 3), wrap(n.sub, maxChars + 4, 1)[0], 10, T.muted, { node: rec.i, minK: 0.5, sub: true });
    };
    /** Icon or picture in place of (or inside) a node. */
    var addIcon = function (n, rec, cx, cy, r) {
      var st = n._st; if (!st || (!st.icon && !st.image)) return;
      var inside = st.iconMode === 'inside';
      S.icons.push({ cx: cx, cy: cy, r: inside ? r * 0.58 : r * 0.92, icon: st.image ? null : st.icon, img: st.image || null, color: st.iconColor ? hex(st.iconColor) : (inside ? mix(T.fg, T.box, 0.1) : T.fg), node: rec.i, key: n.id, a: 1, replace: !inside, minK: 0.12 });
    };
    var X = { plainLook: !widthR && !ecR && !edgeCats && !o.linkStyle, S: S, L: L, T: T, o: o, lab: lab, addNode: addNode, fillOf: fillOf, valCol: valCol, gcol: gcol, nodeLabel: nodeLabel, look: look, tx: tx, labColor: labColor, LC: LC, addIcon: addIcon, autoA: autoA, endCol: endCol, nonStoryOdds: nonStoryOdds, classCol: classCol, colT: colT, nodeRamp: nodeRamp, numMode: numMode, story: story, linkText: function (e, r) { return r && r.label !== null && r.label !== undefined ? r.label : (o.linkLabelFn ? o.linkLabelFn(e) : e.label); } };

    if (L.kind === 'shape') shapeScene(X);
    else if (view === 'matrix') matrixScene(X);
    else if (view === 'arc') arcScene(X);
    else if (view === 'network') networkScene(X);
    else layeredScene(X, view);
    if (view === 'sankey' && L.sk) sankeyNotes(X);

    /* legend by color mode */
    S.legendTitle = '';
    if (view !== 'matrix' && L.kind !== 'shape') {
      var nm = chName(colorBy);
      if (colorBy === 'group' || colorBy === 'found' || (CH.color && CH.color.kind === 'cat')) {
        S.legendTitle = colorBy === 'found' ? 'Found groups' : colorBy === 'group' ? 'Groups' : nm;
        var sh = 0, rest = 0; groupIdx.forEach(function (i, g) { if (sh++ < 14) legend(gcol(g), g || '(no group)', 'g:' + g); else rest++; });
        if (rest) S.legend.push({ k: 'text', t: '+ ' + rest + ' more' });
      } else if (colorBy === 'choke') { S.legendTitle = 'Choke points'; legend(alpha(T.gold, 0.7), 'every route passes here', 'choke'); }
      else if (colorBy === 'traffic') { S.legendTitle = 'Routes through'; S.legend.push({ k: 'ramp', a: mix(T.box, T.accent, 0.2), b: mix(T.box, T.accent, 0.9), lo: 'few', hi: 'many', t: '' }); }
      else if (colorBy === 'odds') {
        if (nonStoryOdds) { S.legendTitle = 'Where it ends'; classes.forEach(function (c, k) { if (k < 9) legend(classCol(k), c.label, 'class:' + k); }); }
        else { S.legendTitle = 'Where it ends up'; legend(T.good, story ? 'mostly good endings' : 'mostly the good class', 'good'); legend(T.bad, story ? 'mostly bad endings' : 'mostly the bad class', 'bad'); }
      } else if (colorBy === 'heat') { S.legendTitle = 'Traffic'; S.legend.push({ k: 'ramp', a: rampAt(HEAT, 0), b: rampAt(HEAT, 1), lo: 'rarely', hi: 'busy', t: '', ramp: HEAT }); }
      else if (numMode && colRange) { S.legendTitle = colorBy === 'sim' || colorBy === 'sys:sim' ? 'Simulated visits' : nm; S.legend.push({ k: 'ramp', ramp: nodeRamp, a: rampAt(nodeRamp, 0), b: rampAt(nodeRamp, 1), lo: fmtNum(colRange.min), hi: fmtNum(colRange.max), t: '' }); }
      if (CH.size && CH.size.n) S.legend.push({ k: 'size', t: 'Size: ' + chName(CH.size.ch), lo: fmtNum(CH.size.min), hi: fmtNum(CH.size.max) });
      if (widthR) S.legend.push({ k: 'width', t: 'Line width: ' + (widthR.ch === 'sys:sim' ? 'Simulated traffic' : chName(widthR.ch)), lo: fmtNum(widthR.min), hi: fmtNum(widthR.max) });
      if (ecR) S.legend.push({ k: 'ramp', ramp: 'plasma', a: rampAt('plasma', 1), b: rampAt('plasma', 0), lo: fmtNum(ecR.min), hi: fmtNum(ecR.max), t: 'Line color: ' + chName(CH.ecolor.ch) });
      else if (edgeCats) { S.legend.push({ k: 'text', t: 'Line color: ' + chName(CH.ecolor.ch), head: true }); edgeCats.slice(0, 8).forEach(function (c, i) { legend(T.groups[(i + 3) % T.groups.length], c, 'e:' + c); }); }
      if (story && view !== 'sankey') { legend(T.good, 'good ending', 'endgood'); legend(T.bad, 'bad ending', 'endbad'); }
      if (S.nodes.some(function (n) { return n.n && n.n.start; })) S.legend.push({ k: 'mark', c: T.accent, t: 'start', key: 'start' });
      if (colorBy !== 'choke' && (L.nodes || []).some(function (n) { return n.choke; })) S.legend.push({ k: 'mark', c: T.gold, t: 'choke point', key: 'chokemark', dot: true });
    }

    /* bounds, then a grid for picking */
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    S.nodes.forEach(function (n) { if (n.x < x0) x0 = n.x; if (n.y < y0) y0 = n.y; if (n.x + n.w > x1) x1 = n.x + n.w; if (n.y + n.h > y1) y1 = n.y + n.h; });
    S.rects.forEach(function (r) { if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y; if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h; });
    S.dots.forEach(function (d) { if (d.cx - d.r < x0) x0 = d.cx - d.r; if (d.cy - d.r < y0) y0 = d.cy - d.r; if (d.cx + d.r > x1) x1 = d.cx + d.r; if (d.cy + d.r > y1) y1 = d.cy + d.r; });
    S.polys.forEach(function (p) { for (var i = 0; i < p.pts.length; i += 2) { if (p.pts[i] < x0) x0 = p.pts[i]; if (p.pts[i] > x1) x1 = p.pts[i]; if (p.pts[i + 1] < y0) y0 = p.pts[i + 1]; if (p.pts[i + 1] > y1) y1 = p.pts[i + 1]; } });
    if ((view === 'sankey' && L.sk) || S.ruler) S.labels.forEach(function (l) { if (!l.bound) return; var b = labelBox(l); if (b) { if (b[0] < x0) x0 = b[0]; if (b[2] > x1) x1 = b[2]; } });
    if (view === 'sankey' && L.sk && L.height && L.height > y1) y1 = L.height;
    if (view === 'sankey' && L.sk && (o.notes || L.notes)) S.labels.forEach(function (l) { if (!l.note) return; var b = labelBox(l); if (b) { if (b[0] < x0) x0 = b[0]; if (b[2] > x1) x1 = b[2]; if (b[1] < y0) y0 = b[1]; if (b[3] > y1) y1 = b[3]; } });   /* notes count for the picture's edges */
    if (S.tagChips) S.labels.forEach(function (l) { if (!l.boundXY) return; var b = labelBox(l); if (b) { if (b[0] < x0) x0 = b[0]; if (b[2] > x1) x1 = b[2]; if (b[1] < y0) y0 = b[1]; if (b[3] > y1) y1 = b[3]; } });   /* tag names beyond the last box still count for the picture's edges */
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 100; y1 = 100; }
    if (L.is3d && L.c3) { var R3 = (L.radius3 || 300) * 1.18; x0 = L.c3[0] - R3; x1 = L.c3[0] + R3; y0 = L.c3[1] - R3; y1 = L.c3[1] + R3; }
    S.x0 = x0 - pad; S.y0 = y0 - pad; S.w = x1 - x0 + 2 * pad; S.h = y1 - y0 + 2 * pad + (view === 'arc' ? 110 : 0);
    S.spatialMod = o.spatial || null; S.spatial = S.spatialMod ? S.spatialMod.build(S) : null;   /* big maps: the optional position index instead of the grid */
    if (!S.spatial) buildGrid(S);
    curveStore(S, L);
    return S;
  }

  function buildGrid(S) {
    var cell = Math.max(40, Math.max(S.w, S.h) / 80), cols = Math.ceil(S.w / cell) + 1, rows = Math.ceil(S.h / cell) + 1, g = new Map();
    S.nodes.forEach(function (n) {
      var c0 = Math.floor((n.x - S.x0) / cell), c1 = Math.floor((n.x + n.w - S.x0) / cell), r0 = Math.floor((n.y - S.y0) / cell), r1 = Math.floor((n.y + n.h - S.y0) / cell);
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) { var k = r * cols + c; var a = g.get(k); if (a) a.push(n.i); else g.set(k, [n.i]); }
    });
    S.grid = { cell: cell, cols: cols, rows: rows, map: g };
  }
  /** After items moved: the grid, or the position index when the page asked for one, is worked out again. */
  function refreshGrid(S) {
    S.spatial = S.spatialMod ? S.spatialMod.build(S) : null;
    if (!S.spatial) buildGrid(S);
    S.gridStale = false;
  }
  /** Which node box is under this world point (topmost = last drawn); slop is in world units. */
  function pick(S, wx, wy, slop) {
    slop = slop || 0;
    if (S.recStale) S.syncRecs();
    if (S.gridStale) refreshGrid(S);
    if (S.spatial) return S.spatialMod.pick(S, S.spatial, wx, wy, slop);
    var G = S.grid, best = null, cs = G.cell;
    var c0 = Math.floor((wx - slop - S.x0) / cs), c1 = Math.floor((wx + slop - S.x0) / cs), r0 = Math.floor((wy - slop - S.y0) / cs), r1 = Math.floor((wy + slop - S.y0) / cs);
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
      var a = G.map.get(r * G.cols + c);
      if (!a) continue;
      for (var j = 0; j < a.length; j++) {
        var n = S.nodes[a[j]];
        if (n.hidden) continue;
        if (wx >= n.x - slop && wx <= n.x + n.w + slop && wy >= n.y - slop && wy <= n.y + n.h + slop) { var ro = n.o !== undefined ? n.o : n.i, bo = best ? (best.o !== undefined ? best.o : best.i) : 0; if (!best || ro > bo || (ro === bo && n.i > best.i)) best = n; }
      }
    }
    return best;
  }
  /** Node ids whose centers are inside a rectangle (world units). */
  function inRect(S, ax, ay, bx, by) {
    var x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by), out = [];
    if (S.recStale) S.syncRecs();
    if (S.spatialMod) { if (S.gridStale) refreshGrid(S); if (S.spatial) { var fast = S.spatialMod.rect(S, S.spatial, x0, y0, x1, y1); if (fast) return fast; } }   /* small boxes on big maps */
    S.nodes.forEach(function (n) { if (n.hidden || n.key.indexOf('shape:') === 0) return; var cx = n.x + n.w / 2, cy = n.y + n.h / 2; if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) out.push(n.key); });
    return out;
  }
  /** Node ids inside a free-hand outline (flat [x, y, ...] in world units). */
  function inLasso(S, poly) {
    var out = [], n = poly.length / 2;
    if (n < 3) return out;
    if (S.recStale) S.syncRecs();
    S.nodes.forEach(function (nd) {
      if (nd.hidden || nd.key.indexOf('shape:') === 0) return;
      var x = nd.x + nd.w / 2, y = nd.y + nd.h / 2, inside = false;
      for (var i = 0, j = n - 1; i < n; j = i++) { var xi = poly[i * 2], yi = poly[i * 2 + 1], xj = poly[j * 2], yj = poly[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
      if (inside) out.push(nd.key);
    });
    return out;
  }
  /* ---- edge picking: sample each curve into a coarse grid once, then test the nearest segments */
  /** The hover index of the links: every link cut into short straight pieces, and a grid that says which pieces touch each cell. All of it is typed arrays (pieces as 64-bit numbers so distances come out exactly as before, the grid as offsets into one list of piece numbers), built in three passes: collect the pieces, count the cells each touches, fill the lists. */
  function edgeIndex(S) {
    if (S.eidx) return S.eidx;
    var cell = Math.max(30, Math.max(S.w, S.h) / 120), cap = 1024, n = 0, sg = new Float64Array(cap * 4), sci = new Int32Array(cap), cr = [0, 0, 0, 0], i;
    var span = function (ax, ay, bx, by) {   /* the cells a piece touches: cr = [first col, last col, first row, last row] */
      cr[0] = Math.floor((Math.min(ax, bx) - S.x0) / cell); cr[1] = Math.floor((Math.max(ax, bx) - S.x0) / cell); cr[2] = Math.floor((Math.min(ay, by) - S.y0) / cell); cr[3] = Math.floor((Math.max(ay, by) - S.y0) / cell);
    };
    var put = function (ci, ax, ay, bx, by, depth) {
      span(ax, ay, bx, by);
      if ((cr[1] - cr[0] + 1) * (cr[3] - cr[2] + 1) > 400 && (depth || 0) < 24) {   /* a long straight link: cut it in halves until each piece covers few cells (it used to be skipped, so it could not be hovered) */
        var mx = (ax + bx) / 2, my = (ay + by) / 2;
        put(ci, ax, ay, mx, my, (depth || 0) + 1); put(ci, mx, my, bx, by, (depth || 0) + 1);
        return;
      }
      if (n === cap) { cap *= 2; var g = new Float64Array(cap * 4); g.set(sg); sg = g; var h = new Int32Array(cap); h.set(sci); sci = h; }
      sg[n * 4] = ax; sg[n * 4 + 1] = ay; sg[n * 4 + 2] = bx; sg[n * 4 + 3] = by; sci[n++] = ci;
    };
    (S.eachCurveView || S.eachCurve).call(S, function (cv, ci) {
      if (cv.edge === undefined || cv.edge < 0 || cv.dead) return;
      var P = cv.P, m = (P.length - 2) / 6, px = P[0], py = P[1];
      if (cv.line && P.length === 8) { put(ci, px, py, P[6], P[7]); return; }   /* a straight link: the curve at 1 is exactly its last point */
      for (var q = 0; q < m; q++) {
        var steps = cv.line ? 1 : 10;
        for (var u = 1; u <= steps; u++) { var pt = bez(P.slice(q * 6, q * 6 + 8), u / steps); put(ci, px, py, pt[0], pt[1]); px = pt[0]; py = pt[1]; }
      }
    });
    /* the grid is as big as the pieces need; if something odd would make it enormous, the cells are made bigger */
    var c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity, cols, rows, again;
    do {
      again = false; c0 = Infinity; c1 = -Infinity; r0 = Infinity; r1 = -Infinity;
      for (i = 0; i < n; i++) { span(sg[i * 4], sg[i * 4 + 1], sg[i * 4 + 2], sg[i * 4 + 3]); if (isFinite(cr[0] + cr[1] + cr[2] + cr[3])) { if (cr[0] < c0) c0 = cr[0]; if (cr[1] > c1) c1 = cr[1]; if (cr[2] < r0) r0 = cr[2]; if (cr[3] > r1) r1 = cr[3]; } }
      if (c0 > c1) { c0 = 0; c1 = -1; r0 = 0; r1 = -1; }
      cols = c1 - c0 + 1; rows = r1 - r0 + 1; if (cols * rows > 4e6) { cell *= 2; again = true; }
    } while (again);
    var off = new Int32Array(cols * rows + 1), ids = null, fill = null;
    /* the cells one piece really passes through (row by row, the stretch of columns its path covers inside that row), not every cell of its bounding box: a long slanted link touches about twice its length in cells, its box up to its length squared */
    var walk = function (i) {
      var ax = sg[i * 4], ay = sg[i * 4 + 1], bx = sg[i * 4 + 2], by = sg[i * 4 + 3], dx = bx - ax, dy = by - ay, j, k, lo, hi, t0, t1, xa, xb, y0, ce;
      span(ax, ay, bx, by); var cA = cr[0], cB = cr[1], rA = cr[2], rB = cr[3]; if (!isFinite(cA + cB + rA + rB)) return;
      for (j = rA; j <= rB; j++) {
        if (rA === rB || dy === 0 || cA === cB) { lo = cA; hi = cB; }
        else {
          y0 = S.y0 + j * cell; t0 = (y0 - ay) / dy; t1 = (y0 + cell - ay) / dy; if (t0 > t1) { xa = t0; t0 = t1; t1 = xa; } if (t0 < 0) t0 = 0; if (t1 > 1) t1 = 1;
          xa = ax + dx * t0; xb = ax + dx * t1; if (xa > xb) { y0 = xa; xa = xb; xb = y0; }
          lo = Math.max(cA, Math.floor((xa - S.x0) / cell - 1e-9)); hi = Math.min(cB, Math.floor((xb - S.x0) / cell + 1e-9)); if (lo > hi) { lo = cA; hi = cB; }
        }
        for (k = lo; k <= hi; k++) { ce = (j - r0) * cols + (k - c0); if (fill) ids[fill[ce]++] = i; else off[ce + 1]++; }
      }
    };
    for (i = 0; i < n; i++) walk(i);
    for (i = 0; i < off.length - 1; i++) off[i + 1] += off[i];
    ids = new Int32Array(off[off.length - 1]); fill = off.slice(0, off.length - 1);
    for (i = 0; i < n; i++) walk(i);   /* in piece order, so each cell lists its pieces in the order they were found */
    var maxHw = 0; if (!S.curvesPacked()) S.eachCurve(function (cv) { if (cv.loop && cv.w / 2 > maxHw) maxHw = cv.w / 2; });   /* a packed list never holds a loop */
    S.eidx = { cell: cell, n: n, segs: sg.subarray(0, n * 4), sci: sci.subarray(0, n), off: off, ids: ids, c0: c0, c1: c1, r0: r0, r1: r1, cols: cols, mark: new Int32Array(n), stamp: 0, maxHw: maxHw };
    return S.eidx;
  }
  /** The link cell of a matrix picture under a point (cells are drawn on top of the row bands, so they win over them), or null. */
  function matrixCellAt(S, wx, wy) {
    var M = S.matrix; if (!M) return null;
    var jx = Math.floor((wx - M.head) / M.cell), iy = Math.floor((wy - M.head) / M.cell);
    if (jx >= 0 && iy >= 0 && jx < M.n && iy < M.n) { var ee = M.at.get(iy * M.n + jx); if (ee !== undefined) return { edge: ee, from: M.ids[iy], to: M.ids[jx], cell: true }; }
    return null;
  }
  function pickEdge(S, wx, wy, tol) {
    var I = edgeIndex(S), cs = I.cell, best = -1, bd = tol * tol, reach = tol + I.maxHw, sg = I.segs, mark = I.mark, off = I.off, ids = I.ids;
    var c0 = Math.max(I.c0, Math.floor((wx - reach - S.x0) / cs)), c1 = Math.min(I.c1, Math.floor((wx + reach - S.x0) / cs)), r0 = Math.max(I.r0, Math.floor((wy - reach - S.y0) / cs)), r1 = Math.min(I.r1, Math.floor((wy + reach - S.y0) / cs));
    if (++I.stamp > 2147483000) { mark.fill(0); I.stamp = 1; }
    var stamp = I.stamp;
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
      var ce = (r - I.r0) * I.cols + (c - I.c0);
      for (var j = off[ce], je = off[ce + 1]; j < je; j++) {
        var id = ids[j]; if (mark[id] === stamp) continue; mark[id] = stamp;
        var ax = sg[id * 4], ay = sg[id * 4 + 1], dx = sg[id * 4 + 2] - ax, dy = sg[id * 4 + 3] - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((wx - ax) * dx + (wy - ay) * dy) / l2)) : 0, px = ax + t * dx - wx, py = ay + t * dy - wy, d = px * px + py * py;
        if (I.maxHw) { var lc = S.curveAt(I.sci[id]), hw = lc.loop ? lc.w / 2 : 0; if (hw) { var dr = Math.max(0, Math.sqrt(d) - hw); d = dr * dr; } }
        if (d <= bd) { bd = d; best = id; }
      }
    }
    if (best >= 0) { var ci = I.sci[best], cv = S.curveAt(ci); return { edge: cv.edge, from: cv.from, to: cv.to, curve: ci }; }
    for (var q = 0; q < S.ribbons.length; q++) { /* sankey ribbons */
      var rb = S.ribbons[q]; if (wx < rb.x0 || wx > rb.x1) continue;
      var lo = 0, hi = 1, u;   // the band's x runs along a cubic; find where it is at wx, then read the height there
      for (var it = 0; it < 14; it++) { u = (lo + hi) / 2; var m = 1 - u, xx = m * m * m * rb.x0 + 3 * m * m * u * rb.xm + 3 * m * u * u * rb.xm + u * u * u * rb.x1; if (xx < wx) lo = u; else hi = u; }
      u = (lo + hi) / 2; var m2 = 1 - u, w0 = m2 * m2 * (m2 + 3 * u), w1 = u * u * (3 * m2 + u);
      var ya = rb.y0a * w0 + rb.y1a * w1, yb = rb.y0b * w0 + rb.y1b * w1;
      if (wy >= Math.min(ya, yb) - tol && wy <= Math.max(ya, yb) + tol) return { edge: rb.edge, from: rb.from, to: rb.to, ribbon: q };
    }
    return matrixCellAt(S, wx, wy);
  }
  /** Rough box of a label in world units (for clicking labels). */
  function labelBox(l) {
    var w = l.t.length * l.size * 0.55, h = l.size * 1.1;
    if (l.rot) return null;
    var x = l.align === 'l' ? l.x : l.align === 'r' ? l.x - w : l.x - w / 2;
    return [x, l.y - h * 0.85, x + w, l.y + h * 0.25];
  }
  /** Which label is under a world point; k is the current zoom (labels hidden at this zoom are skipped). */
  function pickLabel(S, wx, wy, k) {
    for (var i = S.labels.length - 1; i >= 0; i--) {
      var l = S.labels[i]; if (k < l.minK || l.size * k < 6.5 || (l.a !== undefined && l.a < 0.05)) continue;
      var b = labelBox(l); if (b && wx >= b[0] && wx <= b[2] && wy >= b[1] && wy <= b[3]) return l;
    }
    return null;
  }
  function inPoly(pts, x, y) {
    var n = pts.length / 2, inside = false;
    for (var i = 0, j = n - 1; i < n; j = i++) { var xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
    return inside;
  }
  /**
   * What is under a point, in the order a person expects: a node, a label, a line, a group blob, a lane.
   * Returns { type: 'node'|'label'|'edge'|'group'|'lane'|'bg', ... }.
   */
  function hit(S, wx, wy, k, opt) {
    opt = opt || {};
    var slop = (opt.slop || 6) / k, mc = S.matrix ? matrixCellAt(S, wx, wy) : null;
    if (mc) return { type: 'edge', edge: mc.edge, from: mc.from, to: mc.to, cell: true };
    var n = pick(S, wx, wy, slop);
    if (n) return { type: 'node', node: n, key: n.key };
    var l = pickLabel(S, wx, wy, k);
    if (l) { if (l.group !== undefined) return { type: 'group', group: l.group }; if (l.node >= 0 && S.nodes[l.node]) return { type: 'label', node: S.nodes[l.node], key: S.nodes[l.node].key, label: l }; if (l.edge !== undefined && l.edge >= 0) { var cv = S.curves.filter(function (c) { return c.edge === l.edge; })[0]; return { type: 'edge', edge: l.edge, from: l.from !== undefined ? l.from : cv && cv.from, to: l.to !== undefined ? l.to : cv && cv.to }; } }
    var e = S.turn && S.turn.on ? null : pickEdge(S, wx, wy, (opt.edgeTol || 7) / k);   /* while a big 3D map is being turned its links are only on the card */
    if (e) return { type: 'edge', edge: e.edge, from: e.from, to: e.to, cell: e.cell };
    for (var i = S.polys.length - 1; i >= 0; i--) { var p = S.polys[i]; if (p.group !== undefined && inPoly(p.pts, wx, wy)) return { type: 'group', group: p.group }; }
    for (var j = 0; j < S.rects.length; j++) { var r = S.rects[j]; if (r.lane !== undefined && wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) return { type: 'lane', lane: r.lane }; }
    return { type: 'bg' };
  }

  /* ---------------------------------------------------------------- layered views (flow, top-down, spine, lanes, sankey) */
  function layeredScene(X, view) {
    var S = X.S, L = X.L, T = X.T, lab = X.lab, addNode = X.addNode, fillOf = X.fillOf, valCol = X.valCol, nodeLabel = X.nodeLabel;
    var LR = L.dir !== 'TB', sankey = view === 'sankey', W = L.width || 0, H = L.height || 0;
    (L.lanes || []).forEach(function (ln, i) {
      var name = (L.laneNames || [])[ln.lane] || '';
      var r = LR ? { x: -10, y: ln.from, w: W + 20, h: ln.to - ln.from } : { x: ln.from, y: -10, w: ln.to - ln.from, h: H + 20 };
      S.rects.push({ x: r.x, y: r.y, w: r.w, h: r.h, r: 0, fill: i % 2 ? alpha(T.lane1, 0.55) : alpha(T.lane0, 0.8), stroke: [0, 0, 0, 0], sw: 0, layer: 0, node: -1, lane: name });
      lab(LR ? r.x + 12 : r.x + 8, LR ? r.y + 16 : r.y + 16, name, 12, T.muted, { align: 'l', bold: true, minK: 0.12, fixed: true, group: name });
    });
    if (view === 'spine') {
      var ch = L.nodes.filter(function (n) { return n.choke; }).sort(function (a, b) { return a.x - b.x; });
      if (ch.length > 1) { var P = [ch[0].x + ch[0].w / 2, ch[0].y + ch[0].h / 2]; for (var i = 1; i < ch.length; i++) { var a = ch[i - 1], b = ch[i]; var ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2; P.push(ax + (bx - ax) / 3, ay, ax + 2 * (bx - ax) / 3, by, bx, by); } S.curves.push({ P: P, w: 9, color: alpha(T.gold, 0.28), arrow: false, edge: -1, from: null, to: null }); }
    }
    if (X.o.ruler && !LR && !sankey && L.ruler && L.ruler.length > 1) {
      /* step numbers down the left edge of each column; the busy levels (every 5th, 25th ...) show only when zoomed out far enough to leave room */
      var pitch = (L.ruler[L.ruler.length - 1].at - L.ruler[0].at) / (L.ruler.length - 1) || 100;
      if (L.info && L.info.columns > 1) pitch = L.ruler[1].at - L.ruler[0].at || pitch;
      L.ruler.forEach(function (rk, k) {
        var m = 0, q = k; while (k > 0 && q % 5 === 0) { m++; q = q / 5; }
        if (k === 0) m = 12;
        lab(rk.edge - 14, rk.at + 4, k === 0 ? 'start' : 'step ' + k, 10, T.muted, { align: 'r', minK: Math.min(1, 62 / (pitch * Math.pow(5, Math.min(m, 12)))), bound: true });
      });
      S.ruler = true;
    }
    var order = L.nodes.slice().sort(function (a, b) { return a.layer - b.layer || (LR ? a.y - b.y : a.x - b.x); });
    var slots = {};
    var isFwd = function (e) { return e.kind === 'fwd' || (e.kind === 'tag' && e.tagFwd); };
    var sideOf = function (e, end) {
      if (e.kind === 'self') return 'R';
      if (e.kind === 'flat') return LR ? 'R' : 'B';
      if (LR) return isFwd(e) === (end === 'out') ? 'R' : 'L';
      return isFwd(e) === (end === 'out') ? 'B' : 'T';
    };
    if (!sankey) {
      L.edges.forEach(function (e) {
        var a = L.pos[e.from], b = L.pos[e.to];
        if (!a || !b) return;
        var nextOut = e.pts.length ? e.pts[0] : [b.x + b.w / 2, b.y + b.h / 2], nextIn = e.pts.length ? e.pts[e.pts.length - 1] : [a.x + a.w / 2, a.y + a.h / 2];
        e.so = sideOf(e, 'out'); e.si = sideOf(e, 'in');
        (slots[e.from + '|' + e.so] = slots[e.from + '|' + e.so] || []).push({ e: e, end: 'out', k: LR || e.so === 'R' ? nextOut[1] : nextOut[0] });
        (slots[e.to + '|' + e.si] = slots[e.to + '|' + e.si] || []).push({ e: e, end: 'in', k: LR || e.si === 'R' ? nextIn[1] : nextIn[0] });
      });
      Object.keys(slots).forEach(function (key) {
        var parts = key.split('|'), n = L.pos[parts[0]], side = parts[1], list = slots[key].sort(function (p, q) { return p.k - q.k; });
        list.forEach(function (it, i) {
          var f = (i + 1) / (list.length + 1);
          it.e[it.end === 'out' ? 'p0' : 'p1'] = side === 'R' ? [n.x + n.w, n.y + n.h * f] : side === 'L' ? [n.x, n.y + n.h * f] : side === 'B' ? [n.x + n.w * f, n.y + n.h] : [n.x + n.w * f, n.y];
        });
      });
      var off = function (side) { return side === 'R' ? [HEAD, 0] : side === 'L' ? [-HEAD, 0] : side === 'B' ? [0, HEAD] : [0, -HEAD]; };
      var many = L.edges.length > 3000;
      L.edges.forEach(function (e, ei) {
        if (!e.p0 || !e.p1) return;
        var a0 = L.pos[e.from], b0 = L.pos[e.to];
        if ((a0 && a0._st && a0._st.hide) || (b0 && b0._st && b0._st.hide)) return;
        var oo = off(e.si), end = [e.p1[0] + oo[0], e.p1[1] + oo[1]], P;
        if (e.kind === 'tag') {
          /* a long link is not drawn across the rows between: a short stub and a tag at each end ("goes to ..." and "comes from ...") */
          var slen = 16 + (ei % 3) * 10, k1 = slen / HEAD, d0 = off(e.so), d1 = off(e.si), back0 = !e.tagFwd;
          var s0 = [e.p0[0] + d0[0] * k1, e.p0[1] + d0[1] * k1], s1 = [e.p1[0] + d1[0] * k1, e.p1[1] + d1[1] * k1];
          var line = function (a, b) { return [a[0], a[1], a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3, a[0] + 2 * (b[0] - a[0]) / 3, a[1] + 2 * (b[1] - a[1]) / 3, b[0], b[1]]; };
          var tl = X.look(e, ei, { w: Math.min(1.5 + Math.log2(e.count) * 0.9, 4.5), color: back0 ? alpha(T.gold, 0.8) : alpha(T.line, 0.78), arrow: true });
          if (tl.hide) return;
          S.curves.push({ P: line(e.p0, s0), w: tl.w, color: tl.color, arrow: false, edge: ei, from: e.from, to: e.to, back: back0, dash: tl.dash });
          S.curves.push({ P: line(s1, end), w: tl.w, color: tl.color, arrow: tl.arrow, tip: e.p1, edge: ei, from: e.from, to: e.to, back: back0, dash: tl.dash });
          S.tagChips = true;
          var chip = function (pt, side, text) {
            var tx0 = side === 'R' ? pt[0] + 6 : side === 'L' ? pt[0] - 6 : pt[0], ty0 = side === 'B' ? pt[1] + 13 : side === 'T' ? pt[1] - 6 : pt[1] + 4;
            lab(tx0, ty0, text, 10.5, back0 ? T.gold : T.muted, { minK: 0.45, edge: ei, from: e.from, to: e.to, bg: true, boundXY: true, align: side === 'R' ? 'l' : side === 'L' ? 'r' : 'c' });
          };
          var arrowGlyph = LR ? (e.tagFwd ? '\u2192 ' : '\u2190 ') : (e.tagFwd ? '\u2193 ' : '\u2191 ');
          chip(s0, e.so, arrowGlyph + clip(X.tx(L.pos[e.to]), 20));
          chip(s1, e.si, 'from ' + clip(X.tx(L.pos[e.from]), 18));
          return;
        }
        if (e.kind === 'self' || e.kind === 'flat') {
          var out = 34 + (ei % 4) * 8;
          if (e.so === 'R') { var x = Math.max(e.p0[0], end[0]) + out; P = [e.p0[0], e.p0[1], x, e.p0[1], x, end[1], end[0], end[1]]; }
          else { var y = Math.max(e.p0[1], end[1]) + out; P = [e.p0[0], e.p0[1], e.p0[0], y, end[0], y, end[0], end[1]]; }
        } else {
          var pts = [e.p0].concat(e.pts, [end]);
          P = [pts[0][0], pts[0][1]];
          for (var i = 0; i + 1 < pts.length; i++) {
            var x0 = pts[i][0], y0 = pts[i][1], x1 = pts[i + 1][0], y1 = pts[i + 1][1];
            if (LR) { var m = (x1 - x0) / 2; P.push(x0 + m, y0, x1 - m, y1, x1, y1); } else { var mm = (y1 - y0) / 2; P.push(x0, y0 + mm, x1, y1 - mm, x1, y1); }
          }
        }
        var back = e.kind === 'back' || e.kind === 'self' || e.kind === 'flat';
        var lk = X.look(e, ei, { w: Math.min(1.5 + Math.log2(e.count) * 0.9, 4.5), color: back ? alpha(T.gold, 0.8) : alpha(T.line, 0.78), arrow: !many });
        if (lk.hide) return;
        var tc = { P: P, w: lk.w, color: lk.color, arrow: lk.arrow, tip: e.p1, edge: ei, from: e.from, to: e.to, back: back, dash: lk.dash };
        if (X.o.taper && !many && !lk.dash) { tc.w = Math.max(3, lk.w * 2.2); tc.w1 = Math.max(0.9, lk.w * 0.5); tc.arrow = false; }   /* tapered: the direction shows in the shape, so no arrowhead */
        S.curves.push(tc);
        var txt = X.linkText(e, lk);
        if (txt && X.LC.links.show && !many && L.edges.length < 400) { var mid = bez(P, 0.5); lab(mid[0], mid[1] - 4, clip(txt, 28), 10 * X.LC.links.scale, T.muted, { minK: 0.9, edge: ei, bg: true }); }
        else if (!txt && X.o.edgeValueLabels && e.widthV === e.widthV && L.edges.length < 400) { var mid2 = bez(P, 0.5); lab(mid2[0], mid2[1] - 4, fmtNum(e.widthV), 10 * X.LC.links.scale, T.muted, { minK: 0.7, edge: ei, bg: true }); }
      });
    } else if (L.sk) sankeyBands(X); else sankeyRibbons(X);

    order.forEach(function (n) {
      var st = n._st, f = fillOf(n), vc = n.end ? valCol(n.valence) : null;
      if (st && st.hide) return;
      var sc = st && st.scale ? st.scale : 1, nx = n.x - (n.w * (sc - 1)) / 2, ny = n.y - (n.h * (sc - 1)) / 2, nw = n.w * sc, nh = n.h * sc, rr = st && (st.shape === 'dot' || st.shape === 'circle') ? Math.min(nw, nh) / 2 : st && st.shape === 'square' ? 2 : 10;
      if (sankey && L.sk) { sankeyNode(X, n); return; }
      if (sankey) {
        var rec0 = addNode(n, n.x, n.y, n.w, n.h);
        var bc = (X.endCol(n) || (n.end ? valCol(n.valence) : T.neutral));
        if (st && st.fill) bc = hex(st.fill);
        S.rects.push({ x: n.x, y: n.y, w: n.w, h: n.h, r: 3, fill: bc, stroke: n.start ? T.accent : [0, 0, 0, 0], sw: n.start ? 2 : 0, layer: 1, node: rec0.i });
        if (n.h > 14 || n.start || n.end) lab(n.x + n.w + 6, n.y + Math.min(n.h, 28) / 2 + 4, clip(X.tx(n), 24), 11, X.labColor(n, bc), { align: 'l', node: rec0.i, minK: 0.3, bold: n.start });
        return;
      }
      var rec = addNode(n, nx, ny, nw, nh);
      if (n.part) S.rects.push({ x: nx + 10, y: ny + 10, w: nw, h: nh, r: 10, fill: alpha(T.box, 0.5), stroke: alpha(T.boxLine, 0.6), sw: 1, layer: 1, node: rec.i });
      if (n.run || n.chapter) S.rects.push({ x: nx + 5, y: ny + 5, w: nw, h: nh, r: 10, fill: alpha(T.box, 0.7), stroke: alpha(T.boxLine, 0.8), sw: 1, layer: 1, node: rec.i });
      var stroke = st && st.stroke ? hex(st.stroke) : n.start ? T.accent : vc ? vc : T.boxLine, sw = st && st.sw !== undefined ? st.sw : n.start ? 3 : vc ? 3 : 1.2;
      S.rects.push({ x: nx, y: ny, w: nw, h: nh, r: rr, fill: f, stroke: n.ghost ? alpha(T.muted, 0.8) : stroke, sw: n.ghost ? 1.2 : sw, layer: 1, node: rec.i });
      if (n.choke) S.dots.push({ cx: nx + 11, cy: ny + 11, r: 5, fill: T.gold, stroke: alpha(T.box, 0.9), sw: 1.5, layer: 1, node: rec.i });
      if (n.start) lab(nx + nw - 8, ny + 14, 'START', 9, T.accent, { align: 'r', bold: true, node: rec.i, minK: 0.7, sub: true });
      var ic = st && (st.icon || st.image) && st.iconMode !== 'inside';
      X.addIcon(n, rec, nx + nw / 2, ny + nh / 2 - (ic ? 0 : nh * 0.12), Math.min(nw, nh) / 2 * (ic ? 0.95 : 1));
      if (ic) { var rr2 = S.rects[S.rects.length - 1]; rr2.fill = alpha(rr2.fill, 0.25); }
      nodeLabel(n, rec, 13);
    });
  }

  /* ---------------------------------------------------------------- Sankey pictures from NetflowSankey.layout */
  /** Color of one bar: the person's choice, else by group (each item its own color when there are no groups), else what the color mode says. */
  function sankeyColor(X, n) {
    var T = X.T, st = n._st, cb = X.o.colorBy || 'group', L = X.L;
    if (st && st.fill) return hex(st.fill);
    if (cb === 'odds') return X.endCol(n) || (n.end ? X.valCol(n.valence) : T.neutral);
    if (cb === 'group') {
      var gset = X.groupsSeen || (X.groupsSeen = new Set(L.nodes.map(function (q) { return q.group || ''; })));
      if (gset.size > 1 && n.group && n.group !== '(none)') return X.gcol(n.group);
      if (!X.idxOf) { X.idxOf = Object.create(null); L.nodes.slice().sort(function (a, b) { return a.layer - b.layer || a.y - b.y; }).forEach(function (q, i) { X.idxOf[q.id] = i; }); }
      return T.groups[X.idxOf[n.id] % T.groups.length];
    }
    var f = X.fillOf(n); return [f[0], f[1], f[2], 1];
  }
  function sankeyBands(X) {
    var S = X.S, L = X.L, T = X.T, K = L.sk, sk = X.o.sk || {}, mode = sk.color || 'target', base = sk.opacity === undefined ? 0.45 : sk.opacity, seen = Object.create(null);
    var look = function (ei) {
      if (seen[ei] !== undefined) return seen[ei];
      var e = L.edges[ei], a = L.pos[e.from], b = L.pos[e.to], r = null;
      if (e && a && b && !(a._st && a._st.hide) && !(b._st && b._st.hide)) {
        var lk = X.look(e, ei, { w: 1, color: [0, 0, 0, base], arrow: false });
        if (!lk.hide) {
          var ls = X.o.linkStyle ? X.o.linkStyle(e, ei) : null, ca = sankeyColor(X, a), cb = sankeyColor(X, b), c, c2 = null;
          var md = ls && ls.mode ? ls.mode : mode;
          if (md === 'source') c = ca; else if (md === 'gradient') { c = ca; c2 = cb; } else if (md === 'solid') c = alpha(T.line, 1); else if (md === 'group') c = ca; else c = cb;
          if (L.ch && L.ch.ecolor) c = lk.color;
          if (ls && ls.color) c = hex(ls.color);
          if (ls && ls.color2) c2 = hex(ls.color2);
          r = { c: c, c2: c2, a: ls && ls.opacity !== undefined ? ls.opacity : base, e: e };
        }
      }
      seen[ei] = r; return r;
    };
    K.bands.forEach(function (bd) {
      var lk = look(bd.edge); if (!lk) return;
      S.ribbons.push({ x0: bd.x0, y0a: bd.y0a, y0b: bd.y0b, x1: bd.x1, y1a: bd.y1a, y1b: bd.y1b, xm: bd.xm, color: alpha(lk.c, lk.a), color2: lk.c2 ? alpha(lk.c2, lk.a) : null, edge: bd.edge, from: bd.from, to: bd.to });
    });
    K.loops.forEach(function (lp) {
      var lk = look(lp.edge); if (!lk) return;
      S.curves.push({ P: lp.P, w: Math.max(lp.w, 1), color: alpha(lk.c, lk.a * 0.85), arrow: false, edge: lp.edge, from: lp.from, to: lp.to, back: true, dash: 0, loop: true });
    });
    /* amounts on the flows */
    if (X.o.edgeValueLabels) {
      var done = Object.create(null);
      K.bands.forEach(function (bd) {
        if (done[bd.edge]) return; var lk = look(bd.edge); if (!lk) return; var e = lk.e;
        var txt = e.widthV === e.widthV ? fmtNum(e.widthV) : '';
        var ls = X.o.linkStyle ? X.o.linkStyle(e, bd.edge) : null; if (ls && ls.label !== undefined && ls.label !== '') txt = ls.label;
        if (!txt) return; done[bd.edge] = 1;
        var thick = (bd.y0b - bd.y0a);
        X.lab(bd.x0 + 7, (bd.y0a + bd.y0b) / 2 + 4, clip(txt, 18), Math.max(9, Math.min(13, thick * 0.9)) * X.LC.links.scale, T.fg, { align: 'l', minK: 0.5, edge: bd.edge, from: bd.from, to: bd.to });
      });
    }
  }
  /** Total flow through an item in the data's own units (sum of the link amounts), or NaN. */
  function sankeyTotal(X, n) {
    if (!X.skTotals) {   /* every item's totals in one pass over the links (not one pass per item) */
      var tin = new Map(), tout = new Map();
      X.L.edges.forEach(function (e) { if (e.widthV !== e.widthV || e.kind === 'self') return; tin.set(e.to, (tin.get(e.to) || 0) + e.widthV); tout.set(e.from, (tout.get(e.from) || 0) + e.widthV); });
      X.skTotals = { tin: tin, tout: tout };
    }
    var hasIn = X.skTotals.tin.has(n.id), hasOut = X.skTotals.tout.has(n.id);
    return hasIn || hasOut ? Math.max(X.skTotals.tin.get(n.id) || 0, X.skTotals.tout.get(n.id) || 0) : NaN;
  }
  /* ---- Sankey value labels and notes (sk.valueLabel, sk.unit, sk.percentOf, notes); netflow-sankey's toSvg reads the same words */
  /** The grand total (what flows out of the items nothing flows into) and each column's total, once per picture. */
  function sankeySums(X) {
    if (X.skSums) return X.skSums;
    var all = 0, col = Object.create(null), L = X.L;
    L.nodes.forEach(function (n) {
      var t = sankeyTotal(X, n); if (t !== t) return;
      col[n.layer] = (col[n.layer] || 0) + t;
      if (!X.skTotals.tin.has(n.id)) all += t;
    });
    return (X.skSums = { all: all, col: col });
  }
  /** txt (the number v, written) with sk.unit: a money sign (or any unit without letters or digits) goes before ("$1,234"), a word after ("1,234 GWh"); sk.unitAt 'before' or 'after' decides it instead */
  function withUnit(txt, v, sk) {
    var u = sk && sk.unit !== undefined && sk.unit !== null ? String(sk.unit) : '';
    if (!u) return txt;
    var before = sk.unitAt ? sk.unitAt === 'before' : /^[^\sA-Za-z0-9]+$/.test(u) || /[$\u00a3\u20ac\u00a5]$/.test(u);
    if (!before) return txt + ' ' + u;
    return v < 0 && txt.charAt(0) === '-' ? '-' + u + txt.slice(1) : u + txt;
  }
  function pctText(part, whole) {
    if (!(whole > 0) || part !== part) return '';
    var p = 100 * part / whole;
    return (p > 0 && p < 0.1 ? '<0.1' : p >= 10 || p === 0 ? String(Math.round(p)) : String(Math.round(p * 10) / 10)) + '%';
  }
  /** The text sk.valueLabel puts with an item's name ('' for none): after the name for 'inline', on a second line for the rest */
  function sankeyValueText(X, n, sk, mode) {
    var tot = sankeyTotal(X, n); if (tot !== tot) return '';
    var val = withUnit(fmtNum(tot), tot, sk), sums, pct;
    if (mode !== 'percent' && mode !== 'both') return val;
    sums = sankeySums(X); pct = pctText(tot, sk.percentOf === 'column' ? sums.col[n.layer] : sums.all);   /* the sums only when a share is shown */
    return mode === 'percent' ? pct : pct ? val + ' (' + pct + ')' : val;
  }
  /** Note text with its live words filled in: {total}, {value:id}, {share:id}, {flow:from>to}, {top} (the biggest flow, "From \u2192 To, amount"), {topbox} (the biggest box, "Name, amount"). An unknown word stays as typed. */
  function noteWords(text, find, total, flowOf, top, sk, topbox) {
    return String(text === undefined || text === null ? '' : text).replace(/\{(total|topbox|top|value:[^{}]*|share:[^{}]*|flow:[^{}]*)\}/g, function (all, w) {
      var c = w.indexOf(':'), k = c < 0 ? w : w.slice(0, c), a = c < 0 ? '' : w.slice(c + 1).trim(), n, v;
      if (k === 'total') return withUnit(fmtNum(total), total, sk);
      if (k === 'top') return top || all;
      if (k === 'topbox') return topbox || all;
      if (k === 'flow') { v = flowOf(a); return v === v ? withUnit(fmtNum(v), v, sk) : all; }
      n = find(a); if (!n || n.v !== n.v) return all;
      return k === 'value' ? withUnit(fmtNum(n.v), n.v, sk) : pctText(n.v, total) || all;
    });
  }
  /** The nearest point of a box to (x, y): where a leader line meets it */
  function nearOnBox(x, y, b) { return [Math.max(b.x, Math.min(b.x + b.w, x)), Math.max(b.y, Math.min(b.y + b.h, y))]; }
  /** Notes on a Sankey picture: o.notes (or L.notes) = [{ text, x, y (0 to 1 across and down the picture), anchor (an item's id or name, or "from>to"), size, color, bold, align }].
      Drawn the Economist way: plain text, no box, and a thin line to the thing it is about. */
  function sankeyNotes(X) {
    var notes = X.o.notes || X.L.notes; if (!notes || !notes.length) return;
    var L = X.L, S = X.S, T = X.T, sk = X.o.sk || {}, W = L.width || 0, H = L.height || 0, byId = Object.create(null), byLabel = Object.create(null);
    var byKey = Object.create(null);   /* the data's own ids (n.nodeId; n.id is the engine's) */
    L.nodes.forEach(function (n) { byId[n.id] = n; if (n.nodeId !== undefined && !Object.prototype.hasOwnProperty.call(byKey, n.nodeId)) byKey[n.nodeId] = n; if (byLabel[n.label] === undefined) byLabel[n.label] = n; });
    var item = function (a) { var n = Object.prototype.hasOwnProperty.call(byKey, a) ? byKey[a] : Object.prototype.hasOwnProperty.call(byId, a) ? byId[a] : Object.prototype.hasOwnProperty.call(byLabel, a) ? byLabel[a] : null; return n ? { n: n, v: sankeyTotal(X, n) } : null; };
    var flowOf = function (a) {   /* "from>to": every '>' is tried, so names may hold one */
      var K = L.sk, i, j;
      for (i = a.indexOf('>'); i >= 0; i = a.indexOf('>', i + 1)) {
        var f = item(a.slice(0, i).trim()), t = item(a.slice(i + 1).trim()), bs = [], v = 0, any = false;
        if (!f || !t) continue;
        if (K && K.bands) for (j = 0; j < K.bands.length; j++) if (K.bands[j].from === f.n.id && K.bands[j].to === t.n.id) bs.push(K.bands[j]);
        L.edges.forEach(function (e) { if (e.from === f.n.id && e.to === t.n.id && e.widthV === e.widthV && e.kind !== 'self') { v += e.widthV; any = true; } });
        return { v: any ? v : NaN, bands: bs };
      }
      return null;
    };
    var top = '', best = -Infinity;
    L.edges.forEach(function (e) { if (e.widthV === e.widthV && e.kind !== 'self' && e.widthV > best && byId[e.from] && byId[e.to]) { best = e.widthV; top = byId[e.from].label + ' \u2192 ' + byId[e.to].label; } });
    if (top) top += ', ' + withUnit(fmtNum(best), best, sk);
    var topbox = '', bigB = -Infinity;
    L.nodes.forEach(function (n) { var v = sankeyTotal(X, n); if (v === v && v > bigB) { bigB = v; topbox = n.label + ', ' + withUnit(fmtNum(v), v, sk); } });   /* {topbox}: the biggest box (first one on a tie) */
    var total = sankeySums(X).all;
    notes.forEach(function (nt) {
      if (!nt || nt.text === undefined || nt.text === null || nt.text === '') return;
      var t = noteWords(nt.text, item, total, function (a) { var b = flowOf(a); return b ? b.v : NaN; }, top, sk, topbox);
      var x = (+nt.x || 0) * W, y = (+nt.y || 0) * H, size = +nt.size || 12, col = nt.color ? hex(nt.color) : T.fg;
      var al = nt.align === 'right' || nt.align === 'r' ? 'r' : nt.align === 'center' || nt.align === 'c' ? 'c' : 'l';
      S.labels.push({ x: x, y: y, t: t, size: size, color: col, align: al, bold: !!nt.bold, rot: 0, minK: 0, node: -1, note: true, bound: true, boundXY: true });
      if (nt.anchor === undefined || nt.anchor === null || nt.anchor === '') return;
      var a = String(nt.anchor), p = null, it = item(a), b;
      if (it) p = nearOnBox(x, y, it.n);
      else if ((b = flowOf(a)) && b.bands.length) { var bd = b.bands[0]; p = [bd.xm, (bd.y0a + bd.y0b + bd.y1a + bd.y1b) / 4]; }
      if (!p) return;
      var sy = p[1] > y ? y + 4 : y - size, sx = x, dx = p[0] - sx, dy = p[1] - sy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 4) return;
      var ex = p[0] - dx / d * 2, ey = p[1] - dy / d * 2;   /* stop just short of the thing */
      S.curves.push({ P: [sx, sy, sx + (ex - sx) / 3, sy + (ey - sy) / 3, sx + 2 * (ex - sx) / 3, sy + 2 * (ey - sy) / 3, ex, ey], w: 0.8, color: alpha(col, 0.75), arrow: false, edge: -1, from: null, to: null, note: true });
    });
  }
  function sankeyNode(X, n) {
    var S = X.S, L = X.L, T = X.T, st = n._st, sk = X.o.sk || {};
    if (st && st.hide) return;
    if (X.skLastCol === undefined) { X.skLastCol = 0; L.nodes.forEach(function (q) { if (q.layer > X.skLastCol) X.skLastCol = q.layer; }); }
    var lastCol = X.skLastCol;
    var rec = X.addNode(n, n.x, n.y, n.w, n.h), bc = sankeyColor(X, n);
    if (st && st.opacity !== undefined) bc = alpha(bc, st.opacity);
    S.rects.push({ x: n.x, y: n.y, w: n.w, h: n.h, r: Math.min(3, n.w / 2), fill: bc, stroke: st && st.stroke ? hex(st.stroke) : n.start ? T.accent : [0, 0, 0, 0], sw: st && st.stroke ? (st.sw === undefined ? 1.5 : st.sw) : n.start ? 2 : 0, layer: 1, node: rec.i });
    var side = (st && st.labelSide) || sk.labels || 'auto';
    var left = side === 'left' || (side === 'auto' && n.layer === 0 && lastCol > 0);
    var size = 14, text = X.tx(n), vm = sk.valueLabel || (sk.nodeValues ? 'under' : 'none'), vt = vm === 'none' ? '' : sankeyValueText(X, n, sk, vm), inl = vm === 'inline', cx = left ? n.x - 7 : n.x + n.w + 7;
    var col = X.labColor(n, bc), cy = n.y + n.h / 2, two = !!vt && !inl, al = left ? 'r' : 'l';
    /* a name in a middle column sits on its own outgoing bands: sk.midLabels 'halo' (a ring of the background color around the letters), 'plate' (a pale backing), 'above' (over the bar's top edge), or 'side' (beside the bar, plain); 'halo' is the default (owner's card, 2026.11.05) */
    var mid = !left && n.layer > 0 && n.layer < lastCol, how = mid ? (sk.midLabels || 'halo') : 'side', ex = how === 'halo' ? { halo: T.bg } : how === 'plate' ? { bg: true } : null;
    if (how === 'above') { cx = n.x + n.w / 2; cy = n.y - (two ? 22 : 11); al = 'c'; }
    var o1 = n.start ? { align: al, node: rec.i, minK: 0.2, bold: true, bound: true } : { align: al, node: rec.i, minK: 0.2, bound: true }, k1;
    if (ex) for (k1 in ex) o1[k1] = ex[k1];
    var l1 = X.lab(cx, cy + (two ? -1 : 4), (inl && vt ? clip(text, 30) + '\u2002' + vt : clip(text, 30)), size, col, o1);   /* 'inline': "Name 1,234" with a wide space between */
    if (two && l1) { var o2 = { align: al, node: rec.i, minK: 0.4, sub: true, bound: true }; if (ex) for (k1 in ex) o2[k1] = ex[k1]; X.lab(cx, cy + 12.5, vt, 10.5, T.muted, o2); }
  }

  function sankeyRibbons(X) {
    var S = X.S, L = X.L, T = X.T;
    var K = 420, outs = Object.create(null), ins = Object.create(null);
    L.edges.forEach(function (e, ei) { if (e.kind === 'fwd' && e.flow > 1e-6) { (outs[e.from] = outs[e.from] || []).push(ei); (ins[e.to] = ins[e.to] || []).push(ei); } });
    var y0 = Object.create(null), y1 = Object.create(null), th = Object.create(null);
    Object.keys(outs).forEach(function (id) {
      var a = L.pos[id], list = outs[id].sort(function (p, q) { var bp = L.pos[L.edges[p].to], bq = L.pos[L.edges[q].to]; return bp.y + bp.h / 2 - (bq.y + bq.h / 2); }), tot = 0;
      list.forEach(function (ei) { tot += L.edges[ei].flow; });
      var sc = Math.min(K, a.h / Math.max(tot, 1e-9)), y = a.y;
      list.forEach(function (ei) { var t = L.edges[ei].flow * sc; y0[ei] = y; th[ei] = Math.min(th[ei] === undefined ? t : th[ei], t); y += t; });
    });
    Object.keys(ins).forEach(function (id) {
      var b = L.pos[id], list = ins[id].sort(function (p, q) { var ap = L.pos[L.edges[p].from], aq = L.pos[L.edges[q].from]; return ap.y + ap.h / 2 - (aq.y + aq.h / 2); }), tot = 0;
      list.forEach(function (ei) { tot += L.edges[ei].flow; });
      var sc = Math.min(K, b.h / Math.max(tot, 1e-9)), y = b.y;
      list.forEach(function (ei) { var t = L.edges[ei].flow * sc; y1[ei] = y; th[ei] = Math.min(th[ei] === undefined ? t : th[ei], t); y += t; });
    });
    L.edges.forEach(function (e, ei) {
      var a = L.pos[e.from], b = L.pos[e.to];
      if (!a || !b) return;
      if (e.kind !== 'fwd' || y0[ei] === undefined || y1[ei] === undefined) {
        if (e.kind === 'self' || e.flow <= 1e-6) return;
        var ax = a.x + a.w, ay = a.y + a.h / 2, bx = b.x, by = b.y + b.h / 2;
        S.curves.push({ P: [ax, ay, ax + 60, ay - 70, bx - 60, by - 70, bx, by], w: 1.5, color: alpha(T.gold, 0.55), arrow: false, edge: ei, from: e.from, to: e.to, back: true });
        return;
      }
      var lk = X.look(e, ei, { w: 1, color: [0, 0, 0, 0.42], arrow: false });
      if (lk.hide) return;
      var t = Math.max(0.8, th[ei]), xa = a.x + a.w, xb = b.x, xm = (xa + xb) / 2;
      var c = X.endCol(b) || (b.end ? (b.valence === 'good' ? T.good : b.valence === 'bad' ? T.bad : T.neutral) : T.neutral);
      if (X.o.linkStyle || X.S.widthCh === '' && false) c = c;
      var ls = X.o.linkStyle ? X.o.linkStyle(e, ei) : null;
      if (ls && ls.color) c = hex(ls.color);
      else if (X.L.ch && X.L.ch.ecolor) c = lk.color;
      S.ribbons.push({ x0: xa, y0a: y0[ei], y0b: y0[ei] + t, x1: xb, y1a: y1[ei], y1b: y1[ei] + t, xm: xm, color: alpha(c, ls && ls.opacity !== undefined ? ls.opacity : 0.42), edge: ei, from: e.from, to: e.to });
    });
  }

  /* ---------------------------------------------------------------- arc view */
  function arcScene(X) {
    var S = X.S, L = X.L, T = X.T, lab = X.lab, addNode = X.addNode, fillOf = X.fillOf, valCol = X.valCol;
    var y0 = L.baseline, maxX = 0;
    L.nodes.forEach(function (n) { maxX = Math.max(maxX, n.cx); });
    S.curves.push({ P: [0, y0, (maxX + 30) / 3, y0, 2 * (maxX + 30) / 3, y0, maxX + 30, y0], w: 1, color: alpha(T.boxLine, 0.6), arrow: false, edge: -1, from: null, to: null });
    L.edges.forEach(function (e, ei) {
      var a = L.pos[e.from], b = L.pos[e.to];
      if (!a || !b || a === b) return;
      if ((a._st && a._st.hide) || (b._st && b._st.hide)) return;
      var xa = a.cx, xb = b.cx, dx = Math.abs(xb - xa), h = Math.min(dx * 0.5, y0 - 16), back = xb < xa;
      var k = h * 4 / 3, lk = X.look(e, ei, { w: Math.min(1.2 + Math.log2(e.count), 4), color: back ? alpha(T.gold, 0.55) : alpha(T.line, 0.45), arrow: false });
      if (lk.hide) return;
      S.curves.push({ P: [xa, y0, xa, y0 - k, xb, y0 - k, xb, y0], w: lk.w, color: lk.color, arrow: false, edge: ei, from: e.from, to: e.to, back: back, dash: lk.dash });
      var txt = X.linkText(e, lk);
      if (txt && X.LC.links.show && L.edges.length < 300) lab((xa + xb) / 2, y0 - h * 0.75 - 4, clip(txt, 24), 10 * X.LC.links.scale, T.muted, { minK: 0.9, edge: ei, bg: true });
    });
    L.nodes.forEach(function (n) {
      var st = n._st; if (st && st.hide) return;
      var sc = st && st.scale ? st.scale : 1, r = (5 + 6 * Math.sqrt(n.sizeK !== undefined ? n.sizeK : (n.traffic || 0))) * sc, rec = addNode(n, n.cx - r, y0 - r, 2 * r, 2 * r);
      var vc = n.end ? valCol(n.valence) : null, fill = n.start ? T.accent : fillOf(n).map(function (v, i) { return i < 3 ? v : Math.max(v, 0.9); });
      S.dots.push({ cx: n.cx, cy: y0, r: r, fill: fill, stroke: st && st.stroke ? hex(st.stroke) : vc || T.box, sw: st && st.sw !== undefined ? st.sw : vc ? 2.5 : 1.5, layer: 1, node: rec.i, kind: SHAPE_KIND[st && st.shape] === undefined ? 1 : SHAPE_KIND[st.shape] });
      X.addIcon(n, rec, n.cx, y0, r);
      lab(n.cx + 4, y0 + r + 10, clip(X.tx(n), 26), 11, X.labColor(n, fill), { align: 'l', rot: 60, node: rec.i, minK: 0.3 });
    });
  }

  /* ---------------------------------------------------------------- matrix view */
  function matrixScene(X) {
    var S = X.S, L = X.L, T = X.T, lab = X.lab, addNode = X.addNode, gcol = X.gcol;
    var cell = L.cell, head = L.head, n = L.nodes.length, big = n > 300, widthR = L.ch && L.ch.width && L.ch.width.n ? L.ch.width : null;
    S.matrix = { head: head, cell: cell, n: n, ids: [], at: new Map() };
    L.nodes.forEach(function (nd) { S.matrix.ids[nd.mi] = nd.id; });
    S.rects.push({ x: head, y: head, w: n * cell, h: n * cell, r: 0, fill: alpha(T.box, 0.6), stroke: alpha(T.boxLine, 0.8), sw: 1, layer: 0, node: -1 });
    L.nodes.forEach(function (nd) {
      var rec = addNode(nd, 0, head + nd.mi * cell, head + (nd.mi + 1) * cell, cell);
      S.rects.push({ x: head + nd.mi * cell, y: head + nd.mi * cell, w: cell, h: cell, r: 0, fill: alpha(T.muted, 0.18), stroke: [0, 0, 0, 0], sw: 0, layer: 0, node: -1 });
      var sz = Math.min(11, cell - 3), col = X.labColor(nd, null);
      lab(head - 6, head + nd.mi * cell + cell / 2 + sz / 3, clip(X.tx(nd), 26), sz, col, { align: 'r', node: rec.i, minK: big ? 0.9 : 0.25 });
      lab(head + nd.mi * cell + cell / 2 + sz / 3, head - 6, clip(X.tx(nd), 26), sz, col, { align: 'l', rot: -90, node: rec.i, minK: big ? 0.9 : 0.25 });
    });
    L.edges.forEach(function (e, ei) {
      var a = L.pos[e.from], b = L.pos[e.to];
      if (!a || !b) return;
      var back = e.kind === 'back' || e.kind === 'self', lk = X.look(e, ei, { w: 1, color: back ? alpha(T.gold, 0.9) : alpha(gcol(a.group), 0.95), arrow: false });
      if (lk.hide) return;
      var col = lk.color;
      if (widthR && e.widthV === e.widthV) col = alpha(col, 0.25 + 0.75 * Math.pow(Math.max(0, e.widthV) / (widthR.max || 1), 0.6));
      S.matrix.at.set(a.mi * L.nodes.length + b.mi, ei);
      S.rects.push({ x: head + b.mi * cell + 1, y: head + a.mi * cell + 1, w: cell - 2, h: cell - 2, r: Math.min(3, cell / 4), fill: col, stroke: [0, 0, 0, 0], sw: 0, layer: 1, node: -1, edge: ei, from: e.from, to: e.to });
    });
    lab(head + n * cell + 10, head + 12, 'rows are where a link starts, columns are where it goes', 10, T.muted, { align: 'l', minK: 0.3 });
  }

  /* ---------------------------------------------------------------- network view (2D with a fisheye lens, or 3D with a camera) */
  var FAST_MOVE_MIN = 600, FLAT_MIN = 2000;
  /** Moving items by hand on a big flat map: S.moveNodes(moves) puts the dots, icons, names and straight links of the moved items where they now belong, in place, and says what changed ({dots, curves}: lists of positions in S.dots and S.curves), so the page can send just those to the graphics card instead of building and sending the whole picture for every mouse move. Returns null when this picture cannot do it (a link that is not one plain straight piece, an arrow). The picture's outer box, pick grid and packed link store are left as they were: the page builds the picture again once the item is let go. moves: [[position in L.nodes, x, y], ...]. */
  function attachMove(S, L, FM, recs, idxOf, pad) {
    var adj = null, ok = null, LINE = new Array(8);
    function prepare() {
      var n = L.nodes.length, cnt = new Int32Array(n + 1), j, a, b, M, ends;
      if (!S.curveEnds || !S.curvesStraight || !S.curvesStraight()) return false;
      ends = S.curveEnds(idxOf); if (!ends) return false; M = ends.length >> 1;
      for (j = 0; j < M; j++) { cnt[ends[j * 2] + 1]++; cnt[ends[j * 2 + 1] + 1]++; }
      for (j = 0; j < n; j++) cnt[j + 1] += cnt[j];
      var fill = cnt.slice(0, n), list = new Int32Array(cnt[n]);
      for (j = 0; j < M; j++) { a = ends[j * 2]; b = ends[j * 2 + 1]; list[fill[a]++] = j; list[fill[b]++] = j; }
      adj = { start: cnt, list: list, ends: ends }; return true;
    }
    S.moveNodes = function (moves) {
      if (ok === null) ok = prepare();
      if (!ok) return null;
      var dots = new Set(), curves = new Set(), i, q, k, mv, n, rec, pr, r, d, ic, lb, j, c;
      for (i = 0; i < moves.length; i++) {
        mv = moves[i]; q = mv[0]; n = L.nodes[q]; pr = recs[q]; if (!n || !pr || pr.hide) continue;
        n.cx = mv[1]; n.cy = mv[2]; pr.px = n.cx; pr.py = n.cy; r = pr.r; rec = FM.box[q]; rec.x = n.cx - r; rec.y = n.cy - r;
        if (FM.dot[q] >= 0) { d = S.dots[FM.dot[q]]; d.cx = n.cx; d.cy = n.cy; dots.add(FM.dot[q]); }
        if (FM.chk[q] >= 0) { d = S.dots[FM.chk[q]]; d.cx = n.cx + r * 0.72; d.cy = n.cy - r * 0.72; dots.add(FM.chk[q]); }
        if (FM.ico[q] >= 0) { ic = S.icons[FM.ico[q]]; ic.cx = n.cx; ic.cy = n.cy; }
        lb = FM.lab[q]; if (lb) { lb.x = n.cx; lb.y = n.cy + r + 11; }
        for (k = adj.start[q]; k < adj.start[q + 1]; k++) curves.add(adj.list[k]);
      }
      curves.forEach(function (j) {
        var s = L.nodes[adj.ends[j * 2]], t = L.nodes[adj.ends[j * 2 + 1]], sr = recs[adj.ends[j * 2]].r, tr = recs[adj.ends[j * 2 + 1]].r;
        var dx = t.cx - s.cx, dy = t.cy - s.cy, dd = Math.sqrt(dx * dx + dy * dy) || 1, ex = t.cx - dx / dd * tr, ey = t.cy - dy / dd * tr, sx = s.cx + dx / dd * sr, sy = s.cy + dy / dd * sr;
        var P = LINE; P[0] = sx; P[1] = sy; P[2] = sx + (ex - sx) / 3; P[3] = sy + (ey - sy) / 3; P[4] = sx + 2 * (ex - sx) / 3; P[5] = sy + 2 * (ey - sy) / 3; P[6] = ex; P[7] = ey;
        S.setCurveLine(j, P, S.curveHasBox(j) ? [Math.min(sx, ex) - 12, Math.min(sy, ey) - 12, Math.max(sx, ex) + 12, Math.max(sy, ey) + 12] : null);
      });
      return { dots: dots, curves: curves };
    };
    /** After the last move (the drop): the outer box of the picture, the pick grid and the link hover index are worked out again for the new places, from the same lists and in the same way as building the picture does, so the whole picture does not have to be built again. False when this picture has parts the quick way does not know (the caller then builds it again). */
    S.settleMoves = function () {
      if (S.tagChips || S.ruler || S.polys.length) return false;
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      S.nodes.forEach(function (n) { if (n.x < x0) x0 = n.x; if (n.y < y0) y0 = n.y; if (n.x + n.w > x1) x1 = n.x + n.w; if (n.y + n.h > y1) y1 = n.y + n.h; });
      S.rects.forEach(function (r) { if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y; if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h; });
      S.dots.forEach(function (d) { if (d.cx - d.r < x0) x0 = d.cx - d.r; if (d.cy - d.r < y0) y0 = d.cy - d.r; if (d.cx + d.r > x1) x1 = d.cx + d.r; if (d.cy + d.r > y1) y1 = d.cy + d.r; });
      if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 100; y1 = 100; }
      S.x0 = x0 - pad; S.y0 = y0 - pad; S.w = x1 - x0 + 2 * pad; S.h = y1 - y0 + 2 * pad;
      S.gridStale = true; S.eidx = null;
      return true;
    };
  }
  /* each item's place when items are put in order of most links first (ties keep list order): a counting pass for whole-number link counts, the same order as the stable sort it stands for */
  function degRank(nodes) {
    var n = nodes.length, rk = new Array(n), dg = new Float64Array(n), mx = 0, i, d, ok = true;
    for (i = 0; i < n; i++) { d = nodes[i].deg; dg[i] = d; if (!(d >= 0 && d <= 1048576 && d === Math.floor(d))) ok = false; else if (d > mx) mx = d; }
    if (ok) {
      var start = new Int32Array(mx + 2);
      for (i = 0; i < n; i++) start[mx - dg[i] + 1]++;
      for (i = 1; i <= mx + 1; i++) start[i] += start[i - 1];
      for (i = 0; i < n; i++) rk[i] = start[mx - dg[i]]++;
      return rk;
    }
    var rank = nodes.map(function (x, q) { return q; }).sort(function (p, q) { return nodes[q].deg - nodes[p].deg; });
    rank.forEach(function (q, r) { rk[q] = r; });
    return rk;
  }
  function networkScene(X) {
    var S = X.S, L = X.L, T = X.T, o = X.o, lab = X.lab, addNode = X.addNode, fillOf = X.fillOf, valCol = X.valCol, gcol = X.gcol;
    var m = L.edges.length, arrows = m <= 500, a = X.autoA, n3 = !!L.is3d, cam = o.cam || { yaw: 0.6, pitch: 0.35, persp: 2.4 }, lens = !n3 && o.lens && o.lens.r > 0 ? o.lens : null;
    var PN = new Map(), list = [], i;
    /* turning a 3D map only changes the camera: what each item and link looks like is worked out once and kept in o.plan for the next picture */
    var P3 = n3 && o.plan ? (o.plan === true ? (L.__plan || (L.__plan = {})) : o.plan) : null, ST = null;
    /* the kept looks are only good for the same theme, palette, color mode and (for the built-in cache on L) label function */
    var planKey = (o.theme || 'light') + '|' + (o.palette || '') + '|' + (o.colorBy || 'group');
    /* a flat map rebuilt only because items moved or label sizes changed: o.lookPlan (owned by the caller, dropped by every other kind of change) keeps each link's look from the last picture */
    var LKP = !n3 && !(o.lens && o.lens.r) && o.lookPlan || null, LKA = null;
    if (LKP) { if (LKP.L !== L || LKP.m !== L.edges.length || LKP.key !== planKey) { LKP.L = L; LKP.m = L.edges.length; LKP.key = planKey; LKP.a = new Array(LKP.m); } LKA = LKP.a; }
    if (P3) { if (P3.L !== L || !P3.net || P3.key !== planKey || (o.plan === true && P3.lf !== o.labelFn)) { P3.L = L; P3.key = planKey; P3.lf = o.labelFn; P3.net = { nodes: new Array(L.nodes.length), edges: new Array(L.edges.length), rk: null, idxOf: null }; } ST = P3.net; }
    var cy3 = Math.cos(cam.yaw), sy3 = Math.sin(cam.yaw), cp3 = Math.cos(cam.pitch), sp3 = Math.sin(cam.pitch), R3 = L.radius3 || 300, D3 = R3 * (cam.persp || 2.4);
    var recs = new Array(L.nodes.length), nodeIds = new Array(L.nodes.length);
    /* a chart that draws its own shapes and has no links (L.dotFills) rarely asks for an item by name: the name table is then only filled when something does */
    var lazyPN = L.dotFills === true && !n3 && !ST && m === 0, needPN = function () { if (lazyPN) { lazyPN = false; for (var z = 0; z < recs.length; z++) PN.set(nodeIds[z], recs[z]); } return PN; };
    L.nodes.forEach(function (n, qi) {
      var st = n._st, r = n.w / 2 * (st && st.scale ? st.scale : 1), px = n.cx, py = n.cy, depth = 0, f = 1;
      if (n3) {
        var x = n.cx - L.c3[0], y = n.cy - L.c3[1], z = n.z || 0, x1 = x * cy3 + z * sy3, z1 = -x * sy3 + z * cy3, y2 = y * cp3 - z1 * sp3, z2 = y * sp3 + z1 * cp3;
        f = D3 / (D3 + z2); px = L.c3[0] + x1 * f; py = L.c3[1] + y2 * f; r *= f; depth = z2;
      } else if (lens) {
        var dx = px - lens.x, dy = py - lens.y, d = Math.hypot(dx, dy);
        if (d < lens.r && d > 1e-6) { var u = d / lens.r, g = ((lens.d + 1) * u) / (lens.d * u + 1), nd2 = g * lens.r; px = lens.x + dx / d * nd2; py = lens.y + dy / d * nd2; r *= Math.min(2.6, Math.max(1, nd2 / d) * 0.85 + 0.15); }
      }
      var rec = { n: n, px: px, py: py, r: r, depth: depth, f: f, hide: !!(st && st.hide), qi: qi };
      recs[qi] = rec; nodeIds[qi] = n.id; if (!ST && !lazyPN) PN.set(n.id, rec); list.push(rec);
    });
    if (n3) list.sort(function (p, q) { return q.depth - p.depth; });
    var dmin = Infinity, dmax = -Infinity; list.forEach(function (p) { if (p.depth < dmin) dmin = p.depth; if (p.depth > dmax) dmax = p.depth; });
    var fade = function (p) { return n3 && dmax > dmin ? 0.42 + 0.58 * (1 - (p.depth - dmin) / (dmax - dmin)) : 1; };
    list.forEach(function (p) { p.fd = fade(p); });
    /* which two items each link joins, as positions in L.nodes: looked up by name once, not on every picture */
    var ef = null, et = null;
    if (ST) {
      if (!ST.ef) {
        var im = new Map(); L.nodes.forEach(function (n, q) { im.set(n.id, q); });
        ST.ef = new Int32Array(m); ST.et = new Int32Array(m); ST.idxOf = im;
        L.edges.forEach(function (e, ei) { var a = im.get(e.from), b = im.get(e.to); ST.ef[ei] = a === undefined ? -1 : a; ST.et[ei] = b === undefined ? -1 : b; });
      }
      ef = ST.ef; et = ST.et;
    }
    /* group blobs */
    if (o.hulls && !n3) {
      var byG = new Map(); list.forEach(function (p) { if (p.hide) return; var g = p.n.group || ''; if (!byG.has(g)) byG.set(g, []); byG.get(g).push(p); });
      byG.forEach(function (ps, g) {
        if (ps.length < 3 || byG.size > 40) return;
        var pts = []; ps.forEach(function (p) { var rr = p.r + 16; for (var q = 0; q < 8; q++) { var an = q * Math.PI / 4; pts.push(p.px + rr * Math.cos(an), p.py + rr * Math.sin(an)); } });
        var h = hull(pts), cx = 0, cy = 0; for (var k2 = 0; k2 < h.length; k2 += 2) { cx += h[k2]; cy += h[k2 + 1]; } cx /= h.length / 2; cy /= h.length / 2;
        var c = gcol(g); S.polys.push({ pts: h, c: [cx, cy], fill: alpha(c, 0.13), stroke: alpha(c, 0.55), group: g });
        if (X.LC.groups.show) lab(cx, cy - 6, g || '(no group)', 18 * X.LC.groups.scale, mix(T.fg, c, 0.5), { bold: true, minK: 0.05, group: g, fixed: true });
      });
    } else if (X.LC.groups.show && !n3) {
      var cg = new Map(); list.forEach(function (p) { if (p.hide) return; var g = p.n.group || '', c = cg.get(g) || { x: 0, y: 0, k: 0 }; c.x += p.px; c.y += p.py; c.k++; cg.set(g, c); });
      cg.forEach(function (c, g) { if (c.k > 1 && cg.size <= 40) lab(c.x / c.k, c.y / c.k, g || '(no group)', 18 * X.LC.groups.scale, mix(T.fg, gcol(g), 0.5), { bold: true, minK: 0.05, group: g, fixed: true }); });
    }
    /* a big flat map (straight or bent links, with or without link rules, dashes and arrowheads) goes straight into typed lists (see S.flatLinks) */
    var looks = new Map();
    var FLAT = !n3 && !ST && o.flat !== false && m >= FLAT_MIN ? flatWriter(m, nodeIds) : null;
    L.edges.forEach(function (e, ei) {
      var s = ef ? (ef[ei] < 0 ? undefined : recs[ef[ei]]) : PN.get(e.from), t = et ? (et[ei] < 0 ? undefined : recs[et[ei]]) : PN.get(e.to);
      if (!s || !t || s === t || s.hide || t.hide) return;
      var sp = ST ? ST.edges[ei] : LKA ? LKA[ei] : undefined;
      if (sp === undefined) {
        var same0 = s.n.group && s.n.group === t.n.group, lk0;
        if (X.plainLook) {   /* no per-link rule, width or color value: links with the same group pair and count look alike, so they share one look */
          var gm = looks.get(same0 ? s.n.group : ''); if (!gm) looks.set(same0 ? s.n.group : '', gm = new Map());
          lk0 = gm.get(e.count); if (lk0 === undefined) gm.set(e.count, lk0 = X.look(e, ei, { w: Math.min(1 + Math.log2(e.count) * 0.4, 2.5), color: same0 ? alpha(gcol(s.n.group), a + 0.1) : alpha(T.line, a), arrow: arrows }));
        } else lk0 = X.look(e, ei, { w: Math.min(1 + Math.log2(e.count) * 0.4, 2.5), color: same0 ? alpha(gcol(s.n.group), a + 0.1) : alpha(T.line, a), arrow: arrows });
        sp = lk0.hide ? null : { lk: lk0, txt: X.linkText(e, lk0) };
        if (ST) ST.edges[ei] = sp; else if (LKA) LKA[ei] = sp;
      }
      if (!sp) return;
      var lk = sp.lk, dx = t.px - s.px, dy = t.py - s.py, d = Math.sqrt(dx * dx + dy * dy) || 1, r = t.r + (arrows ? HEAD * (n3 ? t.f : 1) : 0), ex = t.px - dx / d * r, ey = t.py - dy / d * r;
      var sx = s.px + dx / d * s.r, sy = s.py + dy / d * s.r, fd = n3 ? (s.fd + t.fd) / 2 : 1;
      var bend = lk.bend || 0, nx = -dy / d * bend * d * 0.5, ny = dx / d * bend * d * 0.5;
      var c1x = sx + (ex - sx) / 3 + nx, c1y = sy + (ey - sy) / 3 + ny, c2x = sx + 2 * (ex - sx) / 3 + nx, c2y = sy + 2 * (ey - sy) / 3 + ny;
      if (FLAT) {
        var fo = FLAT.n++, fp = fo * 8, fq = fo * 4, fc = lk.color;
        FLAT.P[fp] = sx; FLAT.P[fp + 1] = sy; FLAT.P[fp + 2] = c1x; FLAT.P[fp + 3] = c1y; FLAT.P[fp + 4] = c2x; FLAT.P[fp + 5] = c2y; FLAT.P[fp + 6] = ex; FLAT.P[fp + 7] = ey;
        FLAT.COL[fq] = fc[0]; FLAT.COL[fq + 1] = fc[1]; FLAT.COL[fq + 2] = fc[2]; FLAT.COL[fq + 3] = fc[3];
        FLAT.W[fo] = lk.w; FLAT.DASH[fo] = lk.dash || 0; FLAT.A[fo] = 1; FLAT.EDGE[fo] = ei; FLAT.FR[fo] = s.qi; FLAT.TO[fo] = t.qi; FLAT.FL[fo] = (bend ? 0 : 2) | 8 | 16;
        if (lk.arrow) flatArrow(FLAT, fo, t.px - dx / d * t.r, t.py - dy / d * t.r);   /* arrowheads are rare: kept out of the per-link path */
      } else S.curves.push({ P: [sx, sy, c1x, c1y, c2x, c2y, ex, ey], w: n3 ? lk.w * ((s.f + t.f) / 2) : lk.w, color: n3 ? alpha(lk.color, lk.color[3] * fd) : lk.color, arrow: lk.arrow, line: !bend, tip: lk.arrow ? [t.px - dx / d * t.r, t.py - dy / d * t.r] : undefined, edge: ei, from: e.from, to: e.to, dash: lk.dash });
      var txt = sp.txt;
      if (txt && X.LC.links.show && m < 600) lab((sx + ex) / 2, (sy + ey) / 2 - 4, clip(txt, 24), 10 * X.LC.links.scale, T.muted, { minK: 0.9, edge: ei, bg: true });
      else if (!txt && o.edgeValueLabels && e.widthV === e.widthV && m < 600) lab((sx + ex) / 2, (sy + ey) / 2 - 4, fmtNum(e.widthV), 10 * X.LC.links.scale, T.muted, { minK: 0.7, edge: ei, bg: true });
    });
    if (FLAT) { FLAT.M = FLAT.n; S.flatPending = FLAT; }   /* curveStore takes it over when the scene is finished */
    var rk, idxOf;
    if (ST && ST.rk) { rk = ST.rk; idxOf = ST.idxOf; }
    else {
      rk = degRank(L.nodes);
      if (ST && ST.idxOf) idxOf = ST.idxOf; else if (ST) { idxOf = new Map(); L.nodes.forEach(function (n, q) { idxOf.set(n.id, q); }); } else idxOf = null;   /* without a kept plan, PN (name to record, the last one winning the same way) answers the same question */
      if (ST) { ST.rk = rk; ST.idxOf = idxOf; }
    }
    /* What moving one item by hand needs (see S.moveNodes below): where each item's dot, choke dot, icon and name sit in the lists. Only for a big flat map of plain straight links with no arrows, hulls, group names or fisheye, where building the whole picture again for every mouse move is the slow part. */
    var FM = !n3 && !lens && !o.hulls && m >= FAST_MOVE_MIN && !X.LC.groups.show && !ST ? { dot: new Int32Array(L.nodes.length).fill(-1), chk: new Int32Array(L.nodes.length).fill(-1), ico: new Int32Array(L.nodes.length).fill(-1), lab: new Array(L.nodes.length), box: new Array(L.nodes.length) } : null;
    var NOD = L.dotFills === true && !n3 && !ST ? (S.dotFills = []) : null;   /* L.dotFills (set by a chart that draws its own shapes): the colors go in S.dotFills, by item record, and the dots that would be zero-size are not built */
    var topN = X.LC.items.topN, recOf = n3 && ST ? new Int32Array(L.nodes.length).fill(-1) : null, dotOf = recOf ? new Int32Array(L.nodes.length).fill(-1) : null;
    /* one item's name under it: the same call for a normal picture and for a turn frame */
    var boxLine = alpha(T.box, 0.9), solidM = new Map(), solidOf = function (c) { var v = solidM.get(c); if (v === undefined) solidM.set(c, v = [c[0], c[1], c[2], Math.max(c[3], 0.92)]); return v; };   /* the fill with at least 0.92 opacity, made once per fill array */
    var emitLabel = function (n, q, np, rec, px, py, r, f, fd) {
      if (!X.LC.items.show && !(n._st && n._st.labelShow)) return null;   /* the name cannot show (lab() would say no): skip working out its look */
      var rnk = rk[q], showTop = topN && rnk < topN, fill = n3 ? alpha(np.fill, np.fill[3] * fd) : np.fill;
      return lab(px, py + r + 11 * (n3 ? f : 1), np.text, 11 * (n3 ? Math.max(0.7, f) : 1), np.col || X.labColor(n, fill), { node: rec.i, minK: showTop ? 0.05 : 0.22 * (1 + rnk / 35), bold: rnk < 8 });
    };
    list.forEach(function (p) {
      var n = p.n, st = n._st, r = p.r; if (p.hide) return;
      var rec = addNode(n, p.px - r, p.py - r, 2 * r, 2 * r), q, fd = p.fd, np;
      if (NOD && !FM && !(X.LC.items.show || (st && st.labelShow)) && !(st && (st.icon || st.image) && st.iconMode !== 'inside')) {   /* an item the caller draws itself, with no name and no picture in place of its dot: only its color is wanted, so no look record and no lookup by name */
        NOD[rec.i] = n.start ? mix(fillOf(n), T.accent, 0.7) : solidOf(fillOf(n));
        if (n.choke) S.dots.push({ cx: p.px + r * 0.72, cy: p.py - r * 0.72, r: Math.max(2.5, r * 0.3), fill: T.gold, stroke: alpha(T.box, 0.9), sw: 1, layer: 1, node: rec.i });
        X.addIcon(n, rec, p.px, p.py, r); return;
      }
      q = idxOf ? idxOf.get(n.id) : needPN().get(n.id).qi; np = ST ? ST.nodes[q] : undefined;
      if (recOf) { recOf[q] = rec.i; dotOf[q] = S.dots.length; }
      if (np === undefined) {
        var vc0 = n.end ? valCol(n.valence) : null, fill0 = n.start ? mix(fillOf(n), T.accent, 0.7) : solidOf(fillOf(n)), kind0 = SHAPE_KIND[st && st.shape]; if (kind0 === undefined) kind0 = 1;
        np = { fill: fill0, kind: kind0, replace: !!(st && (st.icon || st.image) && st.iconMode !== 'inside'), stroke: st && st.stroke ? hex(st.stroke) : n.start ? T.accent : vc0 || boxLine, sw: st && st.sw !== undefined ? st.sw : n.start ? 3 : vc0 ? 2.5 : 1.2, text: '', col: null };
        if (ST || X.LC.items.show || (st && st.labelShow)) { np.text = clip(X.tx(n), 24); np.col = X.LC.items.color === 'fill' ? null : X.labColor(n, fill0); }   /* a name that cannot show needs no text or color (a kept 3D plan always gets them) */
        if (ST) ST.nodes[q] = np;
      }
      var fill = n3 ? alpha(np.fill, np.fill[3] * fd) : np.fill, kind = np.kind, replace = np.replace;
      if (FM) { FM.dot[q] = S.dots.length; FM.box[q] = rec; }
      if (NOD) { NOD[rec.i] = fill; if (!replace && !(X.LC.items.show || (st && st.labelShow))) { if (n.choke) S.dots.push({ cx: p.px + r * 0.72, cy: p.py - r * 0.72, r: Math.max(2.5, r * 0.3), fill: T.gold, stroke: alpha(T.box, 0.9), sw: 1, layer: 1, node: rec.i }); X.addIcon(n, rec, p.px, p.py, r); return; } }   /* items the caller draws itself: no dot record, only the color it would have had */
      S.dots.push({ cx: p.px, cy: p.py, r: r, fill: replace ? alpha(fill, 0.15) : fill, stroke: np.stroke, sw: np.sw, layer: 1, node: rec.i, kind: kind });
      if (n.choke) { if (FM) FM.chk[q] = S.dots.length; S.dots.push({ cx: p.px + r * 0.72, cy: p.py - r * 0.72, r: Math.max(2.5, r * 0.3), fill: T.gold, stroke: alpha(T.box, 0.9), sw: 1, layer: 1, node: rec.i }); }
      if (FM) FM.ico[q] = S.icons.length;
      X.addIcon(n, rec, p.px, p.py, r);
      if (FM && FM.ico[q] === S.icons.length) FM.ico[q] = -1;
      var lbl = emitLabel(n, q, np, rec, p.px, p.py, r, p.f, fd); if (FM) FM.lab[q] = lbl;
    });
    if (FM && !idxOf) { idxOf = new Map(); L.nodes.forEach(function (n, q) { idxOf.set(n.id, q); }); }
    if (FM) attachMove(S, L, FM, recs, idxOf, PICTURE_PAD);
    if (recOf && o.rig && S.icons.length === 0 && m >= (o.rigMin === undefined ? RIG_MIN_LINKS : o.rigMin)) {
      if (ST.rig === undefined) ST.rig = makeRig(L, ST, T, idxOf, rk);
      if (ST.rig) attachTurn(X, ST.rig, { recOf: recOf, dotOf: dotOf, np: ST.nodes, idxOf: idxOf, rk: rk, emitLabel: emitLabel, cam: cam, R3: R3, topN: topN });
    }
  }

  /* ---------------------------------------------------------------- turning a big 3D map on the graphics card */
  var RIG_MIN_LINKS = 1500;
  /**
   * The parts of a big 3D map that do not change while it turns: where each item sits in space, how it looks, which two items each link joins and how it looks.
   * The graphics card is given these once; for each new angle it works out the screen places itself (src/render.js). Returns null when this map cannot be drawn
   * that way (bent, dashed or arrow-headed links; fewer than a few links), and the ordinary picture is used instead.
   */
  var RIG_ID = 0;
  function makeRig(L, ST, T, idxOf, rk) {
    var N = L.nodes.length, nodeF = new Float32Array(N * 16), pos = new Float64Array(N * 4), hid = new Uint8Array(N), chk = new Uint8Array(N), c3 = L.c3 || [0, 0], q, ei;
    for (q = 0; q < N; q++) {
      var n = L.nodes[q], st = n._st, np = ST.nodes[q], o = q * 16;
      pos[q * 4] = n.cx - c3[0]; pos[q * 4 + 1] = n.cy - c3[1]; pos[q * 4 + 2] = n.z || 0; pos[q * 4 + 3] = n.w / 2 * (st && st.scale ? st.scale : 1);
      if (st && st.hide) { hid[q] = 1; continue; }
      if (!np) return null;
      for (var i = 0; i < 3; i++) { nodeF[o + i] = pos[q * 4 + i]; }
      nodeF[o + 3] = pos[q * 4 + 3];
      for (i = 0; i < 4; i++) { nodeF[o + 4 + i] = np.fill[i]; nodeF[o + 8 + i] = np.stroke[i]; }
      chk[q] = n.choke ? 1 : 0;
      nodeF[o + 12] = np.sw; nodeF[o + 13] = np.kind; nodeF[o + 14] = (np.replace ? 1 : 0) + (n.choke ? 2 : 0); nodeF[o + 15] = 0;
    }
    var rows = [];
    for (ei = 0; ei < L.edges.length; ei++) {
      var e = L.edges[ei], a = idxOf.get(e.from), b = idxOf.get(e.to);
      if (a === undefined || b === undefined || a === b || hid[a] || hid[b]) continue;
      var sp = ST.edges[ei];
      if (sp === undefined) return null;
      if (!sp) continue;
      var lk = sp.lk;
      if (lk.bend || lk.dash || lk.arrow) return null;
      rows.push(a, b, lk.w, lk.color[0], lk.color[1], lk.color[2], lk.color[3], ei);
    }
    var M = rows.length / 8, edgeF = new Float32Array(M * 8), edgeIdx = new Int32Array(M);
    for (var k = 0; k < M; k++) { var r = k * 8; edgeF[r] = rows[r]; edgeF[r + 1] = rows[r + 1]; edgeF[r + 2] = rows[r + 2]; edgeF[r + 3] = 0; edgeF[r + 4] = rows[r + 3]; edgeF[r + 5] = rows[r + 4]; edgeF[r + 6] = rows[r + 5]; edgeF[r + 7] = rows[r + 6]; edgeIdx[k] = rows[r + 7]; }
    /* what the card reads per link: both ends' places and sizes copied in (they never change, only the angle does), then the width, then the color; so drawing a link needs no second look-up */
    var edgeG = new Float32Array(M * 16);
    for (k = 0; k < M; k++) { var r2 = k * 8, g = k * 16, ia = edgeF[r2] * 16, ib = edgeF[r2 + 1] * 16; for (var c = 0; c < 4; c++) { edgeG[g + c] = nodeF[ia + c]; edgeG[g + 4 + c] = nodeF[ib + c]; edgeG[g + 12 + c] = edgeF[r2 + 4 + c]; } edgeG[g + 8] = edgeF[r2 + 2]; }
    var byRank = []; for (q = 0; q < N; q++) if (!hid[q]) byRank.push(q);
    byRank.sort(function (p1, p2) { return rk[p1] - rk[p2]; });
    return { id: ++RIG_ID, n: N, m: M, pos: pos, nodeF: nodeF, edgeF: edgeF, edgeG: edgeG, edgeIdx: edgeIdx, hid: hid, chk: chk, byRank: Int32Array.from(byRank), c3: c3 };
  }
  /** What the person has done to the drawing (dimmed, selected, marked), for the graphics card: one row per item and per link, read from the styled lists of the last full picture. */
  function rigStyle(S) {
    var rig = S.rig, N = rig.n, M = rig.m, ns = new Float32Array(N * 8), es = new Float32Array(M * 4), q, k;
    for (q = 0; q < N; q++) {
      var rec = S.nodes[S.turnMap.recOf[q]];
      ns[q * 8] = rec && rec.a !== undefined ? rec.a : 1;
      if (rec && rec.ring) { ns[q * 8 + 1] = 1; ns[q * 8 + 4] = rec.ring[0]; ns[q * 8 + 5] = rec.ring[1]; ns[q * 8 + 6] = rec.ring[2]; ns[q * 8 + 7] = rec.ring[3]; }
    }
    for (k = 0; k < M; k++) { var c = S.curves[k]; es[k * 4] = c.a === undefined ? 1 : c.a; es[k * 4 + 1] = c.base && c.color !== c.base.color ? 1 : 0; }
    return { node: ns, edge: es };
  }
  /** Adds S.turnTo(cam, k): puts a picture of the same map from another angle on the graphics card with almost no work here (a depth order and the few visible names). */
  function attachTurn(X, rig, M) {
    var S = X.S, L = X.L, T = X.T, o = X.o, N = rig.n, cam = M.cam, R3 = M.R3, c3 = rig.c3, lab = X.lab;
    var PX = new Float64Array(N), PY = new Float64Array(N), PR = new Float64Array(N), PF = new Float64Array(N), PD = new Float64Array(N);
    var keys = new Uint32Array(N), ia = new Uint32Array(N), ib = new Uint32Array(N), cnt = new Uint32Array(2048), f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
    var seq = new Uint32Array(N * 2), mask = new Uint8Array(N), fixedMin = X.LC.items.fixedMin, rankOf = new Uint32Array(N), lpool = new Array(N), lk = new Float64Array(N), qOfRec = new Int32Array(S.nodes.length).fill(-1);
    for (var qi = 0; qi < N; qi++) if (M.recOf[qi] >= 0) qOfRec[M.recOf[qi]] = qi;
    S.rig = rig; S.turnMap = M; S.styleVer = (S.styleVer || 0);
    /* brings the item records up to date with the last angle (in record order, which walks memory in a line) */
    S.syncRecs = function () {
      if (!S.recStale) return; S.recStale = false;
      var recs = S.nodes;
      for (var ri = 0; ri < recs.length; ri++) { var qr = qOfRec[ri]; if (qr < 0) continue; var rc0 = recs[ri], r0 = PR[qr]; rc0.x = PX[qr] - r0; rc0.y = PY[qr] - r0; rc0.w = rc0.h = 2 * r0; rc0.o = rankOf[qr]; }
    };
    S.turnTo = function (cam2, kmax) {
      var c = cam2 || cam, cy3 = Math.cos(c.yaw), sy3 = Math.sin(c.yaw), cp3 = Math.cos(c.pitch), sp3 = Math.sin(c.pitch), D3 = R3 * (c.persp || 2.4), pos = rig.pos, q, dmin = Infinity, dmax = -Infinity;
      for (q = 0; q < N; q++) {
        var x = pos[q * 4], y = pos[q * 4 + 1], z = pos[q * 4 + 2], x1 = x * cy3 + z * sy3, z1 = -x * sy3 + z * cy3, y2 = y * cp3 - z1 * sp3, z2 = y * sp3 + z1 * cp3, f = D3 / (D3 + z2);
        PX[q] = c3[0] + x1 * f; PY[q] = c3[1] + y2 * f; PR[q] = pos[q * 4 + 3] * f; PF[q] = f; PD[q] = z2;
        if (z2 < dmin) dmin = z2; if (z2 > dmax) dmax = z2;
      }
      /* back to front, as the ordinary picture sorts (farthest first, ties in item order): a stable radix sort on the depth */
      for (q = 0; q < N; q++) { f32[0] = -PD[q]; var b = u32[0]; keys[q] = (b & 0x80000000) ? ~b >>> 0 : (b | 0x80000000) >>> 0; ia[q] = q; }
      var src = ia, dst = ib, pass, sh;
      for (pass = 0; pass < 3; pass++) {
        sh = pass * 11; cnt.fill(0);
        for (q = 0; q < N; q++) cnt[(keys[src[q]] >>> sh) & 2047]++;
        for (q = 0, b = 0; q < 2048; q++) { var t = cnt[q]; cnt[q] = b; b += t; }
        for (q = 0; q < N; q++) { var id = src[q]; dst[cnt[(keys[id] >>> sh) & 2047]++] = id; }
        var sw = src; src = dst; dst = sw;
      }
      var ord = src, ns = 0, fadeOn = dmax > dmin, inv = fadeOn ? 1 / (dmax - dmin) : 0, recs = S.nodes;
      for (q = 0; q < N; q++) {
        var it = ord[q]; rankOf[it] = q; if (rig.hid[it]) continue;
        seq[ns++] = it * 2; if (rig.chk[it]) seq[ns++] = it * 2 + 1;
      }
      S.recStale = true;   /* the item records (places and paint rank) are brought up to date only when something reads them: picking, selecting, centering (S.syncRecs) */
      /* the names that can be seen at this zoom (the ordinary picture makes all of them and the drawing skips the small ones) */
      S.labels = []; mask.fill(0);
      var byRank = rig.byRank, topN = M.topN, i, kk = kmax || 1;
      for (i = 0; i < byRank.length; i++) {
        var qq = byRank[i], rnk = M.rk[qq], mk = topN && rnk < topN ? 0.05 : 0.22 * (1 + rnk / 35);
        if (fixedMin !== undefined) mk = Math.min(mk, fixedMin);
        if (mk > kk) { if (fixedMin === undefined) break; else continue; }
        mask[qq] = 1;
      }
      for (q = 0; q < N; q++) {
        var iq = ord[q]; if (!mask[iq] || rig.hid[iq]) continue;
        var lp = lpool[iq];
        if (lp) {   /* seen before: only the place and the size change with the angle, so the same label object is moved (no new objects per picture) */
          lp.x = PX[iq]; lp.y = PY[iq] + PR[iq] + 11 * PF[iq]; lp.size = lk[iq] * (PF[iq] > 0.7 ? PF[iq] : 0.7); S.labels.push(lp); continue;
        }
        var rc = recs[M.recOf[iq]], fd = fadeOn ? 0.42 + 0.58 * (1 - (PD[iq] - dmin) / (dmax - dmin)) : 1, np = M.np[iq], nb = S.labels.length;
        M.emitLabel(L.nodes[iq], iq, np, rc, PX[iq], PY[iq], PR[iq], PF[iq], fd);
        /* a label whose color does not change with the fade (the usual case) is kept for the next picture */
        if (lp === undefined) { var made = S.labels.length > nb ? S.labels[nb] : null; if (made && np.col) { lpool[iq] = made; lk[iq] = made.size / (PF[iq] > 0.7 ? PF[iq] : 0.7); } else lpool[iq] = null; }
      }
      S.labels.forEach(function (l) { var rr = recs[l.node]; l.a = rr && rr.a !== undefined ? rr.a : 1; });
      S.gridStale = true;
      var prev = S.turn;
      S.turn = { on: true, ver: prev ? prev.ver + 1 : 1, seq: seq, nseq: ns, cy: cy3, sy: sy3, cp: cp3, sp: sp3, c3x: c3[0], c3y: c3[1], D3: D3, fadeOn: fadeOn ? 1 : 0, dmin: dmin, inv: inv, kmax: kk, cam: { yaw: c.yaw, pitch: c.pitch, persp: c.persp }, gold: T.gold, boxS: alpha(T.box, 0.9), accent: T.accent };
      return S.turn;
    };
  }

  /* ---------------------------------------------------------------- story shape */
  function shapeScene(X) {
    var S = X.S, L = X.L, T = X.T, lab = X.lab, addNode = X.addNode;
    var segs = L.segs, y = 0, W = 340;
    var box = function (id, label) {
      var rec = addNode({ id: 'shape:' + id, nodeId: id, label: label, deg: 0 }, 0, y, W, 46);
      S.rects.push({ x: 0, y: y, w: W, h: 46, r: 12, fill: alpha(T.gold, 0.22), stroke: T.gold, sw: 2.5, layer: 1, node: rec.i });
      lab(W / 2, y + 28, clip(label, 38), 14, T.fg, { bold: true, node: rec.i });
      y += 46;
    };
    var join = function (h) { S.curves.push({ P: [W / 2, y, W / 2, y + h / 3, W / 2, y + 2 * h / 3, W / 2, y + h], w: 2.5, color: alpha(T.line, 0.7), arrow: false, edge: -1, from: null, to: null }); y += h; };
    if (!segs.length) { lab(W / 2, 30, 'This map has no choke points yet, so there is no shape to show.', 13, T.muted, {}); return; }
    segs.forEach(function (s, i) {
      if (i === 0) { box(s.fromId, s.fromLabel); }
      join(16);
      var e = s.endings, lines = [s.pattern, s.routes > 1 ? s.routes.toLocaleString('en-US') + ' different routes' : s.pages.length ? 'one route' : 'a direct step', s.pages.length + ' page' + (s.pages.length === 1 ? '' : 's') + ' in between' + (e.good + e.bad + e.neutral ? ' · endings: ' + e.good + ' good, ' + e.bad + ' bad, ' + e.neutral + ' other' : '')];
      var h = 80;
      S.rects.push({ x: 24, y: y, w: W - 48, h: h, r: 10, fill: alpha(T.box, 0.95), stroke: T.boxLine, sw: 1.2, layer: 1, node: -1 });
      lab(W / 2, y + 24, clip(lines[0], 52), 13, T.fg, { bold: true });
      lab(W / 2, y + 45, lines[1], 12, T.muted, {});
      lab(W / 2, y + 64, clip(lines[2], 60), 11, T.muted, {});
      y += h; join(16);
      if (s.toId) box(s.toId, s.toLabel); else { lab(W / 2, y + 22, 'the story branches out to its endings from here', 12, T.muted, {}); y += 36; }
    });
  }

  /* ---------------------------------------------------------------- drawing state: selection, neighbors, marks, pins */
  /**
   * st: { focus: Set of node ids kept bright (null = all), edges: Set of edge indices kept bright (null = derived from focus),
   *       sel: Set of selected node ids, selEdges: Set of selected edge indices, marks: Map id -> '#hex' (highlight color), dimTo: 0.22 }
   */
  function style(S, st) {
    st = st || {};
    var focus = st.focus && st.focus.size ? st.focus : null, sel = st.sel || null, selE = st.selEdges || null, marks = st.marks || null, dimTo = st.dimTo === undefined ? 0.22 : st.dimTo;
    var edgeBright = function (c) {
      if (c.from === null || c.from === undefined || c.edge === undefined || c.edge < 0) return true;
      if (st.edges) return st.edges.has(c.edge);
      if (!focus) return true;
      return focus.has(c.from) && focus.has(c.to);
    };
    S.nodes.forEach(function (n) { n.a = !focus || focus.has(n.key) ? 1 : dimTo; n.ring = sel && sel.has(n.key) ? S.theme.accent : marks && marks.get(n.key) ? hex(marks.get(n.key)) : null; });
    S.styleVer = (S.styleVer || 0) + 1;
    var remember = function (o, keys) { if (!o.base) { o.base = {}; keys.forEach(function (k) { o.base[k] = o[k]; }); } };
    var ring = function (o, node) {
      remember(o, ['stroke', 'sw']);
      var id = S.nodes[node] && S.nodes[node].key, mk = marks && marks.get(id);
      if (sel && sel.has(id)) { o.stroke = S.theme.accent; o.sw = Math.max(o.base.sw, 4); }
      else if (mk) { o.stroke = hex(mk); o.sw = Math.max(o.base.sw, 4); }
      else { o.stroke = o.base.stroke; o.sw = o.base.sw; }
    };
    S.rects.forEach(function (r) {
      if (r.node >= 0 && S.nodes[r.node] && r.layer === 1) ring(r, r.node);
      r.a = r.node >= 0 && S.nodes[r.node] ? S.nodes[r.node].a : r.from !== undefined ? (edgeBright(r) ? 1 : 0.08) : 1;
    });
    var RT = S.rectsT;
    if (RT) {   /* the typed tiles: the same ring and dimming the objects above get */
      if (!RT.base) RT.base = { sw: RT.sw.slice(), stroke: RT.stroke.slice() };
      var strokeIx = function (key, c) { if (!RT.sk) RT.sk = new Map(); var k = RT.sk.get(key); if (k === undefined) { k = RT.strokes.length; RT.strokes.push(c); RT.sk.set(key, k); } return k; }, nd, id, mk, i;   /* one table entry per color, however often style() runs */
      for (i = 0; i < RT.n; i++) {
        nd = RT.node[i] >= 0 ? S.nodes[RT.node[i]] : null;
        if (nd) {
          id = nd.key; mk = marks && marks.get(id);
          if (sel && sel.has(id)) { RT.stroke[i] = strokeIx('accent', S.theme.accent); RT.sw[i] = Math.max(RT.base.sw[i], 4); }
          else if (mk) { RT.stroke[i] = strokeIx('m' + mk, hex(mk)); RT.sw[i] = Math.max(RT.base.sw[i], 4); }
          else { RT.stroke[i] = RT.base.stroke[i]; RT.sw[i] = RT.base.sw[i]; }
          RT.a[i] = nd.a;
        } else RT.a[i] = 1;
      }
    }
    S.dots.forEach(function (d) { if (d.node >= 0 && S.nodes[d.node] && d.r > 4 && d.fill[3] > 0.1 && !d.isMark) ring(d, d.node); d.a = d.node >= 0 && S.nodes[d.node] ? S.nodes[d.node].a : 1; });
    S.icons.forEach(function (ic) { ic.a = ic.node >= 0 && S.nodes[ic.node] ? S.nodes[ic.node].a : 1; });
    S.labels.forEach(function (l) { l.a = l.node >= 0 && S.nodes[l.node] ? S.nodes[l.node].a : (l.edge !== undefined && S.curveCount() ? 1 : 1); });
    var pkd = S.curveFlat && !(selE && selE.size) ? S.curveFlat() : null;
    if (pkd) {   /* packed links (a big flat map): the same rule, written straight into the lists */
      var pA = pkd.A, pFL = pkd.FL, pW = pkd.W, pBW = pkd.BW, pE = pkd.EDGE, pF = pkd.FR, pT = pkd.TO, pI = pkd.ids, pi, pf;
      for (pi = 0; pi < pkd.M; pi++) {
        pf = pFL[pi]; if (pf & 4) { pW[pi] = pBW[pi]; pf &= ~4; }
        pA[pi] = (pE[pi] < 0 || (st.edges ? st.edges.has(pE[pi]) : !focus || (focus.has(pI[pF[pi]]) && focus.has(pI[pT[pi]])))) ? 1 : 0.08;
        pFL[pi] = pf & ~8;
      }
    } else S.curves.forEach(function (c) {
      var on = selE && c.edge >= 0 && selE.has(c.edge);
      if (!c.base) {   /* a link nobody has changed yet is its own base: no saved copy until it is first lit (100,000 items: 13 MB less garbage a picture) */
        if (!on) { c.a = edgeBright(c) ? 1 : 0.08; return; }
        remember(c, ['w', 'color']);
      }
      c.w = on ? Math.max(c.base.w * 1.8, c.base.w + 2) : c.base.w;
      c.color = on ? S.theme.accent : c.base.color;
      c.a = on ? 1 : (edgeBright(c) ? 1 : 0.08);
    });
    S.ribbons.forEach(function (c) { var on = selE && c.edge >= 0 && selE.has(c.edge); c.a = on ? 1 : (edgeBright(c) ? 1 : 0.08); });
    S.polys.forEach(function (p) { p.a = focus && p.group !== undefined ? 0.5 : 1; });
    return S;
  }
  function restyle(S, sel, hot) {
    var on = !!(sel && sel.size), focus = on ? sel : null, edges = null;
    if (on && hot) { edges = new Set(); S.eachCurve(function (c) { if (c.edge >= 0 && (c.from === hot || c.to === hot)) edges.add(c.edge); }); S.ribbons.forEach(function (c) { if (c.from === hot || c.to === hot) edges.add(c.edge); }); }
    return style(S, { focus: focus, edges: edges });
  }

  /**
   * Title block (the owner's cards, 2026.11.01 and 2026.11.05): o.title (bold, left), o.subtitle (lighter, under it) and o.source (small, under the picture) are text and appear only when given.
   * o.frame: true (or theme 'editorial') adds the Economist frame: a small red tag top-left, with the source under the picture and no rule above it (opt-in, owner's cards 2026.11.05 and 2026.11.07).
   * With no text and no frame, S stays as it was. The block is added above (and the rule and source below) the picture, so nothing in it moves.
   * Sizes grow with very wide pictures so they keep their size in an SVG drawn at most 3,000 wide.
   */
  var TAG_RED = [0.89, 0.071, 0.043, 1];   /* #e3120b */
  function addTitles(S, o) {
    o = o || {};
    var frame = o.frame === true || o.theme === 'editorial';
    if (!frame && !(o.title || o.subtitle || o.source)) return S;
    var T = S.theme, u = Math.max(1, S.w / 3000), pad = 14 * u, list = [], wMax = 0, y, tagY = -1;
    var sub = mix(T.fg, T.bg, 0.25), src = mix(T.fg, T.bg, 0.32);   /* both read at 4.5:1 or better on the background in the light and dark themes */
    var add = function (t, size, color, bold) { t = String(t); var l = { x: 0, y: 0, t: t, size: size, color: color, align: 'l', bold: !!bold, rot: 0, minK: 0, node: -1, title: true }; wMax = Math.max(wMax, t.length * size * 0.55); return l; };
    y = pad;
    if (frame) { tagY = y; y += 10 * u + (o.title || o.subtitle ? 8 * u : 0); }
    if (o.title) { var lt = add(o.title, 20 * u, T.fg, true); y += 20 * u; lt.y = y; list.push(lt); y += 6 * u; }
    if (o.subtitle) { var ls = add(o.subtitle, 13 * u, sub, false); y += 13 * u; ls.y = y; list.push(ls); y += 6 * u; }
    var head = list.length || frame ? y + pad * 0.6 : 0, x = S.x0 + pad, top = S.y0 - head, foot = 0;
    list.forEach(function (l) { l.x = x; l.y = top + l.y; });
    var bottom = S.y0 + S.h;
    if (o.source) { var lc = add(o.source, 11 * u, src, false); lc.x = x; lc.y = bottom + 15 * u; list.push(lc); foot = 24 * u; }   /* the frame has no rule above the source: the chart's own baseline is the one line (owner's card, 2026.11.07) */
    S.y0 -= head; S.h += head + foot;
    if (wMax + 2 * pad > S.w) S.w = wMax + 2 * pad;
    if (frame) {
      S.rects.push({ x: x, y: top + tagY, w: 46 * u, h: 10 * u, r: 0, fill: TAG_RED, stroke: [0, 0, 0, 0], sw: 0, layer: 1, node: -1, a: 1, frame: 'tag' });
      S.frame = true;
    }
    for (var i = list.length - 1; i >= 0; i--) S.labels.unshift(list[i]);   /* first in the list, so the export's 2,500-name limit never drops them */
    if (o.title || o.subtitle || o.source) S.titles = { title: o.title || '', subtitle: o.subtitle || '', source: o.source || '' };
    S.gridStale = true; S.eidx = null;
    return S;
  }

  /* ---------------------------------------------------------------- SVG export (same lists) */
  function xmlChar(cp) { return cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF); }
  function esc(s) {
    s = String(s); var clean = '', i = 0, c, cp, part;
    while (i < s.length) {
      c = s.charCodeAt(i++); cp = c; part = String.fromCharCode(c);
      if (c >= 0xD800 && c <= 0xDBFF && i < s.length) {
        var low = s.charCodeAt(i);
        if (low >= 0xDC00 && low <= 0xDFFF) { cp = 0x10000 + (c - 0xD800) * 1024 + low - 0xDC00; part += s.charAt(i++); }
      }
      clean += xmlChar(cp) ? part : '\\u{' + cp.toString(16).toUpperCase() + '}';
    }
    return clean.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  /* the same number as +n.toFixed(2), about 20 times faster in Chromium (toFixed was most of a 20,000-dot scatter's SVG time): a rounding that lands
     within 0.0001 of a half, or a number too big for exact hundredths, goes through toFixed itself (since 1.10.1) */
  /* the same number as fix2, already as text: whole and hundredths written from the integer count of hundredths (no number-to-text conversion of a double; since 1.14.1) */
  function fix2s(n) {
    var m = n * 100, r = Math.round(m), d = m - r;
    if (d > 0.4999 || d < -0.4999 || !(m < 1e15 && m > -1e15)) return '' + +n.toFixed(2);
    if (r === 0) return '0';
    var neg = r < 0; if (neg) r = -r;
    var ip = Math.floor(r / 100), fp = r - ip * 100, t = neg ? '-' + ip : '' + ip;
    return fp === 0 ? t : t + (fp < 10 ? '.0' + fp : fp % 10 === 0 ? '.' + fp / 10 : '.' + fp);
  }
  function fix2(n) { var m = n * 100, r = Math.round(m), d = m - r; if (d > 0.4999 || d < -0.4999 || !(m < 1e15 && m > -1e15)) return +n.toFixed(2); r /= 100; return r === 0 ? 0 : r; }
  /* Plain round dots in one look, written for toSvg. Up to 999 in a row stay one <circle> each. From 1,000 on (since 1.11.0) they go in a few
     <path> layers, and no two dots in a layer touch, so every dot is drawn and blended just as its own circle would be. A browser reads and lays
     out 20,000 circles in about 150 ms; about 30 layers take about 30 ms. */
  function flushRun(run, out, f) {
    var n = run.length, i;
    if (!n) return;
    if (n < 1000) { for (i = 0; i < n; i++) { var c = run[i]; out.push('<circle cx="' + f(c.cx) + '" cy="' + f(c.cy) + '" r="' + f(c.r) + '"/>'); } run.length = 0; return; }
    var mr = 0, X = new Float64Array(n), Y = new Float64Array(n), Rr = new Float64Array(n), fin = true;
    for (i = 0; i < n; i++) { var dd = run[i]; X[i] = dd.cx; Y[i] = dd.cy; Rr[i] = dd.r; if (dd.r > mr) mr = dd.r; if (!(isFinite(dd.cx) && isFinite(dd.cy) && isFinite(dd.r))) fin = false; }
    var cs = 2 * mr + 1, GX = new Int32Array(n), GY = new Int32Array(n), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (fin) for (i = 0; i < n; i++) { var gx = Math.floor(X[i] / cs), gy = Math.floor(Y[i] / cs); GX[i] = gx; GY[i] = gy; if (gx < x0) x0 = gx; if (gx > x1) x1 = gx; if (gy < y0) y0 = gy; if (gy > y1) y1 = gy; }
    var nx = x1 - x0 + 3, ny = y1 - y0 + 3;
    if (!fin || nx * ny > 4194304) { flushRunMap(run, out, f); return; }   /* far-flung or broken numbers: the plain way */
    /* dots by grid cell (a border of empty cells all round), each cell's dots in their own order */
    var cells = nx * ny, start = new Int32Array(cells + 1), ord = new Int32Array(n), cellOf = new Int32Array(n), lay = new Int32Array(n), seen = new Int32Array(n + 1), L = [], arc = {};
    for (i = 0; i < n; i++) { cellOf[i] = (GX[i] - x0 + 1) * ny + (GY[i] - y0 + 1); start[cellOf[i] + 1]++; }
    for (i = 0; i < cells; i++) start[i + 1] += start[i];
    var fill = start.slice(0, cells);
    for (i = 0; i < n; i++) ord[fill[cellOf[i]]++] = i;
    for (i = 0; i < n; i++) {
      var ci = cellOf[i], a, b, q, j, k, xi = X[i], yi = Y[i], ri = Rr[i];
      for (a = -1; a <= 1; a++) for (b = -1; b <= 1; b++) {
        var cc = ci + a * ny + b, qe = start[cc + 1];
        for (q = start[cc]; q < qe; q++) { j = ord[q]; if (j >= i) break; var dx = X[j] - xi, dy = Y[j] - yi, m = Rr[j] + ri + 1; if (dx * dx + dy * dy < m * m) seen[lay[j]] = i + 1; }
      }
      for (k = 0; seen[k] === i + 1; k++);
      lay[i] = k;
      var tail = arc[ri]; if (tail === undefined) { var R = f(ri), D = f(2 * ri); tail = arc[ri] = 'a' + R + ' ' + R + ' 0 1 0 ' + D + ' 0a' + R + ' ' + R + ' 0 1 0 -' + D + ' 0'; }
      (L[k] || (L[k] = [])).push('M' + f(xi - ri) + ' ' + f(yi) + tail);
    }
    for (k = 0; k < L.length; k++) out.push('<path d="' + L[k].join('') + '"/>');
    run.length = 0;
  }
  function flushRunMap(run, out, f) {
    var n = run.length, i;
    if (!n) return;
    if (n < 1000) { for (i = 0; i < n; i++) { var c = run[i]; out.push('<circle cx="' + f(c.cx) + '" cy="' + f(c.cy) + '" r="' + f(c.r) + '"/>'); } run.length = 0; return; }
    var mr = 0; for (i = 0; i < n; i++) if (run[i].r > mr) mr = run[i].r;
    var cs = 2 * mr + 1, grid = new Map(), lay = new Int32Array(n), seen = [], L = [];
    for (i = 0; i < n; i++) {
      var d = run[i], gx = Math.floor(d.cx / cs), gy = Math.floor(d.cy / cs), a, b, j, k;
      for (a = -1; a <= 1; a++) for (b = -1; b <= 1; b++) {
        var cell = grid.get((gx + a) * 1048576 + (gy + b));
        if (cell) for (k = 0; k < cell.length; k++) { j = cell[k]; var e = run[j], dx = e.cx - d.cx, dy = e.cy - d.cy, m = e.r + d.r + 1; if (dx * dx + dy * dy < m * m) seen[lay[j]] = i + 1; }
      }
      for (k = 0; seen[k] === i + 1; k++);
      lay[i] = k;
      var R = f(d.r), D = f(2 * d.r);
      L[k] = (L[k] || '') + 'M' + f(d.cx - d.r) + ' ' + f(d.cy) + 'a' + R + ' ' + R + ' 0 1 0 ' + D + ' 0a' + R + ' ' + R + ' 0 1 0 -' + D + ' 0';
      var key = gx * 1048576 + gy, own = grid.get(key);
      if (own) own.push(i); else grid.set(key, [i]);
    }
    for (k = 0; k < L.length; k++) out.push('<path d="' + L[k] + '"/>');
    run.length = 0;
  }
  /* Dots whose colors take turns (a scatter colored by a column) never line up into one-color runs, so they are layered together: a dot goes above every touching dot of another
     color drawn before it, no two dots of a layer touch, and each layer is one path per color. */
  function flushMixed(dots, out, f, css) {
    var n = dots.length, i, a, b, j, k, mr = 0, changes = 0;
    for (i = 0; i < n; i++) { var d0 = dots[i]; if ((d0.kind !== undefined && d0.kind !== 1) || d0.sw > 0 || (d0.a !== undefined && d0.a < 1) || !isFinite(d0.cx + d0.cy + d0.r)) return false; if (d0.r > mr) mr = d0.r; if (i) { var F = d0.fill, G = dots[i - 1].fill; if (F !== G && (F[0] !== G[0] || F[1] !== G[1] || F[2] !== G[2] || F[3] !== G[3])) changes++; } }
    if (n < 1000 || changes < n / 10) return false;
    var cs = 2 * mr + 1, grid = new Map(), lay = new Int32Array(n), seen = [], L = [], arc = {}, lastF = null, lastC = '';
    for (i = 0; i < n; i++) {
      var low = 0, d = dots[i], gx = Math.floor(d.cx / cs), gy = Math.floor(d.cy / cs);
      for (a = -1; a <= 1; a++) for (b = -1; b <= 1; b++) { var cell = grid.get((gx + a) * 1048576 + (gy + b));
        if (cell) for (k = 0; k < cell.length; k++) { j = cell[k]; var e = dots[j], dx = e.cx - d.cx, dy = e.cy - d.cy, m = e.r + d.r + 1; if (dx * dx + dy * dy < m * m) { seen[lay[j]] = i + 1; var F = d.fill, G = e.fill; if (lay[j] >= low && (F[0] !== G[0] || F[1] !== G[1] || F[2] !== G[2] || F[3] !== G[3])) low = lay[j] + 1; } } }
      for (k = low; seen[k] === i + 1; k++); lay[i] = k;
      var tail = arc[d.r]; if (tail === undefined) { var R = f(d.r), D = f(2 * d.r); tail = arc[d.r] = 'a' + R + ' ' + R + ' 0 1 0 ' + D + ' 0a' + R + ' ' + R + ' 0 1 0 -' + D + ' 0'; }
      if (d.fill !== lastF) { lastF = d.fill; lastC = css(d.fill); } var col = lastC, M = L[k] || (L[k] = new Map()), p = M.get(col); if (!p) M.set(col, p = []); p.push('M' + f(d.cx - d.r) + ' ' + f(d.cy) + tail);
      var key = gx * 1048576 + gy, own = grid.get(key); if (own) own.push(i); else grid.set(key, [i]);
    }
    for (k = 0; k < L.length; k++) L[k].forEach(function (p, col) { out.push('<path fill="' + col + '" d="' + p.join('') + '"/>'); });
    return true;
  }
  function toSvg(S, title) {
    var T = S.theme, f = fix2, out = [];
    var op = function (o) { return o.a !== undefined && o.a < 1 ? ' opacity="' + f(Math.max(0, o.a)) + '"' : ''; };   /* dimmed things (a < 1) are exported dimmed, like the canvas draws them */
    out.push('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="' + f(S.x0) + ' ' + f(S.y0) + ' ' + f(S.w) + ' ' + f(S.h) + '" width="' + Math.round(Math.min(S.w, 3000)) + '" height="' + Math.round(Math.min(S.w, 3000) * S.h / S.w) + '" font-family="Inter, \'Segoe UI\', Roboto, system-ui, sans-serif">');
    if (title) out.push('<title>' + esc(title) + '</title>');
    out.push('<rect x="' + f(S.x0) + '" y="' + f(S.y0) + '" width="' + f(S.w) + '" height="' + f(S.h) + '" fill="' + css(T.bg) + '"/>');
    S.rects.filter(function (r) { return r.layer === 0; }).forEach(function (r) { out.push(rectSvg(r, css, f, op)); });
    /* a run of four-corner pieces where each starts on the right edge of the one before, with the same look (a band under a line, cut in steps for the canvas) is written as one outline:
       top edge along, bottom edge back (since 1.13.0; the faint seams between pieces go away). At most 128 pieces an outline, since WebKit paints one long outline about 5x slower. A fully see-through outline is left out (since 1.10.5): same pixels, less text */
    var CAPQ = 128, PL = S.polys, pi = 0, same = function (p, q) { var a = p.fill, b = q.fill, c = p.stroke || [0, 0, 0, 0], e = q.stroke || [0, 0, 0, 0]; return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && c[0] === e[0] && c[1] === e[1] && c[2] === e[2] && c[3] === e[3] && p.a === q.a; };
    var tail = function (p) { return '" fill="' + css(p.fill) + '"' + (p.stroke && !(p.stroke[3] <= 0) ? ' stroke="' + css(p.stroke) + '" stroke-width="1.5"' : '') + op(p) + '/>'; };
    while (pi < PL.length) {
      var p = PL[pi], pj = pi;
      if (p.pts.length === 8 && !(p.stroke && p.stroke[3] > 0)) while (pj + 1 < PL.length && pj - pi + 1 < CAPQ) { var q = PL[pj + 1], r = PL[pj].pts; if (q.pts.length === 8 && q.pts[0] === r[2] && q.pts[1] === r[3] && q.pts[6] === r[4] && q.pts[7] === r[5] && same(p, q)) pj++; else break; }
      if (pj > pi) {
        var d = 'M' + f(p.pts[0]) + ' ' + f(p.pts[1]), k;
        for (k = pi; k <= pj; k++) d += 'L' + f(PL[k].pts[2]) + ' ' + f(PL[k].pts[3]);
        for (k = pj; k >= pi; k--) d += 'L' + f(PL[k].pts[4]) + ' ' + f(PL[k].pts[5]);
        d += 'L' + f(p.pts[6]) + ' ' + f(p.pts[7]);
        out.push('<path d="' + d + 'Z' + tail(p)); pi = pj + 1; continue;
      }
      var d1 = 'M'; for (var i = 0; i < p.pts.length; i += 2) d1 += (i ? 'L' : '') + f(p.pts[i]) + ' ' + f(p.pts[i + 1]); out.push('<path d="' + d1 + 'Z' + tail(p)); pi++;
    }
    var defs = [];
    S.ribbons.forEach(function (r, ri) { var fill = css(r.color); if (r.color2) { defs.push('<linearGradient id="rg' + ri + '" gradientUnits="userSpaceOnUse" x1="' + f(r.x0) + '" y1="0" x2="' + f(r.x1) + '" y2="0"><stop offset="0" stop-color="' + css([r.color[0], r.color[1], r.color[2], 1]) + '"/><stop offset="1" stop-color="' + css([r.color2[0], r.color2[1], r.color2[2], 1]) + '"/></linearGradient>'); fill = 'url(#rg' + ri + ')'; } out.push('<path d="M' + f(r.x0) + ' ' + f(r.y0a) + 'C' + f(r.xm) + ' ' + f(r.y0a) + ' ' + f(r.xm) + ' ' + f(r.y1a) + ' ' + f(r.x1) + ' ' + f(r.y1a) + 'L' + f(r.x1) + ' ' + f(r.y1b) + 'C' + f(r.xm) + ' ' + f(r.y1b) + ' ' + f(r.xm) + ' ' + f(r.y0b) + ' ' + f(r.x0) + ' ' + f(r.y0b) + 'Z" fill="' + fill + '"' + (r.color2 ? ' fill-opacity="' + f(r.color[3]) + '"' : '') + op(r) + '/>'); });
    if (defs.length) out.splice(out.length - S.ribbons.length, 0, '<defs>' + defs.join('') + '</defs>');
    S.curves.forEach(function (c) {
      var P = c.P;
      /* a piece whose two handles sit a third and two thirds of the way along it is a straight line: written as L, the same line in shorter
         text (line charts draw every step this way; since 1.10.6) */
      var seg = function (i) {
        var ax = P[i - 2], ay = P[i - 1], bx = P[i + 4], by = P[i + 5];
        if (P[i] === ax + (bx - ax) / 3 && P[i + 1] === ay + (by - ay) / 3 && P[i + 2] === ax + 2 * (bx - ax) / 3 && P[i + 3] === ay + 2 * (by - ay) / 3) return 'L' + fix2s(bx) + ' ' + fix2s(by);
        return 'C' + fix2s(P[i]) + ' ' + fix2s(P[i + 1]) + ' ' + fix2s(P[i + 2]) + ' ' + fix2s(P[i + 3]) + ' ' + fix2s(bx) + ' ' + fix2s(by);
      };
      var nSeg = (P.length - 2) / 6, oc = op(c), PL = 2048;   /* since 1.10.4: a solid line over 8,000 segments goes out in pieces of 2048 that overlap by one segment; WebKit paints one long path far slower than its length suggests, and each extra path costs it a little, so only long lines are split. The full path text is not built for them. */
      if (c.w1 === undefined && nSeg > 8000 && !c.dash && !c.arrow && !oc && !(c.color[3] < 1)) {
        var tl = '" fill="none" stroke="' + css(c.color) + '" stroke-width="' + f(c.w) + '"/>';
        for (var s0 = 0; s0 < nSeg; s0 += PL - 1) {
          var b = 2 + s0 * 6, dd = 'M' + f(P[b - 2]) + ' ' + f(P[b - 1]), e = Math.min(nSeg, s0 + PL);
          for (var q = b; q < 2 + e * 6; q += 6) dd += seg(q);
          out.push('<path d="' + dd + tl); if (e === nSeg) break;
        }
        return;
      }
      var d = 'M' + f(P[0]) + ' ' + f(P[1]);
      for (var i = 2; i < P.length; i += 6) d += seg(i);
      if (c.w1 !== undefined) { out.push('<path d="' + taperSvg(c, f) + 'Z" fill="' + css(c.color) + '"' + op(c) + '/>'); return; }
      out.push('<path d="' + d + '" fill="none" stroke="' + css(c.color) + '" stroke-width="' + f(c.w) + '"' + (c.dash ? ' stroke-dasharray="' + (c.dash === 1 ? '1 ' + f(c.w * 2.2) + '" stroke-linecap="round' : c.dash === 3 ? f(c.w * 6) + ' ' + f(c.w * 3) : f(c.w * 3) + ' ' + f(c.w * 2)) + '"' : '') + op(c) + '/>');
      if (c.arrow) { var tri = arrowTri(c); out.push('<path d="M' + tri.map(f).join(' ').replace(/(\S+ \S+) /g, '$1L') + 'Z" fill="' + css(c.color) + '"' + op(c) + '/>'); }
    });
    S.rects.filter(function (r) { return r.layer === 1; }).forEach(function (r) { out.push(rectSvg(r, css, f, op)); });
    if (S.rectsT) for (var qr = 0; qr < S.rectsT.n; qr++) out.push(rectSvg(rectTAt(S.rectsT, qr), css, f, op));
    /* dots in a row that share fill, stroke and width go in one <g> that carries the look (the same picture, much shorter text on big
       scatters); dimming stays on each dot, since opacity on a group would blend overlapping dots differently */
    var lf = null, ls = null, lw, open = false, run = [], gi = 0;
    /* a group of one or two plain circles carries its look on the circles themselves (the same picture, fewer elements for the browser to parse and lay out: random-order colors made one group per dot) */
    var closeGroup = function () {
      flushRun(run, out, f);
      var m = out.length - gi - 1, j, hd = out[gi];
      if (m > 0 && m <= 2) { for (j = 1; j <= m; j++) if (out[gi + j].slice(0, 8) !== '<circle ') { m = 0; break; } }
      else m = 0;
      if (m) { for (j = 1; j <= m; j++) out[gi + j] = '<circle ' + hd.slice(3, -1) + out[gi + j].slice(7); out.splice(gi, 1); }
      else out.push('</g>');
    };
    (flushMixed(S.dots, out, f, css) ? [] : S.dots).forEach(function (d) {
      var k = d.kind === undefined ? 1 : d.kind, F0 = d.fill, S0 = d.stroke, attrs = op(d);
      if (!(lf && F0[0] === lf[0] && F0[1] === lf[1] && F0[2] === lf[2] && F0[3] === lf[3] && S0[0] === ls[0] && S0[1] === ls[1] && S0[2] === ls[2] && S0[3] === ls[3] && d.sw === lw)) {
        if (open) closeGroup();
        gi = out.length;
        out.push('<g fill="' + css(F0) + '"' + (d.sw > 0 && S0[3] > 0 ? ' stroke="' + css(S0) + '" stroke-width="' + f(d.sw) + '"' : '') + '>'); open = true;
        lf = F0.slice(); ls = S0.slice(); lw = d.sw;
      }
      if (k === 1 && !attrs) { run.push(d); return; }
      flushRun(run, out, f);
      if (k === 1) out.push('<circle cx="' + f(d.cx) + '" cy="' + f(d.cy) + '" r="' + f(d.r) + '"' + attrs + '/>');
      else if (k === 0) out.push('<rect x="' + f(d.cx - d.r) + '" y="' + f(d.cy - d.r) + '" width="' + f(2 * d.r) + '" height="' + f(2 * d.r) + '" rx="3"' + attrs + '/>');
      else { var p = shapePts(k, d.cx, d.cy, d.r), dd = 'M'; for (var i = 0; i < p.length; i += 2) dd += (i ? 'L' : '') + f(p[i]) + ' ' + f(p[i + 1]); out.push('<path d="' + dd + 'Z"' + attrs + ' stroke-linejoin="round"/>'); }
    });
    if (open) closeGroup(); else flushRun(run, out, f);
    S.icons.forEach(function (ic) {
      if (ic.img) out.push('<image x="' + f(ic.cx - ic.r) + '" y="' + f(ic.cy - ic.r) + '" width="' + f(2 * ic.r) + '" height="' + f(2 * ic.r) + '" xlink:href="' + esc(ic.img) + '" preserveAspectRatio="xMidYMid meet"' + op(ic) + '/>');
      else if (ICONS[ic.icon]) { var sc = ic.r * 2 / 24; out.push('<path transform="translate(' + f(ic.cx - ic.r) + ' ' + f(ic.cy - ic.r) + ') scale(' + f(sc) + ')" d="' + ICONS[ic.icon] + '" fill="none" stroke="' + css(ic.color) + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' + op(ic) + '/>'); }
      else if (ic.icon) out.push('<text x="' + f(ic.cx) + '" y="' + f(ic.cy + ic.r * 0.35) + '" font-size="' + f(ic.r * 1.2) + '" text-anchor="middle" fill="' + css(ic.color) + '"' + op(ic) + '>' + esc(ic.icon) + '</text>');
    });
    var bgFill = css(alpha(T.bg, 0.82));
    S.labels.forEach(function (l, li) {
      if (li >= 2500) return;   /* the canvas stops at 2,500 labels, in list order: the export keeps the same ones */
      var anchor = l.align === 'l' ? 'start' : l.align === 'r' ? 'end' : 'middle';
      if (l.bg) {   /* the pale backing the canvas puts behind link labels (width estimated the way labelBox does) */
        var tw = l.t.length * l.size * 0.55, bx = l.align === 'l' ? l.x - 2 : l.align === 'r' ? l.x - tw - 2 : l.x - tw / 2 - 2;
        out.push('<rect x="' + f(bx) + '" y="' + f(l.y - l.size) + '" width="' + f(tw + 4) + '" height="' + f(l.size + 3) + '" fill="' + bgFill + '"' + (l.rot ? ' transform="rotate(' + l.rot + ' ' + f(l.x) + ' ' + f(l.y) + ')"' : '') + op(l) + '/>');
      }
      out.push('<text x="' + f(l.x) + '" y="' + f(l.y) + '" font-size="' + f(l.size) + '" text-anchor="' + anchor + '" fill="' + css(l.color) + '"' + (l.halo ? ' stroke="' + css(l.halo) + '" stroke-width="' + f(Math.max(2.5, l.size * 0.28)) + '" stroke-linejoin="round" paint-order="stroke"' : '') + (l.bold ? ' font-weight="700"' : '') + (l.rot ? ' transform="rotate(' + l.rot + ' ' + f(l.x) + ' ' + f(l.y) + ')"' : '') + op(l) + '>' + esc(l.t) + '</text>');
    });
    out.push('</svg>');
    return out.join('\n');
  }
  /* Typed rects (since 1.14.0): nested-view tiles kept as typed arrays beside S.rects (S.rectsT) instead of one object each. Fields per tile i: x, y, w, h (Float64Array), node (Int32Array, -1 none), fill (index into fills),
     stroke (index into strokes), sw, a (the dimming style() sets); every tile has layer 1 and corner radius 0. */
  function makeRectsT(cap, stroke0) {
    return { n: 0, cap: cap, x: new Float64Array(cap), y: new Float64Array(cap), w: new Float64Array(cap), h: new Float64Array(cap), node: new Int32Array(cap), fill: new Uint32Array(cap), stroke: new Uint32Array(cap), sw: new Float32Array(cap).fill(1), a: new Float64Array(cap).fill(1),
      fills: [], fillMap: new Map(), strokes: [stroke0], layer: 1, r: 0, base: null };
  }
  function pushRectT(T, x, y, w, h, fill, node) {
    var i = T.n++, k = T.fillMap.get(fill); if (k === undefined) { k = T.fills.length; T.fills.push(fill); T.fillMap.set(fill, k); }
    T.x[i] = x; T.y[i] = y; T.w[i] = w; T.h[i] = h; T.node[i] = node; T.fill[i] = k;
  }
  function endRectsT(T) { var n = T.n; ['x', 'y', 'w', 'h', 'node', 'fill', 'stroke', 'sw', 'a'].forEach(function (k) { T[k] = T[k].subarray(0, n); }); T.fillMap = null; return T; }
  function rectTAt(T, i) { return { x: T.x[i], y: T.y[i], w: T.w[i], h: T.h[i], r: 0, fill: T.fills[T.fill[i]], stroke: T.strokes[T.stroke[i]], sw: T.sw[i], layer: 1, node: T.node[i], a: T.a[i] }; }
  function rectSvg(r, css, f, op) { return '<rect x="' + f(r.x) + '" y="' + f(r.y) + '" width="' + f(r.w) + '" height="' + f(r.h) + '" rx="' + f(Math.min(r.r, r.w / 2, r.h / 2)) + '" fill="' + css(r.fill) + '" stroke="' + (r.sw ? css(r.stroke) : 'none') + '" stroke-width="' + f(r.sw) + '"' + (op ? op(r) : '') + '/>'; }
  /** The outline of a tapered link as an SVG path (without the closing Z): a polyline along the curve, offset to both sides, narrowing from c.w to c.w1. */
  function taperSvg(c, f) {
    var P = c.P, pts = [P[0], P[1]], segs = (P.length - 2) / 6, s, i;
    for (s = 0; s < segs; s++) {
      var o = s * 6, x0 = P[o], y0 = P[o + 1], x1 = P[o + 2], y1 = P[o + 3], x2 = P[o + 4], y2 = P[o + 5], x3 = P[o + 6], y3 = P[o + 7], n = 14;
      for (i = 1; i <= n; i++) { var u = i / n, m = 1 - u; pts.push(m * m * m * x0 + 3 * m * m * u * x1 + 3 * m * u * u * x2 + u * u * u * x3, m * m * m * y0 + 3 * m * m * u * y1 + 3 * m * u * u * y2 + u * u * u * y3); }
    }
    var n2 = pts.length / 2, cum = [0], tot = 0, L = [], R = [];
    for (i = 1; i < n2; i++) { tot += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]); cum.push(tot); }
    for (i = 0; i < n2; i++) {
      var a = Math.max(0, i - 1), b = Math.min(n2 - 1, i + 1), tx = pts[b * 2] - pts[a * 2], ty = pts[b * 2 + 1] - pts[a * 2 + 1], d = Math.hypot(tx, ty) || 1, h = (c.w + (c.w1 - c.w) * (tot > 0 ? cum[i] / tot : 0)) / 2;
      L.push([pts[i * 2] - ty / d * h, pts[i * 2 + 1] + tx / d * h]); R.push([pts[i * 2] + ty / d * h, pts[i * 2 + 1] - tx / d * h]);
    }
    return 'M' + L.concat(R.reverse()).map(function (q) { return f(q[0]) + ' ' + f(q[1]); }).join('L');
  }
  /** Arrow triangle for a curve: tip at c.tip (or the curve end), base at the curve end. Returns [x1,y1,x2,y2,x3,y3]. */
  function arrowTri(c) {
    var P = c.P, ex = P[P.length - 2], ey = P[P.length - 1], tip = c.tip || [ex, ey], dx = tip[0] - ex, dy = tip[1] - ey, d = Math.hypot(dx, dy), half = Math.max(4.2, (c.w || 1) * 1.3);
    if (d < 1e-6) { dx = ex - P[P.length - 4]; dy = ey - P[P.length - 3]; d = Math.hypot(dx, dy) || 1; tip = [ex + dx / d * HEAD, ey + dy / d * HEAD]; dx = tip[0] - ex; dy = tip[1] - ey; d = Math.hypot(dx, dy); }
    var nx = -dy / d * half, ny = dx / d * half;
    return [tip[0], tip[1], ex + nx, ey + ny, ex - nx, ey - ny];
  }

  return {
    make: make, makeRectsT: makeRectsT, pushRectT: pushRectT, endRectsT: endRectsT, rectTAt: rectTAt, addTitles: addTitles, rigStyle: rigStyle, pick: pick, hit: hit, pickEdge: pickEdge, pickLabel: pickLabel, inRect: inRect, inLasso: inLasso, restyle: restyle, style: style, toSvg: toSvg, palette: palette, threeGroups: threeGroups, familyColors: familyColors, THEMES: THEMES,
    PALETTES: PALETTES, RAMPS: RAMPS, RAMP_NAMES: RAMP_NAMES, rampAt: rampAt, ICONS: ICONS, SHAPE_KIND: SHAPE_KIND, SHAPE_NAMES: SHAPE_NAMES, shapePts: shapePts,
    css: css, hex: hex, toHex: toHex, mix: mix, alpha: alpha, arrowTri: arrowTri, bez: bez, HEAD: HEAD, labelBox: labelBox
  };
})();
  return NFMScene;
}));
