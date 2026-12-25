// Copyright (c) 2026 LFC Foundry. MIT License.
// node modules/story-glide/test/run.js   The parts that need no page: the mover and the layouts. The tour itself is checked by browser.html.
var assert = require('assert'), path = require('path'), G = require(path.join(__dirname, '..', 'story-glide.js')), n = 0;
function ok(name, f) { f(); n++; console.log('ok - ' + name); }
function rnd(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
function view(N, seed, s) { var r = rnd(seed), v = { x: [], y: [], r: [] }, i; for (i = 0; i < N; i++) { v.x.push(r() * s); v.y.push(r() * s); v.r.push(2 + r()); } return v; }
function near(a, b, e, m) { assert(Math.abs(a - b) <= e, m + ': ' + a + ' is not ' + b); }
var N = 300, A = view(N, 7, 500), B = view(N, 11, 900), grp = A.x.map(function (_, i) { return i % 5; });
[{ ms: 1000 }, { ms: 1000, group: grp, gap: 100 }, { ms: 1000, group: grp, carry: true }, { ms: 1000, group: grp, carry: true, gap: 50 }, { ms: 1000, plain: true }].forEach(function (o) {
  ok('a move starts where the dots are and ends exactly on the new view ' + JSON.stringify(Object.keys(o)), function () {
    var m = G.mover(N), i, d; m.set(A); d = m.go(B, 5000, o); assert.strictEqual(d, 1000 + 4 * (o.gap || 0)); m.tick(5000);
    for (i = 0; i < N; i++) near(m.x[i], A.x[i], .01, 'start');
    for (var t = 5016; t <= 5000 + d; t += 16) m.tick(t); m.tick(5000 + d); assert(!m.busy);
    for (i = 0; i < N; i++) { near(m.x[i], B.x[i], .001, 'end x'); near(m.y[i], B.y[i], .001, 'end y'); near(m.r[i], B.r[i], .001, 'end r'); assert.strictEqual(m.a[i], 1); }
  });
});
ok('an interrupted move keeps its place and its speed: no jump and no sudden stop', function () {
  var m = G.mover(1), t, last, v0, v1; m.set({ x: [0], y: [0], r: [3] }); m.go({ x: [1000], y: [0], r: [3] }, 0, { ms: 1000 });
  for (t = 10; t <= 500; t += 10) { last = m.x[0]; m.tick(t); } v0 = m.x[0] - last; last = m.x[0];
  m.go({ x: [0], y: [0], r: [3] }, 500, { ms: 1000 }); assert.strictEqual(m.x[0], last); m.tick(510); v1 = m.x[0] - last;
  assert(v0 > 15 && v1 > v0 * .85, 'speed went from ' + v0 + ' to ' + v1); for (t = 520; t <= 1500; t += 10) m.tick(t); assert.strictEqual(m.x[0], 0);
});
ok('a second move from rest does not inherit speed from an earlier one', function () { var m = G.mover(1); m.set({ x: [0], y: [0], r: [1] }); m.go({ x: [100], y: [0], r: [1] }, 0, { ms: 100 }); m.tick(50); m.tick(200); m.go({ x: [100], y: [0], r: [1] }, 300, { ms: 100 }); m.go({ x: [100], y: [0], r: [1] }, 300, { ms: 100 }); m.tick(350); assert.strictEqual(m.x[0], 100); });
ok('carry: the group travels as a block', function () { var m = G.mover(2), v; m.set({ x: [0, 10], y: [0, 0], r: [1, 1] }); m.go({ x: [500, 510], y: [0, 0], r: [1, 1] }, 0, { ms: 1000, group: [0, 0], carry: true }); m.tick(600); v = (m.x[0] + m.x[1]) / 2; assert(v > 50 && v < 450); assert(Math.abs(m.x[1] - m.x[0]) <= 10.01); });
ok('hidden dots fade with a', function () { var m = G.mover(1); m.set({ x: [0], y: [0], r: [1], a: [0] }); m.go({ x: [0], y: [0], r: [1] }, 0, { ms: 100 }); m.tick(50); near(m.a[0], .5, .01, 'half'); m.tick(100); assert.strictEqual(m.a[0], 1); });
ok('stacks: every dot once, inside its column, counts right, nothing overlaps', function () {
  var r = rnd(3), col = [], i, j, v; for (i = 0; i < 500; i++) col.push(Math.floor(r() * r() * 8)); v = G.stacks(col, 8, { left: 10, width: 400, base: 600, height: 500, gap: 8 });
  assert.strictEqual(v.counts.reduce(function (a, b) { return a + b; }), 500);
  for (i = 0; i < 500; i++) { assert(v.x[i] - v.r[i] >= 10 + col[i] * 50 - .01 && v.x[i] + v.r[i] <= 60 + col[i] * 50 + .01); assert(v.y[i] >= 100 && v.y[i] < 600); for (j = 0; j < i; j++) assert(Math.hypot(v.x[i] - v.x[j], v.y[i] - v.y[j]) >= v.r[i] + v.r[j] - .01); }
});
ok('stacks: a dot with column -1 is left out', function () { var v = G.stacks([0, -1, 0], 1, { left: 0, width: 50, base: 50, height: 50 }); assert.strictEqual(v.counts[0], 2); assert.strictEqual(v.r[1], 0); });
ok('boxes: every dot inside its own box, below the name', function () {
  var r = rnd(5), g = [], i, v, c; for (i = 0; i < 400; i++) g.push(Math.floor(r() * 9)); v = G.boxes(g, [8, 7, 6, 5, 4, 3, 2, 1, 0], { left: 5, top: 50, width: 390, height: 500, cols: 3 });
  assert.strictEqual(v.cells.length, 9); for (i = 0; i < 400; i++) { c = v.cells[8 - g[i]]; assert.strictEqual(c.group, g[i]); assert(v.x[i] > c.left && v.x[i] < c.left + c.width && v.y[i] > c.top + 17 && v.y[i] < c.top + c.height + 1); }
});
console.log(n + ' checks passed');
