/*! lfc-similar.js: part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root). */
/*!
 * lfc-similar.js: how alike are two values, 0 to 100, for messy names, codes, numbers and text.
 * Version 0.3.1 (API 0)
 *
 * similarity(a, b, { code }) -> { score, why }. How it works and what each number means: README.md
 * Nickname list: "nicknames" by Carlton Northern and others, https://github.com/carltonnorthern/nicknames
 * (Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0), changed: cleaned and repacked.
 * Edit counting: G. Myers 1999 and H. Hyyro 2002 bit-parallel edit distance, written fresh here.
 */
(function (G) { 'use strict';
const NICK = '/*NICK*/';
// words that mean the same, first letters shared or not
const SHORT = 'street st str;avenue ave av;road rd;boulevard blvd;drive dr;lane ln;court ct;place pl;square sq;highway hwy;parkway pkwy;north n;south s;east e;west w;corporation corp;incorporated inc;company co;limited ltd;international intl;national natl;association assn assoc;department dept;university univ;institute inst;brothers bros;manufacturing mfg;technology technologies tech;center ctr centre;mount mt;fort ft;saint st;doctor dr;junior jr;senior sr;apartment apt;suite ste;building bldg;number no;proceedings proc;conference conf;journal j;volume vol;edition ed;version v;professional pro;management mgmt;services svcs;systems sys;american am;first 1st;second 2nd;third 3rd;one 1;two 2;three 3;four 4;five 5;six 6;seven 7;eight 8;nine 9;ten 10;january jan;february feb;march mar;april apr;june jun;july jul;august aug;september sep sept;october oct;november nov;december dec';
// words that say little about who or what a value is
const LIGHT = new Set('the of a an and in on for at to by with inc corp corporation co company ltd limited llc plc incorporated mr mrs ms miss dr prof professor sir jr sr ii iii group %'.split(' '));
// the whole scoring table. Tuned on 25 public sets, checked on 8 unrelated ones
const T = { missing: 2.029, full: 4.5, proof: 2.2, conflict: 1.25, one: 0.101, power: 0.4, light: 0.1, initial: 0.403, nick: 0.828, short: 0.95, start: 0.3, join: 0.97, first: 0.8, lo: 0.36, hi: 0.89, order: 0.01, initials: 4.5 };

let nick = null, shorts = null;
function lists() {
  nick = new Map(); shorts = new Map();
  const add = (m, a, b) => { let s = m.get(a); if (!s) m.set(a, s = new Set()); s.add(b); };
  for (const e of NICK.split(';')) { const i = e.indexOf(':'), a = e.slice(0, i); for (const b of e.slice(i + 1).split(',')) { add(nick, a, b); add(nick, b, a); } }
  for (const g of SHORT.split(';')) { const w = g.split(' '); for (const a of w) for (const b of w) if (a !== b) add(shorts, a, b); }
}

// ---- edits between two words: add, remove, replace, or swap two neighbors ----
const PEQ = new Map(), ASC = new Int32Array(128);
function edits(a, b) { // arrays of character codes; the shorter one must fit 32
  if (a.length > b.length) { const t = a; a = b; b = t; }
  const n = a.length, m = b.length; if (!n) return m; if (n > 32) return slowEdits(a, b);
  let wide = false; for (let i = 0; i < n; i++) { const c = a[i]; if (c < 128) ASC[c] |= 1 << i; else { wide = true; PEQ.set(c, (PEQ.get(c) || 0) | 1 << i); } }
  let vp = -1, vn = 0, d0 = 0, old = 0, d = n; const top = 1 << (n - 1);
  for (let j = 0; j < m; j++) {
    const c = b[j], eq = c < 128 ? ASC[c] : wide ? PEQ.get(c) || 0 : 0, tr = ((~d0 & eq) << 1) & old;
    d0 = (((eq & vp) + vp) ^ vp) | eq | vn | tr;
    let hp = vn | ~(d0 | vp), hn = d0 & vp;
    if (hp & top) d++; if (hn & top) d--;
    hp = hp << 1 | 1; hn <<= 1; vp = hn | ~(d0 | hp); vn = hp & d0; old = eq;
  }
  for (let i = 0; i < n; i++) if (a[i] < 128) ASC[a[i]] = 0; if (wide) PEQ.clear();
  return d;
}
function slowEdits(a, b) {
  let s = 0, n = a.length, m = b.length; while (n > s && m > s && a[n - 1] === b[m - 1]) { n--; m--; } while (s < n && s < m && a[s] === b[s]) s++;
  a = a.slice(s, n); b = b.slice(s, m); n = a.length; m = b.length; if (!n || !m) return n + m; if (n <= 32) return edits(a, b);
  let q = new Int32Array(m + 1), p = new Int32Array(m + 1), c = new Int32Array(m + 1); for (let j = 0; j <= m; j++) p[j] = j;
  for (let i = 1; i <= n; i++) { c[0] = i; for (let j = 1; j <= m; j++) { let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] && q[j - 2] + 1 < v) v = q[j - 2] + 1; c[j] = v; } const t = q; q = p; p = c; c = t; }
  return p[m];
}
const codes = s => { const o = []; for (const c of s) o.push(c.codePointAt(0)); return o; };
const share = (a, b) => { const x = codes(a), y = codes(b), L = Math.max(x.length, y.length); return L ? (L - edits(x, y)) / L : 1; };

// ---- reading a value ----
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const iso = (y, m, d) => { y = +y; m = +m; d = +d; if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null; return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); };
// a date in one of the clear forms, as YYYY-MM-DD. 1/2/2024 is read month first; 25/12/2024 can only be day first
function date(s) { let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ]00:00(?::00(?:\.0+)?)?z?)?$/.exec(s))) return iso(m[1], m[2], m[3]);
  if ((m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(s))) return +m[1] > 12 ? iso(m[4], m[3], m[1]) : iso(m[4], m[1], m[3]);
  if ((m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(s)) && MON[m[1]]) return iso(m[3], MON[m[1]], m[2]);
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})\.?,?[ -](\d{4})$/.exec(s)) && MON[m[2]]) return iso(m[3], MON[m[2]], m[1]);
  return null; }
function number(s) { const m = /^([-+]?)[$\u20ac\u00a3]? ?([-+]?)(\d+|\d{1,3}(?:,\d{3})+)?(\.\d*)?(e[-+]?\d+)?$/.exec(s); if (!m || !m[3] && !(m[4] && m[4].length > 1) || m[1] && m[2]) return null; const v = Number((m[3] || '0').replace(/,/g, '') + (m[4] || '') + (m[5] || '')); return isFinite(v) ? (m[1] === '-' || m[2] === '-' ? -v : v) : null; }
// 2/3 or 1 1/2 or 50% as { v }, only read against a plain number
function part(s) { let m = /^(-?)(?:(\d{1,6}) )?(\d{1,6})\/(\d{1,6})$/.exec(s); if (m && +m[4]) return (m[1] ? -1 : 1) * (+(m[2] || 0) + m[3] / m[4]); m = /^(-?\d+(?:\.\d+)?) ?%$/.exec(s); return m ? +(m[1] / 100).toPrecision(15) : null; }
// a phone number written out: 10 to 15 digits, or 7 as 555-1234
function phone(s) { if (!/^\+?[\d ().\-/]{8,24}$/.test(s) || !/[ ().\-/]/.test(s)) return null; const d = s.replace(/\D/g, ''); return d.length === 7 && /^\d{3}[-. ]\d{4}$/.test(s) ? d : d.length === 11 && d[0] === '1' ? d.slice(1) : d.length >= 10 && d.length <= 15 ? d : null; }
const tidy = s => { s = String(s == null ? '' : s).toLowerCase(); if (/[^\x21-\x7e]/.test(s)) s = s.normalize('NFC').replace(/\s+/g, ' ').trim(); return s; };

// ---- words. Each different word is looked at once and remembered ----
const WORD = /\d+(?:st|nd|rd|th)(?![\p{L}\p{N}])|[\p{L}\p{M}]+(?:\+\+|#)?|(?:(?<=^|\s)-)?\p{N}+(?:[.,]\p{N}+)*|%|\p{Extended_Pictographic}/gu;
let WORDS = new Map(); const VALUES = new Map(); let kept = 0;
function word(t) {
  let w = WORDS.get(t); if (w) return w; if (!nick) lists();
  const num = /^-?\p{N}/u.test(t) && !/[a-z]$/.test(t), c = codes(t), n = c.length; let bits = 0; for (const x of c) bits |= 1 << (x & 31);
  w = { t, num, c, n, bits, v: num ? Number(t) : 0, one: n === 1 && /\p{L}/u.test(t), nick: nick.get(t), short: shorts.get(t), w: 0, r: 0, by: 0 };
  w.w = (w.one ? T.one : Math.pow(num ? n + 1 : Math.min(n, 14), T.power)) * (LIGHT.has(t) ? T.light : 1);
  if (WORDS.size > 50000) WORDS = new Map(); WORDS.set(t, w); return w;
}
function words(s) { // s: tidy text
  let r = VALUES.get(s); if (r) return r; let x = s;
  if (/[^\x20-\x7e]/.test(x)) x = x.normalize('NFKD').replace(/[\u0300-\u036f]+/g, '').normalize('NFC').replace(/\u00df/g, 'ss').replace(/\u00f8/g, 'o').replace(/\u0142/g, 'l').replace(/\u00e6/g, 'ae').replace(/\u0153/g, 'oe').replace(/\u2019/g, "'");
  if (x.includes('&')) x = x.replace(/&/g, ' and '); if (x.includes("'")) x = x.replace(/([a-z])['`](?=[a-z])/g, '$1'); if (x.includes('.')) x = x.replace(/(?<![\p{L}\p{N}])(\p{L})\.(?=\p{L}\.)/gu, '$1');
  r = (x.match(WORD) || []).map(t => { if (/^-?\d/.test(t) && !/[a-z]$/.test(t)) { if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, ''); if (/^-?\d+\.\d*0$/.test(t)) t = t.replace(/\.?0+$/, ''); } return word(t); });
  kept += s.length + 40; if (kept > 2e6) { VALUES.clear(); kept = s.length; } VALUES.set(s, r); return r;
}

// ---- two words, 0 to 1. kind says how they met ----
let kind = '';
const pop = x => { x -= x >>> 1 & 0x55555555; x = (x & 0x33333333) + (x >>> 2 & 0x33333333); return Math.imul(x + (x >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24; };
function pair(a, b) {
  if (a.short && a.short.has(b.t)) { kind = 'short form'; return T.short; }
  if (a.num || b.num) { kind = 'number'; return a.num && b.num && a.v === b.v ? 0.98 : 0; }
  if (a.one || b.one) { kind = 'initial'; return a.one !== b.one && a.c[0] === b.c[0] ? T.initial : 0; }
  if (a.nick && a.nick.has(b.t)) { kind = 'nickname'; return T.nick; }
  const m = Math.min(a.n, b.n), L = Math.max(a.n, b.n); let s = 0; kind = 'letters';
  // the letters each has that the other lacks give a cheap "at least this many edits"
  const least = Math.max(L - m, pop(a.bits & ~b.bits), pop(b.bits & ~a.bits));
  if (1 - least / L > T.lo) { const e = 1 - edits(a.c, b.c) / L, t = Math.min(1, Math.max(0, (e - T.lo) / (T.hi - T.lo))); s = e * t * t * (3 - 2 * t); }
  if (m > 2) { const x = a.n < b.n ? a : b, y = x === a ? b : a; if (y.t.startsWith(x.t)) s = Math.max(s, T.start + (1 - T.start) * m / L * 0.9); }
  return s;
}

// what missing words cost. The first ones count most: once all of the short value is found in the long one, more extra words matter less and less
const gap = (x, m) => T.missing * x / (1 + T.full * x / (m + T.proof));
// How telling each word is in one list: a word most values hold (Airport) counts for little, a word few hold (Pistarini) for all it has.
// Kept beside the normal weight and used only to put matches in order, never for the score
let RARE = null, rank = 0, ids = 0;
function weigh(list, opt) {
  const seen = new Map(), power = opt && opt.power != null ? opt.power : 1.5; let n = 0;
  for (let i = 0; i < list.length; i++) { const s = tidy(list[i]); if (!s) continue; n++; for (const w of words(s)) { const e = seen.get(w.t); if (!e) seen.set(w.t, { d: 1, n }); else if (e.n !== n) { e.d++; e.n = n; } } }
  const top = Math.log(1 + n) || 1; for (const [t, e] of seen) seen.set(t, Math.pow(Math.log(1 + n / e.d) / top, power));
  return { id: ++ids, seen, rare: true };
}
const rw = w => { if (w.by !== RARE.id) { const x = RARE.seen.get(w.t); w.by = RARE.id; w.r = w.w * (x === undefined ? 1 : x); } return w.r; };
function text(A, B, comma) {
  const n = A.length, m = B.length; if (n === m) { let i = 0; while (i < n && A[i] === B[i]) i++; if (i === n) return { score: 99, why: 'format' }; }
  const ua = new Uint8Array(n), ub = new Uint8Array(m), to = new Int32Array(n).fill(-1); let got = 0, all = 0, rg = 0, ra = 0, joined = 0, met = '', cost = 0, left = n;
  const lose = (c, k) => { if (c > cost) { cost = c; met = k; } };
  // words both have
  if (n * m <= 400) { for (let i = 0; i < n; i++) { const a = A[i]; for (let j = 0; j < m; j++) if (!ub[j] && B[j] === a) { ua[i] = ub[j] = 1; to[i] = j; got += a.w; if (RARE) rg += rw(a); left--; break; } } }
  else { const at = new Map(); for (let j = m - 1; j >= 0; j--) { const x = at.get(B[j]); if (x) x.push(j); else at.set(B[j], [j]); } for (let i = 0; i < n; i++) { const x = at.get(A[i]); if (x && x.length) { const j = x.pop(); ua[i] = ub[j] = 1; to[i] = j; got += A[i].w; if (RARE) rg += rw(A[i]); left--; } } }
  all = got; ra = rg;
  let leftB = m - (n - left);
  // two words written as one, and first letters standing for words (nhp, national historic park)
  if (left && leftB) for (let side = 0; side < 2; side++) { const X = side ? B : A, Y = side ? A : B, ux = side ? ub : ua, uy = side ? ua : ub;
    if ((side ? leftB : left) < 2) continue;
    for (let j = 0; j < Y.length; j++) { if (uy[j] || Y[j].num || Y[j].n < 2) continue; const y = Y[j];
      for (let i = 0; i + 1 < X.length; i++) { if (ux[i]) continue; let k = 0, w = 0, v = 0, z = 0;
        if (!ux[i + 1] && X[i].n + X[i + 1].n === y.n && X[i].t + X[i + 1].t === y.t) { k = 2; v = T.join; w = Math.max(y.w, X[i].w + X[i + 1].w); }
        else if (y.n < 7 && i + y.n <= X.length) { while (k < y.n && !ux[i + k] && !X[i + k].num && X[i + k].c[0] === y.c[k]) w += X[i + k++].w; if (k < y.n) k = 0; v = T.first; }
        if (k) { for (let q = 0; q < k; q++) ux[i + q] = 1; uy[j] = 1; if (side) { leftB -= k; left--; to[j] = i; } else { left -= k; leftB--; to[i] = j; } got += v * w; all += w; if (RARE) { for (let q = 0; q < k; q++) z += rw(X[i + q]); z = v === T.join ? Math.max(z, rw(y)) : z; rg += v * z; ra += z; } joined++; lose((1 - v) * w + 1e-6, v === T.join ? 'joined words' : 'short form'); break; } } } }
  // words that are close, best pairs first. Long texts only look near the same place
  if (left && leftB) { const c = [], far = left * leftB > 2500 ? 12 : 1e9; const ia = [], ib = []; for (let i = 0; i < n; i++) if (!ua[i]) ia.push(i); for (let j = 0; j < m; j++) if (!ub[j]) ib.push(j);
    for (let p = 0; p < ia.length; p++) { const q0 = far === 1e9 ? 0 : Math.max(0, Math.round(p * ib.length / ia.length) - far), q1 = far === 1e9 ? ib.length : Math.min(ib.length, q0 + 2 * far); for (let q = q0; q < q1; q++) { const a = A[ia[p]], b = B[ib[q]], s = pair(a, b); if (s > 0) c.push({ g: s * Math.max(a.w, b.w), i: ia[p], j: ib[q], s, k: kind }); } }
    if (c.length > 1) c.sort((x, y) => y.g - x.g || Math.abs(x.i - x.j) - Math.abs(y.i - y.j) || x.i - y.i);
    for (const { i, j, s, k, g } of c) if (!ua[i] && !ub[j]) { const w = Math.max(A[i].w, B[j].w); ua[i] = ub[j] = 1; to[i] = j; got += g; all += w; if (RARE) { const p = rw(A[i]), q = rw(B[j]), z = k === 'short form' ? Math.min(p, q) : Math.max(p, q); rg += s * z; ra += z; } lose((1 - s) * w, k); } }
  let xa = 0, xb = 0, oa = 0, ob = 0, ya = 0, yb = 0; for (let i = 0; i < n; i++) if (!ua[i]) { xa += A[i].w; oa += A[i].one; if (RARE) ya += rw(A[i]); } for (let j = 0; j < m; j++) if (!ub[j]) { xb += B[j].w; ob += B[j].one; if (RARE) yb += rw(B[j]); }
  all += gap(xa + xb, all) + T.conflict * Math.min(xa, xb) + T.initials * Math.min(oa, ob) / 2;
  if (xa || xb) lose(T.missing * (xa + xb), xa && xb ? 'different words' : (oa || ob) && xa + xb < T.one * 1.5 ? 'initial' : 'missing words');
  let r = got / all, last = -1, turned = false; for (let i = 0; i < n; i++) if (to[i] >= 0) { if (to[i] < last) turned = true; last = to[i]; }
  if (RARE) { ra += gap(ya + yb, ra) + T.conflict * Math.min(ya, yb) + T.initials * Math.min(oa, ob) / 2; rank = ra ? 98 * rg / ra * (turned ? 1 - T.order : 1) : 0; }
  if (turned) { if (!cost && comma) { rank = 99; return { score: 99, why: 'format' }; } r *= 1 - T.order; if (!cost) met = 'word order'; }
  return { score: Math.max(0, Math.min(98, Math.round(100 * r))), why: r > 0 ? met : 'different words' };
}

const cap = (v, why) => ({ score: Math.max(0, Math.min(99, Math.floor(100 * v + 1e-9))), why });
function similarity(x, y, opt) {
  let a = tidy(x), b = tidy(y); const code = !!(opt && opt.code);
  if (a === b) return { score: 100, why: 'same' }; if (!a || !b) return { score: 0, why: 'empty' };
  if (a > b) { const t = a; a = b; b = t; } // the same answer both ways round
  const da = a.charCodeAt(0) < 58 || a.length < 24 && /\d/.test(a), db = b.charCodeAt(0) < 58 || b.length < 24 && /\d/.test(b);
  if (da && db) {
    const ia = /^\d+$/.test(a), ib = /^\d+$/.test(b), za = ia && a[0] === '0' && a.length > 1, zb = ib && b[0] === '0' && b.length > 1;
    if (ia && ib && (code || za || zb) && a.replace(/^0+(?=\d)/, '') === b.replace(/^0+(?=\d)/, '')) return { score: 99, why: 'leading zeros' };
    if (!code && !za && !zb) {
      const p = number(a), q = number(b);
      if (p !== null && q !== null) return p === q ? { score: 100, why: 'same' } : p * q < 0 ? { score: 0, why: 'number' } : cap(1 - 5 * Math.abs(p - q) / Math.max(Math.abs(p), Math.abs(q)), 'number');
      const f = q === null ? part(b) : p === null ? part(a) : null, z = p === null ? q : p;
      if (f !== null && z !== null) { const w = p === null ? b : a, k = (/\.(\d+)$/.exec(w) || ['', ''])[1].length; if (f === z) return { score: 100, why: 'same' }; if (k > 1 && Math.abs(f - z) < Math.pow(10, -k)) return { score: 99, why: 'rounded' }; if ((p === null ? a : b).includes('/')) return f * z < 0 ? { score: 0, why: 'number' } : cap(1 - 5 * Math.abs(f - z) / Math.max(Math.abs(f), Math.abs(z)), 'number'); }
      const d = date(a), e = date(b); if (d && e) return d === e ? { score: 100, why: 'same' } : cap(share(d, e), 'date'); if (d || e) return cap(share(d || a, e || b), 'letters');
    }
    const p = phone(a) , q = phone(b); if (p || q) { const u = p || (ia ? a : null), v = q || (ib ? b : null); if (u && v) return u === v ? { score: 100, why: 'same' } : cap(share(u, v), 'letters'); }
    if (ia && ib) return cap(share(a, b), 'letters');
  }
  if (code) return cap(share(a, b), 'letters');
  const A = words(a), B = words(b); if (!A.length || !B.length) return cap(share(a, b), 'letters');
  // one unbroken code such as AB-1234, or one word each: count letters
  const single = (s, W) => !s.includes(' ') && W.some(w => w.num) && W.some(w => !w.num);
  if (single(a, A) && single(b, B)) { let i = 0; if (A.length === B.length) while (i < A.length && A[i] === B[i]) i++; return i && i === A.length ? { score: 99, why: 'format' } : cap(share(a, b), 'letters'); }
  return text(A, B, a.includes(',') || b.includes(','));
}

// similarity plus `rank`, a finer number for putting matches in order with the words of a list weighed by `weigh`
function ranked(x, y, weights, opt) { rank = -1; RARE = weights; let r; try { r = similarity(x, y, opt); } finally { RARE = null; } r.rank = rank < 0 ? r.score : rank; return r; }

// the values of a list that are at least `min` alike, most alike first: [{ index, value, score, why }]
// rare: true (or what `weigh` gave for this list, to reuse it) puts them in order by `rank` instead
function closest(value, list, opt) {
  const min = opt && opt.min != null ? opt.min : 60, limit = opt && opt.limit || 10, out = [], W = opt && opt.rare ? opt.rare === true ? weigh(list) : opt.rare : null;
  for (let i = 0; i < list.length; i++) { const r = W ? ranked(value, list[i], W, opt) : similarity(value, list[i], opt); if (r.score >= min) { const o = { index: i, value: list[i], score: r.score, why: r.why }; if (W) o.rank = r.rank; out.push(o); } }
  return out.sort(W ? (p, q) => q.rank - p.rank || q.score - p.score || p.index - q.index : (p, q) => q.score - p.score || p.index - q.index).slice(0, limit);
}
// all pairs inside a list that are at least `min` alike, most alike first: [{ a, b, score, why }], a and b are places in the list.
// A repeated value is reported once as "same"; its other pairs are listed at its first place only.
// Only pairs that share enough words or letter pieces are scored, so long lists of names or paragraphs stay quick.
// It stops often (every 8 pairs scored, 64 pairs looked at, or 4,000 places of a common word), so `nearSoon` can hand the page back in time
function* walk(list, opt) {
  const min = opt && opt.min != null ? opt.min : 75, limit = opt && opt.limit || 1000, R = opt && opt.rare ? opt.rare === true ? weigh(list) : opt.rare : null, out = [], first = new Map(), V = [];
  for (let i = 0; i < list.length; i++) { const s = tidy(list[i]); if (!s) continue; const f = first.get(s); if (f !== undefined) out.push(R ? { a: f, b: i, score: 100, why: 'same', rank: 100 } : { a: f, b: i, score: 100, why: 'same' }); else { first.set(s, i); V.push({ s, i, W: words(s), all: 0, most: 0, small: false, grams: 0 }); } if (!(i & 255)) yield; }
  const at = new Map(), bits = new Map(), N = V.length, hw = new Float64Array(N), hg = new Int32Array(N), need = 0.3 * min / 100, long = 0.5 * min / 100; let work = 0;
  // only the best `limit` are kept, so a list full of near-copies cannot fill the memory
  const by = (p, q) => (R ? q.rank - p.rank : 0) || q.score - p.score || p.a - q.a || p.b - q.b, room = 2 * limit + 5000, trim = () => { if (out.length > room) { out.sort(by); out.length = limit; } };
  const put = (m, k, i, x) => { const l = m.get(k); if (l) l.push(i, x); else m.set(k, [i, x]); };
  for (let i = 0; i < N; i++) { if (!(i & 7)) yield; const v = V[i], W = v.W, seen = [], keys = new Map(); let heavy = 0;
    for (const w of W) { v.all += w.w; let g = w.w; for (const o of [w.nick, w.short]) if (o) for (const k of o) g = Math.max(g, word(k).w); v.most += g; if (!LIGHT.has(w.t)) heavy++; }
    for (const w of W) if (!heavy || !LIGHT.has(w.t)) { keys.set(w, (keys.get(w) || 0) + w.w); if (w.num && String(w.v) !== w.t) keys.set(word(String(w.v)), w.w); for (const o of [w.nick, w.short]) if (o && W.length < 12) for (const k of o) if (!keys.has(word(k))) keys.set(word(k), w.w); }
    for (const [k, x] of keys) { const l = at.get(k); if (l) for (let q = 0; q < l.length; q += 2) { const j = l[q]; if (!hw[j]) seen.push(j); hw[j] += Math.min(x, l[q + 1]); } if (l && (work += l.length) > 8000) { work = 0; yield; } put(at, k, i, x); }
    if (W.length < 8) { v.small = true; const t = ' ' + v.s + ' ', G = new Set(); for (let q = 0; q + 3 <= t.length; q++) G.add(t.slice(q, q + 3)); v.grams = G.size;
      for (const g of G) { let l = bits.get(g); if (l) for (const j of l) { if (!hg[j]++ && !hw[j]) seen.push(j); } else bits.set(g, l = []); if ((work += l.length) > 4000) { work = 0; yield; } l.push(i); } }
    work = 0;
    for (const j of seen) { if (++work > 63) { work = 0; yield; } const u = V[j], w = hw[j], g = hg[j]; hw[j] = hg[j] = 0; const lo = Math.min(v.all, u.all), hi = Math.max(v.all, u.all), most = Math.min(v.most, u.most); if (most < hi && 100 * most / (most + gap(hi - most, most)) < min - 12) continue;
      if (w < (v.small || u.small ? need : long) * lo && !(g && g >= 0.3 * Math.max(v.grams, u.grams))) continue;
      // the best score still likely: half of the words not shared turn out close, the other half contradict each other
      if (!(v.small && u.small)) { const c = Math.max(0, lo - w) / 2, d = hi - lo, m = w + c; if (100 * (w + 0.9 * c) / (m + gap(d + 2 * c, m) + T.conflict * c) < min - 20) continue; }
      work += 7; const r = R ? ranked(v.s, u.s, R, opt) : similarity(v.s, u.s, opt); if (r.score >= min) { const o = u.i < v.i ? { a: u.i, b: v.i, score: r.score, why: r.why } : { a: v.i, b: u.i, score: r.score, why: r.why }; if (R) o.rank = r.rank; out.push(o); } } trim(); }
  return out.sort(by).slice(0, limit);
}
function near(list, opt) { const g = walk(list, opt); let r; do r = g.next(); while (!r.done); return r.value; }
// the same answer worked out in slices, so a page stays smooth. opt.signal (an AbortSignal) stops it.
// On a page that is in view it works about 14 ms in each picture the browser draws, right after the drawing; elsewhere it rests on a timer after every 8 ms.
// (Timers alone made long lists take a third longer; messages alone kept Firefox from drawing)
async function nearSoon(list, opt) {
  const g = walk(list, opt), sig = opt && opt.signal, ch = typeof document !== 'undefined' && typeof MessageChannel === 'function' && typeof requestAnimationFrame === 'function' ? new MessageChannel() : null; let r, go, slice = 8;
  const rest = k => { if (!ch || document.hidden) { slice = 8; setTimeout(k, 0); return; }
    let late = 0; const on = () => { if (late) { clearTimeout(late); late = 0; slice = 14; go = k; ch.port2.postMessage(0); } }; late = setTimeout(on, 100); requestAnimationFrame(on); };
  if (ch) ch.port1.onmessage = () => go();
  try { for (;;) { const t = Date.now(); do r = g.next(); while (!r.done && Date.now() - t < slice); if (r.done) return r.value; await new Promise(rest); if (sig && sig.aborted) throw new Error('stopped'); } }
  finally { if (ch) ch.port1.close(); }
}
// ---- numbers that belong to one column ----
// Gives back a scorer: 100 is equal, 0 is three usual spreads (standard deviations) apart or more.
// A lopsided column of positive numbers, such as prices, is compared by ratio instead of by difference
function numbers(list) {
  const V = []; for (let i = 0; i < list.length; i++) { const v = typeof list[i] === 'number' ? list[i] : number(tidy(list[i])); if (v !== null && isFinite(v)) V.push(v); }
  const stat = L => { let m = 0, s = 0, k = 0; for (const x of L) m += x; m /= L.length || 1; for (const x of L) s += (x - m) * (x - m); s = Math.sqrt(s / (L.length || 1)); if (s) for (const x of L) k += Math.pow((x - m) / s, 3); return [s, Math.abs(k / (L.length || 1))]; };
  let [spread, lean] = stat(V), ratio = false;
  if (lean > 1 && V.every(x => x > 0)) { const [s, k] = stat(V.map(Math.log)); if (k < lean / 2) { ratio = true; spread = s; } }
  const score = (x, y) => { const a = typeof x === 'number' ? x : number(tidy(x)), b = typeof y === 'number' ? y : number(tidy(y)); if (a === null || b === null || a !== a || b !== b) return { score: 0, why: 'not a number' }; if (a === b) return { score: 100, why: 'same' };
    if (ratio && (a <= 0 || b <= 0) || !spread) return { score: 0, why: 'number' }; return cap(1 - Math.abs(ratio ? Math.log(a / b) : a - b) / spread / 3, 'number'); };
  score.spread = spread; score.ratio = ratio; return score;
}

// ---- whole records ----
// Learns from the rows alone, with no examples, how much each column says about two rows being the same thing
// (I. Fellegi and A. Sunter 1969, estimated by expectation maximization), then gives the odds for any two rows.
// A value few rows share says more than one many rows share. `sure` is true when the columns and the row as a whole both say yes; look at the rest yourself
const WHOLE = 6;
function records(rows, opt) {
  const cols = opt && opt.columns || (Array.isArray(rows[0]) ? rows[0].map((_, i) => i) : Object.keys(rows[0] || {})), codeCols = new Set(opt && opt.codes || []), K = cols.length, n = rows.length, biggest = opt && opt.group || 60;
  const val = [], ids = [], many = []; // per column: different values, each row's value, how many rows hold it
  for (const c of cols) { const at = new Map(), v = [], id = new Int32Array(n), m = []; for (let i = 0; i < n; i++) { const s = tidy(rows[i][c]); if (!s) { id[i] = -1; continue; } let k = at.get(s); if (k === undefined) { at.set(s, k = v.length); v.push(s); m.push(0); } id[i] = k; m[k]++; } val.push(v); ids.push(id); many.push(m); }
  const filled = ids.map(id => { let c = 0; for (const x of id) if (x >= 0) c++; return c || 1; }), memo = cols.map(() => new Map());
  // how alike one cell is: 0 blank, 1 different, 2 a little, 3 close, 4 the same
  const cell = (c, x, y) => { if (x < 0 || y < 0) return 0; if (x === y) return 4; if (x > y) { const t = x; x = y; y = t; } const k = x * val[c].length + y, m = memo[c]; let v = m.get(k); if (v === undefined) { const s = similarity(val[c][x], val[c][y], codeCols.has(cols[c]) ? { code: true } : undefined).score; v = s >= 99 ? 4 : s >= 80 ? 3 : s >= 50 ? 2 : 1; if (m.size > 2e6) m.clear(); m.set(k, v); } return v; };
  // rows worth comparing share a value, or a word few rows have
  const pairs = most => { const out = new Set(), put = g => { for (let x = 1; x < g.length && out.size < most; x++) for (let y = 0; y < x; y++) out.add(g[y] * n + g[x]); };
    for (let c = 0; c < K; c++) { const g = new Map(), id = ids[c]; for (let i = 0; i < n; i++) if (id[i] >= 0 && many[c][id[i]] > 1 && many[c][id[i]] <= biggest) { const l = g.get(id[i]); if (l) l.push(i); else g.set(id[i], [i]); } for (const l of g.values()) put(l);
      const w = new Map(); for (let i = 0; i < n; i++) if (id[i] >= 0) { const W = words(val[c][id[i]]); if (W.length > 1) for (const t of new Set(W)) { if (t.one) continue; const l = w.get(t); if (l) l.push(i); else w.set(t, [i]); } } for (const l of w.values()) if (l.length <= biggest / 3) put(l); }
    return out; };
  // what matching cells usually look like. It keeps half the say, so the learning cannot run off to rows that only share a city
  const START = [0, .05, .05, .1, .8]; let m = cols.map(() => START.slice()), u = cols.map(() => [0, .7, .15, .05, .1]), prior = 1 / Math.max(3, n);
  const P = pairs(opt && opt.most || 2e6), step = Math.max(1, Math.floor(P.size / 30000)), kinds = new Map(); let q = 0;
  const seen = (a, b, by) => { let k = 0; for (let c = 0; c < K; c++) k = k * 5 + cell(c, ids[c][a], ids[c][b]); kinds.set(k, (kinds.get(k) || 0) + by); };
  for (const p of P) if (!(q++ % step)) seen(Math.floor(p / n), p % n, step);
  // all the other pairs, by a sample: they show how often each column agrees by chance
  if (n > 1) { let x = 7; const pick = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296 * n | 0, L = []; for (let i = 0; i < 10000; i++) { let a = pick(), b = pick(); if (a > b) { const t = a; a = b; b = t; } if (a !== b && !P.has(a * n + b)) L.push(a, b); } const by = Math.max(0, n * (n - 1) / 2 - P.size) / (L.length / 2 || 1); if (by) for (let i = 0; i < L.length; i += 2) seen(L[i], L[i + 1], by); }
  const G = [...kinds].map(([k, c]) => { const v = []; for (let i = 0; i < K; i++) { v.unshift(k % 5); k = Math.floor(k / 5); } return [v, c]; }), total = G.reduce((s, g) => s + g[1], 0);
  for (let turn = 0; turn < 60 && total; turn++) { const cm = cols.map(() => [0, .5, .5, .5, .5]), cu = cols.map(() => [0, .5, .5, .5, .5]); let t = 0;
    for (const [v, c] of G) { let l = Math.log(prior / (1 - prior)); for (let i = 0; i < K; i++) if (v[i]) l += Math.log(m[i][v[i]] / u[i][v[i]]); const p = 1 / (1 + Math.exp(-l)); t += p * c; for (let i = 0; i < K; i++) if (v[i]) { cm[i][v[i]] += p * c; cu[i][v[i]] += (1 - p) * c; } }
    prior = Math.min(.99, Math.max(1e-12, t / total)); const share = a => { const s = a[1] + a[2] + a[3] + a[4]; return a.map(x => x / s); }; m = cm.map(a => share(a.map((x, i) => x + t * START[i]))); u = cu.map(share); }
  const base = Math.log(prior / (1 - prior)), gain = m.map((x, i) => x.map((y, k) => k ? Math.log(y / u[i][k]) : 0));
  // the row read as one text, rare words counting more. It speaks up where the columns are filled in differently, as in shop lists
  const row = Array.from({ length: n }, (_, i) => ids.map((id, c) => id[i] < 0 ? '' : val[c][id[i]]).filter(Boolean).join(' ')), W = weigh(row);
  function compare(a, b) { let odds = base, top = 0, why = 'nothing shared', same = true; for (let c = 0; c < K; c++) { const x = ids[c][a], y = ids[c][b], v = cell(c, x, y); if (x !== y) same = false; let g = gain[c][v]; if (v === 4) g += Math.log(u[c][4] * filled[c] / Math.max(many[c][x], many[c][y])); odds += g; if (g > top) { top = g; why = String(cols[c]); } }
    const whole = ranked(row[a], row[b], W).rank, s = Math.min(.99, Math.max(.01, whole / 100)); odds += WHOLE * Math.log(s / (1 - s));
    const score = same ? 100 : Math.min(99, Math.floor(100 / (1 + Math.exp(-odds)))); return { score, sure: same || score >= 99 && whole >= 50, odds, why }; }
  // every pair of rows at least `min` sure, surest first: [{ a, b, score, sure, odds, why }]
  const by = (x, y) => y.odds - x.odds || x.a - y.a || x.b - y.b;
  function matches(o) { const min = o && o.min != null ? o.min : 50, limit = o && o.limit || 10000, out = []; for (const p of P) { const a = Math.floor(p / n), b = p % n, r = compare(a, b); if (r.score >= min) { out.push({ a, b, score: r.score, sure: r.sure, odds: r.odds, why: r.why }); if (out.length > 2 * limit + 5000) { out.sort(by); out.length = limit; } } } return out.sort(by).slice(0, limit); }
  return { compare, matches, looked: P.size };
}

// ---- series over time ----
// Move-split-merge distance (A. Stefan, V. Athitsos and G. Das 2013), kept near the diagonal and stopped once it passes `best`
let ROW = new Float64Array(0), OLD = ROW;
function msm(a, b, width, best) {
  const n = a.length, m = b.length; if (!n || !m) return Infinity; if (ROW.length < m + 1) { ROW = new Float64Array(m + 1); OLD = new Float64Array(m + 1); } let p = OLD, q = ROW; const W = Math.max(width, Math.abs(n - m), 1);
  const x0 = a[0]; let y1 = b[0], s = Math.abs(x0 - y1), hi = Math.min(m - 1, W); p[0] = s;
  for (let j = 1; j <= hi; j++) { const y = b[j]; s += (y1 <= y && y <= x0) || (x0 <= y && y <= y1) ? 1 : 1 + Math.min(Math.abs(y - y1), Math.abs(y - x0)); p[j] = s; y1 = y; }
  if (hi + 1 < m) p[hi + 1] = Infinity;
  for (let i = 1; i < n; i++) { const x = a[i], w = a[i - 1], dw = Math.abs(x - w), lo = Math.max(0, i - W), end = Math.min(m - 1, i + W); let left = Infinity, diag = lo ? p[lo - 1] : Infinity, low = Infinity, z = lo ? b[lo - 1] : 0;
    for (let j = lo; j <= end; j++) { const y = b[j], up = p[j], d = Math.abs(x - y); let v = diag + d, t = up + ((w <= x && x <= y) || (y <= x && x <= w) ? 1 : 1 + (dw < d ? dw : d)); if (t < v) v = t;
      if (j) { const e = Math.abs(y - z); t = left + ((x <= y && y <= z) || (z <= y && y <= x) ? 1 : 1 + (d < e ? d : e)); if (t < v) v = t; } q[j] = left = v; if (v < low) low = v; diag = up; z = y; }
    if (low > best) return Infinity; if (end + 1 < m) q[end + 1] = Infinity; const t = p; p = q; q = t; }
  return p[m - 1];
}
// the shape of a series: its middle taken off, divided by its spread
const shape = v => { const n = v.length, o = new Float64Array(n); let m = 0, s = 0; for (let i = 0; i < n; i++) m += +v[i]; m /= n || 1; for (let i = 0; i < n; i++) { const d = v[i] - m; s += d * d; } s = Math.sqrt(s / (n || 1)) || 1; for (let i = 0; i < n; i++) o[i] = (v[i] - m) / s; return o; };
const wide = (a, b, opt) => Math.ceil((opt && opt.stretch != null ? opt.stretch : .1) * Math.max(a.length, b.length));
const curve = (d, a, b) => d === 0 ? 100 : Math.max(0, Math.min(99, Math.floor(100 * (1 - d / Math.max(a.length, b.length)))));
// two series of numbers, evenly spaced: { score, distance }. as: 'is' compares the values themselves, otherwise only the shape
function series(x, y, opt) { const is = opt && opt.as === 'is', a = is ? Float64Array.from(x) : shape(x), b = is ? Float64Array.from(y) : shape(y), d = msm(a, b, wide(a, b, opt), Infinity); return { score: curve(d, a, b), distance: d }; }
// the series of a list most like one, nearest first: [{ index, score, distance }]
function closestSeries(value, list, opt) {
  const is = opt && opt.as === 'is', f = is ? v => Float64Array.from(v) : shape, a = f(value), limit = opt && opt.limit || 10, out = []; let best = Infinity;
  for (let i = 0; i < list.length; i++) { const b = f(list[i]), d = msm(a, b, wide(a, b, opt), best); if (d > best || d === Infinity) continue; let k = out.length; while (k && out[k - 1].distance > d) k--; out.splice(k, 0, { index: i, score: curve(d, a, b), distance: d }); if (out.length > limit) out.pop(); if (out.length === limit) best = out[limit - 1].distance; }
  return out;
}
const api = { similarity, weigh, ranked, closest, near, nearSoon, numbers, records, series, closestSeries, edits, version: '0.3.1' };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else G.LfcSimilar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
