// Lists with awkward values and names, for min/pack.js and min/verify.js: half an emoji, text that looks like numbers or dates, extreme numbers, mixed kinds in one column, an ID beside columns that never change. Copyright (c) 2026 LFC Foundry. MIT License.
// list(seed) gives the same list every time. pack.js uses seeds 1 to 4,000 and verify.js others, so the check runs on lists the build has not seen.
'use strict';
const WORDS = ['', '0', '00012', '12', '12.5', '12.50', '-0', '1e5', 'NaN', 'null', 'true', 'a', 'a', '\u00e9', '\ud83d\ude00', '\ud83d', '\ude00x', '\ufeffx', 'a\u0000b', '"', '""', ',', '\n', '\r\n', '\t', ' x ', 'constructor', '__proto__', 'x'.repeat(300), '\u2028', '2024-01-02', '2024-02-30', '1969-12-31T23:59:59Z', '9007199254740993', '0x10', '-', '.5', '5.', '+5', 'Infinity'];
const NAMES = ['id', 'a', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'a.b', '', '0', '1', ' a', 'A', '\u00e9', 'a"b', 'length', '\ud83d\ude00', 'k', 'name', 'x,y'];
const NUMS = [0, -0, 1, -1, 0.1, 0.2, 0.30000000000000004, 1e21, 1e-7, 5e-324, 1.7976931348623157e308, 9007199254740991, -9007199254740992, 4294967295, 4294967296, 2147483647, -2147483648, 127, 128, 255, 256, 65535, 65536, 12.5, 1 / 3, NaN, Infinity, -Infinity, 1e15];
function list(seed) {
  let s = Math.imul(seed, 0x9e3779b1) >>> 0;
  const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const i = (n) => Math.floor(r() * n), p = (a) => a[i(a.length)], names = [], rows = [];
  for (let nk = 1 + i(6); names.length < nk;) { const k = p(NAMES); if (names.indexOf(k) < 0) names.push(k); }
  const kinds = names.map(() => i(11)), fixed = names.map(() => p(r() < 0.5 ? NUMS : WORDS)), few = names.map(() => [p(NUMS), p(NUMS), p(WORDS)]), n = p([1, 2, 3, 7, 8, 9, 63, 64, 65, 100, 1000, i(2500) + 1]);
  for (let k = 0; k < n; k++) {
    const x = {};
    names.forEach((name, j) => {
      switch (kinds[j]) {
        case 0: x[name] = p(NUMS); break;
        case 1: x[name] = p(WORDS); break;
        case 2: x[name] = k; break;
        case 3: x[name] = r() < 0.5; break;
        case 4: x[name] = p([null, 1, '1', true, undefined]); break;
        case 5: x[name] = Math.round(r() * 1000) / 100; break;
        case 6: x[name] = 'n' + i(1e6); break;
        case 7: x[name] = new Date(Date.UTC(2024, 0, 1 + i(400))).toISOString().slice(0, 10); break;
        case 8: x[name] = p([[1, 2], { a: 1 }, [], 'x', null, [null, 'b']]); break;
        case 9: x[name] = fixed[j]; break;
        default: x[name] = p(few[j]);
      }
      if (seed % 5 === 0 && r() < 0.1) delete x[name];
    });
    rows.push(x);
  }
  return rows;
}
module.exports = { list };
