// Copyright (c) 2026 LFC Foundry. MIT License
// node test/run.js
const C = require('../crow-flies.js'), A = require('assert'), K = require('./known.js'); let n = 0; const ok = (name, f) => { f(); n++; console.log('ok', name); }, near = (a, b, e) => A(Math.abs(a - b) < e, `${a} is not ${b}`);
const D = [-83.0458, 42.3314], L = [-118.2437, 34.0522];
for (const [name, a, b, m] of K) ok(name + ', right to a millimeter, both ways', () => { near(C.meters(a, b), m, .001); near(C.meters(b, a), m, .001); });
ok('the same place is 0', () => { A.equal(C.meters(D, D), 0); A.equal(C.meters([180, 5], [-180, 5]), 0); A(C.meters([10, 90], [90, 90]) < 1e-6); });
ok('miles and kilometers', () => { near(C.miles(D, L), C.meters(D, L) / 1609.344, 1e-9); near(C.km(D, L), C.meters(D, L) / 1000, 1e-9); });
ok('every way to write a place gives the same answer', () => { const m = C.meters(D, L); for (const p of [{ lon: D[0], lat: D[1] }, { lng: D[0], lat: D[1] }, { longitude: D[0], latitude: D[1] }, Float64Array.from(D), [D[0] - 360, D[1]]]) near(C.meters(p, L), m, 1e-6); });
ok('ready to show', () => { A.equal(C.text(D, L), '1,983 miles'); A.equal(C.text(D, L, 'km'), '3,192 km'); A.equal(C.text([0, 0], [0, .01455]), '1.0 mile'); A.equal(C.text([0, 0], [1, 0]), '69.2 miles'); A.equal(C.text(D, D), '0 feet'); A.equal(C.text([0, 0], [0, .0005]), '181 feet'); A.equal(C.text([0, 0], [0, .0005], 'km'), '55 meters'); A.equal(C.text([0, 0], [0, .00146]), '0.1 miles'); A.equal(C.text([0, 0], [0, 1.4555]), '100 miles'); });
ok('mistakes are named', () => { A.throws(() => C.meters([42, -118], L), /past the pole.*\[longitude, latitude\]/); A.throws(() => C.meters(null, L), /first place/); A.throws(() => C.meters(D, ['a', 2]), /second place/); A.throws(() => C.meters(D, { lat: 3 }), /second place/); A.throws(() => C.meters(D, [NaN, 1]), /second place/); A.throws(() => C.text(D, L, 'feet'), /miles/); });
ok('going by way of a third place is never shorter', () => { let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647, p = () => [-180 + 360 * r(), -90 + 180 * r()]; for (let i = 0; i < 2000; i++) { const a = p(), b = p(), c = p(); A(C.meters(a, b) <= C.meters(a, c) + C.meters(c, b) + 1e-3); } });
console.log(n + ' checks passed');
