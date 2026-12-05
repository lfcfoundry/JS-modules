// Copyright (c) 2026 LFC Foundry. MIT License.
// 1.6.1: packBlock's block-size guess for a column table with timestamp columns ({ kind: 'ts' }) or number typed arrays other than Float64Array is worked out from the columns,
// not from 1,024 row objects. The blocks must be cut where the row-object guess cut them: rows per block = max(1024, floor(blockBytes / (JSON length of the first 1,024 rows' values / 1,024 + 1))).
// Also: a timestamp value off its fmt is still refused. Pass/fail only. Run: node modules/lfc-pack/test/sizeguess.cjs
'use strict';
const JF = require('../lfc-pack.js');
(async () => {
  await JF.init(); let bad = 0, n0 = 0;
  const ok = (c, m) => { n0++; if (!c) { bad++; console.log('FAIL', m); } };
  let seed = 3; const r = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const iso = (ms, f) => { const s = new Date(ms).toISOString(); return s.slice(0, 10) + (f & 2 ? ' ' : 'T') + s.slice(11, 19) + (f & 1 ? '' : f & 4 ? s.slice(19, 23) + '000' : s.slice(19, 23)); };
  const forms = [['s', undefined, 1e3, 1], ['ms', undefined, 1, 0], ['us', undefined, 1e-3, 4], ['s', 'YYYY-MM-DD HH:MM:SS', 1e3, 3], ['ms', 'YYYY-MM-DDTHH:MM:SS.fff', 1, 0], ['us', 'YYYY-MM-DD HH:MM:SS.ffffff', 1e-3, 6], ['ms', 'YYYY-MM-DD HH:MM:SS.fff', 1, 2]];
  for (const [unit, fmt, toMs, f] of forms) for (const nanP of [0, 0.1]) {
    const N = 12000, v = new Float64Array(N), i32 = new Int32Array(N), u8 = new Uint8Array(N), f32 = new Float32Array(N), x = new Float64Array(N);
    let t = 1.6e12; for (let i = 0; i < N; i++) { t += Math.floor(r() * 9e5); v[i] = r() < nanP ? NaN : unit === 's' ? Math.floor(t / 1e3) : unit === 'ms' ? t : t * 1e3; i32[i] = (r() * 4e9 - 2e9) | 0; u8[i] = r() * 256; f32[i] = r() * 100 - 50; x[i] = Math.round(r() * 1e5) / 100; }
    const tc = { kind: 'ts', unit, values: v }; if (fmt) tc.fmt = fmt;
    const tbl = { a: i32, t: tc, u: u8, f: f32, x }, bb = 65536;
    const json = JSON.stringify(Array.from({ length: 1024 }, (_, i) => [i32[i], v[i] !== v[i] ? null : iso(unit === 's' ? v[i] * 1e3 : unit === 'ms' ? v[i] : v[i] / 1e3, f), u8[i], f32[i], x[i]])).length;
    const want = Math.max(1024, Math.floor(bb / (json / 1024 + 1)));
    const b = await JF.packBlock(tbl, { blockBytes: bb, share: false }), rows = JF.stats(b).map((s) => s.rows);
    ok(rows[0] === want && rows.slice(0, -1).every((k) => k === want), unit + ' ' + fmt + ' nan ' + nanP + ': rows per block ' + rows.slice(0, 3) + ', want ' + want);
    const back = JF.unpackRows(b); ok(back.length === N && back[5].a === i32[5] && back[7].u === u8[7], 'values back');
  }
  const w = new Float64Array(5000); for (let i = 0; i < 5000; i++) w[i] = 1.7e12 + i * 1000; w[700] += 1; let msg = '';
  try { await JF.packBlock({ t: { kind: 'ts', unit: 'ms', fmt: 'YYYY-MM-DD HH:MM:SS', values: w }, x: new Float64Array(5000) }, {}); } catch (e) { msg = e.message; }
  ok(/value 700 is outside the years 1970 to 9999 or has more precision/.test(msg), 'a value off its fmt after row 256 is refused: ' + msg);
  // 1.6.2: whole seconds ({ unit: 's' }) are kept as seconds; the file must be the one the same times give as milliseconds (which take the old path)
  for (const fmt of ['YYYY-MM-DDTHH:MM:SS', 'YYYY-MM-DD HH:MM:SS', 'YYYY-MM-DDTHH:MM:SS.fff', 'YYYY-MM-DD HH:MM:SS.fff']) for (const kind of ['distinct', 'few', 'nan', 'off']) {
    const N = 9000, s = new Float64Array(N); let t = 1.5e9; for (let i = 0; i < N; i++) { t += kind === 'few' ? 0 : 1 + Math.floor(r() * 500); s[i] = kind === 'few' ? 1.5e9 + (i % 5) : t; }
    if (kind === 'nan') s[4000] = NaN; if (kind === 'off') s[4000] = 253402300800 + 5;
    const a = { kind: 'ts', unit: 's', values: s }, b = { kind: 'ts', unit: 'ms', values: s.map((x) => x * 1000) }; if (fmt) { a.fmt = fmt; b.fmt = fmt; }
    let ea = '', eb = '', fa, fb; try { fa = await JF.packBlock({ t: a, x: new Float64Array(N) }, { share: false }); } catch (e) { ea = e.message; } try { fb = await JF.packBlock({ t: b, x: new Float64Array(N) }, { share: false }); } catch (e) { eb = e.message; }
    ok(ea === eb && (ea || Buffer.compare(Buffer.from(fa), Buffer.from(fb)) === 0), 'seconds as seconds ' + fmt + ' ' + kind + ': ' + (ea || eb || 'bytes differ'));
  }
  // 1.6.3: the faster "most values different?" test for whole seconds: near the half-distinct line and over narrow and wide ranges, a holder in seconds
  // and in milliseconds give the file the same dates as text give (the text takes the old test)
  for (const frac of [0.3, 0.49, 0.5, 0.51, 0.9]) for (const span of [100, 1e5, 1e9]) {
    const N = 9000, dist = Math.floor(N * frac), pool = Array.from({ length: dist }, (_, i) => 1.5e9 + i * Math.max(1, Math.floor(span / dist))), s = new Float64Array(N);
    for (let i = 0; i < N; i++) s[i] = pool[i < dist ? i : Math.floor(r() * dist)];
    const txt = Array.from(s, (x) => new Date(x * 1000).toISOString().slice(0, 19).replace('T', ' ')), fmt = 'YYYY-MM-DD HH:MM:SS';
    const ft = Buffer.from(await JF.packBlock({ t: txt }, { share: false }));
    const fs = Buffer.from(await JF.packBlock({ t: { kind: 'ts', unit: 's', fmt, values: s } }, { share: false })), fm = Buffer.from(await JF.packBlock({ t: { kind: 'ts', unit: 'ms', fmt, values: s.map((x) => x * 1000) } }, { share: false }));
    ok(ft.equals(fs) && ft.equals(fm), 'distinct share ' + frac + ' span ' + span + ': seconds, milliseconds and text give one file');
  }
  console.log(bad ? bad + ' of ' + n0 + ' failed' : 'sizeguess ok (' + n0 + ')'); if (bad) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
