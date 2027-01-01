/* A made-up island for the demo: three peoples, five zones, three ways a border can move. Copyright (c) 2026 LFC Foundry. MIT License. */
/* Version 0.1.0 (API 0) */
window.saltIsland = async canvas => {
  const B = MovingBorders, box = [0, 0, 16, 9], W = 1280, H = 720, px = W / 16;
  // hills and a coast from a few waves, so the page needs no picture files
  const wave = (x, y) => Math.sin(x * 1.3 + Math.sin(y * 1.7) * 1.2) * .5 + Math.sin(y * 2.1 + x * .7) * .35 + Math.sin(x * 3.7 - y * 2.9) * .17 + Math.sin(x * 7.1 + y * 6.3) * .07, edge = (x, y) => 1 - Math.hypot((x - 8) / 7.1, (y - 4.5) / 3.9) + wave(x * .9, y * .9) * .11, tall = new Float32Array(W * H), land = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const x = i % W / px, y = 9 - (i / W | 0) / px, e = edge(x, y); land[i] = Math.max(0, Math.min(1, e * 60 + .5)); tall[i] = Math.max(0, e) * (.7 + wave(x * 1.6, y * 1.6) * .5); }
  const plain = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }; for (let i = 0; i < W * H; i++) { const r = i % W < W - 1 ? i + 1 : i, d = i + W < W * H ? i + W : i, s = Math.max(.45, Math.min(1.5, 1 + (tall[i] - tall[r]) * 9 + (tall[i] - tall[d]) * 9)), a = land[i], sea = [29, 74, 92], ground = [148, 152, 112]; for (let j = 0; j < 3; j++) plain.data[i * 4 + j] = sea[j] * (1 - a) + ground[j] * s * a; plain.data[i * 4 + 3] = 255; }
  const zones = { west: [[0, 0], [5.2, 0], [5.8, 3], [4.9, 5.2], [5.6, 9], [0, 9]], middle: [[5.2, 0], [10.2, 0], [10.6, 4.4], [7.9, 4.9], [4.95, 5.1], [5.8, 3]], north: [[4.9, 5.2], [7.9, 4.9], [10.6, 4.4], [11, 9], [5.6, 9]], east: [[10.2, 0], [16, 0], [16, 4.6], [10.6, 4.4]], cape: [[10.6, 4.4], [16, 4.6], [16, 9], [11, 9]] };
  const moments = [{ west: 'Saltmen', middle: 'Millers', north: 'Millers', east: 'Shepherds', cape: 'Shepherds' }, { west: 'Saltmen', middle: 'Saltmen', north: 'Saltmen', east: 'Shepherds', cape: 'Shepherds' }, { west: 'Saltmen', middle: 'Saltmen', north: 'Saltmen', east: 'Shepherds', cape: 'Saltmen' }, { west: 'Saltmen', middle: 'Shepherds', north: 'Saltmen', east: 'Shepherds', cape: 'Saltmen' }];
  const changes = [{ moves: [{ zone: 'middle', during: [0, .55] }, { zone: 'north', during: [.5, 1] }] }, { from: [15, 7.4] }, { along: [[10.4, 2.2], [8.6, 3.4], [7.2, 2.2], [5.6, 1.4]] }], colors = { Saltmen: ['#b2402a', .72], Millers: ['#6a4aa8', .7], Shepherds: ['#2f7d5a', .66] };
  const says = ['The Saltmen take the middle, then the north.', 'A fleet lands on the cape and spreads inland.', 'The Shepherds march down the old road.'], times = [[1, 4.5], [6, 9], [10.5, 14]], seconds = 15.5;
  const plan = B.plan({ box, perDegree: 40, zones, moments, changes }), pictures = moments.map(moment => B.paint(plain, { box, zones, moment, colors, land: i => land[i] }));
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true }), map = B.painter(gl); await map.add({ box, pictures, when: plan });
  // what the map shows at second t: picture a, and how far the change to the next one has come. 1.01, so the front is off the map at the end
  const at = t => { let a = 0, p = -1, text = ''; times.forEach(([from, to], k) => { if (t >= to) a = k + 1; else if (t >= from) { a = k; p = (t - from) / (to - from) * 1.01; } if (t >= from - .5 && t < to + .8) text = says[k]; }); return { a, p, text }; };
  return { seconds, plan, map, at, draw(t) { const q = at(t); gl.viewport(0, 0, canvas.width, canvas.height); map.draw({ a: q.a, p: q.p, view: box }); return q; } };
};
