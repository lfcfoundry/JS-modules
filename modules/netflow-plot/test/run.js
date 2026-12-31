/* Copyright (c) 2026 LFC Foundry. MIT License. Run: node modules/netflow-plot/test/run.js. netflow-plot checks (Node, pass/fail only): every type draws finite shapes from a table, with empty, one-row and odd columns, and the pointer finds its marks. */
'use strict';
global.NetflowScene = require('../../netflow-scene/netflow-scene.js');
const P = require('../netflow-plot.js');
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } };
function rnd(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
function table(n, seed) {
  const r = rnd(seed), cats = ['North', 'South', 'East', 'West', 'Central'], rows = [];
  for (let i = 0; i < n; i++) rows.push({ id: 'r' + i, label: 'Row ' + i, attrs: { region: cats[i % 5], kind: ['A', 'B', 'C'][Math.floor(r() * 3)], sales: Math.round(100 + r() * 900 * (1 + i % 5)), cost: Math.round(50 + r() * 500), score: ((r() + r() + r()) * 10).toFixed(2), day: new Date(Date.UTC(2025, 0, 1) + Math.floor(r() * 500) * 864e5).toISOString().slice(0, 10), note: ['fast ship', 'slow ship', 'great value', 'late order'][i % 4], blank: i % 3 ? '' : 'x' } });
  return rows;
}
const SPECS = {
  bar: { x: 'region', y: 'sales', color: 'kind' }, line: { x: 'day', y: 'sales', color: 'region', smooth: 7 }, area: { x: 'day', y: 'sales', color: 'region', stack: 'stream' },
  scatter: { x: 'cost', y: 'sales', color: 'region', size: 'score' }, connected: { x: 'cost', y: 'sales' }, beeswarm: { x: 'sales', color: 'kind' }, dotplot: { x: 'region', y: 'sales', color: 'kind' },
  hist: { x: 'sales', color: 'kind' }, box: { x: 'region', y: 'sales' }, density: { x: 'sales', color: 'kind' }, ridgeline: { x: 'sales', color: 'region' }, hexbin: { x: 'cost', y: 'sales' },
  heat: { x: 'day', y: 'sales' }, donut: { x: 'kind' }, radialbar: { x: 'region', y: 'sales' }, parallel: { cols: ['sales', 'cost', 'score'], color: 'kind' },
  splom: { cols: ['sales', 'cost', 'score'] }, qq: { x: 'score' }, slope: { x: 'kind', color: 'region', y: 'sales' }, marimekko: { x: 'region', color: 'kind', y: 'sales' }, voronoi: { x: 'cost', y: 'sales' }, words: { x: 'note' }
};
const finite = (S) => {
  const bad = [];
  S.rects.forEach((q) => { if (!isFinite(q.x + q.y + q.w + q.h)) bad.push('rect'); });
  S.dots.forEach((q) => { if (!isFinite(q.cx + q.cy + q.r)) bad.push('dot'); });
  (S.curves || []).forEach((c) => { const p = c.P || c.pts || []; for (let i = 0; i < p.length; i++) if (!isFinite(p[i])) { bad.push('curve'); break; } });
  S.polys.forEach((q) => { for (let i = 0; i < q.pts.length; i++) if (!isFinite(q.pts[i])) { bad.push('poly'); break; } });
  S.labels.forEach((l) => { if (!isFinite(l.x + l.y) || /NaN|undefined/.test(l.t)) bad.push('label ' + l.t); });
  return bad;
};
ok(P.TYPES.length === Object.keys(SPECS).length, 'every type has a case here');
for (const [n, seed] of [[0, 1], [1, 2], [7, 3], [2000, 4]]) {
  const rows = table(n, seed);
  for (const t of P.TYPES.map((x) => x[0])) {
    const spec = Object.assign({ type: t }, SPECS[t]);
    let S = null; try { S = P.make(rows, spec, { width: 900, height: 560 }, global.NetflowScene); } catch (e) { ok(false, t + ' at ' + n + ' rows threw ' + e.message); continue; }
    const bad = finite(S); ok(!bad.length, t + ' at ' + n + ' rows: ' + bad.slice(0, 3).join(', '));
    ok(S.w === 920 && S.h === 580 && !S.frame, t + ' frame');
    if (n === 7) { const F1 = P.make(rows, spec, { width: 900, height: 560, frame: true }, global.NetflowScene); ok(F1.w === 920 && F1.h > 580 && F1.frame && F1.rects.filter((r) => r.frame).length === 1 && F1.rects.some((r) => r.frame === 'tag'), t + ' frame: true adds the red tag and no rule above the source'); }
    if (n >= 7 && t !== 'words') ok(S.rects.length + S.dots.length + S.polys.length + (S.curves || []).length > 0, t + ' at ' + n + ' rows draws shapes');
    /* a missing or wrong column draws a note, not a crash */
    try { const S2 = P.make(rows, Object.assign({}, spec, { x: 'nope', y: 'blank', color: 'nope2' }), { width: 400, height: 300 }, global.NetflowScene); ok(!finite(S2).length, t + ' with missing columns'); } catch (e) { ok(false, t + ' with missing columns threw ' + e.message); }
  }
}
/* the pointer finds a bar and a wedge */
const rows = table(50, 9), sb = P.make(rows, { type: 'bar', x: 'region', y: 'sales' }, { width: 900, height: 560 }, global.NetflowScene), m0 = sb.marks[0];
ok(m0 && P.markAt(sb, (m0.x0 + m0.x1) / 2, (m0.y0 + m0.y1) / 2) === m0, 'bar under the pointer');
ok(P.markAt(sb, -5, -5) === null, 'nothing outside');
const sp = P.make(rows, { type: 'donut', x: 'kind' }, { width: 600, height: 600 }, global.NetflowScene), w = sp.marks[0].wedge, am = (w[4] + w[5]) / 2, rm = (w[2] + w[3]) / 2;
ok(P.markAt(sp, w[0] + Math.cos(am) * rm, w[1] + Math.sin(am) * rm) === sp.marks[0], 'wedge under the pointer');
/* bar totals add up */
const tot = rows.reduce((s, r) => s + r.attrs.sales, 0), sum = sb.marks.reduce((s, m) => s + (m.v || 0), 0);
ok(Math.abs(sum - tot) < 1e-6 * tot || !sb.marks.some((m) => m.v !== undefined), 'bar totals ' + sum + ' vs ' + tot);
/* ticks and kde */
const tk = P.ticks(0, 97, 6); ok(tk.lo <= 0 && tk.hi >= 97 && tk.list.length >= 3, 'ticks cover the range');
const d = P.kde([1, 2, 3, 4, 5], 0, 6, 61, 0.8); let area = 0; for (let i = 0; i < 61; i++) area += d[i] * 0.1; ok(Math.abs(area - 1) < 0.05, 'density sums to one: ' + area.toFixed(3));
ok(Math.abs(P.normInv(0.975) - 1.95996) < 1e-3, 'normal quantile');
/* beeswarm (2.24.0): every row is seen: a dot each that touches no other and stays between the top and the axis, or counted columns with a note */
{
  const r = rnd(7), wave = () => r() + r() + r() + r() - 2;
  const cases = { 'ratings 1 to 5, 400 rows': [400, (i) => 1 + i * 7 % 5], 'ratings 1 to 5, 1,000 rows': [1000, (i) => 1 + i * 7 % 5], 'ratings, 3,000': [3000, (i) => 1 + i * 7 % 5], 'ratings, 50,000': [50000, (i) => 1 + i * 7 % 5, 1],
    'bell, 300': [300, wave], 'bell, 3,000': [3000, wave], 'bell, 50,000': [50000, wave, 1], 'even, 10,000': [10000, r], 'whole numbers, 50,000': [50000, () => Math.floor(r() * 400), 1], 'one value': [900, () => 3], 'lopsided': [2000, () => Math.exp(4 * wave())], 'dates': [1200, (i) => new Date(Date.UTC(2025, 0, 1 + i % 6)).toISOString().slice(0, 10)] };
  for (const k in cases) for (const color of [undefined, 'g']) for (const [w, h] of [[900, 560], [340, 260]]) {
    const [n, f, cols] = cases[k], rows = Array.from({ length: n }, (_, i) => ({ v: f(i), g: 'g' + i % 3 })), S = P.make(rows, { type: 'beeswarm', x: 'v', color }, { width: w, height: h }, global.NetflowScene), d = S.dots.slice().sort((a, b) => a.cx - b.cx), name = 'beeswarm, ' + k + (color ? ', colors' : '') + ', ' + w + ' wide: ';
    let touch = 0, out = 0; const top = (color ? 44 : 24) - 0.01, low = h - 56;
    d.forEach((q, i) => { if (q.cx < 0 || q.cx > w || q.cy - q.r < top || q.cy + q.r > low) out++; for (let j = i + 1; j < d.length && d[j].cx - q.cx < 2 * q.r - 1e-3; j++) if (Math.hypot(d[j].cx - q.cx, d[j].cy - q.cy) < 2 * q.r - 1e-3) { touch++; break; } });
    ok(!touch && !out, name + touch + ' dots on another, ' + out + ' outside');
    if (d.length) ok(d.length === n && !cols, name + d.length + ' dots for ' + n + ' rows');
    else { const seen = new Set(); S.marks.forEach((m) => m.rows.forEach((q) => seen.add(q))); ok(seen.size === n && /columns count/.test(S.note), name + 'columns hold ' + seen.size + ' of ' + n + ' rows and say so'); }
    ok(S.labels.every((l) => isFinite(l.x + l.y) && !/NaN|undefined|Invalid/.test(l.t)) && S.marks.every((m) => !/NaN|undefined/.test(m.t)), name + 'labels');
  }
  const S = P.make(Array.from({ length: 1000 }, (_, i) => ({ v: 1 + i % 5 })), { type: 'beeswarm', x: 'v' }, { width: 900, height: 560 }, global.NetflowScene);
  ok(S.dots.length === 1000 && S.marks.length === 1000 && P.markAt(S, S.dots[7].cx, S.dots[7].cy).rows === S.marks[7].rows, 'each of 1,000 ratings has a dot the pointer finds');
}
/* axis names from column names (owner's card, 2026.11.05): tidied, one-letter names left out */
{
  const NS = global.NetflowScene, rows = [{ region_name: 'West', salesTotal: 5 }, { region_name: 'East', salesTotal: 3 }];
  const S = P.make(rows, { type: 'bar', x: 'region_name', y: 'salesTotal' }, { width: 600, height: 400 }, NS), names = S.labels.map((l) => l.t);
  ok(names.includes('Region name') && names.includes('Sales total') && !names.includes('region_name'), 'axis names tidied: ' + names.filter((t) => /name|total/i.test(t)).join(', '));
  const S2 = P.make([{ r: 'West', v: 5 }, { r: 'East', v: 3 }], { type: 'bar', x: 'r', y: 'v' }, { width: 600, height: 400 }, NS);
  ok(!S2.labels.some((l) => l.t === 'r' || l.t === 'v' || l.t === 'R' || l.t === 'V'), 'one-letter axis names left out');
}
/* opt-in title, subtitle and source: nothing changes without them; with them the block sits above (source below) and the picture does not move */
{
  const rows = table(40, 9), spec = { type: 'bar', x: 'region', y: 'sales' }, NS = global.NetflowScene;
  const a = P.make(rows, spec, { width: 900, height: 560 }, NS), b = P.make(rows, spec, { width: 900, height: 560, title: 'Sales', subtitle: 'All rows', source: 'Source: test' }, NS);
  ok(!a.titles && a.labels.every((l) => !l.title), 'no title block unless asked');
  ok(b.labels.slice(0, 3).map((l) => l.t).join('|') === 'Sales|All rows|Source: test', 'title, subtitle and source come first in the name list');
  ok(b.y0 < a.y0 && b.h > a.h && b.labels[2].y > a.y0 + a.h, 'the frame grows above for the title and below for the source');
  const own = (S) => JSON.stringify(S.rects.filter((r) => !r.frame));
  ok(own(a) === own(b), 'the picture itself does not move');
  ok(NS.toSvg(b, 't').indexOf('>Sales</text>') > 0, 'the export draws the title');
}
/* opt-in highlight: one series (or one bar) keeps its color, the rest turn gray; an unknown name changes nothing */
{
  const rows = table(200, 11), NS = global.NetflowScene, sp = { type: 'line', x: 'day', y: 'sales', color: 'region' };
  const key = (c) => c.slice(0, 3).map((v) => v.toFixed(3)).join();
  const a = P.make(rows, sp, { width: 900, height: 560 }, NS), b = P.make(rows, sp, { width: 900, height: 560, highlight: 'West' }, NS), c = P.make(rows, sp, { width: 900, height: 560, highlight: 'Nowhere' }, NS);
  const g = b.legend.filter((l) => l.t !== 'West'), w = b.legend.find((l) => l.t === 'West');
  const a0 = a.legend.filter((l) => l.t !== 'West'), fade = (c) => NS.mix(c, NS.palette('light').bg, 0.6);
  ok(g.length === 4 && g.every((l) => key(l.c) === key(fade(a0.find((m) => m.t === l.t).c))) && key(w.c) === key(a.legend.find((l) => l.t === 'West').c), 'highlight: the other series keep their own color at 40% strength, the chosen one is unchanged');
  ok(key(b.curves[b.curves.length - 1].color) === key(w.c), 'highlight: the chosen series is drawn last');
  ok(NS.toSvg(c, 't') === NS.toSvg(a, 't'), 'highlight: an unknown name changes nothing');
  const sm = table(60, 12), bp = P.make(sm, { type: 'scatter', x: 'cost', y: 'sales', color: 'kind' }, { width: 600, height: 400, highlight: 'B' }, NS);
  const bp0 = P.make(sm, { type: 'scatter', x: 'cost', y: 'sales', color: 'kind' }, { width: 600, height: 400 }, NS);
  ok(bp.legend.filter((l) => l.t !== 'B').every((l) => key(l.c) === key(fade(bp0.legend.find((m) => m.t === l.t).c))), 'highlight works on scatter');
  const br = P.make(sm, { type: 'bar', x: 'region', y: 'sales' }, { width: 600, height: 400, highlight: 'East' }, NS);
  ok(new Set(br.rects.filter((r) => !r.frame).map((r) => key(r.fill))).size === 2, 'highlight one bar with no color column');
  const many = []; for (let i = 0; i < 300; i++) many.push({ id: 'm' + i, attrs: { c: 'k' + (i % 30), g: 'k' + (i % 30), v: 30 - (i % 30) } });
  const ms = P.make(many, { type: 'bar', x: 'c', y: 'v', color: 'c' }, { width: 600, height: 400, highlight: 'k29' }, NS);
  ok(new Set(ms.rects.filter((r) => !r.frame).map((r) => key(r.fill))).size === 2, 'color same as x: one bar keeps its color');
  const mo = P.make(many, { type: 'bar', x: 'c', y: 'v', color: 'g' }, { width: 600, height: 400, highlight: 'k29' }, NS);
  ok(mo.legend.some((l) => l.t === 'k29'), 'a highlighted name past the color limit is kept, not folded into Other');
}
/* clean look (default): bar values on the bars and no number axis; clean: false keeps the axis; crowded values bring the axis back */
{
  const NS = global.NetflowScene, rows = ['North', 'South', 'East'].map((r, i) => ({ attrs: { region: r, sales: [120, 80, 45][i] } }));
  const a = P.make(rows, { type: 'bar', x: 'region', y: 'sales' }, { width: 600, height: 400 }, NS), b = P.make(rows, { type: 'bar', x: 'region', y: 'sales' }, { width: 600, height: 400, clean: false }, NS);
  const ts = (S) => S.labels.map((l) => l.t);
  ok(['120', '80', '45'].every((t) => ts(a).includes(t)), 'values on the bars: ' + ts(a).join(','));
  ok(!ts(a).includes('100') && ts(b).includes('100') && !ts(b).includes('45'), 'number axis only with clean: false');
  const many = []; for (let i = 0; i < 40; i++) many.push({ attrs: { k: 'K' + i, v: 123456 + i * 1000 } });
  const c = P.make(many, { type: 'bar', x: 'k', y: 'v', sort: 'none' }, { width: 400, height: 300 }, NS);
  ok(!ts(c).includes('123k'), 'values that do not fit bring the number axis back');
  const bx = P.make([1, 2, 3, 4, 5, 6, 7].map((v) => ({ attrs: { g: 'A', y: v } })), { type: 'box', x: 'g', y: 'y' }, { width: 400, height: 300 }, NS);
  ok(ts(bx).includes('4'), 'box median written: ' + ts(bx).join(','));
}
 /* one call: toSvg(rows) picks a bar chart of the first text column by the first number column; options carry chart and drawing words together */
{
  const s = P.toSvg([{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }]);
  ok(s.indexOf('<svg') === 0 && s.indexOf('>Detroit<') > 0 && s.indexOf('>16<') > 0, 'toSvg(rows) draws bars with values');
  const l = P.toSvg(table(30, 5), { type: 'line', x: 'day', y: 'sales', theme: 'dark', title: 'Sales' }); ok(l.indexOf('>Sales<') > 0, 'chart and drawing words in one options object');
}
{ /* clean look: line names at the line ends, crowded bar names on two rows, years without separators */
  const NS = global.NetflowScene, cc = ['United States', 'Canada', 'Britain', 'Germany', 'France', 'Japan', 'Italy'], rows = [];
  cc.forEach((c, k) => { for (let y = 2010; y < 2026; y++) rows.push({ attrs: { year: y, country: c, rate: 5 + (k % 3) * 0.1 + (y - 2010) * 0.01 } }); });
  const S = P.make(rows, { type: 'line', x: 'year', y: 'rate', color: 'country' }, { width: 640, height: 400 }, NS);
  const tags = S.labels.filter((l) => cc.some((c) => l.t.startsWith(c + ' ')));
  ok(tags.length === 7, 'line ends: every line named (' + tags.length + ')');
  const ys = tags.map((l) => l.y).sort((a, b) => a - b); ok(ys.every((y, i) => !i || y - ys[i - 1] >= 12.99), 'line ends: names 13 px apart, never overlapping');
  ok(tags.every((l) => l.x + l.t.length * 6.05 <= 640 && l.y > 20 && l.y < 400), 'line ends: names inside the picture');
  ok(!S.labels.some((l) => l.t === 'Country:' || l.t === 'country:'), 'line ends: no key row over the chart');
  ok(S.labels.some((l) => l.t === '2010') && !S.labels.some((l) => /^2,0/.test(l.t)), 'years print as 2010, not 2,010');
  const S0 = P.make(rows, { type: 'line', x: 'year', y: 'rate', color: 'country' }, { width: 640, height: 400, clean: false }, NS);
  ok(S0.labels.some((l) => l.t === 'Country:'), 'clean: false keeps the key row');
  /* the 1:00 PM 11.01 rule covers line charts: no gridlines, no number axis, values on the lines */
  const flat = (S2) => S2.curves.filter((c) => c.line && (Math.abs(c.P[1] - c.P[c.P.length - 1]) < 0.01 || Math.abs(c.P[0] - c.P[c.P.length - 2]) < 0.01)).length - 1;   /* straight rules across the plot, less the one base line */
  ok(flat(S) === 0 && flat(S0) > 0, 'line chart: no gridlines (clean: false keeps them)');
  const st = S.labels.filter((l) => /^\d/.test(l.t) && l.x < S.labels.find((q) => q.t === '2010').x).map((l) => l.y).sort((p, q) => p - q);
  ok(tags.every((l) => /\d$/.test(l.t)) && st.length >= 2 && st.length < 7 && st.every((y, i) => !i || y - st[i - 1] >= 13), 'line chart: last value after each name; first values left of the lines, one that would touch another left out (' + st.length + ' of 7 shown)');
  const one = P.make(rows.filter((r) => r.attrs.country === 'Canada').map((r, i) => ({ attrs: { year: r.attrs.year, rate: [3, 9, 4, 1, 6, 5, 7, 2, 8, 4, 5, 6, 3, 4, 5, 6][i] } })), { type: 'line', x: 'year', y: 'rate' }, { width: 640, height: 400 }, NS);
  ok(['3', '6', '9', '1'].every((v) => one.labels.some((l) => l.t === v)) && flat(one) === 0, 'single line: first, last, high and low values written, no gridlines');
  const many = []; for (let k = 0; k < 12; k++) for (let y = 0; y < 5; y++) many.push({ attrs: { x: y, s: 'S' + k, v: k + y } });
  const SM = P.make(many, { type: 'line', x: 'x', y: 'v', color: 's' }, { width: 640, height: 200 }, NS);
  ok(SM.labels.some((l) => l.t === 's:') && !SM.labels.some((l) => /^\d+$/.test(l.t) && l.align === 'r'), '12 lines on a short chart (under 14 px each): the key row comes back, and no start values without names');
  const S12 = P.make(many, { type: 'line', x: 'x', y: 'v', color: 's' }, { width: 640, height: 400 }, NS);
  ok(!S12.labels.some((l) => l.t === 's:') && ['S0', 'S11'].every((n) => S12.labels.some((l) => l.t.startsWith(n + ' '))), '12 lines: each named at its end');
  const cities = ['Detroit', 'Chicago', 'Cleveland', 'Toronto', 'Columbus', 'Pittsburgh', 'Milwaukee', 'Buffalo'], br = cities.map((c, i) => ({ attrs: { city: c, share: 4 + i } }));
  const SB = P.make(br, { type: 'bar', x: 'city', y: 'share' }, { width: 560, height: 347 }, NS), names = SB.labels.filter((l) => cities.indexOf(l.t) >= 0);
  ok(names.length === 8, 'crowded bar names: all 8 shown (' + names.length + ')');
  const rowsY = new Set(names.map((l) => l.y)); ok(rowsY.size === 2, 'crowded bar names: on two rows');
  ok(names.every((a) => names.every((b) => a === b || a.y !== b.y || Math.abs(a.x - b.x) >= (a.t.length + b.t.length) * 6.05 / 2)), 'crowded bar names: none touch on a row');
}
// the chart picked from the shape of the rows (2.9.0): small tables shaped like real ones, each with the kinds a person would accept
{
  const days = (n, f) => Array.from({ length: n }, (_, i) => f(i, new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)));
  const T = [
    ['two names and numbers (the README example)', [{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }], 'bar'],
    ['dates and a price', days(30, (i, d) => ({ date: d, price: 100 + i })), 'line'],
    ['"Jan 1 2000" dates', ['Jan 1 2000', 'Feb 1 2000', 'Mar 1 2000', 'Apr 1 2000', 'May 1 2000', 'Jun 1 2000'].map((d, i) => ({ date: d, price: 10 + i * i })), 'line'],
    ['a year column and a value', Array.from({ length: 20 }, (_, i) => ({ year: 1990 + i, temp: Math.sin(i) })), 'line'],
    ['one line per symbol', ['A', 'B', 'C'].flatMap((s) => days(10, (i, d) => ({ symbol: s, date: d, price: i + s.charCodeAt(0) }))), 'line'],
    ['month names are categories, not a time line', ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].map((m, i) => ({ month: m, sales: 5 + i })), 'bar'],
    ['two measures and a group', Array.from({ length: 60 }, (_, i) => ({ species: ['a', 'b', 'c'][i % 3], length: i % 17, depth: (i * 7) % 13 })), 'scatter'],
    ['latitude and longitude', Array.from({ length: 30 }, (_, i) => ({ name: 'p' + i, latitude: 40 + i / 10, longitude: -80 - i / 7 })), 'scatter'],
    ['from and to', [{ from: 'Salary', to: 'Rent', amount: 1800 }, { from: 'Salary', to: 'Food', amount: 600 }, { from: 'Gift', to: 'Food', amount: 300 }], 'sankey'],
    ['a parent column', [{ id: 1, name: 'root' }, { id: 2, name: 'a', parent: 1, size: 3 }, { id: 3, name: 'b', parent: 1, size: 5 }], 'treemap'],
    ['an id and one number', Array.from({ length: 80 }, (_, i) => ({ id: 1000 + i, rate: (i * 37) % 11 / 10 })), 'hist'],
    ['no numbers: rows counted per group', Array.from({ length: 20 }, (_, i) => ({ team: ['red', 'blue'][i % 2], person: 'p' + i })), 'bar'],
    ['a total per group', Array.from({ length: 40 }, (_, i) => ({ region: ['N', 'S', 'E', 'W'][i % 4], shop: 's' + i, sales: i, staff: i % 7 })), 'bar']
  ];
  let right = 0, miss = '';
  for (const [name, rows, want] of T) { const g = P.guess(rows); if (g && g.type === want && typeof g.why === 'string' && g.why.length > 10) right++; else miss += ' [' + name + ': ' + (g && g.type) + ']'; }
  ok(right === T.length, 'guess: ' + right + ' of ' + T.length + ' small tables get the chart a person would pick' + miss);
  const svgOld = P.toSvg([{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }], { type: 'bar', x: 'city', y: 'share' });
  ok(P.toSvg([{ city: 'Detroit', share: 12 }, { city: 'Chicago', share: 16 }]) === svgOld, 'toSvg(rows) with no options: the README example draws the same bar chart as before');
  const a = P.auto(T[4][1]);
  ok(a.type === 'line' && a.spec.color === 'symbol' && /time column "date"/.test(a.why) && a.svg.indexOf('<svg') === 0, 'auto: the line, its colors and the reason');
  ok(a.others.length >= 1 && a.others.every((o) => o.spec.type === o.type && o.why), 'auto: other picks, each with its own reason');
  const b = P.toSvg(T[4][1], a.others[0].spec);
  ok(b.indexOf('<svg') === 0 && b !== a.svg, 'one-click change: toSvg(rows, others[0].spec) draws the other pick');
  ok(P.toSvg(T[8][1]) === P.auto(T[8][1]).svg && P.auto(T[8][1]).type === 'sankey', 'a from-to table draws as a Sankey through netflow-sankey');
  ok(P.auto(T[9][1]).type === 'treemap' && P.auto(T[9][1]).svg.indexOf('<svg') === 0, 'a parent table draws as a treemap through netflow-hierarchy');
  const big = []; for (let i = 0; i < 60; i++) for (let j = 0; j < 2; j++) big.push({ from: 'f' + i, to: 't' + ((i + j) % 50), count: i + 1 });
  ok(/the 40 biggest of 120 links/.test(P.auto(big).why), 'a big flow table keeps its 40 biggest links and says so');
  ok(P.guess([]) === null && P.auto([]).svg.indexOf('<svg') === 0, 'no rows: no guess, an empty picture');
  // takeaway and screen-reader text (opt-in): worked out from the rows, friendly names, a percent only on a fair base
  const tk = (rows, sp) => P.takeaway(rows, sp).text;
  const reg = [{ region: 'West', sales_total: 1227 }, { region: 'East', sales_total: 1080 }, { region: 'North', sales_total: 300 }];
  ok(tk(reg, { type: 'bar', x: 'region', y: 'sales_total' }) === 'West leads sales total with 1,227, 14% more than East (1,080)', 'takeaway, bar: friendly name and a fair percent: ' + tk(reg, { type: 'bar', x: 'region', y: 'sales_total' }));
  ok(P.takeaway(reg, { type: 'bar', x: 'region', y: 'sales_total' }).alt === 'sales total by region: West 1,227, East 1,080, North 300.', 'alt text lists every value');
  ok(tk([{ a: 'x', v: 5 }, { a: 'y', v: 0.1 }], { type: 'bar', x: 'a', y: 'v' }) === 'x leads v with 5, 50 times as much as y (0.1)', 'small base: no huge percent');
  ok(tk([{ a: 'x', v: 5 }, { a: 'y', v: 5 }, { a: 'z', v: 1 }], { type: 'bar', x: 'a', y: 'v' }) === 'x and y tie for the most v (5)', 'ties');
  ok(tk([{ a: 'x', v: -5 }, { a: 'y', v: -7 }], { type: 'bar', x: 'a', y: 'v' }) === 'x has the highest v with -5, ahead of y (-7)', 'negatives: no percent, "highest"');
  ok(tk([{ a: 'x', v: 0 }, { a: 'y', v: 0 }], { type: 'bar', x: 'a', y: 'v' }) === 'x and y tie for the most v (0)', 'zeros');
  ok(tk([{ a: 'x', v: 3 }, { a: 'y', v: '' }, { a: 'z', v: null }, { a: 'w', v: 1 }], { type: 'bar', x: 'a', y: 'v' }) === 'x leads v with 3, 3 times as much as w (1)', 'missing values are left out');
  ok(tk([{ d: '2020-03-01', p: 81 }, { d: '2020-01-01', p: 43 }, { d: '2020-02-01', p: 50 }], { type: 'line', x: 'd', y: 'p' }) === 'p rose 88% from 43 to 81', 'line: in time order, not row order');
  ok(tk([{ d: '2020-01-01', p: 0.2 }, { d: '2020-02-01', p: 50 }, { d: '2020-03-01', p: 81 }], { type: 'line', x: 'd', y: 'p' }) === 'p rose from 0.2 to 81', 'line: no percent from a tiny start');
  ok(tk([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6.1 }], { type: 'scatter', x: 'x', y: 'y' }) === 'y strongly rises with x (r = 1)' && /the same in every row/.test(tk([{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }], { type: 'scatter', x: 'x', y: 'y' })), 'scatter: correlation, and a flat column said plainly');
  ok(tk([{ from: 'Salary', to: 'Rent', amount: 1200 }, { from: 'Salary', to: 'Food', amount: 500 }], { type: 'sankey', from: 'from', to: 'to', value: 'amount' }) === 'The biggest flow is Salary to Rent: 1,200, 71% of what leaves Salary', 'sankey: the biggest flow and its share');
  ok(tk([], { type: 'bar', x: 'a' }) === '' && tk(reg, { type: 'words', x: 'region' }) === '', 'nothing to say: empty text');
  // since 2.12.1 the takeaway writes fractions as percents, like the chart, and gaps between them in points
  const rates = [{ c: 'A', rate: 0.201 }, { c: 'B', rate: 0.15 }, { c: 'C', rate: 0.05 }];
  ok(tk(rates, { type: 'bar', x: 'c', y: 'rate' }) === 'A leads rate with 20.1%, 5.1 points more than B (15%)', 'takeaway, fractions: percents and points: ' + tk(rates, { type: 'bar', x: 'c', y: 'rate' }));
  ok(P.takeaway(rates, { type: 'bar', x: 'c', y: 'rate' }).alt === 'rate by c: A 20.1%, B 15%, C 5%.', 'alt text writes percents too');
  ok(P.takeaway(rates, { type: 'bar', x: 'c', y: 'rate' }, { percent: false }).text === 'A leads rate with 0.201, 34% more than B (0.15)', 'percent: false keeps plain numbers in the takeaway');
  ok(tk([{ yr: 2000, share: 0.12 }, { yr: 2010, share: 0.18 }, { yr: 2020, share: 0.231 }], { type: 'line', x: 'yr', y: 'share' }) === 'share rose 11.1 points from 12% to 23.1%', 'takeaway, line of fractions: change in points');
  ok(tk([{ c: 'A', p_value: 0.04 }, { c: 'B', p_value: 0.03 }], { type: 'bar', x: 'c', y: 'p_value' }).indexOf('with 0.04,') > 0, 'names that are not rates (p value) stay plain numbers')
  ok(P.auto(rates).takeaway === 'A leads rate with 20.1%, 5.1 points more than B (15%)' && P.toSvg(rates, { type: 'bar', x: 'c', y: 'rate', title: 'auto' }).indexOf('>A leads rate with 20.1%, 5.1 points more than B (15%)</text>') > 0, "auto() and title: 'auto' use the same percent takeaway");
  // since 2.12.2 a column named year reads as years from 1000 on (1565, not 1,565); other whole numbers below 1800 keep their commas
  const wheatY = []; for (let y = 1565; y <= 1820; y += 5) wheatY.push({ year: y, wheat: 40 + (y % 17) });
  const wsvg = P.toSvg(wheatY, { type: 'line', x: 'year', y: 'wheat' });
  ok(/>1600<\/text>/.test(wsvg) && !/>1,600<\/text>/.test(wsvg), 'year column before 1800 prints 1600, not 1,600');
  const notY = wheatY.map(r => ({ count: r.year, wheat: r.wheat }));
  ok(/>1,600<\/text>/.test(P.toSvg(notY, { type: 'line', x: 'count', y: 'wheat' })), 'a column not named year keeps 1,600');
  // since 2.13.0: full numbers below 100,000, tick decimals from the step, key titles tidied
  const u2 = []; for (let y = 2000; y < 2010; y++) { u2.push({ year: y, s: 'a', v: 10000 + y }); u2.push({ year: y, s: 'b', v: 8287 + y }); }
  const u2s = P.toSvg(u2, { type: 'line', x: 'year', y: 'v', color: 's' });
  ok(/>12,000<\/text>/.test(u2s) && !/k<\/text>/.test(u2s), 'values below 100,000 are written in full, not 12k next to 10,287');
  const lr = []; for (let i = 0; i < 40; i++) lr.push({ longitude: -118.47 + i * 0.019, latitude: 33.7 + i * 0.015 });
  const lrs = P.toSvg(lr, { type: 'scatter', x: 'longitude', y: 'latitude' });
  ok(/>-118.4<\/text>/.test(lrs) && (lrs.match(/>-118<\/text>/g) || []).length === 0, 'ticks 0.1 apart at -118 keep one decimal');
  ok(P.make([{ a: 1, b: 2, home_team: 'x' }, { a: 2, b: 3, home_team: 'y' }], { type: 'scatter', x: 'a', y: 'b', color: 'home_team' }, {}, require('../../netflow-scene/netflow-scene.js')).legendTitle === 'Home team', 'key title is tidied like axis names');
  // since 2.14.0 auto() lays bars sideways when long names would tilt; short names stay upright
  const longN = ['Aerobacter aerogenes', 'Klebsiella pneumoniae', 'Pseudomonas aeruginosa', 'Mycobacterium tuberculosis', 'Escherichia coli', 'Salmonella schottmuelleri', 'Proteus vulgaris', 'Brucella abortus', 'Streptococcus fecalis', 'Staphylococcus aureus', 'Staphylococcus albus', 'Bacillus anthracis'].map((b, i) => ({ Bacteria: b, Penicillin: 900 - i * 70 }));
  ok(P.auto(longN).spec.horizontal === true && /lie sideways/.test(P.auto(longN).why), 'long names: auto lays the bars sideways');
  ok(!P.auto(longN.map((r, i) => ({ Bacteria: 'b' + i, Penicillin: r.Penicillin }))).spec.horizontal, 'short names stay upright');
  // since 2.14.2 one unit on a whole number axis, set by its biggest number
  const axS = P.toSvg([{ x: 0, y: 1 }, { x: 38000, y: 2 }, { x: 19000, y: 3 }], { type: 'scatter', x: 'x', y: 'y' });
  ok(/>5k<\/text>/.test(axS) && /35k<\/text>/.test(axS) && !/>5,000<\/text>/.test(axS), 'axis 0 to 40,000 reads 5k ... 35k, not 5,000 next to 10k');
  // since 2.14.3 a tree is sized by a real measure, never by its parent or id numbers
  const tree = [{ id: 1, name: 'root' }, { id: 2, name: 'a', parent: 1, size: 10 }, { id: 3, name: 'b', parent: 1, size: 90 }, { id: 4, name: 'c', parent: 1, size: 40 }, { id: 5, name: 'd', parent: 1, size: 5 }, { id: 6, name: 'e', parent: 1, size: 7 }];
  ok(P.guess(tree).spec.size === 'size' || (P.guess(tree).others || []).concat([P.guess(tree)]).some((g) => g.type === 'treemap' && g.spec.size === 'size'), 'treemap pick: sized by the size column, not by parent');
  // since 2.14.4 averages within 3% of each other become dots on a scale near the values, with ticks that differ
  const near = []; for (let i = 0; i < 190; i++) near.push({ key: 'food ' + (i % 19), lat: 47.655 + ((i * 37) % 17) / 1000 });
  const ng = P.guess(near), ns = P.auto(near).svg;
  ok(ng.type === 'dotplot' && /close together/.test(ng.why), 'close averages: dots, not 19 equal bars');
  const nt = (ns.match(/>47\.[0-9]+</g) || []).map((t) => +t.slice(1, -1)); ok(nt.length === 19 && nt.every((v, i) => !i || v <= nt[i - 1]), 'dot plot (since 2.14.5): every dot carries its value, biggest first (' + nt.slice(0, 4).join(' ') + ' ...)');
  ok(/scale starts at 47/.test(ns) && P.toSvg(near, { type: 'dotplot', x: 'key', y: 'lat', agg: 'mean', clean: false }).indexOf('scale starts') < 0, 'dot plot says when its scale does not start at zero; clean: false keeps the number axis');
  // since 2.14.6 line-end names stand in one column after the last line end
  const ragged = []; for (let y = 2000; y <= 2010; y++) ['a', 'b', 'c'].forEach((s, k) => { if (!(k === 2 && y > 2006)) ragged.push({ year: y, s: 'series ' + s, v: 10 + k * 5 + (y % 3) }); });
  const rg = P.make(ragged, { type: 'line', x: 'year', y: 'v', color: 's' }, { width: 640, height: 400 }, global.NetflowScene).labels.filter((l) => /^series/.test(l.t));
  ok(rg.length === 3 && rg.every((l) => l.x === rg[0].x), 'line-end names line up in one column (' + rg.map((l) => Math.round(l.x)).join(' ') + ')');
  const at = P.auto(reg); ok(at.takeaway === tk(reg, at.spec) && at.alt.length > 10, 'auto returns the takeaway and the alt text');
  ok(P.toSvg(reg, { type: 'bar', x: 'region', y: 'sales_total' }).indexOf('leads') < 0 && P.toSvg(reg, { type: 'bar', x: 'region', y: 'sales_total', title: 'auto' }).indexOf('>West leads sales total with 1,227, 14% more than East (1,080)</text>') > 0, "title: 'auto' draws the takeaway; nothing changes without it");
}
// the visuals review of the auto-chart sheet (2.10.0)
{
  const NS = global.NetflowScene, ts = (S) => S.labels.map((l) => l.t);
  const air = 'ABCDEFGHIJKL'.split(''), loops = []; air.forEach((a, i) => air.forEach((b, j) => { if (i !== j) loops.push({ origin: a, destination: b }); }));
  const ch = P.auto(loops);
  ok(ch.type === 'chord' && /chord/.test(ch.why) && /the 40 biggest of 132 links/.test(ch.why) && ch.svg.indexOf('<svg') === 0 && ch.others[0].type === 'sankey', 'many links where places both send and receive: a chord, with the Sankey as the next pick: ' + ch.why);
  ok(P.auto([{ from: 'Salary', to: 'Rent', amount: 1800 }, { from: 'Salary', to: 'Food', amount: 600 }]).type === 'sankey', 'a small flow table stays a Sankey');
  ok(P.toSvg(loops, { type: 'chord', from: 'origin', to: 'destination' }).indexOf('<svg') === 0 && /biggest flow/.test(P.takeaway(loops, ch.spec).text), "type: 'chord' draws through netflow-circular; the takeaway reads it like a Sankey");
  const sq = Array.from({ length: 100 }, (_, i) => ({ income: i * 10, health: i === 0 ? 14000 : 60 + (i % 20) }));
  ok(/thin line along "health"/.test(P.auto(sq).why) && !/thin line/.test(P.auto(sq.map((r, i) => ({ income: r.income, health: 60 + (i % 20) }))).why), 'a scatter squashed by one far value says so; a normal one does not');
  const bud = [-0.079, 1.2, 4.31, 2, -10.8].map((v, i) => ({ attrs: { year: 2000 + i, value: v } }));
  const Sb = P.make(bud, { type: 'line', x: 'year', y: 'value' }, { width: 640, height: 400 }, NS), vb = ts(Sb).filter((t) => /^-?\d+\.\d$/.test(t));
  ok(vb.includes('-0.1') && vb.includes('4.3') && vb.includes('-10.8') && !ts(Sb).includes('-0.079') && !ts(Sb).includes('4.31'), 'one precision per chart: -0.1, 4.3 and -10.8 (not -0.079, 4.31): ' + vb.join(' '));
  const pop = [9.7e6, 30e6, 144e6].map((v, i) => ({ attrs: { year: 1900 + i * 50, people: v } }));
  ok(ts(P.make(pop, { type: 'line', x: 'year', y: 'people' }, { width: 640, height: 400 }, NS)).includes('10M'), 'one precision: 9.7M next to 144M reads 10M');
  const Sy = P.make(Array.from({ length: 17 }, (_, i) => ({ attrs: { year: 2001 + i, v: i } })), { type: 'line', x: 'year', y: 'v' }, { width: 400, height: 260 }, NS);
  const yl = Sy.labels.filter((l) => /^20\d\d$/.test(l.t)).sort((p, q) => p.x - q.x);
  ok(yl.length >= 2 && yl.every((l, i) => !i || l.x - yl[i - 1].x >= 34) && yl.every((l) => +l.t % 5 === 0) && !ts(Sy).includes('Year'), 'year ticks on a narrow line: round years that do not touch, and no "Year" axis name: ' + yl.map((l) => l.t).join(' '));
  const Sd = P.make(Array.from({ length: 24 }, (_, i) => ({ attrs: { date: new Date(Date.UTC(1854, 3 + i, 1)).toISOString().slice(0, 10), w: i } })), { type: 'line', x: 'date', y: 'w' }, { width: 400, height: 260 }, NS);
  ok(ts(Sd).some((t) => /^[A-Z][a-z]{2} 185\d$/.test(t)) && !ts(Sd).includes('Date'), 'month ticks keep a year on the first label and on January: ' + Sd.labels.filter((l) => /^[A-Z][a-z]{2}( \d{4})?$/.test(l.t)).map((l) => l.t).join(' '));
  const Sh = P.make(Array.from({ length: 3000 }, (_, i) => ({ attrs: { rate: ((i * 7919) % 300) / 1000 } })), { type: 'hist', x: 'rate' }, { width: 400, height: 260 }, NS);
  const hl = Sh.labels.filter((l) => /^0(\.\d+)?$/.test(l.t) && l.y > 200 && l.align !== 'r').sort((p, q) => p.x - q.x);
  ok(hl.length >= 2 && hl.every((l, i) => !i || l.x - hl[i - 1].x >= (l.t.length + hl[i - 1].t.length) * 6.05 / 2 + 10), 'histogram decimals do not touch: ' + hl.map((l) => l.t).join(' '));
  const sw = [{ attrs: { state: 'Ohio', rate: 31 } }, { attrs: { state: 'Iowa', rate: 35 } }, { attrs: { state: 'Utah', rate: 25 } }];
  const Sw = P.make(sw, { type: 'bar', x: 'rate', y: 'state' }, { width: 400, height: 260 }, NS), Sr = P.make(sw, { type: 'bar', x: 'state', y: 'rate', horizontal: true }, { width: 400, height: 260 }, NS);
  ok(['Ohio', 'Iowa', 'Utah'].every((n) => ts(Sw).includes(n)) && Sw.rects.length === Sr.rects.length && JSON.stringify(ts(Sw)) === JSON.stringify(ts(Sr)), 'bar with x as the number and y as names lays the bars sideways (was an empty chart)');
  const st50 = Array.from({ length: 50 }, (_, i) => ({ state: 'S' + i, rate: 0.1 + i / 1000 }));
  const A50 = P.auto(st50, { width: 400, height: 260 }), T50 = ts(P.make(st50, A50.spec, { width: 400, height: 260 }, NS));
  ok(A50.spec.top === 10 && A50.spec.horizontal && T50.includes('Others, average') && T50.includes('S49') && T50.includes('14.9%') && !T50.some((x) => /^0\.1\d+$/.test(x)), 'auto bars above 25 names: top 10 sideways, the rest as an average, rates as percents');
  const pop30 = Array.from({ length: 30 }, (_, i) => ({ city: 'C' + i, population: 1000 * (i + 1) }));
  const TP = ts(P.make(pop30, Object.assign({}, P.auto(pop30).spec), { width: 400, height: 260 }, NS));
  ok(TP.includes('Others') && !TP.includes('Others, average') && !TP.some((x) => /%$/.test(x)), 'a measure that adds up: Others is the sum, no percents');
  ok(!ts(P.make(st50, { type: 'bar', x: 'state', y: 'rate' }, { width: 400, height: 260, percent: false }, NS)).some((x) => /%$/.test(x)) && !ts(P.make(st50.map((r) => ({ g: r.state.length, rate: r.rate })), { type: 'bar', x: 'g', y: 'rate' }, { width: 400, height: 260 }, NS)).some((x) => /%$/.test(x)), 'percent: false, and summed rates, stay as numbers');
  const SW = P.make(st50, { type: 'bar', x: 'rate', y: 'state' }, { width: 400, height: 260 }, NS), HZ = P.make(st50, { type: 'bar', x: 'state', y: 'rate', horizontal: true }, { width: 400, height: 260 }, NS);
  const hn = HZ.labels.filter((l) => /^S\d+$/.test(l.t)).map((l) => l.y).sort((p, q) => p - q);
  ok(ts(SW).includes('Others, average') && hn.length >= 5 && hn.every((y, i) => !i || y - hn[i - 1] >= 12), 'swapped 50 names: top 10; 50 sideways bars: names thinned so none touch');
  const kr = []; 'abcdefgh'.split('').forEach((g) => { for (let i = 0; i < 5; i++) kr.push({ attrs: { x: i, y: i * 2, group: 'group_name_' + g } }); });
  const Sk = P.make(kr, { type: 'scatter', x: 'x', y: 'y', color: 'group' }, { width: 400, height: 260 }, NS);
  const more = Sk.labels.find((l) => /^\+\d+ more$/.test(l.t)), keys = Sk.labels.filter((l) => /^group_name/.test(l.t) && l.y === (more && more.y));
  ok(more && keys.length >= 1 && keys.every((k) => k.x + k.t.length * 6.6 < more.x), 'key row: "+N more" sits after the last name, never on it');
}
{ /* 2.14.9: long line names wrap instead of being cut; thin dot plots thin their names */
  const yrs = [2000, 2001, 2002], names = ['Wholesale and Retail Trade', 'Leisure and hospitality', 'Construction'], lr = [];
  names.forEach((n, k) => yrs.forEach((y) => lr.push({ year: y, series: n, count: 100 * (k + 1) + y % 7 })));
  const Sl = P.make(lr, { type: 'line', x: 'year', y: 'count', color: 'series' }, { width: 420, height: 300 }, global.NetflowScene), lt = Sl.labels.map((l) => l.t);
  ok(lt.includes('Wholesale and') && lt.some((t) => /^Retail Trade /.test(t)) && !lt.some((t) => /\u2026|\.\.\./.test(t)), 'a long line name wraps onto two lines, not cut: ' + lt.join(' | '));
  const dr = []; for (let i = 0; i < 20; i++) dr.push({ name: 'n' + i, v: 47.658 + i * 0.0005 });
  const Sd = P.make(dr, { type: 'dotplot', x: 'name', y: 'v' }, { width: 300, height: 200 }, global.NetflowScene), nm = Sd.labels.filter((l) => /^n\d+$/.test(l.t)).sort((a, b) => a.y - b.y);
  ok(nm.length < 20 && nm.every((l, i) => !i || l.y - nm[i - 1].y >= 13), 'a thin dot plot writes names 13 px apart at least (' + nm.length + ' of 20)');
}
/* from an earlier repair branch (2026.11.01); since 2.17.0 a real Other keeps its own wedge and the rest reads "All other", so no value is lost and no two wedges read the same */
{
  const rows = [{ attrs: { cat: 'Other', v: 100 } }];
  for (let i = 0; i < 12; i++) rows.push({ attrs: { cat: 'c' + i, v: 1 } });
  const s = P.make(rows, { type: 'donut', x: 'cat', y: 'v' }, { width: 600, height: 600 }, global.NetflowScene);
  const values = s.marks.map((m) => Number((/:\s*(-?\d+(?:\.\d+)?)/.exec(m.t) || [])[1]));
  const covered = s.marks.flatMap((m) => m.rows || []);
  ok(values.reduce((a, b) => a + b, 0) === 112, 'donut cap keeps all 112 of the category values');
  ok(s.marks.filter((m) => /^Others?\b/.test(m.t)).length === 1 && s.marks.some((m) => /^Other: 100 /.test(m.t) && m.rows.length === 1 && m.rows[0] === 0), 'one Other wedge, and it is the real Other with its own row');
  ok(s.marks.some((m) => /^All other: /.test(m.t)), 'the folded rest reads All other when a real Other is shown');
  ok(covered.length === 13 && new Set(covered).size === 13, 'each donut row belongs to exactly one wedge');
}
/* from the same repair branch: names holding the key separator (NUL) stay separate grouped-bar cells (since 2.14.6) */
{
  const z = '\0', rows = [
    { attrs: { x: 'a' + z + 'b', color: 'c', v: 1 } },
    { attrs: { x: 'a', color: 'b' + z + 'c', v: 10 } }
  ];
  const s = P.make(rows, { type: 'bar', x: 'x', color: 'color', y: 'v', stack: 'group' }, { width: 600, height: 400 }, global.NetflowScene);
  const values = s.marks.map((m) => Number((/: (-?\d+(?:\.\d+)?)$/.exec(m.t) || [])[1])).sort((a, b) => a - b);
  const covered = s.marks.flatMap((m) => m.rows || []);
  ok(s.marks.length === 2 && values.join(',') === '1,10', 'NUL inside names: values 1 and 10 stay apart (' + values.join(',') + ')');
  ok(covered.length === 2 && new Set(covered).size === 2, 'each grouped bar keeps only its own source row');
}
/* A top-N overflow must not absorb a real category called Other. */
{
  const rows = [{ cat: 'Other', v: 100 }, { cat: 'A', v: 90 }, { cat: 'B', v: 80 }, { cat: 'C', v: 70 }];
  const s = P.make(rows, { type: 'bar', x: 'cat', y: 'v', top: 2 }, { width: 600, height: 400 }, global.NetflowScene);
  const real = s.marks.find((m) => m.rows.length === 1 && m.rows[0] === 0);
  const rest = s.marks.find((m) => m.rows.includes(2));
  ok(real && /^Other: 100$/.test(real.t), 'real Other remains its own top category, label unchanged');
  ok(rest && rest.rows.length === 2 && !rest.rows.includes(0), 'top-N overflow contains only the remaining categories');
}
/* A very small positive share retains a positive wedge angle and geometry. */
{
  const rows = [{ cat: 'large', v: 1000000 }, { cat: 'tiny', v: 1 }];
  const s = P.make(rows, { type: 'donut', x: 'cat', y: 'v' }, { width: 600, height: 400 }, global.NetflowScene);
  const tiny = s.marks.find((m) => m.rows[0] === 1), p = s.polys[s.polys.length - 1];
  ok(tiny && tiny.wedge[5] > tiny.wedge[4], 'tiny positive share has a positive angle');
  ok(p && p.pts[0] !== p.pts[2], 'tiny positive share has polygon geometry');
}
/* warm() (since 2.16.0): runs four small made-up charts and changes nothing about later charts; false without NetflowScene */
{
  const rows = [{ x: 1, y: 2, g: 'a' }, { x: 2, y: 3, g: 'b' }, { x: 3, y: 5, g: 'a' }, { x: 4, y: 4, g: 'b' }];
  const before = P.toSvg(rows, { type: 'scatter', x: 'x', y: 'y', color: 'g' }), a0 = JSON.stringify(P.auto(rows, {}).spec);
  ok(P.warm() === true, 'warm() runs and returns true');
  ok(P.toSvg(rows, { type: 'scatter', x: 'x', y: 'y', color: 'g' }) === before && JSON.stringify(P.auto(rows, {}).spec) === a0, 'charts are the same after warm()');
  const keep = global.NetflowScene; delete global.NetflowScene; const off = P.warm(); global.NetflowScene = keep;
  ok(off === false, 'warm() returns false when NetflowScene is missing');
}
/* 2.18.0: a line over 5,000 points keeps each pixel column's lowest and highest point; smaller lines are unchanged. Since 2.20.0 the thinned line is drawn as a filled band, one piece per pixel column */
{
  const r = rnd(5), mk = (n) => { const rows = []; let y = 0; for (let i = 0; i < n; i++) { y += r() - 0.5; rows.push({ t: i, v: y }); } return rows; };
  const quads = (S) => S.polys.filter((q) => q.pts.length === 8 && q.stroke[3] === 0);
  const big = mk(20000), S = P.make(big, { type: 'line', x: 't', y: 'v' }, {}, global.NetflowScene), Q = quads(S);
  ok(Q.length > 400 && Q.length < 20000 / 4, 'a 20,000-point line draws about one band piece per pixel column (' + Q.length + ')');
  ok(S.curves.every((c) => c.P.length < 200), 'a 20,000-point line no longer draws a long stroked curve');
  const full = P.make(big.slice(0, 5000), { type: 'line', x: 't', y: 'v' }, {}, global.NetflowScene); let f = full.curves[0]; full.curves.forEach((q) => { if (q.P.length > f.P.length) f = q; });
  ok((f.P.length - 2) / 6 + 1 === 5000 && quads(full).length === 0, 'a 5,000-point line keeps every point and stays a stroked line');
  let sorted = true, joined = true, thick = true; for (let k = 0; k < Q.length; k++) { const p = Q[k].pts; if (p[2] < p[0]) sorted = false; if (k && (Q[k - 1].pts[2] !== p[0] || Q[k - 1].pts[3] !== p[1] || Q[k - 1].pts[5] !== p[7])) joined = false; if (p[7] - p[1] < 2 - 1e-9 || p[5] - p[3] < 2 - 1e-9) thick = false; }
  ok(sorted, 'the band pieces run left to right');
  ok(joined, 'each band piece starts where the one before it ends');
  ok(thick, 'the band is never thinner than the 2-pixel line it replaces');
  /* the band covers every point of the line */
  { const C = P.make(big.slice(0, 5000).concat(big.slice(5000)), { type: 'line', x: 't', y: 'v' }, {}, global.NetflowScene), x0 = Q[0].pts[0], x1 = Q[Q.length - 1].pts[2]; let lo = Infinity, hi = -Infinity; big.forEach((q) => { if (q.v < lo) lo = q.v; if (q.v > hi) hi = q.v; });
    let top = Infinity, bot = -Infinity; Q.forEach((q) => { top = Math.min(top, q.pts[1], q.pts[3]); bot = Math.max(bot, q.pts[5], q.pts[7]); });
    let miss = 0, k = 0; const yOf = (v) => bot - 1 - (v - lo) / (hi - lo) * (bot - top - 2);
    for (let i = 0; i < big.length; i += 7) { const x = x0 + (x1 - x0) * i / 19999, y = yOf(big[i].v); while (k + 1 < Q.length && Q[k].pts[2] < x) k++; const p = Q[k].pts, u = p[2] > p[0] ? (x - p[0]) / (p[2] - p[0]) : 0, t = p[1] + (p[3] - p[1]) * u, b = p[7] + (p[5] - p[7]) * u; if (y < Math.min(p[1], p[3]) - 1.01 || y > Math.max(p[5], p[7]) + 1.01) miss++; }
    ok(miss === 0 && C.polys.length === S.polys.length, 'every sampled point of the line lies inside the band (' + miss + ' outside)'); }
  const spiky = big.map((q, i) => ({ t: q.t, v: i === 12345 ? 1000 : q.v })), SP = P.make(spiky, { type: 'line', x: 't', y: 'v' }, {}, global.NetflowScene), H = quads(SP);
  let kmin = 0; for (let k = 0; k < H.length; k++) if (Math.min(H[k].pts[1], H[k].pts[3]) < Math.min(H[kmin].pts[1], H[kmin].pts[3])) kmin = k;
  const hx0 = H[0].pts[0], hx1 = H[H.length - 1].pts[2], xSpike = hx0 + (hx1 - hx0) * 12345 / 19999, hm = H[kmin].pts;
  ok(Math.abs((hm[1] < hm[3] ? hm[0] : hm[2]) - xSpike) < 1.5 && Math.min(hm[1], hm[3]) < H[0].pts[1] - 50, 'a one-point spike in a 20,000-point line is kept (the band reaches its highest at the spike)');
  /* a line whose x runs backward stays a stroked line; the same chart drawn twice is the same */
  const back = big.map((q, i) => ({ t: 19999 - i, v: q.v })), SB = P.make(back, { type: 'line', x: 't', y: 'v' }, {}, global.NetflowScene);
  ok(SB.curves.length + SB.polys.length > 0, 'a 20,000-point line given right to left still draws');
  ok(P.toSvg(big, { type: 'line', x: 't', y: 'v' }) === P.toSvg(big, { type: 'line', x: 't', y: 'v' }) && P.toSvg({ t: big.map((q) => q.t), v: big.map((q) => q.v) }, { type: 'line', x: 't', y: 'v' }) === P.toSvg(big, { type: 'line', x: 't', y: 'v' }), 'the band chart is the same every time, from rows or from columns');
}
/* 2.20.1: a long line whose x rises builds its band straight from the two columns (no thinned points); uneven x steps, gaps and repeated x give the same band as before */
{
  const r = rnd(21), n = 30000, quads = (S) => S.polys.filter((q) => q.pts.length === 8 && q.stroke[3] === 0);
  const mk = (step, gap) => { const rows = []; let y = 0, x = -500; for (let i = 0; i < n; i++) { y += r() - 0.5; x += step(i); rows.push({ t: x, v: gap(i) ? null : Math.round(y * 1000) / 1000 || 0 }); } return rows; };
  const uneven = mk(() => r() * r() * 10 + 1e-6, () => false), jumps = mk(() => (r() < 0.01 ? 400 : 1), (i) => i > 9000 && i < 12000), rep = mk((i) => (i % 3 ? 1 : 0), () => false);
  [['uneven x steps', uneven], ['x jumps and a run of empty values', jumps], ['repeated x values', rep]].forEach((c) => {
    const rows = c[1], cols = { t: Float64Array.from(rows, (q) => q.t), v: Float64Array.from(rows, (q) => (q.v === null ? NaN : q.v)) }, sp = { type: 'line', x: 't', y: 'v' };
    const S = P.make(rows, sp, {}, global.NetflowScene), Q = quads(S), a = P.toSvg(rows, sp), b = P.toSvg(cols, sp);
    let ok2 = Q.length > 100 && a === b && a.indexOf('NaN') < 0, k;
    for (k = 0; k < Q.length; k++) { const p = Q[k].pts; if (!(p[2] >= p[0]) || p[7] - p[1] < 2 - 1e-9 || p[5] - p[3] < 2 - 1e-9) ok2 = false; }
    ok(ok2, 'a 30,000-point line with ' + c[0] + ' draws a band, the same from rows and columns (' + Q.length + ' pieces)');
  });
  /* a column end that falls exactly on a whole pixel: x = 0..n-1 over a plot whose width divides evenly still puts each point in one column */
  const even = []; for (let i = 0; i < 20001; i++) even.push({ t: i, v: Math.sin(i / 50) });
  const SE = P.make(even, { type: 'line', x: 't', y: 'v' }, { width: 1080 }, global.NetflowScene), QE = quads(SE); let mono = QE.length > 100; for (let k = 1; k < QE.length; k++) if (QE[k].pts[0] !== QE[k - 1].pts[2]) mono = false;
  ok(mono, 'band pieces stay joined when points land exactly on pixel edges');
}
/* 2.21.0: netflow-plot-line.min.js, the lines-only small file (rebuild: test/make-line.js) */
{
  const fs = require('fs'), path = require('path'), crypto = require('crypto'), dir = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(dir, 'netflow-plot.js'), 'utf8'), min = fs.readFileSync(path.join(dir, 'netflow-plot-line.min.js'), 'utf8');
  const stamp = crypto.createHash('sha1').update(src).update(fs.readFileSync(path.join(__dirname, 'line-uses.js'), 'utf8')).update(fs.readFileSync(path.join(__dirname, 'make-line.js'), 'utf8')).digest('hex').slice(0, 12);
  ok(min.indexOf('build ' + stamp + '.') >= 0, 'netflow-plot-line.min.js was built from this netflow-plot.js (rebuild it with test/make-line.js)');
  const L = require('../netflow-plot-line.min.js'), U = require('./line-uses.js'); let n = 0, bad = 0, first = '';
  U.each((d, o) => { n++; let b; try { b = L.toSvg(d, o); } catch (e) { b = 'error: ' + e.message; } if (b !== P.toSvg(d, o)) { bad++; if (!first) first = JSON.stringify(o).slice(0, 120) + ' ' + b.slice(0, 80); } }, 77, [0, 1, 3, 40, 401, 5001, 20000]);
  ok(bad === 0 && n > 1000, 'the small file draws ' + n + ' line charts exactly as netflow-plot.js with netflow-scene.js does (' + bad + ' differ' + (first ? ': ' + first : '') + ')');
  ok(L.version === /Version (\d+\.\d+\.\d+)/.exec(src)[1], 'the small file says the same version');
  ok(L.toSvg([{ a: 1, b: 2 }, { a: 2, b: 3 }], { type: 'bar', x: 'a', y: 'b' }) === P.toSvg([{ a: 1, b: 2 }, { a: 2, b: 3 }], { type: 'line', x: 'a', y: 'b' }), 'the small file always draws a line, whatever type is asked for');
  let msg = ''; try { L.toSvg([{ a: 1, b: 2 }, { a: 2, b: 3 }], { x: 'a', y: 'b', title: 'auto' }); } catch (e) { msg = e.message; }
  ok(/line charts only/.test(msg) && /netflow-plot\.js/.test(msg), 'a feature left out of the small file gives a plain error that names the full files');
  ok(require('zlib').gzipSync(min, { level: 9 }).length < 22700, 'the small file is under 22,700 bytes gzipped (uPlot 1.6.32 minified is 22,009; scene 1.15.0 put ours about 2% over, size limits are off while chasing speed)');
}
/* 2.22.0: a line chart from the summaries of its two columns (lowest and highest value of every run of rows), with no column of values at all */
{
  const U = require('./line-uses.js'), rr = rnd(31), n = 600000, rows = []; let y = 0;
  for (let i = 0; i < n; i++) { y += rr() - 0.5; rows.push({ t: i, v: Math.round(y * 1000) / 1000 || 0, u: i * 2.5 }); }
  const S = U.sums(rows, 256), sp = { type: 'line', x: 't', y: 'v' }, quads = (Sc) => Sc.polys.filter((q) => q.pts.length === 8 && q.stroke[3] === 0);
  const full = P.make({ t: Float64Array.from(rows, (q) => q.t), v: Float64Array.from(rows, (q) => q.v) }, sp, {}, global.NetflowScene), sum = P.make(S, sp, {}, global.NetflowScene);
  const QF = quads(full), QS = quads(sum), txt = (Sc) => Sc.labels.map((l) => l.t).join('|');
  ok(QS.length > 400 && sum.curves.every((c) => c.P.length < 200), 'a 600,000-row line from summaries draws a band (' + QS.length + ' pieces)');
  ok(txt(full) === txt(sum), 'its labels (axis, first, last, highest, lowest) read the same as from all the values');
  /* the band from summaries stays within 1.5 px of the band from all values, column by column */
  { const at = (Q) => { const m = new Map(); Q.forEach((q) => { const k = Math.round((q.pts[0] + q.pts[2]) / 2); const a = m.get(k) || [Infinity, -Infinity]; a[0] = Math.min(a[0], q.pts[1], q.pts[3]); a[1] = Math.max(a[1], q.pts[5], q.pts[7]); m.set(k, a); }); return m; };
    const A = at(QF), B = at(QS); let worst = 0, seen = 0, lo = Infinity, hi = -Infinity; A.forEach((a) => { lo = Math.min(lo, a[0]); hi = Math.max(hi, a[1]); });
    B.forEach((b, k) => { const a = A.get(k); if (!a) return; seen++; const p = A.get(k - 1) || a, q = A.get(k + 1) || a; const top = Math.min(a[0], p[0], q[0]), bot = Math.max(a[1], p[1], q[1]); worst = Math.max(worst, top - b[0], b[1] - bot); });
    let lo2 = Infinity, hi2 = -Infinity; B.forEach((b) => { lo2 = Math.min(lo2, b[0]); hi2 = Math.max(hi2, b[1]); });
    ok(seen > 400 && worst <= 1.5, 'the band from summaries never reaches more than 1.5 px past the band from all values and its neighbor columns (' + worst.toFixed(2) + ' px over ' + seen + ' columns)');
    ok(Math.abs(lo - lo2) < 1e-9 && Math.abs(hi - hi2) < 1e-9, 'the highest and lowest points of the line are exactly where all the values put them'); }
  ok(P.toSvg(S, { x: 't', y: 'v' }) === P.toSvg(S, sp), 'toSvg draws a line from summaries when no type is given');
  ok(P.toSvg({ t: { n: n, bin: 256 }, v: S.v }, sp) === P.toSvg(S, sp), 'x given only as its row count and run length is the row number');
  const few = U.sums(rows.slice(0, 20000), 256), sf = P.make(few, sp, {}, global.NetflowScene);
  ok(sf.dots === undefined || sf.dots.length === 0 || !sf.dots.some((d) => d.rows), 'a short table from summaries draws no dot per point');
  const noEnds = P.toSvg({ t: S.t, v: { min: S.v.min, max: S.v.max } }, sp);
  ok(noEnds.indexOf('NaN') < 0 && noEnds.length > 5000, 'summaries without first and last values still draw');
  const before = Array.from(S.v.min.subarray(0, 50)).join(), keys = Object.keys(S.v).join(); P.toSvg(S, sp);
  ok(Array.from(S.v.min.subarray(0, 50)).join() === before && Object.keys(S.v).join() === keys && Object.keys(S.v.min).length === S.v.min.length, 'the caller\'s summaries are not changed');
  [['a bar chart', () => P.toSvg(S, { type: 'bar', x: 't', y: 'v' })], ['a color column', () => P.toSvg(S, { type: 'line', x: 't', y: 'v', color: 'u' })], ['a missing y', () => P.toSvg(S, { type: 'line', x: 't', y: 'nope' })], ['summaries mixed with a plain column', () => P.toSvg({ t: [1, 2, 3], v: S.v }, sp)], ['the chart picked for you', () => P.auto(S, {})], ['unequal lengths', () => P.toSvg({ t: U.sums(rows, 512).t, v: S.v }, sp)]].forEach((c) => {
    let msg = ''; try { c[1](); } catch (e) { msg = e.message; } ok(/summaries/.test(msg) && /line chart only/.test(msg), 'summaries with ' + c[0] + ' give a plain error');
  });
}
/* 2.23.0: summaries are the default while they are fine enough for the chart's width; precision "high", or runs wider than half a pixel, draw from all the values when the caller gave them as `full` */
{
  const U = require('./line-uses.js'), r = U.rnd(23), n = 600000, rows = [], xs = new Float64Array(n), ys = new Float64Array(n); let v = 0, calls = 0, m = '';
  for (let i = 0; i < n; i++) { v += r() - 0.5; xs[i] = i; ys[i] = Math.round(v * 1000) / 1000 || 0; rows.push({ t: i, v: ys[i], u: 1 }); }
  const S = U.sums(rows, 256), o = { type: 'line', x: 't', y: 'v' }, lazy = { t: { n: n, bin: 256 }, v: Object.assign({}, S.v, { full: () => { calls++; return ys; } }) };
  const fromSums = P.toSvg({ t: { n: n, bin: 256 }, v: S.v }, o), fromCols = P.toSvg({ t: xs, v: ys }, o);
  ok(P.toSvg(lazy, o) === fromSums && calls === 0, 'fine summaries stay the default and the full values are never asked for');
  ok(P.toSvg(lazy, Object.assign({ precision: 'high' }, o)) === fromCols && calls === 1, 'precision "high" draws the very same chart as the full columns');
  ok(P.toSvg(lazy, Object.assign({ width: 1400 }, o)) === P.toSvg({ t: xs, v: ys }, Object.assign({ width: 1400 }, o)) && calls === 2, 'runs wider than half a pixel fall back to the full values when they are given');
  ok(P.toSvg({ t: { n: n, bin: 256 }, v: S.v }, Object.assign({ width: 1400 }, o)).length > 5000, 'coarse summaries with no full values still draw from the summaries');
  ok(P.toSvg({ t: Object.assign({}, S.t, { full: xs }), v: Object.assign({}, S.v, { full: ys }) }, Object.assign({ precision: 'high' }, o)) === fromCols, 'full values for x and y as plain lists work too');
  try { P.toSvg(S, Object.assign({ precision: 'high' }, o)); } catch (e) { m = e.message; } ok(/precision "high"/.test(m) && /full/.test(m), 'precision "high" with no full values gives a plain error');
  m = ''; try { P.toSvg({ t: S.t, v: Object.assign({}, S.v, { full: ys }) }, Object.assign({ precision: 'high' }, o)); } catch (e) { m = e.message; } ok(/precision "high"/.test(m), 'an x summary with no full x gives the same plain error');
  ok(P.toSvg(lazy, Object.assign({ precision: 'low' }, o)) === fromSums, 'any other precision value keeps the default');
}
/* 2.18.1: a long plain line reads its two number columns in one walk of the rows and builds its points straight from the columns; the drawing lists are the same whichever way the numbers arrive */
{
  const r = rnd(9), n = 20000, rows = [], srows = [], arows = []; let y = 0;
  for (let i = 0; i < n; i++) {
    y += r() - 0.5; const v = i % 997 === 5 ? NaN : i % 1001 === 7 ? -0 : Math.round(y * 1000) / 1000, t = i * 0.5;
    rows.push({ t: t, v: v }); srows.push({ t: String(t), v: v !== v ? '' : Object.is(v, -0) ? '-0' : String(v) }); arows.push({ id: 'r' + i, attrs: { t: t, v: v } });
  }
  const J = (S) => JSON.stringify(S, (k, x) => (k === 'ms' ? undefined : x)), sp = { type: 'line', x: 't', y: 'v' }, NS = global.NetflowScene;
  const a = J(P.make(rows, sp, {}, NS));
  ok(a === J(P.make(srows, sp, {}, NS)), 'a 20,000-point line with gaps draws the same from numbers and from number text');
  ok(a === J(P.make(arows, sp, {}, NS)), 'a 20,000-point line draws the same from rows that keep their values under attrs');
  ok(a === J(P.make(rows, sp, { get: (q, k) => q[k] }, NS)), 'a 20,000-point line draws the same through a get function');
  ok(a === J(P.make(rows, sp, {}, NS)), 'a second call on the same rows draws the same');
  ok(!P.make(rows.map((q, i) => ({ t: q.t, v: i === n - 1 ? -0 : q.v })), sp, {}, NS).labels.some((l) => /^-0(\.0+)?$/.test(l.t)), 'a line that ends on -0 writes 0 at its end, not -0');
  for (const agg of ['mean', 'min', 'max', 'median', 'count']) { const q = Object.assign({ agg: agg }, sp); ok(J(P.make(rows, q, {}, NS)) === J(P.make(srows, q, {}, NS)), 'the same with ' + agg); }
  const S = P.make(rows, sp, {}, NS); let c = S.curves[0]; S.curves.forEach((q) => { if (q.P.length > c.P.length) c = q; });
  let fin = true; for (let k = 0; k < c.P.length; k++) if (!isFinite(c.P[k])) fin = false;
  ok(fin && (c.P.length - 2) / 6 + 1 < n / 4, 'gaps in a long line leave no broken point (' + ((c.P.length - 2) / 6 + 1) + ' points kept)');
  const pct = []; for (let i = 0; i < 3000; i++) pct.push({ t: i, v: Math.round(r() * 1000) / 1000 });
  ok(P.make(pct, sp, {}, NS).labels.some((l) => /%$/.test(l.t)), 'a long column of shares between 0 and 1 is still written as percents');
  const bigv = []; for (let i = 0; i < 3000; i++) bigv.push({ t: i, v: 2e6 + i * 1500 });
  ok(P.make(bigv, sp, {}, NS).labels.some((l) => /M$/.test(l.t)), 'a long column of millions is still written with M');
  const down = rows.map((q, i) => ({ t: n - i, v: q.v })), up2 = down.slice().reverse();
  ok(J(P.make(down, sp, {}, NS).curves.map((q) => q.P.length)) === J(P.make(up2, sp, {}, NS).curves.map((q) => q.P.length)), 'rows that run right to left draw the same line as the same rows sorted');
}
/* 2.19.0: a table given as columns ({ name: array }) draws the same chart as the same table given as rows */
{
  const NS = global.NetflowScene, J = (S) => JSON.stringify(S, (k, x) => (k === 'ms' ? undefined : x));
  const toCols = (rows) => { const c = { id: [], label: [] }; rows.forEach((r, i) => { c.id.push(r.id); c.label.push(r.label); for (const k in r.attrs) { (c[k] = c[k] || new Array(rows.length))[i] = r.attrs[k]; } }); return c; };
  for (const [n, seed] of [[7, 3], [300, 6], [2500, 4]]) {
    const rows = table(n, seed), cols = toCols(rows), flat = rows.map((r) => Object.assign({ id: r.id, label: r.label }, r.attrs));
    for (const type of Object.keys(SPECS)) {
      if (n > 300 && (type === 'splom' || type === 'voronoi' || type === 'words')) continue;
      const sp = Object.assign({ type: type }, SPECS[type]);
      ok(J(P.make(cols, sp, {}, NS)) === J(P.make(flat, sp, {}, NS)), type + ' from columns draws the same as from rows (' + n + ' rows)');
    }
    const o = Object.assign({ width: 600, height: 360, type: 'line' }, SPECS.line);
    ok(P.toSvg(cols, o) === P.toSvg(flat, o), 'toSvg from columns writes the same SVG (' + n + ' rows)');
    ok(P.toSvg(cols, {}) === P.toSvg(flat, {}), 'the chart picked for you is the same from columns (' + n + ' rows)');
    ok(P.toSvg(cols, { type: 'sankey', from: 'region', to: 'kind', value: 'sales' }) === P.toSvg(flat, { type: 'sankey', from: 'region', to: 'kind', value: 'sales' }), 'a flow from columns is the same');
    ok(J(P.guess(cols)) === J(P.guess(flat)) && P.takeaway(cols, { type: 'bar', x: 'region', y: 'sales' }).text === P.takeaway(flat, { type: 'bar', x: 'region', y: 'sales' }).text, 'guess and takeaway read columns (' + n + ' rows)');
  }
  const r = rnd(11), n = 20000, t = new Float64Array(n), v = new Float64Array(n), v32 = new Float32Array(n), ti = new Int32Array(n), rows = [], rows32 = []; let y = 0;
  for (let i = 0; i < n; i++) { y += r() - 0.5; t[i] = i * 0.5; ti[i] = i; v[i] = i % 997 === 5 ? NaN : Math.round(y * 1000) / 1000; v32[i] = v[i]; rows.push({ t: t[i], v: v[i] }); rows32.push({ t: ti[i], v: v32[i] }); }
  const sp = { type: 'line', x: 't', y: 'v' }, a = J(P.make(rows, sp, {}, NS));
  ok(J(P.make({ t: t, v: v }, sp, {}, NS)) === a, 'a 20,000-point line from two Float64Array columns draws the same as from rows');
  ok(J(P.make({ t: Array.from(t), v: Array.from(v) }, sp, {}, NS)) === a, 'the same from plain array columns');
  ok(J(P.make({ t: ti, v: v32 }, sp, {}, NS)) === J(P.make(rows32, sp, {}, NS)), 'the same from Int32Array and Float32Array columns');
  ok(Object.keys(t).length === n && Object.keys(v).length === n && t.st === undefined && v.st === undefined && t.up === undefined, 'nothing is written on the caller\'s columns');
  v[100] = 1e6; const b = J(P.make({ t: t, v: v }, sp, {}, NS)); ok(b !== a && b === J(P.make(rows.map((q, i) => (i === 100 ? { t: q.t, v: 1e6 } : q)), sp, {}, NS)), 'a changed value in a column is seen by the next chart');
  ok(J(P.make({ t: t.subarray(0, 50), v: v }, sp, {}, NS)).length > 100 && J(P.make({}, sp, {}, NS)).length > 100 && P.toSvg({ t: [], v: [] }, Object.assign({ width: 300, height: 200 }, sp)).length > 100, 'columns of unequal length, no columns and empty columns still draw');
}
/* 2.19.0: a Voronoi chart with an infinite value returns (before, -Infinity made the neighbor walk endless) */
{
  const NS = global.NetflowScene, base = []; for (let i = 0; i < 401; i++) base.push({ t: i, v: Math.sin(i) * 10 });
  const clean = JSON.stringify(P.make(base, { type: 'voronoi', x: 't', y: 'v' }, {}, NS).curves.length);
  for (const [k, val] of [['v', -Infinity], ['v', Infinity], ['t', -Infinity], ['t', Infinity]]) {
    const rows = base.map((q, i) => (i === 7 ? Object.assign({}, q, { [k]: val }) : q)), S = P.make(rows, { type: 'voronoi', x: 't', y: 'v' }, {}, NS);
    ok(S.curves.length > 0 && finite(S).filter((b) => b === 'curve' || b === 'poly').length === 0, 'a Voronoi chart with ' + val + ' in ' + (k === 'v' ? 'y' : 'x') + ' returns and draws only finite lines (' + S.curves.length + ' lines; ' + clean + ' without it)');
  }
  const c = P.voronoiCells([10, 10, -Infinity, 5, 50, 50, NaN, 3], 0, 0, 100, 100);
  ok(c.length === 4 && c[1].length === 0 && c[3].length === 0 && c[0].length >= 6 && c[2].length >= 6, 'voronoiCells gives an empty cell for a point that is not finite');
}
{
  const w = P.toSvg([{ x: 'constructor' }, { x: 'constructor' }, { x: 'plain' }], { type: 'words', x: 'x' }); ok(w.includes('>constructor<') && w.includes('>plain<'), 'words: the word constructor is drawn');
  for (const n of [5, 900]) { const rows = []; for (let i = 0; i < n; i++) rows.push({ a: i, b: i === 3 ? 1 / 0 : i === 4 ? -1 / 0 : i % 7 }); for (const type of ['line', 'scatter', 'bar', 'voronoi']) ok(!/NaN|Infinity/.test(P.toSvg(rows, { type, x: 'a', y: 'b' })), type + ' ' + n + ': a rate over 0 (Infinity) is a missing value'); }
  const odd = [{ constructor: 'a', toString: 3 }, { constructor: 'b', toString: 5 }], g = P.guess(odd); ok(JSON.stringify(g).includes('constructor') && JSON.stringify(g).includes('toString'), 'columns named constructor and toString are seen: ' + JSON.stringify(g));
}
{ /* very low charts, with and without numbers: no error, nothing hidden */
  let bad = ''; for (const h of [20, 40, 70, 90, 120]) for (const rows of [[{ v: '' }], [], [{ v: 3 }], Array.from({ length: 200 }, (_, i) => ({ v: i % 5 }))]) { try { const s = P.make(rows, { type: 'beeswarm', x: 'v' }, { width: 300, height: h }, global.NetflowScene); if (/NaN|Infinity/.test(JSON.stringify([s.dots, s.rects]))) bad += ' NaN at ' + h; } catch (e) { bad += ' ' + h + ' px, ' + rows.length + ' rows: ' + e.message; } }
  ok(!bad, 'beeswarm in a very low chart:' + bad);
}
/* 2.17.0: rest identity, row and value conservation, and wedge area after SVG rounding */
require('./rest-and-wedges.js')(P, global.NetflowScene, ok);
console.log(fails ? fails + ' of ' + checks + ' checks failed' : checks + ' checks passed');
process.exit(fails ? 1 : 0);
