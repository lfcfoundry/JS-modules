/* Copyright (c) 2026 LFC Foundry. MIT License.
 * change-film 1.0.0: the "change over time" animation template. Draws the places a person selected, colored by change since the first date
 * (or by value), names the biggest movers with lines (calm-labels), and saves GIF or video (gif-writer, clip-writer).
 * Honesty: figures are printed only for real dates (the last picture); colors between dates are a fade and are never read as numbers;
 * a place with a blank at either date shows as No data. */
(function (root) {
  'use strict';
  var PAL = { 'teal-brown': [['#d8a35a', '#8c510a', '#5f3705'], ['#bfe3df', '#6cbcb2', '#21877d', '#014f47']],
    'blue-red': [['#f4b09a', '#d6604d', '#9e1b2b'], ['#d1e5f0', '#92c5de', '#4393c3', '#14508c']],
    'purple-green': [['#c2a5cf', '#8e5fa3', '#5a2275'], ['#d9f0d3', '#a6dba0', '#4dac57', '#14682f']] };
  var FLAT = '#eeeeee', BLANK = '#c9c9c9', W = 960, H = 720;
  var DEFAULTS = { shape: 'wide', unit: ['counties', 'county'], title: 'Change over time', subtitle: '', source: '', mode: 'percent', steps: null, palette: 'teal-brown', up: 5, down: 2, minSize: null, also: [], crowded: 'bend', secondsPerDate: 0.6 };

  function nice(x) { var p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p; return +((m < 1.5 ? 1 : m < 2.5 ? 2 : m < 4 ? 3 : m < 7.5 ? 5 : 10) * p).toPrecision(1); }
  function quantile(a, q) { return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0; }
  function num(v) { var a = Math.abs(v); return a >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(v / 1e3) + 'k' : String(+v.toFixed(a >= 100 ? 0 : 1)); }

  /** o: { paths: [Path2D per place, map coordinates], boxes: [[x0,y0,x1,y1]], names: [], ids: [], select: [place index], labels: [date], values: [Float64Array per date, per place], settings }
   *  The dates given are the dates played (first to last). */
  function create(o) {
    var tall = !!o.settings && o.settings.shape === 'tall', W = tall ? 720 : 960, H = tall ? 1280 : 720;   /* tall fills an upright phone */
    var nameSize = tall ? 30 : 17, boxH = tall ? 40 : 23;
    var s = Object.assign({}, DEFAULTS, o.settings), sel = o.select.filter(function (i) { return o.paths[i] && o.boxes[i]; }), last = o.labels.length - 1;
    if (!sel.length) throw new Error('no places are selected');
    if (last < 1) throw new Error('pick at least two dates');
    var percent = s.mode === 'percent', first = o.values[0], end = o.values[last];
    var shown = o.values.map(function (col) { return percent ? function (i) { return first[i] > 0 ? (col[i] - first[i]) / first[i] * 100 : NaN; } : function (i) { return col[i]; }; });
    function change(i) { return percent ? shown[last](i) : end[i] - first[i]; }
    var have = sel.filter(function (i) { return change(i) === change(i); });
    if (!have.length) throw new Error('the selected places have no figures at both ' + o.labels[0] + ' and ' + o.labels[last]);

    /* color steps: the person's own, or picked from how far the selected places moved */
    var br = s.steps && s.steps.length ? s.steps.slice().sort(function (a, b) { return a - b; }) : null;
    if (!br && percent) {
      var mags = have.map(function (i) { return Math.abs(change(i)); }).sort(function (a, b) { return a - b; });
      var t = [quantile(mags, 0.3), quantile(mags, 0.65), quantile(mags, 0.9)].map(function (v) { return nice(v || 1); });
      if (t[1] <= t[0]) t[1] = nice(t[0] * 2.2); if (t[2] <= t[1]) t[2] = nice(t[1] * 2.2);
      br = have.length < 8 ? [-30, -10, -3, 3, 10, 30] : [-t[2], -t[1], -t[0], t[0], t[1], t[2]];
    }
    if (!br) { var all = []; o.values.forEach(function (col) { sel.forEach(function (i) { if (col[i] === col[i]) all.push(col[i]); }); }); all.sort(function (a, b) { return a - b; }); br = [0.2, 0.4, 0.6, 0.8].map(function (q) { return quantile(all, q); }).filter(function (v, k, a) { return !k || v > a[k - 1]; }); }
    var colors, keys, pal = PAL[s.palette] || PAL['teal-brown'];
    if (percent) {
      var neg = br.filter(function (v) { return v < 0; }), pos = br.filter(function (v) { return v > 0; });
      if (!neg.length || !pos.length || neg.length > 3 || pos.length > 4) throw new Error('color steps need 1 to 3 numbers below zero and 1 to 4 above, like -10,-3,3,10,20,30');
      colors = pal[0].slice(0, neg.length).reverse().concat([FLAT], pal[1].slice(0, pos.length));
      var f = function (v) { return Math.abs(v) + '%'; };
      keys = ['lost ' + f(neg[0]) + ' or more'];
      for (var k = 1; k < neg.length; k++) keys.push('lost ' + Math.abs(neg[k]) + ' to ' + f(neg[k - 1]));
      keys.push(-neg[neg.length - 1] === pos[0] ? 'within ' + f(pos[0]) : 'little change');
      for (k = 1; k < pos.length; k++) keys.push('gained ' + pos[k - 1] + ' to ' + f(pos[k]));
      keys.push('gained ' + f(pos[pos.length - 1]) + ' or more');
    } else {
      colors = ['#f7fbff', '#d6e6f4', '#abd0e6', '#73b2d8', '#4292c6', '#2070b4', '#08468b'].slice(0, br.length + 1);
      keys = colors.map(function (_, k) { return !k ? 'under ' + num(br[0]) : k === br.length ? num(br[k - 1]) + ' or more' : num(br[k - 1]) + ' to ' + num(br[k]); });
    }
    var rgb = colors.map(function (h) { return [1, 3, 5].map(function (j) { return parseInt(h.slice(j, j + 2), 16); }); });
    function bin(v) { if (v !== v) return -1; var i = 0; while (i < br.length && v >= br[i]) i++; return i; }
    var idx = shown.map(function (get) { var a = []; sel.forEach(function (i) { a.push(bin(get(i))); }); return a; });

    /* fit the selection into the space beside the key */
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    sel.forEach(function (i) { var b = o.boxes[i]; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); });
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    function font(size, bold) { cx.font = (bold ? 'bold ' : '') + size + 'px system-ui, sans-serif'; }
    function T(t, x, y, size, color, bold) { font(size, bold); cx.fillStyle = color || '#111'; cx.fillText(t, x, y); }
    function wrap(t, size, bold, width, max) { font(size, bold); var out = [], line = ''; String(t).split(/\s+/).forEach(function (w) { var n = line ? line + ' ' + w : w; if (line && cx.measureText(n).width > width) { out.push(line); line = w; } else line = n; }); if (line) out.push(line); return out.slice(0, max); }

    var head = tall ? { x: 32, width: 656, title: 54, step: 58, first: 76, sub: 28, subStep: 36, dates: 44 } : { x: 24, width: 215, title: 34, step: 36, first: 48, sub: 17, subStep: 22, dates: 28 };
    var title = wrap(s.title, head.title, true, head.width, tall ? 2 : 3), sub = wrap(s.subtitle, head.sub, false, head.width, tall ? 2 : 3);
    var ySub = head.first + (title.length - 1) * head.step + (tall ? 46 : 28);
    var yDates = ySub + sub.length * head.subStep + (tall ? 44 : 36), yLine = yDates + 20, yKey = yLine + 24;

    var rows2 = Math.ceil((colors.length + 1) / 2), keyTop = H - 112 - rows2 * 44;
    var area = tall ? [20, yLine + 40, W - 40, keyTop - yLine - 60] : [250, 40, 670, 600];
    var z = Math.min(area[2] / (x1 - x0), area[3] / (y1 - y0)), ox = area[0] + (area[2] - (x1 - x0) * z) / 2 - x0 * z, oy = area[1] + (area[3] - (y1 - y0) * z) / 2 - y0 * z;
    var path = sel.map(function (i) { var p = new Path2D(); p.addPath(o.paths[i], new DOMMatrix([z, 0, 0, z, ox, oy])); return p; });
    var pale = (o.context || []).map(function (q) { var p = new Path2D(); p.addPath(q, new DOMMatrix([z, 0, 0, z, ox, oy])); return p; });
    var at = sel.map(function (i) { var b = o.boxes[i]; return [(b[0] + b[2]) / 2 * z + ox, (b[1] + b[3]) / 2 * z + oy]; });

    /* who gets named: biggest risers and fallers among places big enough, plus any the person asked for */
    var base = have.map(function (i) { return Math.abs(first[i]); }).sort(function (a, b) { return a - b; });
    var minSize = s.minSize !== null && s.minSize !== '' ? +s.minSize : percent ? +(quantile(base, 0.5) || 0).toPrecision(1) : 0;
    var big = have.filter(function (i) { return Math.abs(first[i]) >= minSize; }).sort(function (a, b) { return change(b) - change(a); });
    /* a wide, low map is small on a tall screen, so it gets at most three names each way */
    var low = tall && (x1 - x0) > 1.3 * (y1 - y0), up = low ? Math.min(3, s.up) : s.up, down = low ? Math.min(3, s.down) : s.down;
    var rise = percent ? Math.min.apply(null, br.filter(function (v) { return v > 0; })) : 0, fall = percent ? Math.max.apply(null, br.filter(function (v) { return v < 0; })) : 0;   /* a place inside the 'little change' color is not a mover */
    var named = big.filter(function (i) { return change(i) > 0 && change(i) >= rise; }).slice(0, up);
    var small = have.filter(function (i) { return Math.abs(first[i]) >= minSize / 10; }).sort(function (a, b) { return change(a) - change(b); });
    small.filter(function (i) { return change(i) < 0 && change(i) <= fall; }).slice(0, down).forEach(function (i) { if (named.indexOf(i) < 0) named.push(i); });
    (s.also || []).forEach(function (i) { if (sel.indexOf(i) >= 0 && named.indexOf(i) < 0) named.push(i); });
    named = named.slice(0, 25);
    function figure(i) { var c = change(i); return c !== c ? 'no data' : (c > 0 ? '+' : '') + (percent ? (Math.abs(c) < 3 ? +c.toFixed(1) : Math.round(c)) + '%' : num(c)); }

    var mask = null;
    function inMap(x, y) {
      if (!mask) { var m = document.createElement('canvas'); m.width = W / 8; m.height = H / 8; var g = m.getContext('2d', { willReadFrequently: true }); g.scale(1 / 8, 1 / 8); path.forEach(function (p) { g.fill(p, 'evenodd'); }); mask = g.getImageData(0, 0, W / 8, H / 8).data; }
      return mask[((y >> 3) * (W / 8) + (x >> 3)) * 4 + 3] > 90 ? 1 : 0;
    }
    /* which named place lies at a point, so a line can keep off other named places */
    function areaOf(x, y) { for (var r = 0; r < named.length; r++) { var b = o.boxes[named[r]]; if (x >= b[0] * z + ox && x <= b[2] * z + ox && y >= b[1] * z + oy && y <= b[3] * z + oy && cx.isPointInPath(path[sel.indexOf(named[r])], x, y, 'evenodd')) return r; } return -1; }
    font(nameSize, true);
    var items = named.map(function (i, r) { var p = at[sel.indexOf(i)], n = o.names[i]; return { x: p[0], y: p[1], w: Math.ceil(cx.measureText(n + ' ' + figure(i)).width) + 6, fixed: Math.ceil(cx.measureText(n).width) + 6, h: boxH, p: 100 - r }; });
    var noteY = tall ? H - 82 : 660;
    var keep = tall ? [[0, 0, W, yLine + 26], [0, keyTop - 8, W, H - keyTop + 8]] : [[0, 0, 232, yLine + 12], [0, yKey - 6, 232, colors.length * 26 + 40], [0, noteY - 14, 420, 74]];
    var spots = items.length ? root.CalmLabels.place(items, { areaOf: areaOf, w: W, h: H, avoid: keep, busy: inMap, crowded: s.crowded }) : [];
    var drop = +(minSize / 10).toPrecision(1), full = function (v) { return Math.round(v).toLocaleString('en-US'); };
    var note = !named.length ? '' : minSize <= 0 ? 'Named: the biggest ' + (percent ? 'percent ' : '') + 'changes.' :
      s.people ? 'Named: the biggest gains among ' + s.unit[0] + ' of ' + full(minSize) + ' or more people, and the biggest drops among ' + s.unit[0] + ' of ' + full(drop) + ' or more.' :
      'Named: the biggest gains among ' + s.unit[0] + ' starting at ' + full(minSize) + ' or more, and the biggest drops among those starting at ' + full(drop) + ' or more.';

    /* the same calls as map-movie.js: plan(opts) gives [from, to, part, ms, note]; draw(from, to, part) */
    function plan(p) {
      p = p || {};
      var fps = p.fps || 25, ms = Math.round(1000 / fps), steps = p.smooth === false ? 1 : Math.max(2, Math.round(s.secondsPerDate * fps)), film = [[0, 0, 0, 800, '']];
      for (var d = 1; d <= last; d++) { for (var q = 1; q < steps; q++) film.push([d - 1, d, q / steps, ms, '']); film.push([d, d, 0, d === last ? 4000 : p.smooth === false ? s.secondsPerDate * 1000 : ms, '']); }
      return film;
    }

    function draw(a, b, f) {
      var pos = (a + (b - a) * f) / last, done = pos === 1;
      cx.setTransform(1, 0, 0, 1, 0, 0); cx.textAlign = 'left'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
      cx.strokeStyle = 'rgba(60,60,60,.45)'; cx.lineWidth = sel.length > 1500 ? 0.3 : 0.7;
      if (pale.length) { cx.save(); cx.beginPath(); cx.rect(tall ? 0 : 236, tall ? yLine + 26 : 0, tall ? W : W - 236, tall ? keyTop - yLine - 34 : 645); cx.clip(); cx.fillStyle = '#fafafa'; cx.strokeStyle = '#d0d0d0'; pale.forEach(function (p) { cx.fill(p, 'evenodd'); cx.stroke(p); }); cx.restore(); cx.strokeStyle = 'rgba(60,60,60,.45)'; }
      for (var i = 0; i < sel.length; i++) {
        var x = idx[a][i], y = idx[b][i], c;
        if (x < 0 || y < 0) { var k = f < 0.5 ? x : y; c = k < 0 ? BLANK : colors[k]; }
        else c = 'rgb(' + rgb[x].map(function (v, j) { return Math.round(v + (rgb[y][j] - v) * f); }) + ')';
        cx.fillStyle = c; cx.fill(path[i], 'evenodd'); cx.stroke(path[i]);
      }
      title.forEach(function (t, k) { T(t, head.x, head.first + k * head.step, head.title, '#111', true); });
      sub.forEach(function (t, k) { T(t, head.x, ySub + k * head.subStep, head.sub); });
      var span = o.labels[0] + ' to ' + o.labels[last], size = head.dates; font(size, true); while (size > 14 && cx.measureText(span).width > (tall ? 656 : 200)) font(--size, true);
      T(span, head.x, yDates, size, '#111', true);
      var px = head.x + 4, pw = tall ? 640 : 184; cx.fillStyle = '#ddd'; cx.fillRect(px, yLine, pw, 4); cx.fillStyle = '#21877d'; cx.fillRect(px, yLine, pw * pos, 4);
      cx.fillStyle = '#888'; for (i = 0; i <= last; i++) cx.fillRect(px + pw * i / last - 1, yLine - 3, 2, 10);
      cx.beginPath(); cx.arc(px + pw * pos, yLine + 2, 6, 0, 7); cx.fillStyle = '#014f47'; cx.fill();
      if (tall) {   /* two columns under the map, losses on the left */
        var list = colors.map(function (c, k) { return [c, keys[k]]; }); if (idx.some(function (r) { return r.indexOf(-1) >= 0; })) list.push([BLANK, 'no data']);
        list.forEach(function (e, k) { var kx = 32 + Math.floor(k / rows2) * 340, ky = keyTop + 30 + (k % rows2) * 44; cx.fillStyle = e[0]; cx.fillRect(kx, ky - 24, 34, 30); cx.strokeStyle = '#999'; cx.lineWidth = 1; cx.strokeRect(kx, ky - 24, 34, 30); T(e[1], kx + 46, ky, 26); });
      } else {
      for (i = 0; i < colors.length; i++) { var ky = yKey + 14 + (colors.length - 1 - i) * 26; cx.fillStyle = colors[i]; cx.fillRect(24, ky - 14, 22, 18); cx.strokeStyle = '#999'; cx.lineWidth = 0.7; cx.strokeRect(24, ky - 14, 22, 18); T(keys[i], 54, ky, 15); }
      var nd = yKey + 14 + colors.length * 26; if (idx.some(function (r) { return r.indexOf(-1) >= 0; })) { cx.fillStyle = BLANK; cx.fillRect(24, nd - 14, 22, 18); T('no data', 54, nd, 15); }
      }
      wrap(note, tall ? 18 : 12, false, tall ? 656 : 390, 2).forEach(function (t, k) { T(t, head.x, noteY + k * (tall ? 24 : 17), tall ? 18 : 12, '#555'); });
      if (s.source) T(wrap(s.source, tall ? 18 : 12, false, tall ? 656 : 900, 1)[0], head.x, H - (tall ? 16 : 12), tall ? 18 : 12, '#666');
      spots.forEach(function (L, r) {
        if (!L.shown) return;
        [['rgba(255,255,255,.85)', 3.4], ['#111', 1.2]].forEach(function (w) { cx.strokeStyle = w[0]; cx.lineWidth = w[1]; cx.lineJoin = 'round'; L.parts.forEach(function (part) { cx.beginPath(); part.forEach(function (v, k) { if (k) cx.lineTo(v[0], v[1]); else cx.moveTo(v[0], v[1]); }); cx.stroke(); }); });
        cx.fillStyle = '#111'; cx.beginPath(); cx.arc(items[r].x, items[r].y, 2.5, 0, 7); cx.fill();
      });
      spots.forEach(function (L, r) {
        if (!L.shown) return; var t = o.names[named[r]] + (done ? ' ' + figure(named[r]) : ''); font(nameSize, true);
        cx.fillStyle = '#fff'; cx.fillRect(L.x, L.y, cx.measureText(t).width + 6, boxH); T(t, L.x + 3, L.y + (tall ? 30 : 17), nameSize, '#111', true);
      });
    }
    function data(x) { draw(x[0], x[1], x[2]); return cx.getImageData(0, 0, W, H).data; }
    function scaled(x, w, h) { draw(x[0], x[1], x[2]); var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; }
    var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
    function noted(bytes, type, note) { var blob = new Blob([bytes], { type: type }); blob.note = note || ''; return blob; }
    function fitting(writer, film, extra, say) {
      return writer.fit(Object.assign({ width: W, height: H, frames: film.length, delay: function (i) { return film[i][3]; }, draw: function (i, w, h) { return scaled(film[i], w, h); }, onProgress: say }, extra));
    }
    async function gif(p, say) {
      var film = plan(p);
      if (p && p.target) { if (!root.GifWriter.fit) throw new Error('this build cannot aim for a file size'); var r = await fitting(root.GifWriter, film, { target: p.target, loop: true }, say); return noted(r.bytes, 'image/gif', r.note); }
      var keysF = [0, 0.33, 0.66, 1].map(function (q) { return data(film[Math.round(q * (film.length - 1))]); });
      var enc = root.GifWriter.createEncoder(W, H, root.GifWriter.makePalette(keysF, 255), { loop: true });
      for (var i = 0; i < film.length; i++) { enc.add(data(film[i]), film[i][3]); if (i % 4 === 0) { if (say) say(i / film.length); await tick(); } }
      return noted(enc.finish(), 'image/gif');
    }
    async function video(p, format, say) {
      var film = plan(p), fps = (p && p.fps) || 25;
      if (p && p.target) { if (!root.ClipWriter.fit) throw new Error('this build cannot aim for a file size'); var r = await fitting(root.ClipWriter, film, { target: p.target, format: format, fps: fps }, say); if (!r.bytes) throw new Error(r.note); return noted(r.bytes, 'video/' + format, r.note); }
      var wr = root.ClipWriter.createWriter({ w: W, h: H, fps: fps, format: format, bitsPerPixel: 0.15 });
      try {
        for (var i = 0; i < film.length; i++) { await wr.add(data(film[i]).buffer, film[i][3]); if (i % 4 === 0) { if (say) say(i / film.length); await tick(); } }
        return noted(await wr.finish(), 'video/' + format);
      } catch (e) { wr.cancel(); throw e; }
    }
    draw(0, 0, 0);
    return { canvas: cv, draw: draw, plan: plan, gif: gif, video: video, named: named.map(function (i) { return [o.names[i], figure(i)]; }), steps: br,
      hidden: spots.filter(function (L) { return !L.shown; }).length, crossings: spots.crossings || 0, formats: function () { return root.ClipWriter.support(W, H, 25); } };
  }
  root.ChangeFilm = { version: '1.0.0', create: create, defaults: DEFAULTS };
})(typeof self !== 'undefined' ? self : this);
