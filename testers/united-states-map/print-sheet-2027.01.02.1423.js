/* print-sheet: what is on screen becomes one page with a title, color key, scale, north arrow and source.
 * Loaded only when "Print" is tapped. The page is drawn here, so the print and the saved picture are the same thing.
 * Copyright (c) 2026 LFC Foundry, MIT. */
(function (G) {
'use strict';
const DPI = 200, M = 80, INK = '#14282f', SOFT = '#4d5f63', FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const $ = s => document.querySelector(s);
const el = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) if (x.startsWith('on')) e[x] = v; else e.setAttribute(x, v); e.append(...k); return e; };
const frame = () => new Promise(r => requestAnimationFrame(r));
const seen = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0 && r.width > 0 && r.height > 0; };

/* the part of the screen the panels leave open: this is what the person is looking at */
function open() {
  const c = $('#map').getBoundingClientRect(), t = $('#top'), box = [c.left, c.top, c.right, c.bottom];
  if (t && seen(t)) { const r = t.getBoundingClientRect(); if (r.width < c.width * .6 && r.left < c.left + c.width / 3) box[0] = r.right + 8; else if (r.width >= c.width * .6 && r.top < c.top + c.height / 3) box[1] = r.bottom; }
  const b = $('#bar'); if (innerWidth < 700 && b && seen(b)) box[3] = Math.min(box[3], b.getBoundingClientRect().top);
  return { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1], all: c };
}

/* names that layers write over the map as page elements, such as territory names */
const mapWords = () => [...document.body.children].filter(e => { if (e.tagName !== 'DIV' || e.children.length || e.id || !e.textContent.trim()) return false; const s = getComputedStyle(e); return (s.position === 'absolute' || s.position === 'fixed') && s.pointerEvents === 'none' && seen(e); });

/* the counting circle or drawn shape: lines the layer lays over the map, in screen places; its drag handle is left out */
function shapes(x, o, z) {
  for (const s of document.querySelectorAll('body > svg.cis')) { x.save(); x.scale(z, z); x.translate(-o.x, -o.y); x.lineJoin = 'round';
    for (const e of s.children) { const a = n => e.getAttribute(n); if (e.style.display === 'none') continue; let p;
      if (e.tagName === 'path' && a('d')) p = new Path2D(a('d')); else if (e.tagName === 'circle' && +a('r') < 8) { p = new Path2D(); p.arc(+a('cx'), +a('cy'), +a('r'), 0, 7); } else continue;
      if (a('fill') && a('fill') !== 'none') { x.globalAlpha = +(a('fill-opacity') ?? 1); x.fillStyle = a('fill'); x.fill(p); }
      if (a('stroke')) { x.globalAlpha = +(a('stroke-opacity') ?? 1); x.strokeStyle = a('stroke'); x.lineWidth = +a('stroke-width'); x.stroke(p); } }
    x.restore(); }
}

/* the counted figures, as the panel words them */
function counted(to) {
  const P = $('.ci'), facts = P && P.querySelector('.body'), shape = document.querySelectorAll('svg.cis path')[1]; if (!facts || !shape || !shape.getAttribute('d')) return;
  const size = P.querySelector('input[type=range]').closest('.r'), box = el('div', { style: 'margin-top:10px' });
  box.append(el('div', { style: 'display:flex;gap:8px;align-items:center' }, el('i', { style: `width:16px;height:16px;border-radius:50%;box-sizing:border-box;border:3px solid ${shape.getAttribute('stroke')}` }), el('b', {}, 'Count inside a shape')),
    el('div', { style: `color:${SOFT}` }, size.hidden ? 'Shape drawn by hand' : 'Circle, ' + size.querySelector('output').textContent + ' from its middle to its edge'));
  if (facts.classList.contains('wait')) box.append(el('div', {}, 'Still counting. Close this and tap Print again.'));
  else for (const f of facts.querySelectorAll('.f')) { const [a, b] = f.querySelectorAll('p'); box.append(el('div', { style: 'margin-top:4px;font-weight:700' }, a.textContent), el('div', { style: `color:${SOFT}` }, b.textContent)); }
  to.append(box);
}

/* paints page elements (color keys, names) where they are on the page, moved by (ox,oy) and made k times bigger */
function paint(x, root, ox, oy, k, ink) {
  const walk = e => {
    const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return;
    const r = e.getBoundingClientRect(), at = [(r.left - ox) * k, (r.top - oy) * k, r.width * k, r.height * k];
    if (r.width && r.height) {
      const g = /linear-gradient\((.*)\)/.exec(s.backgroundImage), back = s.backgroundColor;
      x.beginPath(); x.roundRect(...at, Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.height / 2) * k);
      if (g) { const colors = g[1].match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/gi) || []; if (colors.length > 1) { const f = x.createLinearGradient(at[0], 0, at[0] + at[2], 0); colors.forEach((c, i) => f.addColorStop(i / (colors.length - 1), c)); x.fillStyle = f; x.fill(); } }
      else if (back !== 'rgba(0, 0, 0, 0)' && back !== 'transparent') { x.fillStyle = back; x.fill(); }
      if (e.tagName === 'CANVAS' || e.tagName === 'IMG') x.drawImage(e, ...at);
      if (parseFloat(s.borderTopWidth) && s.borderTopStyle === 'solid') { x.lineWidth = parseFloat(s.borderTopWidth) * k; x.strokeStyle = s.borderTopColor; x.stroke(); }
      if (s.boxShadow.includes('inset')) { x.lineWidth = k; x.strokeStyle = '#0004'; x.stroke(); }
    }
    for (const n of e.childNodes) {
      if (n.nodeType === 1) { walk(n); continue; }
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      const size = parseFloat(s.fontSize) * k; x.font = `${s.fontWeight} ${size}px ${s.fontFamily}`; x.fillStyle = ink || s.color; x.textBaseline = 'middle';
      const q = document.createRange(); for (const w of n.data.matchAll(/\S+/g)) { q.setStart(n, w.index); q.setEnd(n, w.index + w[0].length); const b = q.getClientRects()[0]; if (b) { const at = [w[0], (b.left - ox) * k, (b.top + b.height / 2 - oy) * k, b.width * k + 1]; const edge = /rgba?\([^)]*\)/.exec(s.textShadow); if (edge) { x.strokeStyle = edge[0]; x.lineWidth = 4 * k; x.lineJoin = 'round'; x.strokeText(...at); } x.fillText(...at); } }
    }
  };
  walk(root);
}

/* the color keys on screen, laid out again at a fixed width so that folded or hidden panels do not matter */
/* a territory counts as filled only if its color is really on the map: with one's own table by state it is outlined only */
function filled(cv) {
  const T = window.gatlasTerritory; if (!T || !T.data) return [];
  const n = 500, c = el('canvas'); c.width = n; c.height = Math.max(1, Math.round(n * cv.height / cv.width));
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = false; x.drawImage(cv, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  return T.terr.map(t => { const q = [1, 3, 5].map(i => parseInt(t.color.slice(i, i + 2), 16)); let found = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - q[0]) < 5 && Math.abs(d[i + 1] - q[1]) < 5 && Math.abs(d[i + 2] - q[2]) < 5 && ++found > 5) return true; return false; });
}
function keys(room, on) {
  const host = el('div', { style: `position:fixed;left:-9999px;top:0;width:max-content;max-width:${room}px;display:flex;flex-wrap:wrap;gap:28px;align-items:flex-start;font:12px/1.35 ${FONT};color:${INK};background:#fff` });
  const A = el('div', { style: 'width:380px' }), B = el('div', { style: 'width:400px' });
  const add = (e, css, to = A) => { const c = e.cloneNode(true); const old = e.querySelectorAll('canvas'), now = c.querySelectorAll('canvas'); old.forEach((o, i) => now[i].getContext('2d').drawImage(o, 0, 0)); c.classList.remove('away'); c.style.visibility = 'visible'; if (css) c.style.cssText += css; to.append(c); return c; };
  document.body.append(host);
  const L = window.mods, own = Object.values(G.sheetKeys || {}).filter(Boolean), hidden = $('#legend').classList.contains('away') || $('#legend').style.visibility === 'hidden';
  const recolored = on.some(Boolean), unit = $('#unit').firstChild;
  // territory colors over the whole map: the figure's color scale would describe colors that are not there
  if (recolored && unit && !hidden && $('#unit').textContent) A.append(el('div', { style: `color:${SOFT}` }, 'Numbers on the map: ' + unit.textContent.trim() + '. Colors show the territories.'));
  if (!hidden && !recolored) for (const id of ['#legend', '#nums', '#unit']) { const e = $(id); if (e && e.textContent + e.innerHTML) add(e, `;color:${SOFT}`); }
  const note = $('#note'); if (note && note.textContent && note.style.display !== 'none') add(note, `;color:${SOFT};margin-top:0`, B);
  for (const e of own) { if (e.classList.contains('ci-key')) { counted(B); continue; } const c = add(e, `;display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px;color:${INK}`, B); for (const i of c.querySelectorAll('i')) if (!i.offsetWidth) Object.assign(i.style, { display: 'inline-block', width: '16px', height: '13px' }); }
  if (window.kindNow === 'gravity') B.append(el('div', { style: `margin-top:6px;color:${SOFT}` }, $('#what').textContent + ' ' + $('#pull label:last-of-type').textContent.replace(/\s+/g, ' ').trim() + '.'));
  const T = window.gatlasTerritory;
  if (T && T.data) { const s = T.totals(), list = el('div', { style: 'margin-top:10px' });
    T.terr.forEach((t, i) => { if (!s[i].places) return; list.append(el('div', { style: 'display:flex;gap:8px;align-items:center;margin:3px 0' }, el('i', { style: `width:18px;height:18px;border-radius:4px;font:700 12px/18px ${FONT};text-align:center;` + (on[i] ? `background:${t.color};color:#fff;text-shadow:0 0 2px #000,0 0 2px #000` : `border:2px solid ${INK};box-sizing:border-box;line-height:14px;color:${INK}`) }, String(i + 1)), el('b', {}, t.name), el('span', {}, T.summary(s[i])))); });
    if (list.children.length) { if (T.terr.some((t, i) => s[i].places > 1 && s[i].income)) list.append(el('div', { style: `color:${SOFT};margin-top:3px` }, T.note)); if (T.terr.some((t, i) => s[i].places && !on[i])) list.append(el('div', { style: `color:${SOFT};margin-top:3px` }, 'A number in an empty box: that territory is shown on the map by its outline.')); B.append(list); } }
  for (const c of [A, B]) if (c.childNodes.length) host.append(c);
  return host;
}

/* a sharp copy of the map as it is now: draw it with more dots to the inch, copy it, put the screen back */
async function sharp(m, dots) {
  const P = m.printing, real = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio'), was = devicePixelRatio;
  const ready = async () => { let calm = 0; const t0 = performance.now(); let had = -1; while (calm < 12 && performance.now() - t0 < 8000) { await frame(); G.sheetWait = [m.whole(), m.loading.left, P.idle, Math.round(performance.now() - t0)]; const t = performance.now() - t0, n = P.count(); calm = m.whole() && !m.loading.left && P.named && n === had && (P.idle || t > 900) ? calm + 1 : 0; had = n; } return calm >= 12; };
  const more = dots > was;
  if (more) { Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dots }); P.fit(); }
  try {
    const whole = await ready();
    P.draw(); const cv = m.gl.canvas, c = el('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0);
    return { c, whole };
  } finally {
    if (more) { if (real) Object.defineProperty(window, 'devicePixelRatio', real); else delete window.devicePixelRatio; P.fit(); P.draw(); }
  }
}

/* which way is north in the middle of the picture: the country map is curved, so it is not always straight up */
async function north(m, cx, cy) {
  let lon = -96, lat = 38;
  const screen = async () => { const p = await m.project([[lon, lat], [lon + .5, lat], [lon, lat + .5]]); return [0, 1, 2].map(i => m.printing.screen(p[2 * i], p[2 * i + 1])); };
  for (let i = 0; i < 5; i++) { const [a, e, n] = await screen(), u = [(e[0] - a[0]) * 2, (e[1] - a[1]) * 2], v = [(n[0] - a[0]) * 2, (n[1] - a[1]) * 2], d = u[0] * v[1] - u[1] * v[0]; if (!d) break; const dx = cx - a[0], dy = cy - a[1];
    lon = Math.max(-179, Math.min(-60, lon + (dx * v[1] - dy * v[0]) / d)); lat = Math.max(15, Math.min(72, lat + (u[0] * dy - u[1] * dx) / d)); }
  const [a, , n] = await screen(); return Math.atan2(n[0] - a[0], a[1] - n[1]);
}

function wrap(x, text, width) { const out = []; let line = ''; for (const w of text.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && x.measureText(t).width > width) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }

/* everything needed from the screen, taken once; the page can then be drawn again with another title */
async function take() {
  const m = window.map, o = open(), css = $('#map').getBoundingClientRect();
  const wide = o.w >= o.h, W = wide ? 11 * DPI : 8.5 * DPI, H = wide ? 8.5 * DPI : 11 * DPI;
  const K = DPI / 96, bar = $('#scale i'), scale = { text: $('#scale b').textContent, w: bar.getBoundingClientRect().width };
  const dots0 = Math.min(3, Math.max(devicePixelRatio || 1, Math.ceil(Math.min((W - 2 * M) / o.w, (H - 2 * M - 150) / o.h) * 4) / 4));
  const shot = await sharp(m, dots0);
  const host = keys((W - 2 * M) / K, filled(shot.c)), kr = host.getBoundingClientRect(), hasKey = kr.height > 2;
  // the map goes above the key, or beside it, whichever draws it bigger
  const top = M + 100, foot = H - M - 50, kw = kr.width * K, kh = kr.height * K;
  const fit = (w, h) => Math.min(w / o.w, h / o.h);
  const below = fit(W - 2 * M, foot - top - (hasKey ? kh + 30 : 0)), beside = hasKey && kh <= foot - top ? fit(W - 2 * M - kw - 30, foot - top) : 0;
  const side = beside > below, z = side ? beside : below;
  const map = { w: o.w * z, h: o.h * z }; map.x = side ? M : (W - map.w) / 2; map.y = top;
  const words = el('canvas'), wz = z; words.width = Math.round(map.w); words.height = Math.round(map.h);
  const wx = words.getContext('2d'); let nth = 0;
  shapes(wx, o, wz);
  for (const e of mapWords()) paint(wx, e, o.x, o.y, wz);
  for (const e of document.querySelectorAll('body > .tbn')) { const i = nth++; if (!window.gatlasTerritory || !seen(e)) continue; const r = e.getBoundingClientRect(), d = 10 * wz, cx = (r.left - o.x) * wz - d - 2 * wz, cy = (r.top + r.height / 2 - o.y) * wz; wx.beginPath(); wx.arc(cx, cy, d, 0, 7); wx.fillStyle = INK; wx.fill(); wx.lineWidth = 2 * wz; wx.strokeStyle = '#fff'; wx.stroke(); wx.fillStyle = '#fff'; wx.font = `700 ${13 * wz}px ${FONT}`; wx.textAlign = 'center'; wx.textBaseline = 'middle'; wx.fillText(String(i + 1), cx, cy + wz); wx.textAlign = 'left'; }
  const up = await north(m, o.x - css.left + o.w / 2, o.y - css.top + o.h / 2);
  return { o, css, W, H, K, map, side, kw, kh, hasKey, host, scale, z, shot, words, up, src: $('#src').textContent, title: $('#title').textContent };
}

function page(s, title) {
  const c = el('canvas'); c.width = s.W; c.height = s.H; const x = c.getContext('2d'), { o, css, map, K, z } = s;
  x.fillStyle = '#fff'; x.fillRect(0, 0, s.W, s.H);
  x.fillStyle = INK; x.textBaseline = 'alphabetic';
  // north arrow and scale: in the title line, right side, where they cover no names
  const right = s.W - M; x.save(); x.translate(right - 30, M + 52); x.rotate(s.up); x.beginPath(); x.moveTo(0, -26); x.lineTo(17, 30); x.lineTo(0, 18); x.lineTo(-17, 30); x.closePath(); x.fill(); x.restore(); x.font = `700 28px ${FONT}`; x.textAlign = 'center'; x.fillText('N', right - 30, M + 18); x.textAlign = 'left';
  const bar = s.scale.w * z; x.font = `600 26px ${FONT}`; const sw = Math.max(bar, x.measureText(s.scale.text).width), sx = right - 90 - sw; x.fillText(s.scale.text, sx, M + 42); x.fillRect(sx, M + 66, bar, 5); x.fillRect(sx, M + 54, 4, 17); x.fillRect(sx + bar - 4, M + 54, 4, 17);
  let size = 56; do x.font = `700 ${size}px ${FONT}`; while (x.measureText(title).width > sx - M - 30 && (size -= 2) > 28); x.fillText(title, M, M + 56, sx - M - 30);
  const d = s.shot.c.width / css.width;
  x.imageSmoothingQuality = 'high'; x.drawImage(s.shot.c, (o.x - css.left) * d, (o.y - css.top) * d, o.w * d, o.h * d, map.x, map.y, map.w, map.h);
  x.drawImage(s.words, map.x, map.y);
  x.strokeStyle = '#9aa9ad'; x.lineWidth = 2; x.strokeRect(map.x, map.y, map.w, map.h);
  if (s.hasKey) { document.body.append(s.host); const r = s.host.getBoundingClientRect(); x.save(); x.translate(s.side ? map.x + map.w + 30 : (s.W - s.kw) / 2, s.side ? map.y : map.y + map.h + 30); paint(x, s.host, r.left, r.top, K); x.restore(); s.host.remove(); }
  x.font = `24px ${FONT}`; x.fillStyle = SOFT; x.textBaseline = 'alphabetic';
  const line = [...new Set([s.src, window.gatlasTerritory ? 'Territory figures: U.S. Census Bureau, American Community Survey, 2020 to 2024' : '', 'Made with LFC-Gatlas, ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })])].filter(Boolean).join('  \u00b7  ');
  wrap(x, line, s.W - 2 * M).slice(-2).forEach((t, i, a) => x.fillText(t, M, s.H - M - (a.length - 1 - i) * 30));
  return c;
}

const CSS = '#sheetui{position:fixed;inset:0;z-index:60;background:#0b1a1fd9;display:flex;flex-direction:column;align-items:center;gap:10px;padding:14px;overflow:auto}#sheetui .row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;width:min(100%,760px)}#sheetui input{flex:1 1 220px;min-width:0;border:0;border-radius:10px;padding:0 12px;height:44px;font-size:15px}#sheetui button{height:44px;border:0;border-radius:10px;background:#fff;padding:0 16px;font-size:14px;font-weight:600;color:#14282f}#sheetui button.go{background:#0f8a74;color:#fff}#sheetui img{max-width:100%;min-height:0;flex:0 1 auto;object-fit:contain;background:#fff;box-shadow:0 4px 24px #0008}#sheetui p{color:#fff;margin:0;font-size:13px;text-align:center}#sheetprint{display:none}@media print{html.sheeting body>*{display:none!important}html.sheeting body>#sheetprint{display:block!important;margin:0}#sheetprint img{display:block;width:100%;max-height:100vh;object-fit:contain}html.sheeting,html.sheeting body{background:#fff!important;margin:0;padding:0;height:auto;overflow:visible}}';
let busy = false;
G.gatlasPrint = async () => {
  if (busy) return; busy = true;
  try {
    if (!$('#sheetcss')) document.head.append(el('style', { id: 'sheetcss' }, CSS));
    const s = await take(); s.host.remove();
    const pageRule = el('style', {}, `@page{size:letter ${s.W > s.H ? 'landscape' : 'portrait'};margin:0}`); document.head.append(pageRule);
    const img = el('img', { alt: 'The page as it will print' }), out = el('img', { alt: '' }), holder = el('div', { id: 'sheetprint' }, out);
    let canvas, url = '';
    const draw = async title => { canvas = page(s, title); const blob = await new Promise(r => canvas.toBlob(r, 'image/png')); url && URL.revokeObjectURL(url); url = URL.createObjectURL(blob); img.src = out.src = url; G.sheetLast = { canvas, whole: s.shot.whole, up: s.up, side: s.side, dots: s.shot.c.width / s.css.width, crop: s.o, map: s.map }; await out.decode(); };
    const name = el('input', { value: s.title, 'aria-label': 'Title on the page', onchange: () => draw(name.value) });
    const close = () => { document.documentElement.classList.remove('sheeting'); ui.remove(); holder.remove(); pageRule.remove(); url && URL.revokeObjectURL(url); removeEventListener('keydown', esc, true); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const save = () => el('a', { href: url, download: (name.value.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'map') + '.png' }).click();
    const ui = el('div', { id: 'sheetui', role: 'dialog', 'aria-label': 'Print or save this map' },
      el('div', { class: 'row' }, name, el('button', { type: 'button', class: 'go', onclick: async () => { await draw(name.value); print(); } }, 'Print'), el('button', { type: 'button', onclick: async () => { await draw(name.value); save(); } }, 'Save picture'), el('button', { type: 'button', onclick: close }, 'Close')),
      img);
    if (!s.shot.whole) ui.insertBefore(el('p', {}, 'Parts of the map were still loading. Close this and tap Print again.'), img);
    await draw(s.title); document.documentElement.classList.add('sheeting'); document.body.append(ui, holder); addEventListener('keydown', esc, true);
  } finally { busy = false; }
};
})(window);
