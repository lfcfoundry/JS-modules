// Copyright (c) 2026 LFC Foundry. MIT License.
// Since 2.0.3 a Save that looks for templates turns a text column given as bytes into strings in one go. The strings must be the ones a decoder call for each value gives:
// plain and accented text, emoji, byte order marks, damaged bytes, gaps, overlaps, values out of order, places inside a character.
'use strict';
const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '../src/v2/core.js'), 'utf8');
const a = src.indexOf('  function bcStrings(c) {'), b = src.indexOf('\n', src.indexOf('  var tdOne = ', a)); if (a < 0 || b < 0) throw new Error('bcStrings not found');
let calls = 0; const real = new TextDecoder('utf-8', { ignoreBOM: true }), td = { decode: (x) => { calls++; return real.decode(x); } };
const bcStrings = new Function('td', src.slice(a, b) + '\nreturn bcStrings;')(td), te = new TextEncoder();
let seed = 7; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 4294967296 * n); };
const W = { plain: ['', 'a', 'north harbor', '12.50', 'x'.repeat(40)], accents: ['', 'Zoë', 'a', '東京 tower', 'sun🌞', '\uFEFFmark', 'e\u0301', '\u0000'] };
let tried = 0, wrong = 0, oneGo = 0;
for (let t = 0; t < 4000; t++) {
  const w = W[rnd(2) ? 'plain' : 'accents'], n = rnd(5) ? 17 + rnd(60) : rnd(20), gap = rnd(3) === 0, B = [], S = [], E = [];
  for (let i = 0; i < n; i++) { if (gap && rnd(3) === 0) B.push(...te.encode(w[rnd(w.length)])); S.push(B.length); B.push(...te.encode(w[rnd(w.length)])); E.push(B.length); }
  const kind = rnd(6); if (B.length && kind === 0) for (let k = 1 + rnd(3); k--;) B[rnd(B.length)] = 128 + rnd(128);   // damaged bytes
  if (n && kind === 1) { const i = rnd(n); if (E[i] > S[i]) S[i] += 1; }   // a place that may fall inside a character
  if (n > 1 && kind === 2) { const i = rnd(n), j = rnd(n), s = S[i], e = E[i]; S[i] = S[j]; E[i] = E[j]; S[j] = s; E[j] = e; }   // out of order
  if (n && kind === 3) { const i = rnd(n); E[i] = Math.min(B.length, E[i] + 1); }   // overlap
  const c = { bytes: Uint8Array.from(B), start: Uint32Array.from(S), end: Uint32Array.from(E) }; calls = 0; const got = bcStrings(c); if (n && !calls) oneGo++;
  tried++; if (got.length !== n || got.some((v, i) => v !== real.decode(c.bytes.subarray(S[i], E[i])))) { wrong++; if (wrong < 4) console.log('FAIL table ' + t + ', kind ' + kind); }
}
console.log('words in one go: ' + (tried - wrong) + ' of ' + tried + ' tables right, ' + oneGo + ' decoded in one go'); if (wrong || oneGo < 1000) process.exit(1);
