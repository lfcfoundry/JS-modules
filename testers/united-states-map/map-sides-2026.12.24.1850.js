/* Side maps and territories for the maps module, trial 0.1.0 (name not chosen). Copyright (c) 2026 LFC Foundry, MIT. Needs map-zoom.js 0.9.0.
   sideMaps(map, host, { change(), store }): drag and resize the side maps, and choose which ones are in use.
   What the reader chooses is kept for this visit only (sessionStorage, under one name of its own). */
(function (G) {
'use strict';
const CSS = `.sm-layer{position:absolute;inset:0;pointer-events:none;z-index:2}.sm-f{position:absolute;left:0;top:0;border:1.5px dashed var(--sm-ink,#12363f);border-radius:10px;background:#ffffff2e;pointer-events:auto;cursor:move;touch-action:none;box-sizing:border-box;outline-offset:2px}.sm-f:focus-visible{outline:3px solid #ffb83f}.sm-f.on{border-style:solid;background:#ffffff4d}.sm-f i{position:absolute;right:-15px;bottom:-15px;width:30px;height:30px;cursor:nwse-resize;touch-action:none}.sm-f i:before{content:'';position:absolute;left:8px;top:8px;width:14px;height:14px;border-radius:50%;background:var(--sm-ink,#12363f);border:2px solid #fff;box-sizing:border-box}`;
G.sideMaps = (m, host, o = {}) => {
  const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
  const layer = document.createElement('div'); layer.className = 'sm-layer'; layer.hidden = true; host.append(layer);
  const KEY = o.store || 'lfc-calm-test-map-visit', frames = new Map(); let open = false, held = null;
  const save = () => { try { const s = {}; for (const p of m.sides) s[p.id] = { on: p.on, ...(p.moved ? { at: p.at.map(v => +v.toFixed(2)), scale: +p.scale.toFixed(3) } : {}) }; sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* a page that may not store anything still works */ } };
  const place = () => { if (!open) return; for (const p of m.sides) { const f = frames.get(p.id); if (!f) continue; const [x0, y0] = m.screen(p.land[0], p.land[1]), [x1, y1] = m.screen(p.land[2], p.land[3]), w = Math.max(38, x1 - x0 + 8), h = Math.max(38, y1 - y0 + 8); f.hidden = !p.on; f.style.transform = `translate(${(x0 + x1 - w) / 2}px,${(y0 + y1 - h) / 2}px)`; f.style.width = w + 'px'; f.style.height = h + 'px'; } };
  const put = (id, q, hold) => { m.side(id, q, hold); place(); if (!hold) { save(); o.change && o.change(); } };
  for (const p of m.sides) { const f = document.createElement('div'); f.className = 'sm-f'; f.tabIndex = 0; f.setAttribute('role', 'group'); f.setAttribute('aria-label', p.name + ': drag to move, corner to resize. Arrow keys move it, plus and minus resize it'); f.innerHTML = '<i></i>'; layer.append(f); frames.set(p.id, f);
    const pts = new Map(), now = () => m.sides.find(q => q.id === p.id); let a = null;
    const begin = () => { const s = now(), l = [...pts.values()]; a = { at: s.at, scale: s.scale, p: l.map(q => q.slice()), corner: a && a.corner }; };
    f.onpointerdown = e => { e.preventDefault(); f.focus({ preventScroll: true }); f.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); a = { corner: e.target !== f }; begin(); held = p.id; f.classList.add('on'); };
    f.onpointermove = e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); const l = [...pts.values()], b = a.p; if (l.length > 1 && b.length > 1) { const d = q => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]); put(p.id, { scale: a.scale * d(l) / Math.max(20, d(b)) }, true); return; } const dx = l[0][0] - b[0][0], dy = l[0][1] - b[0][1]; if (a.corner) { const r = host.getBoundingClientRect(), c = m.screen(...a.at), d = q => Math.hypot(q[0] - r.left - c[0], q[1] - r.top - c[1]); put(p.id, { at: a.at, scale: a.scale * d(l[0]) / Math.max(12, d(b[0])) }, true); } else put(p.id, { at: [a.at[0] + dx / m.k, a.at[1] + dy / m.k] }, true); };
    f.onpointerup = f.onpointercancel = e => { if (!pts.delete(e.pointerId)) return; if (pts.size) return begin(); held = null; f.classList.remove('on'); put(p.id, {}, false); };
    f.onkeydown = e => { const s = now(), d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key]; if (d) put(p.id, { at: [s.at[0] + d[0], s.at[1] + d[1]] }); else if (e.key === '+' || e.key === '=') put(p.id, { scale: s.scale * 1.12 }); else if (e.key === '-') put(p.id, { scale: s.scale / 1.12 }); else return; e.preventDefault(); e.stopPropagation(); }; }
  // what was chosen earlier in this visit
  const S = { place, get open() { return open; }, get held() { return held; },
    async arrange(on) { if (on === open) return; if (on) await m.home(500); open = on; layer.hidden = !on; place(); },
    reset() { for (const p of m.sides) if (p.moved) { const b = p.home; m.side(p.id, { at: b, scale: 1 }); } save(); place(); o.change && o.change(); },
    use(ids) { m.use(ids); save(); place(); o.change && o.change(); },
    close() { layer.remove(); css.remove(); } };
  const was = G.sideMaps.kept(KEY); if (was) for (const p of m.sides) { const w = was[p.id]; if (w && w.at) m.side(p.id, { at: w.at, scale: w.scale }); }
  return S;
};
G.sideMaps.kept = (key = 'lfc-calm-test-map-visit') => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
})(window);
