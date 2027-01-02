/* Counts people, homes and survey figures inside a circle or a drawn shape. Copyright (c) 2026 LFC Foundry, MIT.
   Data: US Census Bureau, 2020 Census and American Community Survey 2020-2024, public domain.
   Splitting small places by the people in their blocks follows the Census Bureau's and Esri's published practice. */
(function (G) {
'use strict';
const RAD = Math.PI / 180, MILES = 3958.7613, NONE = 65535, EDGE = .22, WIDER = 1.25;
// income ranges of Census table B19001, in dollars
const INCOME = [0, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 100, 125, 150, 200, 250].map(v => v * 1000);

// opens the packed bytes of one state into plain number lists; runs in a background worker, so it may use nothing from outside itself
function unpack(buffer) {
  const b = new Uint8Array(buffer), hl = new DataView(b.buffer, b.byteOffset).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + hl))), P = {}, D = {}; if (H.v !== 2) throw Error('this counting file is of another version');
  for (const n in H.parts) { const [at, size, w] = H.parts[n], p = b.subarray(4 + hl + at, 4 + hl + at + size * w); if (p.length !== size * w) throw Error('the data file is cut short');
    if (w === 1) { P[n] = p.slice(); continue; } const o = new Uint8Array(size * w); for (let k = 0; k < w; k++) for (let i = 0, q = k, r = k * size; i < size; i++, q += w) o[q] = p[r++]; P[n] = new Uint16Array(o.buffer); }
  const cells = P.per.length, n = P.dx.length, nG = H.groups, S = H.steps; D.start = new Uint32Array(cells + 1); for (let i = 0; i < cells; i++) D.start[i + 1] = D.start[i] + P.per[i]; if (D.start[cells] !== n) throw Error('the data file does not add up');
  // east-west places are kept as steps from the block before, within one square and block group
  for (let c = 0; c < cells; c++) for (let i = D.start[c] + 1, z = D.start[c + 1]; i < z; i++) if (P.bg[i] === P.bg[i - 1]) P.dx[i] += P.dx[i - 1];
  D.x = P.dx; D.y = P.y; D.bg = P.bg; D.people = P.people; D.homes = P.homes; D.lived = P.empty; for (let i = 0; i < n; i++) D.lived[i] = P.homes[i] - P.empty[i]; D.rad = P.rad; D.baseN = P.baseN; D.share = P.share; D.inc = P.inc;
  const wide = (a, none) => { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] === 255 ? none : S[a[i]]; return o; }; D.baseM = wide(P.baseM, 0); D.shareM = wide(P.shareM, 65535);
  D.incM = new Uint16Array(P.incM.length); for (let i = 0; i < D.incM.length; i++) D.incM[i] = P.incM[i] ? S[P.incM[i] - 1] : P.incZ[i % nG];
  // added up ahead of time, here in the helper: each block group; each square by block group, so a square wholly inside is taken in a few steps; each run of 32 block groups, so a run wholly inside is added in one
  const { bg, people, homes, lived } = D, F = name => D[name] = new Float64Array(nG), tP = F('tP'), tH = F('tH'), tL = F('tL'), tB = F('tB'), sizes = new Float32Array(256); for (let i = 0; i < 256; i++) sizes[i] = 2 ** (i / 4) / 1609.344;
  const at = D.at = new Int32Array(cells + 1), reach = D.reach = new Float32Array(cells), slot = new Int32Array(nG), from = new Int32Array(nG).fill(-1); let m = 0, qG = new Int32Array(4096);
  for (let k = 0; k < cells; k++) { for (let i = D.start[k]; i < D.start[k + 1]; i++) { const g = bg[i]; if (from[g] !== k) { from[g] = k; if (m === qG.length) { const a = new Int32Array(2 * m); a.set(qG); qG = a; } qG[m++] = g; } tP[g] += people[i]; tH[g] += homes[i]; tL[g] += lived[i]; tB[g]++; reach[k] = Math.max(reach[k], sizes[D.rad[i]]); } at[k + 1] = m; }
  D.qG = qG.slice(0, m); for (const q of ['qP', 'qH', 'qL', 'qN']) D[q] = new Float64Array(m);
  for (let k = 0; k < cells; k++) { for (let s = at[k]; s < at[k + 1]; s++) slot[qG[s]] = s; for (let i = D.start[k]; i < D.start[k + 1]; i++) { const t = slot[bg[i]]; D.qP[t] += people[i]; D.qH[t] += homes[i]; D.qL[t] += lived[i]; D.qN[t]++; } }
  const runs = Math.ceil(nG / 32), nF = H.figures.length, W = nF * 4 + 33, A = D.runs = new Float64Array(runs * W);
  for (let g = 0; g < nG; g++) { const o = (g >> 5) * W; for (let j = 0; j < nF; j++) { const b = H.figures[j].base * nG + g, s = D.share[j * nG + g], B = D.baseN[b]; if (s === 65535 || !B) continue; const p = s / 1000, mb = D.baseM[b], e = D.shareM[j * nG + g], ms = e === 65535 ? .5 : e / 1000, q = o + 4 * j; A[q] += p * B; A[q + 1] += B; A[q + 2] += (ms * B) ** 2 + p * p * mb * mb; A[q + 3] += mb * mb; }
    for (let r = 0, q = o + 4 * nF; r < 16; r++) { const c = D.inc[r * nG + g], e = D.incM[r * nG + g]; A[q + r] += c; A[q + 16 + r] += e * e; A[q + 32] += c; } }
  delete H.parts; delete H.steps; return { H, D };
}
const open = x => make(x.H ? x : unpack(x)), west = lon => lon > 0 ? lon - 360 : lon; // Alaska's last islands lie past 180: counted on to the west
function make({ H, D }) {
  const { cell: C, x0, y0, nx, ny, groups: nG } = H, { start, x: X, y: Y, bg, people, homes, lived } = D, UNIT = 1e-6;
  const sizes = new Float32Array(256); for (let i = 0; i < 256; i++) sizes[i] = 2 ** (i / 4) / 1609.344; // miles a block reaches from its middle, if it were round
  const { at, reach, qG, qP, qH, qL, qN, runs } = D, total = [D.tP, D.tH, D.tL, D.tB], W = H.figures.length * 4 + 33, full = new Uint8Array(Math.ceil(nG / 32)), rest = new Int32Array(nG);
  const inP = new Float64Array(nG), inH = new Float64Array(nG), inL = new Float64Array(nG), inB = new Float64Array(nG), seen = new Uint8Array(nG), list = new Int32Array(nG);
  const wP = new Float64Array(nG), wL = new Float64Array(nG), wH = new Float64Array(nG);
  let nList = 0, sumP = 0, sumH = 0, sumL = 0, nB = 0, edgeP = 0, edgeV = 0, cutIn = 0, cutOut = 0;
  const reset = () => { for (let k = 0; k < nList; k++) { const g = list[k]; inP[g] = inH[g] = inL[g] = inB[g] = seen[g] = 0; } nList = sumP = sumH = sumL = nB = edgeP = edgeV = cutIn = cutOut = 0; };
  // a block the edge cuts, taken as round: how much of it is inside (d = miles from the edge, above 0 is inside), and the doubt that leaves
  const cutBlock = (i, d, R, counted) => { const z = Math.max(-1, Math.min(1, d / R)), f = .5 + (z * Math.sqrt(1 - z * z) + Math.asin(z)) / Math.PI; edgeP += people[i]; if (counted) cutIn += people[i]; else cutOut += people[i]; edgeV += f * (1 - f) * people[i] * people[i]; };
  const take = i => { const g = bg[i]; if (!seen[g]) { seen[g] = 1; list[nList++] = g; } inP[g] += people[i]; inH[g] += homes[i]; inL[g] += lived[i]; inB[g]++; sumP += people[i]; sumH += homes[i]; sumL += lived[i]; nB++; };
  const takeSquare = k => { for (let s = at[k], z = at[k + 1]; s < z; s++) { const g = qG[s]; if (!seen[g]) { seen[g] = 1; list[nList++] = g; } inP[g] += qP[s]; inH[g] += qH[s]; inL[g] += qL[s]; inB[g] += qN[s]; sumP += qP[s]; sumH += qH[s]; sumL += qL[s]; nB += qN[s]; } };

  function circle(lon, lat, miles) { lon = west(lon);
    const la = lat * RAD, c0 = Math.cos(la), half = miles / MILES, dLat = half / RAD, edgeLat = Math.min(89.9, Math.abs(lat) + dLat), dLon = Math.asin(Math.min(1, Math.sin(half) / c0)) / RAD || 180;
    const wide = .6, r0 = Math.max(0, Math.floor(((lat - dLat - .02) / UNIT - y0) / C)), r1 = Math.min(ny - 1, Math.floor(((lat + dLat + .02) / UNIT - y0) / C)), q0 = Math.max(0, Math.floor(((lon - dLon - .03) / UNIT - x0) / C)), q1 = Math.min(nx - 1, Math.floor(((lon + dLon + .03) / UNIT - x0) / C));
    const S2 = Math.sin(half / 2) ** 2, kx = UNIT * RAD;
    for (let r = r0; r <= r1; r++) { const ly = (y0 + r * C) * UNIT * RAD, h = C * UNIT * RAD, cm = Math.cos(ly + h / 2), sm = Math.sin(ly + h / 2), diag = Math.hypot(h, h * cm) / 2 * MILES * 1.001;
      for (let q = q0; q <= q1; q++) { const a = start[r * nx + q], z = start[r * nx + q + 1]; if (a === z) continue; const lx = (x0 + q * C) * UNIT * RAD - lon * RAD, mx = lx + h / 2, my = ly + h / 2 - la;
        const d = 2 * MILES * Math.asin(Math.sqrt(Math.sin(my / 2) ** 2 + c0 * cm * Math.sin(mx / 2) ** 2));
        if (d - diag > miles + wide * 12) continue; // no block here can reach the circle's edge
        if (d + diag < miles) { const k = r * nx + q; takeSquare(k); if (d + diag + reach[k] >= miles) for (let i = a; i < z; i++) near(i, lx, ly, cm, sm, h); continue; }
        for (let i = a; i < z; i++) near(i, lx, ly, cm, sm, h, true); } }
    function near(i, lx, ly, cm, sm, h, ask) { // the true distance on the globe
      const y = Y[i] * kx, t = y - h / 2, cy = cm * (1 - t * t / 2) - sm * t, a = Math.sin((ly + y - la) / 2), b = Math.sin((lx + X[i] * kx) / 2), s = a * a + c0 * cy * b * b; if (ask && s < S2) take(i);
      const d = 2 * MILES * Math.sqrt(s) * (1 + s / 6); if (Math.abs(d - miles) < sizes[D.rad[i]]) cutBlock(i, miles - d, sizes[D.rad[i]], s < S2); }
  }

  function shape(rings, withEdge, solid) { // rings of [lon, lat]; a point inside an odd number of rings is inside, or with solid (drawn by hand) anywhere the line goes around
    const E = []; let lo = Infinity, hi = -Infinity, we = Infinity, ea = -Infinity; for (const R of rings) for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const ax = west(R[j][0]) / UNIT, ay = R[j][1] / UNIT, bx = west(R[i][0]) / UNIT, by = R[i][1] / UNIT; lo = Math.min(lo, by); hi = Math.max(hi, by); we = Math.min(we, bx); ea = Math.max(ea, bx); if (ax !== bx || ay !== by) E.push(ax, ay, bx, by); }
    if (!E.length) return; const n = E.length / 4, K = 10, hb = C / K, nr = ny * K, rows = Array.from({ length: nr }, () => []); const touched = new Uint8Array(nx * ny);
    for (let e = 0; e < n; e++) { const ax = E[4 * e], ay = E[4 * e + 1], bx = E[4 * e + 2], by = E[4 * e + 3], a = Math.max(0, Math.floor((Math.min(ay, by) - y0) / hb)), z = Math.min(nr - 1, Math.floor((Math.max(ay, by) - y0) / hb));
      for (let r = a; r <= z; r++) { rows[r].push(e); // the cells this piece of the line passes in this band
        const y1 = y0 + r * hb, y2 = y1 + hb; let x1 = ax, x2 = bx; if (ay !== by) { const f = (Math.min(Math.max(y1, Math.min(ay, by)), Math.max(ay, by)) - ay) / (by - ay), g = (Math.min(Math.max(y2, Math.min(ay, by)), Math.max(ay, by)) - ay) / (by - ay); x1 = ax + f * (bx - ax); x2 = ax + g * (bx - ax); }
        const c1 = Math.max(0, Math.floor((Math.min(x1, x2) - x0 - 1) / C)), c2 = Math.min(nx - 1, Math.floor((Math.max(x1, x2) - x0 + 1) / C)); for (let c = c1; c <= c2; c++) touched[((r / K) | 0) * nx + c] = 1; } }
    const inside = (x, y) => { let r = Math.floor((y - y0) / hb), odd = false, turns = 0; if (r < 0 || r >= nr) return false; for (const e of rows[r]) { const ay = E[4 * e + 1], by = E[4 * e + 3]; if ((ay > y) !== (by > y) && x < E[4 * e] + (y - ay) / (by - ay) * (E[4 * e + 2] - E[4 * e])) { odd = !odd; turns += by > ay ? 1 : -1; } } return solid ? turns !== 0 : odd; };
    const r0 = Math.max(0, Math.floor((lo - y0) / C)), r1 = Math.min(ny - 1, Math.floor((hi - y0) / C)), q0 = Math.max(0, Math.floor((we - x0) / C)), q1 = Math.min(nx - 1, Math.floor((ea - x0) / C));
    for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) { const k = r * nx + q, a = start[k], z = start[k + 1]; if (a === z) continue; const cx = x0 + q * C, cy = y0 + r * C;
      if (!touched[k]) { if (inside(cx + C / 2, cy + C / 2)) takeSquare(k); continue; }
      for (let i = a; i < z; i++) if (inside(cx + X[i], cy + Y[i])) take(i); }
    if (!withEdge) return; const my = MILES * RAD * UNIT; // blocks the line cuts, each taken as round
    for (let r = Math.max(0, r0 - 1); r <= Math.min(ny - 1, r1 + 1); r++) for (let q = Math.max(0, q0 - 1); q <= Math.min(nx - 1, q1 + 1); q++) { let close = false; for (let u = Math.max(0, r - 1); u <= Math.min(ny - 1, r + 1); u++) for (let v = Math.max(0, q - 1); v <= Math.min(nx - 1, q + 1); v++) if (touched[u * nx + v]) close = true; if (!close) continue;
      const k = r * nx + q, mx = my * Math.cos((y0 + (r + .5) * C) * UNIT * RAD);
      for (let i = start[k], z = start[k + 1]; i < z; i++) { if (!people[i]) continue; const px = x0 + q * C + X[i], py = y0 + r * C + Y[i], R = sizes[D.rad[i]], f = Math.max(0, Math.floor((py - R / my - y0) / hb)), g = Math.min(nr - 1, Math.floor((py + R / my - y0) / hb)); let hit = R * R;
        for (let s = f; s <= g; s++) for (const e of rows[s]) { const ax = (E[4 * e] - px) * mx, ay = (E[4 * e + 1] - py) * my, dx = (E[4 * e + 2] - E[4 * e]) * mx, dy = (E[4 * e + 3] - E[4 * e + 1]) * my, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))); const d = (ax + t * dx) ** 2 + (ay + t * dy) ** 2; if (d < hit) hit = d; }
        if (hit < R * R) { const is = inside(px, py); cutBlock(i, is ? Math.sqrt(hit) : -Math.sqrt(hit), R, is); } } }
  }

  const HOMES = new Set(['homes', 'lived', 'renters']), byHomes = H.bases.map(x => x[0] === 'homes' ? wH : HOMES.has(x[0]) ? wL : wP);
  // adds this state's share of the last count to a running sum
  function add(T) {
    full.fill(0); let n2 = 0; for (let k = 0; k < nList; k++) { const g = list[k]; if (inB[g] === total[3][g]) full[g >> 5]++; }
    const whole = []; for (let c = 0; c < full.length; c++) if (full[c] === Math.min(32, nG - c * 32)) { full[c] = 255; whole.push(c * W); }
    for (let k = 0; k < nList; k++) { const g = list[k]; if (full[g >> 5] === 255) continue; rest[n2++] = g; const f = inB[g] / total[3][g]; wP[g] = total[0][g] ? inP[g] / total[0][g] : f; wH[g] = total[1][g] ? inH[g] / total[1][g] : f; wL[g] = total[2][g] ? inL[g] / total[2][g] : f; }
    const sum = new Float64Array(W); for (const o of whole) for (let q = 0; q < W; q++) sum[q] += runs[o + q];
    H.figures.forEach((F, j) => { const W = byHomes[F.base], oN = F.base * nG, oS = j * nG; let n = sum[4 * j], b = sum[4 * j + 1], vn = sum[4 * j + 2], vb = sum[4 * j + 3], cut = 0;
      for (let k = 0; k < n2; k++) { const g = rest[k], s = D.share[oS + g], B = D.baseN[oN + g], w = W[g]; if (s === NONE || !B || !w) continue; const p = s / 1000, mb = D.baseM[oN + g], m = D.shareM[oS + g], ms = m === NONE ? .5 : m / 1000; n += w * p * B; b += w * B; vb += w * mb * mb; vn += w * ((ms * B) ** 2 + p * p * mb * mb); if (w < 1) cut += EDGE * EDGE * w * (1 - w) * p * (1 - p) * B * B; }
      const t = T.figs[j] ||= { key: F.key, unit: F.unit, n: 0, b: 0, vn: 0, vb: 0, cut: 0 }; if (t.key !== F.key) throw Error('two states hold different figures'); t.n += n; t.b += b; t.vn += vn; t.vb += vb; t.cut += cut; });
    const I = 4 * H.figures.length; for (let r = 0; r < 16; r++) { T.N[r] += sum[I + r]; T.V[r] += sum[I + 16 + r]; } T.all += sum[I + 32];
    for (let k = 0; k < n2; k++) { const g = rest[k], w = wL[g]; if (!w) continue; let t = 0; for (let r = 0; r < 16; r++) { const c = D.inc[r * nG + g], m = D.incM[r * nG + g]; T.N[r] += w * c; T.V[r] += w * m * m; t += c; } if (w < 1) T.cut += EDGE * EDGE * w * (1 - w) * .25 * t * t; T.all += w * t; }
  }
  return { about: H, data: D, nG, add,
    scan(q, edge) { reset(); if (q.rings) shape(q.rings, edge, q.solid); else circle(q.lon, q.lat, q.miles); return { people: sumP, homes: sumH, lived: sumL, blocks: nB, edgePeople: edgeP, edgeV, cutIn, cutOut }; },
    bytes: Object.values(D).reduce((a, v) => a + v.byteLength, 0) + 8 * nG * 8 };
}
const finish = t => { if (!t.b) return { key: t.key, unit: t.unit, value: null }; const p = t.n / t.b; let v = t.vn - p * p * t.vb; if (v < 0) v = t.vn + p * p * t.vb; const h = Math.sqrt(v + t.cut) / t.b * 100, x = p * 100; return { key: t.key, unit: t.unit, value: x, low: Math.max(0, x - h), high: Math.min(100, x + h), base: t.b, count: t.n, weak: h > 5 && h > x * .5 || h > 25 }; };
// the middle of all homes, worked out again from counts by range; never an average of middles
function income({ N, V, cut, all }) {
  if (all < 1) return { value: null };
  const at = p => { let c = 0; const goal = p * all; for (let r = 0; r < 16; r++) { if (N[r] > 0 && c + N[r] >= goal) return { v: INCOME[r] + Math.max(0, goal - c) / N[r] * (INCOME[r + 1] - INCOME[r]), top: r === 15 }; c += N[r]; } return { v: INCOME[16], top: true }; };
  const m = at(.5); let s = cut; for (let r = 0; r < 16; r++) s += .25 * V[r]; const h = Math.sqrt(s) / all * WIDER, lo = at(Math.max(0, .5 - h)), hi = at(Math.min(1, .5 + h));
  return { value: m.v, low: lo.v, high: hi.v, over: m.top, highOver: hi.top, base: all, weak: h > .3 || (hi.v - lo.v) / 2 > m.v * .5 };
}
// one answer from every state the shape touches. q: { lon, lat, miles } or { rings, solid }. o.edge false: leave out the doubt at the edge; o.onlyCount: people and homes alone
function count(states, q, o = {}) {
  const t = { people: 0, homes: 0, lived: 0, blocks: 0, edgePeople: 0, edgeV: 0, cutIn: 0, cutOut: 0 }, T = { figs: [], N: new Float64Array(16), V: new Float64Array(16), cut: 0, all: 0 };
  const from = []; states.forEach((A, i) => { const r = A.scan(q, o.edge !== false); if (r.blocks || r.edgePeople) from.push(i); for (const k in t) t[k] += r[k]; if (!o.onlyCount) A.add(T); });
  const doubt = 1.645 * Math.sqrt(t.edgeV); // never below the blocks wholly inside, never above all blocks touched
  const r = { from, people: t.people, homes: t.homes, lived: t.lived, blocks: t.blocks, edgePeople: t.edgePeople, touched: t.people + t.cutOut, tooSmall: t.edgePeople > 0 && t.cutIn === t.people, peopleLow: Math.max(t.people - t.cutIn, t.people - doubt), peopleHigh: Math.min(t.people + t.cutOut, t.people + doubt) };
  if (!o.onlyCount) { r.figures = T.figs.map(finish); r.income = income(T); } return r;
}
// which states a shape touches, from the tenth-degree squares each one fills: cells { '42': { y: first row, r: [[first, last, first, last, ...] for each row] } }
function touches(cells, q) {
  const S = .1, out = []; let test, a = 999, b = 99, c = -999, d = -99;
  if (q.rings) { const E = []; for (const R of q.rings) for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const p = [west(R[j][0]), R[j][1], west(R[i][0]), R[i][1]]; E.push(p); a = Math.min(a, p[2]); c = Math.max(c, p[2]); b = Math.min(b, p[3]); d = Math.max(d, p[3]); }
    const M = .02; a -= M; b -= M; c += M; d += M; // a block may reach a little over its square
    const inside = (x, y) => { let t = 0; for (const [ax, ay, bx, by] of E) if ((ay > y) !== (by > y) && x < ax + (y - ay) / (by - ay) * (bx - ax)) t += q.solid ? (by > ay ? 1 : -1) : 1; return q.solid ? t !== 0 : t % 2 === 1; };
    const cuts = (x0, y0, x1, y1) => E.some(([ax, ay, bx, by]) => { let lo = 0, hi = 1; for (const [p, v, l, h] of [[ax, bx - ax, x0, x1], [ay, by - ay, y0, y1]]) { if (!v) { if (p < l || p > h) return false; continue; } const t0 = (l - p) / v, t1 = (h - p) / v; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1)); } return lo <= hi; });
    test = (x0, y0, x1, y1) => cuts(x0 - M, y0 - M, x1 + M, y1 + M) || inside((x0 + x1) / 2, (y0 + y1) / 2); } // no side passes it: wholly in or wholly out
  else { const lon = west(q.lon), h = (q.miles + .7) / MILES / RAD * 1.005, far = Math.min(89, Math.abs(q.lat) + h), w = h / Math.cos(far * RAD); a = lon - w; c = lon + w; b = q.lat - h; d = q.lat + h;
    test = (x0, y0, x1, y1) => { const dy = Math.max(y0 - q.lat, 0, q.lat - y1), dx = Math.max(x0 - lon, 0, lon - x1) * Math.cos(far * RAD); return dx * dx + dy * dy <= h * h; }; }
  for (const id in cells) { const K = cells[id]; let hit = false; for (let y = Math.max(K.y, Math.floor(b / S)), z = Math.min(K.y + K.r.length - 1, Math.floor(d / S)); y <= z && !hit; y++) { const R = K.r[y - K.y]; for (let i = 0; i < R.length; i += 2) { const x0 = R[i] * S, x1 = (R[i + 1] + 1) * S; if (x1 < a || x0 > c) continue; if (test(x0, y * S, x1, y * S + S)) { hit = true; break; } } } if (hit) out.push(id); }
  return out;
}
const round = n => { if (n < 20) return Math.round(n); const k = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 2); return Math.round(n / k) * k; };
G.gatlasCount = { open, unpack, count, touches, round, INCOME };
})(typeof window === 'undefined' ? globalThis : window);
