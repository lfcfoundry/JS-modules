/* narrative-camera 0.1.0 - the camera and the clock of an animated map story. One file, no dependencies.
 * Version 0.1.0 (API 0)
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

return { version: '0.1.0', create, clock, track, changes, show, ease, glide, part };
});
