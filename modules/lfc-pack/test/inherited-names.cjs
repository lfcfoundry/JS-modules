// Columns and keys named like the names every JavaScript object inherits (constructor, toString, valueOf, __proto__, hasOwnProperty) must come back like any others.
// Every call is made twice, with those names and with harmless ones of the same length; apart from the names, the two answers must be equal.
// Run: node modules/lfc-pack/test/inherited-names.cjs [path of lfc-pack.js]
// Copyright (c) 2026 LFC Foundry. MIT License.
'use strict';
const L = require(process.argv[2] ? require('path').resolve(process.argv[2]) : '../lfc-pack.js');
const BAD = ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty'], OK = ['kkonstructo', 'xxString', 'xxlueOf', 'xxroto___', 'xxsOwnProperty'];
const put = (o, k, v) => (Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }), o);
// an answer as text: own keys in order (columns by name), typed arrays as lists; then the harmless names are turned into the inherited ones
function text(x, seen) {
  seen = seen || 0; if (seen > 12) return '...';
  if (x === undefined) return 'undefined'; if (x === null || typeof x === 'boolean') return String(x); if (typeof x === 'number') return Object.is(x, -0) ? '-0' : String(x);
  if (typeof x === 'string') return JSON.stringify(x); if (typeof x === 'bigint') return x + 'n'; if (typeof x === 'function') return 'function';
  if (x instanceof Error) return 'refused: ' + x.message; if (x instanceof Date) return 'date ' + +x;
  if (Array.isArray(x) || ArrayBuffer.isView(x)) return '[' + Array.from(x, v => text(v, seen + 1)).join() + ']';
  if (x instanceof Map) return 'map' + text([...x], seen + 1); if (x instanceof Set) return 'set' + text([...x], seen + 1);
  return '{' + Object.keys(x).map(k => JSON.stringify(k) + ':' + text(x[k], seen + 1)).join() + '}';
}
const norm = s => OK.reduce((t, k, i) => t.split(k).join(BAD[i]), s);
function table(N, n, kind) {   // rows; kind: flat, gaps (some rows lack keys), nested
  const rows = [];
  for (let i = 0; i < n; i++) { const o = { id: i };
    N.forEach((k, j) => { if (kind === 'gaps' && (i + j) % 3 === 0) return; put(o, k, j === 1 ? i * 0.5 + j : j === 2 ? i % 7 : j === 3 && kind === 'gaps' ? (i % 2 ? i : 'v' + i) : 'word' + (i * (j + 3)) % 11); });
    if (kind === 'nested') o.deep = N.reduce((d, k, j) => put(d, k, j === 0 ? { a: i } : [i, 'q' + i % 5]), {});
    rows.push(o); }
  return rows;
}
const colsOf = rows => { const c = {}; Object.keys(rows[0]).forEach(k => { const v = rows.map(r => r[k]); put(c, k, typeof v[0] === 'number' ? Float64Array.from(v) : v); }); return c; };
const byPlace = ks => ks.slice().sort((a, b) => (BAD.indexOf(a) + OK.indexOf(a)) - (BAD.indexOf(b) + OK.indexOf(b)));   // a nested block may list its columns in another order
const colset = blocks => (Array.isArray(blocks) ? blocks : [blocks]).map(b => b && b.keys && b.cols ? { n: b.n, keys: byPlace(b.keys), cols: byPlace(b.keys).map(k => [k, Object.prototype.hasOwnProperty.call(b.cols, k), b.cols[k], b.present && Object.prototype.hasOwnProperty.call(b.present, k) ? b.present[k] : null]) } : b);
let bad = 0, cases = 0; const fails = [];
async function both(name, make) {   // make(names) -> answer
  const got = []; for (const N of [BAD, OK]) { try { got.push(norm(text(await make(N)))); } catch (e) { got.push(norm('refused: ' + (e && e.message))); } }
  if (got.some(g => /^refused.* is raw/.test(g))) return;   // a tiny table is kept as text unless a key is named __proto__; block columns are not for text
  cases++; if (got[0] !== got[1]) { bad++; let i = 0; while (got[0][i] === got[1][i]) i++; fails.push(name + '\n    inherited names: ' + got[0].slice(Math.max(0, i - 60), i + 90) + '\n    harmless names:  ' + got[1].slice(Math.max(0, i - 60), i + 90)); }
  else if (/^refused/.test(got[0]) && process.env.SHOW) console.log('  both refused: ' + name + ': ' + got[0].slice(0, 110));
}
(async () => {
  await L.init();
  const writers = {
    'packRows': (r, N) => L.packRows(r), 'packRows quick': r => L.packRows(r, { tier: 'quick' }), 'packRows format 1': r => L.packRows(r, { format: 1 }), 'packRows small blocks': r => L.packRows(r, { format: 1, blockBytes: 4096 }),
    'packRowsParallel': r => L.packRowsParallel(r, { workers: -1 }), 'pack text': r => L.pack(r.map(x => JSON.stringify(x)).join('\n') + '\n'), 'pack text format 1': r => L.pack(r.map(x => JSON.stringify(x)).join('\n') + '\n', { format: 1 }), 'pack exact': r => L.pack(r.map(x => JSON.stringify(x)).join('\n') + '\n', { exact: true, format: 1 }),
    'sorted': (r, N) => L.packRows(r, { format: 1, sortBy: N[2] }), 'columns': r => L.packColumnsParallel(colsOf(r), { workers: -1 }), 'columns format 1': r => L.packColumnsParallel(colsOf(r), { workers: -1, format: 1 }), 'columns kept order': (r, N) => L.packColumnsParallel(colsOf(r), { workers: -1, format: 1, sortBy: N[2], keepOrder: true }), 'columns views': (r, N) => L.packColumnsParallel(colsOf(r), { workers: -1, format: 1, views: true }),
    'format 3 columns': r => L.tables.pack(colsOf(r)), 'format 3 quick open': r => L.tables.pack(colsOf(r), { quickOpen: true })
  };
  const readers = {
    'unpack': b => L.unpack(b), 'unpackRows': b => L.unpackRows(b), 'unpackRows range': b => L.unpackRows(b, { from: 3, count: 5 }), 'unpackRows keys': (b, N) => L.unpackRows(b, { keys: [N[3], 'id', N[0]] }), 'unpack keys': (b, N) => L.unpack(b, { keys: [N[0], N[3]] }), 'unpack one harmless key': b => L.unpack(b, { keys: ['id'] }),
    'unpackText': b => new TextDecoder().decode(L.unpackText(b)), 'lazy rows': b => L.unpack(b, { rows: 'lazy' }).map(r => JSON.stringify(r)), 'lazy columns': b => L.unpack(b, { rows: 'lazycols' }).map(r => JSON.stringify(r)),
    'equals': (b, N) => L.unpack(b, { equals: { key: N[0], value: 'word3' } }), 'equals with keys': (b, N) => L.unpack(b, { equals: { key: N[3], value: 'word3' }, keys: ['id', N[1]] }), 'equals cached': (b, N) => [L.unpack(b, { equals: { key: N[0], value: 'word1' }, cache: true }), L.unpack(b, { equals: { key: N[0], value: 'word1' }, cache: true })], 'equals places': (b, N) => L.unpack(b, { equals: { key: N[4], value: 'word3' }, positions: true }),
    'range': (b, N) => L.unpack(b, { range: { key: N[2], min: 2, max: 4 } }), 'range with keys': (b, N) => L.unpack(b, { range: { key: N[1], min: 2, max: 9 }, keys: [N[3]] }),
    'unpackColumns': b => colset(L.unpackColumns(b)), 'unpackColumns keys': (b, N) => colset(L.unpackColumns(b, { keys: [N[0], N[3]] })), 'unpackColumns harmless key': b => colset(L.unpackColumns(b, { keys: ['id'] })), 'unpackColumns NaN': b => colset(L.unpackColumns(b, { nulls: 'NaN' })),
    'unpackColumnsParallel': b => L.unpackColumnsParallel(b, { workers: -1 }), 'unpackColumnsParallel keys': async (b, N) => { const c = await L.unpackColumnsParallel(b, { workers: -1, keys: [N[0], N[3], N[1]] }); return byPlace(Object.keys(c)).map(k => [k, c[k]]); }, 'unpackColumnsParallel harmless key': b => L.unpackColumnsParallel(b, { workers: -1, keys: ['id'] }), 'unpackColumnsParallel NaN': b => L.unpackColumnsParallel(b, { workers: -1, nulls: 'NaN' }), 'unpackColumnsParallel into': (b, N) => L.unpackColumnsParallel(b, { workers: -1, into: {} }),
    'unpackRowsParallel': b => L.unpackRowsParallel(b, { workers: -1 }), 'aggregate': (b, N) => L.aggregate(b, { key: N[1] }), 'aggregate by': (b, N) => L.aggregate(b, { key: N[1], by: N[0] }), 'aggregate by harmless': (b, N) => L.aggregate(b, { key: 'id', by: N[3] }),
    'summary': b => L.summary(b), 'views': b => L.views(b), // stats() is left out: a key named __proto__ is always kept in a nested block, and those carry no facts
    'open rows': async b => { const R = await L.open(b), o = []; for (let i = 0; i < R.blocks.length; i++) o.push(await R.rows(i)); return o; }, 'open rows keys': async (b, N) => { const R = await L.open(b), o = []; for (let i = 0; i < R.blocks.length; i++) o.push(await R.rows(i, { keys: [N[0], N[3]] })); return o; },
    'open columns': async b => { const R = await L.open(b), o = []; for (let i = 0; i < R.blocks.length; i++) o.push(colset(await R.columns(i))); return o; }, 'open columns keys': async (b, N) => { const R = await L.open(b), o = []; for (let i = 0; i < R.blocks.length; i++) o.push(colset(await R.columns(i, { keys: [N[3], N[0]] }))); return o; },
    'open equals': async (b, N) => { const R = await L.open(b), o = []; for await (const x of R.equals({ key: N[0], value: 'word3' })) o.push(x); return o; },
    'format 3 read': (b, N) => N.map(k => L.tables.read(b, k)), 'format 3 readAll': b => L.tables.readAll(b), 'format 3 rows': (b, N) => N.map(k => L.tables.readRows(b, k, 2, 9))
  };
  for (const [kind, n] of [['flat', 60], ['flat', 3], ['flat', 1500], ['gaps', 60], ['nested', 40]]) for (const w in writers) {
    if (/columns|format 3/.test(w) && kind !== 'flat') continue;
    const files = new Map(); for (const N of [BAD, OK]) { try { files.set(N, await writers[w](table(N, n, kind), N)); } catch (e) { files.set(N, e); } }
    const errs = [BAD, OK].map(N => files.get(N) instanceof Error); if (errs[0] !== errs[1]) { bad++; fails.push(kind + ' ' + n + ', ' + w + ': cannot be written: ' + (errs[0] ? files.get(BAD) : files.get(OK)).message); continue; } if (errs[0]) { if (process.env.SHOW) console.log('  not written either way: ' + kind + ' ' + w + ': ' + files.get(BAD).message); continue; }
    const want = norm(text(table(OK, n, kind)));
    if (w !== 'sorted' && w !== 'columns kept order') await both(kind + ' ' + n + ', ' + w + ': the right rows', N => { const r = L.unpackRows(files.get(N)); return norm(text(r)) === want ? 'right' : N === OK ? 'right' : 'not the rows that were given: ' + text(r[0]); });
    for (const r in readers) if (!(n === 3 && w === 'columns kept order' && /^open rows/.test(r))) await both(kind + ' ' + n + ', ' + w + ' > ' + r, N => readers[r](files.get(N), N));
  }
  for (const N of [BAD, OK]) for (const n of [4, 400]) {   // keepOrder's own $row column stays out of the rows, in tiny, nested and flat files
    const rows = table(N, n, 'nested'), b = L.packRows(rows, { format: 1, sortBy: N[2], keepOrder: true });
    for (const f of ['unpack', 'unpackRows']) { cases++; if (L[f](b).some(r => '$row' in r) || L[f](b).length !== n) { bad++; fails.push('keepOrder ' + n + ' rows > ' + f + ': $row shows up'); } }
    cases++; if (text(L.unpackRows(b, { original: true })) !== text(rows)) { bad++; fails.push('keepOrder ' + n + ' rows: original order'); }
  }
  await both('packTables', async N => { const t = {}; N.forEach((k, i) => put(t, k, table(N, 4 + i, 'flat'))); return L.unpackTables(L.packTables(t)); });
  await both('delta', async N => { const t = v => N.reduce((o, k, i) => put(o, k, table(N, 40 + i, 'flat').map((r, j) => j === 5 ? put(r, N[0], v) : r)), {}), b = L.packTables(t('old')); return L.unpackTables(L.packTables(t('new'), { base: b }), { base: b }); });
  await both('metadata', async N => L.metadata(L.pack('{"a":1}\n', { meta: N.reduce((o, k) => put(o, k, 1), {}) })));
  fails.slice(0, +(process.env.MAX || 40)).forEach(f => console.log('FAIL ' + f));
  console.log('lfc-pack inherited names: ' + (cases - bad) + ' of ' + cases + ' calls give the same answer as with harmless names'); if (bad) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
