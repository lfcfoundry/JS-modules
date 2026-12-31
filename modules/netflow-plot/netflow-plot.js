/* Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules */
/*
 * Version 2.24.0 (API 2)
 * netflow-plot.js: plain charts from a table's columns (bars, lines, areas, dots, donuts, box plots, histograms, density, hexbins, heat maps,
 * parallel lines, scatter matrix, Q-Q, Voronoi cells, word cloud). make(rows, spec, o, NS) returns drawing lists in the same shape as a map
 * picture (rects, dots, curves, polys, labels), so the same renderer, export and themes draw them. No page, no DOM, no dependencies.
 *
 * rows: plain objects (an item or a link); a column is read with get(row, key) (o.get, default row.attrs[key] ?? row[key]).
 *       Or a table of columns, { name: array, ... } with plain or typed arrays (since 2.19.0): the same chart, with no rows made for make().
 * spec: { type, x, y, color, size, agg ('sum' | 'mean' | 'count' | 'min' | 'max' | 'median'), stack ('stack' | 'group' | 'normalize' | 'stream' | 'none'),
 *         horizontal, top (bars: the N biggest plus one bar for the rest), bins, smooth (moving average window), index (lines from 100), cols (parallel / matrix), sort ('value' | 'name' | 'none') }.
 * Marks: S.marks = [{ x0, y0, x1, y1, row (index) or rows, t (tooltip text) }] for pointing at things.
 */
var NetflowPlot = (function () {
  'use strict';
  var TAU = Math.PI * 2;
  var TYPES = [
    ['bar', 'Bars', 'Totals for each category; stack, group or share by a second column.'],
    ['line', 'Lines', 'A number over time or over another number; one line per color.'],
    ['area', 'Areas', 'Lines filled down, stacked, as shares or as a stream.'],
    ['scatter', 'Scatter', 'Each row a dot at two numbers; size and color from more columns.'],
    ['connected', 'Connected scatter', 'Dots joined in row order, to show a path through two numbers.'],
    ['beeswarm', 'Beeswarm', 'Every row a dot along one number, dots pushed apart so none hide; columns count the rows when dots cannot fit.'],
    ['dotplot', 'Dot plot', 'One dot per category at its value, easy to compare and sort.'],
    ['hist', 'Histogram', 'How a number is spread: rows counted in equal bins.'],
    ['box', 'Box plot', 'Middle half, median and range of a number for each category.'],
    ['density', 'Density', 'A smooth curve of how a number is spread, one per category.'],
    ['ridgeline', 'Ridgeline', 'Density curves stacked one above the other, one per category.'],
    ['hexbin', 'Hexbin', 'Two numbers counted in hexagons: where rows bunch up.'],
    ['heat', 'Heat map', 'A grid of two categories (or days of a date column), colored by value.'],
    ['donut', 'Donut', 'Shares of a whole as a ring, one slice per category; the total sits in the middle.'],
    ['radialbar', 'Radial bars', 'Bars around a circle, stacked by a second column.'],
    ['parallel', 'Parallel lines', 'Every row a line across several number columns.'],
    ['splom', 'Scatter matrix', 'Every pair of number columns as a small scatter.'],
    ['qq', 'Q-Q plot', 'A number against the normal curve: straight means normal.'],
    ['slope', 'Slope chart', 'How each category changed between two values of a column.'],
    ['marimekko', 'Marimekko', 'Bars as wide as their total, split by a second column.'],
    ['voronoi', 'Voronoi', 'Each dot with the area nearer to it than to any other.'],
    ['words', 'Word cloud', 'The words of a text column, bigger when more common.']
  ];
  var AGG = { sum: 1, mean: 1, count: 1, min: 1, max: 1, median: 1 };

  /* ---------------------------------------------------------------- numbers */
  function num(v) {
    if (typeof v === 'number') return v - v === 0 ? v : NaN;   /* Infinity (a rate over 0) is drawn as a missing value */
    if (v === undefined || v === null || v === '') return NaN;
    if (typeof v === 'string') { var q = Number(v); if (q - q === 0 && (q !== 0 || v.trim() !== '')) return q; }   /* a plain number needs no cleaning: the characters taken out below cannot be in one */
    var s = String(v).trim().replace(/[,$\u00a3\u00a5%\s]/g, '');
    var x = s === '' ? NaN : Number(s); return x - x === 0 ? x : NaN;
  }
  function noInf(a) { for (var i = 0; i < a.length; i++) if (a[i] - a[i] !== 0) a[i] = NaN; }   /* Infinity in a long column: a missing value */
  function dateMs(v) { if (v instanceof Date) return v.getTime(); if (typeof v !== 'string' || !/\d{4}|\d\/\d/.test(v)) return NaN; var t = Date.parse(v); return isNaN(t) ? NaN : t; }
  /** Round tick steps: 1, 2 or 5 times a power of ten, about n of them. */
  function ticks(lo, hi, n) {
    if (!(hi > lo)) { if (hi === lo && isFinite(lo)) { lo -= lo ? Math.abs(lo) * 0.5 : 1; hi += hi ? Math.abs(hi) * 0.5 : 1; } else return { lo: 0, hi: 1, step: 0.2, list: [0, 0.2, 0.4, 0.6, 0.8, 1] }; }
    var raw = (hi - lo) / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
    var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, list = [];
    for (var v = a, k = 0; v <= b + step * 1e-9 && k < 200; v += step, k++) list.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return { lo: a, hi: b, step: step, list: list };
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** Date ticks on whole days, months or years. */
  function timeTicks(lo, hi, n) {
    var D = 864e5, span = hi - lo, list = [], fmt;
    if (!(span > 0)) return { lo: lo - D, hi: hi + D, list: [lo], fmt: function (t) { return dayText(t); } };
    var steps = [[1, 'd'], [2, 'd'], [7, 'd'], [14, 'd'], [1, 'm'], [3, 'm'], [6, 'm'], [1, 'y'], [2, 'y'], [5, 'y'], [10, 'y'], [25, 'y'], [50, 'y'], [100, 'y']], st = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) { var len = steps[i][0] * (steps[i][1] === 'd' ? D : steps[i][1] === 'm' ? 30.4 * D : 365.25 * D); if (span / len <= n) { st = steps[i]; break; } }
    var d = new Date(lo); d.setUTCHours(0, 0, 0, 0);
    if (st[1] !== 'd') { d.setUTCDate(1); if (st[1] === 'y') { d.setUTCMonth(0); d.setUTCFullYear(Math.floor(d.getUTCFullYear() / st[0]) * st[0]); } else d.setUTCMonth(Math.floor(d.getUTCMonth() / st[0]) * st[0]); }   /* steps land on round years (2005, 2010) and months (Jan, Apr, Jul, Oct) */
    while (d.getTime() < lo) adv(d, st);
    for (var k = 0; d.getTime() <= hi && k < 120; k++) { list.push(d.getTime()); adv(d, st); }
    var first = list[0];
    fmt = st[1] === 'y' ? function (t) { return String(new Date(t).getUTCFullYear()); } : st[1] === 'm' ? function (t) { var x = new Date(t); return MONTHS[x.getUTCMonth()] + (x.getUTCMonth() === 0 || t === first ? ' ' + x.getUTCFullYear() : ''); } : dayText;   /* the first month label carries its year too */
    return { lo: lo, hi: hi, list: list, fmt: fmt };
    function adv(x, s) { if (s[1] === 'd') x.setUTCDate(x.getUTCDate() + s[0]); else if (s[1] === 'm') x.setUTCMonth(x.getUTCMonth() + s[0]); else x.setUTCFullYear(x.getUTCFullYear() + s[0]); }
  }
  function dayText(t) { var x = new Date(t); return MONTHS[x.getUTCMonth()] + ' ' + x.getUTCDate(); }
  var PCT = false;   /* while make() draws a chart whose values are fractions between 0 and 1 (since 2.11.0): those values are written as percents */
  /** One map key for a pair of names: the first name's length goes in front, so no two pairs share a key, even names that hold the separator (since 2.14.6; was a + NUL + b). */
  function gk(a, b) { var ka = isRest(a) ? '-' + a.id : (a = String(a), a.length + '\u0000' + a); return ka + (isRest(b) ? '\u0001' + b.id : '\u0000' + b); }
  /** The folded rest of a long list ("Other") is its own kind of name, not a string (since 2.17.0): a real category spelled Other, Others or
      Others, average stays its own bar, line or wedge, and no two shown names read the same. The rest is a frozen String object whose text is its label;
      comparisons by === and Map keys tell it apart from every string, and gk() above gives it a key no pair of strings can make. */
  var REST_ID = 0;
  function isRest(x) { return x instanceof String && x.rest === true; }
  function restOf(label, list) {
    var names = [label, 'All ' + label.charAt(0).toLowerCase() + label.slice(1)], used = function (t) { for (var i = 0; i < list.length; i++) if (!isRest(list[i]) && list[i] === t) return true; return false; }, n = 2, t = names[0];
    if (used(t)) t = names[1]; while (used(t)) t = names[1] + ' (' + n++ + ')';
    var o = new String(t); o.rest = true; o.id = ++REST_ID; o.label = t; o.toJSON = function () { return t; };   /* a String object: every string method works on it, yet it is === to no string */
    return Object.freeze(o);
  }
  function fmtNum(v) {
    if (!isFinite(v)) return '';
    if (PCT && Math.abs(v) <= 1) { var pc = Number((v * 100).toFixed(1)); return (pc === 0 ? 0 : pc) + '%'; }
    var a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k';
    if (a >= 100 || v === Math.round(v)) { var r = Math.round(v); return r === 0 && 1 / r < 0 ? '-0' : (r < 0 ? '-' : '') + String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }   /* the same text as toLocaleString('en-US'), which costs about 25 microseconds a call in Chromium */
    return Number(v.toPrecision(3)).toString();
  }
  /** One precision for a chart (visuals review, 2026.11.07): values in the same unit (B, M, k or none) get the same number of decimals, set by the biggest of them, so 9.7M never sits next to 10M. */
  /** Facts about a long number column, gathered once and kept on it (since 2.18.1), so the axis, the number format, the percent test and the
      line builder do not each walk 100,000 values again. n: values that are numbers; lo, hi: smallest and biggest (the first one met of equals), at
      loK and hiK; z: a -0 is present; m0..m9, f0, f4: biggest size below 10,000 / 1 million / 1 billion / above, and whether one below 10,000 (f0)
      or below 1 million (f4) has decimals; in01, frac: all within 0..1, and how many strictly inside. Short simple loops on purpose: each runs
      several times faster than one loop that does everything. */
  function colStat(a) {
    if (a.st) return a.st;
    var n = 0, lo = Infinity, hi = -Infinity, loK = -1, hiK = -1, z = false, m0 = 0, m4 = 0, m6 = 0, m9 = 0, f0 = false, f4 = false, in01 = true, frac = 0, i, v, u, q = a.length;
    for (i = 0; i < q; i++) { v = a[i]; if (v !== v) continue; n++; if (v < lo) { lo = v; loK = i; } if (v > hi) { hi = v; hiK = i; } if (v === 0 && 1 / v < 0) z = true; }
    u = Math.max(-lo, hi);
    if (n && u < 1e4) { m0 = u; for (i = 0; i < q; i++) { v = a[i]; if (v !== Math.floor(v) && v === v) { f0 = true; break; } } }   /* every value is below 10,000 (the usual case): only the decimals question is left, and it stops at the first one */
    else for (i = 0; i < q; i++) {
      v = a[i]; u = v < 0 ? -v : v; if (!(u < Infinity)) continue;
      if (u < 1e4) { if (u > m0) m0 = u; if (!f0 && v !== Math.floor(v)) f0 = true; } else if (u < 1e6) { if (u > m4) m4 = u; if (!f4 && v !== Math.floor(v)) f4 = true; } else if (u < 1e9) { if (u > m6) m6 = u; } else if (u > m9) m9 = u;
    }
    if (lo < 0 || hi > 1) in01 = false; else for (i = 0; i < q; i++) { v = a[i]; if (v > 0 && v < 1) frac++; }
    return (a.st = { n: n, lo: lo, hi: hi, loK: loK, hiK: hiK, z: z, m0: m0, m4: m4, m6: m6, m9: m9, f0: f0, f4: f4, in01: in01, frac: frac });
  }
  /** True when a long number column rises strictly with no gap (kept on it). */
  function colUp(a) { if (a.up !== undefined) return a.up; var pv = -Infinity, i, v, q = a.length, up = true; for (i = 0; i < q; i++) { v = a[i]; if (!(v > pv)) { up = false; break; } pv = v; } return (a.up = up); }
  var STAT_MIN = 2000;   /* columns at least this long use colStat */
  function fmtFor(vals) {
    var U = { B: 1e9, M: 1e6, k: 1e3, '': 1 }, top = { B: 0, M: 0, k: 0, '': 0 }, frac = false, i, v, u;
    var big = 0, fast = vals instanceof Float64Array && vals.length >= STAT_MIN, st;
    /* a long column of numbers: the biggest value of each size class and whether a small one has decimals come from colStat; the same answers as the two walks below */
    if (fast) { st = colStat(vals); big = Math.max(st.m0, st.m4, st.m6, st.m9); top.B = st.m9 / 1e9; top.M = st.m6 / 1e6; if (big < 1e5) { top[''] = Math.max(st.m0, st.m4); frac = st.f0 || st.f4; } else { top[''] = st.m0; top.k = st.m4 / 1e3; frac = st.f0; } }
    else for (i = 0; i < vals.length; i++) { v = Math.abs(vals[i]); if (v > big && isFinite(v)) big = v; }
    var kAt = big < 1e5 ? Infinity : 1e4;   /* below 100,000 every value is written in full (10,000 next to 8,287, not 10.0k next to 8,287; since 2.13.0) */
    var unit = function (a) { return a >= 1e9 ? 'B' : a >= 1e6 ? 'M' : a >= kAt ? 'k' : ''; };
    if (!fast) for (i = 0; i < vals.length; i++) { v = vals[i]; if (!isFinite(v)) continue; u = unit(Math.abs(v)); top[u] = Math.max(top[u], Math.abs(v) / U[u]); if (!u && v !== Math.round(v)) frac = true; }
    return function (x) {
      if (!isFinite(x)) return '';
      if (PCT && Math.abs(x) <= 1) { var px = (x * 100).toFixed(top[''] * 100 >= 99.95 || frac ? 1 : 0); return (+px === 0 ? px.replace('-', '') : px) + '%'; }
      var a = Math.abs(x), w = unit(a), m = Math.max(top[w], a / U[w]), d, t;
      if (w) d = m >= (w === 'k' ? 100 : 10) ? 0 : 1;
      else { if (!frac || m >= 100) { var rr = Math.round(x); return Math.abs(rr) >= 1e4 ? (rr < 0 ? '-' : '') + String(Math.abs(rr)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : fmtNum(rr); } d = Math.min(6, Math.max(0, 2 - Math.floor(Math.log10(m || 1)))); }
      t = (x / U[w]).toFixed(d); if (+t === 0) t = t.replace('-', '');
      return t + w;
    };
  }
  function quant(sorted, p) { var n = sorted.length; if (!n) return NaN; var h = (n - 1) * p, i = Math.floor(h); return i + 1 < n ? sorted[i] + (sorted[i + 1] - sorted[i]) * (h - i) : sorted[i]; }
  function aggregate(vals, how) {
    var n = vals.length, i, s = 0, c = 0, mn = Infinity, mx = -Infinity;
    if (how === 'count') return n;
    if (how === 'median') { var a = vals.filter(function (v) { return v === v; }).sort(function (p, q) { return p - q; }); return a.length ? quant(a, 0.5) : NaN; }
    for (i = 0; i < n; i++) { var v = vals[i]; if (v === v) { s += v; c++; if (v < mn) mn = v; if (v > mx) mx = v; } }
    if (!c) return NaN;
    return how === 'mean' ? s / c : how === 'min' ? mn : how === 'max' ? mx : s;
  }
  /** Normal quantile (Acklam's rational approximation, good to about 1e-9). */
  function normInv(p) {
    var a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    var c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416], q, r;
    if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - 0.02425) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  /** Gaussian kernel density on a grid of m points (binned first, so 1,000,000 rows cost the same as 1,000 bins). */
  function kde(vals, lo, hi, m, bw) {
    var B = 512, cnt = new Float64Array(B), w = (hi - lo) / B || 1, n = 0, i, j;
    for (i = 0; i < vals.length; i++) { var v = vals[i]; if (v === v) { var k = Math.min(B - 1, Math.max(0, Math.floor((v - lo) / w))); cnt[k]++; n++; } }
    var out = new Float64Array(m), step = (hi - lo) / (m - 1 || 1), norm = 1 / (n * bw * Math.sqrt(TAU)), reach = 4 * bw;
    for (j = 0; j < m; j++) {
      var x = lo + j * step, s = 0, k0 = Math.max(0, Math.floor((x - reach - lo) / w)), k1 = Math.min(B - 1, Math.ceil((x + reach - lo) / w));
      for (i = k0; i <= k1; i++) { if (!cnt[i]) continue; var u = (x - (lo + (i + 0.5) * w)) / bw; s += cnt[i] * Math.exp(-0.5 * u * u); }
      out[j] = n ? s * norm : 0;
    }
    return out;
  }
  function silverman(vals) {
    var a = vals.filter(function (v) { return v === v; }).sort(function (p, q) { return p - q; }), n = a.length; if (n < 2) return 1;
    var mean = 0; a.forEach(function (v) { mean += v; }); mean /= n; var sd = 0; a.forEach(function (v) { sd += (v - mean) * (v - mean); }); sd = Math.sqrt(sd / (n - 1));
    var iqr = quant(a, 0.75) - quant(a, 0.25), s = Math.min(sd, iqr / 1.34 || sd) || sd || 1;
    return 0.9 * s * Math.pow(n, -0.2);
  }

  /* ---------------------------------------------------------------- the frame every chart draws into */
  function frame(spec, o, NS) {
    var base = o.theme === 'editorial' ? 'light' : (o.theme || 'light'), T = NS.palette(base, o.palette), alpha = NS.alpha;
    /* an empty picture from the scene module first, so everything the renderer reads (the link store, the pick grid) is there; the chart fills its lists */
    var S = NS.make({ kind: 'network', view: 'network', dir: 'none', nodes: [], edges: [], width: 100, height: 100 }, { theme: base, palette: o.palette, flat: false });
    S.legend.length = 0; S.legendTitle = ''; S.view = 'plot'; S.kind = 'plot'; S.marks = []; S.plot = true; T = S.theme || T;
    var W = o.width || 900, H = o.height || 560;
    var F = { S: S, T: T, NS: NS, alpha: alpha, W: W, H: H, L: 70, R: W - 24, Tp: 24, B: H - 56, groups: T.groups };
    /* clean look: values written on the bars and boxes instead of a number axis and gridlines (where they fit), and a calmer color set */
    F.clean = o.clean !== undefined ? !!o.clean : (o.theme === 'editorial' || CLEAN_DEFAULT);
    F.palette0 = !!o.palette; F.navy = NS.hex(isDark(T) ? CALM.dark[0] : CALM.light[0]); F.calm = function () { if (F.clean && !o.palette) { T.groups = (isDark(T) ? CALM.dark : CALM.light).map(function (h) { return NS.hex(h); }); F.groups = T.groups; } };
    F.text = function (x, y, t, size, col, op) { var l = { x: x, y: y, t: String(t), size: size || 12, color: col || T.fg, align: 'c', bold: false, rot: 0, minK: 0, node: -1 }; if (op) for (var k in op) l[k] = op[k]; if (l.rot) l.rot *= 180 / Math.PI; S.labels.push(l); return l; };   /* angles in radians here, the renderer takes degrees */
    F.line = function (pts, w, col, extra) { if (pts.length < 4) return; var n = pts.length / 2, P = new Array(2 + (n - 1) * 6), o = 2; P[0] = pts[0]; P[1] = pts[1]; for (var i = 1; i < n; i++) { var ax = pts[i * 2 - 2], ay = pts[i * 2 - 1], bx = pts[i * 2], by = pts[i * 2 + 1], dx = bx - ax, dy = by - ay; P[o++] = ax + dx / 3; P[o++] = ay + dy / 3; P[o++] = ax + 2 * dx / 3; P[o++] = ay + 2 * dy / 3; P[o++] = bx; P[o++] = by; } var c = { P: P, w: w, color: col, arrow: false, line: n === 2, edge: -1 }; if (extra) for (var k in extra) c[k] = extra[k]; S.curves.push(c); return c; };
    F.rect = function (x, y, w, h, fill, mark) { if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; } S.rects.push({ x: x, y: y, w: w, h: h, r: 0, fill: fill, stroke: [0, 0, 0, 0], sw: 0, layer: 1, node: -1, a: 1 }); if (mark) { mark.x0 = x; mark.y0 = y; mark.x1 = x + w; mark.y1 = y + h; S.marks.push(mark); } };
    F.dot = function (x, y, r, fill, mark, stroke) { S.dots.push({ cx: x, cy: y, r: r, fill: fill, stroke: stroke || [0, 0, 0, 0], sw: stroke ? 1 : 0, kind: 1, node: -1, a: 1 }); if (mark) { mark.x0 = x - r; mark.y0 = y - r; mark.x1 = x + r; mark.y1 = y + r; mark.cx = x; mark.cy = y; S.marks.push(mark); } };
    F.poly = function (pts, fill, stroke, mark) {   /* the renderer fans a shape out from one point: a shape that is not seen whole from its middle goes in as triangles */
      var n = pts.length / 2, mx = 0, my = 0; for (var i = 0; i < n; i++) { mx += pts[i * 2]; my += pts[i * 2 + 1]; } mx /= n; my /= n;
      S.polys.push({ pts: pts, c: [mx, my], fill: fill, stroke: stroke || [0, 0, 0, 0] });
      if (mark) { var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (i = 0; i < n; i++) { x0 = Math.min(x0, pts[i * 2]); x1 = Math.max(x1, pts[i * 2]); y0 = Math.min(y0, pts[i * 2 + 1]); y1 = Math.max(y1, pts[i * 2 + 1]); } mark.x0 = x0; mark.y0 = y0; mark.x1 = x1; mark.y1 = y1; mark.poly = pts; S.marks.push(mark); }
    };
    /** A band under a line (x, y top, y bottom per point) as quads, each one whole from its middle. */
    F.band = function (xs, top, bot, fill) { for (var i = 0; i + 1 < xs.length; i++) { if (!(top[i] === top[i] && top[i + 1] === top[i + 1])) continue; var p = [xs[i], top[i], xs[i + 1], top[i + 1], xs[i + 1], bot[i + 1], xs[i], bot[i]]; S.polys.push({ pts: p, c: [(xs[i] + xs[i + 1]) / 2, (top[i] + top[i + 1] + bot[i] + bot[i + 1]) / 4], fill: fill, stroke: [0, 0, 0, 0] }); } };
    F.wedge = function (cx, cy, r0, r1, a0, a1, fill, mark) {
      var step = 0.45, a = a0, k = a1 > a0 ? Math.max(1, Math.ceil((a1 - a0) / step - 1e-9)) : 0, ki = 0;   /* k equal pieces, so no sliver piece is left at the end (since 2.17.0) */
      while (ki++ < k) {
        var b = ki === k ? a1 : a0 + (a1 - a0) * ki / k, m = Math.max(2, Math.ceil((b - a) / 0.05)), p = [], i;
        for (i = 0; i <= m; i++) { var t = a + (b - a) * i / m; p.push(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1); }
        for (i = m; i >= 0; i--) { var t2 = a + (b - a) * i / m; p.push(cx + Math.cos(t2) * r0, cy + Math.sin(t2) * r0); }
        var am = (a + b) / 2, rm = (r0 + r1) / 2; S.polys.push({ pts: p, c: [cx + Math.cos(am) * rm, cy + Math.sin(am) * rm], fill: fill, stroke: [0, 0, 0, 0] });
        a = b;
      }
      if (mark) { mark.x0 = cx - r1; mark.y0 = cy - r1; mark.x1 = cx + r1; mark.y1 = cy + r1; mark.wedge = [cx, cy, r0, r1, a0, a1]; S.marks.push(mark); }
    };
    F.color = function (i) { var c = T.groups[((i % T.groups.length) + T.groups.length) % T.groups.length]; return F.hiCi >= 0 && i !== F.hiCi ? (NS.mix ? NS.mix(c, T.bg, 0.6) : F.gray) : c; };   /* when one series is highlighted, the others keep their own color at about 40% strength (as if 0.4 opacity on the background, but solid, so values on them stay readable) */
    /* exactly three color groups on the built-in set: mauve, light green and orange, the three most apart for every kind of color vision (scene's threeGroups, scene 1.12.0; plot 2.15.0) */
    F.three = function (n) { if (n === 3 && T.std && NS.threeGroups && !F.t3) { T.groups = NS.threeGroups(T.groups); F.groups = T.groups; F.t3 = true; } };
    F.cats3 = function (keys, vals, sort, cap) { var r = catsOf(keys, vals, sort, cap); F.three(r.list.length); return r; };
    F.gray = NS.mix ? NS.mix(T.muted, T.bg, 0.45) : T.muted;   /* the other series when one is highlighted */
    /** Axes: x and y are { kind: 'num' | 'time' | 'band', lo, hi, list, fmt, map(v) -> px, cats }. */
    F.axes = function (ax, ay, xName, yName, grid) {
      xName = axisName(xName); yName = axisName(yName);
      if (ax && (ax.kind === 'time' || ax.years) && /date|year|time|month|week|day|^yr$|period/i.test(xName || '')) xName = '';   /* the labels already say they are dates or years */
      var c = alpha(T.muted, 0.9), gc = alpha(T.boxLine, 0.35);
      if (ay && F.noY) {   /* values are on the marks: no number axis, no gridlines; the axis name sits small at the top left */
        if (yName && !F.keyRow) F.yName = F.text(F.L, F.Tp - 8, yName, 11, c, { align: 'l' });
      } else if (ay) {
        ay.list.forEach(function (v) { var y = ay.map(v); if (y < F.Tp - 1 || y > F.B + 1) return; if (grid !== false && ay.kind !== 'band') F.line([F.L, y, F.R, y], 1, gc); F.text(F.L - 8, y + 4, ay.fmt ? ay.fmt(v) : fmtNum(v), 11, c, { align: 'r' }); });
        if (yName) F.text(14, (F.Tp + F.B) / 2, yName, 12, T.fg, { rot: -Math.PI / 2, bold: true });
      }
      if (ax) {
        var labs = ax.list, maxN = Math.max(2, Math.floor((F.R - F.L) / 64)), every = ax.kind === 'band' ? Math.max(1, Math.ceil(labs.length / maxN)) : 1, rot = false, stag = 0;
        var labT = function (v) { return String(ax.fmt ? ax.fmt(v) : fmtNum(v)); };
        if (ax.kind === 'band') {   /* flat unless two shown labels would really touch (about 6.05 px a character at 11 px, 9 px gap); every label when they all fit flat; a long flat name wraps onto two lines */
          var wrapAll = false, fits = function (step) { var prevX = null, prevW = 0; for (var li = 0; li < labs.length; li += step) { var lx = ax.map(labs[li]) + ax.bw / 2, lw = wrap2(labT(labs[li]), wrapAll).reduce(function (m, t) { return Math.max(m, Math.min(14, t.length)); }, 0) * 6.05; if (prevX !== null && lx - prevX < (lw + prevW) / 2 + 9) return false; prevX = lx; prevW = lw; } return true; };
          if (every > 1 && fits(1)) every = 1; else if (!fits(every)) { wrapAll = true; if (every > 1 && fits(1)) every = 1; else rot = !fits(every); if (rot) wrapAll = false; }   /* crowded: every two-word name on two lines before anything tilts */
          if (every === 2 && !rot && F.clean) { stag = wrapAll ? 28 : 14; every = 1; }   /* clean look: when every other name would be left out, all names show on two staggered rows instead */
        } else {   /* numbers and dates: every 2nd (3rd, ...) label when two would touch (10 px gap at least) */
          var roomy = function (step) { var px = null, pw = 0; for (var li = 0; li < labs.length; li += step) { var lx = ax.map(labs[li]); if (lx < F.L - 1 || lx > F.R + 1) continue; var lw = labT(labs[li]).length * CW; if (lx - lw / 2 < F.L - 2) lx = F.L - 2 + lw / 2; if (px !== null && lx - px < (lw + pw) / 2 + 10) return false; px = lx; pw = lw; } return true; };
          for (var tn = labs.length - 1; tn >= 2 && !roomy(1); tn--) {   /* first fewer, rounder steps (2005, 2010 rather than 2001, 2005; Jan 1855, Jul rather than every 4th month) */
            if (ax.kind === 'time') { var tt = timeTicks(ax.lo, ax.hi, tn); ax.list = tt.list; ax.fmt = tt.fmt; }
            else { var t2 = ticks(ax.lo, ax.hi, tn).list; if (ax.years) t2 = t2.filter(function (v) { return v === Math.floor(v); }); ax.list = t2; }
            labs = ax.list;
          }
          while (every < labs.length && !roomy(every)) every++;
        }
        labs.forEach(function (v, i) {
          if (i % every) return; var x = ax.map(v) + (ax.kind === 'band' ? ax.bw / 2 : 0); if (x < F.L - 1 || x > F.R + 1) return; if (grid !== false && ax.kind !== 'band' && !F.noY) F.line([x, F.Tp, x, F.B], 1, gc);
          if (rot) { F.text(x, F.B + 16, clip(labT(v), 18), 11, c, { rot: -Math.PI / 5, align: 'r' }); return; }
          var ls = ax.kind === 'band' ? wrap2(labT(v), wrapAll) : [labT(v)]; var lw0 = ls.reduce(function (m, t) { return Math.max(m, Math.min(14, t.length)); }, 0) * CW, al = null, lx0 = x;
          if (ax.kind === 'band' && x - lw0 / 2 < F.L - 4) { al = { align: 'l' }; lx0 = F.L - 4; } else if (ax.kind === 'band' && x + lw0 / 2 > F.W - 4) { al = { align: 'r' }; lx0 = F.W - 4; }   /* an end name never runs past the number axis or the edge */
          else if (ax.kind !== 'band' && x - labT(v).length * CW / 2 < F.L - 2) { al = { align: 'l' }; lx0 = F.L - 2; }   /* a first number or date at the corner starts at the axis, clear of the values left of it */
          var sy = stag && i % 2 ? stag : 0; if (sy) F.line([x, F.B + 3, x, F.B + 7 + sy - 12], 1, alpha(T.muted, 0.5));   /* a short tick leads down to a name on the second row */
          ls.forEach(function (t, k) { F.text(lx0, F.B + 16 + sy + k * 14, clip(t, 14), 11, c, al); });
        });
        /* tilted names reach further down than the axis name sits; the names say what the axis is, so the axis name is left out rather than drawn over them */
        var drop = 0; if (rot) labs.forEach(function (v, i) { if (!(i % every)) drop = Math.max(drop, Math.min(18, labT(v).length) * 6.05 * Math.sin(Math.PI / 5) + 4); });
        if (stag) drop = stag + 10; if (xName && 16 + drop < F.H - 10 - F.B - 12) F.text((F.L + F.R) / 2, F.H - 10, xName, 12, T.fg, { bold: true });
      }
      F.line([F.L, F.B, F.R, F.B], 1, alpha(T.muted, 0.7));
    };
    F.legend = function (title, names, colorOf) {
      title = title ? axisName(title) || String(title) : ''; S.legendTitle = title; names.slice(0, 24).forEach(function (n, i) { S.legend.push({ k: 'group', c: colorOf ? colorOf(n, i) : F.color(i), t: n === '' ? '(blank)' : String(n), key: (isRest(n) ? 'o:' : 'p:') + n }); });
      if (!F.keyRow) return;   /* a row of swatches over the plot (room was made for it), so the picture and its SVG carry their own key */
      var x = F.L, y = 14, cw = 6.6, more = 0, nl = 18;
      var tw = title ? Math.min(24, String(title).length + 1) * cw * 1.05 + 10 : 0, sum = function (m) { var e = 0; S.legend.forEach(function (l) { e += 16 + Math.min(m, l.t.length) * cw + 14; }); return e - 14; };
      if (S.legend.length <= 3 && x + tw + sum(nl) > F.R) {   /* three names or fewer are always all shown (since 2.15.0): start at the left edge, then leave out the key's title, then shorten the names */
        x = 8; if (x + tw + sum(nl) > F.R) { title = ''; tw = 0; } while (nl > 4 && x + sum(nl) > F.R) nl--;
      }
      if (title) { F.text(x, y + 4, clip(title, 24) + ':', 12, T.fg, { align: 'l', bold: true }); x += tw; }
      var ws = S.legend.map(function (l) { return 16 + Math.min(nl, l.t.length) * cw + 14; }), end = x; ws.forEach(function (w) { end += w; });
      var lim = end - 14 > F.R ? F.R - 64 : F.R;   /* when not every name fits, room is kept for "+N more" so it never sits on the last name */
      S.legend.forEach(function (l, i) { var w = ws[i]; if (more || x + w - 14 > lim) { more++; return; } F.rect(x, y - 5, 11, 11, l.c); F.text(x + 16, y + 4, clip(l.t, nl), 12, T.fg, { align: 'l' }); x += w; });
      if (more) F.text(x, y + 4, '+' + more + ' more', 12, T.muted, { align: 'l' });
    };
    return F;
  }
  /** A name longer than 14 characters splits at the space nearest its middle (two lines under a flat axis); others stay one line. */
  function wrap2(s, all) { if (s.length <= (all ? 0 : 14)) return [s]; var best = -1; for (var i = 0; i < s.length; i++) if (s[i] === ' ' && (best < 0 || Math.abs(i - s.length / 2) < Math.abs(best - s.length / 2))) best = i; return best > 0 ? [s.slice(0, best), s.slice(best + 1)] : [s]; }
  var CLEAN_DEFAULT = true;
  /* the calm color set of the clean look: blues first (stacked parts read as one family), then teal, ocher and brick; marks read at 3:1 or better on the background */
  var CALM = { light: ['#1f4e79', '#4f8cc9', '#9cc3e6', '#2a8c82', '#c99a2e', '#b4533c', '#6f6aa6', '#7d8792', '#5b7f3a', '#b56f8e', '#3f6f78', '#9a8158'],
    dark: ['#6aa6e6', '#3d73b3', '#a9d0f2', '#45b3a6', '#e0b453', '#e07a62', '#9a95d6', '#a3abb5', '#88ad62', '#d996b3', '#6fa3ad', '#c4ab80'] };
  function isDark(T) { var b = T.bg; return 0.2126 * b[0] + 0.7152 * b[1] + 0.0722 * b[2] < 0.4; }
  function relLum(c) { var f = function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
  /** Dark or white ink for a name written on a fill, whichever reads better. */
  /** A label color close to c that reads at 4.5:1 on the background bg: c itself, or c mixed toward the text color fg step by step. */
  function readable(c, T) { var bg = T.bg, fg = T.fg, k, m, a, b; for (k = 0; k <= 8; k++) { m = [c[0] + (fg[0] - c[0]) * k / 10, c[1] + (fg[1] - c[1]) * k / 10, c[2] + (fg[2] - c[2]) * k / 10, 1]; a = relLum(m); b = relLum(bg); if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5) return m; } return fg; }
  function inkOn(fill) { var L = relLum(fill), d = (L + 0.05) / (relLum([0.11, 0.13, 0.17]) + 0.05), w = 1.05 / (L + 0.05); return d >= w ? [0.11, 0.13, 0.17, 1] : [1, 1, 1, 1]; }
  var CW = 6.05;   /* about the width of one character at 11 px */
  function clip(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
  function linear(lo, hi, a, b) { var k = hi > lo ? (b - a) / (hi - lo) : 0, f = function (v) { return a + (v - lo) * k; }; f.lo = lo; f.k = k; f.a = a; return f; }   /* lo, k and a are kept on the function so a long line can map its points without a call per point */
  /** A number or date axis from the values (with room at the ends when zero is not wanted). */
  function axisFor(vals, isTime, a, b, zero, n) {
    var lo = Infinity, hi = -Infinity; if (vals instanceof Float64Array && vals.length >= STAT_MIN && vals.up === true) { lo = vals[0]; hi = vals[vals.length - 1]; }   /* a rising column: its ends */ else if (vals instanceof Float64Array && vals.length >= STAT_MIN) { var st = colStat(vals); lo = st.lo; hi = st.hi; } else for (var i = 0; i < vals.length; i++) { var v = vals[i]; if (v === v) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (isTime) { var tt = timeTicks(lo, hi, n || 8); return { kind: 'time', lo: lo, hi: hi, list: tt.list, fmt: tt.fmt, map: linear(lo, hi === lo ? lo + 1 : hi, a, b) }; }
    var t = ticks(lo, hi, n || 6), ax = { kind: 'num', lo: t.lo, hi: t.hi, list: t.list, map: linear(t.lo, t.hi, a, b) };
    var tmax = Math.max(Math.abs(t.lo), Math.abs(t.hi)), tu = tmax >= 1e9 ? 1e9 : tmax >= 1e6 ? 1e6 : tmax >= 1e4 ? 1e3 : 1;
    if (tu > 1 && t.step >= tu / 1000) { var us = tu === 1e9 ? 'B' : tu === 1e6 ? 'M' : 'k', ud = 0; while (ud < 3 && t.list.some(function (v) { return Math.abs(Number((v / tu).toFixed(ud)) * tu - v) > t.step / 1000; })) ud++; ax.fmt = function (v) { if (v === 0) return '0'; var x = (v / tu).toFixed(ud); return (+x === 0 ? x.replace('-', '') : x) + us; }; }   /* one unit on the whole axis, set by its biggest number: 5k, 10k ... 40k, not 5,000 next to 10k (since 2.14.2) */
    if (t.step > 0 && t.step < 1 && !ax.fmt && (Math.max(Math.abs(t.lo), Math.abs(t.hi)) >= 100 || t.list.some(function (v, i) { return i && fmtNum(v) === fmtNum(t.list[i - 1]); }))) {   /* (since 2.14.4 also below 100 when two ticks would print the same: 47.70, 47.72, not 47.7 six times) */ var dp = Math.min(6, Math.ceil(-Math.log10(t.step) - 1e-9)); ax.fmt = function (v) { var x = v.toFixed(dp); return +x === 0 ? x.replace('-', '') : x; }; }   /* -118.4, -118.2, not -118 three times: ticks closer than 1 apart keep the decimals their step needs (since 2.13.0) */
    if ((lo >= 1800 || (vals.yearName && lo >= 1000)) && hi <= 2200 && hi - lo <= (vals.yearName ? 1200 : 300) && Array.prototype.every.call(vals, function (v) { return v !== v || v === Math.floor(v); })) {   /* whole numbers 1800 to 2200 are years: written 2015, not 2,015, and only whole-year ticks; from 1000 when the column is named year (since 2.12.2) */
      ax.list = ax.list.filter(function (v) { return v === Math.floor(v); }); ax.fmt = function (v) { return String(v); }; ax.years = true;
    }
    return ax;
  }
  function bandAxis(cats, a, b, pad) { var n = Math.max(1, cats.length), step = (b - a) / n, bw = step * (1 - (pad === undefined ? 0.2 : pad)), pos = new Map(); cats.forEach(function (c, i) { pos.set(c, a + i * step + (step - bw) / 2); }); return { kind: 'band', list: cats, bw: bw, step: step, map: function (c) { return pos.get(c); }, fmt: function (c) { return c === '' ? '(blank)' : String(c); } }; }

  /* ---------------------------------------------------------------- reading the table */
  /** A table given as columns, { name: array, ... } (plain arrays or typed arrays, the shape lfc-pack's unpackColumns returns; since 2.19.0), or null
      when t is a list of rows. n is the longest column. */
  /** A column given as its summary (since 2.22.0): { min, max } arrays holding the lowest and highest value of each run of rows (what a packed
      file keeps so a chart needs no unpacking), with optional first and last (the column's end values), n (rows) and bin (rows per run). */
  function isSum(c) { return !!c && typeof c === 'object' && !Array.isArray(c) && !ArrayBuffer.isView(c) && ((isList(c.min) && isList(c.max)) || (typeof c.n === 'number' && typeof c.bin === 'number')); }
  function isList(a) { return !!a && (Array.isArray(a) || ArrayBuffer.isView(a)) && typeof a.length === 'number'; }
  /** True when a table holds summaries: { name: summary }. */
  function sumsOf(t) { if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.length === 'number') return false; var k, any = false; for (k in t) { if (!Object.prototype.hasOwnProperty.call(t, k)) continue; if (isSum(t[k])) any = true; } return any; }
  var SUM_ERR = 'netflow-plot: a table of summaries ({ min, max } per column) draws a line chart only: give type "line", x and y, both as summaries of the same length, and no color';
  /** Two point columns from the summaries of x and y: the first value, then for every run its low and high (in the order the line most
      likely ran, a quarter and three quarters of the way across the run), then the last value. A long line is then drawn as its band. */
  function sumCols(t, xk, yk) {
    var sx = t[xk], sy = t[yk]; if (!isSum(sx) || !isSum(sy) || !isList(sy.min) || !isList(sy.max) || sy.min.length !== sy.max.length) throw new Error(SUM_ERR);
    var nb = sy.min.length, xlo = sx.min, xhi = sx.max, b;
    if (!isList(xlo) || !isList(xhi)) {   /* x is just the row number: made from n and bin */
      if (!(sx.bin > 0) || !(sx.n >= 0)) throw new Error(SUM_ERR);
      xlo = new Float64Array(nb); xhi = new Float64Array(nb); for (b = 0; b < nb; b++) { xlo[b] = b * sx.bin; xhi[b] = Math.max(xlo[b], Math.min(sx.n, (b + 1) * sx.bin) - 1); }
    }
    if (xlo.length !== nb || xhi.length !== nb) throw new Error(SUM_ERR);
    var hasF = typeof sy.first === 'number' && sy.first === sy.first, hasL = typeof sy.last === 'number' && sy.last === sy.last, m = nb * 2 + (hasF ? 1 : 0) + (hasL ? 1 : 0);
    var X = new Float64Array(m), Y = new Float64Array(m), o = 0, prev = hasF ? sy.first : NaN, lo, hi, x0, w, up;
    if (hasF && nb) { X[o] = +xlo[0]; Y[o++] = sy.first; }
    for (b = 0; b < nb; b++) {
      lo = +sy.min[b]; hi = +sy.max[b]; x0 = +xlo[b]; w = +xhi[b] - x0;
      up = !(Math.abs(prev - lo) > Math.abs(prev - hi));   /* the end nearer to where the line was comes first */
      X[o] = x0 + w * 0.25; Y[o++] = up ? lo : hi; X[o] = x0 + w * 0.75; Y[o++] = up ? hi : lo;
      if (hi === hi) prev = up ? hi : lo;
    }
    if (hasL && nb) { X[o] = +xhi[nb - 1]; Y[o++] = sy.last; }
    var c = {}; c[xk] = X; c[yk] = Y; return { c: c, n: m };
  }
  /** All the values behind a table of summaries, when the caller also gave them (`full` on each summary: a list, or a function that returns one, called only when the values are needed). Null when y has none. */
  function fullOf(c) { var f = c.full; if (typeof f === 'function') f = f(); return isList(f) ? f : null; }
  var ROWNO = null;
  function sumFull(t, xk, yk) {
    var sx = t[xk], sy = t[yk]; if (!isSum(sx) || !isSum(sy) || sy.full == null) return null;
    if (sx.full == null && (isList(sx.min) || !(sx.n >= 0))) return null;
    var Y = fullOf(sy), X, i, n; if (!Y) return null;
    if (sx.full != null) { X = fullOf(sx); if (!X) return null; }
    else {   /* x is the row number: one list of 0, 1, 2... is kept and reused (up to 2,097,152 rows) */
      n = Math.min(sx.n, Y.length);
      if (ROWNO && ROWNO.length >= n) X = ROWNO.subarray(0, n); else { X = new Float64Array(n); for (i = 0; i < n; i++) X[i] = i; if (n <= 2097152) ROWNO = X; }
      X.up = true;
    }
    var c = {}; c[xk] = X; c[yk] = Y; return { c: c, n: Math.min(X.length, Y.length) };
  }
  var SUM = false;   /* while make() draws a line from summaries: always the band, never a dot per point */
  function colsOf(t) {
    if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.length === 'number') return null;
    var n = 0, any = false, k, c;
    for (k in t) { if (!Object.prototype.hasOwnProperty.call(t, k)) continue; c = t[k]; if (!(Array.isArray(c) || ArrayBuffer.isView(c)) || typeof c.length !== 'number') return null; any = true; if (c.length > n) n = c.length; }
    return any ? { c: t, n: n } : null;
  }
  /** Rows made from a table of columns, for the paths that read rows one by one (the chart picked for you, flows, trees, the takeaway). */
  function rowsOf(t) {
    if (sumsOf(t)) throw new Error(SUM_ERR);
    var co = colsOf(t); if (!co) return t;
    var keys = Object.keys(co.c), rows = new Array(co.n), i, j, r;
    for (i = 0; i < co.n; i++) { r = {}; for (j = 0; j < keys.length; j++) if (i < co.c[keys[j]].length) r[keys[j]] = co.c[keys[j]][i]; rows[i] = r; }
    return rows;
  }
  function reader(rows, o, cols) {
    if (cols) return colReader(cols);
    var HAS = Object.prototype.hasOwnProperty, get = o.get || function (r, k) { var a = r.attrs; if (a && HAS.call(a, k)) return a[k]; a = r[k]; return typeof a === 'function' || (k === '__proto__' && !HAS.call(r, k)) ? undefined : a; };   /* a column named toString: a row without it has no value */
    var cache = new Map();
    var R = {
      n: rows.length,
      raw: function (k) { var key = 'r' + k; if (cache.has(key)) return cache.get(key); var out = new Array(rows.length); for (var i = 0; i < rows.length; i++) out[i] = get(rows[i], k); cache.set(key, out); return out; },
      /** numbers of a column (dates as ms when the column is mostly dates); .time says which */
      num: function (k) {
        var key = 'n' + k; if (cache.has(key)) return cache.get(key);
        var out, good = 0, dates = 0, i, nr = rows.length;
        /* a long column of plain numbers is read straight from the rows, with no list of raw values in between (since 2.18.1; the same numbers) */
        if (nr > 400 && !cache.has('r' + k)) {
          var fo = new Float64Array(nr), fv, fr, fa;
          if (o.get) for (i = 0; i < nr; i++) { fv = get(rows[i], k); if (typeof fv !== 'number') break; fo[i] = fv; if (fv - fv === 0) good++; }
          else for (i = 0; i < nr; i++) { fr = rows[i]; fa = fr.attrs; fv = fa && HAS.call(fa, k) ? fa[k] : fr[k]; if (typeof fv !== 'number') break; fo[i] = fv; if (fv - fv === 0) good++; }
          if (i === nr && good >= 0.8 * nr) { if (good < nr) noInf(fo); if (/year|^yr$/i.test(k)) fo.yearName = true; cache.set(key, fo); return fo; }
          good = 0;
        }
        var raw = R.raw(k); out = new Float64Array(rows.length);
        for (i = 0; i < raw.length; i++) { var v = num(raw[i]); out[i] = v; if (v === v) good++; }
        if (good < 0.8 * countFilled(raw)) { var dt = new Float64Array(rows.length), seen = new Map(); for (i = 0; i < raw.length; i++) { var rv = raw[i], d = typeof rv === 'string' ? seen.get(rv) : undefined; if (d === undefined) { d = dateMs(rv); if (typeof rv === 'string') seen.set(rv, d); } dt[i] = d; if (d === d) dates++; }   /* each date text is read once */ if (dates > good) { dt.time = true; out = dt; } }
        if (!out.time && /year|^yr$/i.test(k)) out.yearName = true;   /* a column named year: 1565 is a year, not 1,565 (since 2.12.2) */
        cache.set(key, out); return out;
      },
      /** Two number columns of a long table read in one walk of the rows (since 2.18.1): each row is visited once instead of twice. Only when both are plain numbers all the way; otherwise nothing is kept and num() reads them as before. */
      pre: function (k1, k2) {
        var nr = rows.length, i, r, a, v, w, g1 = 0, g2 = 0, p1 = -Infinity, u1 = true;
        if (nr <= 400 || o.get || k1 === k2 || cache.has('n' + k1) || cache.has('n' + k2) || cache.has('r' + k1) || cache.has('r' + k2)) return;
        var c1 = new Float64Array(nr), c2 = new Float64Array(nr);
        for (i = 0; i < nr; i++) {
          r = rows[i]; a = r.attrs;
          if (a) { v = HAS.call(a, k1) ? a[k1] : r[k1]; w = HAS.call(a, k2) ? a[k2] : r[k2]; } else { v = r[k1]; w = r[k2]; }
          if (typeof v !== 'number' || typeof w !== 'number') return;
          c1[i] = v; c2[i] = w; if (v - v === 0) g1++; if (w - w === 0) g2++;
          if (!(v > p1)) u1 = false; p1 = v;   /* does the first column rise all the way? (what colUp() asks, answered in the same walk since 2.20.1) */
        }
        c1.up = u1;
        if (g1 >= 0.8 * nr) { if (g1 < nr) { noInf(c1); c1.up = false; } if (/year|^yr$/i.test(k1)) c1.yearName = true; cache.set('n' + k1, c1); }
        if (g2 >= 0.8 * nr) { if (g2 < nr) noInf(c2); if (/year|^yr$/i.test(k2)) c2.yearName = true; cache.set('n' + k2, c2); }
      },
      cat: function (k) { var key = 'c' + k; if (cache.has(key)) return cache.get(key); var raw = R.raw(k), out = new Array(raw.length); for (var i = 0; i < raw.length; i++) out[i] = raw[i] === undefined || raw[i] === null ? '' : String(raw[i]); cache.set(key, out); return out; },
      label: function (i) { var r = rows[i]; return r.label !== undefined ? r.label : r.id !== undefined ? r.id : r.from !== undefined ? r.from + ' \u2192 ' + r.to : 'row ' + (i + 1); }
    };
    return R;
  }
  /** The same reader over a table of columns (since 2.19.0). A Float64Array column is used as it is, through a view of its own so nothing is
      written on the caller's array; other columns are read value by value as a row's values would be. */
  function colReader(cols) {
    var C = cols.c, n = cols.n, cache = new Map(), has = function (k) { return Object.prototype.hasOwnProperty.call(C, k); };
    var at = function (k, i) { var c = has(k) ? C[k] : null; return c && i < c.length ? c[i] : undefined; };
    var R = {
      n: n,
      raw: function (k) { var key = 'r' + k; if (cache.has(key)) return cache.get(key); var c = has(k) ? C[k] : null, out; if (c && c.length === n && Array.isArray(c)) out = c; else { out = new Array(n); if (c) for (var i = 0; i < c.length; i++) out[i] = c[i]; } cache.set(key, out); return out; },
      num: function (k) {
        var key = 'n' + k; if (cache.has(key)) return cache.get(key);
        var c = has(k) ? C[k] : null, out, good = 0, dates = 0, i, v;
        if (c && c.length === n && ArrayBuffer.isView(c) && !(typeof BigInt64Array !== 'undefined' && (c instanceof BigInt64Array || c instanceof BigUint64Array)) && !(c instanceof DataView)) {
          out = c instanceof Float64Array ? c.subarray(0) : Float64Array.from(c);
          if (/year|^yr$/i.test(k)) out.yearName = true; cache.set(key, out); return out;
        }
        var raw = R.raw(k); out = new Float64Array(n);
        for (i = 0; i < n; i++) { v = num(raw[i]); out[i] = v; if (v === v) good++; }
        if (good < 0.8 * countFilled(raw)) { var dt = new Float64Array(n), seen = new Map(); for (i = 0; i < n; i++) { var rv = raw[i], d = typeof rv === 'string' ? seen.get(rv) : undefined; if (d === undefined) { d = dateMs(rv); if (typeof rv === 'string') seen.set(rv, d); } dt[i] = d; if (d === d) dates++; } if (dates > good) { dt.time = true; out = dt; } }
        if (!out.time && /year|^yr$/i.test(k)) out.yearName = true;
        cache.set(key, out); return out;
      },
      pre: function () { },
      cat: function (k) { var key = 'c' + k; if (cache.has(key)) return cache.get(key); var raw = R.raw(k), out = new Array(n); for (var i = 0; i < n; i++) out[i] = raw[i] === undefined || raw[i] === null ? '' : String(raw[i]); cache.set(key, out); return out; },
      label: function (i) { var l = at('label', i), d, f; if (l !== undefined) return l; d = at('id', i); if (d !== undefined) return d; f = at('from', i); return f !== undefined ? f + ' \u2192 ' + at('to', i) : 'row ' + (i + 1); }
    };
    return R;
  }
  function mostlyNum(R, k) { var v = R.num(k), g = 0; for (var i = 0; i < v.length; i++) if (v[i] === v[i]) g++; return g > 0 && g >= 0.8 * countFilled(R.raw(k)); }
  var NOT_PCT = /p.?val|corr|coef|^r2$|index|score|^lat|^lon|^x$|^y$/i;
  /** Fractions: every value of y is between 0 and 1, some are not whole, the name does not say it is something else, and each bar or point is one row or an average (a sum of rates is not a rate). */
  function fractionCol(R, sp, type) {
    if (!(type === 'bar' || type === 'dotplot' || type === 'line') || !sp.y || sp.color || sp.stack || NOT_PCT.test(sp.y)) return false;
    var v = R.num(sp.y), i, frac = 0, n = 0; if (v.time) return false;
    if (v instanceof Float64Array && v.length >= STAT_MIN) { var st = colStat(v); if (!st.in01) return false; n = st.n; frac = st.frac; }
    else for (i = 0; i < v.length; i++) { if (v[i] !== v[i]) continue; if (v[i] < 0 || v[i] > 1) return false; n++; if (v[i] > 0 && v[i] < 1) frac++; }
    if (!n || frac < n / 2) return false;
    if (sp.agg === 'mean' || sp.agg === 'median') return true;
    if (sp.agg && sp.agg !== 'sum') return false;
    var xs = sp.x ? R.raw(sp.x) : null, seen = new Set(); if (!xs) return false;
    for (i = 0; i < xs.length; i++) { var key = String(xs[i]); if (seen.has(key)) return false; seen.add(key); }
    return true;
  }
  function countFilled(a) { var c = 0; for (var i = 0; i < a.length; i++) if (a[i] !== undefined && a[i] !== null && a[i] !== '' && (typeof a[i] !== 'number' || a[i] - a[i] === 0)) c++; return c; }
  /** Categories in a stable order: by total (biggest first), by name, or as they come. */
  var HI = null;   /* while make() runs with options.highlight: { name, F, ck: color column, xk: x column } */
  /** Moves the shapes in the highlight color to the end of their lists, so they are drawn over the gray ones. */
  function lift(S, c) {
    var same = function (f) { return f && f[0] === c[0] && f[1] === c[1] && f[2] === c[2]; };
    var up = function (list, key) { var a = [], b = []; for (var i = 0; i < list.length; i++) (same(list[i][key]) ? b : a).push(list[i]); return a.concat(b); };
    S.curves = up(S.curves, 'color'); S.dots = up(S.dots, 'fill'); S.polys = up(S.polys, 'fill');
  }
  function catsOf(keys, vals, sort, cap) {
    var tot = new Map(), first = [];
    for (var i = 0; i < keys.length; i++) { var k = keys[i]; if (!tot.has(k)) { tot.set(k, 0); first.push(k); } var v = vals ? vals[i] : 1; if (v === v) tot.set(k, tot.get(k) + v); }
    var list = first.slice();
    if (sort === 'name') list.sort(function (a, b) { var x = num(a), y = num(b); return x === x && y === y ? x - y : a < b ? -1 : a > b ? 1 : 0; });
    else if (sort !== 'none') list.sort(function (a, b) { return tot.get(b) - tot.get(a); });
    var other = null;
    var hi = HI && (keys === HI.ck || keys === HI.xk) ? HI.name : undefined;   /* the highlighted series (or bar) keeps its own place, never folded into Other */
    var rest = null;
    if (cap && list.length > cap) { var keep = hi !== undefined && list.indexOf(hi) >= cap - 1; other = list.slice(keep ? cap - 2 : cap - 1); if (keep) other.splice(other.indexOf(hi), 1); list = list.slice(0, keep ? cap - 2 : cap - 1); if (keep) list.push(hi); rest = restOf('Other', list); list.push(rest); }   /* a real value named Other keeps its own place; the rest is named so the two never read the same (since 2.17.0; before, a real Other joined the rest) */
    if (hi !== undefined) { if (keys === HI.ck) HI.F.hiCi = list.indexOf(hi); if (keys === HI.xk) HI.F.hiX = list.indexOf(hi) >= 0 ? hi : undefined; }
    return { list: list, other: other ? new Set(other) : null, rest: rest, tot: tot };
  }
  /** Values grouped by (x category, color category), aggregated. */
  function cross(xk, ck, v, how, xcats, ccats) {
    var map = new Map(), i;   /* rows grouped by x, then by color, in two maps; the pair key is made once a cell */
    for (i = 0; i < xk.length; i++) {
      var a = xcats.other && xcats.other.has(xk[i]) ? xcats.rest : xk[i], b = ck ? (ccats.other && ccats.other.has(ck[i]) ? ccats.rest : ck[i]) : '';
      var m2 = map.get(a); if (!m2) { m2 = new Map(); map.set(a, m2); }
      var l = m2.get(b); if (!l) { l = []; l.rows = []; m2.set(b, l); } l.push(v ? v[i] : 1); l.rows.push(i);
    }
    var out = new Map(); map.forEach(function (m2, a) { m2.forEach(function (l, b) { out.set(gk(a, b), { v: aggregate(l, v ? how : 'count'), rows: l.rows }); }); });
    return out;
  }

  /* ---------------------------------------------------------------- the charts */
  var CH = {};
  CH.bar = function (F, R, sp) {
    var xk = R.cat(sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', ck = sp.color && sp.color !== sp.x ? R.cat(sp.color) : null;
    var xc = catsOf(xk, v, sp.top > 0 ? 'value' : sp.sort || 'value', sp.top > 0 ? Math.floor(sp.top) + 1 : sp.horizontal ? 60 : 50), cc = ck ? F.cats3(ck, v, 'value', 12) : { list: [''], other: null };
    var cell = cross(xk, ck, v, how, xc, cc), mode = ck ? (sp.stack || 'stack') : 'none', horiz = !!sp.horizontal;
    if (sp.top > 0 && xc.other && v && how === 'sum' && !G_ADD.test(sp.y)) {   /* top: the rest is one bar; a value that does not add up (a rate, a score) shows the average of the rest, named so */
      var OA = restOf('Others, average', xc.list), R0 = xc.rest; xc.list = xc.list.map(function (x) { return x === R0 ? OA : x; }); xc.rest = OA;
      cc.list.forEach(function (c) { var e = cell.get(gk(R0, c)); if (!e) return; cell.delete(gk(R0, c)); cell.set(gk(OA, c), { v: aggregate(e.rows.map(function (r) { return v[r]; }), 'mean'), rows: e.rows }); });
    } else if (sp.top > 0 && xc.other) { var OS = restOf('Others', xc.list), R1 = xc.rest; xc.list = xc.list.map(function (x) { return x === R1 ? OS : x; }); xc.rest = OS; cc.list.forEach(function (c) { var e = cell.get(gk(R1, c)); if (e) { cell.delete(gk(R1, c)); cell.set(gk(OS, c), e); } }); }
    var totals = new Map(), lo = 0, hi = 0;
    xc.list.forEach(function (x) { var pos = 0, neg = 0, t = 0; cc.list.forEach(function (c) { var e = cell.get(gk(x, c)); if (!e || e.v !== e.v) return; if (e.v >= 0) pos += e.v; else neg += e.v; t += Math.abs(e.v); }); totals.set(x, t); if (mode === 'group' || mode === 'none') { cc.list.forEach(function (c) { var e = cell.get(gk(x, c)); if (e && e.v === e.v) { lo = Math.min(lo, e.v); hi = Math.max(hi, e.v); } }); } else { lo = Math.min(lo, neg); hi = Math.max(hi, pos); } });
    if (mode === 'normalize') { lo = 0; hi = 1; }
    if (horiz) { F.L = Math.min(220, 20 + 7 * Math.min(28, Math.max.apply(null, xc.list.map(function (s) { return String(s).length; }).concat([4])))); }
    var band = horiz ? bandAxis(xc.list, F.Tp, F.B, 0.18) : bandAxis(xc.list, F.L, F.R, 0.18), val = horiz ? axisFor([lo, hi], false, F.L, F.R, true) : axisFor([lo, hi], false, F.B, F.Tp, true);
    if (mode === 'normalize') val.fmt = function (p) { return Math.round(p * 100) + '%'; };
    if (!ck) F.hiCi = -1;   /* no color column (or color is x): a highlight picks one bar */
    else F.hiX = undefined;
    var navy = mode === 'none' && !ck && lo < 0 && F.clean && !F.palette0 ? F.navy : null;   /* a bar chart with values below zero: navy above, red below */
    var zero = val.map(0), colOf = function (ci) { return ck ? F.color(ci) : navy || F.color(0); }, segs = [], ends = [];
    xc.list.forEach(function (x) {
      var b0 = band.map(x), up = 0, dn = 0, tot = totals.get(x) || 1, nC = cc.list.length, sUp = 0, sDn = 0;
      cc.list.forEach(function (c, ci) {
        var e = cell.get(gk(x, c)); if (!e || e.v !== e.v) return;
        var v0, v1, s0 = b0, sw = band.bw;
        if (mode === 'group') { sw = band.bw / nC; s0 = b0 + ci * sw; v0 = 0; v1 = e.v; }
        else if (mode === 'normalize') { v0 = up; up += Math.abs(e.v) / tot; v1 = up; }
        else if (mode === 'stack') { if (e.v >= 0) { v0 = up; up += e.v; v1 = up; } else { v0 = dn; dn += e.v; v1 = dn; } }
        else { v0 = 0; v1 = e.v; }
        var a = val.map(v0), b = val.map(v1), col = mode === 'none' && !ck && e.v < 0 ? F.T.bad : colOf(ci);
        if (F.hiX !== undefined && x !== F.hiX) col = F.gray;   /* highlight one bar, gray the rest (no color column) */
        if (sp.top > 0 && !ck && isRest(x)) col = F.gray;   /* the rest of a top-N chart is a lighter gray, so the named bars lead */
        var mark = { rows: e.rows, t: (x === '' ? '(blank)' : x) + (ck ? ' \u00b7 ' + (c || '(blank)') : '') + ': ' + fmtNum(e.v) };
        if (horiz) F.rect(a, s0, b - a, sw, col, mark); else F.rect(s0, b, sw, a - b, col, mark);
        var vt = mode === 'normalize' ? Math.round(Math.abs(e.v) / tot * 100) + '%' : fmtNum(e.v);
        if (mode === 'stack' || mode === 'normalize') { segs.push({ s0: s0, sw: sw, a: a, b: b, t: vt, col: col }); if (e.v >= 0) sUp += e.v; else sDn += e.v; }
        else ends.push({ s0: s0, sw: sw, end: b, neg: v1 < v0, t: vt, col: col });
      });
      if (mode === 'stack') { if (sUp > 0 || !sDn) ends.push({ s0: b0, sw: band.bw, end: val.map(up), neg: false, t: fmtNum(sUp) }); if (sDn < 0) ends.push({ s0: b0, sw: band.bw, end: val.map(dn), neg: true, t: fmtNum(sDn) }); }
    });
    /* clean look: every bar end gets its value when all of them fit beside their bars; otherwise the number axis stays */
    if (F.clean) F.noY = ends.every(function (q) { return horiz ? q.sw >= 12 : q.t.length * CW <= q.sw + Math.max(4, band.step - band.bw - 4); }) && (ends.length || segs.length);
    if (horiz) { F.axes(null, null); var vy = val; if (!F.noY) { var hvt = function (t) { return mode === 'normalize' ? Math.round(t * 100) + '%' : fmtNum(t); }, hev = 1; while (hev < vy.list.length && vy.list.some(function (t, ti) { if (ti % hev || ti + hev >= vy.list.length) return false; var t2 = vy.list[ti + hev]; return vy.map(t2) - vy.map(t) < (hvt(t).length + hvt(t2).length) * CW / 2 + 10; })) hev++; vy.list.forEach(function (t, ti) { var x = vy.map(t); F.line([x, F.Tp, x, F.B], 1, F.alpha(F.T.boxLine, 0.35)); if (ti % hev === 0) F.text(x, F.B + 16, hvt(t), 11, F.alpha(F.T.muted, 0.9)); }); }   /* every 2nd (3rd, ...) number when two would touch (since 2.13.0) */ var every = Math.max(1, Math.ceil(13 / Math.max(1, band.step || (F.B - F.Tp) / Math.max(1, xc.list.length)))); xc.list.forEach(function (x, xi) { if (xi % every) return; F.text(F.L - 8, band.map(x) + band.bw / 2 + 4, clip(x === '' ? '(blank)' : x, 28), 11, F.T.fg, { align: 'r' }); });   /* names 13 px apart at least: when the bars are thinner, every k-th name */ F.line([zero, F.Tp, zero, F.B], 1, F.alpha(F.T.muted, 0.8)); }
    else { F.axes(band, val, sp.x, sp.y ? (how === 'sum' ? '' : how + ' of ') + sp.y : 'Rows'); F.line([F.L, zero, F.R, zero], 1, F.alpha(F.T.muted, 0.8)); }
    if (F.noY) {
      ends.forEach(function (q) {
        if (horiz) { var room = F.R - q.end; F.text(q.neg ? q.end - 5 : (room > q.t.length * CW + 6 ? q.end + 5 : q.end - 5), q.s0 + q.sw / 2 + 4, q.t, 11, room > q.t.length * CW + 6 || q.neg ? F.T.fg : inkOn(q.col || F.color(0)), { align: q.neg || room <= q.t.length * CW + 6 ? 'r' : 'l' }); }
        else F.text(q.s0 + q.sw / 2, q.neg ? q.end + 14 : q.end - 5, q.t, 11, F.T.fg, null);
      });
      /* a stacked part is named inside itself when the number fits there */
      segs.forEach(function (q) {
        var len = Math.abs(q.b - q.a), across = q.sw, tw = q.t.length * CW;
        if (horiz ? (len >= tw + 6 && across >= 13) : (len >= 15 && across >= tw + 4)) F.text(horiz ? (q.a + q.b) / 2 : q.s0 + q.sw / 2, horiz ? q.s0 + q.sw / 2 + 4 : (q.a + q.b) / 2 + 4, q.t, 11, inkOn(q.col), null);
      });
    }
    if (ck) F.legend(sp.color, cc.list, function (n, i) { return F.color(i); });
  };
  CH.dotplot = function (F, R, sp) {
    var xk = R.cat(sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', ck = sp.color ? R.cat(sp.color) : null;
    var xc = catsOf(xk, v, sp.sort || 'value', 60), cc = ck ? F.cats3(ck, v, 'value', 8) : { list: [''], other: null }, cell = cross(xk, ck, v, how, xc, cc), all = [];
    cell.forEach(function (e) { all.push(e.v); });
    if (!ck && !sp.sort) { var cv = function (x) { var e = cell.get(gk(x, '')); return e && e.v === e.v ? e.v : -Infinity; }; xc.list = xc.list.slice().sort(function (p, q) { return cv(q) - cv(p); }); }   /* one dot per name: biggest first by the drawn value (an average sorts by the average, not the total; since 2.14.7) */
    F.L = Math.min(220, 20 + 7 * Math.min(28, Math.max.apply(null, xc.list.map(function (s) { return String(s).length; }).concat([4]))));
    var band = bandAxis(xc.list, F.Tp, F.B, 0), val = axisFor(all, false, F.L, F.R - (F.clean && !ck ? 44 : 0), false), dv = F.clean && !ck && band.step >= 11, vt = fmtFor(all);   /* clean look, one dot per name: each dot carries its value, no gridlines or number axis (since 2.14.7) */
    if (dv && val.fmt && val.list.length > 1) { var vstep = Math.abs(val.list[1] - val.list[0]), vdp = vstep < 1 ? Math.min(6, Math.ceil(-Math.log10(vstep) - 1e-9) + 1) : -1; if (vdp >= 0) vt = function (v) { return v.toFixed(vdp); }; }   /* values one decimal finer than the scale's steps, so close averages read apart */
    var tkT = function (t) { return val.fmt ? val.fmt(t) : fmtNum(t); }, tkE = 1; while (tkE < val.list.length && val.list.some(function (t, ti) { if (ti % tkE || ti + tkE >= val.list.length) return false; var t2 = val.list[ti + tkE]; return Math.abs(val.map(t2) - val.map(t)) < (tkT(t).length + tkT(t2).length) * CW / 2 + 10; })) tkE++;   /* every 2nd (3rd, ...) number when two would touch (since 2.14.9) */
    if (!dv) val.list.forEach(function (t, ti) { var x = val.map(t); F.line([x, F.Tp, x, F.B], 1, F.alpha(F.T.boxLine, 0.35)); if (ti % tkE === 0) F.text(x, F.B + 16, tkT(t), 11, F.alpha(F.T.muted, 0.9)); });
    else if (sp.y) F.text(F.L, F.Tp - 8, axisName(how === 'mean' ? 'Average ' + tName(sp.y) : sp.y) + (val.lo > 0 ? ', scale starts at ' + (val.fmt ? val.fmt(val.lo) : fmtNum(val.lo)) : ''), 11, F.alpha(F.T.muted, 0.9), { align: 'l' });   /* the name of the values, and a plain note when the scale does not start at zero */
    var nEvery = Math.max(1, Math.ceil(13 / Math.max(1, band.step))), dr = Math.max(2, Math.min(5, band.step / 2 - 0.5));   /* names 13 px apart at least (every k-th name when the rows are thinner) and dots that fit their row (since 2.14.9; before, names and dots piled up) */
    xc.list.forEach(function (x, xi) {
      var y = band.map(x) + band.bw / 2, xs = [];
      F.line([F.L, y, F.R, y], 1, F.alpha(F.T.boxLine, 0.25));
      cc.list.forEach(function (c, ci) { var e = cell.get(gk(x, c)); if (e && e.v === e.v) xs.push(val.map(e.v)); });
      if (xs.length > 1) F.line([Math.min.apply(null, xs), y, Math.max.apply(null, xs), y], 2, F.alpha(F.T.muted, 0.8));
      cc.list.forEach(function (c, ci) { var e = cell.get(gk(x, c)); if (e && e.v === e.v) { F.dot(val.map(e.v), y, dr, F.color(ci), { rows: e.rows, t: x + (ck ? ' \u00b7 ' + c : '') + ': ' + fmtNum(e.v) }); if (dv) F.text(val.map(e.v) + dr + 4, y + 4, vt(e.v), 11, readable(F.color(ci), F.T), { align: 'l', bold: true }); } });
      if (xi % nEvery === 0) F.text(F.L - 8, y + 4, clip(x === '' ? '(blank)' : x, 28), 11, F.T.fg, { align: 'r' });
    });
    if (ck) F.legend(sp.color, cc.list);
  };
  /** Rows sorted along x, one line per color category; smooth = moving average, index = each line from 100 at its first value. */
  function series(F, R, sp, typed) {
    var x = R.num(sp.x), y = sp.y ? R.num(sp.y) : null, ck = sp.color ? R.cat(sp.color) : null, how = sp.agg || 'sum';
    var cc = ck ? F.cats3(ck, y, 'value', 12) : { list: [''], other: null }, by = new Map(), distinct = 0;
    /* one plain line (no colors, no smoothing or index, many points) whose x runs strictly up and has no empty x: no grouping is needed, the line is the column pair itself (since 2.17.1; the lists come out the same) */
    if (!ck && y && !sp.smooth && !sp.index && x.length > 400) {
      var up = true, xq = x.length, i0, xv, pv = -Infinity, big = typed && xq >= STAT_MIN && x instanceof Float64Array && y instanceof Float64Array;
      if (big) up = colUp(x); else for (i0 = 0; i0 < xq; i0++) { xv = x[i0]; if (!(xv > pv)) { up = false; break; } pv = xv; }
      if (up) {
        var mm = how === 'min' || how === 'max' || how === 'median', cnt = how === 'count', yv0;
        /* the caller can take the number columns as they are (since 2.18.1): no copy is made, unless the values would change (a count, or a -0 that a sum turns into 0) */
        if (big && !cnt) { var ty = y; if (!mm && colStat(y).z) { ty = new Float64Array(xq); for (i0 = 0; i0 < xq; i0++) ty[i0] = 0 + y[i0]; ty.st = y.st; } return { list: [{ name: '', ci: 0, xs: x, ys: ty, rows: null }], time: !!x.time, cats: cc.list }; }
        var fx = new Array(xq), fy = new Array(xq);
        for (i0 = 0; i0 < xq; i0++) { fx[i0] = x[i0]; yv0 = y[i0]; fy[i0] = cnt ? 1 : yv0 !== yv0 ? NaN : mm ? yv0 : 0 + yv0; }
        return { list: [{ name: '', ci: 0, xs: fx, ys: fy, rows: null }], time: !!x.time, cats: cc.list };
      }
    }
    /* each x of a line keeps its first row and value as plain numbers; a list is made only when a second row lands on the same x (most lines
       have one row per x, so 20,000 rows no longer make 40,000 small lists; since 2.14.5). The values and rows come out the same. */
    for (var i = 0; i < x.length; i++) {
      if (x[i] !== x[i]) continue;
      var c = ck ? (cc.other && cc.other.has(ck[i]) ? cc.rest : ck[i]) : '', m = by.get(c); if (!m) { m = { at: new Map(), v1: [], r1: [], more: [] }; by.set(c, m); }
      var k0 = m.at.get(x[i]), yv = y ? y[i] : 1;
      if (k0 === undefined) { m.at.set(x[i], m.v1.length); m.v1.push(yv); m.r1.push(i); m.more.push(null); distinct++; }
      else { var mo = m.more[k0]; if (!mo) mo = m.more[k0] = { vals: [m.v1[k0]], rows: [m.r1[k0]] }; mo.vals.push(yv); mo.rows.push(i); }
    }
    var one = function (v, h) { if (h === 'count') return 1; if (v !== v) return NaN; if (h === 'min' || h === 'max' || h === 'median') return v; var s = 0; s += v; return s; };   /* aggregate() of a one-value list */
    var out = [];
    cc.list.forEach(function (c, ci) {
      var m = by.get(c); if (!m) return;
      var h = y ? how : 'count', xs = Array.from(m.at.keys()).sort(function (a, b) { return a - b; }), ks = xs.map(function (q) { return m.at.get(q); });
      var ys = ks.map(function (k) { var mo = m.more[k]; return mo ? aggregate(mo.vals, h) : one(m.v1[k], h); });
      var rows = distinct <= 400 ? ks.map(function (k) { var mo = m.more[k]; return mo ? mo.rows : [m.r1[k]]; }) : null;   /* the rows are read only for the dots of small charts */
      if (sp.smooth > 1) { var w = Math.floor(sp.smooth), sm = new Array(ys.length), s = 0, q = []; for (var j = 0; j < ys.length; j++) { q.push(ys[j]); s += ys[j]; if (q.length > w) s -= q.shift(); sm[j] = s / q.length; } ys = sm; }
      if (sp.index) { var base = ys.find(function (v) { return v === v && v !== 0; }) || 1; ys = ys.map(function (v) { return v / base * 100; }); }
      out.push({ name: c, ci: ci, xs: xs, ys: ys, rows: rows });
    });
    return { list: out, time: !!x.time, cats: cc.list };
  }
  /** pts: x,y pairs left to right (or right to left). Runs of points in one whole-pixel column shrink to at most four: first, lowest, highest, last, kept in their original order. */
  function pixelColumns(pts) {
    var n = pts.length / 2, out = [], i = 0, j, col, mn, mx, imn, imx, y, a, b, c, d, t;
    while (i < n) {
      col = Math.floor(pts[i * 2]); mn = mx = pts[i * 2 + 1]; imn = imx = i;
      for (j = i + 1; j < n && Math.floor(pts[j * 2]) === col; j++) { y = pts[j * 2 + 1]; if (y < mn) { mn = y; imn = j; } if (y > mx) { mx = y; imx = j; } }
      a = i; b = imn; c = imx; d = j - 1;
      if (b > c) { t = b; b = c; c = t; }
      out.push(pts[a * 2], pts[a * 2 + 1]);
      if (b !== a) out.push(pts[b * 2], pts[b * 2 + 1]);
      if (c !== b && c !== a) out.push(pts[c * 2], pts[c * 2 + 1]);
      if (d !== c && d !== b && d !== a) out.push(pts[d * 2], pts[d * 2 + 1]);
      i = j;
    }
    return out;
  }
  /** The same points as mapping every x,y pair and (over 5,000 points) passing them through pixelColumns, made in one walk of two number columns (since 2.18.1). mx, my: axis maps from linear(). */
  function linePts(xs, ys, mx, my) {
    var n = xs.length, xa = mx.a, xl = mx.lo, xk = mx.k, ya = my.a, yl = my.lo, yk = my.k, i, j, c = 0, out, o = 0, yv, py, col, mn, mxv, imn, imx, a, b, d, e, t;
    c = colStat(ys).n;
    if (c * 2 <= 10000) { out = new Array(c * 2); for (i = 0; i < n; i++) { yv = ys[i]; if (yv !== yv) continue; out[o++] = xa + (xs[i] - xl) * xk; out[o++] = ya + (yv - yl) * yk; } return out; }
    out = []; i = 0; while (i < n && ys[i] !== ys[i]) i++;
    while (i < n) {
      col = Math.floor(xa + (xs[i] - xl) * xk); mn = mxv = ya + (ys[i] - yl) * yk; imn = imx = e = i;
      for (j = i + 1; j < n; j++) { yv = ys[j]; if (yv !== yv) continue; t = xa + (xs[j] - xl) * xk; if (!(t >= col && t < col + 1)) break; py = ya + (yv - yl) * yk; if (py < mn) { mn = py; imn = j; } if (py > mxv) { mxv = py; imx = j; } e = j; }
      a = i; b = imn; d = imx;
      if (b > d) { t = b; b = d; d = t; }
      out.push(xa + (xs[a] - xl) * xk, ya + (ys[a] - yl) * yk);
      if (b !== a) out.push(xa + (xs[b] - xl) * xk, ya + (ys[b] - yl) * yk);
      if (d !== b && d !== a) out.push(xa + (xs[d] - xl) * xk, ya + (ys[d] - yl) * yk);
      if (e !== d && e !== b && e !== a) out.push(xa + (xs[e] - xl) * xk, ya + (ys[e] - yl) * yk);
      i = j;
    }
    return out;
  }
  /** A thinned line as a band (since 2.20.0): for each whole-pixel column its lowest and highest point, widened to reach half way to the
      neighbor columns' joining points, and grown 1 px up and down (the 2 px stroke). Columns that are not neighbors (a gap) are joined through
      the two joining points themselves. c: the columns from bandCols() or lineCols(). Returns { xs, top, bot } for F.band. */
  function lineBand(c) {
    var K = c.K, FX = c.FX, FY = c.FY, LX = c.LX, LY = c.LY, MN = c.MN, MX = c.MX, n = K.length, xs = [], top = [], bot = [], i, a, b, m, nearP, nearQ;
    for (i = 0; i < n; i++) {
      a = MN[i]; b = MX[i]; nearP = i > 0 && K[i - 1] === K[i] - 1; nearQ = i + 1 < n && K[i + 1] === K[i] + 1;
      if (nearP) { m = (LY[i - 1] + FY[i]) / 2; if (m < a) a = m; if (m > b) b = m; }
      if (nearQ) { m = (LY[i] + FY[i + 1]) / 2; if (m < a) a = m; if (m > b) b = m; }
      if (i > 0 && !nearP) { xs.push(FX[i]); top.push(FY[i] - 1); bot.push(FY[i] + 1); }
      xs.push(i === 0 ? FX[i] : i === n - 1 ? LX[i] : K[i] + 0.5); top.push(a - 1); bot.push(b + 1);
      if (i + 1 < n && !nearQ) { xs.push(LX[i]); top.push(LY[i] - 1); bot.push(LY[i] + 1); }
    }
    for (i = 1; i < xs.length; i++) if (xs[i] < xs[i - 1]) xs[i] = xs[i - 1];
    return { xs: xs, top: top, bot: bot };
  }
  /** The pixel columns of thinned points (x,y pairs): for each, its column number, first and last point, lowest and highest y. Null when x ever runs backward (the caller strokes the line). */
  function bandCols(pts) {
    var n = pts.length / 2, K = [], FX = [], FY = [], LX = [], LY = [], MN = [], MX = [], q = -1, i, x, y, k;
    for (i = 0; i < n; i++) {
      x = pts[i * 2]; y = pts[i * 2 + 1]; k = Math.floor(x); if (q >= 0 && k < K[q]) return null;
      if (q < 0 || K[q] !== k) { q++; K[q] = k; FX[q] = LX[q] = x; FY[q] = LY[q] = MN[q] = MX[q] = y; } else { LX[q] = x; LY[q] = y; if (y < MN[q]) MN[q] = y; if (y > MX[q]) MX[q] = y; }
    }
    return { K: K, FX: FX, FY: FY, LX: LX, LY: LY, MN: MN, MX: MX };
  }
  /** The same columns straight from two number columns whose x rises (since 2.20.1): the end of each pixel column is found on x alone, and the
      lowest and highest value are found on the values before any is mapped to pixels, so 100,000 points cost two short walks. mx, my: axis maps
      from linear(), mx rising. Gives exactly what bandCols(linePts(...)) gives. */
  function lineCols(xs, ys, mx, my) {
    var n = xs.length, xa = mx.a, xl = mx.lo, xk = mx.k, ya = my.a, yl = my.lo, yk = my.k, whole = colStat(ys).n === n;
    var K = [], FX = [], FY = [], LX = [], LY = [], MN = [], MX = [], q = 0, i = 0, j, k, col, xt, lo, hi, a, e, v, p, r;
    while (i < n) {
      col = Math.floor(xa + (xs[i] - xl) * xk); xt = xl + (col + 1 - xa) / xk;
      j = i + 1; k = 1; while (j + k < n && xs[j + k] < xt) { j += k; k += k; }                /* x rises: the end is found by doubling steps, then halving */
      while (k > 1) { k >>= 1; if (j + k < n && xs[j + k] < xt) j += k; }
      if (j < n && xs[j] < xt) j++;
      while (j < n && xa + (xs[j] - xl) * xk < col + 1) j++;                 /* the exact end, by the same sum the points are mapped with */
      while (j - 1 > i && !(xa + (xs[j - 1] - xl) * xk < col + 1)) j--;
      if (whole) { a = i; e = j - 1; lo = hi = ys[i]; for (k = i + 1; k < j; k++) { v = ys[k]; lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      else { a = -1; e = -1; lo = Infinity; hi = -Infinity; for (k = i; k < j; k++) { v = ys[k]; if (v !== v) continue; if (a < 0) a = k; e = k; if (v < lo) lo = v; if (v > hi) hi = v; } }
      if (a >= 0) {
        p = ya + (lo - yl) * yk; r = ya + (hi - yl) * yk;
        K[q] = col; FX[q] = xa + (xs[a] - xl) * xk; FY[q] = ya + (ys[a] - yl) * yk; LX[q] = xa + (xs[e] - xl) * xk; LY[q] = ya + (ys[e] - yl) * yk; MN[q] = p < r ? p : r; MX[q] = p < r ? r : p; q++;
      }
      i = j;
    }
    return { K: K, FX: FX, FY: FY, LX: LX, LY: LY, MN: MN, MX: MX };
  }
  CH.line = function (F, R, sp) {
    var s = series(F, R, sp, true), allX = [], allY = [], whole = s.list.length === 1 && s.list[0].xs instanceof Float64Array && s.list[0].ys instanceof Float64Array;   /* one plain line: the columns themselves, not copies */
    if (whole) { allX = s.list[0].xs; allY = s.list[0].ys; } else s.list.forEach(function (l) { allX = allX.concat(l.xs); allY = allY.concat(l.ys); }); if (sp.x && R.num(sp.x).yearName) allX.yearName = true;
    /* clean look: each line is named at its right end (no key row over the chart), up to 10 lines; room for the names is kept on the right */
    var ends = F.clean && !!sp.color && !F.keyRow && s.list.length > 1, ew = 0;
    if (ends && s.list.length > Math.min(16, Math.max(10, Math.floor((F.B - F.Tp) / 14)))) { ends = false; F.keyRow = true; F.Tp = 44; }   /* names at the line ends while each can have 14 px (up to 16 lines), else the key row */
    /* clean look: no number axis and no gridlines; each line's first and last values are written on it (a single line also gets its high and low) */
    var vt = fmtFor(allY), lastY = function (l) { for (var j = l.ys.length - 1; j >= 0; j--) if (l.ys[j] === l.ys[j]) return l.ys[j]; return NaN; };
    var nameRows = function (l, w) { var n = l.name || '(blank)'; if (!w || n.length <= 16 || n.indexOf(' ') < 0) return [clip(n, 16)]; var ws = n.split(' '), a = ws[0], k = 1; while (k < ws.length && (a + ' ' + ws[k]).length <= 16) a += ' ' + ws[k++]; return k < ws.length ? [clip(a, 16), clip(ws.slice(k).join(' '), 16)] : [clip(a, 16)]; };
    var wrapN = false; if (ends) { var rows = 0; s.list.forEach(function (l) { rows += nameRows(l, true).length; }); wrapN = (rows - 1) * 14 <= F.B - 1 - (F.Tp + 8); }   /* a long name goes on two lines, when every name still gets its own 14 px rows (since 2.14.9; before, it was cut off with ...) */
    if (ends) { s.list.forEach(function (l) { var nr = nameRows(l, wrapN); nr[nr.length - 1] += F.clean ? ' ' + vt(lastY(l)) : ''; nr.forEach(function (t) { ew = Math.max(ew, t.length * CW); }); }); F.R = Math.max(F.L + 120, F.R - ew - 8); }
    else if (F.clean && s.list.length === 1) { var lw = vt(lastY(s.list[0])).length * CW; F.R = Math.max(F.L + 120, F.R - lw - 8); }
    var ax = axisFor(allX, s.time, F.L, F.R, false, 8), ay = axisFor(allY, false, F.B, F.Tp, !!sp.zero);
    if (F.clean) F.noY = true;
    F.axes(ax, ay, sp.x, sp.index ? sp.y + ' (first value = 100)' : sp.y || 'Rows');
    var many = s.list.reduce(function (a, l) { return a + l.xs.length; }, 0), tags = [], starts = [];
    s.list.forEach(function (l) {
      var pts, pn = 0, col = F.color(l.ci), thin = false, bc = null;
      if (whole && ax.map.k !== undefined && ay.map.k !== undefined) {
        thin = SUM || colStat(l.ys).n * 2 > 10000;
        if (thin && ax.map.k > 0 && ax.map.k < Infinity && ay.map.k === ay.map.k && colUp(l.xs)) { bc = lineCols(l.xs, l.ys, ax.map, ay.map); var bq = bc.K.length - 1; pts = bq >= 0 ? [bc.FX[0], bc.FY[0], bc.LX[bq], bc.LY[bq]] : []; }   /* since 2.20.1: no thinned points are made, only the first and last (the labels use them) */
        else pts = linePts(l.xs, l.ys, ax.map, ay.map);
      }
      else {
        pts = new Array(l.xs.length * 2);
        for (var j = 0; j < l.xs.length; j++) { if (l.ys[j] !== l.ys[j]) continue; pts[pn++] = ax.map(l.xs[j]); pts[pn++] = ay.map(l.ys[j]); }
        pts.length = pn;
        if (pn > 10000) { pts = pixelColumns(pts); thin = true; }
      }   /* since 2.18.0: over 5,000 points, each pixel column keeps its first, lowest, highest and last point, in order (the drawn line looks the same; 100,000 points build in a fifth of the time) */
      if (thin && !bc && pts.length >= 4) bc = bandCols(pts);
      var bd = bc && bc.K.length ? lineBand(bc) : null;
      if (bd) F.band(bd.xs, bd.top, bd.bot, col);   /* since 2.20.0: a thinned line is drawn as a band, which a browser paints several times faster than the zigzag stroke */
      else F.line(pts, 2, col);
      if (many <= 400 && !SUM) for (var k = 0; k < l.xs.length; k++) if (l.ys[k] === l.ys[k]) F.dot(ax.map(l.xs[k]), ay.map(l.ys[k]), 2.5, col, { rows: l.rows[k], t: (l.name ? l.name + ' \u00b7 ' : '') + (s.time ? dayText(l.xs[k]) : ax.fmt ? ax.fmt(l.xs[k]) : fmtNum(l.xs[k])) + ': ' + fmtNum(l.ys[k]) });
      if (F.clean && pts.length) {   /* values on the line: first point to the left of the plot, last point after the name (or alone for one line) */
        var fi = 0; while (l.ys[fi] !== l.ys[fi]) fi++;
        if ((pts[0] <= F.L + 2 && (ends || s.list.length === 1 || !sp.color)) || s.list.length === 1) starts.push({ x: pts[0] - 6, y: pts[1] + 4, t: vt(l.ys[fi]), c: readable(col, F.T) });   /* in series order: the biggest series first */
        if (s.list.length === 1) {
          var hiK = -1, loK = -1, k2, nk = 0; if (whole) { var ls = colStat(l.ys); hiK = ls.hiK; loK = ls.loK; nk = ls.n; } else for (k2 = 0; k2 < l.ys.length; k2++) if (l.ys[k2] === l.ys[k2]) { nk++; if (hiK < 0 || l.ys[k2] > l.ys[hiK]) hiK = k2; if (loK < 0 || l.ys[k2] < l.ys[loK]) loK = k2; }
          var lk = l.ys.length - 1; while (l.ys[lk] !== l.ys[lk]) lk--;
          F.text(pts[pts.length - 2] + 6, pts[pts.length - 1] + 4, vt(l.ys[lk]), 11, readable(col, F.T), { align: 'l', bold: true });
          [hiK, loK].forEach(function (k3, w) { if (nk < 3 || k3 === fi || k3 === lk || (w && l.ys[loK] === l.ys[hiK])) return; var hx = ax.map(l.xs[k3]), hy = ay.map(l.ys[k3]), side = w ? hy + 16 > F.B - 2 : hy - 8 < F.Tp + 2; F.text(side ? hx + 6 : hx, side ? Math.min(hy + 4, F.B - 1) : hy + (w ? 16 : -8), vt(l.ys[k3]), 11, readable(col, F.T), side ? { bold: true, align: 'l' } : { bold: true }); });   /* (since 2.14.1 a value beside the point stays above the bottom edge, clear of the dates under it) beside the point when above or below would leave the plot */
        }
      }
      if (ends && pts.length) { var nr = nameRows(l, wrapN); nr[nr.length - 1] += F.clean ? ' ' + vt(lastY(l)) : ''; tags.push({ x: pts[pts.length - 2] + 6, y: pts[pts.length - 1] + 4, t: nr, c: readable(col, F.T) }); }
      else if (s.list.length > 1 && pts.length && !F.keyRow) F.text(pts[pts.length - 2] + 6, pts[pts.length - 1] + 4, clip(l.name || '(blank)', 16), 11, col, { align: 'l' });
    });
    if (tags.length) {   /* names at the line ends, moved apart (14 px since 2.14.0, was 13) so they never overlap, and kept inside the chart */
      var tx = 0; tags.forEach(function (g) { if (g.x > tx) tx = g.x; }); tags.forEach(function (g) { g.x = tx; });   /* one column of names after the last line end, so a name never sits on a line that runs on past where its own line stopped (since 2.14.8) */
      tags.sort(function (a, b) { return a.y - b.y; });
      var i, lo = F.Tp + 8, hi = F.B - 1;   /* (since 2.14.0: F.B - 1, was F.B + 4, so the lowest name stays clear of the year under the corner) */
      for (i = 0; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, i ? tags[i - 1].y + 14 * tags[i - 1].t.length : lo);   /* a two-line name takes two rows */
      for (i = tags.length - 1; i >= 0; i--) tags[i].y = Math.min(tags[i].y, i < tags.length - 1 ? tags[i + 1].y - 14 * tags[i].t.length : hi - 14 * (tags[i].t.length - 1));
      tags.forEach(function (g) { g.t.forEach(function (t, r) { F.text(g.x, g.y + 14 * r, t, 11, g.c, { align: 'l', bold: true }); }); });
    }
    if (starts.length) {   /* first values left of their lines: each stays within 7 px of its point; one that would touch a value already placed is left out (visuals review, 2026.11.07) */
      var kept = [], lo2 = F.Tp + 8, hi2 = F.B - 1;
      starts.forEach(function (g) {
        var w = g.t.length * CW, offs = [0, -7, 7];
        for (var q = 0; q < offs.length; q++) {
          var y = Math.min(hi2, Math.max(lo2, g.y + offs[q]));
          if (kept.every(function (k) { return Math.abs(k.y - y) >= 13 || g.x - w > k.x + 4 || k.x - k.w > g.x + 4; })) { g.y = y; g.w = w; kept.push(g); return; }
        }
      });
      kept.forEach(function (g) { F.text(g.x, g.y, g.t, 11, g.c, { align: 'r', bold: true }); });
    }
    if (s.list.length > 1) { F.R -= 0; F.legend(sp.color, s.cats); }
  };
  CH.area = function (F, R, sp) {
    var s = series(F, R, sp), mode = sp.stack || 'stack', xsAll = new Set(); s.list.forEach(function (l) { l.xs.forEach(function (x) { xsAll.add(x); }); });
    var X = Array.from(xsAll).sort(function (a, b) { return a - b; }), K = s.list.length, M = X.length, at = new Map(); X.forEach(function (x, i) { at.set(x, i); });
    var Y = s.list.map(function (l) { var a = new Float64Array(M); for (var j = 0; j < l.xs.length; j++) { var v = l.ys[j]; a[at.get(l.xs[j])] = v === v ? Math.max(0, v) : 0; } return a; });
    var lo = [], hi = [], k, j;
    for (k = 0; k < K; k++) { lo.push(new Float64Array(M)); hi.push(new Float64Array(M)); }
    for (j = 0; j < M; j++) {
      var tot = 0; for (k = 0; k < K; k++) tot += Y[k][j];
      var base = mode === 'stream' ? -tot / 2 : 0;   /* a stream sits around the middle line (the "silhouette" offset) */
      for (k = 0; k < K; k++) { var v2 = mode === 'normalize' ? (tot ? Y[k][j] / tot : 0) : Y[k][j]; if (mode === 'none') { lo[k][j] = 0; hi[k][j] = v2; } else { lo[k][j] = base; base += v2; hi[k][j] = base; } }
    }
    var all = []; for (k = 0; k < K; k++) for (j = 0; j < M; j++) { all.push(lo[k][j], hi[k][j]); }
    var ax = axisFor(X, s.time, F.L, F.R, false, 8), ay = axisFor(all, false, F.B, F.Tp, mode !== 'stream');
    if (mode === 'normalize') ay.fmt = function (p) { return Math.round(p * 100) + '%'; };
    F.axes(ax, mode === 'stream' ? null : ay, sp.x, mode === 'stream' ? '' : sp.y || 'Rows');
    var px = X.map(function (x) { return ax.map(x); });
    for (k = 0; k < K; k++) {
      var col = F.color(s.list[k].ci), top = Array.from(hi[k], function (v) { return ay.map(v); }), bot = Array.from(lo[k], function (v) { return ay.map(v); });
      F.band(px, top, bot, F.alpha(col, mode === 'none' ? 0.35 : 0.85));
      var pts = []; for (j = 0; j < M; j++) pts.push(px[j], top[j]); F.line(pts, 1.2, col);
    }
    var nm = s.list.map(function (l) { return l.name || 'value'; });   /* the tooltip text of a column is built when it is asked for (a getter), not for every column up front (since 2.16.1) */
    function colMark(j) { return { x0: px[j] - 3, x1: px[j] + 3, y0: F.Tp, y1: F.B, get t() { var parts = [], q; for (q = 0; q < K; q++) if (Y[q][j]) parts.push(nm[q] + ' ' + fmtNum(Y[q][j])); return (s.time ? dayText(X[j]) : fmtNum(X[j])) + ': ' + parts.join(', '); } }; }
    for (j = 0; j < M; j++) F.S.marks.push(colMark(j));
    if (K > 1) F.legend(sp.color, s.cats);
  };
  function scatterCore(F, R, sp, join) {
    var x = R.num(sp.x), y = R.num(sp.y), sz = sp.size ? R.num(sp.size) : null, ck = sp.color ? R.cat(sp.color) : null, n = x.length;
    var ax = axisFor(x, !!x.time, F.L, F.R, false), ay = axisFor(y, !!y.time, F.B, F.Tp, false);
    F.axes(ax, ay, sp.x, sp.y);
    var cc = ck ? F.cats3(ck, null, 'value', 12) : null, ci = cc ? new Map(cc.list.map(function (c, i) { return [c, i]; })) : null;
    var smax = 0; if (sz) for (var i = 0; i < n; i++) if (sz[i] > smax) smax = sz[i];
    var base = n > 20000 ? 1.6 : n > 2000 ? 2.4 : 3.6, op = n > 20000 ? 0.45 : n > 2000 ? 0.65 : 0.85, pts = [];
    for (i = 0; i < n; i++) {
      if (x[i] !== x[i] || y[i] !== y[i]) continue;
      var r = sz ? 2 + 22 * Math.sqrt(Math.max(0, sz[i]) / (smax || 1)) : base, c = ck ? (cc.other && cc.other.has(ck[i]) ? ci.get(cc.rest) : ci.get(ck[i])) : 0;
      var px = ax.map(x[i]), py = ay.map(y[i]); pts.push(px, py);
      F.dot(px, py, r, F.alpha(F.color(c || 0), sz ? 0.6 : op), n <= 5000 ? { rows: i, t: R.label(i) + ': ' + fmtNum(x[i]) + ', ' + fmtNum(y[i]) } : null, sz ? F.alpha(F.color(c || 0), 1) : null);
    }
    if (join) F.line(pts, 1.4, F.alpha(F.T.line, 0.8));
    if (n > 5000) F.S.plotGrid = { x: x, y: y, ax: ax, ay: ay, label: R.label };   /* big scatters: pointing uses a grid, not one mark a dot */
    if (ck) F.legend(sp.color, cc.list);
    return { ax: ax, ay: ay, x: x, y: y };
  }
  CH.scatter = function (F, R, sp) { scatterCore(F, R, sp, false); };
  CH.connected = function (F, R, sp) { scatterCore(F, R, sp, true); };
  CH.voronoi = function (F, R, sp) {
    var res = scatterCore(F, R, sp, false), pts = [], idx = [];
    for (var i = 0; i < res.x.length && pts.length < 6000; i++) if (res.x[i] === res.x[i] && res.y[i] === res.y[i]) { pts.push(res.ax.map(res.x[i]), res.ay.map(res.y[i])); idx.push(i); }
    var cells = voronoiCells(pts, F.L, F.Tp, F.R, F.B);
    cells.forEach(function (poly) { if (!poly || poly.length < 6) return; for (var q = 0; q < poly.length; q += 2) F.line([poly[q], poly[q + 1], poly[(q + 2) % poly.length], poly[(q + 3) % poly.length]], 0.8, F.alpha(F.T.muted, 0.6)); });
  };
  /* Places for a swarm of dots with radius r: each dot as near the middle line as it can sit without touching one already placed (only dots
     within 2r along x can touch), in steps of half a radius. px runs up. Null when a dot would have to go more than `room` from the middle. */
  function swarm(px, r, room) {
    if (!px.length) return new Float64Array(0);
    if (!(room >= 0)) return null;   /* a chart too low for even one dot of this size */
    var n = px.length, K = Math.floor(room / (r * 0.5) + 1e-9), d2 = 4 * r * r - 1e-6, h2 = r * r * 0.25, most = 2 * (room / r + 1) + 2, i, q, t, k, head = 0;
    for (i = 0; i < n; i++) { while (px[i] - px[head] > 2 * r) head++; if (i - head + 1 > most) return null; }   /* more dots in one dot's width than any packing holds: no need to try */
    var at = new Int32Array(n), used = new Int32Array(2 * K + 9), out = new Float64Array(n);
    for (i = 0, head = 0; i < n; i++) {
      while (px[i] - px[head] > 2 * r) head++;
      for (q = head; q < i; q++) { var dx = px[i] - px[q], c = at[q] + K + 4; for (t = 0; t < 4 && dx * dx + t * t * h2 < d2; t++) used[c + t] = used[c - t] = i + 1; }
      for (k = 0; k <= K; k++) { if (used[K + 4 + k] !== i + 1) { at[i] = k; break; } if (used[K + 4 - k] !== i + 1) { at[i] = -k; break; } }
      if (k > K) return null;
      out[i] = at[i] * r * 0.5;
    }
    return out;
  }
  /* Every row a dot. Dots that do not fit between the top and the axis get smaller; rows that share a value may sit side by side in a pile; when even
     small dots do not fit, columns count the rows and a note says so (since 2.24.0; before, dots piled onto each other and out of the picture). */
  CH.beeswarm = function (F, R, sp) {
    var x = R.num(sp.x), ck = sp.color ? R.cat(sp.color) : null, cc = ck ? F.cats3(ck, null, 'value', 12) : null, n = x.length, ax = axisFor(x, !!x.time, F.L, F.R, false), i, j, k;
    var ord = []; for (i = 0; i < n; i++) if (x[i] === x[i]) ord.push(i);
    ord.sort(function (a, b) { return x[a] - x[b]; });
    var N = ord.length, mid = (F.Tp + F.B) / 2, half = (F.B - F.Tp) / 2, r0 = n > 3000 ? 2 : n > 800 ? 3 : 4.5, px = new Float64Array(N), cis = ck ? new Map(cc.list.map(function (c, q) { return [c, q]; })) : null;
    var ci = function (row) { return !ck ? 0 : cc.other && cc.other.has(ck[row]) ? cc.list.length - 1 : cis.get(ck[row]); }, say = function (v) { return x.time ? dayText(v) : fmtNum(v); };
    for (i = 0; i < N; i++) px[i] = ax.map(x[ord[i]]);
    var from = []; for (i = 0; i < N; i++) if (!i || x[ord[i]] !== x[ord[i - 1]]) from.push(i);   /* where each different value starts */
    var D = from.length, tall = 0; from.push(N); for (k = 0; k < D; k++) tall = Math.max(tall, from[k + 1] - from[k]);
    var gapOf = function (map) { var g = Infinity; for (var q = 1; q < D; q++) g = Math.min(g, map(x[ord[from[q]]]) - map(x[ord[from[q - 1]]])); return g; };
    var dot = function (row, X, Y, r) { F.dot(X, Y, r, F.color(ci(row)), n <= 5000 ? { rows: row, t: R.label(row) + ': ' + say(x[row]) } : null); };
    var note = function (t) { F.S.note = t; if (t.length * CW > F.R - F.L) t = t.split(':')[0]; F.text(F.R, F.Tp - 8, t, 11, F.alpha(F.T.muted, 0.9), { align: 'r' }); };
    var whole = !x.time; for (i = 0; whole && i < N; i++) if (x[ord[i]] !== Math.floor(x[ord[i]])) whole = false;
    var wholeTicks = function (a) { if (whole) a.list = a.list.filter(function (v) { return v === Math.floor(v); }); return a; };   /* ratings 1 to 5: no 1.5 or 2.5 on the axis */
    var done = false, big = N > 20000, as0 = big ? null : swarm(px, r0, half - r0 - 1);   /* what fits at the usual size is drawn as before, to the byte */
    for (var r = as0 ? r0 : 4.5; !done && r >= 1.5 && !big; r = r > r0 && r * 0.85 < r0 ? r0 : r > 1.5 && r * 0.85 < 1.5 ? 1.5 : r * 0.85) {
      var ys = as0 || (r < r0 ? swarm(px, r, half - r - 1) : null);
      if (ys) { F.axes(ax, null, sp.x, ''); for (i = 0; i < N; i++) dot(ord[i], px[i], mid + ys[i], r); done = true; break; }
      /* a pile for each value: `wide` dots across for all of them, so a pile's height still tells how many rows it holds */
      var step = 2 * r + 0.5, rowsMax = Math.floor((2 * half - 2 * r - 2) / step) + 1, wide = Math.ceil(tall / rowsMax), pad = wide * step / 2, ap = axisFor(x, !!x.time, F.L + pad, F.R - pad, false), gap = gapOf(ap.map);
      if (wide < 2 || wide * step > 0.6 * Math.min(gap, F.R - F.L)) continue;
      while (tall / (wide + 1) > wide + 1 && (wide + 1) * step <= 0.3 * Math.min(gap, F.R - F.L)) wide++;
      pad = wide * step / 2; ap = wholeTicks(axisFor(x, !!x.time, F.L + pad, F.R - pad, false)); F.axes(ap, null, sp.x, '');
      for (k = 0; k < D; k++) {
        var rows = ord.slice(from[k], from[k + 1]), X0 = ap.map(x[rows[0]]), high = Math.ceil(rows.length / wide);
        if (ck) rows.sort(function (a, b) { return ci(a) - ci(b); });
        for (j = 0; j < rows.length; j++) { var line = Math.floor(j / wide), len = Math.min(wide, rows.length - line * wide); dot(rows[j], X0 + (j % wide - (len - 1) / 2) * step, mid + ((high - 1) / 2 - line) * step, r); }
      }
      note('Rows with the same value sit side by side'); done = true;
    }
    if (!done) {   /* counted columns: one for each value when they are few, else equal steps */
      var lo = ax.lo, w, nb;
      var g0 = gapOf(ax.map), each = D <= 60 && g0 >= 8, bw = 0, cnt, left, right;
      if (each) { nb = D; bw = Math.min(64, 0.7 * g0); ax = wholeTicks(axisFor(x, !!x.time, F.L + bw / 2, F.R - bw / 2, false)); bw = Math.min(bw, 0.7 * gapOf(ax.map)); }
      else if (whole) { lo = x[ord[0]]; w = Math.ceil((x[ord[N - 1]] - lo + 1) / 40); nb = Math.ceil((x[ord[N - 1]] - lo + 1) / w); lo -= 0.5; }
      else { nb = 40; w = (ax.hi - ax.lo) / nb || 1; }
      var bin = [], tops = new Float64Array(nb), top = 0; for (k = 0; k < nb; k++) bin.push([]);
      for (i = 0, k = 0; i < N; i++) { if (each) while (i >= from[k + 1]) k++; else k = Math.max(0, Math.min(nb - 1, Math.floor((x[ord[i]] - lo) / w))); bin[k].push(ord[i]); if (++tops[k] > top) top = tops[k]; }
      F.noY = !!(F.clean && each && bin.every(function (b) { return fmtNum(b.length).length * CW <= bw / 0.7 - 4; }));
      var ay = axisFor([0, top], false, F.B, F.Tp + (F.noY ? 20 : 6), true);   /* room for the counts under the note */
      F.axes(ax, ay, sp.x, 'Rows');
      for (k = 0; k < nb; k++) {
        if (!tops[k]) continue;
        if (each) { left = ax.map(x[bin[k][0]]) - bw / 2; right = left + bw; } else { left = Math.max(F.L, ax.map(lo + k * w)) + 0.5; right = Math.min(F.R, ax.map(lo + (k + 1) * w)) - 0.5; }
        var a = whole && !each ? lo + k * w + 0.5 : lo + k * w, b = whole && !each ? a + w - 1 : a + w, name = each ? say(x[bin[k][0]]) : a === b ? say(a) : say(a) + ' to ' + say(b), up = 0; cnt = [];
        bin[k].forEach(function (row) { var c = ci(row); (cnt[c] = cnt[c] || []).push(row); });
        cnt.forEach(function (l, c) { F.rect(left, ay.map(up + l.length), right - left, ay.map(up) - ay.map(up + l.length), F.color(c), { rows: l, t: name + ': ' + fmtNum(l.length) + ' rows' + (ck ? ' (' + (cc.list[c] || '(blank)') + ')' : '') }); up += l.length; });
        if (F.noY) F.text((left + right) / 2, ay.map(up) - 5, fmtNum(up), 11, F.T.fg, null);
      }
      note('Too many rows for a dot each: the columns count them');
    }
    if (ck) F.legend(sp.color, cc.list);
  };
  CH.hist = function (F, R, sp) {
    var x = R.num(sp.x), ck = sp.color ? R.cat(sp.color) : null, cc = ck ? F.cats3(ck, null, 'value', 8) : { list: [''], other: null };
    var t = axisFor(x, !!x.time, F.L, F.R, false, Math.min(60, sp.bins || Math.max(8, Math.round(Math.sqrt(x.length))))), lo = t.lo, hi = t.hi, nb = Math.max(1, Math.min(200, sp.bins || Math.ceil(Math.log2(Math.max(2, x.length)) + 1) * 2)), w = (hi - lo) / nb || 1;
    var cnt = cc.list.map(function () { return new Float64Array(nb); }), rows = [];
    for (var b = 0; b < nb; b++) rows.push([]);
    for (var i = 0; i < x.length; i++) { if (x[i] !== x[i]) continue; var k = Math.min(nb - 1, Math.max(0, Math.floor((x[i] - lo) / w))), c = ck ? (cc.other && cc.other.has(ck[i]) ? cc.list.length - 1 : cc.list.indexOf(ck[i])) : 0; cnt[c][k]++; rows[k].push(i); }
    var top = 0; for (b = 0; b < nb; b++) { var s = 0; cnt.forEach(function (a) { s += a[b]; }); top = Math.max(top, s); }
    var ay = axisFor([0, top], false, F.B, F.Tp, true); F.axes(t, ay, sp.x, 'Rows');
    for (b = 0; b < nb; b++) {
      var y0 = 0, xa = t.map(lo + b * w) + 0.5, xb = t.map(lo + (b + 1) * w) - 0.5;
      cnt.forEach(function (a, ci) { if (!a[b]) return; F.rect(xa, ay.map(y0 + a[b]), xb - xa, ay.map(y0) - ay.map(y0 + a[b]), F.color(ci), { rows: rows[b], t: fmtNum(lo + b * w) + ' to ' + fmtNum(lo + (b + 1) * w) + ': ' + a[b] + ' rows' + (ck ? ' (' + cc.list[ci] + ')' : '') }); y0 += a[b]; });
    }
    if (ck) F.legend(sp.color, cc.list);
  };
  CH.box = function (F, R, sp) {
    var xk = sp.x ? R.cat(sp.x) : null, y = R.num(sp.y || sp.x), cats = xk ? catsOf(xk, null, sp.sort || 'name', 40) : { list: [''], other: null }, by = new Map();
    for (var i = 0; i < y.length; i++) { if (y[i] !== y[i]) continue; var c = xk ? (cats.other && cats.other.has(xk[i]) ? cats.rest : xk[i]) : ''; var l = by.get(c); if (!l) { l = []; by.set(c, l); } l.push(y[i]); }
    var all = []; by.forEach(function (l) { for (var q = 0; q < l.length; q++) all.push(l[q]); });
    var band = bandAxis(cats.list, F.L, F.R, 0.4), ay = axisFor(all, false, F.B, F.Tp, false), st = [];
    cats.list.forEach(function (c, ci) {
      var l = by.get(c); if (!l || !l.length) return; l.sort(function (a, b) { return a - b; });
      var q1 = quant(l, 0.25), md = quant(l, 0.5), q3 = quant(l, 0.75), iqr = q3 - q1, lo = q1 - 1.5 * iqr, hi = q3 + 1.5 * iqr, wl = l[0], wh = l[l.length - 1];
      for (var k = 0; k < l.length; k++) if (l[k] >= lo) { wl = l[k]; break; } for (k = l.length - 1; k >= 0; k--) if (l[k] <= hi) { wh = l[k]; break; }
      st.push({ c: c, ci: ci, l: l, q1: q1, md: md, q3: q3, lo: lo, hi: hi, wl: wl, wh: wh });
    });
    /* clean look: the median is written over each box (and the middle half's ends beside it when there is room); the number axis stays only when the medians do not fit */
    var gap = band.step - band.bw;
    if (F.clean) F.noY = st.length > 0 && st.every(function (b) { return fmtNum(b.md).length * CW <= band.step - 4; });
    var side = F.noY && st.every(function (b) { return Math.max(fmtNum(b.q1).length, fmtNum(b.q3).length, fmtNum(b.md).length) * CW + 6 <= gap - 2; });
    F.axes(band, ay, sp.x || '', sp.y || sp.x);
    st.forEach(function (b) {
      var c = b.c, l = b.l, x0 = band.map(c), w = band.bw, xm = x0 + w / 2, col = F.clean ? F.color(0) : F.color(b.ci), k;   /* clean look: one calm color, the names already tell the boxes apart */
      F.line([xm, ay.map(b.wl), xm, ay.map(b.q1)], 1.2, F.T.muted); F.line([xm, ay.map(b.q3), xm, ay.map(b.wh)], 1.2, F.T.muted);
      F.line([x0 + w * 0.3, ay.map(b.wl), x0 + w * 0.7, ay.map(b.wl)], 1.2, F.T.muted); F.line([x0 + w * 0.3, ay.map(b.wh), x0 + w * 0.7, ay.map(b.wh)], 1.2, F.T.muted);
      F.rect(x0, ay.map(b.q3), w, ay.map(b.q1) - ay.map(b.q3), F.alpha(col, 0.75), { t: (c || sp.y) + ': median ' + fmtNum(b.md) + ', middle half ' + fmtNum(b.q1) + ' to ' + fmtNum(b.q3) + ', ' + l.length + ' rows' });
      F.line([x0, ay.map(b.md), x0 + w, ay.map(b.md)], 2.4, F.T.fg);
      var outl = 0, top = ay.map(b.wh); for (k = 0; k < l.length && outl < 500; k++) if (l[k] < b.lo || l[k] > b.hi) { F.dot(xm, ay.map(l[k]), 2.2, F.alpha(F.T.muted, 0.8)); outl++; if (l[k] > b.hi) top = Math.min(top, ay.map(l[k]) - 3); }
      if (!F.noY) return;
      if (side) {   /* median beside its line; the middle half's ends beside the box's top and bottom when they do not crowd it */
        var yq3 = ay.map(b.q3), yq1 = ay.map(b.q1), ym = ay.map(b.md), tx = x0 + w + 4;
        F.text(tx, ym + 4, fmtNum(b.md), 11, F.T.fg, { align: 'l', bold: true });
        if (ym - yq3 >= 13) F.text(tx, yq3 + 4, fmtNum(b.q3), 10, F.T.muted, { align: 'l' });
        if (yq1 - ym >= 13) F.text(tx, yq1 + 4, fmtNum(b.q1), 10, F.T.muted, { align: 'l' });
      } else F.text(xm, top - 6, fmtNum(b.md), 11, F.T.fg, { bold: true });
    });
  };
  function densityLines(F, R, sp, ridge) {
    var x = R.num(sp.x), ck = sp.color ? R.cat(sp.color) : null, cc = ck ? F.cats3(ck, null, ridge ? 'name' : 'value', ridge ? 30 : 8) : { list: [''], other: null }, by = new Map();
    for (var i = 0; i < x.length; i++) { if (x[i] !== x[i]) continue; var c = ck ? (cc.other && cc.other.has(ck[i]) ? cc.rest : ck[i]) : ''; var l = by.get(c); if (!l) { l = []; by.set(c, l); } l.push(x[i]); }
    var ax = axisFor(x, !!x.time, F.L, F.R, false, 8), m = 160, curves = [], top = 0;
    cc.list.forEach(function (c, ci) { var l = by.get(c); if (!l || l.length < 2) return; var bw = silverman(l), d = kde(l, ax.lo, ax.hi, m, bw); for (var j = 0; j < m; j++) top = Math.max(top, d[j]); curves.push({ c: c, ci: ci, d: d, n: l.length }); });
    var xs = []; for (var j = 0; j < m; j++) xs.push(ax.map(ax.lo + (ax.hi - ax.lo) * j / (m - 1)));
    if (ridge) {
      var rows = curves.length, span = F.B - F.Tp, hgt = Math.min(span * 0.6, span / Math.max(1, rows + 1) * 2.2), step = rows > 1 ? (span - hgt) / (rows - 1) : 0;   /* the tallest peak of the top curve reaches the top edge, the last curve sits on the bottom */
      F.L = Math.max(F.L, 110); ax = axisFor(x, !!x.time, F.L, F.R, false, 8); xs = []; for (j = 0; j < m; j++) xs.push(ax.map(ax.lo + (ax.hi - ax.lo) * j / (m - 1)));
      F.axes(ax, null, sp.x, '', false);
      curves.forEach(function (cv, k) {
        var base = F.Tp + hgt + step * k, tp = Array.from(cv.d, function (v) { return base - v / (top || 1) * hgt; }), bt = xs.map(function () { return base; });
        F.band(xs, tp, bt, F.alpha(F.color(cv.ci), 0.75)); var pts = []; for (var q = 0; q < m; q++) pts.push(xs[q], tp[q]); F.line(pts, 1.2, F.T.fg);
        F.text(F.L - 8, base, clip(cv.c || '(blank)', 16), 11, F.T.fg, { align: 'r' });
      });
      return;
    }
    var ay = axisFor([0, top], false, F.B, F.Tp, true); ay.fmt = function () { return ''; }; F.axes(ax, null, sp.x, 'Density');
    curves.forEach(function (cv) { var tp = Array.from(cv.d, function (v) { return ay.map(v); }), bt = xs.map(function () { return F.B; }); F.band(xs, tp, bt, F.alpha(F.color(cv.ci), 0.25)); var pts = []; for (var q = 0; q < m; q++) pts.push(xs[q], tp[q]); F.line(pts, 2, F.color(cv.ci)); });
    if (ck) F.legend(sp.color, cc.list);
  }
  CH.density = function (F, R, sp) { densityLines(F, R, sp, false); };
  CH.ridgeline = function (F, R, sp) { densityLines(F, R, sp, true); };
  CH.hexbin = function (F, R, sp) {
    var x = R.num(sp.x), y = R.num(sp.y), ax = axisFor(x, !!x.time, F.L, F.R, false), ay = axisFor(y, !!y.time, F.B, F.Tp, false); F.axes(ax, ay, sp.x, sp.y);
    var r = sp.radius || 10, dx = r * Math.sqrt(3), dy = r * 1.5, bins = new Map(), mx = 0;
    for (var i = 0; i < x.length; i++) {
      if (x[i] !== x[i] || y[i] !== y[i]) continue;
      var px = ax.map(x[i]) - F.L, py = ay.map(y[i]) - F.Tp, pj = Math.round(py / dy), pi = Math.round(px / dx - (pj & 1) / 2), py1 = py / dy - pj;
      if (Math.abs(py1) * 3 > 1) {   /* near a row border: the nearer of the two candidate centers */
        var px1 = px / dx - pi - (pj & 1) / 2, pi2 = pi + (px1 < 0 ? -1 : 1) / 2, pj2 = pj + (py1 < 0 ? -1 : 1), px2 = px / dx - pi2 - (pj2 & 1) / 2, py2 = py / dy - pj2;
        if (px1 * px1 + py1 * py1 > px2 * px2 + py2 * py2) { pi = pi2 + ((pj & 1) ? 1 : -1) / 2; pj = pj2; }
      }
      pi = Math.round(pi);
      var key = pi * 4194304 + pj, b = bins.get(key);   /* one number per cell (pj stays far inside +-2^21) */ if (!b) { b = { i: pi, j: pj, n: 0 }; bins.set(key, b); } b.n++; if (b.n > mx) mx = b.n;
    }
    var ramp = function (t) { return F.NS.rampAt ? F.NS.rampAt('warm', t) : F.color(0); };
    bins.forEach(function (b) {
      var cx = F.L + (b.i + (b.j & 1) / 2) * dx, cy = F.Tp + b.j * dy, p = [];
      for (var k = 0; k < 6; k++) { var an = Math.PI / 6 + k * Math.PI / 3; p.push(cx + Math.cos(an) * r, cy + Math.sin(an) * r); }
      F.poly(p, ramp(Math.sqrt(b.n / mx)), null, { t: b.n + ' rows' });
    });
    F.S.legend.push({ k: 'ramp', ramp: 'warm', a: ramp(0), b: ramp(1), lo: '1', hi: fmtNum(mx), t: 'Rows in a hexagon' });
  };
  CH.heat = function (F, R, sp) {
    var v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', xr = R.num(sp.x), ramp = function (t) { return F.NS.rampAt('warm', t); };
    if (xr.time && !sp.color) {   /* a calendar: weeks across, days of the week down, one block per year */
      var byDay = new Map(), lo = Infinity, hi = -Infinity, D = 864e5;
      for (var i = 0; i < xr.length; i++) { if (xr[i] !== xr[i]) continue; var d = Math.floor(xr[i] / D); var l = byDay.get(d); if (!l) { l = []; byDay.set(d, l); } l.push(v ? v[i] : 1); if (d < lo) lo = d; if (d > hi) hi = d; }
      var vals = new Map(), mx = -Infinity, mn = Infinity; byDay.forEach(function (l, d) { var a = aggregate(l, how); vals.set(d, a); if (a > mx) mx = a; if (a < mn) mn = a; });
      var y0 = new Date(lo * D).getUTCFullYear(), y1 = new Date(hi * D).getUTCFullYear(), cs = Math.max(6, Math.min(16, (F.R - F.L - 30) / 54)), row = cs * 8.5;
      for (var yr = y0; yr <= y1 && yr < y0 + 12; yr++) {
        var top = F.Tp + (yr - y0) * row, jan1 = Date.UTC(yr, 0, 1) / D, off = new Date(jan1 * D).getUTCDay();
        F.text(F.L - 10, top + cs * 3.5, String(yr), 12, F.T.fg, { align: 'r', bold: true });
        for (var dd = jan1; dd < Date.UTC(yr + 1, 0, 1) / D; dd++) {
          var wk = Math.floor((dd - jan1 + off) / 7), wd = new Date(dd * D).getUTCDay(), a = vals.get(dd);
          F.rect(F.L + wk * cs, top + wd * cs, cs - 1, cs - 1, a === undefined ? F.alpha(F.T.boxLine, 0.25) : ramp(mx > mn ? (a - mn) / (mx - mn) : 1), a === undefined ? null : { t: dayText(dd * D) + ' ' + yr + ': ' + fmtNum(a) });
        }
      }
      F.S.legend.push({ k: 'ramp', ramp: 'warm', a: ramp(0), b: ramp(1), lo: fmtNum(mn), hi: fmtNum(mx), t: sp.y || 'Rows' });
      return;
    }
    var xk = R.cat(sp.x), yk = R.cat(sp.color || sp.x), xc = catsOf(xk, null, 'name', 60), yc = catsOf(yk, null, 'name', 40), cell = cross(xk, yk, v, how, xc, yc), mn2 = Infinity, mx2 = -Infinity;
    cell.forEach(function (e) { if (e.v === e.v) { mn2 = Math.min(mn2, e.v); mx2 = Math.max(mx2, e.v); } });
    F.L = Math.min(200, 20 + 7 * Math.min(24, Math.max.apply(null, yc.list.map(function (s) { return String(s).length; }).concat([4]))));
    var bx = bandAxis(xc.list, F.L, F.R, 0.06), by = bandAxis(yc.list, F.Tp, F.B, 0.06); F.axes(bx, null, sp.x, '', false);
    yc.list.forEach(function (yv) { F.text(F.L - 8, by.map(yv) + by.bw / 2 + 4, clip(yv || '(blank)', 24), 11, F.T.fg, { align: 'r' }); xc.list.forEach(function (xv) { var e = cell.get(gk(xv, yv)); if (!e || e.v !== e.v) return; F.rect(bx.map(xv), by.map(yv), bx.bw, by.bw, ramp(mx2 > mn2 ? (e.v - mn2) / (mx2 - mn2) : 1), { rows: e.rows, t: xv + ' \u00b7 ' + yv + ': ' + fmtNum(e.v) }); }); });
    F.S.legend.push({ k: 'ramp', ramp: 'warm', a: ramp(0), b: ramp(1), lo: fmtNum(mn2), hi: fmtNum(mx2), t: sp.y || 'Rows' });
  };
  function donutCore(F, R, sp, hole) {
    var xk = R.cat(sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', xc = catsOf(xk, v, 'value', 12), cell = cross(xk, null, v, how, xc, { other: null }), tot = 0, parts = [];
    xc.list.forEach(function (x) { var e = cell.get(gk(x, '')); if (e && e.v > 0) { parts.push({ x: x, v: e.v, rows: e.rows }); tot += e.v; } });
    F.three(parts.length);
    var cx = (F.W) / 2, cy = (F.Tp + F.B) / 2 + 10, room = Math.min(F.W, F.B - F.Tp), r1 = Math.max(room / 2 - 30, room / 4), r0 = hole ? r1 * 0.58 : 0, a = -Math.PI / 2, pad = parts.length > 1 ? 0.006 : 0;
    /* Smallest drawable wedge (since 2.17.0). The SVG writes coordinates to two decimals, so a share of a millionth would round to a line with no
       area. Every positive share is drawn at least MIN_ARC px wide at the rim (plus the gap beside it); the width this takes is taken from the
       wedges above the minimum, in proportion, so the ring still closes and bigger shares stay in order. Values, percents and totals in the text
       are the true ones; a widened wedge says so when pointed at. With n wedges at most n * (MIN_ARC / r1 + pad) of the circle is not to scale
       (12 wedges on a 150 px ring: under 2.5%). */
    /* The ring keeps at least a quarter of the room as its radius (2.17.0): below about 200 px of height the 30 px kept for the outside labels
       used to leave a ring a few px across, or a negative radius that drew it inside out (found by the browser raster check). */
    var MIN_ARC = 1, n = parts.length, minSpan = n > 1 && r1 > 0 ? Math.min(MIN_ARC / r1 + pad, TAU / n) : 0, spans = parts.map(function (p) { return p.v / tot * TAU; }), wide = spans.map(function () { return false; }), again = n > 1;
    while (again) {
      var fixedN = 0, free = 0; again = false;
      spans.forEach(function (sv, i) { if (wide[i]) fixedN++; else free += parts[i].v; });
      var room = TAU - fixedN * minSpan;
      spans.forEach(function (sv, i) { if (wide[i]) return; var want = free > 0 ? parts[i].v / free * room : 0; if (!(want >= minSpan) && fixedN < n - 1) { wide[i] = true; again = true; } });
      if (!again) spans = spans.map(function (sv, i) { return wide[i] ? minSpan : (free > 0 ? parts[i].v / free * room : room); });
    }
    parts.forEach(function (p, i) {
      var span = spans[i], pct = p.v / tot * 100, a1 = i === n - 1 ? -Math.PI / 2 + TAU : a + span;
      F.wedge(cx, cy, r0, r1, a + pad / 2, a1 - pad / 2, F.color(i), { rows: p.rows, t: (p.x || '(blank)') + ': ' + fmtNum(p.v) + ' (' + (pct > 0 && pct < 0.05 ? '<0.1' : n > 1 && pct >= 99.95 ? '>99.9' : pct.toFixed(1)) + '%)' + (wide[i] ? ' \u00b7 drawn at minimum size' : '') });
      var m = a + span / 2, lr = r1 + 14, right = Math.cos(m) >= 0;
      if (p.v / tot * TAU > 0.08) F.text(cx + Math.cos(m) * lr, cy + Math.sin(m) * lr + 4, clip(p.x || '(blank)', 18) + ' ' + (n > 1 && pct >= 99.5 ? '>99' : Math.round(pct)) + '%', 11, F.T.fg, { align: right ? 'l' : 'r' });
      a = a1;
    });
    /* the total goes in the hole only when it fits there (2.17.0): in a small chart the 22 px total covered the top of the ring and the wedges under it */
    if (hole && fmtNum(tot).length * 0.6 * 22 / 2 <= r0 * 0.9) { F.text(cx, cy + 2, fmtNum(tot), 22, F.T.fg, { bold: true }); F.text(cx, cy + 22, sp.y ? (how === 'sum' ? 'total ' : how + ' ') + sp.y : 'rows', 11, F.T.muted); }
    F.legend(sp.x, parts.map(function (p) { return p.x; }));
  }
  CH.donut = function (F, R, sp) { donutCore(F, R, sp, true); };
  CH.radialbar = function (F, R, sp) {
    var xk = R.cat(sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', ck = sp.color ? R.cat(sp.color) : null;
    var xc = catsOf(xk, v, sp.sort || 'none', 60), cc = ck ? F.cats3(ck, v, 'value', 10) : { list: [''], other: null }, cell = cross(xk, ck, v, how, xc, cc), top = 0;
    xc.list.forEach(function (x) { var s = 0; cc.list.forEach(function (c) { var e = cell.get(gk(x, c)); if (e && e.v > 0) s += e.v; }); top = Math.max(top, s); });
    var cx = F.W / 2, cy = (F.Tp + F.B) / 2 + 8, R1 = Math.min(F.W, F.B - F.Tp) / 2 - 40, R0 = R1 * 0.3, n = xc.list.length, step = TAU / Math.max(1, n), rs = function (t) { return Math.sqrt(R0 * R0 + (R1 * R1 - R0 * R0) * t / (top || 1)); };
    xc.list.forEach(function (x, i) {
      var a0 = -Math.PI / 2 + i * step + step * 0.08, a1 = a0 + step * 0.84, acc = 0;
      cc.list.forEach(function (c, ci) { var e = cell.get(gk(x, c)); if (!e || !(e.v > 0)) return; F.wedge(cx, cy, rs(acc), rs(acc + e.v), a0, a1, F.color(ci), { rows: e.rows, t: x + (ck ? ' \u00b7 ' + c : '') + ': ' + fmtNum(e.v) }); acc += e.v; });
      var m = (a0 + a1) / 2, right = Math.cos(m) >= 0; F.text(cx + Math.cos(m) * (R1 + 8), cy + Math.sin(m) * (R1 + 8), clip(x || '(blank)', 14), 10, F.T.muted, { align: right ? 'l' : 'r', rot: right ? m : m + Math.PI });
    });
    if (ck) F.legend(sp.color, cc.list);
  };
  CH.parallel = function (F, R, sp) {
    var cols = (sp.cols || []).slice(0, 12); if (cols.length < 2) { F.text(F.W / 2, F.H / 2, 'Pick two or more number columns.', 14, F.T.muted); return; }
    var data = cols.map(function (k) { return R.num(k); }), axes = cols.map(function (k, j) { return axisFor(data[j], !!data[j].time, F.B, F.Tp, false, 5); }), step = (F.R - F.L) / (cols.length - 1);
    var ck = sp.color ? R.cat(sp.color) : null, cc = ck ? F.cats3(ck, null, 'value', 10) : null, n = R.n, op = n > 5000 ? 0.08 : n > 500 ? 0.25 : 0.6;
    for (var i = 0; i < n && i < 50000; i++) {
      var pts = []; for (var j = 0; j < cols.length; j++) { var v = data[j][i]; if (v !== v) { pts = null; break; } pts.push(F.L + j * step, axes[j].map(v)); }
      if (pts) F.line(pts, 1, F.alpha(F.color(ck ? Math.max(0, cc.list.indexOf(cc.other && cc.other.has(ck[i]) ? cc.rest : ck[i])) : 0), op));
    }
    cols.forEach(function (k, j) { var x = F.L + j * step; F.line([x, F.Tp, x, F.B], 1.2, F.T.fg); axes[j].list.forEach(function (t) { F.text(x - 5, axes[j].map(t) + 4, axes[j].fmt ? axes[j].fmt(t) : fmtNum(t), 10, F.T.muted, { align: 'r' }); }); F.text(x, F.B + 18, clip(k, 18), 12, F.T.fg, { bold: true }); });
    if (ck) F.legend(sp.color, cc.list);
  };
  CH.splom = function (F, R, sp) {
    var cols = (sp.cols || []).slice(0, 6); if (cols.length < 2) { F.text(F.W / 2, F.H / 2, 'Pick two or more number columns.', 14, F.T.muted); return; }
    var k = cols.length, size = Math.min((F.R - F.L) / k, (F.B - F.Tp) / k), data = cols.map(function (c) { return R.num(c); }), ck = sp.color ? R.cat(sp.color) : null, cc = ck ? F.cats3(ck, null, 'value', 10) : null;
    var n = R.n, r = n > 5000 ? 1 : n > 500 ? 1.6 : 2.4;
    for (var a = 0; a < k; a++) for (var b = 0; b < k; b++) {
      var x0 = F.L + b * size, y0 = F.Tp + a * size, pad = 6, ax = axisFor(data[b], false, x0 + pad, x0 + size - pad, false, 3), ay = axisFor(data[a], false, y0 + size - pad, y0 + pad, false, 3);
      F.rect(x0 + 1, y0 + 1, size - 2, size - 2, F.alpha(F.T.box, 0.6));
      if (a === b) { F.text(x0 + size / 2, y0 + size / 2 + 4, clip(cols[a], 16), 12, F.T.fg, { bold: true }); continue; }
      for (var i = 0; i < n && i < 20000; i++) { var vx = data[b][i], vy = data[a][i]; if (vx !== vx || vy !== vy) continue; F.dot(ax.map(vx), ay.map(vy), r, F.alpha(F.color(ck ? Math.max(0, cc.list.indexOf(ck[i])) : 0), 0.7)); }
    }
    if (ck) F.legend(sp.color, cc.list);
  };
  CH.qq = function (F, R, sp) {
    var y = R.num(sp.x || sp.y), a = []; for (var i = 0; i < y.length; i++) if (y[i] === y[i]) a.push(y[i]); a.sort(function (p, q) { return p - q; });
    var n = a.length, xs = new Float64Array(n); for (i = 0; i < n; i++) xs[i] = normInv((i + 0.5) / n);
    var ax = axisFor(xs, false, F.L, F.R, false), ay = axisFor(a, false, F.B, F.Tp, false); F.axes(ax, ay, 'Normal quantiles', sp.x || sp.y);
    if (n < 2) { F.text(F.W / 2, F.H / 2, 'Needs two or more numbers.', 13, F.T.muted); return; }
    var q1 = quant(a, 0.25), q3 = quant(a, 0.75), z1 = normInv(0.25), z3 = normInv(0.75), sl = (q3 - q1) / (z3 - z1), ic = q1 - sl * z1;
    var qa = ax.lo, qb = ax.hi; if (sl > 0) { qa = Math.max(qa, (ay.lo - ic) / sl); qb = Math.min(qb, (ay.hi - ic) / sl); } else if (sl < 0) { qa = Math.max(qa, (ay.hi - ic) / sl); qb = Math.min(qb, (ay.lo - ic) / sl); }   /* the reference line stays inside the plot */
    if (qb > qa) F.line([ax.map(qa), ay.map(ic + sl * qa), ax.map(qb), ay.map(ic + sl * qb)], 1.5, F.T.bad);
    for (i = 0; i < n; i++) F.dot(ax.map(xs[i]), ay.map(a[i]), n > 3000 ? 1.5 : 2.6, F.alpha(F.color(0), 0.8));
  };
  CH.slope = function (F, R, sp) {
    var xk = R.cat(sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? (sp.agg || 'sum') : 'count', ck = R.cat(sp.color || sp.x);
    var xc = catsOf(xk, null, 'name', 0); if (xc.list.length < 2) { F.text(F.W / 2, F.H / 2, 'The x column needs two or more values.', 14, F.T.muted); return; }
    var A = xc.list[0], B = xc.list[xc.list.length - 1], cc = F.cats3(ck, v, 'value', 20), cell = cross(xk, ck, v, how, { list: xc.list, other: null }, cc), all = [];
    cc.list.forEach(function (c) { [A, B].forEach(function (x) { var e = cell.get(gk(x, c)); if (e) all.push(e.v); }); });
    F.L = 200; F.R = F.W - 200; var ay = axisFor(all, false, F.B, F.Tp, false);
    F.line([F.L, F.Tp, F.L, F.B], 1.2, F.T.muted); F.line([F.R, F.Tp, F.R, F.B], 1.2, F.T.muted); F.text(F.L, F.B + 18, A, 12, F.T.fg, { bold: true }); F.text(F.R, F.B + 18, B, 12, F.T.fg, { bold: true });
    cc.list.forEach(function (c, ci) {
      var a = cell.get(gk(A, c)), b = cell.get(gk(B, c)); if (!a || !b || a.v !== a.v || b.v !== b.v) return;
      var col = b.v >= a.v ? F.color(0) : F.T.bad; F.line([F.L, ay.map(a.v), F.R, ay.map(b.v)], 2, col);
      F.dot(F.L, ay.map(a.v), 3.5, col, { rows: a.rows, t: c + ' ' + A + ': ' + fmtNum(a.v) }); F.dot(F.R, ay.map(b.v), 3.5, col, { rows: b.rows, t: c + ' ' + B + ': ' + fmtNum(b.v) });
      F.text(F.L - 8, ay.map(a.v) + 4, clip(c, 20) + ' ' + fmtNum(a.v), 11, F.T.fg, { align: 'r' }); F.text(F.R + 8, ay.map(b.v) + 4, fmtNum(b.v) + ' ' + clip(c, 20), 11, F.T.fg, { align: 'l' });
    });
  };
  CH.marimekko = function (F, R, sp) {
    var xk = R.cat(sp.x), ck = R.cat(sp.color || sp.x), v = sp.y ? R.num(sp.y) : null, how = sp.y ? 'sum' : 'count';
    var xc = catsOf(xk, v, 'value', 20), cc = F.cats3(ck, v, 'value', 10), cell = cross(xk, ck, v, how, xc, cc), tot = 0, colT = new Map();
    xc.list.forEach(function (x) { var s = 0; cc.list.forEach(function (c) { var e = cell.get(gk(x, c)); if (e && e.v > 0) s += e.v; }); colT.set(x, s); tot += s; });
    var at = F.L, W = F.R - F.L, Hh = F.B - F.Tp;
    xc.list.forEach(function (x) {
      var w = colT.get(x) / (tot || 1) * W, y = F.B;
      cc.list.forEach(function (c, ci) { var e = cell.get(gk(x, c)); if (!e || !(e.v > 0)) return; var h = e.v / colT.get(x) * Hh; F.rect(at + 0.5, y - h + 0.5, w - 1, h - 1, F.color(ci), { rows: e.rows, t: x + ' \u00b7 ' + c + ': ' + fmtNum(e.v) + ' (' + Math.round(e.v / colT.get(x) * 100) + '% of ' + x + ')' }); y -= h; });
      if (w > 30) F.text(at + w / 2, F.B + 16, clip(x || '(blank)', Math.floor(w / 7)), 11, F.T.fg);
      at += w;
    });
    F.legend(sp.color || sp.x, cc.list);
  };
  CH.words = function (F, R, sp) {
    var raw = R.raw(sp.x), counts = new Map();
    var STOP = { __proto__: null, the: 1, and: 1, of: 1, to: 1, a: 1, in: 1, is: 1, it: 1, for: 1, on: 1, that: 1, with: 1, as: 1, was: 1, at: 1, by: 1, an: 1, be: 1, this: 1, are: 1, or: 1, from: 1, but: 1, not: 1, you: 1, your: 1, i: 1 };
    for (var i = 0; i < raw.length; i++) { var s = raw[i]; if (s === undefined || s === null) continue; String(s).toLowerCase().split(/[^a-z0-9\u00c0-\u00ff']+/).forEach(function (w) { if (w.length < 2 || STOP[w]) return; counts.set(w, (counts.get(w) || 0) + 1); }); }
    var list = Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 180); if (!list.length) return;
    var top = list[0][1], cx = F.W / 2, cy = (F.Tp + F.B) / 2, placed = [];
    /* each word on an outward spiral until its box touches no word placed before (a grid of boxes keeps the test short) */
    list.forEach(function (wc, k) {
      var size = 11 + 37 * Math.sqrt(wc[1] / top), w = wc[0].length * size * 0.56, h = size * 1.05;
      for (var t = 0; t < 2400; t++) {
        var an = t * 0.35, rr = 2.2 * an, x = cx + Math.cos(an) * rr * 1.5 - w / 2, y = cy + Math.sin(an) * rr - h / 2, hit = false;
        if (x < 4 || x + w > F.W - 4 || y < 4 || y + h > F.H - 4) continue;
        for (var q = 0; q < placed.length; q++) { var p = placed[q]; if (x < p[0] + p[2] && p[0] < x + w && y < p[1] + p[3] && p[1] < y + h) { hit = true; break; } }
        if (hit) continue;
        placed.push([x, y, w, h]); F.text(x + w / 2, y + h * 0.8, wc[0], size, F.color(k), { bold: k < 12 }); F.S.marks.push({ x0: x, y0: y, x1: x + w, y1: y + h, t: wc[0] + ': ' + wc[1] }); break;
      }
    });
  };

  /** Voronoi cells of points clipped to a box: each cell is the box cut by the half-planes of its nearer neighbors (found on a grid). */
  function voronoiCells(pts, x0, y0, x1, y1) {
    var n = pts.length / 2, cells = new Array(n), cs = Math.max(8, Math.sqrt((x1 - x0) * (y1 - y0) / Math.max(1, n)) * 1.5), cols = Math.ceil((x1 - x0) / cs) + 1, rows = Math.ceil((y1 - y0) / cs) + 1, grid = new Array(cols * rows), i;
    var fin = function (q) { return isFinite(pts[q * 2]) && isFinite(pts[q * 2 + 1]); };   /* a point at infinity has no place on the grid and no cell (since 2.19.0; before, the walk around it never ended) */
    for (i = 0; i < n; i++) { if (!fin(i)) continue; var c = Math.min(cols - 1, Math.max(0, Math.floor((pts[i * 2] - x0) / cs))), r = Math.min(rows - 1, Math.max(0, Math.floor((pts[i * 2 + 1] - y0) / cs))), k = r * cols + c; (grid[k] || (grid[k] = [])).push(i); }
    for (i = 0; i < n; i++) {
      if (!fin(i)) { cells[i] = []; continue; }
      var px = pts[i * 2], py = pts[i * 2 + 1], poly = [x0, y0, x1, y0, x1, y1, x0, y1], ci = Math.floor((px - x0) / cs), ri = Math.floor((py - y0) / cs);
      for (var ring = 0; ring < Math.max(cols, rows); ring++) {
        var far2 = 0; for (var q = 0; q < poly.length; q += 2) { var dx = poly[q] - px, dy = poly[q + 1] - py; far2 = Math.max(far2, dx * dx + dy * dy); }
        if (ring > 1 && (ring - 1) * cs > 2 * Math.sqrt(far2)) break;   /* no point farther out can cut the cell any more */
        for (var rr = ri - ring; rr <= ri + ring; rr++) for (var cc = ci - ring; cc <= ci + ring; cc++) {
          if (Math.max(Math.abs(rr - ri), Math.abs(cc - ci)) !== ring || rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          var l = grid[rr * cols + cc]; if (!l) continue;
          for (var j = 0; j < l.length; j++) { var o = l[j]; if (o === i) continue; poly = clipHalf(poly, px, py, pts[o * 2], pts[o * 2 + 1]); if (poly.length < 6) break; }
        }
      }
      cells[i] = poly;
    }
    return cells;
  }
  /** Keeps the part of a polygon nearer to (ax, ay) than to (bx, by). */
  function clipHalf(poly, ax, ay, bx, by) {
    var mx = (ax + bx) / 2, my = (ay + by) / 2, nx = bx - ax, ny = by - ay, out = [], n = poly.length / 2;
    for (var i = 0; i < n; i++) {
      var j = (i + 1) % n, px = poly[i * 2], py = poly[i * 2 + 1], qx = poly[j * 2], qy = poly[j * 2 + 1], sp = (px - mx) * nx + (py - my) * ny, sq = (qx - mx) * nx + (qy - my) * ny;
      if (sp <= 0) out.push(px, py);
      if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) { var t = sp / (sp - sq); out.push(px + (qx - px) * t, py + (qy - py) * t); }
    }
    return out;
  }

  /** What a chart needs: which settings mean something for each type. */
  var NEEDS = {
    bar: { x: 'cat', y: 'num?', color: 'cat?', agg: 1, stack: 1, horizontal: 1, sort: 1, top: 1 }, dotplot: { x: 'cat', y: 'num?', color: 'cat?', agg: 1, sort: 1 },
    line: { x: 'num', y: 'num?', color: 'cat?', agg: 1, smooth: 1, index: 1 }, area: { x: 'num', y: 'num?', color: 'cat?', agg: 1, stack: 1, smooth: 1 },
    scatter: { x: 'num', y: 'num', color: 'cat?', size: 'num?' }, connected: { x: 'num', y: 'num', color: 'cat?' }, voronoi: { x: 'num', y: 'num', color: 'cat?' },
    beeswarm: { x: 'num', color: 'cat?' }, hist: { x: 'num', color: 'cat?', bins: 1 }, box: { x: 'cat?', y: 'num' }, density: { x: 'num', color: 'cat?' }, ridgeline: { x: 'num', color: 'cat' },
    hexbin: { x: 'num', y: 'num' }, heat: { x: 'any', color: 'cat?', y: 'num?', agg: 1 }, donut: { x: 'cat', y: 'num?', agg: 1 }, radialbar: { x: 'cat', y: 'num?', color: 'cat?', agg: 1 },
    parallel: { cols: 'num+', color: 'cat?' }, splom: { cols: 'num+', color: 'cat?' }, qq: { x: 'num' }, slope: { x: 'cat', color: 'cat', y: 'num?', agg: 1 }, marimekko: { x: 'cat', color: 'cat', y: 'num?' }, words: { x: 'text' }
  };
  var NOKEYROW = { donut: 1, heat: 1, slope: 1, ridgeline: 1, splom: 1 };   /* these name their parts on the picture */
  function make(rows, spec, o, NS) {
    o = o || {}; spec = spec || {};
    var sums = sumsOf(rows);
    if (sums) { if (spec.type !== 'line' || !spec.x || !spec.y || spec.color) throw new Error(SUM_ERR); }
    /* summaries are the default while every run of rows is at most half a pixel wide on the chart (nothing can sit more than half a pixel from its place); wider runs, or precision "high", draw from all the values when the caller gave them (since 2.23.0) */
    if (sums) { var sy0 = rows[spec.y], runs = sy0 && isList(sy0.min) ? sy0.min.length : 0, high = o.precision === 'high', fc = high || runs < 2 * (o.width || 900) ? sumFull(rows, spec.x, spec.y) : null; if (high && !fc) throw new Error('netflow-plot: precision "high" draws from all the values: give them as `full` on the x and y summaries (a list, or a function that returns one), or pass the columns themselves'); if (fc) { rows = fc.c; sums = false; } }
    var cols = sums ? sumCols(rows, spec.x, spec.y) : colsOf(rows); if (cols) rows = { length: cols.n };   /* a table of columns: read through the same reader, with no rows made (since 2.19.0) */
    var F = frame(spec, o, NS), R = reader(rows, o, cols), type = CH[spec.type] ? spec.type : 'bar', t0 = Date.now();
    if (type === 'line' && spec.x && spec.y && !spec.color) R.pre(spec.x, spec.y);
    if ((type === 'bar' || type === 'dotplot') && spec.x && spec.y && rows.length && !mostlyNum(R, spec.y) && mostlyNum(R, spec.x)) {   /* x is the number and y the names: swap them and lay the bars sideways instead of drawing an empty chart */
      spec = Object.assign({}, spec, { x: spec.y, y: spec.x }); if (type === 'bar') spec.horizontal = true;
      if (type === 'bar' && spec.top === undefined && o.top !== false) { var sx = new Set(R.cat(spec.x)); if (sx.size > 25 && !Array.prototype.some.call(R.num(spec.y), function (y) { return y < 0; })) spec.top = 10; }   /* our own swap, so the same rule as auto: more than 25 names gives the 10 biggest plus the rest */
    }
    var hl = o.highlight !== undefined && o.highlight !== null && o.highlight !== '' ? String(o.highlight) : undefined;
    HI = hl !== undefined && rows.length ? { name: hl, F: F, ck: spec.color ? R.cat(spec.color) : null, xk: spec.x ? R.cat(spec.x) : null } : null;
    PCT = o.percent !== false && rows.length > 0 && fractionCol(R, spec, type); SUM = !!sums;
    try {
      if (!rows.length) F.text(F.W / 2, F.H / 2, 'No rows to draw.', 14, F.T.muted);
      else { if (spec.color && !NOKEYROW[type] && !(F.clean && type === 'line')) { F.keyRow = true; F.Tp = 44; } CH[type](F, R, spec); }   /* since 2.12.0 bars and boxes use the same mauve-first colors as every other chart (owner card, 2026.11.07); the calm navy stays for bars that go below zero (navy and red pairs) */
    } finally { HI = null; PCT = false; SUM = false; }
    if (F.yName) {   /* the small axis name is left out when a value written on a mark would touch it */
      var yl = F.yName, x1 = yl.x + yl.t.length * CW + 4;
      if (F.S.labels.some(function (l) { if (l === yl) return false; var w = l.t.length * CW, lx = l.align === 'l' ? l.x : l.align === 'r' ? l.x - w : l.x - w / 2; return lx < x1 && lx + w > yl.x - 4 && l.y - l.size < yl.y + 4 && l.y + 3 > yl.y - yl.size; })) F.S.labels.splice(F.S.labels.indexOf(yl), 1);
    }
    if (F.hiCi >= 0) lift(F.S, F.color(F.hiCi));   /* the highlighted series is drawn last, over the gray ones */
    var S = F.S;
    S.x0 = -10; S.y0 = -10; S.w = F.W + 20; S.h = F.H + 20; S.gridStale = true; S.eidx = null;
    S.ms = Date.now() - t0;
    if (NS.addTitles) NS.addTitles(S, o);   /* opt-in o.title, o.subtitle, o.source */
    return S;
  }
  /** NetflowScene from the page (or, in Node, from the folder next door), with a plain error when it is missing. */
  function sceneLib(who) {
    var g = typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : {};
    if (g.NetflowScene) return g.NetflowScene;
    if (typeof require === 'function') { try { return require('../netflow-scene/netflow-scene.js'); } catch (e) { /* not there */ } }
    throw new Error(who + ': NetflowScene was not found. Load netflow-scene.js before ' + who + '.js.');
  }
  /** An axis name from a column name (owner's card, 2026.11.05): sales_total and salesTotal read "Sales total"; a one-letter name such as r or v is left out; names with capitals of their own (GDP, US sales) keep them. */
  function axisName(n) {
    if (n === undefined || n === null) return n;
    var t = String(n).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-\s]+/g, ' ').trim();
    if (t.length <= 1) return '';
    var words = t.split(' ').map(function (w) { return /[A-Z]/.test(w.slice(1)) || w === w.toUpperCase() && /[A-Z]/.test(w) ? w : w.toLowerCase(); }).join(' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  var SPEC_KEYS = ['type', 'x', 'y', 'color', 'size', 'agg', 'stack', 'horizontal', 'top', 'bins', 'smooth', 'index', 'cols', 'sort', 'from', 'to', 'value', 'id', 'parent'];
  /* ---- picking a chart from the shape of the rows (since 2.9.0; owner's card, 2026.11.07) ----
     guess(rows) -> { type, spec, why, others }: type is a plot type, or 'sankey' or 'treemap' (drawn by netflow-sankey and netflow-hierarchy).
     Checked on 54 real tables (vega-datasets): 39 used to set the rules, all right; 15 held out and labeled before the rules ran on them, all right. */
  var G_MON = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?$/i;
  var G_DATE = [/^\d{4}-\d{1,2}(-\d{1,2})?([T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/, /^\d{4}\/\d{1,2}\/\d{1,2}( \d{1,2}:\d{2}(:\d{2})?)?$/,
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}$/i, /^\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}$/i];
  var G_ADD = /count|total|sum|amount|sales|revenue|cost|spend|people|population|^pop$|deaths|number|qty|quantity|volume|generation|receipts|gross|budget|value|weight$|flow|units|visits|votes/i;   /* measures that add up */
  var G_ID = /(^|[_ ])(id|code|zip|zip_code|iata|icao|fips|index|idx|key|uuid)$/i;
  function gTime(s) { s = String(s); var t = Date.parse(s.replace(/^(\d{4})\/(\d+)\/(\d+)/, '$1-$2-$3')); return isNaN(t) ? Date.parse(s) : t; }
  function gIsDate(s) { for (var i = 0; i < G_DATE.length; i++) if (G_DATE[i].test(s)) return !isNaN(gTime(s)); return false; }
  function gCols(rows, n) {
    var keys = [], seenK = Object.create(null), i, k;
    for (i = 0; i < n; i++) for (k in rows[i]) if (!seenK[k]) { seenK[k] = 1; keys.push(k); }
    return keys.map(function (k) {
      var num = 0, date = 0, mon = 0, ne = 0, seen = Object.create(null), uniq = 0, intv = 0, mn = Infinity, mx = -Infinity, v, s, x;
      for (i = 0; i < n; i++) {
        v = rows[i][k]; if (v === '' || v === null || v === undefined || typeof v === 'object') continue; ne++;
        s = typeof v === 'string' ? v.trim() : v; x = typeof v === 'number' ? v : (s !== '' && isFinite(s) ? +s : NaN);
        if (!isNaN(x)) { num++; if (x === Math.floor(x)) intv++; if (x < mn) mn = x; if (x > mx) mx = x; }
        else if (typeof s === 'string') { if (G_MON.test(s)) mon++; else if (gIsDate(s)) date++; }
        if (!seen[v]) { seen[v] = 1; uniq++; }
      }
      var c = { k: k, n: ne, uniq: uniq, kind: 'cat' };
      if (ne && num / ne > 0.9) {
        c.kind = G_ID.test(k) ? 'id' : /year|^yr$/i.test(k) && intv === num && mn >= 1000 && mx <= 2200 ? 'year' : intv === num && uniq <= 6 && uniq * 2 <= ne && !G_ADD.test(k) ? 'code' : 'num';   /* a few whole numbers are groups, not measures */
      } else if (ne && date / ne > 0.9) c.kind = 'date';
      else if (ne && mon / ne > 0.9) c.kind = 'month';   /* month names stay in their order as categories, not a time line */
      return c;
    });
  }
  function gQ(c) { return '"' + c.k + '"'; }
  function guess(rows) {
    rows = rowsOf(rows);
    rows = (rows || []).map(function (r) { return r && r.attrs ? r.attrs : r; }).filter(function (r) { return r && typeof r === 'object'; });
    if (!rows.length) return null;
    var n = Math.min(rows.length, 500), cs = gCols(rows, n), out = [], i;
    function of(kinds) { return cs.filter(function (c) { return kinds.indexOf(c.kind) >= 0; }); }
    function named(re) { for (var j = 0; j < cs.length; j++) if (re.test(cs[j].k)) return cs[j]; return null; }
    function put(type, spec, why) { for (var j = 0; j < out.length; j++) if (out[j].type === type) return; for (var q in spec) if (spec[q] === undefined) delete spec[q]; spec.type = type; out.push({ type: type, spec: spec, why: why }); }
    var nums = of(['num']), times = of(['date', 'year']).filter(function (c) { return c.uniq >= 5; }), small = of(['cat', 'code', 'month']).filter(function (c) { return c.uniq >= 2 && c.uniq <= 12; });
    var labels = of(['cat', 'month']).filter(function (c) { return c.uniq === c.n; }), groups = of(['cat', 'code', 'month']).filter(function (c) { return c.uniq < c.n && c.uniq >= 2 && c.uniq <= 60; });
    var add = nums.filter(function (c) { return G_ADD.test(c.k); })[0], measure = add || nums[0];
    var from = named(/^(from|source|src|origin|from_?id)$/i), to = named(/^(to|target|dest|destination|to_?id)$/i), par = named(/^(parent|parent_?id|parentid)$/i);
    if (from && to && from.kind !== 'num' && to.kind !== 'num') {
      var pairs = Object.create(null), np = 0, sends = Object.create(null), gets = Object.create(null), both = 0, all = 0, fa, fb, fk;
      for (var fst = Math.max(1, Math.ceil(rows.length / 5000)), i = 0; i < rows.length; i += fst) { fa = rows[i][from.k]; fb = rows[i][to.k]; if (fa === undefined || fa === null || fa === '' || fb === undefined || fb === null || fb === '') continue; fk = fa + '\u0001' + fb; if (!pairs[fk]) { pairs[fk] = 1; np++; } sends[fa] = 1; gets[fb] = 1; }   /* up to 5,000 rows spread over the whole table: tables sorted by their first column hide their loops in the first rows */
      for (fk in sends) { all++; if (fk in gets) both++; } for (fk in gets) if (!(fk in sends)) all++;
      var fsp = { from: from.k, to: to.k, value: add ? add.k : undefined }, fsz = add ? ' sized by ' + gQ(add) : ', each row counting 1', fwhy = 'it has ' + gQ(from) + ' and ' + gQ(to) + ' columns, so it shows the flows' + fsz;
      /* many links where most places both send and receive: a Sankey of that is a tangle of loops, a chord reads (visuals review, 2026.11.07); small Sankeys stay as they were */
      if (np > FLOW_MAX && both >= 0.3 * all) put('chord', { from: fsp.from, to: fsp.to, value: fsp.value }, 'it has ' + gQ(from) + ' and ' + gQ(to) + ' columns and most places both send and receive, so it shows the flows around a circle (a chord)' + fsz);
      put('sankey', fsp, fwhy);
    }
    if (par) { var id = named(/^(id|name|node|label)$/i) || of(['cat', 'id'])[0]; if (id && id !== par) { var tn = nums.filter(function (c) { return c.k !== par.k && c.k !== id.k && !G_ID.test(c.k); }), tsz = tn.filter(function (c) { return G_ADD.test(c.k) || /size|value|count|amount|total/i.test(c.k); })[0] || tn[0]; put('treemap', { id: id.k, parent: par.k, size: tsz ? tsz.k : undefined }, 'it has a ' + gQ(par) + ' column, so it is a tree' + (tsz ? ', sized by ' + gQ(tsz) : '')); } }   /* sized by a real measure, never by the parent or id numbers (since 2.14.3) */
    var lat = named(/^(lat|latitude)$/i), lon = named(/^(lon|lng|long|longitude)$/i);
    if (lat && lon && lat.kind === 'num' && lon.kind === 'num') put('scatter', { x: lon.k, y: lat.k, color: small[0] ? small[0].k : undefined }, 'it has latitude and longitude, so each row is a point on a map-like grid');
    var t = times[0], ms = nums.filter(function (c) { return c !== t; });
    if (t && ms.length) {   /* a line when the rows follow time (per group), or when the measure adds up for each time step */
      var m = ms.filter(function (c) { return G_ADD.test(c.k); })[0] || ms[0], tv = function (r) { return t.kind === 'year' ? +r[t.k] : gTime(r[t.k]); };
      var count = function (g) { var seen = Object.create(null), dup = 0, last = Object.create(null), sorted = 0, key, v, gk; for (var j = 0; j < n; j++) { var r = rows[j]; gk = g ? String(r[g.k]) : ''; key = String(r[t.k]) + '\u0001' + gk; if (seen[key]) dup++; seen[key] = 1; v = tv(r); if (!(gk in last) || v >= last[gk]) sorted++; last[gk] = v; } return { dup: dup / n, sorted: sorted / n }; };
      var alone = count(null), g = null, by = alone;
      if (alone.dup >= 0.1) for (i = 0; i < small.length && !g; i++) { var b = count(small[i]); if (b.dup < 0.1) { g = small[i]; by = b; } }   /* a color only when it splits the rows into one series each */
      if (by.dup < 0.1 && by.sorted > 0.9) put('line', { x: t.k, y: m.k, color: g ? g.k : undefined }, 'it has a time column ' + gQ(t) + ' with one ' + gQ(m) + ' per time step' + (g ? ' for each ' + gQ(g) : ''));
      else if (G_ADD.test(m.k) && t.uniq <= 400) put('line', { x: t.k, y: m.k, color: small[0] && small[0] !== t ? small[0].k : undefined, agg: 'sum' }, 'it has a time column ' + gQ(t) + ', and ' + gQ(m) + ' adds up, so it shows the total for each time step');
    }
    if (nums.length >= 2) {
      if (labels.length && rows.length <= 50) put('bar', { x: labels[0].k, y: measure.k }, 'each row has its own name in ' + gQ(labels[0]) + ' and there are few rows, so it compares ' + gQ(measure) + ' by name');
      if (add && groups.length && groups[0] === cs[0]) put('bar', { x: groups[0].k, y: add.k, agg: 'sum' }, gQ(add) + ' adds up, so it shows the total for each ' + gQ(groups[0]));
      put('scatter', { x: nums[0].k, y: nums[1].k, color: small[0] ? small[0].k : undefined }, 'it has two number columns, ' + gQ(nums[0]) + ' and ' + gQ(nums[1]) + (small[0] ? ', with groups in ' + gQ(small[0]) : ''));
    }
    if (nums.length) {
      var m1 = measure, cat = labels.length && rows.length <= 50 ? labels[0] : groups[0] || of(['month'])[0], many = cat && cat.uniq < cat.n, sum = G_ADD.test(m1.k);
      if (cat) put('bar', { x: cat.k, y: m1.k, agg: many ? (sum ? 'sum' : 'mean') : undefined }, 'it has the number ' + gQ(m1) + ' and names in ' + gQ(cat) + (many ? ', so it shows the ' + (sum ? 'total' : 'average') + ' for each' : ''));
      put('hist', { x: m1.k }, 'it has the number ' + gQ(m1) + ', so it shows how its values spread');
    }
    var c0 = groups[0] || of(['cat', 'code', 'month'])[0];
    if (c0) put('bar', { x: c0.k, agg: 'count' }, 'it has no number columns, so it counts the rows for each ' + gQ(c0));
    if (!out.length) return null;
    out.forEach(function (p) {   /* averages that sit close together (within 3% of their size): bars from zero all look the same, so dots on a scale that starts near the values show the differences (since 2.14.4) */
      if (p.type !== 'bar' || p.spec.agg !== 'mean' || p.spec.color || !p.spec.y) return;
      var sm = Object.create(null), lo = Infinity, hi = -Infinity, k, v, j; for (j = 0; j < rows.length; j++) { v = +rows[j][p.spec.y]; k = rows[j][p.spec.x]; if (!isFinite(v) || k === undefined || k === null || k === '') continue; k = String(k); (sm[k] = sm[k] || [0, 0])[0] += v; sm[k][1]++; }
      for (k in sm) { v = sm[k][0] / sm[k][1]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (lo > 0 && hi - lo <= 0.03 * hi) { p.type = 'dotplot'; p.spec.type = 'dotplot'; p.why += '; the averages are close together, so dots on a scale that does not start at zero show how they differ'; }
    });
    var best = out[0];
    return { type: best.type, spec: best.spec, why: best.why, others: out.slice(1, 4) };
  }
  function lib(name, file) {
    var g = typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : {};
    if (g[name]) return g[name];
    if (typeof require === 'function') { try { return require('../' + file + '/' + file + '.js'); } catch (e) { /* not there */ } }
    return null;
  }
  var FLOW_MAX = 40;   /* an automatic Sankey keeps its biggest links; more than this is a tangle */
  function flowLinks(rows, sp) {
    var m = Object.create(null), l = [], k, i, r, a, b;
    for (i = 0; i < rows.length; i++) { r = rows[i]; a = r[sp.from]; b = r[sp.to]; if (a === undefined || a === null || a === '' || b === undefined || b === null || b === '') continue; k = a + '\u0001' + b; var v = sp.value ? +r[sp.value] : 1; if (!(v > 0)) continue; if (m[k]) m[k].value += v; else l.push(m[k] = { from: String(a), to: String(b), value: v }); }
    l.sort(function (p, q) { return q.value - p.value; });
    return { links: l.slice(0, FLOW_MAX), all: l.length };
  }
  function treeLinks(rows, sp) {
    var name = Object.create(null), l = [], i, r;
    for (i = 0; i < rows.length; i++) { r = rows[i]; if (r[sp.id] !== undefined) name[r[sp.id]] = r.name !== undefined && sp.id !== 'name' ? String(r.name) : String(r[sp.id]); }
    for (i = 0; i < rows.length; i++) { r = rows[i]; if (r[sp.parent] === undefined || r[sp.parent] === null || r[sp.parent] === '') continue; var v = sp.size ? +r[sp.size] : 1; l.push({ from: name[r[sp.parent]] || String(r[sp.parent]), to: name[r[sp.id]], value: v > 0 ? v : 1 }); }
    return l;
  }
  /* ---- a plain-words takeaway and a screen-reader text, computed from the rows (since 2.9.0; opt-in, owner's card 2026.11.07) ----
     takeaway(rows, spec) -> { text, alt }. Every number in it is worked out from the rows, so it cannot say what the data does not show.
     A percent is given only on a base that is above zero and at least a tenth of the bigger value; otherwise the sentence uses "times" or the two values. */
  function tName(k) { var t = axisName(k) || String(k); return /^[A-Z][a-z]/.test(t) && !/[A-Z]/.test(t.slice(1)) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
  function tNum(r, k) { var v = r[k]; if (v === '' || v === null || v === undefined) return NaN; v = +v; return isFinite(v) ? v : NaN; }
  function tList(items, f) { var s = items.slice(0, 20).map(f).join(', '); return items.length > 20 ? s + ' and ' + (items.length - 20) + ' more' : s; }
  function tPts(d) { var p = Math.round(Math.abs(d) * 1000) / 10; return p + (p === 1 ? ' point' : ' points'); }   /* a gap between two percents, in percentage points (since 2.12.1) */
  function tLead(a, b) {   /* how far a is ahead of b, in words that hold on any base */
    if (a === b) return null;
    if (b > 0 && a > 0) { var q = a / b; if (q >= 2) return q >= 100 ? 'far ahead of' : (Math.round(q * 10) / 10) + ' times as much as'; if (PCT) return tPts(a - b) + ' more than'; if (b >= a / 10) return Math.round((a - b) / b * 100) + '% more than'; }
    return 'ahead of';
  }
  function takeaway(rows, spec, o) { rows = rowsOf(rows);   /* o: the chart's options; values written as percents when the chart writes them so (since 2.12.1), percent: false turns it off */
    var was = PCT;
    try { rows = (rows || []).map(function (r) { return r && r.attrs ? r.attrs : r; }).filter(function (r) { return r && typeof r === 'object'; }); spec = spec || {};
      PCT = !(o && o.percent === false) && rows.length > 0 && !!spec.type && fractionCol(reader(rows, {}), spec, spec.type);
      return takeaway0(rows, spec);
    } finally { PCT = was; }
  }
  function takeaway0(rows, spec) {
    var t = spec.type, none = { text: '', alt: '' }, i;
    if (!rows.length) return none;
    if (t === 'bar' || t === 'dotplot' || t === 'donut') {
      if (!spec.x) return none;
      var how = spec.agg || (spec.y ? 'sum' : 'count'), m = Object.create(null), order = [], yn = spec.y ? tName(spec.y) : 'rows';
      rows.forEach(function (r) { var k = r[spec.x]; if (k === undefined || k === null || k === '') return; k = String(k); var v = spec.y ? tNum(r, spec.y) : 1; if (!(k in m)) { m[k] = []; order.push(k); } if (v === v) m[k].push(v); });
      var g = order.map(function (k) { return { k: k, v: aggregate(m[k], how) }; }).filter(function (x) { return x.v === x.v; });
      if (!g.length) return none;
      var alt = yn + (how === 'mean' ? ' (average)' : '') + ' by ' + tName(spec.x) + ': ' + tList(g, function (x) { return x.k + ' ' + fmtNum(x.v); }) + '.';
      g.sort(function (p, q) { return q.v - p.v; });
      if (g.length === 1) return { text: g[0].k + ': ' + fmtNum(g[0].v) + ' ' + yn, alt: alt };
      var top = g[0], nx = g[1], ties = g.filter(function (x) { return x.v === top.v; });
      if (ties.length > 1) return { text: (ties.length > 2 ? ties.length + ' ' + tName(spec.x) + ' values tie' : ties[0].k + ' and ' + ties[1].k + ' tie') + ' for the most ' + yn + ' (' + fmtNum(top.v) + ')', alt: alt };
      var lead = tLead(top.v, nx.v), word = top.v > 0 ? 'leads ' + yn : 'has the highest ' + yn;
      return { text: top.k + ' ' + word + ' with ' + fmtNum(top.v) + ', ' + lead + ' ' + nx.k + ' (' + fmtNum(nx.v) + ')', alt: alt };
    }
    if (t === 'line' || t === 'area' || t === 'connected') {
      if (!spec.x || !spec.y) return none;
      var tv = function (r) { var v = r[spec.x], x = +v; if (v !== '' && v !== null && isFinite(x)) return x; x = gTime(v); return isNaN(x) ? NaN : x; };
      var ser = Object.create(null), names = [];
      rows.forEach(function (r) { var k = spec.color ? String(r[spec.color]) : '', x = tv(r), y = tNum(r, spec.y); if (x !== x || y !== y) return; if (!(k in ser)) { ser[k] = []; names.push(k); } ser[k].push([x, y, r[spec.x]]); });
      var yname = tName(spec.y), ch = names.map(function (k) {
        var a = ser[k]; if (spec.agg === 'sum' || spec.agg === 'mean') { var by = Object.create(null), xs = []; a.forEach(function (p) { if (!(p[0] in by)) { by[p[0]] = [p[0], 0, p[2], 0]; xs.push(p[0]); } by[p[0]][1] += p[1]; by[p[0]][3]++; }); a = xs.map(function (x) { var b = by[x]; return [b[0], spec.agg === 'mean' ? b[1] / b[3] : b[1], b[2]]; }); }
        a.sort(function (p, q) { return p[0] - q[0]; });
        var f = a[0], l = a[a.length - 1], mx = 0; a.forEach(function (p) { if (Math.abs(p[1]) > mx) mx = Math.abs(p[1]); });
        return { k: k, f: f, l: l, d: l[1] - f[1], mx: mx };
      }).filter(function (c) { return c.f; });
      if (!ch.length) return none;
      var span = 0; ch.forEach(function (c) { if (c.mx > span) span = c.mx; });
      var alt2 = ch.length === 1 && !spec.color ? yname + ' went from ' + fmtNum(ch[0].f[1]) + ' (' + ch[0].f[2] + ') to ' + fmtNum(ch[0].l[1]) + ' (' + ch[0].l[2] + ').' : tList(ch, function (c) { return c.k + ' went from ' + fmtNum(c.f[1]) + ' to ' + fmtNum(c.l[1]); }) + '.';
      ch.sort(function (p, q) { return Math.abs(q.d) - Math.abs(p.d); });
      var c = ch[0], who = spec.color ? c.k : yname;
      if (c.d === 0) return { text: who + ' was the same at the start and the end (' + fmtNum(c.f[1]) + ')', alt: alt2 };
      var pc = PCT ? ' ' + tPts(c.d) : c.f[1] > 0 && c.l[1] > 0 && c.f[1] >= c.mx / 10 ? ' ' + Math.round(Math.abs(c.d) / c.f[1] * 100) + '%' : '';
      return { text: who + ' ' + (c.d > 0 ? 'rose' : 'fell') + pc + ' from ' + fmtNum(c.f[1]) + ' to ' + fmtNum(c.l[1]) + (ch.length > 1 ? ', the biggest change of ' + ch.length : ''), alt: alt2 };
    }
    if (t === 'scatter' || t === 'hexbin') {
      var X = [], Y = []; rows.forEach(function (r) { var a = tNum(r, spec.x), b = tNum(r, spec.y); if (a === a && b === b) { X.push(a); Y.push(b); } });
      var n = X.length, xn = tName(spec.x), yn2 = tName(spec.y);
      if (n < 3) return none;
      var mxx = 0, myy = 0; for (i = 0; i < n; i++) { mxx += X[i]; myy += Y[i]; } mxx /= n; myy /= n;
      var sxy = 0, sxx = 0, syy = 0; for (i = 0; i < n; i++) { sxy += (X[i] - mxx) * (Y[i] - myy); sxx += (X[i] - mxx) * (X[i] - mxx); syy += (Y[i] - myy) * (Y[i] - myy); }
      var alt3 = n + ' points of ' + yn2 + ' against ' + xn;
      if (!sxx || !syy) return { text: (!syy ? yn2 : xn) + ' is the same in every row (' + fmtNum(!syy ? Y[0] : X[0]) + ')', alt: alt3 + '.' };
      var r = sxy / Math.sqrt(sxx * syy), ar = Math.abs(r), rr = Math.round(r * 100) / 100;
      return { text: ar < 0.2 ? yn2 + ' shows no clear link with ' + xn + ' (r = ' + rr + ')' : yn2 + ' ' + (ar > 0.7 ? 'strongly' : ar > 0.4 ? 'moderately' : 'slightly') + ' ' + (r > 0 ? 'rises' : 'falls') + ' with ' + xn + ' (r = ' + rr + ')', alt: alt3 + '; correlation ' + rr + '.' };
    }
    if (t === 'hist' || t === 'box' || t === 'density' || t === 'beeswarm') {
      var k2 = t === 'box' ? spec.y : spec.x, v2 = []; rows.forEach(function (r) { var v = tNum(r, k2); if (v === v) v2.push(v); });
      if (!v2.length) return none;
      v2.sort(function (p, q) { return p - q; });
      var q1 = quant(v2, 0.25), q2 = quant(v2, 0.5), q3 = quant(v2, 0.75), nm = tName(k2);
      return { text: 'Half the rows have ' + nm + ' between ' + fmtNum(q1) + ' and ' + fmtNum(q3) + ' (middle value ' + fmtNum(q2) + ')', alt: v2.length + ' values of ' + nm + ' from ' + fmtNum(v2[0]) + ' to ' + fmtNum(v2[v2.length - 1]) + '; middle value ' + fmtNum(q2) + '.' };
    }
    if (t === 'sankey' || t === 'chord') {
      var fl = flowLinks(rows, spec), L2 = fl.links; if (!L2.length) return none;
      var out = Object.create(null); L2.forEach(function (e) { out[e.from] = (out[e.from] || 0) + e.value; });
      var b0 = L2[0], sh = Math.round(b0.value / out[b0.from] * 100);
      return { text: 'The biggest flow is ' + b0.from + ' to ' + b0.to + ': ' + fmtNum(b0.value) + (sh < 100 ? ', ' + sh + '% of what leaves ' + b0.from : ''), alt: fl.all + ' links' + (fl.all > L2.length ? ' (the ' + L2.length + ' biggest shown)' : '') + ': ' + tList(L2, function (e) { return e.from + ' to ' + e.to + ' ' + fmtNum(e.value); }) + '.' };
    }
    return none;
  }
  function autoTitle(rows, spec, o) { var c = {}, k; for (k in o) c[k] = o[k]; var tx = takeaway(rows, spec, o).text; if (tx) c.title = tx.charAt(0).toUpperCase() + tx.slice(1); else delete c.title; return c; }   /* title: 'auto' draws the takeaway as the title */
  /** The column whose points nearly all fall in one 1/150 of its range (a few far values squash the rest), or ''. */
  function squashed(rows, sp) {
    var ks = [sp.y, sp.x];
    for (var j = 0; j < ks.length; j++) {
      var k = ks[j], v = []; if (!k) continue;
      rows.forEach(function (r) { r = r && r.attrs ? r.attrs : r; var x = r ? tNum(r, k) : NaN; if (x === x) v.push(x); });
      if (v.length < 10) continue; v.sort(function (a, b) { return a - b; });
      var lo = v[0], hi = v[v.length - 1], md = quant(v, 0.5), band = (hi - lo) / 150, c = 0; if (!(hi > lo)) continue;
      for (var q = 0; q < v.length; q++) if (Math.abs(v[q] - md) <= band) c++;
      if (c > 0.9 * v.length) return '"' + k + '"';
    }
    return '';
  }
  /* draws one pick; null when the module it needs is not on the page */
  function drawPick(rows, pick, o) {
    var d = {}, k; for (k in o) if (SPEC_KEYS.indexOf(k) < 0) d[k] = o[k];
    if (pick.type === 'sankey') { var SK = lib('NetflowSankey', 'netflow-sankey'); if (!SK) return null; var f = flowLinks(rows, pick.spec); pick.shown = f.links.length; pick.of = f.all; return SK.toSvg(f.links, d); }
    if (pick.type === 'chord') { var CI = lib('NetflowCircular', 'netflow-circular'); if (!CI) return null; var f2 = flowLinks(rows, pick.spec); pick.shown = f2.links.length; pick.of = f2.all; return CI.toSvg(f2.links, d); }
    if (pick.type === 'treemap') { var H = lib('NetflowHierarchy', 'netflow-hierarchy'); if (!H) return null; d.type = 'treemap'; return H.toSvg(treeLinks(rows, pick.spec), d); }
    for (k in pick.spec) d[k] = pick.spec[k];
    var NS = sceneLib('netflow-plot');
    return NS.toSvg(make(rows, pick.spec, d, NS), d.title);
  }
  /**
   * auto(rows, options): picks the chart from the shape of the rows and draws it. Returns { svg, type, spec, why, others }: why is a plain sentence
   * ("it has a time column ..."), and others holds up to three more good picks; a one-click change is toSvg(rows, others[i].spec).
   * A Sankey or treemap pick needs netflow-sankey or netflow-hierarchy on the page; without it the next pick is drawn.
   */
  function auto(rows, o) {
    o = o || {}; rows = rowsOf(rows || []);
    var g = guess(rows);
    if (!g) return { svg: toSvg(rows, { type: 'bar', title: o.title }), type: 'bar', spec: { type: 'bar' }, why: rows.length ? 'no column could be read as a number or a category' : 'there are no rows', others: [] };
    var list = [{ type: g.type, spec: g.spec, why: g.why }].concat(g.others), i, svg = null;
    if (o.top !== false) list.forEach(function (p) {   /* more than 25 bars: only about 1 name in 5 fits, so the 10 biggest plus one bar for the rest (since 2.11.0; top: false keeps every bar) */
      if (p.type !== 'bar' || !p.spec.x || p.spec.color || p.spec.top) return;
      if (p.spec.y && rows.some(function (r) { var y = r && r.attrs && Object.prototype.hasOwnProperty.call(r.attrs, p.spec.y) ? r.attrs[p.spec.y] : r && r[p.spec.y]; return +y < 0; })) return;   /* values below zero: the biggest 10 would hide the most negative ones */
      var seen = new Set(), q, rq, av; for (q = 0; q < rows.length && seen.size <= 25; q++) { rq = rows[q]; av = rq && rq.attrs && Object.prototype.hasOwnProperty.call(rq.attrs, p.spec.x) ? rq.attrs[p.spec.x] : rq && rq[p.spec.x]; seen.add(String(av)); }
      if (seen.size > 25) { p.spec = Object.assign({}, p.spec, { top: 10, horizontal: true }); p.why += '; there are more than 25 names, so it shows the 10 biggest and one bar for the rest, laid sideways so every name fits'; }
    });
    list.forEach(function (p) {   /* long names that would touch under upright bars: the bars lie sideways instead, so every name reads flat (since 2.13.0) */
      if (p.type !== 'bar' || !p.spec.x || p.spec.color || p.spec.horizontal || p.spec.stack) return;
      var names = new Set(), q, rq, av; for (q = 0; q < rows.length && names.size <= 26; q++) { rq = rows[q]; av = rq && rq.attrs && Object.prototype.hasOwnProperty.call(rq.attrs, p.spec.x) ? rq.attrs[p.spec.x] : rq && rq[p.spec.x]; if (av !== undefined && av !== null && av !== '') names.add(String(av)); }
      if (names.size < 3 || names.size > 26) return;
      var need = 0, long = 0; names.forEach(function (t) { var L = (axisName(t) || t).length; need += Math.min(14, L) * 6.05 + 9; if (L > 12) long++; });
      if (long * 3 >= names.size && need > ((o.width || 640) - 100) * 1.6) { p.spec = Object.assign({}, p.spec, { horizontal: true }); p.why += '; the names are long, so the bars lie sideways and every name reads flat'; }
    });
    for (i = 0; i < list.length && svg === null; i++) svg = drawPick(rows, list[i], o.title === 'auto' ? autoTitle(rows, list[i].spec, o) : o);
    var p = list[i - 1], why = p.why;
    if ((p.type === 'sankey' || p.type === 'chord') && p.of > p.shown) why += ' (the ' + p.shown + ' biggest of ' + p.of + ' links)';
    var sq = p.type === 'scatter' ? squashed(rows, p.spec) : '';
    if (sq) why += '; but most points sit on one thin line along ' + sq + ' because a few values are far out, so this chart says little (others has more picks)';
    var tk = takeaway(rows, p.spec, o);
    return { svg: svg, type: p.type, spec: p.spec, why: why, others: list.slice(i), takeaway: tk.text, alt: tk.alt };
  }
  /**
   * One call to a picture: toSvg(rows, options) returns SVG text. options holds the chart words (type, x, y, color, ...) and the drawing words
   * (theme, width, height, title, subtitle, source, highlight) together. With no type, x or y (since 2.9.0): the chart is picked from the shape of the rows, as auto() does
   * (auto() also says why). type: 'sankey' with from, to and value, or type: 'treemap' with id, parent and size, draws through netflow-sankey or netflow-hierarchy.
   */
  function toSvg(rows, o) {
    o = o || {}; rows = rows || [];
    if (sumsOf(rows)) { var ss = {}; SPEC_KEYS.forEach(function (k) { if (o[k] !== undefined) ss[k] = o[k]; }); if (!ss.type) ss.type = 'line'; if (o.title === 'auto') throw new Error(SUM_ERR); var NSm = sceneLib('netflow-plot'); return NSm.toSvg(make(rows, ss, o, NSm), o.title); }
    var tc = colsOf(rows);
    if (tc) {   /* a table of columns: a chart with its type and columns named is drawn straight from the columns; the paths that read row by row get rows */
      if (o.type === 'sankey' || o.type === 'treemap' || o.type === 'chord' || o.title === 'auto' || (o.type === undefined && o.x === undefined && o.y === undefined) || !o.x || (!o.y && !o.type)) return toSvg(rowsOf(rows), o);
      var cs = {}; SPEC_KEYS.forEach(function (k) { if (o[k] !== undefined) cs[k] = o[k]; }); if (!cs.type) cs.type = 'bar';
      var NC = sceneLib('netflow-plot'); return NC.toSvg(make(rows, cs, o, NC), o.title);
    }
    if (o.type === 'sankey' || o.type === 'treemap' || o.type === 'chord') { var sp = { from: o.from, to: o.to, value: o.value, id: o.id, parent: o.parent, size: o.size }, pk = { type: o.type, spec: sp }, out = drawPick(rows, pk, o); if (out === null) throw new Error('netflow-plot: type ' + o.type + ' needs ' + (o.type === 'sankey' ? 'netflow-sankey' : o.type === 'chord' ? 'netflow-hierarchy and netflow-circular' : 'netflow-hierarchy') + '.js on the page.'); return out; }
    if (o.type === undefined && o.x === undefined && o.y === undefined && rows.length) return auto(rows, o).svg;
    if (o.title === 'auto') { var sp2 = {}; SPEC_KEYS.forEach(function (k) { if (o[k] !== undefined) sp2[k] = o[k]; }); o = autoTitle(rows, sp2, o); }
    var spec = {}; SPEC_KEYS.forEach(function (k) { if (o[k] !== undefined) spec[k] = o[k]; });
    if (!spec.x || (!spec.y && !spec.type)) {
      var first = rows[0] ? (rows[0].attrs || rows[0]) : {}, keys = Object.keys(first), txt = null, numk = null;
      keys.forEach(function (k) { var v = first[k]; if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && isFinite(+v))) { if (numk === null && k !== spec.x) numk = k; } else if (txt === null && typeof v === 'string') txt = k; });
      if (!spec.x) spec.x = txt || numk; if (!spec.y && numk !== spec.x) spec.y = numk;
    }
    if (!spec.type) spec.type = 'bar';
    var NS = sceneLib('netflow-plot');
    return NS.toSvg(make(rows, spec, o, NS), o.title);
  }
  /** The mark under a point (in drawing units), or null. */
  function markAt(S, x, y) {
    for (var i = S.marks.length - 1; i >= 0; i--) {
      var m = S.marks[i]; if (x < m.x0 || x > m.x1 || y < m.y0 || y > m.y1) continue;
      if (m.wedge) { var w = m.wedge, dx = x - w[0], dy = y - w[1], r = Math.hypot(dx, dy), a = Math.atan2(dy, dx); while (a < w[4]) a += TAU; if (r < w[2] || r > w[3] || a > w[5]) continue; }
      if (m.cx !== undefined && Math.hypot(x - m.cx, y - m.cy) > (m.x1 - m.x0) / 2 + 3) continue;
      return m;
    }
    if (S.plotGrid) {   /* a big scatter: the nearest dot within 8 units */
      var G = S.plotGrid, best = -1, bd = 64; for (var k = 0; k < G.x.length; k++) { var px = G.ax.map(G.x[k]) - x, py = G.ay.map(G.y[k]) - y, d = px * px + py * py; if (d < bd) { bd = d; best = k; } }
      if (best >= 0) return { rows: best, t: G.label(best) + ': ' + fmtNum(G.x[best]) + ', ' + fmtNum(G.y[best]) };
    }
    return null;
  }

  /* warm(): optional, never called for you. Draws four small made-up charts (auto, bar, scatter, line; 40 rows) once and throws them away, so the browser's JavaScript engine has already
     optimized the drawing code when your first real chart comes. Call it from an idle callback, after netflow-scene.js has loaded (7 to 13 ms of work). Returns true when it ran, false when
     NetflowScene is missing. Nothing else changes: a chart comes out the same with or without it. */
  function warm() {
    if (typeof NetflowScene === 'undefined') return false;
    var rows = [], i, s = 5, r = function () { return (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
    for (i = 0; i < 40; i++) rows.push({ x: r() * 100, y: r() * 100, g: 'abc'[i % 3], c: 'cat' + (i % 8), v: r() * 50, t: i });
    auto(rows, { width: 600, height: 360 });
    toSvg(rows, { type: 'bar', x: 'c', y: 'v', width: 600, height: 360 });
    toSvg(rows, { type: 'scatter', x: 'x', y: 'y', color: 'g', width: 600, height: 360 });
    toSvg(rows, { type: 'line', x: 't', y: 'v', width: 600, height: 360 });
    return true;
  }

  return { warm: warm, TYPES: TYPES, NEEDS: NEEDS, AGG: AGG, make: make, toSvg: toSvg, auto: auto, guess: guess, takeaway: takeaway, markAt: markAt, ticks: ticks, timeTicks: timeTicks, kde: kde, normInv: normInv, voronoiCells: voronoiCells, quant: quant, fmtNum: fmtNum };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = NetflowPlot;
