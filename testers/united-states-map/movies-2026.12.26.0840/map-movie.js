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
    var br = o.breaks;
    var base = [], from = 0;
    o.values.forEach(function (_, k) { if (o.noBlend && o.noBlend[k]) from = k; base.push(from); });
    var shown = o.values.map(function (col, k) {   /* what is colored: the value, or percent change since the first year of the same counting base */
      if (mode !== 'change') return col;
      var out = new Float64Array(n), a = o.values[base[k]];
      for (var i = 0; i < n; i++) out[i] = a[i] ? (col[i] - a[i]) / Math.abs(a[i]) * 100 : NaN;
      return out;
    });
    if (mode === 'change') {   /* the steps fit the table: the widest set that still puts at least one place in seven into its strongest colors */
      var end = Array.from(shown[shown.length - 1]).filter(function (v) { return v === v; }).map(Math.abs).sort(function (a, b) { return a - b; }), far = end[Math.floor(end.length * 0.86)] || 10;
      var sets = [[100, 50, 10], [50, 25, 5], [30, 15, 5], [20, 10, 3], [10, 5, 1], [5, 2, 0.5], [2, 1, 0.2]], s3 = sets.find(function (s) { return far >= s[0]; }) || sets[sets.length - 1];
      br = s3.map(function (v) { return -v; }).concat(s3.slice().reverse());
    }
    var idx = shown.map(function (col) { var k = new Int8Array(n); for (var i = 0; i < n; i++) k[i] = col[i] === col[i] ? bucket(col[i], br) : -1; return k; });
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    /* the places that moved the most from the first date to the last, named in one spot for the whole film */
    var marks = [], markNote = '';
    (function () {
      if (!o.names || !o.centers || o.keys || o.values.length < 2) return;
      var K = o.values.length - 1, a = o.values[base[K]], b = o.values[K], first = Array.from(a).filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; });
      var floor = o.counted && first.length > 40 ? first[Math.floor(first.length * 0.75)] : -Infinity, pct = mode === 'change', L = [];
      for (var i = 0; i < n; i++) { if (!o.names[i] || !o.centers[i] || !(a[i] === a[i]) || !(b[i] === b[i]) || a[i] < floor) continue; var d = pct ? (a[i] ? (b[i] - a[i]) / Math.abs(a[i]) * 100 : NaN) : b[i] - a[i]; if (d === d && d !== 0) L.push([i, d]); }
      L.sort(function (x, y) { return y[1] - x[1]; });
      var up = L.filter(function (q) { return q[1] > 0; }).slice(0, 4), down = L.filter(function (q) { return q[1] < 0; }).slice(-3).reverse(), u = w / 960;
      cx.font = 'bold ' + 15 * u + 'px system-ui, sans-serif';
      var want = up.concat(down).map(function (q, k) { var c = o.centers[q[0]], more = (q[1] > 0 ? '+' : '\u2212') + (pct && Math.abs(q[1]) >= 10 ? String(Math.round(Math.abs(q[1]))) : short(Math.abs(q[1]))) + (pct ? '%' : ''), t = o.names[q[0]]; return { x: c[0], y: c[1], w: cx.measureText(t + ' ' + more).width + 8 * u, h: 20 * u, p: 10 - k, name: t, more: more }; });
      /* a name would rather stand beside the country than on it; the title, the key and the side maps stay clear */
      var small = document.createElement('canvas'); small.width = Math.ceil(w / 8); small.height = Math.ceil(h / 8); var sx = small.getContext('2d', { willReadFrequently: true }); sx.scale(1 / 8, 1 / 8); o.paths.forEach(function (p) { if (p) sx.fill(p, 'evenodd'); }); var land = sx.getImageData(0, 0, small.width, small.height).data;
      var spots = place(want, { w: w, h: h, crowded: o.crowded || 'bend', avoid: [[0, 0, w, 70 * u], [0, h - 76 * u, 660 * u, 76 * u], [820 * u, 360 * u, 140 * u, 240 * u]], busy: function (x, y) { return land[(Math.floor(y / 8) * small.width + Math.floor(x / 8)) * 4 + 3] > 99 ? 1 : 0; } });
      spots.forEach(function (q, k) { if (q.shown) marks.push({ x: q.x, y: q.y, w: q.w, h: q.h, parts: q.parts || [q.line], c: [want[k].x, want[k].y], left: q.x + q.w / 2 < want[k].x, name: want[k].name, more: want[k].more }); });
      if (marks.length) markNote = 'Named: the biggest rises and falls' + (floor > 0 ? ' among the larger places' : '') + '.';
    })();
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
    /* A picture shrunk to fit a target size: the title, the date and the key are drawn larger in bands of their own, the map sits between them,
     * and what could not be read anyway (place names, source line, timeline dates) is left off. */
    var inked = null;   /* the box the map really covers on the w x h picture, found once */
    function mapBox() {
      if (inked) return inked;
      var c = document.createElement('canvas'), W = c.width = Math.ceil(w / 4), H = c.height = Math.ceil(h / 4), x = c.getContext('2d', { willReadFrequently: true });
      x.scale(1 / 4, 1 / 4); o.paths.forEach(function (p) { if (p) x.fill(p, 'evenodd'); }); x.lineWidth = 2; x.stroke(o.borders);
      var d = x.getImageData(0, 0, W, H).data, x0 = W, y0 = H, x1 = 0, y1 = 0, i, j;
      for (j = 0; j < H; j++) for (i = 0; i < W; i++) if (d[(j * W + i) * 4 + 3] > 20) { if (i < x0) x0 = i; if (i >= x1) x1 = i + 1; if (j < y0) y0 = j; if (j >= y1) y1 = j + 1; }
      return (inked = x1 > x0 ? { x: x0 * 4, y: y0 * 4, w: (x1 - x0) * 4, h: (y1 - y0) * 4 } : { x: 0, y: 0, w: w, h: h });
    }
    function drawSmall(a, b, f, note, s) {
      var u = w / 960, k = Math.min(3, 0.75 / s), bare = s < 0.2, i, t;
      var wide = function (str, size) { cx.font = 'bold ' + size + 'px system-ui, sans-serif'; return cx.measureText(str).width; };
      var line = function (str, x, y, size, color, bold, room) { cx.font = (bold ? 'bold ' : '') + size + 'px system-ui, sans-serif'; var tw = cx.measureText(str).width; if (tw > room) size *= room / tw; text(str, x, y, size, color, bold); };
      var when = f > 0 && f < 1 ? o.labels[a] + ' to ' + o.labels[b] : String(o.labels[f < 1 ? a : b]);
      var dateSize = bare ? Math.min(100 * u, 11 / s) : 17 * k * u, titleSize = bare ? 0 : 20 * k * u;
      var title = o.title + (mode === 'change' ? ' since ' + o.labels[base[a]] : '');
      /* title and date share one line when both fit (judged with the widest date, so the map does not jump between pictures) */
      var dateRoom = 0; for (i = 0; i < o.labels.length; i++) dateRoom = Math.max(dateRoom, wide(o.labels[i] + (i + 1 < o.labels.length ? ' to ' + o.labels[i + 1] : ''), dateSize));
      var one = !bare && wide(o.title + (mode === 'change' ? ' since ' + o.labels[0] : ''), titleSize * 0.8) + dateRoom + 40 * u <= w;
      var head = bare ? dateSize * 1.2 : one ? titleSize * 1.3 : titleSize * 1.2 + dateSize * 1.2;
      var foot = bare ? 22 * u : 25 * k * u + 6 * u;
      var box = mapBox(), m = Math.min((w - 12 * u) / box.w, (h - head - foot - 8 * u) / box.h);
      cx.setTransform(s, 0, 0, s, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
      cx.setTransform(s * m, 0, 0, s * m, s * ((w - box.w * m) / 2 - box.x * m), s * (head + 4 * u + (h - head - foot - 8 * u - box.h * m) / 2 - box.y * m));
      fill(a, b, f, false); cx.strokeStyle = 'rgba(60,60,60,.55)'; cx.lineWidth = 0.6 * u / m; cx.stroke(o.borders); fill(a, b, f, true);
      cx.setTransform(s, 0, 0, s, 0, 0); cx.textAlign = 'left';
      var baseY = bare ? dateSize : one ? titleSize : titleSize * 1.2 + dateSize * 0.95;
      if (!bare) line(note ? 'Counting changed' : title, 10 * u, one ? baseY : titleSize, titleSize, note ? '#a33' : '#111', true, one ? w - dateRoom - 34 * u : w - 20 * u);
      if (one) { cx.textAlign = 'right'; text(when, w - 10 * u, baseY, dateSize, '#111', true); cx.textAlign = 'left'; }
      else line(when, 10 * u, baseY, dateSize, '#111', true, w - 20 * u);
      var sw = (w - 20 * u) / colors.length, sh = bare ? 16 * u : 8 * k * u, y = h - foot + 2 * u;
      for (i = 0; i < colors.length; i++) { cx.fillStyle = hex(colors[i]); cx.fillRect(10 * u + i * sw, y, sw, sh); }
      if (!bare) {
        var keys = mode !== 'change' && o.keys, n1 = keys ? o.keys.length : br.length, ls = 13 * k * u, clear = 0;
        cx.textAlign = 'center';
        for (i = 0; i < n1; i++) {
          t = keys ? String(o.keys[i]).slice(0, 11) : mode === 'change' ? (br[i] > 0 ? '+' : '') + br[i] + '%' : short(br[i]);
          var x = 10 * u + (i + (keys ? 0.5 : 1)) * sw; cx.font = ls + 'px system-ui, sans-serif'; var tw = cx.measureText(t).width;
          if (keys) line(t, x, y + sh + ls, ls, '#111', false, sw - 4 * u);
          else if (x - tw / 2 > clear) { text(t, x, y + sh + ls, ls, '#111'); clear = x + tw / 2 + 6 * u; }
        }
        cx.textAlign = 'left';
      }
      cx.fillStyle = '#2070b4'; cx.fillRect(0, 0, w * (a + (b - a) * f) / Math.max(1, o.labels.length - 1), 4 * u);
    }
    function draw(a, b, f, note) {
      var u = w / 960;
      if (cv.width / w < 0.55) return drawSmall(a, b, f, note, cv.width / w);
      cx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
      fill(a, b, f, false);
      cx.strokeStyle = 'rgba(60,60,60,.55)'; cx.lineWidth = 0.6 * u; cx.stroke(o.borders);
      fill(a, b, f, true);
      (o.tags || []).forEach(function (t) { cx.textAlign = 'center'; text(t[0], t[1] * u, t[2] * u, 10 * u, '#555'); cx.textAlign = 'left'; });
      text(o.title + (mode === 'change' ? ' since ' + o.labels[base[a]] : ''), 20 * u, 30 * u, 20 * u, '#111', true);
      if (o.showNames !== false) {
        cx.lineWidth = 1.2 * u;
        marks.forEach(function (q) { cx.strokeStyle = '#111'; q.parts.forEach(function (l) { cx.beginPath(); l.forEach(function (p, i) { if (i) cx.lineTo(p[0], p[1]); else cx.moveTo(p[0], p[1]); }); cx.stroke(); }); cx.fillStyle = '#111'; cx.beginPath(); cx.arc(q.c[0], q.c[1], 2.4 * u, 0, 7); cx.fill(); });
        marks.forEach(function (q) { var t = q.name + (a === b && a === o.values.length - 1 ? ' ' + q.more : ''); cx.font = 'bold ' + 15 * u + 'px system-ui, sans-serif'; var tw = cx.measureText(t).width + 8 * u, x = q.left ? q.x + q.w - tw : q.x; cx.fillStyle = 'rgba(255,255,255,.92)'; cx.fillRect(x, q.y, tw, q.h); text(t, x + 4 * u, q.y + q.h - 5 * u, 15 * u, '#111', true); });
        if (markNote && !note) text(markNote, 20 * u, h - 60 * u, 11 * u, '#555');
      }
      text(o.labels.length > 1 ? o.labels[0] + ' to ' + o.labels[o.labels.length - 1] : String(o.labels[0]), 20 * u, 54 * u, 16 * u, '#333');   /* one steady heading; the marker on the timeline says where the film is */
      if (note) text(note, 20 * u, h - 60 * u, 12 * u, '#a33');
      if (o.foot && o.foot[a]) text(o.foot[a], 20 * u, h - 74 * u, 11 * u, '#555');
      var x = 20 * u, y = h - 34 * u, sw = 62 * u;
      for (var i = 0; i < colors.length; i++) { cx.fillStyle = hex(colors[i]); cx.fillRect(x + i * sw, y - 16 * u, sw, 12 * u); cx.strokeStyle = '#999'; cx.strokeRect(x + i * sw, y - 16 * u, sw, 12 * u); }
      if (mode !== 'change' && o.keys) { for (i = 0; i < o.keys.length; i++) { cx.textAlign = 'center'; text(String(o.keys[i]).slice(0, 11), x + (i + 0.5) * sw, y + 9 * u, 10 * u); cx.textAlign = 'left'; } }
      else for (i = 0; i < br.length; i++) { var t = mode === 'change' ? (br[i] > 0 ? '+' : '') + br[i] + '%' : short(br[i]); cx.textAlign = 'center'; text(t, x + (i + 1) * sw, y + 9 * u, 11 * u); cx.textAlign = 'left'; }
      cx.fillStyle = BLANK; cx.fillRect(x + colors.length * sw + 14 * u, y - 16 * u, 14 * u, 12 * u); text('No data', x + colors.length * sw + 34 * u, y - 6 * u, 11 * u);
      text(o.source, 20 * u, h - 8 * u, 10 * u, '#666');
      /* progress bar: one tick per real snapshot */
      var px = w - 330 * u, pw = 290 * u, last = Math.max(1, o.labels.length - 1);
      cx.fillStyle = '#d5d9de'; cx.fillRect(px, 24 * u, pw, 4 * u); cx.fillStyle = '#2070b4'; cx.fillRect(px, 24 * u, pw * (a + (b - a) * f) / last, 4 * u);
      var clear = -1e9, room, tx, tw, n1 = o.labels.length; cx.font = 14 * u + 'px system-ui, sans-serif'; var endAt = px + pw + 14 * u - cx.measureText(String(o.labels[n1 - 1])).width;
      for (i = 0; i < n1; i++) { cx.fillStyle = '#555'; cx.fillRect(px + pw * i / last - u, 21 * u, 2 * u, 10 * u); tw = cx.measureText(String(o.labels[i])).width; tx = i === n1 - 1 ? endAt : Math.max(px - 14 * u, px + pw * i / last - tw / 2); if (tx < clear || i < n1 - 1 && tx + tw + 8 * u > endAt) continue; clear = tx + tw + 8 * u; text(String(o.labels[i]), tx, 50 * u, 14 * u, '#333'); cx.font = 14 * u + 'px system-ui, sans-serif'; }
      cx.beginPath(); cx.arc(px + pw * (a + (b - a) * f) / last, 26 * u, 7 * u, 0, 7); cx.fillStyle = '#2070b4'; cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 2 * u; cx.stroke();
    }
    /** The film as a list of pictures: [a, b, f, ms, note] */
    function plan(p) {
      var fps = p.fps || 25, hold = p.hold || 800, move = p.move || 600, out = [], K = o.values.length, steps = p.smooth === false ? 0 : Math.max(0, Math.round(move / 1000 * fps) - 1);
      for (var i = 0; i < K; i++) {
        var why = i && o.noBlend && o.noBlend[i];
        var warn = why ? (mode === 'change' ? 'Change now counts from ' + o.labels[i] + ', not ' + o.labels[base[i - 1]] + ': ' + why.replace(/^[^:]*: /, '') + '.' : why) : '';
        out.push([i, i, 0, i === K - 1 ? hold * 2.5 : why ? hold * 2 : !steps || !i || o.noBlend && o.noBlend[i + 1] ? hold : 1000 / fps, warn]);   /* a fading film stands still only at its ends and where the counting changed */
        if (i < K - 1 && !(o.noBlend && o.noBlend[i + 1])) for (var s = 1; s <= steps; s++) out.push([i, i + 1, s / (steps + 1), 1000 / fps, '']);
      }
      return out;
    }
    /* a target file size draws the same map at other sizes: everything is laid out on w x h and scaled to the canvas */
    function fitted(p, film, lib, extra) {
      var o2 = { target: p.target, width: w, height: h, frames: film.length, delay: function (i) { return film[i][3]; },
        draw: function (i, W, H) { if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } var f = film[i]; draw(f[0], f[1], f[2], f[4]); return cx.getImageData(0, 0, W, H).data; } };
      for (var k in extra) o2[k] = extra[k];
      return lib.fit(o2).then(function (r) { cv.width = w; cv.height = h; return r; }, function (e) { cv.width = w; cv.height = h; throw e; });
    }
    var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
    async function gif(p, progress) {
      var film = plan(p), keys = [];
      if (p.target) { var r = await fitted(p, film, root.GifWriter, { loop: true, onProgress: progress && function (t) { progress(t); } }); var b = new Blob([r.bytes], { type: 'image/gif' }); b.note = r.note; return b; }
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
      var film = plan(p);
      if (p.target) { var r = await fitted(p, film, root.ClipWriter, { format: format, fps: p.fps || 12, onProgress: progress && function (t) { progress(t); } }); var b = new Blob([r.bytes], { type: 'video/' + format }); b.note = r.note; return b; }
      var wr = root.ClipWriter.createWriter({ w: w, h: h, fps: p.fps || 25, format: format, bitsPerPixel: 0.15 });
      try {
        for (var i = 0; i < film.length; i++) {
          var f = film[i]; draw(f[0], f[1], f[2], f[4]); await wr.add(cx.getImageData(0, 0, w, h).data.buffer, f[3]);
          if (i % 4 === 0 && progress) { progress(i / film.length); await tick(); }
        }
        return new Blob([await wr.finish()], { type: 'video/' + format });
      } catch (e) { wr.cancel(); throw e; }
    }
    return { canvas: cv, marks: marks, names: function (on) { o.showNames = on; }, draw: draw, plan: plan, gif: gif, video: video,
      formats: function (fps) { return root.ClipWriter.support(w, h, fps || 25); } };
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
