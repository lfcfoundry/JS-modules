// Copyright (c) 2026 LFC Foundry. MIT License.
globalThis.__QSMALL = 0;   // 1.8.4: this check pins the full-trial layouts of the default road, so small blocks keep it here (by default they take the quick layouts: same rows, other bytes; smallquick.cjs checks those)
// 1.6.4: packBlock's opts._hold hook: called between blocks of a multi-block pack; a returned promise holds the next block until it settles (even when it rejects);
// the file is the same bytes as without the hook. Pass/fail only. Run: node modules/lfc-pack/test/hold.cjs
'use strict';
const JF = require('../lfc-pack.js');
(async () => {
  await JF.init(); let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
  const n = 60000, a = new Float64Array(n), t = { kind: 'ts', unit: 's', values: new Float64Array(n) }; for (let i = 0; i < n; i++) { a[i] = i * 1.5; t.values[i] = 1.6e9 + i * 7; }
  const o = { share: false, blockBytes: 65536 }, plain = Buffer.from(await JF.packBlock({ a, t }, o));
  let calls = 0, held = 0, open = 0; const log = [];
  const withHold = Buffer.from(await JF.packBlock({ a, t }, Object.assign({}, o, { _hold: () => { calls++; if (calls % 2) return null; held++; open++; log.push('hold'); return new Promise((r, j) => setTimeout(() => { open--; log.push('free'); (held % 3 ? r : j)(new Error('x')); }, 5)); } })));
  ok(plain.equals(withHold), 'same bytes with the hook');
  ok(calls >= 2 && calls === JF.stats(plain).length - 1, 'called between blocks: ' + calls + ' calls for ' + JF.stats(plain).length + ' blocks');
  ok(open === 0, 'every hold settled before the pack finished');
  ok(Buffer.from(await JF.packBlock({ a, t }, Object.assign({}, o, { _hold: 5 }))).equals(plain), 'a non-function _hold is ignored');
  console.log(bad ? bad + ' failed' : 'hold ok (' + calls + ' calls, ' + held + ' holds)'); if (bad) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
