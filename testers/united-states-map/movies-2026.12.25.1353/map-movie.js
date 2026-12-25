/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Animates one map through several real snapshots (dates, or saved states) and saves it as GIF or video.
 * Engine-neutral: give it one path per place and one value per place for each snapshot.
 * Honesty rules: a picture between two snapshots is labeled "Between A and B" and prints no figures; a place that is blank on either
 * side never fades (it holds, then switches); a step the data source says is not comparable is never faded across. */
(function (root) {
  'use strict';
  var BLANK = '#c9c9c9', VALUE = ['#f7fbff', '#d6e6f4', '#abd0e6', '#73b2d8', '#4292c6', '#2070b4', '#08468b'];
  var CHANGE = ['#8c510a', '#d8a35a', '#f0ddb4', '#f2f2f2', '#b5e2dc', '#5ab4ac', '#01665e'];
  function rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function hex(c) { return '#' + ((1 << 24) + (c[0] << 16) + (c[1] << 8) + c[2]).toString(16).slice(1); }
  function short(v) { var a = Math.abs(v); return a >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? +(v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : String(+v.toFixed(1)); }
  function bucket(v, br) { var i = 0; while (i < br.length && v >= br[i]) i++; return i; }

  /** o: { paths, borders, labels, values: [per snapshot array], breaks, mode: 'value'|'change', noBlend: {index: why}, title, source, w, h } */
  function create(o) {
    var w = o.w & ~1, h = o.h & ~1, n = o.paths.length, mode = o.mode || 'value', colors = (mode === 'change' ? CHANGE : o.colors || VALUE).map(rgb);
    var br = mode === 'change' ? [-10, -5, -1, 1, 5, 10] : o.breaks;
    var base = [], from = 0;
    o.values.forEach(function (_, k) { if (o.noBlend && o.noBlend[k]) from = k; base.push(from); });
    var shown = o.values.map(function (col, k) {   /* what is colored: the value, or percent change since the first year of the same counting base */
      if (mode !== 'change') return col;
      var out = new Float64Array(n), a = o.values[base[k]];
      for (var i = 0; i < n; i++) out[i] = a[i] ? (col[i] - a[i]) / Math.abs(a[i]) * 100 : NaN;
      return out;
    });
    var idx = shown.map(function (col) { var k = new Int8Array(n); for (var i = 0; i < n; i++) k[i] = col[i] === col[i] ? bucket(col[i], br) : -1; return k; });
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    var top = o.top || [];   /* places drawn after the borders, with an outline of their own (areas that exist only in some snapshots) */
    function fill(a, b, f, over) {   /* places of one color are filled together */
      var A = idx[a], B = idx[b], last = null;
      for (var i = 0; i < n; i++) {
        var p = o.paths[i]; if (!p || (top.indexOf(i) >= 0) !== over || (o.skip && o.skip[a][i])) continue;
        var x = A[i], y = B[i], c;
        if (x < 0 || y < 0) { var k = f < 0.5 ? x : y; c = k < 0 ? BLANK : hex(colors[k]); }
        else if (x === y || f === 0) c = hex(colors[x]);
        else c = hex(colors[x].map(function (v, j) { return Math.round(v + (colors[y][j] - v) * f); }));
        if (c !== last) { cx.fillStyle = c; last = c; }
        cx.fill(p, 'evenodd');
        if (over) { cx.strokeStyle = 'rgba(60,60,60,.55)'; cx.lineWidth = 0.6 * w / 960; cx.stroke(p); }
      }
    }
    function text(s, x, y, size, color, bold) { cx.font = (bold ? 'bold ' : '') + size + 'px system-ui, sans-serif'; cx.fillStyle = color || '#111'; cx.fillText(s, x, y); }
    function draw(a, b, f, note) {
      var u = w / 960;
      cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
      fill(a, b, f, false);
      cx.strokeStyle = 'rgba(60,60,60,.55)'; cx.lineWidth = 0.6 * u; cx.stroke(o.borders);
      fill(a, b, f, true);
      (o.tags || []).forEach(function (t) { cx.textAlign = 'center'; text(t[0], t[1] * u, t[2] * u, 10 * u, '#555'); cx.textAlign = 'left'; });
      text(o.title + (mode === 'change' ? ' since ' + o.labels[base[a]] : ''), 20 * u, 30 * u, 20 * u, '#111', true);
      var between = f > 0 && f < 1;
      if (between) { text('Between', 20 * u, 52 * u, 14 * u, '#777'); text(o.labels[a] + ' and ' + o.labels[b], 20 * u, 73 * u, 19 * u, '#777'); }   /* two lines, so it never runs over the map */
      else text(String(o.labels[f < 1 ? a : b]), 20 * u, 66 * u, 34 * u, '#111', true);
      if (note) text(note, 20 * u, h - 60 * u, 12 * u, '#a33');
      if (o.foot && o.foot[a]) text(o.foot[a], 20 * u, h - 74 * u, 11 * u, '#555');
      var x = 20 * u, y = h - 34 * u, sw = 62 * u;
      for (var i = 0; i < colors.length; i++) { cx.fillStyle = hex(colors[i]); cx.fillRect(x + i * sw, y - 16 * u, sw, 12 * u); cx.strokeStyle = '#999'; cx.strokeRect(x + i * sw, y - 16 * u, sw, 12 * u); }
      if (mode !== 'change' && o.keys) { for (i = 0; i < o.keys.length; i++) { cx.textAlign = 'center'; text(String(o.keys[i]).slice(0, 11), x + (i + 0.5) * sw, y + 9 * u, 10 * u); cx.textAlign = 'left'; } }
      else for (i = 0; i < br.length; i++) { var t = mode === 'change' ? (br[i] > 0 ? '+' : '') + br[i] + '%' : short(br[i]); cx.textAlign = 'center'; text(t, x + (i + 1) * sw, y + 9 * u, 11 * u); cx.textAlign = 'left'; }
      cx.fillStyle = BLANK; cx.fillRect(x + colors.length * sw + 14 * u, y - 16 * u, 14 * u, 12 * u); text('No data', x + colors.length * sw + 34 * u, y - 6 * u, 11 * u);
      text(o.source, 20 * u, h - 8 * u, 10 * u, '#666');
      /* progress bar: one tick per real snapshot */
      var px = w - 260 * u, pw = 240 * u, last = Math.max(1, o.labels.length - 1);
      cx.fillStyle = '#ddd'; cx.fillRect(px, 24 * u, pw, 4 * u);
      cx.fillStyle = '#2070b4'; cx.fillRect(px, 24 * u, pw * (a + (b - a) * f) / last, 4 * u);
      for (i = 0; i <= last; i++) { cx.fillStyle = '#555'; cx.fillRect(px + pw * i / last - u, 21 * u, 2 * u, 10 * u); }
    }
    /** The film as a list of pictures: [a, b, f, ms, note] */
    function plan(p) {
      var fps = p.fps || 12, hold = p.hold || 800, move = p.move || 600, out = [], K = o.values.length, steps = p.smooth === false ? 0 : Math.max(0, Math.round(move / 1000 * fps) - 1);
      for (var i = 0; i < K; i++) {
        var why = i && o.noBlend && o.noBlend[i];
        var warn = why ? (mode === 'change' ? 'Change now counts from ' + o.labels[i] + ', not ' + o.labels[base[i - 1]] + ': ' + why.replace(/^[^:]*: /, '') + '.' : why) : '';
        out.push([i, i, 0, i === K - 1 ? hold * 2.5 : why ? hold * 2 : hold, warn]);
        if (i < K - 1 && !(o.noBlend && o.noBlend[i + 1])) for (var s = 1; s <= steps; s++) out.push([i, i + 1, s / (steps + 1), 1000 / fps, '']);
      }
      return out;
    }
    var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
    async function gif(p, progress) {
      var film = plan(p), keys = [];
      var every = Math.max(1, Math.floor(o.values.length / 6));
      for (var i = 0; i < o.values.length; i += every) { draw(i, i, 0); keys.push(cx.getImageData(0, 0, w, h).data); }
      var enc = root.GifWriter.createEncoder(w, h, root.GifWriter.makePalette(keys, 255), { loop: true });
      for (i = 0; i < film.length; i++) {
        var f = film[i]; draw(f[0], f[1], f[2], f[4]); enc.add(cx.getImageData(0, 0, w, h).data, f[3]);
        if (i % 4 === 0) { if (progress) progress(i / film.length); await tick(); }
      }
      return new Blob([enc.finish()], { type: 'image/gif' });
    }
    async function video(p, format, progress) {
      var film = plan(p), wr = root.ClipWriter.createWriter({ w: w, h: h, fps: p.fps || 12, format: format, bitsPerPixel: 0.15 });
      try {
        for (var i = 0; i < film.length; i++) {
          var f = film[i]; draw(f[0], f[1], f[2], f[4]); await wr.add(cx.getImageData(0, 0, w, h).data.buffer, f[3]);
          if (i % 4 === 0 && progress) { progress(i / film.length); await tick(); }
        }
        return new Blob([await wr.finish()], { type: 'video/' + format });
      } catch (e) { wr.cancel(); throw e; }
    }
    return { canvas: cv, draw: draw, plan: plan, gif: gif, video: video,
      formats: function (fps) { return root.ClipWriter.support(w, h, fps || 12); } };
  }

  /** Lower 48 in equal-area (Albers), Alaska and Hawaii as insets. Returns a path maker for Geo.paths(v, c, {x:0,y:0,sx:1,sy:1}, maker). */
  function usa(w, h) {
    var R = Math.PI / 180;
    function albers(l0, p0, p1, p2) {
      var nn = (Math.sin(p1 * R) + Math.sin(p2 * R)) / 2, C = Math.pow(Math.cos(p1 * R), 2) + 2 * nn * Math.sin(p1 * R), r0 = Math.sqrt(C - 2 * nn * Math.sin(p0 * R)) / nn;
      return function (lon, lat) { var r = Math.sqrt(C - 2 * nn * Math.sin(lat * R)) / nn, t = nn * (lon - l0) * R; return [r * Math.sin(t), r * Math.cos(t) - r0]; };
    }
    var main = albers(-96, 38, 29.5, 45.5), ak = albers(-154, 50, 55, 65), hi = albers(-157, 20, 8, 18), u = w / 960;
    function xy(sx, sy) {
      var lon = sx, lat = -sy, q;
      function box(cx0, cy0, lon0, lat0, k) { return [cx0 * u + (lon - lon0) * Math.cos(lat0 * R) * k * u, cy0 * u - (lat - lat0) * k * u]; }
      if (lat < 0) return box(882, 560, -170.3, -14.3, 24);              /* American Samoa */
      if (lon > 100 && lat < 30) return lat < 13.8 ? box(850, 465, 144.8, 13.45, 70) : box(918, 462, 145.6, 17.3, 11);   /* Guam, Northern Marianas */
      if (lat < 24 && lon > -70) return box(875, 390, -66, 18.1, 40);   /* Puerto Rico and Virgin Islands */
      if (lon > 0) lon -= 360;
      if (lat > 50) { q = ak(lon, lat); return [150 * u + q[0] * 330 * u, h - 135 * u + q[1] * 330 * u]; }
      if (lon < -140) { q = hi(lon, lat); return [330 * u + q[0] * 900 * u, h - 105 * u + q[1] * 900 * u]; }
      q = main(lon, lat); return [w * 0.55 + q[0] * 990 * u, h * 0.495 + q[1] * 990 * u];
    }
    usa.point = xy;   /* where a longitude and latitude land: point(lon, -lat) */
    return function () { var p = new Path2D(); return { path: p, moveTo: function (x, y) { var q = xy(x, y); p.moveTo(q[0], q[1]); }, lineTo: function (x, y) { var q = xy(x, y); p.lineTo(q[0], q[1]); } }; };
  }
  /** Takes OwnData.series() output { times, outs: [one value per map place row, null = no data] } as { labels, values }. rows = the table row of each place drawn. */
  function fromSeries(series, rows) {
    if (!series || !series.outs) throw new Error('this table is not ready to animate yet');
    return { labels: series.times.map(function (t) { return t === null ? 'My data' : t; }),
      values: series.outs.map(function (out) { return Float64Array.from(rows, function (r) { var v = out[r]; return v === null || v === undefined || v === '' ? NaN : +v; }); }) };
  }
  root.MapMovie = { create: create, usa: usa, fromSeries: fromSeries };
})(typeof self !== 'undefined' ? self : this);
