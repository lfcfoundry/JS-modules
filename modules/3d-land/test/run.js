// node test/run.js   (the parts that need no graphics chip; test/browser.html checks the drawing)
const T = require('../3d-land.js'), A = require('assert'); let n = 0; const ok = (name, f) => { f(); n++; console.log('ok', name); }, near = (a, b, e = 1e-6) => A(Math.abs(a - b) < e, `${a} is not ${b}`);
ok('no tilt gives the flat picture dot for dot', () => { const c = T.camera(800, 600, 0), p = c.front(100, -50); near(p[0], 500, 1e-9); near(p[1], 250); });
ok('front and back undo each other', () => { for (const tilt of [0, 20, 45, 62]) { const c = T.camera(1280, 720, tilt); for (const [x, y, up] of [[0, 0, 0], [300, -200, 40], [-500, 150, 10]]) { const p = c.front(x, y, up), g = c.back(p[0], p[1], up); near(g[0], x, 1e-4); near(g[1], y, 1e-4); } } });
ok('tilted, far things are smaller', () => { const c = T.camera(800, 600, 50); A(c.front(0, -300)[2] < c.front(0, 0)[2]); A(c.front(0, 0, 50)[1] < c.front(0, 0)[1]); });
ok('the reach is the window around the place', () => { const b = T.reach(800, 600, { x: 100, y: 100, zoom: 2 }); near(b[0], 100 - 300); near(b[2], 100 + 300); near(b[1], 100 - 360); near(b[3], 100 + 225); });
ok('turning the map turns the reach', () => { const a = T.reach(800, 600, { x: 0, y: 0, zoom: 1 }), b = T.reach(800, 600, { x: 0, y: 0, zoom: 1, turn: Math.PI / 2 }); near(b[2] - b[0], a[3] - a[1]); near(b[3] - b[1], a[2] - a[0]); });
ok('mountains are drawn taller from far away', () => { A(T.exaggeration(2000) > T.exaggeration(200)); near(T.exaggeration(5), T.exaggeration(20)); near(T.exaggeration(500, 2), 2 * T.exaggeration(500)); A(T.exaggeration(500, 1, 400) > T.exaggeration(500, 1, 1920)); });
ok('four lights', () => A.deepEqual(Object.keys(T.LIGHTS), ['Clear day', 'Late sun', 'Early sun', 'Moonlight']));
ok('says in plain words when there is no WebGL2', () => A.throws(() => T.create({ getContext: () => null }), /no WebGL2/));
console.log(n + ' checks passed');
