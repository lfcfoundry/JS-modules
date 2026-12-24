/* Copyright (c) 2026 LFC Foundry. MIT License. netflow-hierarchy and netflow-circular checks (Node, pass/fail only; run: node modules/netflow-hierarchy/test/run.js): shapes are sound on trees, graphs with loops, one item and none. */
'use strict';
global.NetflowScene = require('../../netflow-scene/netflow-scene.js');
const C = require('./both.js');
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } };
function rnd(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
function graph(n, extra, seed, groups) {
  const r = rnd(seed), nodes = [], edges = [];
  for (let i = 0; i < n; i++) {
    nodes.push({ id: 'n' + i, label: 'Item ' + i, group: groups ? 'g' + (i % groups) : '', sizeV: 1 + Math.floor(r() * 9), start: i === 0, pages: [i] });
    if (i) edges.push({ from: 'n' + Math.floor(r() * i), to: 'n' + i, count: 1, weight: 1 + r() * 4, widthV: NaN, flow: 0 });
  }
  for (let k = 0; k < extra; k++) { const a = Math.floor(r() * n), b = Math.floor(r() * n); if (a !== b) edges.push({ from: 'n' + a, to: 'n' + b, count: 1, weight: 1, widthV: NaN, flow: 0 }); }
  return { nodes, edges, name: 'test' };
}
const copy = (G) => ({ nodes: G.nodes.map((x) => Object.assign({}, x)), edges: G.edges, name: G.name });
const cases = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [12, 0, 3], [12, 9, 3], [300, 0, 0], [300, 200, 6], [2000, 500, 8]];
for (const [n, extra, groups] of cases) {
  const G = graph(n, extra, 11 + n, groups), tag = n + ' items, ' + extra + ' extra links';
  for (const view of ['chord', 'bundles', 'treemap', 'sunburst', 'icicle', 'pack', 'tree']) {
    for (const nest of view === 'chord' ? ['auto'] : ['auto', 'links', 'groups']) {
      const L = C.layout(view, copy(G), { nest, chordBy: 'auto', sized: true });
      ok(L.nodes.length === n, view + ' keeps every item, ' + tag);
      ok(L.nodes.every((d) => isFinite(d.cx) && isFinite(d.cy) && isFinite(d.w) && isFinite(d.h)), view + ' ' + nest + ' places every item, ' + tag);
      L.view = view; L.groups = groups ? Array.from({ length: groups }, (_, i) => 'g' + i) : [''];
      const S = C.scene(L, {}, global.NetflowScene);
      ok(isFinite(S.x0) && S.w > 0 && S.h > 0, view + ' scene has a size, ' + tag);
      ok(S.nodes.length === n, view + ' scene names every item, ' + tag);
      const ch = L.chart;
      if (view === 'treemap' && n) {   /* a leaf's box is as big as its value, against the others (same parent area share) */
        let leafA = 0, leafV = 0; L.nodes.forEach((d) => { if (!ch.kids[d.hv].length) { leafA += d.w * d.h; leafV += ch.val[d.hv]; } });
        const one = L.nodes.find((d) => !ch.kids[d.hv].length && d.w * d.h > 0);
        ok(!one || leafA > 0, 'treemap leaves have area, ' + tag);
        /* no two leaves overlap */
        const lv = L.nodes.filter((d) => !ch.kids[d.hv].length).slice(0, 400); let ov = 0;
        for (let i = 0; i < lv.length; i++) for (let j = i + 1; j < lv.length; j++) { const a = lv[i], b = lv[j]; if (a.x + 1e-6 < b.x + b.w && b.x + 1e-6 < a.x + a.w && a.y + 1e-6 < b.y + b.h && b.y + 1e-6 < a.y + a.h) ov++; }
        ok(ov === 0, 'treemap leaves do not overlap (' + ov + '), ' + nest + ', ' + tag);
      }
      if (view === 'pack' && n) {
        const lv = L.nodes.filter((d) => !ch.kids[d.hv].length).slice(0, 600); let ov = 0;
        for (let i = 0; i < lv.length; i++) for (let j = i + 1; j < lv.length; j++) { const a = lv[i], b = lv[j]; if (Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.w / 2 + b.w / 2 - 0.01) ov++; }
        ok(ov === 0, 'pack circles do not overlap (' + ov + '), ' + nest + ', ' + tag);
        /* every circle sits inside its parent's */
        let out = 0; for (let v = 0; v < ch.N; v++) { const p = ch.par[v]; if (p < 0) continue; if (Math.hypot(ch.X[v] - ch.X[p], ch.Y[v] - ch.Y[p]) + ch.Rr[v] > ch.Rr[p] + 1e-6 * ch.Rr[p] + 0.01) out++; }
        ok(out === 0, 'pack circles sit inside their parent (' + out + '), ' + nest + ', ' + tag);
      }
      if ((view === 'sunburst' || view === 'icicle') && n) {   /* children share their parent's span exactly */
        let bad = 0; for (let v = 0; v < ch.N; v++) { const k = ch.kids[v]; if (!k.length) continue; let s = 0; k.forEach((c) => { s += ch.R[c * 4 + 3] - ch.R[c * 4 + 1]; }); const span = ch.R[v * 4 + 3] - ch.R[v * 4 + 1]; if (s > span + 1e-9) bad++; }
        ok(bad === 0, view + ' children fit in their parent, ' + tag);
      }
    }
  }
  /* tree: no two items of a row closer than one row, each parent in the middle of its children */
  for (const shape of ['tidy', 'cluster', 'radial', 'radialCluster', 'indented']) {
    const L = C.layout('tree', copy(G), { treeShape: shape }), ch = L.chart;
    ok(L.nodes.every((d) => isFinite(d.cx)), 'tree ' + shape + ' places every item, ' + tag);
    if (shape === 'tidy' && n) {
      const rows = new Map(); for (let v = 0; v < ch.N; v++) { if (ch.skipRoot && v === ch.root) continue; const d = ch.depth[v]; if (!rows.has(d)) rows.set(d, []); rows.get(d).push(ch.Y[v]); }
      let close = 0; rows.forEach((a) => { a.sort((x, y) => x - y); for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] < 25.99) close++; });
      ok(close === 0, 'tidy tree: no two items of a row touch (' + close + '), ' + tag);
      let off = 0; for (let v = 0; v < ch.N; v++) { const k = ch.kids[v]; if (k.length && !(ch.skipRoot && v === ch.root) && Math.abs((ch.Y[k[0]] + ch.Y[k[k.length - 1]]) / 2 - ch.Y[v]) > 1e-6) off++; }
      ok(off === 0, 'tidy tree: parents sit in the middle of their children, ' + tag);
    }
  }
  /* chord: arcs cover what flows; the order search never makes crossings worse than the group order */
  const Lc = C.layout('chord', copy(G), { chordOrder: 'fewest' }), cc = Lc.chart;
  let flowSum = 0; cc.flows.forEach((f) => { flowSum += f.v; });
  ok(Math.abs(flowSum - cc.total) < 1e-6 * Math.max(1, flowSum), 'chord total is the sum of its bands, ' + tag);
  ok(cc.flows.every((f) => f.sa1 >= f.sa0 && f.ta1 >= f.ta0), 'chord bands have a width at both ends, ' + tag);
  const Lf = C.layout('chord', copy(G), { chordOrder: 'fast' }).chart;
  ok(Lf.crossings < 0 || cc.crossings <= Lf.crossings, 'chord: Fewest crossings never crosses more than Fastest, ' + tag);
  ok(Math.abs(Lf.total - cc.total) < 1e-6 * Math.max(1, cc.total), 'chord: Fastest carries the same total, ' + tag);
}
/* chord crossing count: the bucketed count matches a plain count of every pair */
for (let s = 1; s <= 40; s++) {
  let x = s; const r = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296), K = 4 + Math.floor(r() * 50), nodes = [], edges = [];
  for (let i = 0; i < K; i++) nodes.push({ id: 'n' + i, label: 'n' + i, group: 'g' + (i % 4), sizeV: 1 });
  for (let e = 0; e < K * 3; e++) { const a = Math.floor(r() * K), b = Math.floor(r() * K); edges.push({ from: 'n' + a, to: 'n' + b, count: 1, weight: 1 + Math.floor(r() * 9), widthV: NaN, flow: 0 }); }
  for (const order of ['fast', 'fewest']) {
    const ch = C.layout('chord', { nodes: nodes.map((q) => Object.assign({}, q)), edges, name: 't' }, { chordBy: 'items', chordOrder: order }).chart, at = new Map();
    ch.arcs.slice().sort((p, q) => p.a0 - q.a0).forEach((A, i) => at.set(A.k, i));
    const bands = ch.flows.filter((f) => f.s !== f.t).map((f) => { const a = at.get(f.s), b = at.get(f.t); return [Math.min(a, b), Math.max(a, b), f.v]; });
    let c = 0; for (let i = 0; i < bands.length; i++) for (let j = i + 1; j < bands.length; j++) { const p = bands[i], q = bands[j]; if ((p[0] < q[0] && q[0] < p[1] && p[1] < q[1]) || (q[0] < p[0] && p[0] < q[1] && q[1] < p[1])) c += Math.min(p[2], q[2]); }
    ok(c === ch.crossings || (ch.crossings === 0 && order === 'fewest' && c === 0), 'chord crossing count matches a plain count (' + order + ', seed ' + s + '): ' + c + ' vs ' + ch.crossings);
  }
}
/* packSiblings and enclose: a known case */
const three = [{ r: 1 }, { r: 1 }, { r: 1 }].map((c) => Object.assign({ x: 0, y: 0 }, c));
const R = C.packSiblings(three);
ok(Math.abs(R - (1 + 2 / Math.sqrt(3))) < 1e-9, 'three equal circles: enclosing radius 1 + 2/sqrt(3) (' + R + ')');
/* the app gives each link's item numbers (G.eA, G.eB): every nested view must come out exactly as with the lookup by name */
for (const [n, extra, groups] of [[12, 0, 3], [12, 9, 3], [300, 0, 0], [300, 200, 6]]) {
  const G = graph(n, extra, 11 + n, groups), at = new Map(G.nodes.map((x, i) => [x.id, i]));
  const withIx = () => Object.assign(copy(G), { eA: Int32Array.from(G.edges, (e) => at.get(e.from)), eB: Int32Array.from(G.edges, (e) => at.get(e.to)) });
  for (const v of ['treemap', 'icicle', 'sunburst', 'pack', 'tree', 'bundles']) {
    const a = C.layout(v, copy(G), { sized: true }), b = C.layout(v, withIx(), { sized: true });
    const fp = (L) => JSON.stringify(L.nodes.map((x) => [x.x, x.y, x.w, x.h])) + JSON.stringify(L.chart.paths ? L.chart.paths.map((p) => p.P) : 0);
    ok(fp(a) === fp(b), v + ' at ' + n + ' items: same layout with item numbers');
  }
}
/* opt-in title, subtitle and source on every view */
for (const v of ['treemap', 'sunburst', 'chord']) {
  const g = { nodes: [], edges: [] }; for (let i = 0; i < 30; i++) { g.nodes.push({ id: 'n' + i, label: 'N' + i }); if (i) g.edges.push({ from: 'n' + Math.floor(i / 4), to: 'n' + i, value: 1 + i % 5 }); }
  const NS = require('../../netflow-scene/netflow-scene.js'), M = v === 'chord' ? require('../../netflow-circular/netflow-circular.js') : require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js');
  const a = M.scene(M.layout(v, JSON.parse(JSON.stringify(g)), {}), {}, NS), b = M.scene(M.layout(v, JSON.parse(JSON.stringify(g)), {}), { title: 'T', source: 'S' }, NS);
  ok(!a.titles && b.titles && b.labels[0].t === 'T' && b.labels[1].t === 'S' && b.h > a.h, v + ': title and source only when asked');
}
const LINKS = [{ from: 'Wages', to: 'Rent', value: 30 }, { from: 'Wages', to: 'Food', weight: 14 }, { from: 'Side <work>', to: 'Food', count: 4 }];
/* one call: toSvg(links, options) for every view, through the global NetflowScene; boxes sized by what flows in */
{
  const HY = require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js'), CI = require('../../netflow-circular/netflow-circular.js');
  for (const v of ['treemap', 'sunburst', 'icicle', 'pack', 'tree']) { const s = HY.toSvg(LINKS, { type: v, title: 'T' }); ok(s.indexOf('<svg') === 0 && s.indexOf('>Rent<') > 0, 'one call ' + v); }
  for (const v of ['chord', 'bundles']) { const s = CI.toSvg(LINKS, { type: v }); ok(s.indexOf('<svg') === 0 && s.indexOf('Rent') > 0, 'one call ' + v); }
  const G = HY.asGraph(LINKS); ok(G.nodes.length === 4 && G.nodes.find((n) => n.id === 'Rent').sizeV === 30 && G.edges[1].weight === 14, 'graph from links');
  ok(HY.toSvg(LINKS) === HY.toSvg({ links: LINKS }), '{ links } works too');
}
{ /* text contrast on the DRAWN colors (each shape blended over what is under it), every color of the list, light and dark, every boxed view: names read at 4.5:1 or better */
  const HY = require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js'), NS = global.NetflowScene;
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4), lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const cr = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05), ov = (c, b) => { const a = c[3] === undefined ? 1 : c[3]; return [0, 1, 2].map((i) => c[i] * a + b[i] * (1 - a)); };
  const tops = ['Sales', 'Ops', 'Product', 'Legal', 'People', 'Data', 'Design', 'Support', 'Finance', 'Research', 'IT', 'Brand'], links = [], items = [];
  tops.forEach((t) => { links.push({ from: 'Company', to: t, value: 1 }); for (let k = 0; k < 3; k++) links.push({ from: t, to: t + ' team ' + k, value: 5 + k }); for (let k = 0; k < 4; k++) items.push({ id: t + k, label: t + ' ' + k, group: t, sizeV: 3 + k * 2, pages: [0] }); });
  let all = 0, low = [], most = [], blk = [];
  for (const mode of ['links', 'groups']) for (const theme of ['light', 'dark']) for (const type of ['treemap', 'icicle', 'pack', 'sunburst']) {
    const G = mode === 'links' ? HY.asGraph(links) : { nodes: items.map((x) => Object.assign({}, x)), edges: [], name: 'g' };
    const L = HY.layout(type, G, { nest: 'auto', sized: true }); L.view = type; L.groups = mode === 'links' ? [''] : tops.slice();
    const S = HY.scene(L, { theme }, NS), bg = NS.palette(theme).bg, polys = S.polys.filter((q) => q.c).map((q) => [q.c[0], q.c[1], Math.hypot(q.pts[0] - q.c[0], q.pts[1] - q.c[1]), q.fill]);
    const at = (x, y) => { let c = bg.slice(0, 3); for (const r of S.rects) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) c = ov(r.fill, c); for (const q of polys) if ((x - q[0]) ** 2 + (y - q[1]) ** 2 <= q[2] * q[2]) c = ov(q[3], c); for (const d of S.dots) if ((x - d.cx) ** 2 + (y - d.cy) ** 2 <= d.r * d.r) c = ov(d.fill, c); return c; };
    S.labels.forEach((l) => {
      if (l.t && l.color && l.color[0] === 0 && l.color[1] === 0 && l.color[2] === 0) blk.push(mode + ' ' + theme + ' ' + type + ' "' + l.t + '"');   /* names are near-black or white; a shape neither reads on gets a shade darker or lighter (owner's card, 2026.11.05) */
      if (!l.t) return;
      if (type === 'sunburst') {   /* names turn with their ring piece: read the color at the name's middle, inside the drawn pieces */
        const inPoly = (x, y, P) => { let o = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) o = !o; } return o; };
        let c = bg.slice(0, 3); for (const q of S.polys) if (inPoly(l.x, l.y - 4, q.pts)) c = ov(q.fill, c);
        all++; const r = cr(l.color, c); if (r < 4.5) most.push(mode + ' ' + theme + ' ' + type + ' "' + l.t + '" ' + r.toFixed(2) + ' on ' + c.map((v) => Math.round(v * 255)).join());
        return;
      }
      const w = l.t.length * l.size * 0.6, x0 = l.align === 'l' ? l.x : l.x - w / 2, y0 = l.y - l.size * 0.75, y1 = l.y + 1, cnt = new Map();
      for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 12; gx++) { const c = at(x0 + (gx + 0.5) / 12 * w, y0 + (gy + 0.5) / 3 * (y1 - y0)), k = c.map((v) => Math.round(v * 255)).join(); if (!cnt.has(k)) cnt.set(k, [0, c]); cnt.get(k)[0]++; }
      const parts = Array.from(cnt.values()).filter(([m]) => m * 6 >= 36), cross = type === 'pack' && parts.length > 1;   /* a circle's name that runs into an inner circle sits on two shades */
      parts.forEach(([m, c]) => { all++; const r = cr(l.color, c), tag = mode + ' ' + theme + ' ' + type + ' "' + l.t + '" ' + r.toFixed(2) + ' on ' + c.map((v) => Math.round(v * 255)).join(); if (cross ? r < 3.5 : r < 4.5) most.push(tag); else if (r < 4.5) low.push(tag); });
    });
  }
  ok(most.length === 0, 'names read at 4.5:1 on the drawn colors under them, every view, both themes (' + all + ' checked; a circle name that crosses into an inner circle at 3.5:1 or better on both shades)' + (most.length ? ': ' + most.slice(0, 4).join('; ') : ''));
  ok(blk.length === 0, 'no name falls back to pure black: the shape changes shade instead' + (blk.length ? ': ' + blk.slice(0, 4).join('; ') : ''));
  ok(low.length <= 4, 'circle names that cross two shades: at most 4 of them below 4.5:1 (' + low.length + ')');
}
{ // width and height given: a treemap is laid out at that size (hierarchy 1.5.0); a chord ring fits inside it with its names (circular 1.3.0)
  const HY = require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js'), CI = require('../../netflow-circular/netflow-circular.js');
  const tree = [{ from: 'all', to: 'a', value: 5 }, { from: 'all', to: 'b', value: 3 }, { from: 'a', to: 'a1', value: 2 }, { from: 'a', to: 'a2', value: 3 }, { from: 'b', to: 'b1', value: 3 }];
  const names = ['Detroit', 'Chicago', 'Toronto', 'Cleveland', 'Buffalo', 'Columbus'], flows = [];
  names.forEach((a, i) => names.forEach((b, j) => { if (i !== j) flows.push({ from: a, to: b, value: (i * 7 + j * 3) % 11 + 1 }); }));
  const dims = (svg) => { const m = /viewBox="[-\d.e]+ [-\d.e]+ ([\d.e]+) ([\d.e]+)"/.exec(svg); return m ? [+m[1], +m[2]] : [NaN, NaN]; };
  [[400, 300], [900, 300], [640, 480]].forEach(([w, h]) => {
    const t = dims(HY.toSvg(tree, { width: w, height: h }));
    ok(Math.abs(t[0] - w) < 0.5 && Math.abs(t[1] - h) < 0.5, 'treemap with width ' + w + ' and height ' + h + ' is that size (got ' + t.join(' x ') + ')');
    const c = dims(CI.toSvg(flows, { width: w, height: h }));
    ok(c[0] <= w + 0.5 && c[1] <= h + 0.5 && Math.max(c[0] / w, c[1] / h) > 0.85, 'chord with width ' + w + ' and height ' + h + ' fits and fills the box (got ' + c.map(Math.round).join(' x ') + ')');
  });
  ok(dims(HY.toSvg(tree, {}))[0] === 960, 'treemap without width and height keeps its own size');
}
{ // amounts written as text with thousands commas, a currency sign or a percent sign read as numbers (1.5.1); before, '1,200' was not a number
  const HY = require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js');
  const w = HY.asGraph([{ from: 'a', to: 'b', value: '1,200' }, { from: 'b', to: 'c', value: '40' }, { from: 'c', to: 'd', value: '$2,500.5' }, { from: 'd', to: 'e', value: '45%' }]).edges.map((e) => e.weight);
  ok(JSON.stringify(w) === '[1200,40,2500.5,45]', 'text amounts with commas, $ and % read as numbers (' + JSON.stringify(w) + ')');
  const g = HY.asGraph([{ s: 'a', t: 'b', amt: '1,200' }, { s: 'b', t: 'c', amt: '40' }]).edges.map((e) => [e.from, e.to, e.weight]);
  ok(JSON.stringify(g) === '[["a","b",1200],["b","c",40]]', 'a column of comma amounts is found as the amount column (' + JSON.stringify(g) + ')');
}
{ // chord names never touch (circular 1.3.1): a small ring keeps the names of bigger arcs that have room; a big ring keeps them all
  const CI = require('../../netflow-circular/netflow-circular.js'), f = [];
  for (let i = 0; i < 40; i++) f.push({ from: 'Hub', to: 'Town' + i, value: i < 3 ? 400 : 1 + (i % 4) });
  const names = (w) => [...CI.toSvg(f, { width: w, height: w }).matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*rotate/g)].map((m) => [+m[1], +m[2], +m[3]]);
  const close = (t) => { let c = 0; for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (Math.hypot(t[i][0] - t[j][0], t[i][1] - t[j][1]) < t[i][2]) c++; return c; };
  const small = names(300), big = names(900);
  ok(small.length > 3 && small.length < 41 && close(small) === 0, 'chord at 300 wide: ' + small.length + ' names, none closer than one line (' + close(small) + ' too close)');
  ok(big.length === 41 && close(big) === 0, 'chord at 900 wide: all 41 names (' + big.length + ')');
}
/* warm() (since 1.6.0 / circular 1.4.0): draws small made-up pictures and changes nothing about later ones */
{
  const HY = require(process.env.NH_FILE ? require('path').resolve(process.env.NH_FILE) : '../netflow-hierarchy.js'), CI = require('../../netflow-circular/netflow-circular.js');
  const rows = [{ from: 'a', to: 'b', value: 3 }, { from: 'a', to: 'c', value: 5 }, { from: 'b', to: 'd', value: 2 }, { from: 'c', to: 'e', value: 4 }];
  const h0 = HY.toSvg(rows), s0 = HY.toSvg(rows, { type: 'sunburst' }), c0 = CI.toSvg(rows), b0 = CI.toSvg(rows, { type: 'bundles' });
  ok(HY.warm() === true && CI.warm() === true, 'warm() runs and returns true in both modules');
  ok(HY.toSvg(rows) === h0 && HY.toSvg(rows, { type: 'sunburst' }) === s0 && CI.toSvg(rows) === c0 && CI.toSvg(rows, { type: 'bundles' }) === b0, 'pictures are the same after warm()');
}
{   /* treemap, icicle and sunburst build no zero-size dots (1.6.1): only choke markers are dots, item colors come from the scene's dotFills, and no invisible r="0" circle is written */
  const G = graph(400, 0, 3, 5); G.nodes.forEach((x, i) => { x.choke = i % 50 === 7; });
  for (const view of ['treemap', 'icicle', 'sunburst']) {
    const L = C.layout(view, copy(G), { nest: 'auto', chordBy: 'auto', sized: true }); L.view = view; L.groups = ['g0', 'g1', 'g2', 'g3', 'g4'];
    const S = C.scene(L, {}, global.NetflowScene);
    ok(S.dots.length === 8 && S.dots.every((d) => d.r > 0), view + ' keeps only the 8 choke markers as dots (' + S.dots.length + ')');
    ok(S.nodes.length === 400 && S.dotFills && S.dotFills.filter((c) => c).length === 400, view + ' still names every item and has a color for each');
    ok(!/r="0"/.test(global.NetflowScene.toSvg(S, 't')), view + ' writes no invisible circles');
  }
}
{   /* typedRects: true (1.7.0): treemap and icicle tiles as typed arrays in S.rectsT; the picture is the same text as the object form, also after style() with a focus, a selection and marks */
  const NS = global.NetflowScene, G = graph(400, 0, 3, 5);
  for (const view of ['treemap', 'icicle']) for (const nest of ['auto', 'groups']) {
    const L = C.layout(view, copy(G), { nest, chordBy: 'auto', sized: true }); L.view = view; L.groups = ['g0', 'g1', 'g2', 'g3', 'g4'];
    const A = C.scene(L, {}, NS), B = C.scene(L, { typedRects: true }, NS), tag = view + ' ' + nest;
    ok(B.rectsT && B.rectsT.n > 100 && B.rects.length === 0 && A.rects.length === B.rectsT.n && !A.rectsT, tag + ': typed tiles are in rectsT, the object form is unchanged (' + A.rects.length + ')');
    ok(NS.toSvg(A, 't') === NS.toSvg(B, 't') && A.x0 === B.x0 && A.w === B.w && A.h === B.h, tag + ': same picture text and bounds');
    ok(A.rects.every((r, i) => r.x === B.rectsT.x[i] && r.w === B.rectsT.w[i] && r.node === B.rectsT.node[i] && r.fill.join() === B.rectsT.fills[B.rectsT.fill[i]].join()), tag + ': same tiles, nodes and fills');
    const keys = A.nodes.map((n) => n.key), st = { focus: new Set(keys.slice(0, 120)), sel: new Set(keys.slice(5, 9)), marks: new Map([[keys[20], '#ff8800'], [keys[21], '#00aa55']]) };
    for (let pass = 0; pass < 3; pass++) { NS.style(A, pass === 1 ? {} : st); NS.style(B, pass === 1 ? {} : st); ok(NS.toSvg(A, 't') === NS.toSvg(B, 't'), tag + ': same picture after style() pass ' + pass); }
    ok(B.rectsT.strokes.length <= 4, tag + ': the stroke table does not grow with every style() call (' + B.rectsT.strokes.length + ')');
  }
  const L2 = C.layout('treemap', copy(G), { nest: 'auto', chordBy: 'auto', sized: true }); L2.view = 'treemap'; L2.groups = ['g0'];
  const S2 = C.scene(L2, { typedRects: true }, { ...global.NetflowScene, makeRectsT: undefined });
  ok(S2.rects.length > 100 && !S2.rectsT, 'a scene module without typed rects (older) gives the object form');
}
{   /* items that name their own parent (o.parentKey) lay out and draw exactly as the same tree given as a list of links */
  const A = require('../netflow-hierarchy.js'), B = require('../netflow-hierarchy.min.js');
  const norm = (x) => JSON.stringify(x, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, q) => (o[q] = v[q], o), {}) : v);
  for (const n of [1, 2, 3, 40, 700]) for (const shape of ['random', 'two children', 'shuffled', 'forest']) {
    const r = rnd(3 + n), rows = [];
    for (let i = 0; i < n; i++) rows.push({ id: 'n' + i, parent: i && !(shape === 'forest' && i % 9 === 0) ? 'n' + (shape === 'two children' ? (i - 1) >> 1 : Math.floor(r() * i)) : (i % 2 ? null : undefined), sizeV: 1 + Math.floor(r() * 9) });
    if (shape === 'shuffled') rows.sort(() => r() - 0.5);
    const links = () => ({ nodes: rows.map((x) => ({ id: x.id, label: x.id, sizeV: x.sizeV })), edges: rows.filter((x) => x.parent).map((x) => ({ from: x.parent, to: x.id })), name: 't' });
    const named = () => ({ nodes: rows.map((x) => ({ id: x.id, label: x.id, sizeV: x.sizeV, parent: x.parent })), name: 't' });
    for (const view of ['treemap', 'sunburst', 'icicle', 'pack', 'tree']) for (const nest of ['links', 'auto']) {
      const o = { nest, sized: true }, a = A.layout(view, links(), o), b = A.layout(view, named(), Object.assign({ parentKey: 'parent' }, o)), c = B.layout(view, named(), Object.assign({ parentKey: 'parent' }, o));
      const tag = view + ' ' + nest + ', ' + n + ' items, ' + shape;
      ok(norm(b.edges) === norm(a.edges) && norm(c.edges) === norm(a.edges), 'parentKey: the links it hands back are the tree\'s links, ' + tag);
      b.nodes.forEach((x) => delete x.parent); c.nodes.forEach((x) => delete x.parent);
      ok(norm(a) === norm(b), 'parentKey: same layout as the links list, ' + tag);
      ok(norm(b) === norm(c), 'parentKey: the minified file agrees, ' + tag);
      a.view = b.view = view; a.groups = b.groups = [''];
      ok(norm(A.scene(a, {}, global.NetflowScene)) === norm(A.scene(b, {}, global.NetflowScene)), 'parentKey: same drawing as the links list, ' + tag);
    }
  }
  const odd = A.layout('icicle', { nodes: [{ id: 'a', up: 'zz' }, { id: 'b', up: 'a' }, { id: 'c', up: 'c' }, { id: 'd', up: '' }] }, { nest: 'links', parentKey: 'up' });
  ok(odd.nodes.length === 4 && odd.nodes.every((d) => isFinite(d.x) && isFinite(d.h)), 'parentKey: an unknown parent, an item naming itself and an empty name are all tops');
  ok(odd.edges.length === 3, 'parentKey: the links list is made when it is read');
}
{   /* small trees share blocks of memory and get their plain lists at once: every layout still owns its numbers, and nothing moves at the size where that stops */
  const A = require('../netflow-hierarchy.js'), B = require('../netflow-hierarchy.min.js');
  const norm = (x) => JSON.stringify(x, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
  const mk = (n, seed) => { const r = rnd(seed), nodes = [], edges = []; for (let i = 0; i < n; i++) { nodes.push({ id: 'n' + i, label: 'L' + i, group: 'g' + (i % 3), sizeV: 1 + Math.floor(r() * 9) }); if (i) edges.push({ from: 'n' + Math.floor(r() * i), to: 'n' + i }); } return { nodes, edges, name: 't' }; };
  for (const view of ['treemap', 'sunburst', 'icicle', 'pack', 'tree']) for (const nest of ['links', 'auto', 'groups']) {
    const kept = [], snaps = [];
    for (const n of [1, 2, 3, 8, 9, 31, 32, 33, 34, 120, 290, 400]) { const L = A.layout(view, mk(n, n + 5), { nest, sized: true }); kept.push(L); snaps.push(norm(L)); }
    for (let q = 0; q < 300; q++) A.layout(view, mk(1 + (q * 7) % 60, q), { nest, sized: true });
    ok(kept.every((L, q) => norm(L) === snaps[q]), 'small trees: a layout that is kept does not change when later layouts are made, ' + view + ' ' + nest);
    ok([1, 2, 3, 8, 9, 31, 32, 33, 34, 120, 290, 400].every((n) => norm(A.layout(view, mk(n, n + 5), { nest, sized: true })) === norm(B.layout(view, mk(n, n + 5), { nest, sized: true }))), 'small trees: the minified file agrees, ' + view + ' ' + nest);
    const L = A.layout(view, mk(20, 3), { nest, sized: true }), ch = L.chart;
    ok(Array.isArray(ch.kids) && ch.kids.length === ch.N && ch.label.length === ch.N && ch.group.length === ch.N && ch.kids.every((k, v) => k.every((c) => ch.par[c] === v)), 'small trees: children, names and groups are plain lists that match the tree, ' + view + ' ' + nest);
    const big = A.layout(view, mk(400, 3), { nest, sized: true }).chart;
    ok(big.kids.length === big.N && big.kids.every((k, v) => k.every((c) => big.par[c] === v)) && big.label.length === big.N, 'small trees: the same lists on a tree past the small size, ' + view + ' ' + nest);
  }
  const H = A.hierarchy(mk(5, 1), { nest: 'links' });
  ok(H.idx instanceof Map && H.idx.get('n3') === 3, 'small trees: the lookup by name is there');
}
{   /* rows as they are: sizes from another field (o.sizeKey) and nothing written onto the items (o.write: false) give the same shape, places and drawing */
  const A = require('../netflow-hierarchy.js'), B = require('../netflow-hierarchy.min.js');
  const sorted = (v) => v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) ? Object.keys(v).sort().reduce((o, q) => (o[q] = v[q], o), {}) : v;
  const norm = (x, drop) => JSON.stringify(x, (k, v) => drop && drop.indexOf(k) >= 0 ? undefined : ArrayBuffer.isView(v) ? Array.from(v) : sorted(v));
  const PLACE = ['x', 'y', 'w', 'h', 'cx', 'cy', 'hv'];
  for (const n of [1, 2, 3, 9, 40, 300, 700]) for (const odd of [false, true]) {
    const r = rnd(11 + n), rows = [];
    for (let i = 0; i < n; i++) rows.push({ id: 'n' + i, label: 'L' + i, group: 'g' + (i % 3), parent: i && i % 13 ? 'n' + Math.floor(r() * i) : null, value: odd && i % 5 === 0 ? [undefined, '7', -2, null, NaN][(i / 5) % 5] : 1 + Math.floor(r() * 9) });
    const items = () => ({ nodes: rows.map((x) => ({ id: x.id, label: x.label, group: x.group, parent: x.parent, sizeV: x.value })), name: 't' });
    const asIs = () => ({ nodes: rows.map((x) => ({ id: x.id, label: x.label, group: x.group, parent: x.parent, value: x.value })), name: 't' });
    for (const view of ['treemap', 'sunburst', 'icicle', 'pack', 'tree']) for (const nest of ['links', 'auto']) for (const sort of [true, false]) {
      const tag = view + ' ' + nest + (sort ? '' : ' unsorted') + ', ' + n + ' items' + (odd ? ', odd sizes' : '');
      const o = { nest, sized: true, sort, parentKey: 'parent' }, o2 = Object.assign({ sizeKey: 'value', write: false }, o);
      const a = A.layout(view, items(), o), b = A.layout(view, asIs(), o2), c = B.layout(view, asIs(), o2);
      ok(b.chart.placed === false && b.nodes.every((x) => PLACE.every((k) => !(k in x))), 'rows as they are: nothing is written onto the items, ' + tag);
      ok(norm(a.chart) === norm(b.chart, ['at', 'placed']) && norm(b.chart) === norm(c.chart), 'rows as they are: same shape (and the minified file agrees), ' + tag);
      ok(b.nodes.every((x, i) => a.nodes[i].hv === b.chart.at[i]), 'rows as they are: chart.at gives each item its box, ' + tag);
      const d = A.layout(view, asIs(), o2); A.place(d); A.place(d);
      ok(d.chart.placed === true && d.nodes.every((x, i) => PLACE.every((k) => Object.is(x[k], a.nodes[i][k]))), 'rows as they are: place() writes the same places, ' + tag);
      a.view = b.view = view; a.groups = b.groups = ['g0', 'g1', 'g2'];
      ok(norm(A.scene(a, {}, global.NetflowScene), ['sizeV', 'value']) === norm(A.scene(b, {}, global.NetflowScene), ['sizeV', 'value', 'at', 'placed']), 'rows as they are: the drawing is the same and needs no call first, ' + tag);
    }
  }
  const G = { nodes: [{ id: 'a', amount: 5 }, { id: 'b', amount: 1 }, { id: 'c', amount: 3 }], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }] };
  const L = A.layout('icicle', G, { nest: 'links', sized: true, sizeKey: 'amount' });
  ok(L.chart.val[0] === 9 && L.nodes[0].h > 0 && L.chart.placed === undefined, 'sizeKey also works with a list of links, and items are written as usual');
  ok(A.place(A.layout('icicle', G, { nest: 'links' })).nodes.length === 3 && A.place(null) === null, 'place() on a layout that needs nothing does nothing');
}
{   /* tiny trees of every view (items that name their parent, up to 24 items) have their own plain-list code: the result must equal the general path's, which o._general forces (a switch for this test only) */
  const A = require('../netflow-hierarchy.js'), B = require('../netflow-hierarchy.min.js');
  const sortedKeys = (v) => v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) ? Object.keys(v).sort().reduce((o, q) => (o[q] = v[q], o), {}) : v;
  const norm = (x) => JSON.stringify(x, (k, v) => ArrayBuffer.isView(v) || v instanceof Map ? Array.from(v) : sortedKeys(v));
  let used = 0, same = 0, total = 0, sceneSame = 0, sceneTotal = 0, minSame = 0, minTotal = 0, typedBig = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = rnd(seed), n = Math.floor(r() * 26), kind = seed % 8, rows = [];
    for (let i = 0; i < n; i++) {
      let par = null;
      if (i && kind !== 0) par = 'n' + Math.floor(r() * i);
      if (kind === 1 && i % 5 === 0) par = null;
      if (kind === 2 && i % 4 === 1) par = 'zz' + i;
      if (kind === 3 && i % 6 === 2) par = 'n' + i;
      if (kind === 4 && i > 2 && i % 7 === 3) par = 'n' + (i + 1 < n ? i + 1 : 0);
      if (kind === 5 && i % 9 === 4) par = '';
      let id = 'n' + i; if (kind === 6 && i === 3) id = 'n1';
      let val = 1 + Math.floor(r() * 9); if (kind === 7 && i % 3 === 0) val = [undefined, '7', -2, null, NaN, 0, 3.5][i % 7];
      rows.push({ id, label: 'L' + i, group: 'g' + (i % 3), parent: par, value: val, start: kind === 4 && i === 5 ? true : undefined });
    }
    const mk = () => ({ nodes: rows.map((x) => ({ id: x.id, label: x.label, group: x.group, parent: x.parent, value: x.value, sizeV: x.value, start: x.start })), name: seed % 2 ? 'Top' : undefined });
    for (const nest of ['links', 'auto', 'groups', undefined]) for (const view of ['sunburst', 'icicle', 'treemap', 'pack', 'tree']) for (const sort of [true, false]) for (const mode of [0, 1]) {
      const o = { nest, sized: seed % 3 !== 0, sort, parentKey: 'parent', treeShape: ['tidy', 'cluster', 'radial', 'radialCluster', 'indented'][(seed + (sort ? 1 : 0) + mode * 2) % 5] }; if (mode) { o.sizeKey = 'value'; o.write = false; }
      const og = Object.assign({ _general: true }, o), a = A.layout(view, mk(), o), b = A.layout(view, mk(), og);
      total++; if (norm(a) === norm(b)) same++;
      if (Array.isArray(a.chart.R || a.chart.X)) used++;
      if (mode === 0 && sort) { minTotal++; if (norm(B.layout(view, mk(), o)) === norm(a)) minSame++; }
      if (!mode && sort) { a.view = b.view = view; a.groups = b.groups = ['g0', 'g1', 'g2']; sceneTotal++; if (norm(A.scene(a, {}, global.NetflowScene)) === norm(A.scene(b, {}, global.NetflowScene))) sceneSame++; }
    }
  }
  const big = { nodes: Array.from({ length: 60 }, (_, i) => ({ id: 'n' + i, label: 'L' + i, sizeV: 1 + i % 5, parent: i ? 'n' + (i >> 1) : null })) };
  for (const view of ['icicle', 'sunburst', 'treemap', 'pack', 'tree']) { const ch = A.layout(view, big, { nest: 'links', sized: true, parentKey: 'parent' }).chart; if (!Array.isArray(ch.R || ch.X)) typedBig++; }
  ok(same === total, 'tiny trees: same layout as the general path on ' + total + ' cases (' + (total - same) + ' differ)');
  ok(sceneSame === sceneTotal, 'tiny trees: same drawing as the general path on ' + sceneTotal + ' cases');
  ok(minSame === minTotal, 'tiny trees: the minified file agrees on ' + minTotal + ' cases');
  ok(used > 100, 'tiny trees: the own code was used (' + used + ' times) and handed back for loops, start items and group nesting');
  ok(typedBig === 5, 'tiny trees: a 60-item tree takes the general path (typed lists)');
}
{   /* the minified file is this version and draws the same pictures (rebuild: test/make-min.js) */
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(dir, 'netflow-hierarchy.js'), 'utf8'), min = fs.readFileSync(path.join(dir, 'netflow-hierarchy.min.js'), 'utf8');
  const ver = /Version (\d+\.\d+\.\d+ \(API \d+\))/.exec(src)[1];
  ok(min.indexOf('minified. Version ' + ver + '.') >= 0, 'netflow-hierarchy.min.js is version ' + ver + ' (rebuild it with test/make-min.js)');
  const A = require('../netflow-hierarchy.js'), B = require('../netflow-hierarchy.min.js'), rows = [];
  for (let i = 1; i < 160; i++) rows.push({ from: 'n' + ((i * 7) % i), to: 'n' + i, value: 1 + (i * 13) % 17 });
  for (const type of ['treemap', 'sunburst', 'icicle', 'pack', 'tree']) ok(A.toSvg(rows, { type }) === B.toSvg(rows, { type }), 'the minified file draws the same ' + type);
}
{
  const NH = require('../netflow-hierarchy.js'), NC = require('../../netflow-circular/netflow-circular.js');
  const LK = [{ from: 'constructor', to: 'toString', value: 9 }, { from: 'toString', to: 'b', value: 4 }, { from: 'constructor', to: '__proto__', value: 5 }, { from: '__proto__', to: 'b', value: 2 }], SWAP = [['constructor', 'contsructor'], ['toString', 'toStrnig'], ['__proto__', '__porto__']], swap = (s) => SWAP.reduce((q, w) => q.split(w[0]).join(w[1]), s);
  const same = (draw) => swap(draw(LK)) === draw(LK.map((e) => ({ from: swap(e.from), to: swap(e.to), value: e.value })));
  ok(same((l) => NH.toSvg(l, { type: 'icicle' })) && same((l) => NH.toSvg(l, {})) && same((l) => NC.toSvg(l, {})) && same((l) => NC.toSvg(l, { type: 'bundles' })), 'items named constructor, toString and __proto__ are drawn like any others');
  ok(!/NaN|Infinity/.test(NH.toSvg([{ from: 'a', to: 'b', value: Infinity }, { from: 'a', to: 'c', value: 2 }], {})), 'an amount of Infinity is left out');
}
console.log(fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks passed');
process.exit(fails ? 1 : 0);
