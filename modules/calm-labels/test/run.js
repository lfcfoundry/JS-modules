// Copyright (c) 2026 LFC Foundry. MIT License.
// node modules/calm-labels/test/run.js   The rules, checked on a stand-in canvas with a clock moved by hand. Real drawing is checked by browser.html.
var assert = require('assert'), path = require('path'), n = 0;
function ctx() { var c = { font: '12px x', drawn: 0, measureText: function (t) { return { width: t.length * parseFloat(/([\d.]+)px/.exec(c.font)[1]) * .55 }; } }; ['scale', 'strokeText', 'fillText'].forEach(function (k) { c[k] = function () {}; }); c.drawImage = function () { c.drawn++; }; return c; }
global.document = { createElement: function () { var c = ctx(); return { width: 0, height: 0, getContext: function () { return c; } }; } };
var CalmLabels = require(path.join(__dirname, '..', 'calm-labels.js'));
function ok(name, f) { f(); n++; console.log('ok - ' + name); }
function rnd(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
function town(i, r) { return { text: 'Town ' + 'abcdefghijkl'.slice(0, 2 + i % 9) + i, x: r() * 10, y: r() * 10, p: 300 - i * .2 }; }
function fly(places, path, frames, opt) {
  var L = CalmLabels.map(places, opt), c = ctx(), log = [], f, v; for (f = 0; f < frames; f++) { v = path(f / 60); L.draw(c, v, { w: 420, h: 760, dpr: 1, now: 1000 + f * 1000 / 60, phone: true, fg: '#000', bg: '#fff' }); log.push(new Set(L.shown())); } return { labels: L, log: log, ctx: c };
}
function brief(log) { var born = new Map(), k = 0; log.forEach(function (s, f) { s.forEach(function (id) { if (!log[f - 1] || !log[f - 1].has(id)) born.set(id, f); }); if (f) log[f - 1].forEach(function (id) { if (!s.has(id) && born.get(id) > 0 && f - born.get(id) < 60) k++; }); }); return k; }
var r = rnd(5), places = []; for (var i = 0; i < 900; i++) places.push(town(i, r));
var zoomIn = function (t) { return { x: 5, y: 5, k: 40 * Math.pow(2, Math.min(t, 5) * .8) }; }, still = function () { return { x: 5, y: 5, k: 60 }; };

ok('names come in, and a map standing still comes to rest with nothing changing', function () {
  var a = fly(places, still, 240), last = a.log[239], old = a.log[180]; assert(last.size > 15, last.size + ' names'); assert.strictEqual(last.size, old.size); last.forEach(function (id) { assert(old.has(id)); });
  assert.strictEqual(a.labels.draw(ctx(), still(), { w: 420, h: 760, dpr: 1, now: 1000 + 240 * 1000 / 60, phone: true, fg: '#000', bg: '#fff' }), false);
});
ok('the most important place in view has its name', function () { var a = fly([{ text: 'Capital', x: 5, y: 5, p: 400 }].concat(places), still, 120); assert(a.log[119].has(0)); });
ok('the same trip gives the same names every time', function () { var a = fly(places, zoomIn, 200), b = fly(places, zoomIn, 200); a.log.forEach(function (s, f) { assert.deepStrictEqual(Array.from(s), Array.from(b.log[f])); }); });
ok('on maps, fewer names come and go within a second than without the two map rules', function () {
  var path = function (t) { return { x: 5 + Math.sin(t) * 1.5, y: 5, k: 60 * Math.pow(2, 1.6 * Math.sin(t * .9)) }; }, now = brief(fly(places, path, 600).log), before = brief(fly(places, path, 600, { glide: 0, first: 0, far: 2, lead: 16 }).log); console.log('     ' + now + ' against ' + before); assert(now < before);
});
ok('a new, more important name does not push out one that is showing', function () {
  var L = CalmLabels({ first: 1 }), c = ctx(), o = { w: 400, h: 200, dpr: 1, fg: '#000', bg: '#fff' }, a = { id: 'a', x: 100, y: 100, r: 3, p: 10, text: 'First here', sides: [0] }, b = { id: 'b', x: 110, y: 102, r: 3, p: 400, text: 'Bigger place', sides: [0] }, f;
  for (f = 0; f < 90; f++) { o.now = 1000 + f * 16; L.draw(c, [Object.assign({}, a)], o); } assert.deepStrictEqual(L.shown(), ['a']); for (; f < 300; f++) { o.now = 1000 + f * 16; L.draw(c, [Object.assign({}, a), Object.assign({}, b)], o); } assert.deepStrictEqual(L.shown(), ['a']);
});
ok('a name in the way glides to a free side of its dot instead of leaving', function () {
  function run(glide) { var L = CalmLabels({ glide: glide, first: 1 }), c = ctx(), o = { w: 500, h: 200, dpr: 1, fg: '#000', bg: '#fff' }, f; for (f = 0; f < 240; f++) { o.now = 1000 + f * 16; var x = Math.max(310, 420 - Math.max(0, f - 80) * 1.2); L.draw(c, [{ id: 'big', x: x, y: 100, r: 3, p: 400, text: 'Moves in', sides: [1] }, { id: 'a', x: 200, y: 100, r: 3, p: 10, text: 'Standing here' }], o); } return L; }
  var on = run(1), off = run(0); assert(on.tally.slid >= 1); assert(on.shown().indexOf('a') >= 0); assert.strictEqual(off.tally.slid, 0); assert(off.tally.gone > on.tally.gone);
});
ok('names stay out of a box that must be kept clear', function () {
  var L = CalmLabels(), c = ctx(), o = { w: 400, h: 200, dpr: 1, fg: '#000', bg: '#fff', keepOff: [[60, 60, 300, 140]] }, f; for (f = 0; f < 120; f++) { o.now = 1000 + f * 16; L.draw(c, [{ id: 'in', x: 180, y: 100, r: 3, p: 100, text: 'Covered' }, { id: 'out', x: 180, y: 180, r: 3, p: 100, text: 'Free' }], o); } assert.deepStrictEqual(L.shown(), ['out']);
});
ok('clear() takes every name away, and the clock may start again from anywhere', function () { var a = fly(places, still, 60); a.labels.clear(); assert.strictEqual(a.labels.shown().length, 0); a.labels.draw(ctx(), still(), { w: 420, h: 760, dpr: 1, now: 20, phone: true, fg: '#000', bg: '#fff' }); a.labels.draw(ctx(), still(), { w: 420, h: 760, dpr: 1, now: 700, phone: true, fg: '#000', bg: '#fff' }); assert(a.labels.shown().length > 5); });
ok('no names, no places, no trouble', function () { assert.strictEqual(fly([], still, 5).log[4].size, 0); });

/* rules, areas, passing and staying */
ok('rules: a hidden name is gone and leaves its room, a restyled one keeps its place, and taking the rules off brings all back', function () {
  var at = [{ text: 'Big Town', x: 5, y: 5, p: 300, level: 'city', people: 90000 }, { text: 'San Small', x: 5.1, y: 5, p: 200, level: 'city', people: 900 }], L = CalmLabels.map(at, { sides: [0] }), c = ctx(), f = 0, go = function (n) { for (n += f; f < n; f++) L.draw(c, { x: 5, y: 5, k: 60 }, { w: 420, h: 760, dpr: 1, now: 1000 + f * 1000 / 60, fg: '#000', bg: '#fff' }); return L.shown().join(); };
  assert.strictEqual(go(120), '0'); L.look(CalmLabels.rules([{ for: 'city', when: 'people', op: 'over', value: '50k', show: '0' }])); assert.strictEqual(go(200), '1');
  L.look(CalmLabels.rules([{ for: 'any', when: 'name', value: 'san', color: '#a00', size: '1.3', caps: '1' }, { for: 'city', when: 'people', op: 'over', value: '50,000', show: '0' }])); assert.strictEqual(go(30), '1'); L.look(null); go(60); assert(L.shown().length === 1);
});
ok('rules: a later rule wins, and a rule about a missing number does not apply', function () {
  var f = CalmLabels.rules([{ for: 'any', when: 'always', show: '0' }, { for: 'state', when: 'always', show: '1', color: 'red', weight: '800' }, { for: 'any', when: 'figure', op: 'under', value: '5%', slant: 'italic', show: '1' }]);
  assert.strictEqual(f({ level: 'city', text: 'a' }), null); assert.deepStrictEqual(f({ level: 'state', text: 'a' }), { color: 'red', weight: 800 }); assert.deepStrictEqual(f({ level: 'state', value: 3 }), { color: 'red', weight: 800, italic: true });
});
ok('two areas in one line: the tall one moves its name a line and both show; a name too wide for its area stays out', function () {
  var a = [{ text: 'Nevada', x: 5, y: 5, p: 300, wide: 3, tall: 1 }, { text: 'California', x: 5.4, y: 5, p: 200, wide: 3, tall: 3 }, { text: 'Rhode Island', x: 5, y: 7, p: 400, wide: .3, tall: .3 }], r = fly(a, still, 120); assert.deepStrictEqual(Array.from(r.log[119]).sort(), [0, 1]);
});
ok('names that pass each other both stay when `pass` is on, and a followed name stays inside the picture', function () {
  function run(pass) { var L = CalmLabels(), c = ctx(), f, o = { w: 600, h: 200, dpr: 1, fg: '#000', bg: '#fff', pass: pass, few: 9 }; for (f = 0; f < 200; f++) { o.now = 1000 + f * 16; var u = Math.max(0, f - 100) * 3; L.draw(c, [{ id: 'a', x: 100 + u, y: 100, gx: 100 + (f > 95 ? 300 : 0), gy: 100, r: 3, p: 10, text: 'Going right' }, { id: 'b', x: 400 - u, y: 104, gx: 400 - (f > 95 ? 300 : 0), gy: 104, r: 3, p: 9, text: 'Going left' }], o); } return L.tally.gone; }
  assert.strictEqual(run(true), 0); assert(run(false) > 0);
  var L = CalmLabels(), c = ctx(), f, seen = 0; c.drawImage = function (a, x) { if (arguments.length === 5) { seen++; assert(x >= -4, 'left at ' + x); } }; for (f = 0; f < 200; f++) L.draw(c, [{ id: 'me', x: 300 - f * 1.6, y: 60, r: 3, p: 1000, text: 'Followed name', stay: true, sides: [1] }], { w: 400, h: 200, dpr: 1, now: 1000 + f * 16, fg: '#000', bg: '#fff' }); assert(seen > 20);
});
ok('in a very quick zoom fewer names come and go within a second', function () { var quick = function (t) { return { x: 5, y: 5, k: 20 * Math.pow(2, Math.min(2, Math.max(0, t - 1)) * 2.5) }; }, on = brief(fly(places, quick, 300).log), off = brief(fly(places, quick, 300, { swift: false }).log); console.log('     ' + on + ' against ' + off); assert(on < off); });

/* names with lines: counted by walking along every drawn line in half-pixel steps, without the module's own geometry */
function count(L, R) {
  var names = 0, through = 0, cross = 0, walk = R.map(function (q) { var o = []; q.parts.forEach(function (p) { for (var k = 1; k < p.length; k++) { var m = Math.ceil(Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]) * 2), t; for (t = 0; t <= m; t++) o.push([p[k - 1][0] + (p[k][0] - p[k - 1][0]) * t / m, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * t / m]); } }); return o; });
  R.forEach(function (a, i) { if (a.shown) R.forEach(function (b, j) { if (i === j || !b.shown) return; if (j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) names++; if (walk[i].some(function (p) { return p[0] > b.x && p[0] < b.x + b.w && p[1] > b.y && p[1] < b.y + b.h; })) through++; if (j > i && walk[i].some(function (p) { return walk[j].some(function (q) { return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) < .6; }); })) cross++; }); });
  return names + ' ' + through + ' ' + cross;
}
function crowd(m, seed) { var r = rnd(seed), at = [[300, 300], [600, 400], [500, 200]], l = [], i; for (i = 0; i < m; i++) l.push({ w: Math.round(50 + r() * 110), x: at[i % 3][0] + (r() + r() - 1) * 180, y: at[i % 3][1] + (r() + r() - 1) * 140, h: 20, p: m - i }); return l; }
var PIC = { w: 960, h: 720, avoid: [[0, 0, 220, 190]] };
['bend', 'move', 'break', 'hide'].forEach(function (how) { ok('lines keep off names and each other: ' + how, function () { [[7, 3], [15, 4], [25, 5]].forEach(function (q) { var L = crowd(q[0], q[1]), R = CalmLabels.place(L, Object.assign({ crowded: how }, PIC)); assert.strictEqual(count(L, R), '0 0 0', q + ''); assert.strictEqual(R.length, L.length); }); }); });
ok('with a changing number after the name, every line meets the name itself, and a name without a line starts at its dot', function () {
  ['bend', 'move', 'break', 'hide'].forEach(function (how) { [[7, 3], [15, 4], [25, 5]].forEach(function (q) { var L = crowd(q[0], q[1]); L.forEach(function (l) { l.fixed = Math.round(l.w * .55); }); var R = CalmLabels.place(L, Object.assign({ crowded: how }, PIC)); assert.strictEqual(count(L, R).split(' ')[0], '0');
    R.forEach(function (s, i) { if (!s.shown) return; var end = s.line.length ? s.line[s.line.length - 1] : [L[i].x, L[i].y], dx = Math.max(s.x - end[0], 0, end[0] - s.x - L[i].fixed), dy = Math.max(s.y - end[1], 0, end[1] - s.y - s.h); assert(Math.hypot(dx, dy) < 18, how + ' ' + i + ': ' + dx + ', ' + dy); }); console.log('     ' + how + ' ' + q[0] + ': ' + count(L, R)); }); });
});
ok("far too many names: 'hide' leaves no line in the way and keeps the most important name", function () { var L = crowd(60, 6), R = CalmLabels.place(L, Object.assign({ crowded: 'hide' }, PIC)); assert.strictEqual(R.crossings, 0); assert(R[0].shown); assert(R.some(function (q) { return !q.shown; })); });
ok('names keep to the picture and out of clear boxes, and the same labels give the same spots', function () { var L = crowd(20, 8), a = CalmLabels.place(L, PIC), b = CalmLabels.place(L, PIC); assert.deepStrictEqual(a, b); a.forEach(function (q) { assert(q.x >= 8 && q.y >= 8 && q.x + q.w <= 952 && q.y + q.h <= 712 && !(q.x < 220 && q.y < 190)); }); assert.deepStrictEqual(Array.from(CalmLabels.place([], PIC)), []); });
/* named areas: a 7 x 6 checkerboard of 80 x 70 areas, some of them named; steps of every line that lie on another named area */
function areas(m, seed, size) { var r = rnd(seed), pick = [], k; while (pick.length < m) { k = Math.floor(r() * 42); if (pick.indexOf(k) < 0) pick.push(k); } var L = pick.map(function (q, i) { return { x: 300 + (q % 7) * 80 + 40, y: 130 + Math.floor(q / 7) * 70 + 35, w: size || Math.round(90 + r() * 60), h: 20, p: m - i }; });
  function at(x, y) { var a = Math.floor((x - 300) / 80), b = Math.floor((y - 130) / 70); return a < 0 || a > 6 || b < 0 || b > 5 ? -1 : pick.indexOf(b * 7 + a); } return { L: L, at: at, on: function (R) { var c = 0; R.forEach(function (q, i) { q.parts.forEach(function (p) { for (var k = 1; k < p.length; k++) for (var t = 0; t <= 100; t++) { var z = at(p[k - 1][0] + (p[k][0] - p[k - 1][0]) * t / 100, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * t / 100); if (z >= 0 && z !== i) { c++; break; } } }); }); return c; } }; }
ok('named areas: far fewer lines run over another named area, and still none over a name', function () { var on = 0, off = 0; [[9, 4], [12, 5], [16, 6], [16, 7], [20, 8], [20, 9]].forEach(function (q) { var A = areas(q[0], q[1]), o = { w: 960, h: 720, busy: function (x, y) { return x > 300 && x < 860 && y > 130 && y < 550 ? 1 : 0; } }, a = CalmLabels.place(A.L, o), b = CalmLabels.place(A.L, Object.assign({ areaOf: A.at }, o)); assert.strictEqual(count(A.L, b), '0 0 0', q + ''); off += A.on(a); on += A.on(b); }); console.log('     ' + on + ' against ' + off); assert(on * 2 < off); });
ok('named areas: a name that fits sits in its own area, without a line', function () { var A = areas(12, 9, 56); CalmLabels.place(A.L, { w: 960, h: 720, areaOf: A.at, busy: function () { return 1; } }).forEach(function (q, i) { assert.strictEqual(q.line.length, 0); [[0, 0], [q.w, 0], [0, q.h], [q.w, q.h]].forEach(function (c) { assert.strictEqual(A.at(q.x + c[0], q.y + c[1]), i); }); }); });
console.log(n + ' checks passed');
