/*! lfc-similar.js: part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root). */
/*!
 * lfc-similar.js: how alike are two values, 0 to 100, for messy names, codes, numbers and text.
 * Version 0.2.0 (API 0)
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
  w = { t, num, c, n, bits, v: num ? Number(t) : 0, one: n === 1 && /\p{L}/u.test(t), nick: nick.get(t), short: shorts.get(t), w: 0 };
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
function text(A, B, comma) {
  const n = A.length, m = B.length; if (n === m) { let i = 0; while (i < n && A[i] === B[i]) i++; if (i === n) return { score: 99, why: 'format' }; }
  const ua = new Uint8Array(n), ub = new Uint8Array(m), to = new Int32Array(n).fill(-1); let got = 0, all = 0, joined = 0, met = '', cost = 0, left = n;
  const lose = (c, k) => { if (c > cost) { cost = c; met = k; } };
  // words both have
  if (n * m <= 400) { for (let i = 0; i < n; i++) { const a = A[i]; for (let j = 0; j < m; j++) if (!ub[j] && B[j] === a) { ua[i] = ub[j] = 1; to[i] = j; got += a.w; all += a.w; left--; break; } } }
  else { const at = new Map(); for (let j = m - 1; j >= 0; j--) { const x = at.get(B[j]); if (x) x.push(j); else at.set(B[j], [j]); } for (let i = 0; i < n; i++) { const x = at.get(A[i]); if (x && x.length) { const j = x.pop(); ua[i] = ub[j] = 1; to[i] = j; got += A[i].w; all += A[i].w; left--; } } }
  let leftB = m - (n - left);
  // two words written as one, and first letters standing for words (nhp, national historic park)
  if (left && leftB) for (let side = 0; side < 2; side++) { const X = side ? B : A, Y = side ? A : B, ux = side ? ub : ua, uy = side ? ua : ub;
    if ((side ? leftB : left) < 2) continue;
    for (let j = 0; j < Y.length; j++) { if (uy[j] || Y[j].num || Y[j].n < 2) continue; const y = Y[j];
      for (let i = 0; i + 1 < X.length; i++) { if (ux[i]) continue; let k = 0, w = 0, v = 0;
        if (!ux[i + 1] && X[i].n + X[i + 1].n === y.n && X[i].t + X[i + 1].t === y.t) { k = 2; v = T.join; w = Math.max(y.w, X[i].w + X[i + 1].w); }
        else if (y.n < 7 && i + y.n <= X.length) { while (k < y.n && !ux[i + k] && !X[i + k].num && X[i + k].c[0] === y.c[k]) w += X[i + k++].w; if (k < y.n) k = 0; v = T.first; }
        if (k) { for (let q = 0; q < k; q++) ux[i + q] = 1; uy[j] = 1; if (side) { leftB -= k; left--; to[j] = i; } else { left -= k; leftB--; to[i] = j; } got += v * w; all += w; joined++; lose((1 - v) * w + 1e-6, v === T.join ? 'joined words' : 'short form'); break; } } } }
  // words that are close, best pairs first. Long texts only look near the same place
  if (left && leftB) { const c = [], far = left * leftB > 2500 ? 12 : 1e9; const ia = [], ib = []; for (let i = 0; i < n; i++) if (!ua[i]) ia.push(i); for (let j = 0; j < m; j++) if (!ub[j]) ib.push(j);
    for (let p = 0; p < ia.length; p++) { const q0 = far === 1e9 ? 0 : Math.max(0, Math.round(p * ib.length / ia.length) - far), q1 = far === 1e9 ? ib.length : Math.min(ib.length, q0 + 2 * far); for (let q = q0; q < q1; q++) { const a = A[ia[p]], b = B[ib[q]], s = pair(a, b); if (s > 0) c.push({ g: s * Math.max(a.w, b.w), i: ia[p], j: ib[q], s, k: kind }); } }
    if (c.length > 1) c.sort((x, y) => y.g - x.g || Math.abs(x.i - x.j) - Math.abs(y.i - y.j) || x.i - y.i);
    for (const { i, j, s, k, g } of c) if (!ua[i] && !ub[j]) { const w = Math.max(A[i].w, B[j].w); ua[i] = ub[j] = 1; to[i] = j; got += g; all += w; lose((1 - s) * w, k); } }
  let xa = 0, xb = 0, oa = 0, ob = 0; for (let i = 0; i < n; i++) if (!ua[i]) { xa += A[i].w; oa += A[i].one; } for (let j = 0; j < m; j++) if (!ub[j]) { xb += B[j].w; ob += B[j].one; }
  all += gap(xa + xb, all) + T.conflict * Math.min(xa, xb) + T.initials * Math.min(oa, ob) / 2;
  if (xa || xb) lose(T.missing * (xa + xb), xa && xb ? 'different words' : (oa || ob) && xa + xb < T.one * 1.5 ? 'initial' : 'missing words');
  let r = got / all, last = -1, turned = false; for (let i = 0; i < n; i++) if (to[i] >= 0) { if (to[i] < last) turned = true; last = to[i]; }
  if (turned) { if (!cost && comma) return { score: 99, why: 'format' }; r *= 1 - T.order; if (!cost) met = 'word order'; }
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

// the values of a list that are at least `min` alike, most alike first: [{ index, value, score, why }]
function closest(value, list, opt) {
  const min = opt && opt.min != null ? opt.min : 60, limit = opt && opt.limit || 10, out = [];
  for (let i = 0; i < list.length; i++) { const r = similarity(value, list[i], opt); if (r.score >= min) out.push({ index: i, value: list[i], score: r.score, why: r.why }); }
  return out.sort((p, q) => q.score - p.score || p.index - q.index).slice(0, limit);
}
// all pairs inside a list that are at least `min` alike, most alike first: [{ a, b, score, why }], a and b are places in the list.
// A repeated value is reported once as "same"; its other pairs are listed at its first place only.
// Only pairs that share enough words or letter pieces are scored, so long lists of names or paragraphs stay quick
function* walk(list, opt) {
  const min = opt && opt.min != null ? opt.min : 75, limit = opt && opt.limit || 1000, out = [], first = new Map(), V = [];
  for (let i = 0; i < list.length; i++) { const s = tidy(list[i]); if (!s) continue; const f = first.get(s); if (f !== undefined) out.push({ a: f, b: i, score: 100, why: 'same' }); else { first.set(s, i); V.push({ s, i, W: words(s), all: 0, most: 0, small: false, grams: 0 }); } if (!(i & 255)) yield; }
  const at = new Map(), bits = new Map(), N = V.length, hw = new Float64Array(N), hg = new Int32Array(N), need = 0.3 * min / 100, long = 0.5 * min / 100;
  const put = (m, k, i, x) => { const l = m.get(k); if (l) l.push(i, x); else m.set(k, [i, x]); };
  for (let i = 0; i < N; i++) { if (!(i & 7)) yield; const v = V[i], W = v.W, seen = [], keys = new Map(); let heavy = 0;
    for (const w of W) { v.all += w.w; let g = w.w; for (const o of [w.nick, w.short]) if (o) for (const k of o) g = Math.max(g, word(k).w); v.most += g; if (!LIGHT.has(w.t)) heavy++; }
    for (const w of W) if (!heavy || !LIGHT.has(w.t)) { keys.set(w, (keys.get(w) || 0) + w.w); if (w.num && String(w.v) !== w.t) keys.set(word(String(w.v)), w.w); for (const o of [w.nick, w.short]) if (o && W.length < 12) for (const k of o) if (!keys.has(word(k))) keys.set(word(k), w.w); }
    for (const [k, x] of keys) { const l = at.get(k); if (l) for (let q = 0; q < l.length; q += 2) { const j = l[q]; if (!hw[j]) seen.push(j); hw[j] += Math.min(x, l[q + 1]); } put(at, k, i, x); }
    if (W.length < 8) { v.small = true; const t = ' ' + v.s + ' ', G = new Set(); for (let q = 0; q + 3 <= t.length; q++) G.add(t.slice(q, q + 3)); v.grams = G.size;
      for (const g of G) { let l = bits.get(g); if (l) for (const j of l) { if (!hg[j]++ && !hw[j]) seen.push(j); } else bits.set(g, l = []); l.push(i); } }
    for (const j of seen) { const u = V[j], w = hw[j], g = hg[j]; hw[j] = hg[j] = 0; const lo = Math.min(v.all, u.all), hi = Math.max(v.all, u.all), most = Math.min(v.most, u.most); if (most < hi && 100 * most / (most + gap(hi - most, most)) < min - 12) continue;
      if (w < (v.small || u.small ? need : long) * lo && !(g && g >= 0.3 * Math.max(v.grams, u.grams))) continue;
      // the best score still likely: half of the words not shared turn out close, the other half contradict each other
      if (!(v.small && u.small)) { const c = Math.max(0, lo - w) / 2, d = hi - lo, m = w + c; if (100 * (w + 0.9 * c) / (m + gap(d + 2 * c, m) + T.conflict * c) < min - 20) continue; }
      const r = similarity(v.s, u.s, opt); if (r.score >= min) out.push(u.i < v.i ? { a: u.i, b: v.i, score: r.score, why: r.why } : { a: v.i, b: u.i, score: r.score, why: r.why }); } }
  return out.sort((p, q) => q.score - p.score || p.a - q.a || p.b - q.b).slice(0, limit);
}
function near(list, opt) { const g = walk(list, opt); let r; do r = g.next(); while (!r.done); return r.value; }
// the same answer worked out in slices of about 6 ms, so a page stays smooth. opt.signal (an AbortSignal) stops it
async function nearSoon(list, opt) {
  const g = walk(list, opt), sig = opt && opt.signal; let r;
  for (;;) { const t = Date.now(); do r = g.next(); while (!r.done && Date.now() - t < 6); if (r.done) return r.value; await new Promise(k => setTimeout(k, 0)); if (sig && sig.aborted) throw new Error('stopped'); }
}
const api = { similarity, closest, near, nearSoon, edits, version: '0.2.0' };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else G.LfcSimilar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
