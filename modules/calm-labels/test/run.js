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
console.log(n + ' checks passed');
