var place;(function(){
  /* ---- names with lines: finds a spot for every label once, so that lines keep off names, dots and each other. Nothing here changes with time: place once, then draw the
     same spots in every picture of a film.
     labels: [{ x, y (the dot), w, h (room for its longest text), p (importance), fixed (width of the part that is always there, when a changing number follows it: the line then always meets that part) }]
     o: { w, h, pad, avoid: [[x, y, w, h]], busy(x, y) 0 to 1 (what a name should rather not cover, such as the map), crowded: 'move' | 'bend' | 'break' | 'hide', gap, reach }
     gives back, in the same order: [{ x, y, w, h (the text's box), line: [[x, y], ...] from the dot to the name, parts (the pieces to draw), shown }], with .crossings left */
  function place(labels, o) {
    o = o || {}; var W = o.w, H = o.h, pad = o.pad == null ? 8 : o.pad, gap = o.gap == null ? 5 : o.gap, mode = o.crowded || 'bend', avoid = o.avoid || [], n = labels.length, reach = o.reach || Math.max(W, H) * .6, G = 8, gw = Math.ceil(W / G) + 1, gh = Math.ceil(H / G) + 1, sum = new Float32Array((gw + 1) * (gh + 1)), i, j, k;
    if (o.busy) for (j = 0; j < gh; j++) for (i = 0, k = 0; i < gw; i++) { k += +o.busy(i * G, j * G) || 0; sum[(j + 1) * (gw + 1) + i + 1] = sum[j * (gw + 1) + i + 1] + k; }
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
        for (a = 0; a < n; a++) if (labels[a] !== l) { m = labels[a]; if (hits([x, y], [w, h], [m.x, m.y, 0, 0], 5)) c += 800; for (q = 1; q < line.length; q++) if (off(line[q - 1], line[q], m.x, m.y) < 6) c += 300; }
        for (q = 1; q < line.length; q++) len += Math.hypot(line[q][0] - line[q - 1][0], line[q][1] - line[q - 1][1]);
        c += len + len * len / 400 + (line.length ? 14 : 0) + (line.length > 2 ? 45 : 0) + (o.busy ? (a = covered(x, y, w, h)) * 340 + (a ? 40 : 0) : 0); all.push({ x: x, y: y, line: line, c: c });
      }
      function near(x, y) { // where the line meets the name: the middle of the side that faces the dot
        var cx = x + w / 2, cy = y + h / 2, dx = l.x - cx, dy = l.y - cy, ends = [], e, bend;
        if (Math.abs(dx) > w / 2 && (dx < 0 || !l.fixed)) ends.push(dx < 0 ? [x - gap, cy] : [x + w + gap, cy]); if (Math.abs(dy) > h / 2 + 4) ends.push([Math.max(x + 6, Math.min(x + (l.fixed || w) - 6, l.x)), dy < 0 ? y - 2 : y + h + 2]);
        for (e = 0; e < ends.length; e++) { put(x, y, [[l.x, l.y], ends[e]]);
          if (mode === 'bend') { if (!e && ends[e][1] === cy) { bend = dx < 0 ? ends[e][0] - 16 : ends[e][0] + 16; if ((bend - l.x) * dx < 0) { put(x, y, [[l.x, l.y], [bend, cy], ends[e]]); var turn = l.x + Math.sign(ends[e][0] - l.x) * Math.abs(cy - l.y); if (Math.abs(turn - l.x) < Math.abs(ends[e][0] - l.x) - 8) put(x, y, [[l.x, l.y], [turn, cy], ends[e]]); put(x, y, [[l.x, l.y], [l.x, cy], ends[e]]); } } } }
      }
      for (s = 0; s < 8; s++) { if (l.fixed && (s === 1 || s > 5)) continue; k = (l.fixed || w) / 2; x = l.x + [r, -r - w, -k, -k, r * .7, r * .7, -w - r * .7, -w - r * .7][s]; y = l.y + [-h / 2, -h / 2, -h - r, r, -h - r * .5, r * .5, -h - r * .5, r * .5][s]; put(x, y, []); }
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
  }
globalThis.place=place})();if(typeof module!=='undefined')module.exports=globalThis.place
