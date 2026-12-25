/* Copyright (c) 2026 LFC Foundry. MIT License.
 * place-picker 1.0.0: choose counties or states on a small map. Tap to add or remove, drag a box to add many.
 * const p = PlacePicker.create({ onUse(list), onCancel(), onChange(set), colorOf(index) });  parent.append(p.el);
 * p.open({ ids: [code per place], rings: [[[lon, lat] (with .start on a ring's first point)] per place], show: [indices], chosen: [indices], zoom: true to fill the box with the shown places });
 * onUse gets the chosen indices; colorOf (optional) colors a chosen place, for example by territory. Needs the global MapMovie (map-movie.js) for the USA drawing with insets. */
(function (root) {
  'use strict';
  function create(o) {
    o = o || {};
    const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) if (x.startsWith('on')) e[x] = v; else e.setAttribute(x, v); e.append(...k); return e; };
    const chosen = new Set(), count = el('span');
    const board = el('canvas', { width: '960', height: '600' });
    board.style.cssText = 'width:100%;height:auto;touch-action:none;border:1px solid #9aa4b2;cursor:crosshair';
    let drawn = [], centers = [], down = null;
    function paint(box) {
      const g = board.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 960, 600); g.lineWidth = drawn.length > 1500 ? 0.3 : 0.8; g.strokeStyle = '#667';
      drawn.forEach(([i, p]) => { g.fillStyle = chosen.has(i) ? (o.colorOf ? o.colorOf(i) : '#21877d') : '#eee'; g.fill(p, 'evenodd'); g.stroke(p); });
      if (box) { g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(box[0], box[1], box[2] - box[0], box[3] - box[1]); }
      count.textContent = ' ' + chosen.size + ' chosen';
    }
    const changed = () => { paint(); if (o.onChange) o.onChange(new Set(chosen)); };
    const spot = e => { const r = board.getBoundingClientRect(); return [(e.clientX - r.left) * 960 / r.width, (e.clientY - r.top) * 600 / r.height]; };
    board.onpointerdown = e => { down = spot(e); try { board.setPointerCapture(e.pointerId); } catch (x) { /* a made-up event */ } };
    board.onpointermove = e => { if (down) { const q = spot(e); if (Math.hypot(q[0] - down[0], q[1] - down[1]) > 6) paint([down[0], down[1], q[0], q[1]]); } };
    board.onpointercancel = () => { down = null; paint(); };
    board.onpointerup = e => {
      if (!down) return; const q = spot(e), a = down; down = null;
      if (Math.hypot(q[0] - a[0], q[1] - a[1]) <= 6) { const g = board.getContext('2d'), hit = drawn.find(([, p]) => g.isPointInPath(p, q[0], q[1], 'evenodd')); if (hit) { if (!chosen.delete(hit[0])) chosen.add(hit[0]); } }
      else drawn.forEach(([i]) => { const c = centers[i]; if (c[0] >= Math.min(a[0], q[0]) && c[0] <= Math.max(a[0], q[0]) && c[1] >= Math.min(a[1], q[1]) && c[1] <= Math.max(a[1], q[1])) chosen.add(i); });
      changed();
    };
    const box = el('div', {}, el('div', {}, 'Tap a place to add or remove it, or drag a box.', count), board,
      el('div', {}, el('button', { type: 'button', onclick: () => { box.hidden = true; if (o.onUse) o.onUse([...chosen]); } }, 'Use these places'), el('button', { type: 'button', onclick: () => { chosen.clear(); changed(); } }, 'Clear'), el('button', { type: 'button', onclick: () => { box.hidden = true; if (o.onCancel) o.onCancel(); } }, 'Cancel')));
    box.hidden = true;
    function open(s) {
      const show = s.show.filter(i => s.rings[i].length);
      root.MapMovie.usa(960, 600); const usa = root.MapMovie.usa.point;
      let flat = show.map(i => s.rings[i].map(q => usa(q[0], -q[1])));
      if (s.zoom) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; flat.forEach(r => r.forEach(([x, y]) => { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); })); const z = Math.min(940 / (c - a), 580 / (d - b)); flat = flat.map(r => r.map(([x, y]) => [(x - a) * z + (960 - (c - a) * z) / 2, (y - b) * z + (600 - (d - b) * z) / 2])); }
      centers = []; drawn = show.map((i, n) => { const p = new Path2D(); let a = 1e9, b = 1e9, c = -1e9, d = -1e9; flat[n].forEach(([x, y], k) => { if (s.rings[i][k].start) p.moveTo(x, y); else p.lineTo(x, y); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }); centers[i] = [(a + c) / 2, (b + d) / 2]; return [i, p]; });
      chosen.clear(); (s.chosen || []).forEach(i => chosen.add(i)); box.hidden = false; paint();
    }
    return { el: box, open, close() { box.hidden = true; }, chosen: () => [...chosen], repaint: () => paint() };
  }
  root.PlacePicker = { version: '1.0.0', create };
})(typeof self !== 'undefined' ? self : this);
