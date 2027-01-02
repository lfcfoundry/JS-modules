/* True size for the side maps, and up-close views of each one. Copyright (c) 2026 LFC Foundry, MIT.
   trueSize(map, sides, opening size list): adds one button to the bar and a row of place buttons. Nothing is stored. */
(function (G) {
'use strict';
// the sizes the side maps were cut at, against the lower 48 (the same numbers the page hands the map)
G.trueSize = (m, SM, size) => {
  const $ = q => document.querySelector(q), ROOM = [30, 175, 945, 925], LAND = [30, 175, 945, 755];
  const NAMES = [['Alaska', 'Alaska'], ['Hawaii', 'Hawaii'], ['Puerto Rico', 'P. Rico'], ['U.S. Virgin Islands', 'Virgin Is.'], ['Guam', 'Guam'], ['Northern Mariana Islands', 'N. Mariana'], ['American Samoa', 'Samoa']];
  // the main islands of each, as [west, south, east, north]
  const MAIN = { Alaska: [-168, 54, -130, 71.5], Hawaii: [-160.4, 18.8, -154.7, 22.4], 'Puerto Rico': [-67.35, 17.85, -65.2, 18.55], 'U.S. Virgin Islands': [-65.1, 17.65, -64.55, 18.42], Guam: [144.6, 13.2, 145, 13.7], 'Northern Mariana Islands': [144.9, 14.05, 145.9, 15.35], 'American Samoa': [-170.86, -14.4, -170.54, -14.23] };
  let hid = false, on = false, before = null;
  document.head.append(Object.assign(document.createElement('style'), { textContent: '#near{position:absolute;left:10px;z-index:3;display:flex;flex-wrap:wrap;gap:6px;max-width:calc(100% - 20px);padding:2px}body.arr #near{display:none}#near button{flex:none;min-height:40px;padding:0 13px;border:0;border-radius:20px;background:#fff;color:#12363f;font:inherit;font-size:13px;font-weight:600;box-shadow:0 1px 6px #0003}#near button[aria-pressed=true]{background:#12363f;color:#fff}' }));
  const near = Object.assign(document.createElement('div'), { id: 'near' }); document.body.append(near);
  const button = Object.assign(document.createElement('button'), { id: 'tsb', textContent: 'True size' }); button.setAttribute('aria-pressed', 'false');
  // the row sits just above the scale bar, wherever the screen size puts it
  // compact: one button at the right, above + and -, clear of the side maps. True size: a row of places above the scale bar
  const sit = () => { const card = $('#top'), c = card && card.getBoundingClientRect(), beside = c && c.width && c.width < innerWidth * .5 ? c.right + 10 : 10;
    // beside a side card the row clears the buttons on the right; otherwise it clears the scale bar under it
    const r = $(!on ? '#zoom' : beside > 10 ? '#bar' : '#scale').getBoundingClientRect(); near.style.bottom = (r.height ? innerHeight - r.top + 8 : 120) + 'px';
    near.style.left = on ? beside + 'px' : 'auto'; near.style.maxWidth = on ? `calc(100% - ${beside + 68}px)` : ''; near.style.right = on ? 'auto' : '12px'; };
  const fly = async id => {
    const [w, so, e, n] = MAIN[id], xy = await m.project([[w, so], [e, so], [w, n], [e, n], [(w + e) / 2, so], [(w + e) / 2, n]]), p = m.sides.find(q => q.id === id); if (!p || !p.on) return;
    // project() already answers with the side map where it is now
    const X = [], Y = [];
    for (let i = 0; i < xy.length; i += 2) { X.push(xy[i]); Y.push(xy[i + 1]); }
    const box = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)], g = Math.max(box[2] - box[0], box[3] - box[1]) * .1;
    const under = (box[3] - box[1] + 2 * g) * Math.min(.6, near.offsetHeight / (innerHeight * .6));
    await m.go([box[0] - g, box[1] - g, box[2] + g, box[3] + g + under], 900);
  };
  const places = () => { near.textContent = ''; near.append(button); for (const [id, short] of on ? [['', 'Whole map'], ...NAMES] : []) { if (id && !m.using.includes(id)) continue; const b = Object.assign(document.createElement('button'), { textContent: short }); b.onclick = () => id ? fly(id) : m.home(700); near.append(b); } near.scrollLeft = 0; sit(); };
  // lay every side map out at the lower 48's scale: beside it on a wide screen, under it on a tall one
  const layout = () => {
    const now = m.sides, q = {};
    for (const p of now) { const t = 1 / size[p.id], mid = [(p.land[0] + p.land[2]) / 2, (p.land[1] + p.land[3]) / 2]; q[p.id] = { t, w: (p.land[2] - p.land[0]) / p.scale * t, h: (p.land[3] - p.land[1]) / p.scale * t, off: [(mid[0] - p.at[0]) / p.scale * t, (mid[1] - p.at[1]) / p.scale * t] }; }
    const wide = innerWidth > innerHeight * 1.1, A = q.Alaska, small = NAMES.slice(1).map(n => n[0]).filter(id => q[id] && m.using.includes(id)), G2 = 40;
    let room, spots = {};
    if (wide) { const ax = LAND[0] - G2 - A.w / 2; spots.Alaska = [ax, LAND[1] + A.h / 2]; const y = Math.max(LAND[3] + 90, LAND[1] + A.h + 60), left = LAND[0] - G2 - A.w, step = (LAND[2] - left) / small.length; small.forEach((id, i) => spots[id] = [left + step * (i + .5), y]); room = [left, LAND[1], LAND[2], y + 90]; }
    else { const cx = (LAND[0] + LAND[2]) / 2, top = LAND[3] + G2; spots.Alaska = [cx, top + A.h / 2]; const y = top + A.h + 80, step = (LAND[2] - LAND[0]) / 3; small.forEach((id, i) => spots[id] = [LAND[0] + step * (i % 3 + .5), y + Math.floor(i / 3) * 110 + (id === 'Northern Mariana Islands' ? 80 : 0)]); room = [Math.min(LAND[0], cx - A.w / 2), LAND[1], Math.max(LAND[2], cx + A.w / 2), y + Math.ceil(small.length / 3) * 110 + 100]; /* side() keeps a map inside the room, so the room must hold the lowered one */ }
    return { room, sides: now.filter(p => spots[p.id]).map(p => [p.id, { scale: q[p.id].t, at: [spots[p.id][0] - q[p.id].off[0], spots[p.id][1] - q[p.id].off[1]] }]) };
  };
  const apply = async () => {
    const l = layout(), room = l.room.slice(); m.room(room); for (const [id, q] of l.sides) m.side(id, q); await m.home(0);
    for (let n = 0; n < 3; n++) { sit(); const y = v => m.screen(room[0], v)[1], top = y(room[1]), used = y(Math.max(...m.sides.filter(p => p.on).map(p => p.box[3]))) - top, free = near.getBoundingClientRect().top - $('#map').getBoundingClientRect().top - 30 - top; /* the lowest name is drawn under its island */ if (used <= free || free < 100) break; room[3] += (used / free - 1) * (room[3] - room[1]) * 1.05; m.room(room); await m.home(0); }
  };
  const set = async want => {
    if (want === on) return; await m.home(0); on = want; button.setAttribute('aria-pressed', on);
    // a phone has no room for the top card and every place at one size: use the page's own Hide, and Show again after
    if (on && innerWidth < 700 && !document.body.classList.contains('min')) { hid = true; G.tuck(true); } else if (!on && hid) { hid = false; G.tuck(false); }
    if (on) before = m.sides.map(p => [p.id, { at: p.at, scale: p.scale }]); else { m.room(ROOM); for (const [id, q] of before) m.side(id, q); }
    places(); sit(); if (on) await apply(); else { await m.home(0); sit(); }
  };
  button.onclick = () => set(!on); places(); setTimeout(sit, 1500);
  // Reset and the island ticks keep working: Reset goes back to compact, a tick lays the true-size view out again
  const reset = SM.reset, use = SM.use;
  SM.reset = async () => { await set(false); reset(); };
  SM.use = ids => { use(ids); if (on) { places(); apply(); } };
  addEventListener('names-closed', sit); let turned = 0; addEventListener('resize', () => { clearTimeout(turned); sit(); if (on) turned = setTimeout(apply, 250); });
  return { set, fly, get on() { return on; } };
};
})(window);
