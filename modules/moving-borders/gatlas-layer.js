/* moving-borders 0.2.0 - the plug for LFC-Gatlas's map engine: moving borders as a layer, also under the 3D land. Needs moving-borders.js on the page.
 * Version 0.2.0 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License.
 *   const on = await mods.open('moving-borders', { when: plan, under: '#163e52', sheets: [{ id: 'wide', box, pictures: [addresses or pictures] }, { id: 'near', box, pictures, soft: .1 }] });
 *   on.handle.set({ a: 0, p: .4, show: { near: .5 } }); map.redraw();     set() only notes what to show, so a film can set many things before one redraw */
(function () { 'use strict';
gatlasModule({ api: 1, kind: 'layer', id: 'moving-borders', version: '0.2.0', name: 'Moving Borders', only: 'films', fade: false, needs: ['common'],
  async open(ctx) {
    const o = ctx.options || {}, B = (typeof self !== 'undefined' ? self : window).MovingBorders, { m, gl, T } = gatlasShared.tools(ctx); if (!B) throw Error('moving-borders.js must be on the page first'); if (!o.sheets || !o.sheets.length) throw Error('moving-borders: give at least one sheet');
    const get = async p => { if (typeof p !== 'string') return p; const r = await fetch(p); if (!r.ok) throw Error(`moving-borders: ${p} did not load (${r.status})`); return createImageBitmap(await r.blob()); };
    const map = B.painter(gl, { place: q => m.project(q), glow: o.glow, warm: o.warm }), st = { a: 0, p: -1, show: o.show || {} };
    try { if (o.under) { const b = o.sheets[0].box, w = (b[2] - b[0]) * .43, h = (b[3] - b[1]) * .6; await map.under(o.underBox || [b[0] - w, Math.max(-85, b[1] - h), b[2] + w, Math.min(85, b[3] + h)], o.under); }
      for (const [i, q] of o.sheets.entries()) { const pictures = []; for (const p of q.pictures) pictures.push(p ? await get(p) : null); await map.add({ ...q, pictures, when: q.when || (i ? undefined : o.when) }); q.pictures.forEach((p, k) => { if (typeof p === 'string') pictures[k].close(); }); }
    } catch (e) { map.free(); throw e; }
    const L = { instead: true, mute: true, smooth: true, draw() { const v = T.view; T.aim(v); map.draw({ ...st, M: [1 / v.w, -1 / v.h, -v.x / v.w, v.y / v.h], A: [Math.cos(v.a || 0), Math.sin(v.a || 0)] }); return false; }, close() {} };
    m.add(L); return { set(q) { Object.assign(st, q); } /* draws nothing by itself; see the top */, restyle() {}, close() { m.remove(L); map.free(); } };
  } });
})();
