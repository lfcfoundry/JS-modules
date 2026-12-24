// Copyright (c) 2026 LFC Foundry. MIT License.
// Columns named __proto__, constructor, toString...: the right summary, nothing left behind on Object, and the next save still works. Run: node modules/lfc-pack/test/summary-names.cjs
'use strict';
const L = require('../lfc-pack.js');
(async () => {
  await L.init(); const own = () => Object.getOwnPropertyNames(Object).concat(Object.getOwnPropertyNames(Object.prototype)).length, before = own(), fails = []; let n = 0;
  for (const k of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'plain']) for (const N of [100, 20000]) {
    n++; const c = {}, a = Array.from({ length: N }, (_, i) => i * 1.5); Object.defineProperty(c, k, { value: a, enumerable: true }); c.b = a.map((_, i) => i);
    const f = await L.packColumnsParallel(c, { workers: 0, format: 1 }), s = L.summary(f).cols[0], left = own() - before; if (left) { delete Object.prototype[0]; delete Object[0]; }
    if (s.max !== (N - 1) * 1.5 || s.min !== 0) fails.push(k + ' ' + N + ': summary ' + JSON.stringify(s).slice(0, 80)); if (left) fails.push(k + ' ' + N + ': ' + left + ' things left on Object');
    if (k !== 'valueOf' && L.pyramids(f, 'valueOf') !== null) fails.push(k + ' ' + N + ': pyramids answers for a column that is not there');
    try { L.unpackColumns(await L.packColumnsParallel({ a: [1, 2, 3], t: ['x', 'y', 'z'] }, { workers: 0 })); } catch (e) { fails.push(k + ' ' + N + ': the next save fails: ' + e.message); }
  }
  console.log('summary names: ' + (fails.length ? fails.join('\n') : 'all ' + n + ' tables pass')); if (fails.length) process.exitCode = 1;
})();
