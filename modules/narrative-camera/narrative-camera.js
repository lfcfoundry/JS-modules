/* narrative-camera 0.2.0 - the camera and the clock of an animated map story. One file, no dependencies.
 * Version 0.2.0 (API 0)
 * Copyright (c) 2026 LFC Foundry. MIT License. https://github.com/lfcfoundry/JS-modules
 *   const cam = NarrativeCamera.create({ stops: [{ from: 0, to: 3, lon: 10, lat: 45, km: 3000, tilt: 8 }, ...] });
 *   cam.at(2.5) -> { lon, lat, km, tilt, turn }        km = how much land the picture is wide
 * Everything here is a pure function of the second asked for, so pictures can be drawn in any order, or again. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.NarrativeCamera = make(); })(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, mix = (a, b, u) => a + (b - a) * u;
/* part(a, b, t): 0 before a, 1 after b, a straight line between. a === b is a jump. */
const part = (a, b, t) => a === b ? (t < a ? 0 : 1) : clamp((t - a) / (b - a));
const ease = (a, b, t) => { const u = part(a, b, t); return u * u * (3 - 2 * u); };
const soft = u => u * u * u * (u * (u * 6 - 15) + 10);
/* glide(a, b, e, t): starts and stops gently in e seconds and keeps one steady speed between; for long arrows */
const glide = (a, b, e, t) => { if (!(e > 0) || !(b > a)) return part(a, b, t); const T = b - a, s = clamp(t - a, 0, T); e = Math.min(e, T / 2); const v = 1 / (T - e); return s < e ? v * s * s / e / 2 : s > T - e ? 1 - v * (T - s) * (T - s) / e / 2 : v * (s - e / 2); };
/* show([a, b, c, d], t): fades in from a to b and out from c to d; [a, b] only fades in */
const show = (w, t) => ease(w[0], w[1], t) * (w.length > 2 ? 1 - ease(w[2], w[3], t) : 1);
const bad = s => { throw new Error('narrative-camera: ' + s); };

/* stops: in order; the camera holds from `from` to `to` and flies to the next one in between.
   push: how far it creeps in while it holds (0.045 = 4.5 percent in `over` seconds; after about twice that it levels off at three times `push`); still: true on a stop turns that off there. */
function create({ stops, push = .045, over = 9 } = {}) {
  if (!Array.isArray(stops) || !stops.length) bad('give at least one stop');
  const S = stops.map((q, i) => { for (const k of ['from', 'to', 'lon', 'lat', 'km']) if (!Number.isFinite(q[k])) bad(`stop ${i + 1} needs a number for ${k}`); if (!(q.km > 0)) bad(`stop ${i + 1}: km must be above 0`); if (q.to < q.from) bad(`stop ${i + 1} ends before it starts`); if (i && q.from < stops[i - 1].to) bad(`stop ${i + 1} starts before stop ${i} ends`); return { tilt: 0, turn: 0, still: false, ...q }; });
  if (!(push >= 0 && push < .3)) bad('push must be from 0 to below 0.3'); if (!(over > 0)) bad('over must be above 0');
  // each stop is the nearest copy of its place, so longitude runs on past 180 over the date line and never jumps
  const end = S[S.length - 1].to, near = (a, b) => a + ((b - a + 540) % 360 + 360) % 360 - 180; for (let i = 1; i < S.length; i++) { if (Math.abs(S[i].lon - S[i - 1].lon) > 180) S[i].lon = near(S[i - 1].lon, S[i].lon); if (Math.abs(S[i].turn - S[i - 1].turn) > 180) S[i].turn = near(S[i - 1].turn, S[i].turn); }
  const find = t => { let i = 0; while (i < S.length - 1 && t > S[i].to) i++; return i; };
  // the creep, added up 60 times a second, then smoothed over one second
  const D = (() => { const a = [0], w = 30; let v = 0; for (let i = 1; i <= Math.round(end * 60); i++) { const s = i / 60, q = S.find(q => s >= q.from && s <= q.to); v += q && !q.still ? 1 / 60 / over * clamp(3 - v) : -v / 60 * 1.6; a.push(v); }
    return a.map((_, i) => { let t = 0, n = 0; for (let j = Math.max(0, i - w); j <= Math.min(a.length - 1, i + w); j++) { t += a[j]; n++; } return t / n; }); })();
  const creep = t => { const f = clamp(t * 60, 0, D.length - 1), i = f | 0; return mix(D[i], D[Math.min(D.length - 1, i + 1)], f - i); };
  const at = t => { const i = find(t), q = S[i]; let { lon, lat, km, tilt, turn } = q;
    if (i && t < q.from) { const p = S[i - 1], u = soft(part(p.to, q.from, t)), r = p.km / q.km; km = Math.exp(mix(Math.log(p.km), Math.log(q.km), u));
      // on a big zoom the place moves in step with the zoom, so the target stays in sight
      const v = r > 1.7 || r < 1 / 1.7 ? (km - p.km) / (q.km - p.km) : u; lon = mix(p.lon, q.lon, v); lat = mix(p.lat, q.lat, v); tilt = mix(p.tilt, q.tilt, u); turn = mix(p.turn, q.turn, u); }
    return { t, lon, lat, km: km * (1 - push * creep(t)), tilt, turn }; };
  return { at, creep, seconds: end, stops: S,
    /* the stop the camera stands on at t, or null while it flies */
    holding(t) { const q = S[find(t)]; return t >= q.from && t <= q.to ? q : null; },
    /* ready-made positions, `per` a second, for an engine that wants a list */
    path(per = 10, seconds = end) { return Array.from({ length: Math.round(seconds * per) + 1 }, (_, i) => at(i / per)); } };
}

/* clock([[story second, film second], ...]): film seconds in, story seconds out. Slows or speeds a stretch without touching the story. */
function clock(list = []) { let v0 = 0, f0 = 0; for (const [v, f] of list) { if (v < v0 || f < f0) bad('clock points must run forward'); v0 = v; f0 = f; }
  const go = t => { let a = 0, b = 0; for (const [v, f] of list) { if (t <= f) return f === b ? v : a + (v - a) * (t - b) / (f - b); a = v; b = f; } return a + t - b; };
  /* where a story second lands in the film */
  go.film = s => { let a = 0, b = 0; for (const [v, f] of list) { if (s <= v) return v === a ? b : b + (f - b) * (s - a) / (v - a); a = v; b = f; } return b + s - a; };
  return go; }

/* track([[from, to, a, b], ...]): a number that runs from a to b in each stretch and holds between them; from === to is a jump. bend: 'line' or 'soft' */
function track(list, bend = 'line') { if (!list.length) bad('a track needs at least one stretch'); return t => { let q = null; for (const e of list) { if (t >= e[0]) q = e; else break; } if (!q) return list[0][2]; const u = part(q[0], q[1], t); return mix(q[2], q[3], bend === 'soft' ? soft(u) : u); }; }

/* changes([{ from, to, steps: [[from, to, share], ...] }]): which picture of a changing map to show. -> { a, p }: picture a, and how far (0 to 1) the change to picture a + 1 has come, -1 when none is running */
function changes(list, full = 1) { return t => { let a = 0, p = -1; list.forEach((q, k) => { if (t >= q.to) { a = k + 1; p = -1; } else if (t >= q.from) { a = k; p = q.steps ? q.steps.reduce((v, [b, e, s]) => v + s * part(b, e, t), 0) : part(q.from, q.to, t) * full; } }); return { a, p }; }; }

/* members(list, looks): who joins and who leaves, and when. One list of { id, joins, leaves, settles, ... } in seconds, each time may be left out:
     joins: rises a little and takes the joined color; loosens: thin dark cracks open around it; leaves: rises higher, takes its own color and drifts off by `move`; settles: comes back down and turns pale.
   It draws nothing. .at(t) -> [{ id, height, move, color, tint, gap, grow, edge }, ...], ready for 3D Land's lift(id, settings); .names -> a list of names and dates, ready for a scene of Narrative Marks. */
const hex = (c, why) => { const v = typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : Array.isArray(c) && c.length === 3 && c.every(Number.isFinite) ? c : null; return v || bad(`${why} needs a color like '#d9a441'`); };
/* spring(x): 0 to 1 with a small bounce past the end; x is the share of the time that has passed */
const spring = x => { x = clamp(x); return 1 + 2.5 * Math.pow(x - 1, 3) + 1.5 * Math.pow(x - 1, 2); };
const ONE = ['id', 'name', 'at', 'date', 'label', 'joins', 'loosens', 'leaves', 'settles', 'move', 'color', 'joined', 'low', 'high', 'keep'], LOOKS = { low: .018, high: .05, rise: .7, drift: 1.6, settle: 1, joined: '#6a0f16', settled: '#b4c48c', tint: .8, settledTint: .5, size: 44, keep: undefined };
function members(list, looks = {}) {
  if (!Array.isArray(list) || !list.length) bad('members needs a list'); for (const k in looks) if (!(k in LOOKS)) bad(`members has no look called "${k}"; it can have ${Object.keys(LOOKS).join(', ')}`);
  const L = { ...LOOKS, ...looks }, seen = new Set(), pale = hex(L.settled, 'settled'); for (const k of ['low', 'high', 'rise', 'drift', 'settle', 'tint', 'settledTint', 'size']) if (!(L[k] >= 0)) bad(`members needs a number of 0 or more for ${k}`); if (!(L.rise > 0)) bad('members needs rise above 0');
  const M = list.map((q, i) => { const why = `member ${i + 1}${q && q.id !== undefined ? ` ("${q.id}")` : ''}`; if (!q || q.id === undefined) bad(`${why} needs an id`); if (seen.has(q.id)) bad(`${why} is in the list twice`); seen.add(q.id); for (const k in q) if (!ONE.includes(k)) bad(`${why} has an unknown setting "${k}"`);
    let last = -Infinity; for (const k of ['joins', 'loosens', 'leaves', 'settles']) { if (q[k] === undefined) continue; if (!Number.isFinite(q[k])) bad(`${why} needs a number for ${k}`); if (q[k] < last) bad(`${why}: the times must run joins, loosens, leaves, settles`); last = q[k]; } if (last === -Infinity) bad(`${why} needs a second for joins, loosens or leaves`); if (q.settles !== undefined && q.joins === undefined && q.leaves === undefined) bad(`${why} settles but never joins or leaves`);
    for (const k of ['low', 'high', 'keep']) if (q[k] !== undefined && !(q[k] >= 0)) bad(`${why} needs a number of 0 or more for ${k}`);
    for (const k of ['move', 'label']) if (q[k] && !(q[k].length === 2 && q[k].every(Number.isFinite))) bad(`${why} needs ${k} as [right, down]`);
    return { low: L.low, high: L.high, move: [0, 0], ...q, own: hex(q.color || '#d9a441', why), dark: hex(q.joined || L.joined, why) }; });
  const state = (q, t) => { const on = k => q[k] !== undefined, up = on('joins') ? spring((t - q.joins) / L.rise) : 0, crack = on('loosens') ? ease(q.loosens, q.loosens + .7, t) : 0, go = on('leaves') ? spring((t - q.leaves) / L.rise) : 0, down = on('settles') ? ease(q.settles, q.settles + L.settle, t) : 0, left = 1 - down;
    const before = on('joins') || on('loosens'), turned = on('leaves') ? ease(q.leaves, q.leaves + .35, t) : 0, came = Math.max(on('joins') ? ease(q.joins, q.joins + .35, t) : 0, crack, turned), off = (on('leaves') ? ease(q.leaves, q.leaves + L.drift, t) : 0) * left, stand = on('joins') ? q.low * up : .004 * crack;
    const tint = came * mix(L.tint, L.settledTint, down), flash = on('leaves') ? turned * (1 - ease(q.leaves + .4, q.leaves + 1.4, t)) : 0;
    return { id: q.id, height: Math.max((stand + (q.high - (on('joins') ? q.low : on('loosens') ? .004 : 0)) * go) * left, tint > 0 ? .0008 : 0), move: [q.move[0] * off, q.move[1] * off], color: q.own.map((v, i) => mix(before ? mix(q.dark[i], v, turned) : v, pale[i], down)), tint, gap: .9 * Math.max(crack, on('leaves') ? ease(q.leaves, q.leaves + .4, t) : 0) * left, grow: 1 - .02 * crack * left, edge: [.25, .2, .14].map(v => v * (1 + 1.6 * flash) * left) }; };
  const names = []; for (const q of M) { if (!q.name) continue; if (q.at === undefined) bad(`member "${q.id}" has a name, so it needs at: the key of its place`); const e = { text: q.name, at: q.at, on: q.id }, [dx, dy] = q.label || [0, 0];
    if (q.joins !== undefined && !(q.leaves < q.joins + .5)) names.push({ kind: 'name', ...e, size: Math.round(L.size * .72), show: [q.joins + .2, q.joins + .5, ...(q.leaves === undefined ? [] : [q.leaves, q.leaves + .12])] });
    if (q.leaves !== undefined) { const keep = q.keep ?? L.keep; names.push({ kind: 'popout', ...e, ...(q.date ? { sub: q.date } : {}), from: q.leaves, dx, dy, size: L.size, color: '#' + q.own.map(v => Math.round(mix(clamp(v), 1, .4) * 255).toString(16).padStart(2, '0')).join(''), ...(keep === undefined ? {} : { keep }) }); } }
  return { list: M, names, at: t => M.map(q => state(q, t)) };
}

return { version: '0.2.0', create, members, spring, clock, track, changes, show, ease, glide, part };
});
