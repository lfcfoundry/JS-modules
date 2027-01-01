/* A made-up country for the demo and the page check: heights in meters and a flat picture of it. No real place. */
/* Version 0.1.1 (API 0) */
(function (root) {
'use strict';
function made(w = 1000, h = 600) {
  const rnd = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (rnd(i, j) * (1 - a) + rnd(i + 1, j) * a) * (1 - b) + (rnd(i, j + 1) * (1 - a) + rnd(i + 1, j + 1) * a) * b; };
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, a = .5, f = 1 / 160; for (let k = 0; k < 5; k++) { n += a * noise(x * f, y * f); a /= 2; f *= 2.1; }
    const dx = (x - w / 2) / (w * .46), dy = (y - h / 2) / (h * .46), in_ = 1 - (dx * dx + dy * dy);
    const peak = Math.exp(-((x - w * .62) ** 2 + (y - h * .4) ** 2) / 4000) * 2600;
    heights[y * w + x] = in_ + n - .75 > 0 ? Math.max(0, (n - .35) * 3200) * Math.min(1, (in_ + n - .75) * 4) + peak + 5 : 0;
  }
  const picture = document.createElement('canvas'); picture.width = w; picture.height = h;
  const c = picture.getContext('2d'), d = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const m = heights[i], x = i % w; const col = m <= 0 ? [22, 62, 82] : x < w * .45 ? [226, 104, 88] : [176, 196, 112]; d.data.set([col[0], col[1], col[2], 255], i * 4); }
  c.putImageData(d, 0, 0);
  return { picture, heights, width: w, height: h, metersPerUnit: 900, peak: [w * .62, h * .4] };
}
root.demoLand = made;
})(window);
