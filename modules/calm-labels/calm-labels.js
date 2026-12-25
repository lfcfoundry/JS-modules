/*!
 * calm-labels: writes names beside dots on a canvas and keeps them steady while everything moves. One call per frame, no other parts needed.
 * Version 0.1.2 (API 0)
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
  var O = Object.assign({ every: 100, rest: 2000, letter: 30, base: 160, longest: 720, fold: 1.7, gap: 8, pace: 45, few: 1, measure: 80, young: 900, keep: .15, slack: 4, soft: 6, early: -250, far: 2.2, lean: 16, rush: 2.2, sides: [0, 1, 2, 3], lead: 0, slide: 320, glide: 0, first: 0, settle: 1200 }, opt);
  var FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', PAD = 4, CELL = 48, live = new Map(), pace = new Map(), art = new Map(), sizes = new Map(), glyph = new Map(), pen = null, last = 0, tickAt = 0, still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null, tally = { born: 0, gone: 0, slid: 0, shown: 0 };
  /* "Strom Thurmond (R-SC)": the name strong, the part in brackets smaller and quieter */
  function split(text) { var m = /^(.*\S) \(([^()]{1,16})\)$/.exec(text); return m && m[1].length > 3 ? [m[1], m[2]] : [text, '']; }
  function size(q, o) { return q.size || (o.phone ? q.big ? 14 : 12 : q.big ? 16 : 13); }
  function wide(t, f) { var m = glyph.get(f), x = 0, i, a, w; if (!m) glyph.set(f, m = new Map()); for (i = 0; i < t.length; i++) { a = t.charAt(i); if (/[\ud800-\udbff\u0300-\u0eff\u200d]/.test(a)) { pen.font = f; return pen.measureText(t).width; } w = m.get(a); if (w === undefined) { pen.font = f; m.set(a, w = pen.measureText(a).width); } x += w; } return x; }
  /* how wide each name is: worked out once, without drawing */
  function measure(q, o) {
    var z = size(q, o), k = (q.big ? 'b' : 'n') + z + q.text, s = sizes.get(k); if (s) return s; if (sizes.size > 6000) sizes.clear(); if (!pen) pen = document.createElement('canvas').getContext('2d');
    var two = split(q.text), f1 = (q.big ? '700 ' : '600 ') + z + FACE, f2 = '500 ' + (z - 2) + FACE, name = two[0].length > 34 ? two[0].slice(0, 33) + '\u2026' : two[0], x, at;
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
    var q = s.q, m = s.m; if (s.cv && s.ink === q.ink && s.fg === o.fg && s.bg === o.bg && s.dpr === o.dpr) return s.cv; s.ink = q.ink; s.fg = o.fg; s.bg = o.bg; s.dpr = o.dpr;
    var k = m.key + '|' + q.ink + o.fg + o.bg + o.dpr, cv = art.get(k); if (cv) return s.cv = cv; if (art.size > 900) art.clear();
    cv = document.createElement('canvas'); if (!m.cut) letters(m); cv.width = Math.ceil((m.w + 2 * PAD) * o.dpr); cv.height = Math.ceil(m.h * o.dpr); var c = cv.getContext('2d'), y = m.z * .8; c.scale(o.dpr, o.dpr); c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = o.bg; c.lineWidth = 4;
    var put = function (t, f, X, ink, a) { c.font = f; c.globalAlpha = .92; c.strokeText(t, X, y); c.globalAlpha = a; c.fillStyle = ink; c.fillText(t, X, y); };
    if (m.tail) put(m.tail, m.f2, PAD + m.at, q.ink || o.fg, q.ink ? 1 : .7); put(m.name, m.f1, PAD, o.fg, 1); art.set(k, cv); return s.cv = cv;
  }
  function left(x, r, w, side) { if (side > 3) return side < 6 ? x + r * .7 + 2 : x - r * .7 - 2 - w; return side === 0 ? x + r + 3 : side === 1 ? x - r - 3 - w : x - w / 2; }
  function mid(y, r, z, side) { if (side > 3) return side & 1 ? y + r * .5 + z * .5 : y - r * .5 - z * .5; return side === 2 ? y - r - 3 - z * .55 : side === 3 ? y + r + 3 + z * .55 : y; }
  function nudge(x, w, W) { var a = x < 2 ? Math.min(2, x + O.lean) : 2, b = W - 2 - w > x - O.lean ? W - 2 - w : x - O.lean; return Math.max(a, Math.min(x, b)); }   /* a name may lean in from the edge a little */
  /* the box of a name, by its middle, now (x, y) and where it is going (X, Y) */
  function boxOf(q, m, side, W) { return { x: nudge(left(q.x, q.r, m.w, side), m.w, W) + m.w / 2, y: mid(q.y, q.r, m.z, side), X: nudge(left(q.gx, q.r, m.w, side), m.w, W) + m.w / 2, Y: mid(q.gy, q.r, m.z, side), w: m.w + 4, h: m.z * 1.2 }; }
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
   *            sides (first choice first: 0 right, 1 left, 2 above, 3 below), hold (false: fold away now), speed, busy (how many dots it may cover) }],
   *         or a function that returns that list, asked only about ten times a second. Then o.at(id, q) puts the present x, y, gx and gy of a showing name in q every frame, and returns false once it is gone.
   *  o: { w, h, dpr, now (ms), phone, fg, bg, cap (how many names), dots: [[x, y, r, id, gx, gy]] or a function, keepOff: [[x1, y1, x2, y2]] such as buttons or a headline,
   *       loose (true while the camera moves: names may cross the edge of the screen),
   *       ahead (ms until the dots are where gx, gy say; 400), reach (how much farther they go on after that; 1 is not at all), few (how many new names each time; 3) } */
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
    live.forEach(function (s, id) {
      var q = s.q, m = s.m, n = m.n; if (s.want) { if (o.now >= s.at) s.a = Math.min(1, s.a + dt / m.time); } else s.a = Math.max(0, s.a - (s.rate || O.fold) * dt / m.time);
      if (s.a !== s.want) moving = true; if (!s.want && !s.a) { if (s.rest > o.now) { moving = true; return; } live.delete(id); return; } if (!s.a) return;
      var a = picture(s, o), k = o.dpr, g = s.sms ? rest(s, o.now) : 0, x = nudge(left(q.x, q.r, m.w, s.side), m.w, o.w) - PAD + s.ox * g, ym = mid(q.y, q.r, m.z, s.side) + s.oy * g, y = ym - m.h / 2, W = a.width, H = a.height; if (Math.abs(q.x - s.px) + Math.abs(q.y - s.py) < .02) { x = Math.round(x * k) / k; y = Math.round(y * k) / k; } s.px = q.x; s.py = q.y; if (s.sms) { moving = true; if (!g) s.sms = s.ox = s.oy = 0; }
      if (s.a >= 1) { c.globalAlpha = 1; c.drawImage(a, x, y, W / k, H / k); return; }
      if (still && still.matches) { c.globalAlpha = s.a; c.drawImage(a, x, y, W / k, H / k); return; }   /* less motion asked for: only fade */
      /* each letter fades up over the time of five letters while it slides the last few pixels into place */
      var head = s.a * (n + 5), full = Math.max(0, Math.floor(head - 5)), from = function (j) { return j <= 0 ? 0 : (PAD + m.cut[Math.min(n, j) - 1]) * k; };
      if (full) { var wide = full >= n ? W : from(full); c.globalAlpha = 1; c.drawImage(a, 0, 0, wide, H, x, y, wide / k, H / k); }
      for (var j = full; j < n && j < head; j++) { var u = Math.min(1, (head - j) / 5), x0 = from(j), x1 = j === n - 1 ? W : from(j + 1); if (x1 <= x0) continue; c.globalAlpha = u * u * (3 - 2 * u); c.drawImage(a, x0, 0, x1 - x0, H, x + x0 / k - 5 * (1 - u), y, (x1 - x0) / k, H / k); }
    });
    c.globalAlpha = 1; return moving;
  }
  function choose(list, o, jump, asked) {
    var now = o.now, ahead = o.ahead || 400, reach = o.reach || 2.5, blocks = (o.keepOff || []).map(function (b) { var x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return { x: x, y: y, X: x, Y: y, w: b[2] - b[0], h: b[3] - b[1] }; }), used = blocks.slice(), dots = null, made = [], on = 0, ready = 0, fresh = O.measure, order = [];
    if (asked) { var has = new Set(list.map(function (q) { return q.id; })); live.forEach(function (s, id) { if (s.want && !has.has(id)) list.push(s.q); }); }   /* a showing name is judged even when the list leaves it out */
    list.forEach(function (q) { q.top = 0; var s = live.get(q.id); if (asked && s) { q.big = s.q.big; s.q = q; } if (q.hold === false) return; if (q.gx === undefined) { q.gx = q.x; q.gy = q.y; } q.f = O.first && s && s.want && q.p < 500 ? 500 + q.p : q.p + (s && s.want ? 6 + q.p * O.keep + (now - s.born < O.young ? 300 : 0) : 0); order.push(q); });
    if (O.lead) order.slice().sort(function (a, b) { return b.p - a.p; }).filter(function (q) { return q.x > 0 && q.x < o.w && q.y > 0 && q.y < o.h; }).slice(0, O.lead).forEach(function (q) { q.f += O.first === 2 ? 900 : 400; q.top = 1; });   /* the most important ones in view get their room first */
    order.sort(function (a, b) { return b.f - a.f; });
    var tops = order.filter(function (q) { return q.p >= 1000; }), over = function (b, id) { var n = 0; tops.forEach(function (t) { if (t.id !== id && t.gx + t.r > b.X - b.w / 2 && t.gx - t.r < b.X + b.w / 2 && t.gy + t.r > b.Y - b.h / 2 && t.gy - t.r < b.Y + b.h / 2) n++; }); return n; };   /* picked dots and their matches are never hidden under a name */
    for (var i = 0; i < order.length; i++) {
      var q = order[i], s = live.get(q.id), top = q.p >= 1000, b, k, t; 
      if (s && s.want) {   /* on screen: it stays put, and folds only when something is about to reach it */
        b = boxNow(q, s, o); var near = Infinity, bad = !o.loose && (b.x - b.w / 2 < -14 || b.x + b.w / 2 > o.w + 14 || b.y - b.h / 2 < -4 || b.y + b.h / 2 > o.h + 4) || on >= o.cap && !top, moved = tops.length && over(b, q.id) > (s.over || 0); if (moved) bad = true;
        for (k = 0; k < used.length; k++) { t = k < blocks.length ? Math.max(0, meet(b, used[k], 2, reach) - 120 / ahead) : meet(b, used[k], -(now - s.born < 1000 ? O.soft : O.slack), reach); if (t < near) near = t; }
        var soon = near * ahead < s.a * s.m.time / O.fold + O.early + 200;
        if ((O.glide === 1 || O.glide && q.top) && (soon || moved) && (!bad || moved) && s.a >= 1 && now - s.sat > O.settle) {   /* in the way of another name: glide to a free side of the dot instead of leaving */
          var to = null, few = q.p >= 500 ? 5 : 3, all = q.sides || O.sides, e, c; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
          for (var y = 0; y < all.length; y++) {
            if (all[y] === s.side) continue; e = boxOf(q, s.m, all[y], o.w); var hx = b.x - e.x, hy = b.y - e.y; if (!o.loose && (e.X - e.w / 2 < 2 || e.X + e.w / 2 > o.w - 2 || e.Y - e.h / 2 < 0 || e.Y + e.h / 2 > o.h)) continue; e.x = b.x; e.y = b.y;
            for (k = 0; k < used.length; k++) if (meet(e, used[k], k < blocks.length ? 0 : -O.slack, reach) < Infinity) break; if (k < used.length || tops.length && over(e, q.id) > (s.over || 0)) continue;
            c = under(e, dots, q.id, few); if (c < few) { few = c; to = e; to.side = all[y]; to.ox = hx; to.oy = hy; if (!c) break; }
          }
          if (to) { s.ox = to.ox; s.oy = to.oy; s.side = to.side; s.sat = now; s.sms = still && still.matches ? 0 : Math.max(O.slide, Math.min(ahead, 600)); tally.slid++; used.push(to); if (ready) take(to); on++; continue; }
        }
        if (bad || near * ahead < s.a * s.m.time / O.fold + O.early) { s.want = 0; s.rest = moved ? 0 : now + O.rest; s.rate = bad ? O.fold : Math.max(O.fold, Math.min(O.fold * O.rush, s.a * s.m.time / Math.max(50, near * ahead))); tally.gone++; continue; }
        used.push(b); if (ready) take(b); on++; continue;
      }
      if (s || on >= o.cap && !top || made.length >= (jump ? 99 : o.few || O.few) && !top || q.speed > 90 && !top) { if (on >= o.cap && q.p < 500) { if (!live.size) break; } continue; }
      if (!ready) { ready = 1; open(o, reach * Math.max(1, O.far)); for (k = 0; k < used.length; k++) take(used[k], k < blocks.length); }
      var known = sizes.size, m = measure(q, o); if (sizes.size > known && !--fresh) break;
      var pick = null, sides = q.sides || O.sides, least = q.p >= 500 ? 1e9 : q.busy || 1; if (!dots) dots = gridOf(typeof o.dots === 'function' ? o.dots() : o.dots || []);
      for (var z = 0; z < sides.length; z++) {
        b = boxOf(q, m, sides[z], o.w); var far = reach * O.far, ex = far > 1 ? b.x + (b.X - b.x) * far : b.X, ey = far > 1 ? b.y + (b.Y - b.y) * far : b.Y; if (!o.loose && (ex - b.w / 2 < 4 || ex + b.w / 2 > o.w - 4 || ey - b.h / 2 < 0 || ey + b.h / 2 > o.h || b.x - b.w / 2 < -14 || b.x + b.w / 2 > o.w + 14)) continue;
if (clash(b, reach * (q.top ? 1 : O.far))) continue;
        var hid = tops.length ? over(b, q.id) : 0, n = under(b, dots, q.id, least) + 20 * hid; if (n < least) { least = n; pick = b; b.side = sides[z]; b.over = hid; if (!n) break; }
      }
      if (!pick) continue; used.push(pick); take(pick); on++; made.push([q, m, pick]);
    }
    /* written in reading order, one after another, each once the names it replaces are gone */
    made.sort(function (a, b) { return Math.round((a[2].Y - b[2].Y) / 30) || a[2].X - b[2].X; });
    made.forEach(function (a, j) {
      var wait = 0; live.forEach(function (s) { if (!s.want && s.a) { var g = s.a * s.m.time / (s.rate || O.fold), q = s.q; if (g > wait && meet(boxOf(q, s.m, s.side, o.w), a[2], 0, reach) < Infinity) wait = g; } });
      live.set(a[0].id, { a: 0, want: 1, born: now, at: now + Math.max(wait, j * O.pace), side: a[2].side, q: a[0], m: a[1], rest: 0, over: a[2].over, ox: 0, oy: 0, sat: -1e9, sms: 0, px: 0, py: 0, cv: null }); tally.born++;
    });
    tally.shown = on;
  }
  return { draw: draw, wide: function (q, o) { return measure(q, o).w; }, clear: function () { live.clear(); pace.clear(); last = tickAt = 0; }, tally: tally, shown: function () { return Array.from(live).filter(function (x) { return x[1].want; }).map(function (x) { return x[0]; }); } };
}
/** Place names for a map that pans and zooms. places: [{ text, x, y (flat map units), p (importance, below 500; 40 * log10(people) works well), r, ink }], most important first.
 *  draw(c, view, o): view is { x, y (map place at the middle of the screen), k (pixels per map unit) }, o as above without items. Call it every frame; it returns true while a name is still changing or the map has just moved. */
CalmLabels.map = function (places, opt) {
  var names = CalmLabels(Object.assign({ keep: .05, lean: 0, far: 3, rest: 600, early: 30, young: 0, gap: 1, every: 60, letter: 17, slack: 1, soft: 1, sides: [0, 1, 2, 3, 4, 5, 6, 7], lead: 12, pace: 12, glide: 2, first: 2 }, opt)), was = null, vx = 0, vy = 0, vk = 0, A = 400, most = 300, side = 90;
  function draw(c, view, o) {
    var k = view.k, w = o.w, h = o.h, dt, e;
    if (was && o.now - was.t < 300) { dt = Math.max(1, o.now - was.t); e = Math.min(1, dt / 60); vx += ((view.x - was.x) / dt - vx) * e; vy += ((view.y - was.y) / dt - vy) * e; vk += (Math.log2(k / was.k) / dt - vk) * e; } else vx = vy = vk = 0; was = { t: o.now, x: view.x, y: view.y, k: k };
    /* where the camera will be soon, at its present speed */
    var moving = Math.abs(vk) * A * 100 + (Math.abs(vx) + Math.abs(vy)) * A * k > .3, k2 = moving ? k * Math.pow(2, vk * A) : k, x2 = moving ? view.x + vx * A : view.x, y2 = moving ? view.y + vy * A : view.y;
    var at = function (i, q) { var s = places[i]; q.x = (s.x - view.x) * k + w / 2; q.y = (s.y - view.y) * k + h / 2; q.gx = (s.x - x2) * k2 + w / 2; q.gy = (s.y - y2) * k2 + h / 2; return q.x > -120 && q.x < w + 120 && q.y > -20 && q.y < h + 20; };
    var list = function () { var l = [], a = (w / 2 + side) / k, b = (h / 2 + 12) / k, a2 = (w / 2 + side) / k2, b2 = (h / 2 + 12) / k2, i, s, q; for (i = 0; i < places.length && l.length < most; i++) { s = places[i]; if (Math.abs(s.x - view.x) < a && Math.abs(s.y - view.y) < b && Math.abs(s.x - x2) < a2 && Math.abs(s.y - y2) < b2) { q = { id: i, r: s.r || 2, p: s.p, text: s.text, ink: s.ink, size: s.size || 12 }; at(i, q); l.push(q); } } return l; };
    return names.draw(c, list, Object.assign({ cap: 999, few: 20 }, o, { at: at, loose: moving, ahead: A, reach: moving && Math.abs(vk) * A < .1 ? 1.8 : 1 })) || moving;
  }
  return { draw: draw, clear: function () { names.clear(); was = null; }, shown: names.shown, tally: names.tally };
};
if (typeof module === 'object' && module.exports) module.exports = CalmLabels;
