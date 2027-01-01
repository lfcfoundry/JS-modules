// node test/run.js
const C = require('../narrative-camera.js'), A = require('assert'); let n = 0; const ok = (name, f) => { f(); n++; console.log('ok', name); }, near = (a, b, e = 1e-9) => A(Math.abs(a - b) < e, `${a} is not ${b}`);
const S = [{ from: 0, to: 2, lon: 0, lat: 0, km: 4000, still: true }, { from: 5, to: 9, lon: 20, lat: 10, km: 500, tilt: 30 }], c = C.create({ stops: S });
ok('a still stop does not move', () => { const a = c.at(0), b = c.at(1.4); near(a.km, 4000); near(b.km, 4000); near(b.lon, 0); });
ok('it arrives exactly and creeps in while it holds', () => { near(c.at(5).lon, 20); near(c.at(5).tilt, 30); A(c.at(8).km < c.at(6).km && c.at(8).km > 500 * .95); });
ok('no jump anywhere, 60 a second', () => { let p = c.at(0), last = 0; for (let i = 1; i <= 540; i++) { const q = c.at(i / 60), d = Math.log(p.km / q.km); A(Math.abs(d - last) < .004, 'speed jumps at ' + i / 60); last = d; p = q; } });
ok('any order gives the same answer', () => { const a = JSON.stringify(c.at(3.3)); c.at(8); c.at(.1); A.equal(JSON.stringify(c.at(3.3)), a); });
ok('crosses the date line the short way', () => { const q = C.create({ stops: [{ from: 0, to: 1, lon: 170, lat: 0, km: 900 }, { from: 3, to: 4, lon: -170, lat: 0, km: 900 }] }); let p = 170; for (let t = 0; t <= 4; t += .05) { const v = q.at(t).lon; A(v >= p - 1e-9 && v - p < 3, 'jumped at ' + t); p = v; } near(q.at(3.5).lon, 190); });
ok('turns the short way', () => { const q = C.create({ stops: [{ from: 0, to: 1, lon: 0, lat: 0, km: 9, turn: 350 }, { from: 2, to: 3, lon: 0, lat: 0, km: 9, turn: 10 }] }); near(q.at(1.5).turn, 360); });
ok('holding says which stop', () => { A.equal(c.holding(3), null); A.equal(c.holding(6).km, 500); });
ok('bad stops are refused in plain words', () => { A.throws(() => C.create({ stops: [] }), /at least one/); A.throws(() => C.create({ stops: [{ from: 0, to: 1, lon: 0, lat: 0, km: 0 }] }), /above 0/); A.throws(() => C.create({ stops: [S[1], S[0]] }), /starts before/); A.throws(() => C.create({ stops: [{ from: 0, to: 1, lon: 0, km: 5 }] }), /lat/); });
ok('clock slows a stretch and goes back', () => { const k = C.clock([[10, 10], [12, 16]]); near(k(5), 5); near(k(13), 11); near(k(20), 16); for (const t of [3, 11.5, 15, 30]) near(k.film(k(t)), t); });
ok('track holds, runs and jumps', () => { const y = C.track([[1, 2, 10, 20], [3, 3, 50, 50]]); near(y(0), 10); near(y(1.5), 15); near(y(2.5), 20); near(y(3), 50); });
ok('changes name the picture and the share', () => { const f = C.changes([{ from: 1, to: 2 }, { from: 4, to: 6, steps: [[4, 5, .4], [5.5, 6, .6]] }]); A.deepEqual(f(0), { a: 0, p: -1 }); near(f(1.5).p, .5); A.deepEqual(f(3), { a: 1, p: -1 }); near(f(5.2).p, .4); A.deepEqual(f(7), { a: 2, p: -1 }); });
ok('glide starts at 0, ends at 1, never turns back', () => { let p = 0; near(C.glide(1, 4, .8, 0), 0); near(C.glide(1, 4, .8, 9), 1); for (let t = 1; t <= 4; t += .01) { const v = C.glide(1, 4, .8, t); A(v >= p); p = v; } near(C.glide(0, 1, 5, .5), .5); });
ok('a very long hold levels off', () => { const q = C.create({ stops: [{ from: 0, to: 600, lon: 0, lat: 0, km: 1000 }] }); A(q.at(600).km > 860 && q.at(600).km < 870); A(q.at(18).km > 905); });
ok('glide with no length is a jump', () => { near(C.glide(5, 5, 1, 4), 0); near(C.glide(5, 5, 1, 5), 1); });
console.log(n + ' checks passed');
