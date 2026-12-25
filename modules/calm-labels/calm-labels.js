/*!
 * calm-labels: writes names beside dots on a canvas and keeps them steady while everything moves. One call per frame, no other parts needed.
 * Version 0.3.1 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules
 *
 * The rules, in order:
 *  1. A name is fixed to its dot and to one side of it. It never chases or changes size, so it cannot lag, shake or jump.
 *  2. Names are chosen for where the dots are going, and two names are let in together only if their boxes stay apart on the whole straight way there.
 *  3. A name that is showing stays until something is about to reach it, and starts to fold just early enough to be gone by then. A passing dot is no reason to go.
 *     On a map, an important name first tries to glide to a free side of its dot, and a new name never pushes out one that is showing.
 *  4. Names write themselves in letter by letter from left to right, a few at a time, and fold away in reverse. One that needs another's room waits until it is gone.
 * After ideas in Been, Daiches and Yap 2006 (names never blink), Gemsa, Niedermann and Noellenburg 2013 (choose along the known path) and Heer and Robertson 2007 (moves in stages).
 */
function CalmLabels(opt) {
  var O = Object.assign({ every: 100, rest: 2000, letter: 30, base: 160, longest: 720, fold: 1.7, gap: 8, pace: 45, few: 1, measure: 80, young: 900, keep: .15, slack: 4, soft: 6, early: -250, far: 2.2, lean: 16, rush: 2.2, sides: [0, 1, 2, 3], lead: 0, slide: 320, look: null, glide: 0, first: 0, settle: 1200, faint: .16 }, opt);
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', PAD = 4, CELL = 48, live = new Map(), pace = new Map(), art = new Map(), sizes = new Map(), glyph = new Map(), pen = null, last = 0, tickAt = 0, still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null, tally = { born: 0, gone: 0, slid: 0, shown: 0 };
  /* "Strom Thurmond (R-SC)": the name strong, the part in brackets smaller and quieter */
  function split(text) { var m = /^(.*\S) \(([^()]{1,16})\)$/.exec(text); return m && m[1].length > 3 ? [m[1], m[2]] : [text, '']; }
  function size(q, o) { var z = q.size || (o.phone ? q.big ? 14 : 12 : q.big ? 16 : 13); return q.lk && q.lk.size ? Math.round(z * q.lk.size * 2) / 2 : z; }
  /* the page's own rules: asked once for each name, and again after look() */
  var asks = null, asked1 = new Map(), PLAIN = {};
  function dress(q) { var l = asked1.get(q.id); if (l === undefined) { try { l = asks(q.of || q); } catch (e) { console.error(e); l = PLAIN; } asked1.set(q.id, l = l === null || l === false ? null : l || PLAIN); } q.lk = l; return l; }
  function wide(t, f) { var m = glyph.get(f), x = 0, i, a, w; if (!m) glyph.set(f, m = new Map()); for (i = 0; i < t.length; i++) { a = t.charAt(i); if (/[\ud800-\udbff\u0300-\u0eff\u200d]/.test(a)) { pen.font = f; return pen.measureText(t).width; } w = m.get(a); if (w === undefined) { pen.font = f; m.set(a, w = pen.measureText(a).width); } x += w; } return x; }
  /* how wide each name is: worked out once, without drawing */
  function measure(q, o) {
    var z = size(q, o), lk = q.lk || 0, text = lk.caps ? q.text.toUpperCase() : q.text, k = (q.big ? 'b' : 'n') + z + (lk.weight || '') + (lk.italic ? 'i' : '') + '|' + text, s = sizes.get(k); if (s) return s; if (sizes.size > 6000) sizes.clear(); if (!pen) pen = document.createElement('canvas').getContext('2d');
    var two = split(text), slant = lk.italic ? 'italic ' : '', f1 = slant + (lk.weight || (q.big ? 700 : 600)) + ' ' + z + FACE, f2 = slant + '500 ' + (z - 2) + FACE, name = two[0].length > 34 ? two[0].slice(0, 33) + '\u2026' : two[0], x, at;
    x = wide(name, f1); at = x + z * .35; if (two[1]) x = at + wide(two[1], f2);   /* the widths of single letters added up: quick, and at most a hair too wide */
    s = { key: k, name: name, tail: two[1], f1: f1, f2: f2, at: at, cut: null, n: name.length + two[1].length, w: x, z: z, h: z * 1.6, time: Math.min(O.longest, O.base + O.letter * (name.length + two[1].length)) }; sizes.set(k, s); return s;
  }
  /* where each letter ends: only for names that are shown */
  function letters(m) {
    var cut = m.cut = [], c = pen, row = function (t, f, from) { c.font = f; var all = wide(t, f), k = c.measureText(t).width / (all || 1), x = 0, i; for (i = 0; i < t.length; i++) cut.push(from + (x += wide(t.charAt(i), f)) * k); };
    row(m.name, m.f1, 0); if (m.tail) row(m.tail, m.f2, m.at);
  }
  /* a name is drawn once, with its outline, into a small picture that later frames copy */
  function picture(s, o) {
    var q = s.q, m = s.m, front = s.lk && s.lk.color || o.fg; if (s.cv && s.front === front && s.ink === q.ink && s.fg === o.fg && s.bg === o.bg && s.dpr === o.dpr) return s.cv; s.ink = q.ink; s.front = front; s.fg = o.fg; s.bg = o.bg; s.dpr = o.dpr;
    var k = m.key + '|' + q.ink + '|' + front + '|' + o.fg + o.bg + o.dpr, cv = art.get(k); if (cv) return s.cv = cv; if (art.size > 900) art.clear();
    cv = document.createElement('canvas'); if (!m.cut) letters(m); cv.width = Math.ceil((m.w + 2 * PAD) * o.dpr); cv.height = Math.ceil(m.h * o.dpr); var c = cv.getContext('2d'), y = m.z * .8; c.scale(o.dpr, o.dpr); c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = o.bg; c.lineWidth = 4;
    var put = function (t, f, X, ink, a) { c.font = f; c.globalAlpha = .92; c.strokeText(t, X, y); c.globalAlpha = a; c.fillStyle = ink; c.fillText(t, X, y); };
    if (m.tail) put(m.tail, m.f2, PAD + m.at, q.ink || front, q.ink ? 1 : .7); put(m.name, m.f1, PAD, front, 1); art.set(k, cv); return s.cv = cv;
  }
  function left(x, r, w, side) { if (side > 7) return x - w / 2; if (side > 3) return side < 6 ? x + r * .7 + 2 : x - r * .7 - 2 - w; return side === 0 ? x + r + 3 : side === 1 ? x - r - 3 - w : x - w / 2; }
  function mid(y, r, z, side) { if (side > 7) return side === 8 ? y : side === 9 ? y + z * 1.5 : y - z * 1.5; if (side > 3) return side & 1 ? y + r * .5 + z * .5 : y - r * .5 - z * .5; return side === 2 ? y - r - 3 - z * .55 : side === 3 ? y + r + 3 + z * .55 : y; }
  function nudge(x, w, W, stay) { var n = stay ? 1e4 : O.lean, a = x < 2 ? Math.min(2, x + n) : 2, b = W - 2 - w > x - n ? W - 2 - w : x - n; return Math.max(a, Math.min(x, b)); }   /* a name may lean in from the edge a little */
  /* the box of a name, by its middle, now (x, y) and where it is going (X, Y) */
  function boxOf(q, m, side, W) { return { x: nudge(left(q.x, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, y: mid(q.y, q.r, m.z, side), X: nudge(left(q.gx, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, Y: mid(q.gy, q.r, m.z, side), w: m.w + 4, h: m.z * 1.2 }; }
  /* When do two boxes on their straight ways first touch? 0 is now, 1 is when both arrive, Infinity is never before `reach`. Closed form: the slab test. */
  function meet(a, b, pad, reach) {
    var lo = 0, hi = reach, k, d, v, half, t1, t2, s;
    for (k = 0; k < 2; k++) {
      d = k ? a.y - b.y : a.x - b.x; v = (k ? a.Y - b.Y : a.X - b.X) - d; half = (k ? a.h + b.h : a.w + b.w) / 2 + pad;
      if (v < 1e-6 && v > -1e-6) { if (d >= half || d <= -half) return Infinity; continue; }
      t1 = (-half - d) / v; t2 = (half - d) / v; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > lo) lo = t1; if (t2 < hi) hi = t2; if (lo >= hi) return Infinity;
    }
    return lo;
  }
  /* do two boxes overlap once both have arrived? */
  function there(a, b, pad) { return Math.abs(a.X - b.X) < (a.w + b.w) / 2 + pad && Math.abs(a.Y - b.Y) < (a.h + b.h) / 2 + pad; }
  /* a name that changes sides glides there: how much of the old place is left, 1 to 0 */
  function rest(s, now) { var u = (now - s.sat) / s.sms; return u >= 1 ? 0 : 1 - u * u * (3 - 2 * u); }
  function boxNow(q, s, o) { var b = boxOf(q, s.m, s.side, o.w), k; if (s.sms) { k = rest(s, o.now); b.x += s.ox * k; b.y += s.oy * k; } return b; }
  /* everything a box sweeps over on its way: a quick no for most pairs */
  function span(b, S) { var x = b.x + (b.X - b.x) * S, y = b.y + (b.Y - b.y) * S; b.S = S; b.l = Math.min(b.x, x) - b.w / 2; b.R = Math.max(b.x, x) + b.w / 2; b.t = Math.min(b.y, y) - b.h / 2; b.B = Math.max(b.y, y) + b.h / 2; }
  /* which boxes sweep through which part of the picture, so a new name is held against its neighbors only */
  var room = { w: 0, h: 0, far: 0, cells: [] };
  function cellsOf(b, f) { var W = room.w - 1, H = room.h - 1, x1 = Math.max(0, Math.min(W, Math.floor(b.l / 80) + 2)), x2 = Math.max(0, Math.min(W, Math.floor(b.R / 80) + 2)), y1 = Math.max(0, Math.min(H, Math.floor(b.t / 40) + 2)), y2 = Math.max(0, Math.min(H, Math.floor(b.B / 40) + 2)), i, j; for (j = y1; j <= y2; j++) for (i = x1; i <= x2; i++) if (f(j * room.w + i)) return true; return false; }
  function open(o, far) { room.w = Math.ceil(o.w / 80) + 4; room.h = Math.ceil(o.h / 40) + 4; room.far = far; var n = room.w * room.h, i; for (i = 0; i < n; i++) if (room.cells[i]) room.cells[i].length = 0; else room.cells[i] = [];  }
  function take(b, block) { b.block = block; span(b, room.far); cellsOf(b, function (c) { room.cells[c].push(b); return false; }); }
  function clash(b, far) { span(b, far); var g = O.gap; return cellsOf({ l: b.l - g, R: b.R + g, t: b.t - g, B: b.B + g }, function (c) { for (var l = room.cells[c], k = 0, u; k < l.length; k++) { u = l[k]; if (b.l < u.R + g && b.R > u.l - g && b.t < u.B + g && b.B > u.t - g && meet(b, u, u.block ? 0 : g, far) < Infinity) return true; } return false; }); }
  function clip(v) { return v > 140 ? 140 : v < -140 ? -140 : v || 0; }
  function gridOf(dots) { var g = new Map(); dots.forEach(function (e) { var x = e.length > 4 ? e[4] : e[0], y = e.length > 4 ? e[5] : e[1], k = Math.floor(x / CELL) * 4096 + Math.floor(y / CELL), l = g.get(k); if (!l) g.set(k, l = []); l.push(x, y, e[2], e[3]); }); return g; }
  function under(b, g, me, most) {   /* how many dots the name would cover where it is going */
    var x1 = b.X - b.w / 2, x2 = b.X + b.w / 2, y1 = b.Y - b.h / 2, y2 = b.Y + b.h / 2, n = 0, i, j, k, l, r;
    for (i = Math.floor((x1 - 9) / CELL); i <= Math.floor((x2 + 9) / CELL); i++) for (j = Math.floor((y1 - 9) / CELL); j <= Math.floor((y2 + 9) / CELL); j++) { l = g.get(i * 4096 + j); if (l) for (k = 0; k < l.length; k += 4) { r = l[k + 2]; if (l[k + 3] !== me && l[k] + r > x1 && l[k] - r < x2 && l[k + 1] + r > y1 && l[k + 1] - r < y2 && ++n >= most) return n; } }
    return n;
  }
  /** Draws the names, and returns true while one is still changing.
   *  items: [{ id, x, y, r (size of its dot), p (importance: 500 or more goes first, 1000 or more ignores the cap), text, ink, big,
   *            gx, gy (where the dot is going, if known; otherwise judged from how it has been moving),
   *            sides (first choice first: 0 right, 1 left, 2 above, 3 below), hold (false: fold away now), speed, busy (how many dots it may cover), stay (true: a followed name, always wholly inside the picture),
   *            wide, tall (px: the room of the area it names, for a name in the middle of an area: sides 8 middle, 9 one line lower, 10 one line higher) }],
   *         or a function that returns that list, asked only about ten times a second. Then o.at(id, q) puts the present x, y, gx and gy of a showing name in q every frame, and returns false once it is gone.
   *  o: { w, h, dpr, now (ms), phone, fg, bg, cap (how many names), dots: [[x, y, r, id, gx, gy]] or a function, keepOff: [[x1, y1, x2, y2]] such as buttons or a headline,
   *       loose (true while the camera moves: names may cross the edge of the screen),
   *       ahead (ms until the dots are where gx, gy say; 400), reach (how much farther they go on after that; 1 is not at all), few (how many new names each time; 3),
   *       land (px: a new name waits until its dot is this near to its goal), swift (true: the picture moves too fast to read, so only the most important names may come), pass (true: names may cross each other on the way, and the younger one turns faint for that moment) } */
  function draw(c, items, o) {
    var gap = o.now - last, dt = Math.min(50, Math.max(0, gap)), jump = gap > 600, asked = typeof items === 'function', moving = false, list = null, due = jump || o.now - tickAt >= O.every; last = o.now;
    if (!asked) {
      list = items; var by = new Map();
      items.forEach(function (q) {
        by.set(q.id, q); if (q.gx !== undefined) return;
        var m = pace.get(q.id); if (!m || m.at < o.now - 200) { pace.set(q.id, { x: q.x, y: q.y, vx: 0, vy: 0, at: o.now }); q.gx = q.x; q.gy = q.y; return; }
        if (dt) { var e = Math.min(1, dt / 110); m.vx += ((q.x - m.x) / dt - m.vx) * e; m.vy += ((q.y - m.y) / dt - m.vy) * e; } m.x = q.x; m.y = q.y; m.at = o.now; q.gx = q.x + clip(m.vx * 400); q.gy = q.y + clip(m.vy * 400);
      });
      live.forEach(function (s, id) { var q = by.get(id); if (q) { q.big = s.q.big; s.q = q; } if ((!q || q.hold === false) && s.want) { s.want = 0; tally.gone++; } });   /* a name keeps the size it came in with */
    } else live.forEach(function (s, id) { if (o.at(id, s.q) === false && s.want) { s.want = 0; tally.gone++; } });
    if (due) { tickAt = o.now; choose(list || items(), o, jump, asked); }
    if (o.pass) { var row = []; live.forEach(function (s) { if (s.a) { var b = boxNow(s.q, s, o); row.push([s, b.x, b.y, b.w / 2, b.h / 2]); } });
      row.forEach(function (a, i) { var hit = false, j, b, s = a[0], to; for (j = 0; j < i && !hit; j++) { b = row[j]; hit = Math.abs(a[1] - b[1]) < a[3] + b[3] - 4 && Math.abs(a[2] - b[2]) < a[4] + b[4] - 3; } to = hit ? O.faint : 1; if (s.dim !== to) { s.dim += Math.max(-dt / 90, Math.min(dt / 160, to - s.dim)); moving = true; } }); }
    live.forEach(function (s, id) {
      var q = s.q, m = s.m, n = m.n; if (s.want) { if (o.now >= s.at) s.a = Math.min(1, s.a + dt / m.time); } else s.a = Math.max(0, s.a - (s.rate || O.fold) * dt / m.time);
      if (s.a !== s.want) moving = true; if (!s.want && !s.a) { if (s.rest > o.now) { moving = true; return; } live.delete(id); if (q.stay) { moving = true; tickAt = -1e9; } return; } if (!s.a) return;
      var a = picture(s, o), k = o.dpr, g = s.sms ? rest(s, o.now) : 0, x = nudge(left(q.x, q.r, m.w, s.side), m.w, o.w, q.stay) - PAD + s.ox * g, ym = mid(q.y, q.r, m.z, s.side) + s.oy * g, y = ym - m.h / 2, W = a.width, H = a.height; if (Math.abs(q.x - s.px) + Math.abs(q.y - s.py) < .02) { x = Math.round(x * k) / k; y = Math.round(y * k) / k; } s.px = q.x; s.py = q.y; if (s.sms) { moving = true; if (!g) s.sms = s.ox = s.oy = 0; }
      if (s.a >= 1) { c.globalAlpha = s.dim; c.drawImage(a, x, y, W / k, H / k); return; }
      if (still && still.matches) { c.globalAlpha = s.a * s.dim; c.drawImage(a, x, y, W / k, H / k); return; }   /* less motion asked for: only fade */
      /* each letter fades up over the time of five letters while it slides the last few pixels into place */
      var head = s.a * (n + 5), full = Math.max(0, Math.floor(head - 5)), from = function (j) { return j <= 0 ? 0 : (PAD + m.cut[Math.min(n, j) - 1]) * k; };
      if (full) { var wide = full >= n ? W : from(full); c.globalAlpha = s.dim; c.drawImage(a, 0, 0, wide, H, x, y, wide / k, H / k); }
      for (var j = full; j < n && j < head; j++) { var u = Math.min(1, (head - j) / 5), x0 = from(j), x1 = j === n - 1 ? W : from(j + 1); if (x1 <= x0) continue; c.globalAlpha = u * u * (3 - 2 * u) * s.dim; c.drawImage(a, x0, 0, x1 - x0, H, x + x0 / k - 5 * (1 - u), y, (x1 - x0) / k, H / k); }
    });
    c.globalAlpha = 1; return moving;
  }
  if (O.look) { asks = O.look; }
  function choose(list, o, jump, asked) {
    var now = o.now, ahead = o.ahead || 400, reach = o.reach || 2.5, blocks = (o.keepOff || []).map(function (b) { var x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return { x: x, y: y, X: x, Y: y, w: b[2] - b[0], h: b[3] - b[1] }; }), used = blocks.slice(), dots = null, made = [], on = 0, ready = 0, fresh = O.measure, order = [];
    if (asked) { var has = new Set(list.map(function (q) { return q.id; })); live.forEach(function (s, id) { if (s.want && !has.has(id)) list.push(s.q); }); }   /* a showing name is judged even when the list leaves it out */
    list.forEach(function (q) { q.top = 0; var s = live.get(q.id); if (asked && s) { q.big = s.q.big; s.q = q; } q.lk = undefined; if (asks) { if (dress(q) === null) { if (s && s.want) { s.want = 0; s.rest = 0; tally.gone++; } return; } } if (s && s.want && s.lk !== q.lk) { s.lk = q.lk; s.m = measure(q, o); s.cv = null; } if (q.hold === false) return; if (q.gx === undefined) { q.gx = q.x; q.gy = q.y; } q.f = O.first && s && s.want && q.p < 500 ? 500 + q.p : q.p + (s && s.want ? 6 + q.p * O.keep + (now - s.born < O.young ? 300 : 0) : 0); order.push(q); });
    if (O.lead) order.slice().sort(function (a, b) { return b.p - a.p; }).filter(function (q) { return q.x > 0 && q.x < o.w && q.y > 0 && q.y < o.h; }).slice(0, O.lead).forEach(function (q) { q.f += O.first === 2 ? 900 : 400; q.top = 1; });   /* the most important ones in view get their room first */
    order.sort(function (a, b) { return b.f - a.f; });
    var tops = order.filter(function (q) { return q.p >= 1000; }), over = function (b, id) { var n = 0; tops.forEach(function (t) { if (t.id !== id && t.gx + t.r > b.X - b.w / 2 && t.gx - t.r < b.X + b.w / 2 && t.gy + t.r > b.Y - b.h / 2 && t.gy - t.r < b.Y + b.h / 2) n++; }); return n; };   /* picked dots and their matches are never hidden under a name */
    for (var i = 0; i < order.length; i++) {
      var q = order[i], s = live.get(q.id), top = q.p >= 1000, b, k, t; 
      if (s && s.want) {   /* on screen: it stays put, and folds only when something is about to reach it */
        b = boxNow(q, s, o); var near = Infinity, bad = !o.loose && (b.x - b.w / 2 < -14 || b.x + b.w / 2 > o.w + 14 || b.y - b.h / 2 < -4 || b.y + b.h / 2 > o.h + 4) || on >= o.cap && !top, moved = tops.length && over(b, q.id) > (s.over || 0); if (moved || q.wide && s.m.w > q.wide * 1.08) bad = true;
        for (k = 0; k < used.length; k++) { if (o.pass && k >= blocks.length && !there(b, used[k], -O.slack)) continue; t = k < blocks.length ? Math.max(0, meet(b, used[k], 2, reach) - 120 / ahead) : meet(b, used[k], -(now - s.born < 1000 ? O.soft : O.slack), reach); if (t < near) near = t; }
        var soon = near * ahead < s.a * s.m.time / O.fold + O.early + 200;
        if ((O.glide === 1 || O.glide && q.top || q.stay || q.wide) && (soon || moved) && (!bad || moved) && s.a >= 1 && now - s.sat > O.settle) {   /* in the way of another name: glide to a free side of the dot instead of leaving */
          var to = null, few = q.p >= 500 ? 5 : 3, all = q.sides || O.sides, e, c; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
          for (var y = 0; y < all.length; y++) {
            if (all[y] === s.side) continue; e = boxOf(q, s.m, all[y], o.w); var hx = b.x - e.x, hy = b.y - e.y; if (!o.loose && (e.X - e.w / 2 < 2 || e.X + e.w / 2 > o.w - 2 || e.Y - e.h / 2 < 0 || e.Y + e.h / 2 > o.h)) continue; e.x = b.x; e.y = b.y;
            for (k = 0; k < used.length; k++) if (o.pass && k >= blocks.length ? there(e, used[k], -O.slack) : meet(e, used[k], k < blocks.length ? 0 : -O.slack, reach) < Infinity) break; if (k < used.length || tops.length && over(e, q.id) > (s.over || 0)) continue;
            c = under(e, dots, q.id, few); if (c < few) { few = c; to = e; to.side = all[y]; to.ox = hx; to.oy = hy; if (!c) break; }
          }
          if (to) { s.ox = to.ox; s.oy = to.oy; s.side = to.side; s.sat = now; s.sms = still && still.matches ? 0 : Math.max(O.slide, Math.min(ahead, 600)); tally.slid++; used.push(to); if (ready) take(to); on++; continue; }
        }
        if (bad || near * ahead < s.a * s.m.time / O.fold + O.early) { s.want = 0; s.rest = moved || q.stay ? 0 : now + O.rest; s.rate = bad ? O.fold : Math.max(O.fold, Math.min(O.fold * O.rush, s.a * s.m.time / Math.max(50, near * ahead))); tally.gone++; continue; }
        used.push(b); if (ready) take(b); on++; continue;
      }
      if (s || on >= o.cap && !top || o.swift && !q.top && !top || made.length >= (jump ? 99 : o.few || O.few) && !top || (q.speed > 90 || o.land && Math.abs(q.gx - q.x) + Math.abs(q.gy - q.y) > o.land) && !top) { if (on >= o.cap && q.p < 500) { if (!live.size) break; } continue; }
      if (!ready) { ready = 1; open(o, reach * Math.max(1, O.far)); for (k = 0; k < used.length; k++) take(used[k], k < blocks.length); }
      var known = sizes.size, m = measure(q, o); if (sizes.size > known && !--fresh) break; if (q.wide && m.w > q.wide) continue;
      var pick = null, sides = q.sides || O.sides, least = q.p >= 500 ? 1e9 : q.busy || 1; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
      for (var z = 0; z < sides.length; z++) {
        b = boxOf(q, m, sides[z], o.w); var far = reach * O.far, ex = far > 1 ? b.x + (b.X - b.x) * far : b.X, ey = far > 1 ? b.y + (b.Y - b.y) * far : b.Y; if (!o.loose && (ex - b.w / 2 < 4 || ex + b.w / 2 > o.w - 4 || ey - b.h / 2 < 0 || ey + b.h / 2 > o.h || b.x - b.w / 2 < -14 || b.x + b.w / 2 > o.w + 14)) continue;
        if (o.pass ? used.some(function (u, i) { return i < blocks.length ? meet(b, u, 0, reach) < Infinity : there(b, u, O.gap); }) : clash(b, reach * (q.top ? 1 : O.far))) continue;
        var hid = tops.length ? over(b, q.id) : 0, n = under(b, dots, q.id, least) + 20 * hid; if (n < least) { least = n; pick = b; b.side = sides[z]; b.over = hid; if (!n) break; }
      }
      if (!pick) continue; used.push(pick); take(pick); on++; made.push([q, m, pick]);
    }
    /* written in reading order, one after another, each once the names it replaces are gone */
    made.sort(function (a, b) { return Math.round((a[2].Y - b[2].Y) / 30) || a[2].X - b[2].X; });
    made.forEach(function (a, j) {
      var wait = 0; live.forEach(function (s) { if (!s.want && s.a) { var g = s.a * s.m.time / (s.rate || O.fold), q = s.q; if (g > wait && meet(boxOf(q, s.m, s.side, o.w), a[2], 0, reach) < Infinity) wait = g; } });
      live.set(a[0].id, { a: 0, want: 1, born: now, at: now + Math.max(wait, j * O.pace), side: a[2].side, q: a[0], m: a[1], rest: 0, over: a[2].over, ox: 0, oy: 0, sat: -1e9, sms: 0, lk: a[0].lk, px: 0, py: 0, cv: null, dim: 1 }); tally.born++;
    });
    tally.shown = on;
  }
  return { draw: draw, look: function (f) { asks = typeof f === 'function' ? f : null; asked1.clear(); tickAt = -1e9; }, wide: function (q, o) { return measure(q, o).w; }, clear: function () { live.clear(); pace.clear(); last = tickAt = 0; }, tally: tally, shown: function () { return Array.from(live).filter(function (x) { return x[1].want; }).map(function (x) { return x[0]; }); } };
}
/** Place names for a map that pans and zooms. places: [{ text, x, y (flat map units), p (importance, below 500; 40 * log10(people) works well), r, ink,
 *  wide, tall (map units: for the name of an area, written in its middle and only when it fits; a tall area may move its name one line) }], most important first.
 *  draw(c, view, o): view is { x, y (map place at the middle of the screen), k (pixels per map unit) }, o as above without items. Call it every frame; it returns true while a name is still changing or the map has just moved. */
CalmLabels.map = function (places, opt) {
  var SWIFT = !opt || opt.swift !== false, AREA = [8, 9, 10], AREA1 = [8];
  var names = CalmLabels(Object.assign({ keep: .05, lean: 0, far: 3, rest: 600, early: 30, young: 0, gap: 1, every: 60, letter: 17, slack: 1, soft: 1, sides: [0, 1, 2, 3, 4, 5, 6, 7], lead: 12, pace: 12, glide: 2, first: 2 }, opt)), was = null, vx = 0, vy = 0, vk = 0, fast = false, slow = 0, A = 400, most = 300, side = 90;
  function draw(c, view, o) {
    var k = view.k, w = o.w, h = o.h, dt, e;
    if (was && o.now - was.t < 300) { dt = Math.max(1, o.now - was.t); e = Math.min(1, dt / 60); vx += ((view.x - was.x) / dt - vx) * e; vy += ((view.y - was.y) / dt - vy) * e; vk += (Math.log2(k / was.k) / dt - vk) * e; } else vx = vy = vk = 0; was = { t: o.now, x: view.x, y: view.y, k: k };
    /* where the camera will be soon, at its present speed */
    var moving = Math.abs(vk) * A * 100 + (Math.abs(vx) + Math.abs(vy)) * A * k > .3, k2 = moving ? k * Math.pow(2, vk * A) : k, x2 = moving ? view.x + vx * A : view.x, y2 = moving ? view.y + vy * A : view.y;
    /* too fast to read: over .9 screens a second, or a zoom that doubles in .6 s. It ends once the map has been slow for a tenth of a second */
    var go = (Math.abs(vx) + Math.abs(vy)) * k * 1000 / Math.min(w, 700), up = Math.abs(vk) * 1000; if (go > .9 || up > 1.75) { fast = true; slow = 0; } else if (fast && go < .35 && up < .6) { if (!slow) slow = o.now; if (o.now - slow > 110) fast = false; } else slow = 0;
    var at = function (i, q) { var s = places[i]; q.x = (s.x - view.x) * k + w / 2; q.y = (s.y - view.y) * k + h / 2; q.gx = (s.x - x2) * k2 + w / 2; q.gy = (s.y - y2) * k2 + h / 2; return q.x > -120 && q.x < w + 120 && q.y > -20 && q.y < h + 20; };
    var list = function () { var l = [], a = (w / 2 + side) / k, b = (h / 2 + 12) / k, a2 = (w / 2 + side) / k2, b2 = (h / 2 + 12) / k2, i, s, q; for (i = 0; i < places.length && l.length < most; i++) { s = places[i]; if (Math.abs(s.x - view.x) < a && Math.abs(s.y - view.y) < b && Math.abs(s.x - x2) < a2 && Math.abs(s.y - y2) < b2) { q = { id: i, r: s.r || 2, p: s.p, text: s.text, ink: s.ink, size: s.size || 12, of: s }; if (s.wide) { q.r = 0; q.wide = s.wide * k * .96; q.sides = s.tall * k > q.size * 5 ? AREA : AREA1; } at(i, q); l.push(q); } } return l; };
    return names.draw(c, list, Object.assign({ cap: 999, few: 20, swift: fast && SWIFT }, o, { at: at, loose: moving, ahead: A, reach: moving && Math.abs(vk) * A < .1 ? 1.8 : 1 })) || moving;
  }
  return { draw: draw, look: names.look, clear: function () { names.clear(); was = null; }, shown: names.shown, tally: names.tally };
};
/** Rules a person can set, turned into the question that `look` asks about every name. They run top to bottom, and a later rule wins.
 *  rules: [{ for: 'any' or a place's `level`, when: 'always' | 'people' | 'figure' | 'name', op: 'over' | 'under', value ('50,000', '50k', 'San'),
 *            show ('0': leave it out), color, weight (400, 800), size (1.3 is larger), caps ('1' or '0'), slant ('italic') }]
 *  A place may carry level, people, value (its figure) and name (its text when left out). */
CalmLabels.rules = function (rules) {
  function num(v) { var m = /^(-?[\d.]+)([km]?)$/.exec(String(v).replace(/[,$%\s]/g, '').toLowerCase()); return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : NaN; }
  var list = (rules || []).map(function (r) { return { r: r, n: num(r.value), t: String(r.value == null ? '' : r.value).toLowerCase() }; });
  return function (q) {
    var out = {}, show = true; list.forEach(function (e) {
      var r = e.r, v; if (r.for && r.for !== 'any' && r.for !== q.level) return;
      if (r.when === 'name') { if (!e.t || String(q.name == null ? q.text : q.name).toLowerCase().indexOf(e.t) < 0) return; }
      else if (r.when && r.when !== 'always') { v = r.when === 'people' ? q.people : q.value; if (typeof v !== 'number' || v !== v || e.n !== e.n || !(r.op === 'under' ? v < e.n : v > e.n)) return; }
      show = r.show !== '0' && r.show !== false; if (r.color) out.color = r.color; if (r.weight) out.weight = +r.weight; if (r.size && +r.size !== 1) out.size = +r.size; if (r.caps != null && r.caps !== '') out.caps = r.caps === '1' || r.caps === true; if (r.slant) out.italic = true;
    }); return show ? out : null;
  };
};
/* ---- names with lines: finds a spot for every label once, so that lines keep off names, dots and each other. Nothing here changes with time: place once, then draw the
   same spots in every picture of a film.
   labels: [{ x, y (the dot), w, h (room for its longest text), p (importance), fixed (width of the part that is always there, when a changing number follows it: the line then always meets that part) }]
   o: { w, h, pad, avoid: [[x, y, w, h]], busy(x, y) 0 to 1 (what a name should rather not cover, such as the map), crowded: 'move' | 'bend' | 'break' | 'hide', gap, reach,
        areaOf(x, y): if the labels name areas, which label's area is there (its place in the list, or -1). A name then sits in its own area when it fits, and lines keep off other named areas and further from other dots }
   gives back, in the same order: [{ x, y, w, h (the text's box), line: [[x, y], ...] from the dot to the name, parts (the pieces to draw), shown }], with .crossings left */
CalmLabels.place = function (labels, o) {
  o = o || {}; var W = o.w, H = o.h, pad = o.pad == null ? 8 : o.pad, gap = o.gap == null ? 5 : o.gap, mode = o.crowded || 'bend', avoid = o.avoid || [], n = labels.length, reach = o.reach || Math.max(W, H) * .6, G = 8, gw = Math.ceil(W / G) + 1, gh = Math.ceil(H / G) + 1, sum = new Float32Array((gw + 1) * (gh + 1)), i, j, k;
  if (o.busy) for (j = 0; j < gh; j++) for (i = 0, k = 0; i < gw; i++) { k += +o.busy(i * G, j * G) || 0; sum[(j + 1) * (gw + 1) + i + 1] = sum[j * (gw + 1) + i + 1] + k; }
  // which named area lies where, on the same grid; and how big each is
  var own = null, cells = []; if (o.areaOf) { own = new Int16Array(gw * gh).fill(-1); for (j = 0; j < gh; j++) for (i = 0; i < gw; i++) { k = o.areaOf(i * G, j * G); if (k >= 0 && k < n) { own[j * gw + i] = k; cells[k] = (cells[k] || 0) + 1; } } }
  function inside(me, x, y, w, h) { for (var b = Math.round(y / G); b <= Math.round((y + h) / G); b++) for (var a = Math.round(x / G); a <= Math.round((x + w) / G); a++) if (own[b * gw + a] !== me) return false; return true; }
  function onto(me, x, y, w, h) { var c = 0, a, b, k; for (b = Math.ceil(y / G); b * G <= y + h; b++) for (a = Math.ceil(x / G); a * G <= x + w; a++) { k = own[b * gw + a]; if (k >= 0 && k !== me) c++; } return c * 8; }   // a name on another named area reads as that area's
  function trespass(me, line) { var c = 0, q, a, b, d, t, k, was = -1; for (q = 1; q < line.length; q++) { a = line[q - 1]; b = line[q]; d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (t = 0; t < d; t += G) { k = own[Math.round((a[1] + (b[1] - a[1]) * t / d) / G) * gw + Math.round((a[0] + (b[0] - a[0]) * t / d) / G)]; if (k >= 0 && k !== me) { c += 2 * G; if (k !== was) c += 80; } was = k; } } return c; }
  function covered(x, y, w, h) { var a = Math.max(0, Math.floor(x / G)), b = Math.max(0, Math.floor(y / G)), c = Math.min(gw, Math.ceil((x + w) / G)), d = Math.min(gh, Math.ceil((y + h) / G)), q = gw + 1; return (sum[d * q + c] - sum[b * q + c] - sum[d * q + a] + sum[b * q + a]) / Math.max(1, (c - a) * (d - b)); }
  function hits(a, b, r, m) { return a[0] < r[0] + r[2] + m && a[0] + b[0] > r[0] - m && a[1] < r[1] + r[3] + m && a[1] + b[1] > r[1] - m; }
  // how much of the line from (ax, ay) to (bx, by) lies in a box: [from, to] along it, or null
  function through(ax, ay, bx, by, x, y, w, h, m) { var t0 = 0, t1 = 1, d = bx - ax, e = by - ay, q, r, s; for (s = 0; s < 4; s++) { q = s === 0 ? -d : s === 1 ? d : s === 2 ? -e : e; r = s === 0 ? ax - x + m : s === 1 ? x + w + m - ax : s === 2 ? ay - y + m : y + h + m - ay; if (q === 0) { if (r < 0) return null; } else if (q < 0) { r /= q; if (r > t1) return null; if (r > t0) t0 = r; } else { r /= q; if (r < t0) return null; if (r < t1) t1 = r; } } return t0 < t1 ? [t0, t1] : null; }
  function side(ax, ay, bx, by, x, y) { return (bx - ax) * (y - ay) - (by - ay) * (x - ax); }
  function cross(a, b, c, d) { return side(a[0], a[1], b[0], b[1], c[0], c[1]) * side(a[0], a[1], b[0], b[1], d[0], d[1]) < 0 && side(c[0], c[1], d[0], d[1], a[0], a[1]) * side(c[0], c[1], d[0], d[1], b[0], b[1]) < 0; }
  function off(a, b, x, y) { var d = b[0] - a[0], e = b[1] - a[1], t = ((x - a[0]) * d + (y - a[1]) * e) / (d * d + e * e || 1); t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(a[0] + d * t - x, a[1] + e * t - y); }
  // every spot a label could take, cheapest first: beside its dot, or out on a grid with a line
  function spots(l) {
    var all = [], w = l.w, h = l.h, x, y, s, r = 7 + gap;
    function put(x, y, line) {
      var c = 0, a, q, m, len = 0; if (x < pad || y < pad || x + w > W - pad || y + h > H - pad) return;
      for (a = 0; a < avoid.length; a++) { if (hits([x, y], [w, h], avoid[a], gap)) return; if (!hits([l.x, l.y], [0, 0], avoid[a], 2)) for (q = 1; q < line.length; q++) if (through(line[q - 1][0], line[q - 1][1], line[q][0], line[q][1], avoid[a][0], avoid[a][1], avoid[a][2], avoid[a][3], 2)) return; }
      for (a = 0; a < n; a++) if (labels[a] !== l) { m = labels[a]; if (hits([x, y], [w, h], [m.x, m.y, 0, 0], 5)) c += 800; for (q = 1; q < line.length; q++) { k = off(line[q - 1], line[q], m.x, m.y); if (k < 6) c += 300; else if (own && k < 24) c += (24 - k) * 9; } }
      for (q = 1; q < line.length; q++) len += Math.hypot(line[q][0] - line[q - 1][0], line[q][1] - line[q - 1][1]);
      c += len + len * len / 400 + (line.length ? 14 : 0) + (line.length > 2 ? 45 : 0) + (own && line.length ? trespass(labels.indexOf(l), line) : 0) + (own ? onto(labels.indexOf(l), x, y, w, h) : 0) + (own && inside(k = labels.indexOf(l), x, y, w, h) ? 340 * Math.min(1, w * h / (cells[k] * G * G)) : o.busy ? (a = covered(x, y, w, h)) * 340 + (a ? 40 : 0) : 0); all.push({ x: x, y: y, line: line, c: c });
    }
    function near(x, y) { // where the line meets the name: the middle of the side that faces the dot
      var cx = x + w / 2, cy = y + h / 2, dx = l.x - cx, dy = l.y - cy, ends = [], e, bend;
      if (Math.abs(dx) > w / 2 && (dx < 0 || !l.fixed)) ends.push(dx < 0 ? [x - gap, cy] : [x + w + gap, cy]); if (Math.abs(dy) > h / 2 + 4) ends.push([Math.max(x + 6, Math.min(x + (l.fixed || w) - 6, l.x)), dy < 0 ? y - 2 : y + h + 2]);
      for (e = 0; e < ends.length; e++) { put(x, y, [[l.x, l.y], ends[e]]);
        if (mode === 'bend') { if (!e && ends[e][1] === cy) { bend = dx < 0 ? ends[e][0] - 16 : ends[e][0] + 16; if ((bend - l.x) * dx < 0) { put(x, y, [[l.x, l.y], [bend, cy], ends[e]]); var turn = l.x + Math.sign(ends[e][0] - l.x) * Math.abs(cy - l.y); if (Math.abs(turn - l.x) < Math.abs(ends[e][0] - l.x) - 8) put(x, y, [[l.x, l.y], [turn, cy], ends[e]]); put(x, y, [[l.x, l.y], [l.x, cy], ends[e]]); } } } }
    }
    for (s = 0; s < 8; s++) { if (l.fixed && (s === 1 || s > 5)) continue; k = (l.fixed || w) / 2; x = l.x + [r, -r - w, -k, -k, r * .7, r * .7, -w - r * .7, -w - r * .7][s]; y = l.y + [-h / 2, -h / 2, -h - r, r, -h - r * .5, r * .5, -h - r * .5, r * .5][s]; put(x, y, []); }
    if (own) for (s = 0; s < 14; s++) { x = l.x - (l.fixed || w) / 2 + (s % 7 - 3) * w / 7; y = s < 7 ? l.y + r : l.y - h - r; if (x >= 0 && y >= 0 && x + w <= W && y + h <= H && inside(labels.indexOf(l), x, y, w, h)) put(x, y, []); }
    var grid = []; for (y = pad; y + h <= H - pad; y += 12) for (x = pad; x + w <= W - pad; x += 14) { var dx = Math.max(x - l.x, 0, l.x - x - w), dy = Math.max(y - l.y, 0, l.y - y - h), d = Math.hypot(dx, dy); if (d > 16 && d < reach) grid.push([d + d * d / 400 + (o.busy ? (d = covered(x, y, w, h)) * 340 + (d ? 40 : 0) : 0), x, y, Math.round(Math.atan2(y + h / 2 - l.y, x + w / 2 - l.x) * 24 / 6.2832)]); }
    grid.sort(function (a, b) { return a[0] - b[0]; }); var full = {}; for (s = 0; s < grid.length; s++) { k = grid[s][3]; if ((full[k] = (full[k] || 0) + 1) <= 14) near(grid[s][1], grid[s][2]); }
    all.sort(function (a, b) { return a.c - b.c; });
    // keep the best few in every direction, so that a crowded side does not use up the list
    var seen = {}, keep = []; for (s = 0; s < all.length && keep.length < 420; s++) { var q = all[s], dir = Math.round(Math.atan2(q.y + h / 2 - l.y, q.x + w / 2 - l.x) * 24 / 6.2832) + '.' + q.line.length; if ((seen[dir] = (seen[dir] || 0) + 1) <= 9) keep.push(q); } keep.forEach(function (q) { q.a = q.x; q.b = q.y; q.d = q.x + w; q.e = q.y + h; q.line.forEach(function (p) { q.a = Math.min(q.a, p[0]); q.d = Math.max(q.d, p[0]); q.b = Math.min(q.b, p[1]); q.e = Math.max(q.e, p[1]); }); }); return keep;
  }
  // what two labels do to each other: names on names are worst, then a line through a name, then two lines crossing
  function clash(a, A, b, B) {
    work++; if (A.a > B.d + 9 || B.a > A.d + 9 || A.b > B.e + 9 || B.b > A.e + 9) return 0; var c = 0, i, j, g; if (A.x < B.x + b.w + gap && A.x + a.w + gap > B.x && A.y < B.y + b.h + 3 && A.y + a.h + 3 > B.y) c += 9000;
    for (i = 1; i < A.line.length; i++) { if (through(A.line[i - 1][0], A.line[i - 1][1], A.line[i][0], A.line[i][1], B.x, B.y, b.w, b.h, 3)) c += 3000; for (j = 1; j < B.line.length; j++) if (cross(A.line[i - 1], A.line[i], B.line[j - 1], B.line[j])) c += 1500; }
    for (j = 1; j < B.line.length; j++) if (through(B.line[j - 1][0], B.line[j - 1][1], B.line[j][0], B.line[j][1], A.x, A.y, a.w, a.h, 3)) c += 3000;
    if (A.line.length && B.line.length) { i = A.line[A.line.length - 1]; j = B.line[B.line.length - 1]; for (g = 1; g < B.line.length; g++) if (off(B.line[g - 1], B.line[g], i[0], i[1]) < 9) { c += 60; break; } for (g = 1; g < A.line.length; g++) if (off(A.line[g - 1], A.line[g], j[0], j[1]) < 9) { c += 60; break; } }
    // a line over another line's dot or end reads as joined to it, unless the two dots nearly share a place
    if (A.line.length && B.line.length && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 9) { for (g = 1; g < B.line.length; g++) if (off(B.line[g - 1], B.line[g], a.x, a.y) < 3 || off(B.line[g - 1], B.line[g], i[0], i[1]) < 3) { c += 1500; break; } for (g = 1; g < A.line.length; g++) if (off(A.line[g - 1], A.line[g], b.x, b.y) < 3 || off(A.line[g - 1], A.line[g], j[0], j[1]) < 3) { c += 1500; break; } }
    return c;
  }
  var S = labels.map(spots), order = labels.map(function (l, i) { return i; }).sort(function (a, b) { return (labels[b].p || 0) - (labels[a].p || 0) || a - b; }), best = null, low = Infinity, seed = 7, round, at, out = {}, work = 0, limit = o.work || 4e6;
  function cost(i, s, at) { var c = s.c, j; for (j = 0; j < n; j++) if (j !== i && at[j]) c += clash(labels[i], s, labels[j], at[j]); return c; }
  function pick(i, at) { var b = null, m = Infinity, k, c; for (k = 0; k < S[i].length; k++) { if (S[i][k].c >= m) break; c = cost(i, S[i][k], at); if (c < m) { m = c; b = S[i][k]; } } return b; }
  function total(at) { var c = 0, i, j; for (i = 0; i < n; i++) if (at[i]) { c += at[i].c; for (j = 0; j < i; j++) if (at[j]) c += clash(labels[i], at[i], labels[j], at[j]); } return c; }
  function bads(at) { var c = 0, i, j; for (i = 0; i < n; i++) if (at[i]) for (j = 0; j < i; j++) if (at[j] && clash(labels[i], at[i], labels[j], at[j]) >= 1500) c++; return c; }
  // two labels in each other's way are moved together (the neighbor swap that netflow-layers uses on crossing links)
  function pairs(at) {
    for (var i = 0; i < n; i++) for (var j = 0; j < i; j++) if (work < limit && at[i] && at[j] && clash(labels[i], at[i], labels[j], at[j]) >= 1500) {
      var a = at[i], b = at[j], m, A = a, B = b, turn, u, v, k, c, t; at[i] = at[j] = null; m = cost(i, a, at); at[i] = a; m += cost(j, b, at);
      for (turn = 0; turn < 2; turn++) { u = turn ? j : i; v = turn ? i : j; for (k = 0; k < S[u].length && k < 160 && S[u][k].c < m; k++) { at[v] = null; c = cost(u, S[u][k], at); if (c >= m) continue; at[u] = S[u][k]; t = pick(v, at); if (t && (c += cost(v, t, at)) < m - .01) { m = c; if (turn) { A = t; B = S[u][k]; } else { A = S[u][k]; B = t; } } at[u] = null; } }
      at[i] = A; at[j] = B;
    }
  }
  var clean = 0;
  for (round = 0; round < 16 && (!round || work < limit && (round < 5 || low >= 1500 + clean)); round++) {
   
    var list = order.slice(); if (round) for (i = n - 1; i > 0; i--) { seed = seed * 16807 % 2147483647; j = seed % (i + 1); k = list[i]; list[i] = list[j]; list[j] = k; }
    at = []; for (i = 0; i < n; i++) at[list[i]] = pick(list[i], at);
    for (k = 0; k < 8 && (work < limit || !k); k++) { var moved = false; for (i = 0; i < n; i++) { j = list[i]; var was = at[j], now; at[j] = null; now = pick(j, at); at[j] = now; if (now !== was) moved = true; } if (!moved) break; }
    pairs(at); var c = total(at); if (c < low - .01) { low = c; best = at; clean = c - bads(at) * 1500; }
  }
  best = best || []; function bad(i) { var c = 0, j; for (j = 0; j < n; j++) if (j !== i && best[i] && best[j] && clash(labels[i], best[i], labels[j], best[j]) >= 1500) c++; return c; }
  // 'bend': a line still in the way goes around the names: shortest way over their corners, with a cost for each turn (Mind Mapper's router)
  function detour(i) {
    var s = best[i], from = s.line[0], to = s.line[s.line.length - 1], box = [], pts = [from, to], j, k, m, g; for (j = 0; j < n; j++) if (best[j]) { m = j === i ? 2 : 7; box.push([best[j].x - m, best[j].y - m, labels[j].w + 2 * m, labels[j].h + 2 * m]); }
    function inside(p, m) { return box.some(function (r) { return p[0] > r[0] + m && p[0] < r[0] + r[2] - m && p[1] > r[1] + m && p[1] < r[1] + r[3] - m; }); }
    box = box.filter(function (r) { return !(from[0] > r[0] && from[0] < r[0] + r[2] && from[1] > r[1] && from[1] < r[1] + r[3]) && !(to[0] > r[0] && to[0] < r[0] + r[2] && to[1] > r[1] && to[1] < r[1] + r[3]); });
    box.forEach(function (r) { [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0], r[1] + r[3]], [r[0] + r[2], r[1] + r[3]]].forEach(function (p) { if (p[0] > 3 && p[1] > 3 && p[0] < W - 3 && p[1] < H - 3 && !inside(p, .5) && !avoid.some(function (r) { return hits(p, [0, 0], r, 2); })) pts.push(p); }); });
    var walls = box.concat(avoid), cost = pts.map(function () { return Infinity; }), prev = [], done = []; cost[0] = 0;
    for (;;) { var at = -1; for (j = 0; j < pts.length; j++) if (!done[j] && cost[j] < Infinity && (at < 0 || cost[j] < cost[at])) at = j; if (at < 0) return null; if (at === 1) break; done[at] = 1;
      for (j = 1; j < pts.length; j++) { if (done[j]) continue; var a = pts[at], b = pts[j], c = cost[at] + Math.hypot(a[0] - b[0], a[1] - b[1]) + 24; if (c >= cost[j]) continue; if (walls.some(function (r) { return through(a[0], a[1], b[0], b[1], r[0], r[1], r[2], r[3], -.5); })) continue;
        for (k = 0; k < n; k++) if (k !== i) { if (off(a, b, labels[k].x, labels[k].y) < 6) c += 300; if (best[k]) for (g = 1; g < best[k].line.length; g++) if (cross(a, b, best[k].line[g - 1], best[k].line[g])) c += 700; } if (c < cost[j]) { cost[j] = c; prev[j] = at; } } }
    var path = []; for (j = 1; j !== undefined; j = prev[j]) path.unshift(pts[j]); var q = { x: s.x, y: s.y, line: path, c: s.c }; q.a = Math.min(s.x, Math.min.apply(null, path.map(function (p) { return p[0]; }))); q.d = Math.max(s.x + labels[i].w, Math.max.apply(null, path.map(function (p) { return p[0]; }))); q.b = Math.min(s.y, Math.min.apply(null, path.map(function (p) { return p[1]; }))); q.e = Math.max(s.y + labels[i].h, Math.max.apply(null, path.map(function (p) { return p[1]; }))); return q;
  }
  // no room left: names never print over names; lines may still cross unless the setting is 'hide'
  for (i = n - 1; i >= 0; i--) { k = order[i]; if (!best[k]) continue; for (j = 0; j < n; j++) if (j !== k && best[j] && (mode === 'hide' ? clash(labels[k], best[k], labels[j], best[j]) >= 1500 : clash(labels[k], best[k], labels[j], best[j]) >= 9000)) { best[k] = null; break; } }
  if (mode === 'hide') for (i = 0; i < n; i++) { k = order[i]; if (!best[k]) { var b = pick(k, best); if (b && cost(k, b, best) - b.c < 1500) best[k] = b; } } // a hidden name comes back if the others left it room
  if (mode === 'bend') for (k = 0; k < 2; k++) for (i = n - 1; i >= 0; i--) { j = order[i]; if (best[j] && best[j].line.length && bad(j)) { var was2 = best[j], way = detour(j); var lng = function (s) { var c = 0, q; for (q = 1; q < s.line.length; q++) c += Math.hypot(s.line[q][0] - s.line[q - 1][0], s.line[q][1] - s.line[q - 1][1]); return c; }; if (way && lng(way) < lng(was2) * 1.35 + 30) { var before = cost(j, was2, best), after = cost(j, way, best); if (after < before) best[j] = way; } } }
  var left = 0; out = labels.map(function (l, i) { var s = best[i]; if (s) left += bad(i); return s ? { x: s.x, y: s.y, w: l.w, h: l.h, line: s.line, parts: s.line.length ? [s.line] : [], shown: true } : { x: 0, y: 0, w: l.w, h: l.h, line: [], parts: [], shown: false }; });
  if (mode === 'break') out.forEach(function (q, i) { // the less important line steps aside where it meets a name or another line
    if (!q.line.length) return; var parts = [], cur = [q.line[0]], s, a, b, len, cut, j, g, m;
    for (s = 1; s < q.line.length; s++) { a = q.line[s - 1]; b = q.line[s]; len = Math.hypot(b[0] - a[0], b[1] - a[1]); cut = [];
      for (j = 0; j < n; j++) if (j !== i && out[j].shown) { m = out[j]; g = through(a[0], a[1], b[0], b[1], m.x, m.y, m.w, m.h, 4); if (g) cut.push(g); if (order.indexOf(j) < order.indexOf(i)) for (g = 1; g < m.line.length; g++) if (cross(a, b, m.line[g - 1], m.line[g])) { var u = side(m.line[g - 1][0], m.line[g - 1][1], m.line[g][0], m.line[g][1], a[0], a[1]), v = side(m.line[g - 1][0], m.line[g - 1][1], m.line[g][0], m.line[g][1], b[0], b[1]), t = u / (u - v); cut.push([t - 6 / len, t + 6 / len]); } }
      cut.sort(function (x, y) { return x[0] - y[0]; }); cut = cut.filter(function (g, k) { for (var p = k - 1; p >= 0; p--) if (cut[p] && cut[p][1] >= g[0]) { cut[p][1] = Math.max(cut[p][1], g[1]); cut[k] = null; return false; } return true; }); cut.forEach(function (g) { if (g[0] > 0) { cur.push([a[0] + (b[0] - a[0]) * g[0], a[1] + (b[1] - a[1]) * g[0]]); parts.push(cur); } cur = [[a[0] + (b[0] - a[0]) * Math.min(1, g[1]), a[1] + (b[1] - a[1]) * Math.min(1, g[1])]]; }); cur.push(b); }
    parts.push(cur); q.parts = parts; });
  if (mode === 'bend') out.forEach(function (q, i) { // where a line still has to cross another one, it goes over it in a small bridge (Mind Mapper's)
    if (!q.line.length) return; var path = [q.line[0]], s, a, b, j, g, m, len, ux, uy, at, last;
    for (s = 1; s < q.line.length; s++) { a = q.line[s - 1]; b = q.line[s]; len = Math.hypot(b[0] - a[0], b[1] - a[1]); ux = (b[0] - a[0]) / len; uy = (b[1] - a[1]) / len; at = []; last = -9;
      for (j = 0; j < n; j++) if (out[j].shown && order.indexOf(j) < order.indexOf(i)) for (m = out[j].line, g = 1; g < m.length; g++) if (cross(a, b, m[g - 1], m[g])) { var u = side(m[g - 1][0], m[g - 1][1], m[g][0], m[g][1], a[0], a[1]), v = side(m[g - 1][0], m[g - 1][1], m[g][0], m[g][1], b[0], b[1]); at.push(u / (u - v) * len); }
      at.sort(function (x, y) { return x - y; }).forEach(function (t) { if (t < 6 || t > len - 6 || t < last + 11) return; last = t; for (var k = 0; k <= 6; k++) { var w = Math.PI * k / 6, d = t - 5 * Math.cos(w), z = 5 * Math.sin(w) * (ux < 0 ? -1 : 1); path.push([a[0] + ux * d + uy * z, a[1] + uy * d - ux * z]); } }); path.push(b); }
    q.parts = [path]; });
  out.crossings = left / 2; return out;
};
if (typeof module === 'object' && module.exports) module.exports = CalmLabels;
