// Copyright (c) 2026 LFC Foundry. MIT License.
globalThis.__QSMALL = 0;   // 1.8.4: this check pins the full-trial layouts of the default road, so small blocks keep it here (by default they take the quick layouts: same rows, other bytes; smallquick.cjs checks those)
// numberTrial: false (since 1.4.0): packBlock (typed and plain columns, text), packStream and packRows give the bytes of a build with the M try off (__NOM),
// the default keeps the M try, and every file reads back exactly
'use strict';
const cp = require('child_process'), path = require('path');
const NOM = process.argv[2] === 'nom'; if (NOM) globalThis.__NOM = true;
const J = require('../lfc-pack.js');
async function hashes(o) {
  const crypto = require('crypto'), h = (b) => crypto.createHash('sha256').update(Buffer.from(b)).digest('hex').slice(0, 16), out = [], back = [];
  const n = 20000, ty = { id: new Float64Array(n), price: new Float64Array(n), qty: new Float64Array(n), when: new Float64Array(n) }, pl = {};
  let seed = 5; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;   // fixed pseudo-random, skewed columns: the M try wins on them
  for (let i = 0; i < n; i++) { ty.id[i] = Math.floor(265 * rnd() ** 3); ty.price[i] = Math.round((rnd() ** 2 * 60 + 2.5) * 10) / 10; ty.qty[i] = Math.round(rnd() * rnd() * 9000) / 100; ty.when[i] = 1700000000 + i * 13 + Math.floor(rnd() * 40); }
  for (const k in ty) pl[k] = Array.from(ty[k]);
  const rows = []; for (let i = 0; i < n; i++) rows.push({ id: pl.id[i], price: pl.price[i], qty: pl.qty[i], when: pl.when[i], s: 'k' + (i % 9) });
  const nd = Buffer.from(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const a = await J.packBlock(ty, o), b = await J.packBlock(pl, o), c = await J.packBlock(nd, Object.assign({ blockBytes: 4194304 }, o));
  const st = J.packStream(Object.assign({ blockBytes: 1048576, share: false }, o)), parts = []; for (let p = 0; p < nd.length; p += 100000) parts.push(...st.push(nd.subarray(p, p + 100000))); parts.push(...st.finish());
  const d = Buffer.concat(parts.map((x) => Buffer.from(x))), e = J.packRows(rows, Object.assign({ format: 1 }, o));
  for (const x of [a, b, c, d, e]) out.push(h(x));
  back.push(JSON.stringify(J.unpackRows(c)) === JSON.stringify(rows), JSON.stringify(J.unpackRows(d)) === JSON.stringify(rows), JSON.stringify(J.unpackRows(e)) === JSON.stringify(rows));
  return { out, back };
}
(async () => {
  await J.init();
  if (NOM) { console.log(JSON.stringify((await hashes({})).out)); process.exit(0); }
  let bad = 0, n = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
  const off = await hashes({ numberTrial: false }), on = await hashes({}), nom = JSON.parse(cp.execFileSync(process.execPath, [path.join(__dirname, 'numbertrial.cjs'), 'nom'], { encoding: 'utf8' }));
  ['packBlock typed', 'packBlock plain', 'packBlock text', 'packStream', 'packRows'].forEach((nm, i) => { ok(off.out[i] === nom[i], nm + ': numberTrial false gives the bytes of the M try off'); ok(on.out[i] !== off.out[i], nm + ': the default still tries M'); });
  off.back.concat(on.back).forEach((x, i) => ok(x, 'reads back exactly ' + i));
  { // 1.4.0: a V frame whose parts differ along its length (1.3.2's screen judged it from its start and middle and kept a bigger M): the trial never makes the file bigger here
    const n = 20000, ty = { price: new Float64Array(n), qty: new Float64Array(n), dist: new Float64Array(n) }; let r = 12345; const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < n; i++) { ty.price[i] = Math.round(5 + Math.floor(rnd() * rnd() * 200) * 0.7 * 100) / 100; ty.qty[i] = Math.floor(-Math.log(rnd() + 1e-9) * 2); ty.dist[i] = Math.round(-Math.log(rnd() + 1e-9) * 300) / 100; }
    const a = await J.packBlock(ty), b = await J.packBlock(ty, { numberTrial: false });
    ok(a.length <= b.length, 'mixed-part V frames: with the trial ' + a.length + ' bytes, without ' + b.length);
  }
  console.log(bad ? 'numberTrial: ' + bad + ' bad of ' + n : 'numberTrial ok, ' + n + ' checks'); process.exit(bad ? 1 : 0);
})();
