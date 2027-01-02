/*!
 * calm-labels: writes names beside dots on a canvas and keeps them steady while everything moves. One call per frame, no other parts needed.
 * Version 0.6.0 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules
 *
 * The rules, in order:
 *  1. A name is fixed to its dot and to one side of it. It never chases or changes size, so it cannot lag, shake or jump.
 *  2. Names are chosen for where the dots are going, and two names are let in together only if their boxes stay apart on the whole straight way there.
 *  3. A name that is showing stays until something is about to reach it, and starts to fold just early enough to be gone by then. A passing dot is no reason to go.
 *     On a map, an important name first tries to glide to a free side of its dot, and a new name never pushes out one that is showing.
 *     Since 0.5.0 a map goes further: every name has one zoom from which it may show, worked out ahead so that no two ever touch (CalmLabels.ranges; `ranges: false` is the way before).
 *  4. Names write themselves in letter by letter from left to right, a few at a time, and fold away in reverse. One that needs another's room waits until it is gone.
 * After ideas in Been, Daiches and Yap 2006 (names never blink), Gemsa, Niedermann and Noellenburg 2013 (choose along the known path) and Heer and Robertson 2007 (moves in stages).
 */
function CalmLabels(opt) {
  var O = Object.assign({ every: 100, rest: 2000, letter: 30, base: 160, longest: 720, fold: 1.7, gap: 8, pace: 45, few: 1, measure: 80, young: 900, keep: .15, slack: 4, soft: 6, early: -250, far: 2.2, lean: 16, rush: 2.2, sides: [0, 1, 2, 3], lead: 0, slide: 320, look: null, glide: 0, first: 0, settle: 1200, faint: .16 }, opt);
  var STOCK = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', CELL = 48, spent = 0, behind = false, live = new Map(), pace = new Map(), art = new Map(), sizes = new Map(), glyph = new Map(), pen = null, seen = null, last = 0, tickAt = 0, still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null, tally = { born: 0, gone: 0, slid: 0, shown: 0 };
  /* "Strom Thurmond (R-SC)": the name strong, the part in brackets smaller and quieter */
  function split(text) { var m = /^(.*\S) \(([^()]{1,16})\)$/.exec(text); return m && m[1].length > 3 ? [m[1], m[2]] : [text, '']; }
  function size(q, o) { var z = q.lk && +q.lk.px || q.size || (o.phone ? q.big ? 14 : 12 : q.big ? 16 : 13); return q.lk && q.lk.size ? Math.round(z * q.lk.size * 2) / 2 : z; }
  /* the page's own rules: asked once for each name, and again after look() */
  var asks = null, asked1 = new Map(), PLAIN = {};
  function dress(q) { var l = asked1.get(q.id); if (l === undefined) { try { l = asks(q.of || q); } catch (e) { console.error(e); l = PLAIN; } asked1.set(q.id, l = l === null || l === false ? null : l || PLAIN); } q.lk = l; return l; }
  function wide(t, f) { var m = glyph.get(f), x = 0, i, a, w; if (!m) glyph.set(f, m = new Map()); for (i = 0; i < t.length; i++) { a = t.charAt(i); if (/[\ud800-\udbff\u0300-\u0eff\u200d]/.test(a)) { pen.font = f; return pen.measureText(t).width; } w = m.get(a); if (w === undefined) { pen.font = f; m.set(a, w = pen.measureText(a).width); } x += w; } return x; }
  /* the signs a reader sees: an emoji or a letter with its accent is one. Scripts whose letters join get no room between letters */
  var JOINED = /[\u0600-\u08ff\u0900-\u0dff]/, parter = typeof Intl === 'object' && Intl.Segmenter ? new Intl.Segmenter() : null; function signs(t) { return /^[\x20-\x7e]*$/.test(t) ? t.split('') : parter ? Array.from(parter.segment(t), function (a) { return a.segment; }) : Array.from(t); }
  /* how wide each name is: worked out once, without drawing */
  function measure(q, o) {
    var lk = q.lk || PLAIN, z = size(q, o), raw = lk.text || q.text, text = lk.caps ? raw.toUpperCase() : raw, second = lk.second == null ? q.of && q.of.second || '' : String(lk.second), gap = JOINED.test(text) ? 0 : +lk.spacing || 0, edge = lk.edgeWidth == null ? 2 : Math.max(0, +lk.edgeWidth), plate = lk.plate ? Math.round(z * .4) : 0, face = 'px ' + (lk.font ? /^[\w -]+$/.test(lk.font) ? '"' + lk.font + '",' : lk.font + ',' : '') + STOCK,
      k = (q.big ? 'b' : 'n') + z + (lk.weight || '') + (lk.italic ? 'i' : '') + (lk.font || gap || edge !== 2 || plate || second || lk.shadow ? '/' + [lk.font, gap, edge, plate, second, lk.shadow ? 1 : 0, lk.secondSize].join('/') : '') + '|' + text, s = sizes.get(k); if (s) return s; if (sizes.size > 6000) sizes.clear(); if (!pen) pen = document.createElement('canvas').getContext('2d');
    var two = split(text), slant = lk.italic ? 'italic ' : '', f1 = slant + (lk.weight || (q.big ? 700 : 600)) + ' ' + z + face, f2 = slant + '500 ' + (z - 2) + face, name = two[0].length > 34 && !lk.text ? two[0].slice(0, 33) + '\u2026' : two[0], x, at, z3 = Math.round(z * (+lk.secondSize || .85) * 2) / 2, f3 = '600 ' + z3 + face, w3 = 0, pad = Math.ceil(Math.max(4, edge + 2, lk.shadow ? edge + 7 : 0)), high;
    x = gap ? signs(name).reduce(function (w, a) { return w + wide(a, f1) + gap; }, 0) : wide(name, f1); at = x + z * .35; if (two[1]) x = at + wide(two[1], f2);   /* the widths of single letters added up: quick, and at most a hair too wide */
    if (second) w3 = wide(second, f3); high = z + (second ? z3 * 1.15 : 0) + plate * .9;   /* high: the height used to keep names apart, measured like a letter size */
    s = { key: k, name: name, tail: two[1], second: second, f1: f1, f2: f2, f3: f3, at: at, cut: null, n: name.length + two[1].length, wn: x, w3: w3, gap: gap, edge: edge, plate: plate, pad: pad, z: high, zl: z, z3: z3, w: Math.max(x, w3) + 2 * plate, h: high === z && pad === 4 ? z * 1.6 : high * 1.2 + 2 * pad, time: Math.min(O.longest, O.base + O.letter * (name.length + two[1].length)) }; sizes.set(k, s); return s;
  }
  /* where each letter ends: only for names that are shown */
  function letters(m) {
    var cut = m.cut = [], c = pen, row = function (t, f, from) { c.font = f; var all = wide(t, f), k = c.measureText(t).width / (all || 1), x = 0, i; for (i = 0; i < t.length; i++) cut.push(from + (x += wide(t.charAt(i), f)) * k); };
    if (m.second || m.plate || m.gap) { for (var i = 1; i <= m.n; i++) cut.push(m.w * i / m.n); return; } row(m.name, m.f1, 0); if (m.tail) row(m.tail, m.f2, m.at);
  }
  /* a name is drawn once, with its outline, into a small picture that later frames copy */
  function picture(s, o) {
    var q = s.q, m = s.m, lk = s.lk || PLAIN, front = lk.color || o.fg, back = lk.edge || o.bg; if (s.cv && s.pm === m && s.worn === lk && s.front === front && s.ink === q.ink && s.bg === back && s.dpr === o.dpr) return s.cv;
    var k = m.key + '|' + q.ink + '|' + front + '|' + back + o.dpr + (lk.plate || lk.shadow || lk.secondColor ? '|' + [lk.plate, lk.plateRound, lk.shadow, lk.secondColor].join() : ''), cv = art.get(k);
    if (!cv) {
      if (spent > 1.5) { behind = true; return s.cv; }   /* many names changed at once: a few are written anew in each picture, the others wait in their old look, a new one waits one picture */
      var t0 = performance.now(); if (art.size > 700) { var used = new Set(), left_ = 350; live.forEach(function (s) { used.add(s.cv); }); art.forEach(function (v, key) { if (left_-- > 0 && !used.has(v)) art.delete(key); }); } if (!m.cut) letters(m); cv = document.createElement('canvas'); cv.sc = Math.min(o.dpr, 2000 / (m.w + 2 * m.pad), 2000 / m.h);   /* a huge name gets a picture that still fits on a graphics chip's sheet */
      cv.width = Math.ceil((m.w + 2 * m.pad) * cv.sc); cv.height = Math.ceil(m.h * cv.sc);
      var c = cv.getContext('2d'), z = m.zl, top = (m.h - m.z * 1.2) / 2 + m.plate * .54, y = m.second || m.plate ? top + z * .6 : m.h / 2, X = m.pad + (m.w - m.wn) / 2; c.scale(cv.sc, cv.sc); c.textBaseline = 'middle'; c.lineJoin = 'round';
      if (m.plate) { var px = m.pad, py = (m.h - m.z * 1.2) / 2, pw = m.w, ph = m.z * 1.2, pr = Math.min(ph / 2, lk.plateRound == null ? 4 : +lk.plateRound); c.fillStyle = lk.plate; c.beginPath(); c.moveTo(px + pr, py); c.arcTo(px + pw, py, px + pw, py + ph, pr); c.arcTo(px + pw, py + ph, px, py + ph, pr); c.arcTo(px, py + ph, px, py, pr); c.arcTo(px, py, px + pw, py, pr); c.closePath(); c.fill(); }
      var put = function (t, f, x, y, ink, a) {
        c.font = f; var g = f === m.f1 ? m.gap : 0, each = function (how) { if (!g) return c[how](t, x, y); for (var i = 0, u = x, l = signs(t); i < l.length; i++) { c[how](l[i], u, y); u += wide(l[i], f) + g; } };
        if (lk.shadow) { c.save(); c.shadowColor = lk.shadow; c.shadowBlur = 4 * o.dpr; c.shadowOffsetY = 1.5 * o.dpr; c.fillStyle = ink; each('fillText'); c.restore(); }
        if (m.edge) { c.strokeStyle = back; c.lineWidth = m.edge * 2; c.globalAlpha = .92; each('strokeText'); } c.globalAlpha = a; c.fillStyle = ink; each('fillText'); c.globalAlpha = 1;
      };
      if (m.tail) put(m.tail, m.f2, X + m.at, y, q.ink || front, q.ink ? 1 : .7); if (m.second) put(m.second, m.f3, m.pad + (m.w - m.w3) / 2, y + z * .6 + m.z3 * .62, lk.secondColor || front, 1); put(m.name, m.f1, X, y, front, 1); art.set(k, cv); spent += performance.now() - t0;
    }
    s.ink = q.ink; s.front = front; s.bg = back; s.dpr = o.dpr; s.worn = lk; s.pm = m; return s.cv = cv;
  }
  /* a thin line from a dot to a name that was moved away from it by hand, kept as a small picture like the names */
  function string(c, q, b, o) {
    var x = Math.max(b.x - b.w / 2 + 2, Math.min(b.x + b.w / 2 - 2, q.x)), y = Math.max(b.y - b.h / 2 + 1, Math.min(b.y + b.h / 2 - 1, q.y)), dx = x - q.x, dy = y - q.y, d = Math.hypot(dx, dy), cut = q.r + 1; if (d < 16) return; var ink = q.lk && q.lk.color || o.fg, k = 'line' + Math.round(dx) + ',' + Math.round(dy) + ink + o.dpr, cv = art.get(k), w = Math.abs(dx) + 4, h = Math.abs(dy) + 4;
    if (!cv) { cv = document.createElement('canvas'); cv.width = Math.ceil(w * o.dpr); cv.height = Math.ceil(h * o.dpr); var g = cv.getContext('2d'), x0 = dx < 0 ? w - 2 : 2, y0 = dy < 0 ? h - 2 : 2; g.scale(o.dpr, o.dpr); g.strokeStyle = ink; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x0 + dx * cut / d, y0 + dy * cut / d); g.lineTo(x0 + dx, y0 + dy); g.stroke(); art.set(k, cv); }
    c.drawImage(cv, Math.min(q.x, x) - 2, Math.min(q.y, y) - 2, cv.width / o.dpr, cv.height / o.dpr);
  }
  function left(x, r, w, side) { if (side > 10) return x - w / 2 + (side < 13 ? 1 : -1) * w * .25; if (side > 7) return x - w / 2; if (side > 3) return side < 6 ? x + r * .7 + 2 : x - r * .7 - 2 - w; return side === 0 ? x + r + 3 : side === 1 ? x - r - 3 - w : x - w / 2; }
  function mid(y, r, z, side) { if (side > 10) side = side & 1 ? 2 : 3; if (side > 7) return side === 8 ? y : side === 9 ? y + z * 1.5 : y - z * 1.5; if (side > 3) return side & 1 ? y + r * .5 + z * .5 : y - r * .5 - z * .5; return side === 2 ? y - r - 3 - z * .55 : side === 3 ? y + r + 3 + z * .55 : y; }
  function nudge(x, w, W, stay) { var n = stay ? 1e4 : O.lean, a = x < 2 ? Math.min(2, x + n) : 2, b = W - 2 - w > x - n ? W - 2 - w : x - n; return Math.max(a, Math.min(x, b)); }   /* a name may lean in from the edge a little */
  /* the box of a name, by its middle, now (x, y) and where it is going (X, Y) */
  function boxOf(q, m, side, W) { if (side === 15 && !q.off) side = 0; if (side === 15) return { x: q.x + q.off[0], y: q.y + q.off[1], X: q.gx + q.off[0], Y: q.gy + q.off[1], w: m.w + 4, h: m.z * 1.2 }; return { x: nudge(left(q.x, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, y: mid(q.y, q.r, m.z, side), X: nudge(left(q.gx, q.r, m.w, side), m.w, W, q.stay) + m.w / 2, Y: mid(q.gy, q.r, m.z, side), w: m.w + 4, h: m.z * 1.2 }; }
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
    seen = o; spent = 0; behind = false; var gap = o.now - last, dt = Math.min(50, Math.max(0, gap)), jump = gap > 600, asked = typeof items === 'function', moving = false, list = null, due = jump || o.now - tickAt >= O.every; last = o.now;
    if (!asked) {
      list = items; var by = new Map();
      items.forEach(function (q) {
        by.set(q.id, q); if (q.gx !== undefined) return;
        var m = pace.get(q.id); if (!m || m.at < o.now - 200) { pace.set(q.id, { x: q.x, y: q.y, vx: 0, vy: 0, at: o.now }); q.gx = q.x; q.gy = q.y; return; }
        if (dt) { var e = Math.min(1, dt / 110); m.vx += ((q.x - m.x) / dt - m.vx) * e; m.vy += ((q.y - m.y) / dt - m.vy) * e; } m.x = q.x; m.y = q.y; m.at = o.now; q.gx = q.x + clip(m.vx * 400); q.gy = q.y + clip(m.vy * 400);
      });
      live.forEach(function (s, id) { var q = by.get(id); if (q) { q.big = s.q.big; s.q = q; } if ((!q || q.hold === false) && s.want) { s.want = 0; tally.gone++; } });   /* a name keeps the size it came in with */
    } else live.forEach(function (s, id) { if (o.at(id, s.q) === false && s.want) { s.want = 0; tally.gone++; } });
    if (due) { tickAt = o.now; if (o.plan) o.plan({ live: live, tally: tally, measure: function (q) { return measure(q, o); }, dress: function (q) { q.lk = undefined; return asks ? dress(q) : PLAIN; }, box: function (q, m, side) { return boxOf(q, m, side, o.w); }, O: O, enter: function (made) { enter(made, o, 1); } }); else choose(list || items(), o, jump, asked); }
    if (o.pass) { var row = []; live.forEach(function (s) { if (s.a) { var b = boxNow(s.q, s, o); row.push([s, b.x, b.y, b.w / 2, b.h / 2]); } });
      row.forEach(function (a, i) { var hit = false, j, b, s = a[0], to; for (j = 0; j < i && !hit; j++) { b = row[j]; hit = Math.abs(a[1] - b[1]) < a[3] + b[3] - 4 && Math.abs(a[2] - b[2]) < a[4] + b[4] - 3; } to = hit ? O.faint : 1; if (s.dim !== to) { s.dim += Math.max(-dt / 90, Math.min(dt / 160, to - s.dim)); moving = true; } }); }
    live.forEach(function (s, id) {
      var q = s.q, m = s.m, n = m.n; if (s.side === 15 && !q.off) s.side = 0; if (s.want) { if (o.now >= s.at) s.a = Math.min(1, s.a + dt / m.time); } else s.a = Math.max(0, s.a - (s.rate || O.fold) * dt / m.time);
      if (s.a !== s.want) moving = true; if (!s.want && !s.a) { if (s.rest > o.now) { moving = true; return; } live.delete(id); if (q.stay) { moving = true; tickAt = -1e9; } return; } if (!s.a) return;
      var a = picture(s, o); if (!a) { s.a = 0; moving = true; return; } var k = o.dpr, g = s.sms ? rest(s, o.now) : 0, p = s.pm, x = (s.side === 15 ? q.x + q.off[0] - m.w / 2 : nudge(left(q.x, q.r, m.w, s.side), m.w, o.w, q.stay)) + (m.w - p.w) / 2 - p.pad + s.ox * g, ym = (s.side === 15 ? q.y + q.off[1] : mid(q.y, q.r, m.z, s.side)) + s.oy * g, y = ym - p.h / 2, W = a.width, H = a.height, K = a.sc; if (!p.cut) letters(p); /* a name at rest sits on whole screen dots (sharp). It slides off them when it starts to move and back on after a short rest: rounding at once shows as shaking at the start and end of a zoom */
      s.still = Math.abs(q.x - s.px) + Math.abs(q.y - s.py) < .02 ? s.still + dt : 0; s.px = q.x; s.py = q.y; if (s.sit < 0 || jump) { s.sit = 1; s.off = false; s.jx = null; }
      if (!s.still && s.sit) s.off = true; if (s.jx === null || s.still && !s.off) { if (s.jx === null || Math.abs(s.sx - x) > .6 / k || Math.abs(s.sy - y) > .6 / k) { s.sx = Math.round(x * k) / k; s.sy = Math.round(y * k) / k; } s.jx = s.sx - x; s.jy = s.sy - y; }
      if (s.off) { s.sit = Math.max(0, s.sit - dt / 220); if (!s.sit) s.off = false; } else if (s.sit < 1 && s.still > 120) s.sit = Math.min(1, s.sit + dt / 260); if (s.sit < 1 || s.off) moving = true; var u_ = s.sit * s.sit * (3 - 2 * s.sit); x += s.jx * u_; y += s.jy * u_; if (s.sms) { moving = true; if (!g) s.sms = s.ox = s.oy = 0; }
      if (s.side === 15 && !q.of.wide) { c.globalAlpha = s.a * s.dim; string(c, q, boxNow(q, s, o), o); } if (s.a >= 1) { c.globalAlpha = s.dim; c.drawImage(a, x, y, W / K, H / K); return; }
      if (still && still.matches) { c.globalAlpha = s.a * s.dim; c.drawImage(a, x, y, W / K, H / K); return; }   /* less motion asked for: only fade */
      /* each letter fades up over the time of five letters while it slides the last few pixels into place */
      var head = s.a * (n + 5), full = Math.max(0, Math.floor(head - 5)), from = function (j) { return j <= 0 ? 0 : (p.pad + p.cut[Math.min(p.cut.length, j) - 1]) * K; };
      if (full) { var wide = full >= n ? W : from(full); c.globalAlpha = s.dim; c.drawImage(a, 0, 0, wide, H, x, y, wide / K, H / K); }
      for (var j = full; j < n && j < head; j++) { var u = Math.min(1, (head - j) / 5), x0 = from(j), x1 = j === n - 1 ? W : from(j + 1); if (x1 <= x0) continue; c.globalAlpha = u * u * (3 - 2 * u) * s.dim; c.drawImage(a, x0, 0, x1 - x0, H, x + x0 / K - 5 * (1 - u), y, (x1 - x0) / K, H / K); }
    });
    c.globalAlpha = 1; return moving || behind;
  }
  if (O.look) { asks = O.look; }
  function choose(list, o, jump, asked) {
    var now = o.now, ahead = o.ahead || 400, reach = o.reach || 2.5, blocks = (o.keepOff || []).map(function (b) { var x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return { x: x, y: y, X: x, Y: y, w: b[2] - b[0], h: b[3] - b[1] }; }), used = blocks.slice(), dots = null, made = [], on = 0, ready = 0, fresh = O.measure, order = [];
    if (asked) { var has = new Set(list.map(function (q) { return q.id; })); live.forEach(function (s, id) { if (s.want && !has.has(id)) list.push(s.q); }); }   /* a showing name is judged even when the list leaves it out */
    list.forEach(function (q) { q.top = 0; var s = live.get(q.id); if (asked && s) { q.big = s.q.big; s.q = q; } q.lk = undefined; if (asks) { if (dress(q) === null) { if (s && s.want) { s.want = 0; s.rest = 0; tally.gone++; } return; } } if (s && s.want && s.lk !== q.lk) { s.lk = q.lk; s.m = measure(q, o); } if (q.hold === false) return; if (q.gx === undefined) { q.gx = q.x; q.gy = q.y; } q.f = O.first && s && s.want && q.p < 500 ? 500 + q.p : q.p + (s && s.want ? 6 + q.p * O.keep + (now - s.born < O.young ? 300 : 0) : 0); order.push(q); });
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
    enter(made, o, reach); tally.shown = on;
  }
  /* written in reading order, one after another, each once the names it replaces are gone */
  function enter(made, o, reach) {
    var now = o.now;
    made.sort(function (a, b) { return Math.round((a[2].Y - b[2].Y) / 30) || a[2].X - b[2].X; });
    made.forEach(function (a, j) {
      var wait = 0; live.forEach(function (s) { if (!s.want && s.a) { var g = s.a * s.m.time / (s.rate || O.fold), q = s.q; if (g > wait && meet(boxOf(q, s.m, s.side, o.w), a[2], 0, reach) < Infinity) wait = g; } });
      live.set(a[0].id, { a: 0, want: 1, born: now, at: now + Math.max(wait, j * O.pace), side: a[2].side, q: a[0], m: a[1], rest: 0, over: a[2].over, ox: 0, oy: 0, sat: -1e9, sms: 0, lk: a[0].lk, px: 0, py: 0, still: 0, sit: -1, off: false, jx: null, jy: 0, cv: null, pm: null, worn: null, dim: 1 }); tally.born++;
    });
  }
  /* the room of every name that shows, where it is and where it is going: [[x1, y1, x2, y2]], for whatever else is drawn on the map */
  function boxes() { var l = []; if (seen) live.forEach(function (s) { if (!s.want || !s.q) return; var b = boxNow(s.q, s, seen); l.push([b.x - b.w / 2, b.y - b.h / 2, b.x + b.w / 2, b.y + b.h / 2]); if (Math.abs(b.X - b.x) + Math.abs(b.Y - b.y) > 2) l.push([b.X - b.w / 2, b.Y - b.h / 2, b.X + b.w / 2, b.Y + b.h / 2]); }); return l; }
  return { wake: function () { tickAt = -1e9; }, refresh: function () { sizes.clear(); glyph.clear(); art.clear(); asked1.clear(); live.forEach(function (s) { s.worn = null; }); tickAt = -1e9; }, hit: function (x, y, more) { var g = null, best = more || 0; if (seen) live.forEach(function (s, id) { if (!s.want || !s.q) return; var b = boxNow(s.q, s, seen), d = Math.max(Math.abs(x - b.x) - b.w / 2, Math.abs(y - b.y) - b.h / 2, 0); if (d <= best) { best = d; g = { id: id, x: b.x, y: b.y, w: b.w, h: b.h, side: s.side, dot: [s.q.x, s.q.y] }; } }); return g; }, draw: draw, look: function (f) { asks = typeof f === 'function' ? f : null; asked1.clear(); tickAt = -1e9; }, wide: function (q, o) { return measure(q, o).w; }, clear: function () { live.clear(); pace.clear(); last = tickAt = 0; }, tally: tally, boxes: boxes, shown: function () { return Array.from(live).filter(function (x) { return x[1].want; }).map(function (x) { return x[0]; }); } };
}
/** Place names for a map that pans and zooms. places: [{ text, x, y (flat map units), p (importance, below 500; 40 * log10(people) works well), r, ink,
 *  wide, tall (map units: for the name of an area, written in its middle and only when it fits; a tall area may move its name one line) }], most important first.
 *  draw(c, view, o): view is { x, y (map place at the middle of the screen), k (pixels per map unit) }, o as above without items. Call it every frame; it returns true while a name is still changing or the map has just moved. */
CalmLabels.map = function (places, opt) {   /* opt also takes map (a name for this map, kept in saved files), ready (stored ranges()), toPlace and toMap (from map units to units all your maps share, and back), changed (called after every change by hand), wait (.5: seconds of a zoom a name must outlast before it is let in), last (1: seconds it must stay inside the picture), sides, gap, ranges (false: as in 0.4.0) */
  if (!opt || opt.ranges !== false) return steady(places, opt);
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
  return { draw: draw, look: names.look, clear: function () { names.clear(); was = null; }, shown: names.shown, boxes: names.boxes, tally: names.tally };
};
/* Names on a map that pans and zooms, from zooms worked out ahead (CalmLabels.ranges), with looks, rules and changes made by hand. See CalmLabels.map. */
function steady(places, opt) {
  var P = Object.assign({ wait: .5, last: 1, settle: 250, gap: 0, seats: true, work: 1e5, map: '', sides: [0, 1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14] }, opt), GEO = /^(font|px|size|weight|italic|caps|spacing|edgeWidth|plate|second|secondSize|text|show|off|at|from|to|by|small|large|kept)$/, PLAIN = {}, LN = Math.LN2;
  var names = CalmLabels(Object.assign({ keep: .05, lean: 0, every: 60, letter: 17, pace: 12 }, opt, { look: worn })), core = null, was = null, view = null, size = null, vx = 0, vy = 0, vk = 0, hot = 0;
  /* S holds everything a person has set. It is never changed in place, so that a step back is the S from before */
  var S = { style: {}, kinds: {}, rules: [], names: {}, added: [] }, past = [], next = [], ruled = null, ask = P.look || null, base = { style: null, kinds: {} }, HOST = P.host ? Object.assign({ place: none, values: none, box: none, hit: none, usual: function () { return {}; }, find: function () { return []; }, spot: function (x, y) { return [x, y]; } }, P.host) : null, all = places.slice(), eff = [], qs = [], byKey = new Map(), spans = new Map(), sorted = null, plain = [], states = null, R = null, job = null, done = false, scale = 1, pause = 0, way = 0, held = -1, heldKey = null, ready = P.ready ? { key: P.ready.key, from: thaw(P.ready.from, Float32Array, Infinity), side: thaw(P.ready.side, Uint8Array, 0), lost: P.ready.lost } : null, reach = [200, 40];
  /* stored zooms, also when they went through a file as plain text: there the rows are plain objects, and `never` has become null */
  function thaw(a, T, none) { if (a instanceof T) return a; var n = a ? a.length === undefined ? Object.keys(a).length : a.length : 0, b = new T(n), i; for (i = 0; i < n; i++) b[i] = a[i] == null ? none : a[i]; return b; }
  function none() { return null; }
  function keyOf(s) { return String(s.key != null ? s.key : s.text + '@' + (+s.x).toFixed(4) + ',' + (+s.y).toFixed(4)); }
  function plainly(x) { x = String(x).toLowerCase(); if (/[^ -~]/.test(x)) x = x.normalize('NFD').replace(/[\u0300-\u036f\u2019]/g, ''); return x.replace(/[,.']/g, '').replace(/[-\/]/g, ' ').replace(/\bsaint\b/g, 'st').replace(/\bfort\b/g, 'ft').replace(/\bmount\b/g, 'mt').replace(/\bd (?=[aeiou])/g, 'd').replace(/ +/g, ' '); }
  function spot(a) { return P.toMap ? P.toMap(a) : a; }
  /* how many map units one shared unit is, at a place: a zoom kept in a file means the same on another map */
  function grain(a) { if (!P.toMap) return 1; var e = 1e-3, p = P.toMap(a), q = P.toMap([a[0] + e, a[1]]); return Math.hypot(q[0] - p[0], q[1] - p[1]) / e || 1; }
  function lay(i) {   /* the place as it stands after changes by hand */
    var s = all[i], e = S.names[keyOf(s)], a = Object.assign({}, s, { i: i }), p, q; if (e && e.at) { p = spot(e.at); a.x = p[0]; a.y = p[1]; } a.by = e && (e.at || e.off) ? 1 : 0; a.force = e && e.show === 'always' || s.added ? 1 : 0; a.stay = e && e.stay && !a.force && !a.by ? e.stay / grain([0, 0]) : 0; a.bold = false; a.soft = s.added && a.force && !(e && e.show === 'always'); a.from = e && e.from || !(e && e.show === 'always') && s.from || 0; a.to = e && e.to || Infinity; eff[i] = a;
    q = qs[i] || (qs[i] = { id: i, p: s.p || 0, text: s.text, ink: s.ink, size: s.size || 12, x: 0, y: 0, gx: 0, gy: 0 }); q.r = s.wide || s.free ? 0 : s.r || 2; q.of = a; q.off = e && e.off || null; return a;
  }
  function place(i) { var p = all[i].p || 0, a = 0, b = sorted.length, m; while (a < b) { m = a + b >> 1; if ((all[sorted[m]].p || 0) >= p) a = m + 1; else b = m; } sorted.splice(a, 0, i); }
  function layAll() { var old = all.length > places.length || byKey.size ? places.length : 0, n; if (old) for (n = old; n < all.length; n++) byKey.delete(keyOf(all[n])); spans.clear(); plain.length = Math.min(plain.length, places.length); states = null; all = places.concat(S.added.map(function (a) { var p = spot(a.at), b = Object.assign({ p: 200 }, a, { x: p[0], y: p[1], added: true }); if (b.from) b.from /= grain(a.at); if (!b.dot) b.free = true; return b; })); eff.length = all.length; if (qs.length > all.length) qs.length = all.length; if (sorted) { sorted = sorted.filter(function (i) { return i < places.length; }); for (n = places.length; n < all.length; n++) place(n); } all.forEach(function (s, i) { if (i < old) return; if (qs[i] && qs[i].text !== s.text) qs[i] = null; byKey.set(keyOf(s), i); lay(i); }); held = heldKey === null ? -1 : index(heldKey); }
  function light(c) { var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c), f = function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= .04 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }, h; if (!m) return -1; h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return .2126 * f(0) + .7152 * f(2) + .0722 * f(4); }
  function kindOf(s) { return s.level || (s.wide ? 'area' : 'place'); }
  /* size follows a number of each place: from `small` to `large` px, between the lowest and the highest 2 in 100 of its kind. Numbers that reach far, such as people, go by how many times more; all others in even steps */
  function valueOf(s, by) { var v = s[by]; if (v === undefined && s.values) v = s.values[by]; return typeof v === 'number' && v === v ? v : NaN; }
  function spanOf(by, kind) {
    var k = kind + '|' + by, g = spans.get(k), v; if (g) return g; v = HOST && HOST.values(kind, by); if (v) v = v.filter(function (x) { return x === x; }); else v = all.filter(function (s) { return kindOf(s) === kind; }).map(function (s) { return valueOf(s, by); }).filter(function (x) { return x === x; }); v = Float64Array.from(v).sort();
    var n = v.length, lo = v[Math.floor(n * .02)], hi = v[Math.ceil(n * .98) - 1], far = lo > 0 && v[n - 1] > lo * 50; if (far) { hi = v[n - 1]; lo = Math.log(lo); hi = Math.log(hi); } g = { n: n, lo: lo, hi: hi, far: far }; spans.set(k, g); return g;
  }
  function sized(c, s, layers) {
    var by = c.by, at = -1, px = -1; if (!by || by === 'none') return c; layers.forEach(function (l, i) { if (l && l.by !== undefined) at = i; if (l && (l.px !== undefined)) px = i; }); if (px > at) return c;
    var g = spanOf(by, kindOf(s)), v = valueOf(s, by), a = c.small || 10, b = c.large || 24, t; if (!g.n || v !== v) return HOST ? c : Object.assign({}, c, { px: a }); if (g.far) v = Math.log(Math.max(v, 1e-9)); t = g.hi > g.lo ? Math.max(0, Math.min(1, (v - g.lo) / (g.hi - g.lo))) : .5; return Object.assign({}, c, { px: Math.round((a + (b - a) * t) * 2) / 2 });
  }
  function worn(s, strict) { var c = dressed(s, strict), e; if (!c || !c.by) return c; e = S.names[keyOf(s)]; return sized(c, s, [base.style, base.kinds[kindOf(s)], S.style, S.kinds[kindOf(s)], ruled && ruled(s), ask && ask(s), e]); }
  /* what a name wears: the look of all names, then of its kind, then the rules, then what was set by hand. The last one wins */
  function dressed(s, strict) {
    var e = S.names[keyOf(s)], a = S.kinds[kindOf(s)], r = ruled && ruled(e && e.text ? Object.assign({}, s, { name: e.text }) : s), b = ask && ask(s), hide = ruled && r === null || ask && (b === null || b === false); if ((e && e.show === 'never' || hide && !(e && e.show)) && (strict === true || heldKey === null || keyOf(s) !== heldKey)) return null;
    var c = base.kinds[kindOf(s)], own = Object.assign({}, S.style, a, r, b, e); if (own.color && !own.edge) { var back = c && c.edge || base.style && base.style.edge || size && size.bg, l = light(own.color), m = light(back); if (l >= 0 && m >= 0 && (Math.max(l, m) + .05) / (Math.min(l, m) + .05) < 2.5) return Object.assign({}, base.style, c, own, { edge: l > .2 ? '#111820' : '#ffffff' }); }   /* a chosen color too close to the map's own outline: it gets an outline it can be read on */
    return e || a || r || b || c || base.style || Object.keys(S.style).length ? Object.assign({}, base.style, c, S.style, a, r, b, e) : PLAIN;
  }
  function usual(q, kind) { if (HOST) return Object.assign({}, HOST.usual(kind)); var z = size || {}; return { px: q && q.size || (z.phone ? 12 : 13), weight: 600, color: z.fg, edge: z.bg }; }
  function sidesOf(s) { return s.off || qs[s.i].off ? [15] : HOST && s.by ? [8] : HOST && s.sides && !s.by ? s.sides : s.wide || s.free ? s.tall && !s.by ? [8, 9, 10] : [8] : s.sides || P.sides; }
  /* ---- working the zooms out, a few ms in each picture */
  function sort() { var n = all.length, ps = new Float64Array(n), z; all.forEach(function (s, i) { ps[i] = s.p || 0; }); sorted = all.map(function (s, i) { return i; }); for (z = 1; z < n && ps[z - 1] >= ps[z]; z++); if (z < n) sorted.sort(function (a, b) { return ps[b] - ps[a] || a - b; }); }
  function begin() {
    var n = all.length, first = []; function rank(i) { var s = eff[i]; return (s.p || 0) + (s.force ? 2e6 : 0) + (s.by ? 1e6 : 0); } function by(a, b) { return rank(b) - rank(a) || a - b; }
    for (var z2 = 0; z2 < n; z2++) if (eff[z2].force || eff[z2].by) first.push(z2);
    var order = first.length ? first.sort(by).concat(sorted.filter(function (i) { return !eff[i].force && !eff[i].by; })) : sorted;
    var from = new Float32Array(n).fill(Infinity), side = new Uint8Array(n), shown = shelf(n), boxes = order.map(function (i) { var s = eff[i]; return { x: s.x, y: s.y, i: i }; }), lost = 0;
    var work = CalmLabels.ranges.job(boxes, { gap: P.gap, size: function (b) {
      var s = eff[b.i], q = qs[b.i], m; if (worn(s, true) === null || core.dress(q) === null) return false; m = core.measure(q); b.w = m.w + 4; b.h = HOST ? m.h : m.z * 1.2; if (HOST) far(q, m); b.z = m.z; b.r = q.r; b.off = q.off; b.sides = sidesOf(s); b.force = s.force; b.soft = s.soft; b.stay = s.stay; b.fit = Math.max(s.from, s.wide && !s.by && !s.force ? m.w / (s.wide * .96) : 0); b.room = s.tall ? m.z * 5 / s.tall : Infinity; return true;
    } });
    job = { from: from, side: side, order: order, shelf: shown, lost: 0, at: 0, step: function (n) { var end = work.step(n); for (; job.at < work.at; job.at++) { var i = order[job.at]; from[i] = work.from[job.at]; side[i] = work.side[job.at]; if (boxes[job.at].stay) eff[i].bold = boxes[job.at].soft === true; shown.put(i, from[i], job.at); } job.lost = work.lost; return end; } }; done = false; if (!R) R = job;
  }
  /* which names may show here: a plain grid of the map, in each cell the names that start soonest first */
  function shelf(n) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i, s; for (i = 0; i < n; i++) { s = eff[i]; x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
    var D = Math.max(1e-9, Math.sqrt((x1 - x0) * (y1 - y0) / Math.max(1, n / 12)) || Math.max(x1 - x0, y1 - y0) / Math.max(1, n / 12)), nx = Math.floor((x1 - x0) / D) + 1, ny = Math.floor((y1 - y0) / D) + 1, cells = [], F = new Float32Array(n), rank = new Int32Array(n), out = [];
    return { put: function (i, f, r) { if (!(f < Infinity)) return; var s = eff[i], k = Math.floor((s.y - y0) / D) * nx + Math.floor((s.x - x0) / D), l = cells[k] || (cells[k] = []), a = l.length; F[i] = f; rank[i] = r; l.push(i); while (a > 0 && F[l[a - 1]] > f) { l[a] = l[a - 1]; a--; } l[a] = i; },
      rank: rank, look: function (a, b, c, d, most) { out.length = 0; var u0 = Math.max(0, Math.floor((a - x0) / D)), u1 = Math.min(nx - 1, Math.floor((c - x0) / D)), v1 = Math.min(ny - 1, Math.floor((d - y0) / D)), u, v, l, j; for (v = Math.max(0, Math.floor((b - y0) / D)); v <= v1; v++) for (u = u0; u <= u1; u++) { l = cells[v * nx + u]; if (l) for (j = 0; j < l.length && F[l[j]] <= most; j++) out.push(l[j]); } return out.sort(function (p, q) { return rank[p] - rank[q]; }); } };
  }
  function signature() {   /* what stored zooms depend on. The width of a few letters is in it, so zooms made with another computer's letters are not taken */
    var h = 2166136261, f = function (t) { for (var i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); }; f(JSON.stringify([base, S.style, S.kinds, S.rules, S.names, P.sides, P.gap])); all.forEach(function (s) { f(s.text + s.x + ',' + s.y + ',' + s.p); });
    return ['calm-labels zooms 1', P.map, all.length, (h >>> 0).toString(36), Math.round((HOST ? HOST.measure('Hamburgefonstiv 0123456789', '', Object.assign({}, base.style, S.style), 'place') : core.measure({ id: -1, text: 'Hamburgefonstiv 0123456789', size: 12, lk: Object.assign({}, base.style, S.style) })).w * 4) / 4].join('|');
  }
  /* how far from its dot a name reaches at most, px */
  function far(q, m) { var a = q.off || [0, 0]; reach[0] = Math.max(reach[0], m.w + Math.abs(a[0]) + q.r + 9); reach[1] = Math.max(reach[1], m.h * 1.5 + Math.abs(a[1]) + q.r + 9); }
  /* with a host, the names worked out so far go on until the new zooms have come as far */
  function stale(f) { ready = null; if (R === job) R = HOST && job ? { from: job.from, side: job.side, shelf: job.shelf, lost: job.lost, part: job.at } : null; job = null; done = false; scale = f || 1; pause = 5; }
  function at2(s, v, k, w, h, q) { q.x = (s.x - v.x) * k + w / 2; q.y = (s.y - v.y) * k + h / 2; }
  function on(b, w, h) { return b.x - b.w / 2 >= 2 && b.x + b.w / 2 <= w - 2 && b.y - b.h / 2 >= 0 && b.y + b.h / 2 <= h; }
  function touch(a, b, g) { var w = (a.w + b.w) / 2 + g, h = (a.h + b.h) / 2 + g; return Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < h || Math.abs(a.X - b.X) < w && Math.abs(a.Y - b.Y) < h; }
  function draw(c, v, o) {
    var k = v.k, w = o.w, h = o.h, dt = 0, e; if (was && o.now > was.t && o.now - was.t < 300) { dt = o.now - was.t; e = Math.min(1, dt / 60); vx += ((v.x - was.x) / dt - vx) * e; vy += ((v.y - was.y) / dt - vy) * e; vk += (Math.log2(k / was.k) / dt - vk) * e; } else if (!was || o.now !== was.t) vx = vy = vk = hot = 0; was = { t: o.now, x: v.x, y: v.y, k: k }; view = v; size = o;
    /* hot: how fast the zoom was just now. It cools down in about a quarter of a second, so a map that only turns around does not count as resting */
    hot = Math.max(Math.abs(vk), hot * Math.exp(-dt / P.settle)); if (hot < 2e-5) hot = 0; way = Math.abs(vk) >= hot ? vk : way < 0 ? -hot : hot; var moving = Math.abs(vk) * 4e4 + (Math.abs(vx) + Math.abs(vy)) * 400 * k > .3; if (!moving) vx = vy = vk = 0;
    /* where the camera will be in A ms, at its present speed: along the curve of a zoom about a point, and never past the widest and the closest view */
    function soon(A, vk) { var K = k * Math.pow(2, vk * A), L = K; if (o.min) K = Math.max(Math.min(k, o.min), K); if (o.max) K = Math.min(Math.max(k, o.max), K); var g = Math.abs(vk) > 1e-6 ? K === L ? (1 - Math.pow(2, -vk * A)) / (vk * LN) : (1 - k / K) / (vk * LN) : A; return { x: v.x + vx * g, y: v.y + vy * g, k: K }; }
    var near = soon(400, vk), then = soon(P.last * 1000, way), sure = k * Math.pow(2, -hot * P.wait * 1000), fast = (Math.abs(vx) + Math.abs(vy)) * k * 1000 / Math.min(w, 700) > .9;
    function put(i, q) { var s = eff[i]; at2(s, v, k, w, h, q); q.gx = (s.x - near.x) * near.k + w / 2; q.gy = (s.y - near.y) * near.k + h / 2; }
    function plan(now) {
      core = now; if (!R) return; var live = core.live, made = [], late = [], seats = [], others = null, off = o.keepOff || [], from = R.from, f = R === job ? 1 : scale, n, i, s, q, m, b, x, y, T;
      function covered(b) { return off.some(function (r) { return b.x + b.w / 2 > r[0] && b.x - b.w / 2 < r[2] && b.y + b.h / 2 > r[1] && b.y - b.h / 2 < r[3]; }); }
      function gone(l) { l.want = 0; l.rest = 0; core.tally.gone++; }
      function own(i) { return qs[i].off ? 15 : eff[i].by ? 8 : i >= R.side.length || R.side[i] === 15 ? eff[i].wide || eff[i].free ? 8 : 0 : R.side[i]; }
      /* names put somewhere by hand, and the one being changed now: the others leave their room at once, before the new zooms are ready */
      var firm = []; function bold(i) { var s = eff[i]; return i === held || s.by || s.force || s.stay && k >= s.stay * .99 && (job || !done || s.bold); } live.forEach(function (l, i) { if (l.want && i < all.length && bold(i)) firm.push(i, null); });
      function firmly(b, i) { for (var j = 0; j < firm.length; j += 2) { if (firm[j] === i || bold(i)) continue; if (!firm[j + 1]) { var l = live.get(firm[j]); firm[j + 1] = core.box(l.q, l.m, l.side); } if (touch(b, firm[j + 1], -1)) return true; } return false; }
      live.forEach(function (l, i) {
        if (!l.want) return; var q = l.q, lk, T, b; if (i >= all.length || q !== qs[i]) return gone(l); lk = core.dress(q); if (lk === null && i !== held) return gone(l); if (l.lk !== lk && lk) { l.lk = lk; l.m = core.measure(q); } if (q.off || eff[i].by) l.side = own(i); else if (l.side === 15) l.side = own(i);
        if (i === held) return; T = i < from.length ? from[i] * f : eff[i].from; if (eff[i].stay) T = Math.min(T, eff[i].stay); b = core.box(q, l.m, l.side);
        if (k < T * .9999 || k >= eff[i].to) { gone(l); l.rate = Math.max(core.O.fold, Math.min(core.O.fold * core.O.rush, vk < 0 && k < T ? l.a * l.m.time / Math.max(40, Math.log2(T / k) / vk) : 0)); }
        else if (covered(b) || (moving ? b.x + b.w / 2 < 0 || b.x - b.w / 2 > w || b.y + b.h / 2 < 0 || b.y - b.h / 2 > h : !hot && !eff[i].by && !on(b, w, h))) { gone(l); l.rate = core.O.fold; }
        else if (firm.length && firmly(b, i)) { gone(l); l.rate = core.O.fold * 1.5; }
        else if (l.side !== own(i)) seats.push(l);
      });
      var here = R.shelf.look(v.x - (w / 2 + 200) / k, v.y - (h / 2 + 40) / k, v.x + (w / 2 + 200) / k, v.y + (h / 2 + 40) / k, Math.min(sure, then.k) / f);
      for (n = held >= 0 && !live.has(held) ? -1 : 0; n < here.length && made.length < 24; n++) {
        i = n < 0 ? held : here[n]; if (i >= all.length) continue; T = i < from.length ? from[i] * f : eff[i].from; if (eff[i].stay) T = Math.min(T, eff[i].stay); s = eff[i]; if (i !== held && (sure < T || then.k < T || k >= s.to) || live.has(i)) continue; x = (s.x - v.x) * k + w / 2; if (x < -200 || x > w + 200) continue; y = (s.y - v.y) * k + h / 2; if (y < -40 || y > h + 40 || fast && R.shelf.rank[i] > 12 && s.p < 260) continue;
        q = qs[i]; if (core.dress(q) === null) continue; put(i, q); m = core.measure(q); b = core.box(q, m, b_ = own(i));
        if (i !== held && (!on(b, w, h) || covered(b))) { if (!moving && !hot && P.seats && !s.wide && !s.by && !s.free && x > 0 && x < w && y > 0 && y < h) late.push([q, m]); continue; }
        if ((moving || hot) && i !== held) { x = (s.x - then.x) * then.k + w / 2 + b.x - q.x; y = (s.y - then.y) * then.k + h / 2 + b.y - q.y; if (x - b.w / 2 < 0 || x + b.w / 2 > w || y - b.h / 2 < 0 || y + b.h / 2 > h) continue; }
        if (firm.length && firmly(b, i)) continue; b.side = b_; made.push([q, m, b]); if (bold(i)) firm.push(i, b);
      }
      var b_;
      /* a name whose own side is cut off by the edge of the screen takes another side while the map rests, if one is free. When a neighbor needs that room it glides to its own side */
      if (late.length || seats.length) {
        others = made.map(function (a) { return a[2]; }); live.forEach(function (l, i) { if (l.want && l.side === own(i)) others.push(core.box(l.q, l.m, l.side)); });
        seats.forEach(function (l) { var b = core.box(l.q, l.m, l.side), u = core.box(l.q, l.m, own(l.q.id)); function free(b) { return !others.some(function (u) { return touch(b, u, 0); }); } if (free(b)) { others.push(b); return; } if (on(u, w, h) && !covered(u) && free(u)) { l.ox = b.x - u.x; l.oy = b.y - u.y; l.side = own(l.q.id); l.sat = o.now; l.sms = core.O.slide; core.tally.slid++; others.push(u); } else gone(l); });
        late.forEach(function (a) { for (var z = 0, d = sidesOf(a[0].of), b; z < d.length; z++) { b = core.box(a[0], a[1], d[z]); if (on(b, w, h) && !covered(b) && !others.some(function (u) { return touch(b, u, P.gap); })) { b.side = d[z]; others.push(b); made.push([a[0], a[1], b]); return; } } });
      }
      core.enter(made);
    }
    /* while changes keep coming, such as from a slider, the zooms at hand are used. The new ones are worked out a few pictures after the last change */
    if (core && !job && !done && !(R && pause-- > 0)) { if (ready && ready.key === signature()) { R = { from: ready.from, side: ready.side, lost: ready.lost || 0, shelf: shelf(all.length) }; all.forEach(function (s, i) { R.shelf.put(i, R.from[i], i); }); done = true; scale = 1; } else if (!sorted) { sort(); if (all.length < 5000) begin(); } else begin(); }
    if (job && !done && job.step(P.work)) done = true; if (job && done && R !== job && !(moving || hot)) { R = job; scale = 1; names.wake(); } if (job && done && R === job) { job = null; names.wake(); }
    return names.draw(c, function () { return []; }, Object.assign({}, o, { plan: plan, at: function (i, q) { if (i >= all.length) return false; put(i, q); return i === held || q.x > -200 && q.x < w + 200 && q.y > -40 && q.y < h + 40 || !!q.off; } })) || moving || hot > 0 || !done;
  }
  /* ---- changes by a person. One change is one step back; `more` adds it to the step before, such as the many small moves of one drag */
  function apply(n) { var o = S; S = n; if (o.rules !== n.rules) ruled = n.rules.length ? CalmLabels.rules(n.rules) : null; if (o.added !== n.added) layAll(); if (o.names !== n.names) { for (var k in Object.assign({}, o.names, n.names)) if (o.names[k] !== n.names[k] && byKey.has(k)) lay(byKey.get(k)); } names.look(worn); }
  function change(n, more, geo, grow) {
    if (!more || !past.length) { past.push(S); if (past.length > 200) past.shift(); } next = []; var b = grow && core && R ? widths() : null; apply(n); if (geo) { var f = scale; if (b) { var g = 0; b.forEach(function (a, i) { if (core.dress(qs[i]) === null) return; var m = core.measure(qs[i]); g = Math.max(g, m.w / a[0], m.z / a[1]); }); f *= g || 1; } stale(f); } tell();
  }
  function widths() { var b = new Map(); core.live.forEach(function (l, i) { if (l.want && qs[i]) b.set(i, [l.m.w, l.m.z]); }); return b; }
  function tell() { if (P.changed) P.changed(); }
  function merge(a, b) { var c = Object.assign({}, a, b); for (var k in c) if (c[k] === null || c[k] === undefined || c[k] === '') delete c[k]; return c; }
  function geo(c) { return !c || Object.keys(c).some(function (k) { return GEO.test(k); }); }
  function step(from, to) { if (!from.length) return false; to.push(S); apply(from.pop()); stale(scale); tell(); return true; }
  function hand(key) { var e = Object.assign({}, S.names[key]); delete e.stay; return e; }
  function index(key) { var i = byKey.get(String(key)); return i === undefined ? -1 : i; }
  function unspot(x, y) { return P.toPlace ? P.toPlace([x, y]) : [x, y]; }
  var me = {
    draw: draw, shown: names.shown, boxes: names.boxes, tally: names.tally, look: function (f) { ask = f || null; names.look(worn); stale(scale); }, clear: function () { names.clear(); was = null; }, refresh: function () { names.refresh(); stale(scale); },
    /** what the map's own look wants names to wear: settings for all names, and for each kind. Everything a person sets goes on top; it is not part of save() or undo() */
    wear: function (c, kinds) { var b = core && R ? widths() : null, f = scale, g = 0; base = { style: c || null, kinds: kinds || {} }; names.look(worn); if (b) { b.forEach(function (a, i) { if (core.dress(qs[i]) === null) return; var m = core.measure(qs[i]); g = Math.max(g, m.w / a[0], m.z / a[1]); }); f *= g || 1; } stale(f); },
    /** the look of all names, or of one kind ('city', 'state': the `level` of a place). null takes it off; a value of null takes one setting off */
    style: function (c, kind, more) { var n = Object.assign({}, S), k; if (kind) { n.kinds = Object.assign({}, S.kinds); if (c) n.kinds[kind] = merge(S.kinds[kind], c); else delete n.kinds[kind]; } else n.style = c ? merge(S.style, c) : {}; change(n, more, geo(c), true); },
    rules: function (list, more) { change(Object.assign({}, S, { rules: (list || []).map(function (r) { return Object.assign({}, r); }) }), more, true, true); },
    /** one name: any setting of a look, and text, second (a second line), show ('always' or 'never'), off ([x, y] px from its dot), at (a new place on the map), from and to (zooms). null takes all changes off */
    edit: function (key, c, more) { key = String(key); if (index(key) < 0) return false; var n = Object.assign({}, S, { names: Object.assign({}, S.names) }), e = c && merge(S.names[key], c); if (e && geo(c) && core && (key === heldKey || core.live.has(index(key)) || HOST && c && c.kept)) { var z = (view ? view.k : P.host ? P.host.zoom() * .375 : 0) * .8 * grain([0, 0]); if (z && !(e.stay < z)) e.stay = z; } if (e && Object.keys(e).some(function (k) { return k !== 'stay'; })) n.names[key] = e; else delete n.names[key]; change(n, more, geo(c)); return true; },
    /** puts the middle of a name at a spot of the screen: beside its dot, or on the map when it has none */
    move: function (key, x, y, more) { var i = index(key); if (i < 0 || !view) return false; var s = all[i], p; if (s.wide || s.free) { p = unspot((x - size.w / 2) / view.k + view.x, (y - size.h / 2) / view.k + view.y); return me.edit(key, { at: p }, more); } return me.edit(key, { off: [Math.round(x - ((s.x - view.x) * view.k + size.w / 2)), Math.round(y - ((s.y - view.y) * view.k + size.h / 2))] }, more); },
    /** a name of your own: { text, x, y (map units) or at, p, level, people, note, dot: true (stands beside that spot instead of on it), from (the zoom it starts at; left out: a little wider than now) }. From there on it always shows, and the other names make room */
    add: function (a) { var b = Object.assign({}, a), n = S.added.length; if (!b.at) b.at = unspot(a.x, a.y); if (b.from === undefined && (view || HOST)) b.from = (HOST ? HOST.zoom() : view.k) * .7; if (b.from) b.from *= grain(b.at); delete b.x; delete b.y; if (b.key == null) { do b.key = 'own ' + ++n; while (byKey.has(b.key)); } change(Object.assign({}, S, { added: S.added.concat([b]) }), false, true); return b.key; },
    remove: function (key) { key = String(key); var l = S.added.filter(function (a) { return String(a.key) !== key; }); if (l.length === S.added.length) return me.edit(key, { show: 'never' }); var n = Object.assign({}, S, { added: l, names: Object.assign({}, S.names) }); delete n.names[key]; if (heldKey === key) { held = -1; heldKey = null; } change(n, false, true); return true; },
    /** the name at a spot of the screen, or null */
    hit: function (x, y, slack) { var g = names.hit(x, y, slack), s = g && all[g.id]; return s ? Object.assign(g, { key: keyOf(s), text: s.text }) : null; },
    /** a picked name always shows, until pick(null) */
    pick: function (key) { held = key == null ? -1 : index(key); heldKey = held < 0 ? null : String(key); names.look(worn); return held >= 0; },
    /** everything about one name: its place, what was set by hand, what it wears now, and where it is on the screen (box, or null) */
    get: function (key) { var i = index(key); if (i < 0) return null; var l = core && core.live.get(i), s = all[i]; return { key: String(key), text: s.text, kind: kindOf(s), added: !!s.added, place: s, hand: hand(key), wears: Object.assign(usual(qs[i], kindOf(s)), worn(eff[i])), from: R ? R.from[i] : undefined, box: l && l.want ? core.box(qs[i], l.m, l.side) : null }; },
    /** what all names, or one kind, wear now, before rules and changes to single names */
    wears: function (kind) { return Object.assign(usual(), base.style, kind && base.kinds[kind], S.style, kind && S.kinds[kind]); },
    /** the map place under a spot of the screen, [x, y] */
    place: function (x, y) { return view ? [(x - size.w / 2) / view.k + view.x, (y - size.h / 2) / view.k + view.y] : null; },
    /** where a name is on the screen: { x, y, w, h } by its middle, or null */
    box: function (key) { var i = index(key), l = core && core.live.get(i); return l && l.want ? core.box(qs[i], l.m, l.side) : null; },
/** places by their first letters, biggest first, then those with the letters inside. A state after the name ('Plymouth, MI') leaves only that state. Accents, hyphens and Saint or St. make no difference */
    find: function (text, most) {
      var t = plainly(text).trim(), w, a, b; if (!t) return []; function look(t, st) { a = []; b = []; if (t) all.forEach(function (s, i) { if (st && !st(s)) return; var e = S.names[keyOf(s)], was_ = plain[i] || (plain[i] = plainly(s.text)), n = e && e.text ? plainly(e.text) : was_, j = n.indexOf(t); if (j < 0 && n !== was_) j = (n = was_).indexOf(t); if (j === 0) a.push([s, e, n === t ? 0 : 1]); else if (j > 0) b.push([s, e, 1]); }); return a.length + b.length; }
      if (!states) { states = {}; all.forEach(function (s) { if (s.short) states[plainly(s.short)] = s.short; if (s.note) states[plainly(s.note)] = s.note; }); }
      w = t.split(' '); for (var n = 1, got = 0; !got && n < w.length && n < 4; n++) { var z = states[w.slice(-n).join(' ')]; if (z) { got = look(w.slice(0, -n).join(' '), function (s) { return s.short === z || s.note === z; }); if (!got && n === 1 && w[w.length - 1].length === 2 && look(t) === 0) return []; } }
      if (!got && !look(t)) look(t.replace(/ city$/, '')); a.sort(function (p, q) { return p[2] - q[2]; }); return a.concat(b).slice(0, most || 20).map(function (a) { var s = a[0]; return { key: keyOf(s), text: a[1] && a[1].text || s.text, note: s.note, people: s.people, x: s.x, y: s.y, from: R && (done || !HOST) ? R.from[s.i === undefined ? index(keyOf(s)) : s.i] : undefined }; });
    },
    undo: function () { return step(past, next); }, redo: function () { return step(next, past); }, can: function () { return { undo: past.length > 0, redo: next.length > 0 }; },
    /** everything set by a person, as plain data for a file */
    save: function () { return JSON.parse(JSON.stringify({ calmLabels: 1, map: P.map || undefined, style: S.style, kinds: S.kinds, rules: S.rules, names: S.names, added: S.added })); },
    /** takes saved data, as one step back. Gives { ok, missing (keys of names this map does not have; they are kept), dropped (how many damaged settings were left out) } */
    load: function (d) { if (!d || d.calmLabels !== 1) return { ok: false, why: d && d.calmLabels ? 'made by a newer version' : 'not a file of map names' }; if (!P.toMap && d.map && P.map && d.map !== P.map) return { ok: false, why: 'made for another map' }; var c = JSON.parse(JSON.stringify(d)), bad = 0; function o(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
      function each(x, f) { var n = {}; x = o(x); Object.keys(x).forEach(function (k) { if (k === '__proto__') return; var v = x[k] && typeof x[k] === 'object' && !Array.isArray(x[k]) ? f(x[k]) : null; if (v) n[k] = v; else bad++; }); return n; }
      var names_ = each(c.names, sane), kinds_ = each(c.kinds, sane), rules_ = (Array.isArray(c.rules) ? c.rules : []).filter(function (r) { if (!r || typeof r !== 'object' || Array.isArray(r)) { bad++; return false; } if (r.look) r.look = sane(o(r.look)); return true; });
      var added_ = (Array.isArray(c.added) ? c.added : []).map(function (a) { a = sane(o(a)); if (a.key == null || typeof a.text !== 'string' || !a.at) { bad++; return null; } return a; }).filter(Boolean);
      change({ style: sane(o(c.style)), kinds: kinds_, rules: rules_, names: names_, added: added_ }, false, true);
      /* only settings of the right sort are taken, so that one damaged spot cannot spoil the map */
      function sane(x) { var n = {}; Object.keys(x).forEach(function (k) { var v = x[k], ok = /^(off|at|home)$/.test(k) ? Array.isArray(v) && v.length === 2 && v.every(function (u) { return typeof u === 'number' && isFinite(u); }) : /^(px|size|weight|spacing|edgeWidth|plateRound|secondSize|from|to|stay|p|r|small|large|people)$/.test(k) ? typeof v === 'number' && isFinite(v) && (k !== 'px' || v >= 4 && v <= 300) : /^(italic|caps|dot|kept)$/.test(k) ? typeof v === 'boolean' : /^(shadow|plate)$/.test(k) ? typeof v === 'string' || v === false : /^(font|text|second|color|edge|secondColor|show|key|level|by|note|is)$/.test(k) ? typeof v === 'string' : false; if (ok) n[k] = v; else bad++; }); return n; }
      return { ok: true, missing: Object.keys(S.names).filter(function (k) { return !byKey.has(k) && !S.names[k].home; }), dropped: bad }; },
    /** the zooms worked out, to be kept in a file and given back as `ready` next time; null while they are still being worked out */
    ranges: function () { return R && done ? { key: signature(), from: R.from, side: R.side, lost: R.lost } : null; }, resting: function () { return done; }
  };
  /* a map that writes its names itself (opt.host) asks here which names may show, on which side, and what each wears. host: { measure(text, second, looks, kind): { w, h, z } in px, usual(kind): the map's own look, place(key): { key, text, kind, x, y } or null for a name the map places by itself, values(kind, by): all numbers of a kind, or null, box(key), hit(x, y, slack), find(text, most) } */
  if (HOST) {
    core = { live: new Map(), dress: function (q) { return worn(q.of); }, measure: function (q) { var e = S.names[keyOf(q.of)], c = worn(q.of) || PLAIN; return HOST.measure(e && e.text || q.text, c.second || '', c, kindOf(q.of)); }, box: function () { return null; } }; names.look = function () {};
    var own = function (i) { return qs[i].off ? 15 : eff[i].by ? 8 : !R || i >= R.side.length || !(R.from[i] < Infinity) || R.side[i] === 15 ? eff[i].wide || eff[i].free ? 8 : 0 : R.side[i]; };
    /* other places: what is known about the ones that stay goes on until the new zooms are ready; a new one starts at its own `from` until then */
    var renew = function (l, f) {
      var old = R && new Map(), a = R, n, r; if (old) all.forEach(function (s, i) { if (i < a.from.length) old.set(keyOf(s), i); }); if (l) { places = l; qs = []; } said = null; byKey.clear(); sorted = null; all = []; layAll(); held = heldKey === null ? -1 : index(heldKey); stale(f || scale); if (!old || !R) return;
      n = all.length; r = { from: new Float32Array(n), side: new Uint8Array(n), lost: 0, shelf: shelf(n) }; sort(); sorted.forEach(function (i, at) { var j = old.get(keyOf(all[i])); r.from[i] = j === undefined ? eff[i].from / scale : a.from[j]; r.side[i] = j === undefined ? sidesOf(eff[i])[0] : a.side[j]; r.shelf.put(i, r.from[i], at); }); r.part = a.part; R = r;
    };
    Object.assign(me, {
      /** the names to write on a map at zoom k between two corners (map units), free of each other, most important first: [{ key, text, second, place (where it stands now: x, y), x, y (the middle of the name, px from there), w, h, look }]. Only names that a person set may lie on each other */
      list: function (x0, y0, x1, y1, k) {
        var firm = [], rest = [], out = [], grid = new Map(), X = 128, Y = 32, px = reach[0] / k, py = reach[1] / k; me.each(x0 - px, y0 - py, x1 + px, y1 + py, k, function (s, from, side, c) { if (from > k) return; var i = s.i, a = [s, side, c]; if (i === held || s.by || s.force || s.stay && k >= s.stay * .99 && (job || !done || s.bold)) firm.push(a); else rest.push(a); });
        firm.concat(rest).forEach(function (a, n) {
          var s = a[0], c = a[2], b = me.seat(s, a[1], c), x = s.x * k + b.x, y = s.y * k + b.y, l = x - b.w / 2, t = y - b.h / 2, r = l + b.w, d = t + b.h, u, v, q, j, g, u0 = Math.floor(l / X), u1 = Math.floor(r / X), v0 = Math.floor(t / Y), v1 = Math.floor(d / Y);
          if (n >= firm.length) for (v = v0; v <= v1; v++) for (u = u0; u <= u1; u++) { q = grid.get(u + ' ' + v); if (q) for (j = 0; j < q.length; j++) { g = q[j]; if (l < g[2] && r > g[0] && t < g[3] && d > g[1]) return; } }
          g = [l, t, r, d]; for (v = v0; v <= v1; v++) for (u = u0; u <= u1; u++) { q = grid.get(u + ' ' + v); if (q) q.push(g); else grid.set(u + ' ' + v, [g]); }
          if (r > x0 * k && l < x1 * k && d > y0 * k && t < y1 * k) out.push({ key: keyOf(s), text: c.text || s.text, second: c.second || '', place: s, x: b.x, y: b.y, w: b.w, h: b.h, look: c });
        }); return out;
      },
      /** works the zooms out, n comparisons at a time; true when all is done, null while it waits for the next change. still: the map rests, so new zooms may take over */
      work: function (n, still) { if (!job && !done && R && pause-- > 0) return null; if (!job && !done) { if (ready && ready.key === signature()) { R = { from: ready.from, side: ready.side, lost: ready.lost || 0, shelf: shelf(all.length) }; if (!sorted) sort(); sorted.forEach(function (i, at) { R.shelf.put(i, R.from[i], at); }); done = true; scale = 1; return true; } if (!sorted) sort(); else begin(); } if (job && !done && job.step(n)) done = true; if (job && !done && R.part && job.at >= R.part) { R = job; scale = 1; } if (job && done && (R === job || still)) { R = job; scale = 1; job = null; return true; } return false; },
      busy: function () { return !done || !!job; },
      /** names that may show between two corners of the map at zoom k, most important first: f(place as it stands, zoom it starts at, side, what it wears) */
      each: function (x0, y0, x1, y1, k, f) { var n, i, c, e, ks, easy, here, sent = null, z = !R || R === job ? 1 : scale;
        if (held >= 0) { c = worn(eff[held]); if (c !== null && f(eff[held], 0, own(held), c) === false) return; }
        /* while the zooms are still being worked out, what a person set shows all the same */
        if (!R || !done || job) { ks = Object.keys(S.names); sent = new Set(); for (n = 0; n < ks.length; n++) { i = byKey.get(ks[n]); e = S.names[ks[n]]; if (i === undefined || i === held || k >= eff[i].to || e.show !== 'always' && !(eff[i].stay && eff[i].stay <= k)) continue; sent.add(i); c = worn(eff[i]); if (c !== null && f(eff[i], e.show === 'always' ? 0 : eff[i].stay, own(i), c) === false) return; } }
        if (!R) return; easy = !ask && !base.style && !Object.keys(base.kinds).length && me.plain() ? {} : null; here = R.shelf.look(x0, y0, x1, y1, k / z); for (n = 0; n < here.length; n++) { i = here[n]; if (i >= all.length || i === held || k >= eff[i].to || sent && sent.has(i)) continue; c = easy || worn(eff[i]); if (c !== null && f(eff[i], R.from[i] * z, own(i), c) === false) return; }
        for (i = R.from.length; i < all.length; i++) { e = eff[i]; if (i === held || sent && sent.has(i) || k < e.from || k >= e.to || e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) continue; c = worn(e); if (c !== null && f(e, e.from, own(i), c) === false) return; } },
      /** what a name wears that the map places by itself: { key, level, name, people, value }. null: it stays out */
      wearing: function (q) { return worn(q); },
      /** names of the map's own that a person moved, or wants always shown: [key, settings] */
      firm: function () { return Object.keys(S.names).filter(function (k) { var e = S.names[k]; return !byKey.has(k) && e.home && e.show !== 'never' && (e.at || e.show === 'always' || e.stay || k === heldKey); }).map(function (k) { return [k, S.names[k]]; }); },
      /** the zoom a place's name starts at, or null when it stays out */
      start: function (key) { var i = index(String(key)); if (i < 0 || worn(eff[i]) === null) return null; return !R || i >= R.from.length ? eff[i].from : R.from[i] * (R === job ? 1 : scale); },
      /** what a place wears right now, null when it stays out */
      coat: function (key) { var i = index(String(key)); return i < 0 ? null : worn(eff[i]); },
      /** true when a place stands by hand, or always shows */
      firmly: function (key) { var i = index(String(key)); return i >= 0 && (!!eff[i].by || !!eff[i].force || String(key) === heldKey); },
      /** the key of a place by its words, nearest to a spot and within `far` of it, or null. For a layer that writes the same place itself */
      near: function (text, x, y, far) { if (!said) { said = new Map(); all.forEach(function (s) { var l = said.get(s.text); if (l) l.push(s); else said.set(s.text, [s]); }); } var l = said.get(text), best = null, i, d; if (l) for (i = 0; i < l.length; i++) { d = Math.hypot(l[i].x - x, l[i].y - y); if (d < far) { far = d; best = l[i]; } } return best; },
      /** where a place stands, with what a person moved */
      where: function (key) { var i = index(String(key)); return i < 0 ? null : eff[i]; },
      plain: function () { return !S.rules.length && !Object.keys(S.names).length && !Object.keys(S.style).length && !Object.keys(S.kinds).length && heldKey === null; },
      held: function () { return heldKey; },
      /** where a name that each() gave stands on `side`, wearing c: { x, y } its middle, in px from its place, and its room { w, h } */
      seat: function (s, side, c) { c = c || PLAIN; var q = qs[s.i], m = HOST.measure(c.text || s.text, c.second || '', c, kindOf(s)), p = far(q, m) || CalmLabels.ranges.offs({ w: m.w + 4, r: q.r, z: m.z, off: q.off }, side === 15 && !q.off ? 0 : q.off ? 15 : side); return { x: p[0], y: p[1], w: m.w, h: m.h }; },
      /** new places, or the same ones moved */
      places: function (l) { renew(l); }, again: function (f) { renew(null, f); }
    });
    ['draw', 'shown', 'boxes', 'clear', 'tally'].forEach(function (k) { delete me[k]; });
    var said = null, edit = me.edit, get = me.get, find = me.find, pick = me.pick;
    me.edit = function (key, c, more) {
      key = String(key); if (byKey.has(key)) return edit(key, c, more); var q = HOST.place(key), old = S.names[key]; if (!q && !old) return false; var n = Object.assign({}, S, { names: Object.assign({}, S.names) }), e = c && merge(old, c);
      if (e && Object.keys(e).some(function (k) { return !/^(is|level|home|stay)$/.test(k); })) { if (q && !e.home) { e.is = q.text; e.level = q.kind; e.home = unspot(q.x, q.y); } if (geo(c) && (key === heldKey || HOST.box(key)) && !(e.stay < HOST.zoom() * .3)) e.stay = HOST.zoom() * .3; n.names[key] = e; } else delete n.names[key]; change(n, more, false); return true;
    };
    me.get = function (key) { key = String(key); var g = get(key), e = S.names[key], q; if (g) { g.box = HOST.box(key); return g; } q = HOST.place(key) || e && e.home && { text: e.is, kind: e.level, x: spot(e.home)[0], y: spot(e.home)[1] }; if (!q) return null; e = Object.assign({}, e); delete e.is; delete e.level; delete e.home; delete e.stay; return { key: key, text: q.text, kind: q.kind, added: false, place: q, hand: e, wears: Object.assign(usual(null, q.kind), worn({ key: key, level: q.kind, text: q.text, name: q.text, people: q.people, value: q.value })), box: HOST.box(key) }; };
    me.wears = function (kind) { return Object.assign(usual(null, kind), base.style, kind && base.kinds[kind], S.style, kind && S.kinds[kind]); };
    me.pick = function (key) { if (key == null || byKey.has(String(key))) { heldKey = null; var z = pick(key); tell(); return z; } held = -1; heldKey = String(key); tell(); return true; };
    me.move = function (key, x, y, more) { var p = HOST.spot(x, y); return me.edit(key, { at: unspot(p[0], p[1]) }, more); };
    me.place = HOST.spot; me.box = HOST.box; me.hit = HOST.hit; me.find = function (t, most) { var n = most || 20, q = String(t).trim().toLowerCase(), own = HOST.find(t, 4).map(function (o) { var e = S.names[o.key]; return e && e.text ? Object.assign({}, o, { text: e.text, was: o.text }) : o; }).concat(Object.keys(S.names).filter(function (k) { var e = S.names[k]; return q && !byKey.has(k) && e.home && e.text && e.text.toLowerCase().indexOf(q) === 0 && String(e.is).toLowerCase().indexOf(q) !== 0; }).map(function (k) { var e = S.names[k], p = spot(e.home); return { key: k, text: e.text, was: e.is, note: e.level, x: p[0], y: p[1] }; })), same = own.filter(function (o) { return String(o.text).toLowerCase() === q || String(o.was).toLowerCase() === q; }), rest = own.filter(function (o) { return same.indexOf(o) < 0; }).slice(0, Math.max(0, n - 1 - same.length)); return same.concat(find(t, n).slice(0, Math.max(1, n - own.length)), rest).slice(0, n); }; me.draw = null;
  }
  layAll(); return me;
}
/** The zoom from which each name may show, and the side of its dot it stands on, worked out once: the most important name first, and every other from the zoom at which it clears all those before it.
 *  From that zoom on, no two names ever touch, so a moving map only has to compare one number for each name.
 *  boxes: [{ x, y (flat map units), w, h (px), r (px: its dot), z (px: letter size), sides, fit (the smallest zoom at which it may show), force (true: from `fit` on, whatever it touches), soft (true: a name put in by hand, which others step aside for while it shows, without losing the wider views), off ([x, y] px from the dot, for side 15: a spot chosen by hand) }], most important first. o: { gap (px kept between two names), max (the closest view), size(box, i): fills in w, h and z when the turn of a name comes; false leaves it out }.
 *  Gives back { from: Float32Array (pixels of the page per map unit; Infinity: never), side: Uint8Array, lost (how many never fit) } */
CalmLabels.ranges = function (boxes, o) {
  var job = CalmLabels.ranges.job(boxes, o); job.step(Infinity); return job;
};
/* where the middle of a name stands, in px from its dot, on side s: 0 right, 1 left, 2 above, 3 below, 4 to 7 the corners, 8 on the spot, 9 and 10 a line lower or higher, 11 to 14 half over, 15 where a hand put it. b: { w (4 px of it is air), r of the dot, z (size of the letters), off } */
CalmLabels.ranges.offs = function (b, s) { var r = b.r, w = b.w - 4, z = b.z; return s === 15 ? b.off : s > 10 ? [(s < 13 ? 1 : -1) * w * .25, (s & 1 ? -1 : 1) * (r + 3 + z * .55)] : s > 7 ? [0, s === 8 ? 0 : s === 9 ? z * 1.5 : -z * 1.5] : s > 3 ? [(s < 6 ? 1 : -1) * (r * .7 + 2 + w / 2), (s & 1 ? 1 : -1) * (r * .5 + z * .5)] : s < 2 ? [(s ? -1 : 1) * (r + 3 + w / 2), 0] : [0, (s === 2 ? -1 : 1) * (r + 3 + z * .55)]; };
/* the same in small steps: step(n) makes about n comparisons and returns true when all is done. Counted, not timed, so that the same trip always looks the same */
CalmLabels.ranges.job = function (boxes, o) {
  o = o || {}; var n = boxes.length, gap = o.gap == null ? 3 : o.gap, top = o.max || Infinity, from = new Float32Array(n).fill(Infinity), side = new Uint8Array(n), X = new Float64Array(n), Y = new Float64Array(n), W = new Float64Array(n), H = new Float64Array(n), at = 0, out = { from: from, side: side, lost: 0, at: 0, step: step };
  /* a name matters to another one only where it shows: one that starts at zoom f and reaches A px around its dot can be met within (A + the other's reach) / f of it. So every name is kept in a grid whose cells are about that big (names are flat, and so are the cells), one grid for each doubling, and a new name looks into a few cells of each grid */
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i; for (i = 0; i < n; i++) { x0 = Math.min(x0, boxes[i].x); x1 = Math.max(x1, boxes[i].x); y0 = Math.min(y0, boxes[i].y); y1 = Math.max(y1, boxes[i].y); }
  var S = Math.max(1e-12, x1 - x0, y1 - y0) * 1.001, CAP = 110, FLAT = 4, ops = 0, grids = [], reach = new Float64Array(n), deep = new Float64Array(n), near = new Int32Array(256), upto = new Float64Array(256), m = 0;
  var offs = CalmLabels.ranges.offs;
  /* the last zoom at which box a (offset p, q) still touches box j, or 0. They touch while |dx k + c| < w and |dy k + d| < h */
  function last(dx, c, w, dy, d, h) { var lo = 0, hi = Infinity, a, b, t; if (dx === 0) { if (c >= w || c <= -w) return 0; } else { a = (-w - c) / dx; b = (w - c) / dx; if (a > b) { t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; }
    if (dy === 0) { if (d >= h || d <= -h) return 0; } else { a = (-h - d) / dy; b = (h - d) / dy; if (a > b) { t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; } return lo < hi ? hi : 0; }
  function gather(i, A, B) {
    var b = boxes[i], g, c, ring = Math.ceil(A / CAP), rows = Math.ceil(B / CAP * FLAT), u, v, cx, cy, l, a, j, dx, dy, t, L; m = 0;
    for (L = 0; L < grids.length; L++) { g = grids[L]; if (!g) continue; c = 1 << L; cx = Math.floor((b.x - x0) / S * c); cy = Math.floor((b.y - y0) / S * c * FLAT);
      for (v = Math.max(0, cy - rows); v <= cy + rows && v < c * FLAT; v++) for (u = Math.max(0, cx - ring); u <= cx + ring && u < c; u++) { ops++; l = g.get(v * 65536 + u); if (!l) continue; ops += l.length;
        for (a = 0; a < l.length; a++) { j = l[a]; dx = Math.abs(b.x - boxes[j].x); dy = Math.abs(b.y - boxes[j].y); t = from[j]; if (t * dy >= B + deep[j] || t * dx >= A + reach[j]) continue; if (m === near.length) { var q = new Int32Array(m * 2), z = new Float64Array(m * 2); q.set(near); z.set(upto); near = q; upto = z; } near[m] = j; upto[m++] = Math.min((A + reach[j]) / dx, (B + deep[j]) / dy); if (upto[m - 1] > upto[0]) swap(m - 1, 0); } } }
  }
  /* the name that stands most in the way is asked first: it settles most questions */
  function swap(a, b) { var q = near[a], z = upto[a]; near[a] = near[b]; upto[a] = upto[b]; near[b] = q; upto[b] = z;
  }
  function one(i) {
    var b = boxes[i]; if (o.size && o.size(b, i) === false) return; var best = Infinity, zoom = Infinity, soft = false, first = Infinity, pick = 0, sides = b.sides || [0, 1, 2, 3, 4, 5, 6, 7], A, B, s, a, j, t, L, g, k, l, p, tall = sides[0] > 7 && sides[0] < 11; A = b.w + b.r + 3 + gap; B = b.h / 2 + b.r + 3 + b.z * (tall ? 1.5 : .55) + gap; if (b.off) { A = Math.max(A, b.w / 2 + Math.abs(b.off[0]) + gap); B = Math.max(B, b.h / 2 + Math.abs(b.off[1]) + gap); } gather(i, A, B); for (a = 0; a < m; a++) if (boxes[near[a]].soft) { soft = true; first = Math.min(first, from[near[a]]); }
    for (s = 0; s < sides.length; s++) {
      var low = b.fit || 0, wide = 0, px, py; p = offs(b, sides[s]); px = p[0]; py = p[1]; if (sides[s] > 8 && sides[s] < 11) low = Math.max(low, b.room || 0); ops += m >> 2; L = -1;
      for (a = 0; a < m && low < best; a++) { if (upto[a] <= low) continue; j = near[a]; ops += 4; t = last(b.x - boxes[j].x, px - X[j], (b.w + W[j]) / 2 + gap, b.y - boxes[j].y, py - Y[j], (b.h + H[j]) / 2 + gap); if (t > low && t > from[j]) { if (boxes[j].soft) { wide = Math.max(wide, t); first = Math.min(first, from[j]); } else { low = t; L = a; } } }
      if (L > 1) swap(L, 1);
      if (soft) { t = Math.max(low, first / 64); if (wide > t) t *= wide / Math.max(first, t); } else t = low; if (t < best * .97) { best = t; zoom = low; pick = s; } if (best <= (b.fit || 0)) break;
    } best = zoom; if (b.stay && best > b.stay) { best = b.stay; b.soft = true; } if (b.force) best = b.fit || 0;   /* always shown: on the side where it is free the soonest */
    if (!(best < top)) { out.lost++; return; } from[i] = best; side[i] = sides[pick]; p = offs(b, sides[pick]); X[i] = p[0]; Y[i] = p[1]; W[i] = b.w; H[i] = b.h; reach[i] = b.w / 2 + Math.abs(p[0]) + gap; deep[i] = b.h / 2 + Math.abs(p[1]) + gap;
    L = best > 0 ? Math.max(0, Math.min(15, Math.floor(Math.log2(S * best / Math.max(CAP + reach[i], CAP + deep[i] * FLAT))))) : 0; g = grids[L] || (grids[L] = new Map()); k = Math.floor((b.y - y0) / S * (1 << L) * FLAT) * 65536 + Math.floor((b.x - x0) / S * (1 << L)); l = g.get(k); if (l) l.push(i); else g.set(k, [i]);
  }
  function step(most) { ops = 0; while (at < n && ops < most) { ops += 60; one(at++); } out.at = at; return at >= n; }
  return out;
};
/** Rules a person can set, turned into the question that `look` asks about every name. They run top to bottom, and a later rule wins.
 *  rules: [{ for: 'any' or a place's `level`, when: 'always' | 'people' | 'figure' | 'name', op: 'over' | 'under', value ('50,000', '50k', 'San'),
 *            show ('0': leave it out), color, weight (400, 800), size (1.3 is larger), caps ('1' or '0'), slant ('italic'), look: { any settings of a look } }]
 *  A place may carry level, people, value (its figure) and name (its text when left out). */
CalmLabels.rules = function (rules) {
  function num(v) { var m = /^(-?[\d.]+)([km]?)$/.exec(String(v).replace(/[,$%\s]/g, '').toLowerCase()); return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : NaN; }
  var list = (rules || []).map(function (r) { return { r: r, n: num(r.value), t: String(r.value == null ? '' : r.value).toLowerCase() }; });
  return function (q) {
    var out = {}, show = true; list.forEach(function (e) {
      var r = e.r, v; if (r.for && r.for !== 'any' && r.for !== q.level) return;
      if (r.when === 'name') { if (!e.t || String(q.name == null ? q.text : q.name).toLowerCase().indexOf(e.t) < 0) return; }
      else if (r.when && r.when !== 'always') { v = r.when === 'people' ? q.people : q.value; if (typeof v !== 'number' || v !== v || e.n !== e.n || !(r.op === 'under' ? v < e.n : v > e.n)) return; }
      show = r.show !== '0' && r.show !== false; if (r.color) out.color = r.color; if (r.weight) out.weight = +r.weight; if (r.size && +r.size !== 1) out.size = +r.size; if (r.caps != null && r.caps !== '') out.caps = r.caps === '1' || r.caps === true; if (r.slant) out.italic = true; if (r.look) for (v in r.look) if (r.look[v] != null && r.look[v] !== '') out[v] = r.look[v];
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
/* ---- names in a film whose camera moves: the whole way is known ahead, so every name gets a calm path once, before the first picture.
   labels: [{ text, w, h (room of its text), p (importance), fixed (width of the part that is always there), from, to (seconds it is wanted; default all) }]
   o: { w, h, from, to (seconds), at(i, t) gives [x, y] of label i's place on the screen, or null when it is out of sight; avoid(t) or a list: [[x, y, w, h]]; pad, gap, step (.1), slide (1), write (.5) }
   Gives { at(t), draw(ctx, t, look), left }. at(t) is the same for the same t, so pictures can be drawn in any order or on several machines:
   [{ x, y (corner of the text), dot: [x, y], line: [[x, y], [x, y]] or [], faint (how strong the line is), part (0 to 1, how much of the name is written), shown }] */
CalmLabels.film = function (labels, o) {
  var W = o.w, H = o.h, A = o.from || 0, B = o.to, dt = o.step || .1, N = Math.max(2, Math.ceil((B - A) / dt) + 1), n = labels.length, pad = o.pad == null ? 10 : o.pad, gap = o.gap == null ? 6 : o.gap, slide = o.slide || 1, write = o.write || .5, i, j, k, t, c;
  var P = [], O = [], M = [], sure = 1e9; dt = (B - A) / (N - 1);
  labels.forEach(function (l, i) { var a = new Float32Array(N * 2); for (t = 0; t < N; t++) { var s = A + t * dt, q = s < (l.from == null ? A : l.from) - 1e-6 || s > (l.to == null ? B : l.to) + 1e-6 ? null : o.at(i, s); a[2 * t] = q ? q[0] : NaN; a[2 * t + 1] = q ? q[1] : NaN; } P.push(a); O.push(ways(l)); });
  var off = []; for (t = 0; t < N; t++) off.push(typeof o.avoid === 'function' ? o.avoid(A + t * dt) || [] : o.avoid || []);
  /* the places a name can take around its dot: close by without a line, or farther out with one */
  function ways(l) { var w = l.w, h = l.h, r = gap + 5, f = l.fixed || w, v = [[r, -h / 2, 0], [-r - w, -h / 2, 5], [-f / 2, -h - r, 3], [-f / 2, r, 4], [r * .7, -h - r * .5, 4], [r * .7, r * .5, 5], [-w - r * .7, -h - r * .5, 7], [-w - r * .7, r * .5, 8]]; if (l.fixed) v = v.filter(function (q, i) { return i !== 1 && i < 6; });
    [30, 56, 90, 135].forEach(function (d) { for (var a = 0; a < 12; a++) { var x = Math.cos(a * Math.PI / 6), y = Math.sin(a * Math.PI / 6); v.push([(x > .3 ? 0 : x < -.3 ? -w : -w / 2) + x * d, -h / 2 + y * (d + h / 2), 16 + d * .5 + d * d / 90]); } }); return v; }
  function lineOf(l, x, y, X, Y) { /* from the dot toward the middle of the lasting part, ending just before the text */
    var w = l.fixed || l.w, dx = X + w / 2 - x, dy = Y + l.h / 2 - y, k = Math.min(Math.abs(dx) > 1e-6 ? (Math.abs(dx) - w / 2 - 3) / Math.abs(dx) : -1e9, 1), m = Math.min(Math.abs(dy) > 1e-6 ? (Math.abs(dy) - l.h / 2 - 1) / Math.abs(dy) : -1e9, 1); k = Math.max(k, m, 0); return [x + dx * k, y + dy * k, Math.hypot(dx, dy) * k]; }
  function box(ax, ay, aw, ah, bx, by, bw, bh, g) { return ax < bx + bw + g && ax + aw + g > bx && ay < by + bh + g * .5 && ay + ah + g * .5 > by; }
  function thru(ax, ay, bx, by, x, y, w, h) { var a = 0, b = 1, d = bx - ax, e = by - ay, k, p, q, r; for (k = 0; k < 4; k++) { p = k === 0 ? -d : k === 1 ? d : k === 2 ? -e : e; q = k === 0 ? ax - x : k === 1 ? x + w - ax : k === 2 ? ay - y : y + h - ay; if (p === 0) { if (q < 0) return false; continue; } r = q / p; if (p < 0) { if (r > a) a = r; } else if (r < b) b = r; if (a >= b) return false; } return true; }
  function side(a, b, c, d, e, f) { return (c - a) * (f - b) - (d - b) * (e - a); }
  function cut(a, b, c, d, e, f, g, h) { return side(a, b, c, d, e, f) * side(a, b, c, d, g, h) < 0 && side(e, f, g, h, a, b) * side(e, f, g, h, c, d) < 0; }
  function near(ax, ay, bx, by, x, y) { var d = bx - ax, e = by - ay, k = ((x - ax) * d + (y - ay) * e) / (d * d + e * e || 1); k = k < 0 ? 0 : k > 1 ? 1 : k; return Math.hypot(ax + d * k - x, ay + e * k - y); }
  /* what it costs, for each second, that name i stands at offset (u, v) at step t; the names in `done` are already on their way */
  function cost(i, t, u, v, done) {
    var l = labels[i], x = P[i][2 * t], y = P[i][2 * t + 1], X = x + u, Y = y + v, c = 0, q, a, e = lineOf(l, x, y, X, Y), has = e[2] > 16; if (X < pad || Y < pad || X + l.w > W - pad || Y + l.h > H - pad) return sure;
    for (q = 0; q < off[t].length; q++) { a = off[t][q]; if (box(X, Y, l.w, l.h, a[0], a[1], a[2], a[3], gap)) c += 9000; else if (has && thru(x, y, e[0], e[1], a[0], a[1], a[2], a[3])) c += 1200; }
    for (q = 0; q < n; q++) { if (q === i) continue; var px = P[q][2 * t], py = P[q][2 * t + 1], m = labels[q]; if (px !== px) continue;
      if (!done[q] || !M[q].on[t]) { if (box(X, Y, l.w, l.h, px - 3, py - 3, 6, 6, 2)) c += 120; continue; }   /* a dot counts in full while its name shows, and a little before: under another name it could never get one */
      var K1 = c; c = 0; if (box(X, Y, l.w, l.h, px - 3, py - 3, 6, 6, 2)) c += 900; else if (box(X, Y - 2, l.w, l.h + 4, px - 16, py - 5, 32, 10, 0)) c += 300;   /* right beside a strange dot it would read as that dot's name */
      if (has && near(x, y, e[0], e[1], px, py) < 7) c += 500;
      var mx = px + M[q].u[t], my = py + M[q].v[t], f = M[q].end, ex = f[3 * t], ey = f[3 * t + 1], him = f[3 * t + 2] > 16; if (box(X, Y, l.w, l.h, mx, my, m.w, m.h, gap)) c += 9000; if (has && thru(x, y, e[0], e[1], mx - 3, my - 2, m.w + 6, m.h + 4)) c += 3000;
      if (him) { if (thru(px, py, ex, ey, X - 3, Y - 2, l.w + 6, l.h + 4)) c += 3000; if (near(px, py, ex, ey, x, y) < 7) c += 500;  if (has && cut(x, y, e[0], e[1], px, py, ex, ey)) c += 1500; }
      if (box(mx, my - 2, m.w, m.h + 4, x - 16, y - 5, 32, 10, 0)) c += 300;
      c = K1 + (rank[q] < rank[i] ? c * .12 : c);   /* a less important name gives way: it looks for another place after this one */
    }
    return c;
  }
  function solve(i, done) {
    var l = labels[i], V = O[i], K = V.length, F = new Float32Array(N * K), hide = 260 + 340 * rank[i], inOut = 230, t, a, b, tries, ban = {}, best = new Float64Array(K + 1), from = new Int16Array(N * (K + 1)), next, m, c;
    for (t = 0; t < N; t++) for (a = 0; a < K; a++) F[t * K + a] = P[i][2 * t] !== P[i][2 * t] ? sure : Math.min(sure, (cost(i, t, V[a][0], V[a][1], done) + V[a][2]) * dt);
    var go = new Float32Array(K * K); for (a = 0; a < K; a++) for (b = 0; b < K; b++) go[a * K + b] = a === b ? 0 : 120 + Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]) * .9 + (thru(V[a][0] + l.w / 2, V[a][1] + l.h / 2, V[b][0] + l.w / 2, V[b][1] + l.h / 2, -l.w / 2, -l.h / 2, l.w, l.h) ? 160 : 0);
    for (tries = 0; tries < 5; tries++) {
      for (a = 0; a < K; a++) best[a] = F[a] + inOut * .4; best[K] = hide * dt;
      for (t = 1; t < N; t++) { next = new Float64Array(K + 1); m = K; for (a = 0; a < K; a++) if (best[a] < best[m] || m === K && a === 0) m = a;
        for (b = 0; b < K; b++) { var w = best[b], g = b; if (best[K] + inOut < w) { w = best[K] + inOut; g = K; } if (best[m] + 120 < w) for (a = 0; a < K; a++) { c = best[a] + go[a * K + b]; if (c < w) { w = c; g = a; } } next[b] = w + F[t * K + b] + (ban[t] && g !== b && g < K ? ban[t] : 0); from[t * (K + 1) + b] = g; }
        var sum = best[K], gg = K; if (best[m] + inOut < sum) { sum = best[m] + inOut; gg = m; } next[K] = sum + (P[i][2 * t] !== P[i][2 * t] ? 0 : hide * dt); from[t * (K + 1) + K] = gg; best = next; }
      m = 0; for (a = 1; a <= K; a++) if (best[a] < best[m]) m = a; var way = new Int16Array(N); for (t = N - 1; t >= 0; t--) { way[t] = m; m = from[t * (K + 1) + m]; }
      var q = smooth(i, way), bad = 0; /* a glide that would brush another name is tried at another moment */
      for (t = 1; t < N; t++) if (way[t] !== way[t - 1] && way[t] < K && way[t - 1] < K) { var z = Math.ceil(slide / 2 / dt), s; for (s = Math.max(0, t - z); s < Math.min(N, t + z); s++) if (q.on[s] && cost(i, s, q.u[s], q.v[s], done) >= 1500 && cost(i, s, V[way[s]][0], V[way[s]][1], done) < 1500) { ban[t] = (ban[t] || 0) + 500; bad++; break; } }
      if (!bad) return q;
    }
    return q;
  }
  /* the steps become a glide: an even mean over the time around each moment */
  function smooth(i, way) {
    var V = O[i], K = V.length, u = new Float32Array(N), v = new Float32Array(N), on = new Uint8Array(N), end = new Float32Array(3 * N), z = Math.max(1, Math.round(slide / 2 / dt)), t, s, a, b, w, sum, runs = []; for (t = 0; t < N; t++) on[t] = way[t] < K ? 1 : 0;
    for (t = 0; t < N; t++) if (on[t]) { sum = a = b = 0; for (s = -z; s <= z; s++) { var q = t + s; if (q < 0 || q >= N || !on[q]) continue; var ok = true, d; for (d = Math.min(q, t); d < Math.max(q, t); d++) if (!on[d]) { ok = false; break; } if (!ok) continue; w = 1 + Math.cos(Math.PI * s / (z + 1)); sum += w; a += V[way[q]][0] * w; b += V[way[q]][1] * w; } u[t] = a / sum; v[t] = b / sum; }
    for (t = 0; t < N; t++) { if (on[t] && !(t && on[t - 1])) runs.push([t, t]); if (on[t]) { runs[runs.length - 1][1] = t; var e = lineOf(labels[i], P[i][2 * t], P[i][2 * t + 1], P[i][2 * t] + u[t], P[i][2 * t + 1] + v[t]); end[3 * t] = e[0]; end[3 * t + 1] = e[1]; end[3 * t + 2] = e[2]; } }
    return { u: u, v: v, on: on, end: end, runs: runs };
  }
  var order = labels.map(function (l, i) { return i; }).sort(function (a, b) { return (labels[b].p || 0) - (labels[a].p || 0) || a - b; }), rank = []; order.forEach(function (i, k) { rank[i] = 1 - k / Math.max(1, n); });
  var done = labels.map(function () { return false; }), rounds = o.rounds || 3; for (k = 0; k < rounds; k++) order.forEach(function (i) { done[i] = false; M[i] = solve(i, done); done[i] = true; });
  /* last look: where a name would still touch a more important one, it leaves for that time */
  order.forEach(function (i, k) { var t, way = null, q = M[i]; for (t = 0; t < N; t++) if (q.on[t]) for (j = 0; j < k; j++) { var m = order[j], r = M[m]; if (r.on[t] && box(P[i][2 * t] + q.u[t], P[i][2 * t + 1] + q.v[t], labels[i].w, labels[i].h, P[m][2 * t] + r.u[t], P[m][2 * t + 1] + r.v[t], labels[m].w, labels[m].h, 0)) { q.on[t] = 0; way = 1; break; } }
    if (way) { q.runs = []; for (t = 0; t < N; t++) if (q.on[t]) { if (!(t && q.on[t - 1])) q.runs.push([t, t]); q.runs[q.runs.length - 1][1] = t; } } q.runs = q.runs.filter(function (r) { return (r[1] - r[0]) * dt >= Math.min(1, (B - A) / 2) || !(P[i][2 * r[0]] !== P[i][2 * r[0]]) && r[0] === 0 && r[1] === N - 1; }); });
  function ease(x) { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }
  function when(s) { return labels.map(function (l, i) {
    var q = M[i], f = (s - A) / dt, t = Math.max(0, Math.min(N - 2, Math.floor(f))), g = f - t, no = { x: 0, y: 0, dot: [0, 0], line: [], faint: 0, part: 0, shown: false }, r = null, z; for (z = 0; z < q.runs.length; z++) if (f >= q.runs[z][0] - 1e-6 && f <= q.runs[z][1] + 1e-6) r = q.runs[z]; if (!r) return no; var p = o.at(i, s); if (!p) return no; if (t + 1 > r[1]) { t = Math.max(r[0], r[1] - 1); g = f - t; }
    var X = p[0] + q.u[t] + (q.u[t + 1] - q.u[t]) * g, Y = p[1] + q.v[t] + (q.v[t + 1] - q.v[t]) * g, e = lineOf(l, p[0], p[1], X, Y), a = r[0] === 0 && !o.open ? 1 : (f - r[0]) * dt / write, b = r[1] === N - 1 && !o.open ? 1 : (r[1] - f) * dt / write, part = Math.max(0, Math.min(1, a, b));
    return { x: X, y: Y, dot: [p[0], p[1]], line: e[2] > 16 ? [[p[0], p[1]], [e[0], e[1]]] : [], faint: ease((e[2] - 16) / 12) * ease(part * 2), part: part, shown: part > 0 }; }); }
  return { at: when, draw: function (ctx, s, look) { /* a plain way to draw them: dots and lines first, names on top, written in from left to right */
    look = look || {}; var R = when(s), fg = look.fg || '#fff', bg = look.bg || 'rgba(0,0,0,.6)'; ctx.save(); ctx.lineCap = ctx.lineJoin = 'round'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    R.forEach(function (q, i) { if (!q.shown) return; var d = q.dot, m = q.line; if (m.length) [[bg, 3.6], [fg, 1.3]].forEach(function (k) { ctx.globalAlpha = q.faint; ctx.strokeStyle = k[0]; ctx.lineWidth = k[1]; ctx.beginPath(); ctx.moveTo(m[0][0], m[0][1]); ctx.lineTo(m[1][0], m[1][1]); ctx.stroke(); }); ctx.globalAlpha = ease(q.part * 2); ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(d[0], d[1], 4.4, 0, 7); ctx.fill(); ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(d[0], d[1], 3, 0, 7); ctx.fill(); });
    R.forEach(function (q, i) { if (!q.shown) return; var l = labels[i], T = l.text || '', u = q.part * (T.length + 3), whole = Math.max(0, Math.min(T.length, Math.floor(u - 3))), y = q.y + l.h / 2; ctx.font = l.font || look.font || '600 18px system-ui,sans-serif'; ctx.strokeStyle = bg; ctx.fillStyle = l.color || fg; ctx.lineWidth = 4;
      function put(s, x, a) { ctx.globalAlpha = a; ctx.strokeText(s, x, y); ctx.fillText(s, x, y); } if (whole) put(T.slice(0, whole), q.x, 1); for (var k = whole; k < T.length && k < u; k++) put(T.charAt(k), q.x + ctx.measureText(T.slice(0, k + 1)).width - ctx.measureText(T.charAt(k)).width, ease((u - k) / 3)); }); ctx.restore(); },
    get left() { var c = 0, t; order.forEach(function (i, k) { for (t = 0; t < N; t++) if (M[i].on[t]) for (j = 0; j < k; j++) { var m = order[j]; if (M[m].on[t] && box(P[i][2 * t] + M[i].u[t], P[i][2 * t + 1] + M[i].v[t], labels[i].w, labels[i].h, P[m][2 * t] + M[m].u[t], P[m][2 * t + 1] + M[m].v[t], labels[m].w, labels[m].h, 0)) c++; } }); return c * dt; }, runs: function (i) { return M[i].runs.map(function (r) { return [A + r[0] * dt, A + r[1] * dt]; }); } };
};
/** Names written along lines: roads, or anything else long and thin. lines: [{ text, xy: [x, y, x, y, ...] (flat map units), p (importance), size, ink, from (pixels per map unit from which on it may be named: give the scale at which the road is drawn) }]. A name has fixed spots on its line (the middle, then the quarters, and so on):
 *  zooming in adds names between those already there, and a name that shows never moves along its line. draw(c, view, o): view and o as for CalmLabels.map; o.keepOff: [[x1, y1, x2, y2]] such as the place names (labels.boxes()).
 *  opt: { size (12), join (false: leave the pieces apart), every (px between two names on one line; 420), apart (px between two equal names; 260), bend (degrees a name may turn in all; 70), cap (60), write (ms; 420), weight (600) } */
CalmLabels.along = function (lines, opt) {
  var O = Object.assign({ size: 12, every: 420, apart: 260, bend: 70, cap: 60, write: 420, weight: 600, tick: 90 }, opt), FACE = 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', live = new Map(), wide = new Map(), pen = null, last = -1e9, tickAt = -1e9, was = null, vx = 0, vy = 0, vk = 0, D = Math.PI / 180;
  /* pieces of one road that meet end to end become one long line, so that its name can stand in the middle of the whole */
  function join(list) {
    var by = new Map(), out = []; list.forEach(function (l) { var g = by.get(l.text); if (!g) by.set(l.text, g = []); g.push(l); });
    by.forEach(function (g) { var ends = new Map(), done = new Set(); function key(x, y) { return Math.round(x * 1e4) + ' ' + Math.round(y * 1e4); } function add(k, l) { var a = ends.get(k); if (!a) ends.set(k, a = []); a.push(l); }
      g.forEach(function (l) { var n = l.xy.length; add(key(l.xy[0], l.xy[1]), l); add(key(l.xy[n - 2], l.xy[n - 1]), l); });
      g.forEach(function (l) { if (done.has(l)) return; done.add(l); var parts = [l.xy], side, k, m, x, y; for (side = 0; side < 2; side++) for (;;) { var e = side ? parts[0] : parts[parts.length - 1], q = side ? 0 : e.length - 2; x = e[q]; y = e[q + 1]; k = key(x, y); m = (ends.get(k) || []).filter(function (z) { return !done.has(z); }); if (!m.length) break; if (m.length > 1) { var ax = side ? e[2] - x : e[q - 2] - x, ay = side ? e[3] - y : e[q - 1] - y, turn = function (z) { var v = z.xy, f = key(v[0], v[1]) === k, h = v.length, bx = f ? v[2] - x : v[h - 4] - x, by = f ? v[3] - y : v[h - 3] - y; return (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1); }; m.sort(function (a, b) { return turn(a) - turn(b); }); }
          var z = m[0], v = z.xy, first = key(v[0], v[1]) === k, w = v; done.add(z); if (first === !!side) { w = []; for (var i = v.length - 2; i >= 0; i -= 2) w.push(v[i], v[i + 1]); } if (side) parts.unshift(w); else parts.push(w); }
        if (parts.length === 1) { out.push(l); return; } var xy = []; parts.forEach(function (p, j) { for (var i = j ? 2 : 0; i < p.length; i++) xy.push(p[i]); }); out.push(Object.assign({}, l, { xy: xy })); }); });
    return out;
  }
  var L = (O.join === false ? lines : join(lines)).map(function (l, i) { var n = l.xy.length / 2, far = new Float64Array(n), b = [1e99, 1e99, -1e99, -1e99], j, x, y; for (j = 0; j < n; j++) { x = l.xy[2 * j]; y = l.xy[2 * j + 1]; if (j) far[j] = far[j - 1] + Math.hypot(x - l.xy[2 * j - 2], y - l.xy[2 * j - 1]); if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return { i: i, xy: l.xy, far: far, len: far[n - 1] || 0, b: b, p: l.p || 0, text: l.text, size: l.size || O.size, ink: l.ink, from: l.from || 0 }; }).filter(function (l) { return l.len > 0 && l.text; }).sort(function (a, b) { return b.p - a.p || b.len - a.len; });
  function font(z) { return O.weight + ' ' + z + FACE; }
  function measure(t, z) { var k = z + '|' + t, m = wide.get(k), i; if (m) return m; if (!pen) pen = document.createElement('canvas').getContext('2d'); pen.font = font(z); m = { mid: [], w: pen.measureText(t).width, ch: Array.from(t) }; for (i = 0; i < m.ch.length; i++) { var a = pen.measureText(m.ch.slice(0, i + 1).join('')).width, c = pen.measureText(m.ch[i]).width; m.mid.push(a - c / 2); } wide.set(k, m); return m; }
  /* the spot at a distance along the line, a little evened out so that small kinks do not shake the letters */
  var hint = 0; function spot(l, d, out) { var f = l.far, a = hint < f.length - 1 && f[hint] <= d ? hint : 0, b = f.length - 1, m; if (a + 1 < f.length && d <= f[a + 1]) b = a + 1; while (b - a > 1) { m = (a + b) >> 1; if (f[m] <= d) a = m; else b = m; } hint = a; m = (d - f[a]) / (f[b] - f[a] || 1); out[0] = l.xy[2 * a] + (l.xy[2 * b] - l.xy[2 * a]) * m; out[1] = l.xy[2 * a + 1] + (l.xy[2 * b + 1] - l.xy[2 * a + 1]) * m; }
  var sit = 1, quiet = 0, off1 = false, cursor = 0, atK = 0, noK = 1e-9, no = new Set(), A = [0, 0], B = [0, 0], C = [0, 0];
  /* where every letter lies on the screen: [x, y, angle] each, or null when the line is too short or too crooked there */
  function lay(l, d, V, W, H, flip, kind) {
    var m = measure(l.text, l.size), k = V.k, half = m.w / 2, ease = l.size * .9, n = m.ch.length, out = new Float32Array(3 * n), i, s, a0 = 0, prev = 0, turn = 0, lo = 0, hi = 0; if ((d * k < half + ease || (l.len - d) * k < half + ease)) return null;
    if (flip === undefined) { spot(l, d - half / k, A); spot(l, d + half / k, B); flip = B[0] - A[0] < 0 || Math.abs(B[0] - A[0]) < 1e-9 && B[1] > A[1]; }
    for (i = 0; i < n; i++) { s = d + (flip ? half - m.mid[i] : m.mid[i] - half) / k; spot(l, s - ease / k, A); spot(l, s, C); spot(l, s + ease / k, B); var x = ((A[0] + B[0]) / 2 + C[0]) / 2, y = ((A[1] + B[1]) / 2 + C[1]) / 2, an = flip ? Math.atan2(A[1] - B[1], A[0] - B[0]) : Math.atan2(B[1] - A[1], B[0] - A[0]);
      if (i) { while (an - prev > Math.PI) an -= 2 * Math.PI; while (an - prev < -Math.PI) an += 2 * Math.PI; if (Math.abs(an - prev) > (kind ? 34 : 24) * D) return null; a0 = an - first; if (a0 < lo) lo = a0; if (a0 > hi) hi = a0; } else var first = an; prev = an; out[3 * i] = (x - V.x) * k + W / 2; out[3 * i + 1] = (y - V.y) * k + H / 2; out[3 * i + 2] = an; }
    if (hi - lo > (kind ? 1.25 : 1) * O.bend * D) return null; var mid = first + (lo + hi) / 2; mid = Math.atan2(Math.sin(mid), Math.cos(mid)); if (Math.abs(mid) > (kind ? 112 : 91) * D) return null; out.flip = flip; return out;
  }
  /* what a name covers, as a row of small squares */
  function squares(p, z) { var s = [], i, r = z * .62; for (i = 0; i < p.length; i += 3) s.push(p[i], p[i + 1], r); return s; }
  function hits(a, b, g) { for (var i = 0; i < a.length; i += 3) for (var j = 0; j < b.length; j += 3) if (Math.abs(a[i] - b[j]) < a[i + 2] + b[j + 2] + g && Math.abs(a[i + 1] - b[j + 1]) < a[i + 2] + b[j + 2] + g) return true; return false; }
  function off(s, list, g) { for (var j = 0; j < (list ? list.length : 0); j++) { var r = list[j]; for (var i = 0; i < s.length; i += 3) if (s[i] + s[i + 2] + g > r[0] && s[i] - s[i + 2] - g < r[2] && s[i + 1] + s[i + 2] + g > r[1] && s[i + 1] - s[i + 2] - g < r[3]) return true; } return false; }
  function boxed(s) { var x = 1e9, y = 1e9, X = -1e9, Y = -1e9, i; for (i = 0; i < s.length; i += 3) { x = Math.min(x, s[i] - s[i + 2]); X = Math.max(X, s[i] + s[i + 2]); y = Math.min(y, s[i + 1] - s[i + 2]); Y = Math.max(Y, s[i + 1] + s[i + 2]); } return [x, y, X, Y]; }
  /* all outlines first, then all letters, so that no outline covers a neighbor */
  function write(c, s, q, X, Y, o) { c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3.4; c.strokeStyle = o.bg; c.fillStyle = s.l.ink || o.fg; c.font = font(s.l.size); for (var pass = 0; pass < 2; pass++) { var m = measure(s.l.text, s.l.size), n = m.ch.length, i, p = s.p; for (i = 0; i < n; i++) { if (m.ch[i] === ' ') continue; var a = s.u >= 1 ? 1 : Math.max(0, Math.min(1, (s.u * (n + 3) - i) / 3)); if (a <= 0) break; var co = Math.cos(p[3 * i + 2]) * q, si = Math.sin(p[3 * i + 2]) * q; c.globalAlpha = a; c.setTransform(co, si, -si, co, (p[3 * i] - X) * q, (p[3 * i + 1] - Y) * q); if (pass) c.fillText(m.ch[i], 0, 0); else c.strokeText(m.ch[i], 0, 0); } } c.restore(); }
  function draw(c, view, o) {
    var W = o.w, H = o.h, k = view.k, now = o.now, dt = 0, e, busy = false, calm = was && was.x === view.x && was.y === view.y && was.k === k; if (was && now - was.t < 300 && now >= was.t) { dt = Math.max(1, now - was.t); e = Math.min(1, dt / 60); vx += ((view.x - was.x) / dt - vx) * e; vy += ((view.y - was.y) / dt - vy) * e; vk += (Math.log2(k / was.k) / dt - vk) * e; } else vx = vy = vk = 0; was = { t: now, x: view.x, y: view.y, k: k };
    var AH = 380, moving = Math.abs(vk) * AH * 100 + (Math.abs(vx) + Math.abs(vy)) * AH * k > .3, F = moving ? { x: view.x + vx * AH, y: view.y + vy * AH, k: k * Math.pow(2, vk * AH) } : view, fast = (Math.abs(vx) + Math.abs(vy)) * k * 1000 / Math.min(W, 700) > .9 || Math.abs(vk) * 1000 > .8;
    if (now - tickAt >= O.tick || now < tickAt) { tickAt = now; var AF = 2000; choose(F, view, moving ? { x: view.x + vx * AF, y: view.y + vy * AF, k: k * Math.pow(2, Math.max(-2, Math.min(2, vk * AF))) } : null, W, H, o, fast, now); }
    /* names at rest sit on whole screen dots, which is sharp. They slide off them when the map starts to move, and back on after a short rest: rounding at once would show as shaking */
    if (!dt) { sit = 1; quiet = 0; off1 = false; } quiet = calm ? quiet + dt : 0; if (!calm && sit) off1 = true; if (off1) { sit = Math.max(0, sit - Math.min(dt, 50) / 220); if (!sit) off1 = false; } else if (sit < 1 && quiet > 120) sit = Math.min(1, sit + Math.min(dt, 50) / 260); if (sit < 1) busy = true;
    var S = [], dead = []; live.forEach(function (s, id) { var p = lay(s.l, s.d, view, W, H, s.flip, 1); if (!p) { if (!s.p) { dead.push(id); return; } s.out = s.out || now; if (now - s.out > 60) { dead.push(id); return; } p = s.p; } s.p = p; var u = (now - s.t0) / O.write; if (s.out) u = Math.min(u, s.from - (now - s.out) / (O.write * .45)); u = u > 1 ? 1 : u; s.u = u; if (s.out && u <= 0) { dead.push(id); return; } if (u < 1) busy = true; S.push(s); }); dead.forEach(function (id) { live.delete(id); });
    /* a name still being written is written letter by letter. A finished one is kept as one picture until its bend has changed by a third of a pixel, at most five new pictures at a time: turned letters are slow to draw */
    var q = o.dpr || 1, ways = o.fg + o.bg + q, fresh = 0, sitE = sit * sit * (3 - 2 * sit); S.forEach(function (s) { var z = s.l.size, p = s.p, n = p.length, i, b; if (s.u < 1) { s.pic = null; write(c, s, q, 0, 0, o); return; }
      b = boxed(squares(p, z)); if (b[2] < 0 || b[3] < 0 || b[0] > W || b[1] > H) return; var g = s.pic, same = g && g.ways === ways, e = 0; if (same) { for (i = 0; i < n; i += 3) e = Math.max(e, Math.abs(p[i] - p[0] - g.p[i] + g.p[0]), Math.abs(p[i + 1] - p[1] - g.p[i + 1] + g.p[1]), Math.abs(p[i + 2] - g.p[i + 2]) * 8); same = e < .34 || fresh > 4 && e < 1.4; if (e >= .34) busy = true; }
      if (!same) { fresh++; var x = Math.floor(b[0]) - 3, y = Math.floor(b[1]) - 3, w = Math.ceil((b[2] - x + 5) * q), h = Math.ceil((b[3] - y + 5) * q), cv = g && g.cv; if (!cv || cv.width < w || cv.height < h) { cv = document.createElement('canvas'); cv.width = w + 12; cv.height = h + 12; } var t = cv.getContext('2d'); t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, cv.width, cv.height); write(t, s, q, x, y, o); g = s.pic = { cv: cv, w: w, h: h, x: x - p[0], y: y - p[1], p: p, ways: ways }; }
      var X = (p[0] + g.x) * q, Y = (p[1] + g.y) * q; if (calm && !off1) { s.jx = Math.round(X) - X; s.jy = Math.round(Y) - Y; } c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(g.cv, 0, 0, g.w, g.h, X + (s.jx || 0) * sitE, Y + (s.jy || 0) * sitE, g.w, g.h); });
    c.globalAlpha = 1; c.setTransform(o.dpr || 1, 0, 0, o.dpr || 1, 0, 0); last = now; return busy || moving;
  }
  function choose(F, V, Z, W, H, o, fast, now) {
    var used = [], names = new Map(), id, still = matchStill(), ahead = Z && (o.keepOff || []).map(function (r) { var x = ((r[0] + r[2] - W) / 2 / V.k + V.x - Z.x) * Z.k + W / 2, y = ((r[1] + r[3] - H) / 2 / V.k + V.y - Z.y) * Z.k + H / 2, a = (r[2] - r[0]) / 2, b = (r[3] - r[1]) / 2; return [x - a, y - b, x + a, y + b]; });
    function near2(l, x, y) { var a = names.get(l.text), i, u; if (a && a.some(function (q) { return Math.hypot(q[0] - x, q[1] - y) < O.apart; })) return true; for (i = 0; i < used.length; i++) { u = used[i].b; if (x > u[0] && x < u[2] && y > u[1] && y < u[3] && hits([x, y, l.size * .6], used[i].s, 0)) return true; } return false; }
    function put(l, s, d, flip) { var u = { s: s, b: boxed(s) }, z = Z && lay(l, d, Z, W, H, flip, 1); if (z) { u.z = squares(z, l.size); u.zb = boxed(u.z); } used.push(u); var a = names.get(l.text); if (!a) names.set(l.text, a = []); a.push([s[(s.length / 6 | 0) * 3], s[(s.length / 6 | 0) * 3 + 1]]); }
    function free(s, g) { if (off(s, o.keepOff, g)) return false; var b = boxed(s), i, u; for (i = 0; i < used.length; i++) { u = used[i].b; if (b[0] < u[2] + g && b[2] > u[0] - g && b[1] < u[3] + g && b[3] > u[1] - g && hits(s, used[i].s, g)) return false; } return true; }
    /* the ones that show stay, the more important first, until something is about to reach them */
    Array.from(live).filter(function (x) { return !x[1].out; }).sort(function (a, b) { return b[1].l.p - a[1].l.p || a[1].t0 - b[1].t0; }).forEach(function (x) { var s = x[1], l = s.l, p = lay(l, s.d, F, W, H, s.flip, 1), q = p && squares(p, l.size), b = q && boxed(q), gone = !q || F.k < l.from || !free(q, 0) || twinNear(l, q) || off(squares(s.p || p, l.size), o.keepOff, 0); if (gone && !(b && (b[0] > W || b[1] > H || b[2] < 0 || b[3] < 0))) { s.out = now; s.from = Math.max(.01, Math.min(1, (now - s.t0) / O.write)); } else if (!q || b[0] > W + 80 || b[1] > H + 80 || b[2] < -80 || b[3] < -80) live.delete(x[0]); else put(l, q, s.d, s.flip); });
    function twinNear(l, s) { var a = names.get(l.text), x = s[(s.length / 6 | 0) * 3], y = s[(s.length / 6 | 0) * 3 + 1]; return a && a.some(function (q) { return Math.hypot(q[0] - x, q[1] - y) < O.apart * .6; }); }
    /* will it still have room in a second, at this speed? */
    function later(l, d, flip) { if (!Z) return true; spot(l, d, C); var x = (C[0] - Z.x) * Z.k + W / 2, y = (C[1] - Z.y) * Z.k + H / 2, p, s, b, i, u; if (x < 0 || y < 0 || x > W || y > H) return false; if (!(p = lay(l, d, Z, W, H, flip, 1))) return false; s = squares(p, l.size); if (off(s, ahead, 2)) return false; b = boxed(s); for (i = 0; i < used.length; i++) if ((u = used[i].zb) && b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1] && hits(s, used[i].z, 0)) return false; return true; }
    function spotInView(l, d, X) { spot(l, d, C); var pad = O.every / F.k * .5; return C[0] > X[0] - pad && C[0] < X[2] + pad && C[1] > X[1] - pad && C[1] < X[3] + pad; }
    if (fast) return; var X = [F.x - W / 2 / F.k, F.y - H / 2 / F.k, F.x + W / 2 / F.k, F.y + H / 2 / F.k], room = O.cap - live.size, made = 0, work = 160, all = L.length, seen;
    if (F.k !== atK) { atK = F.k; if (Math.abs(Math.log2(F.k / noK)) > .12) { noK = F.k; no.clear(); } }
    if (cursor >= all) cursor = 0; for (seen = 0; seen < all && room > 0 && work > 0; seen++, cursor = (cursor + 1) % all) { var l = L[cursor], b = l.b; if (F.k < l.from || Z && Z.k < l.from || b[2] < X[0] || b[0] > X[2] || b[3] < X[1] || b[1] > X[3]) continue; var px = l.len * F.k; if (px < l.text.length * l.size * .5) continue;
      for (var step = 0; step < 14; step++) { var parts = 1 << step; if (step && Math.min(px, Z ? l.len * Z.k : px) / parts < O.every) break; for (var j = 1; j < 2 * parts && room > 0; j += 2) { id = l.i + ' ' + j / parts; if (live.has(id) || no.has(id)) continue; var d0 = l.len * j / (2 * parts), d1 = spotInView(l, d0, X) ? d0 : -1; if (d1 < 0) continue; for (var tries = 0, ok = false, bent = 0; tries < 5 && !ok && room > 0; tries++) { var d = d0 + l.len / (2 * parts) * [0, .22, -.22, .44, -.44][tries]; spot(l, d, C); if (C[0] < X[0] || C[0] > X[2] || C[1] < X[1] || C[1] > X[3]) continue;
        var ex = (C[0] - F.x) * F.k + W / 2, ey = (C[1] - F.y) * F.k + H / 2; if (off([ex, ey, l.size * .6], o.keepOff, 5) || near2(l, ex, ey)) continue; work--; var p = lay(l, d, F, W, H), q; if (!p) { if (++bent === 5) no.add(id); continue; } q = squares(p, l.size); if (!free(q, 5) || !later(l, d, p.flip)) continue; if (Z) { var p2 = lay(l, d, V, W, H, p.flip); if (!p2 || off(squares(p2, l.size), o.keepOff, 3)) continue; }
        live.set(id, { l: l, d: d, flip: p.flip, t0: still ? now - 1e4 : now + (made++ % 8) * 40, u: 0, out: 0, from: 1, p: null }); put(l, q, d, p.flip); room--; ok = true; } } } }
  }
  function matchStill() { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  return { draw: draw, clear: function () { live.clear(); was = null; tickAt = -1e9; }, shown: function () { return Array.from(live.values()).filter(function (s) { return !s.out; }).map(function (s) { return { line: s.l.i, text: s.l.text, at: s.d, letters: s.p }; }); } };
};
if (typeof module === 'object' && module.exports) module.exports = CalmLabels;
