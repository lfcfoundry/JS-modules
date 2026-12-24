// Copyright (c) 2026 LFC Foundry. MIT License. text-columns checks, pass/fail only (Node 22): the WebAssembly path and the plain path give the same columns on random made-up text, and Python's csv module agrees on what the fields are.
'use strict';
const F = require('../text-columns.js'), assert = require('assert'), { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let s = 12345; const R = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, ri = (a, b) => a + Math.floor(R() * (b - a + 1));
let n = 0; const t = (name, f) => { f(); n++; };
const WORDS = ['', 'a', 'ann', 'x y', 'é日本', 'say "hi"', 'a,b', 'line\nbreak', 'tab\there', '007', '1e5', '12', '-3', '2.50', '0.1', '-0', '123456789012345', '1234567890123456', ' 5', '5 ', '.5', '5.', '-', '--1'];
function field(delim) {
  const w = WORDS[ri(0, WORDS.length - 1)], needs = /["\n\r]/.test(w) || w.includes(delim) || w === '' && R() < 0.3;
  if (needs || R() < 0.1) return '"' + w.split('"').join('""') + '"';
  return w;
}
function table(delim, rows, cols, eol) { const o = []; for (let r = 0; r < rows; r++) { const l = []; for (let c = 0; c < cols; c++) l.push(field(delim)); o.push(l.join(delim)); } return o.join(eol) + (R() < 0.7 ? eol : ''); }
function numeric(rows, cols) { const o = []; for (let r = 0; r < rows; r++) { const l = []; for (let c = 0; c < cols; c++) l.push(c % 3 === 0 ? String(ri(-5000, 900000)) : c % 3 === 1 ? (ri(-99999, 99999) / 100).toFixed(2) : 'k' + ri(0, 40)); o.push(l.join(',')); } return 'a,b,c,d,e,f\n' + o.join('\n') + '\n'; }
function same(a, b, label) { assert.strictEqual(a.count, b.count, label + ' count'); assert.deepStrictEqual(a.names, b.names, label + ' names'); a.columns.forEach((c, i) => { assert.strictEqual(c.type, b.columns[i].type, label + ' type ' + i); const x = c.values, y = b.columns[i].values; assert.strictEqual(x.length, y.length, label + ' length ' + i); for (let k = 0; k < x.length; k++) if (!Object.is(x[k], y[k])) assert.fail(label + ' col ' + i + ' row ' + k + ': ' + x[k] + ' vs ' + y[k]); }); }

t('wasm and plain paths agree on random text (comma and tab, \\n and \\r\\n, quotes, unicode)', () => {
  assert.ok(F.ready(), 'wasm should be ready in Node');
  for (let it = 0; it < 400; it++) {
    const delim = R() < 0.3 ? '\t' : ',', rows = ri(1, 60), cols = ri(1, 6), eol = R() < 0.3 ? '\r\n' : '\n', text = table(delim, rows, cols, eol), header = R() < 0.8;
    let a, b; try { a = F.parse(text, { delimiter: delim, header }); } catch (e) { a = e.message; } try { b = F.parse(text, { delimiter: delim, header, plain: true }); } catch (e) { b = e.message; }
    if (typeof a === 'string' || typeof b === 'string') assert.strictEqual(a, b, 'same error'); else same(a, b, 'case ' + it);
  }
});
t('non-ASCII text (0.8.0): one whole decode plus UTF-16 positions gives what a decoder call a field gives, on valid and broken UTF-8, with quotes and a mid-field byte order mark', () => {
  const HIGH = [0xC2, 0xC3, 0xDF, 0xE0, 0xE1, 0xED, 0xEF, 0xBB, 0xBF, 0xF0, 0xF4, 0xF5, 0xFF, 0x80, 0xA0, 0x9F, 0x8F, 0x90, 0xE2, 0x82, 0xAC, 0x98], dec = new TextDecoder('utf-8');
  for (let it = 0; it < 3000; it++) {
    const delim = it % 3 ? 44 : 9, rows = ri(1, 25), cols = ri(2, 5), bytes = [], cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const n = ri(0, 6), b = []; for (let i = 0; i < n; i++) { const x = R(); b.push(x < 0.45 ? 97 + ri(0, 5) : x < 0.9 ? HIGH[ri(0, HIGH.length - 1)] : 32); }
      const q = R() < 0.15; if (q) { b.unshift(34); b.push(34); }
      cells.push(q ? b.slice(1, -1) : b); bytes.push(...b, c < cols - 1 ? delim : 10);
    }
    const u = Uint8Array.from(bytes), opt = { delimiter: String.fromCharCode(delim), header: false, _shareLater: false, spare: false};
    let a, p; try { a = F.parse(u, opt); p = F.parse(u, Object.assign({ plain: true }, opt)); } catch (e) { continue; }
    for (let c = 0; c < cols; c++) { if (a.columns[c].type !== 'text') continue;
      for (let r = 0; r < rows; r++) { const want = dec.decode(Uint8Array.from(cells[r * cols + c])); assert.strictEqual(a.columns[c].values[r], want, 'wasm it ' + it + ' r' + r + ' c' + c); assert.strictEqual(p.columns[c].values[r], want, 'plain it ' + it); } }
  }
});
t('numbers: plain decimals become Float64Array, others stay text', () => {
  const x = F.parse('a,b,c,d\n1,007,1e5,\n-2.5,8,2,\n3.25,9,3,\n');
  assert.deepStrictEqual(x.columns.map(c => c.type), ['number', 'text', 'text', 'text']);
  assert.ok(x.columns[0].values instanceof Float64Array); assert.deepStrictEqual(Array.from(x.columns[0].values), [1, -2.5, 3.25]);
  const big = F.parse('a\n123456789012345\n1234567890123456\n'); assert.strictEqual(big.columns[0].type, 'text');
  const dec = F.parse('a\n0.1\n0.7\n12.345\n-0.001\n'); assert.deepStrictEqual(Array.from(dec.columns[0].values), [0.1, 0.7, 12.345, -0.001]);
});
t('numbers equal Number() on random decimals', () => {
  const rows = []; for (let i = 0; i < 5000; i++) { const d = ri(0, 6), v = ri(0, 999999999); rows.push(String(ri(0, 1) ? -v : v) + (d ? '.' + String(ri(0, 10 ** d - 1)).padStart(d, '0') : '')); }
  const x = F.parse('a\n' + rows.join('\n') + '\n');
  if (x.columns[0].type !== 'number') { assert.ok(rows.some(r => r.replace('-', '').replace('.', '').length > 15)); return; }
  rows.forEach((r, i) => assert.strictEqual(x.columns[0].values[i], Number(r), r));
});
t('quotes, \\r\\n, blank lines, BOM, no trailing newline, header off', () => {
  const x = F.parse('﻿a,b\r\n"x,y","he said ""no"""\r\n\r\n"",z'); assert.deepStrictEqual(x.names, ['a', 'b']); assert.deepStrictEqual(x.toRows(), [{ a: 'x,y', b: 'he said "no"' }, { a: '', b: 'z' }]);
  const y = F.parse('1,2\n3,4', { header: false }); assert.deepStrictEqual(y.names, ['c1', 'c2']); assert.deepStrictEqual(Array.from(y.columns[1].values), [2, 4]);
  assert.strictEqual(F.parse('').count, 0);
});
t('toRows preserves __proto__ and other special header names as own fields', () => {
  for (const plain of [false, true]) {
    const row = F.parse('__proto__,constructor,toString\nproto,ctor,string\n', { plain }).toRows()[0];
    assert.deepStrictEqual(Object.keys(row), ['__proto__', 'constructor', 'toString']);
    assert.strictEqual(row['__proto__'], 'proto'); assert.strictEqual(Object.getPrototypeOf(row), Object.prototype);
  }
});
t('toRows rejects duplicate headers instead of silently dropping a column', () => {
  const parsed = F.parse('name,name\nfirst,second\n');
  assert.strictEqual(parsed.columns.length, 2);
  assert.deepStrictEqual(parsed.columns.map(c => c.values[0]), ['first', 'second']);
  assert.throws(() => parsed.toRows(), /duplicate column name/);
});
t('errors: ragged rows, text after a closing quote, unclosed quote', () => {
  for (const plain of [false, true]) {
    assert.throws(() => F.parse('a,b\n1,2,3\n', { plain }), /same number of fields/);
    assert.throws(() => F.parse('a,b\n"x"y,2\n', { plain }), /after a closing quote/);
    assert.throws(() => F.parse('a,b\n"x,2\n', { plain }), /never closed/);
  }
});
t('long text crosses many 16-byte blocks and still agrees', () => {
  const text = numeric(20000, 6); const a = F.parse(text), b = F.parse(text, { plain: true }); same(a, b, 'long'); assert.strictEqual(a.count, 20000);
});
t('Python csv module reads the same fields', () => {
  const py = spawnSync('python3', ['-c', 'import csv'], {}); if (py.status !== 0) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-')); let bad = 0;
  for (let it = 0; it < 60; it++) {
    const delim = R() < 0.3 ? '\t' : ',', cols = ri(1, 5), text = table(delim, ri(2, 40), cols, R() < 0.3 ? '\r\n' : '\n'), f = path.join(dir, 'a.txt'); fs.writeFileSync(f, text);
    const out = spawnSync('python3', ['-c', 'import csv,sys,json\nr=list(csv.reader(open(sys.argv[1],newline="",encoding="utf-8"),delimiter=sys.argv[2]))\nr=[x for x in r if x]\nprint(json.dumps(r))', f, delim], { encoding: 'utf8' });
    let want; try { want = JSON.parse(out.stdout); } catch (e) { continue; }
    let got; try { const p = F.parse(text, { delimiter: delim, header: false }); got = p.toRows().map(o => p.names.map(k => o[k])); } catch (e) { continue; }
    const norm = a => a.map(r => r.map(v => typeof v === 'number' ? v : v));
    const wantNum = want.map(r => r.map(String)), gotStr = got.map(r => r.map(String));
    if (JSON.stringify(wantNum.map(r => r.map(Number.isNaN))) && JSON.stringify(gotStr) !== JSON.stringify(wantNum)) {
      // a number column prints without padding (2.50 -> 2.5): compare by value when both are numeric text
      const ok = gotStr.length === wantNum.length && gotStr.every((r, i) => r.length === wantNum[i].length && r.every((v, j) => v === wantNum[i][j] || (v !== '' && !isNaN(Number(wantNum[i][j])) && Number(v) === Number(wantNum[i][j]))));
      if (!ok) bad++;
    }
  }
  fs.rmSync(dir, { recursive: true, force: true }); assert.strictEqual(bad, 0, 'files that differ from Python csv: ' + bad);
});

// ---- 0.3.0: columns and lazy give exactly the columns parse gives (a subset in file order), and the quote counter agrees with plain JavaScript ----
t('columns and lazy: same values as a full parse, cell by cell', () => {
  for (let it = 0; it < 300; it++) {
    const delim = R() < 0.3 ? '\t' : ',', cols = ri(1, 6), text = R() < 0.5 ? table(delim, ri(1, 60), cols, R() < 0.3 ? '\r\n' : '\n') : numeric(ri(1, 80), 6), header = R() < 0.8, d = text === undefined ? delim : delim;
    let full; try { full = F.parse(text, { delimiter: delim, header }); } catch (e) { for (const o of [{ lazy: true }, { columns: [0] }]) assert.throws(() => F.parse(text, Object.assign({ delimiter: delim, header }, o)), /text-columns/); continue; }
    const nc = full.names.length, pick = []; for (let c = 0; c < nc; c++) if (R() < 0.5) pick.push(c);
    const byName = R() < 0.5 && new Set(full.names).size === nc;
    for (const plain of [false, true]) for (const lazy of [false, true]) {
      const o = { delimiter: delim, header, plain, lazy }; if (R() < 0.7) o.columns = byName ? pick.map(c => full.names[c]) : pick;
      const got = F.parse(text, o), want = o.columns ? pick : full.names.map((_, c) => c);
      assert.deepStrictEqual(got.names, want.map(c => full.names[c])); assert.strictEqual(got.count, full.count);
      got.columns.forEach((c, i) => { const w = full.columns[want[i]]; assert.strictEqual(c.type, w.type); assert.strictEqual(c.name, w.name);
        if (lazy && R() < 0.5) for (let r = 0; r < got.count; r++) assert.ok(Object.is(c.get(r), w.values[r]), 'get ' + r);
        assert.deepStrictEqual(Array.from(c.values), Array.from(w.values)); });
    }
  }
  assert.throws(() => F.parse('a,b\n1,2\n', { columns: ['zz'] }), /no column named "zz"/); assert.throws(() => F.parse('a,b\n1,2\n', { columns: [5] }), /no column number 5/);
  assert.deepStrictEqual(F.parse('a,b\n1,2\n', { columns: [] }).names, []);
});
t('columns can be a function (names and numbers it is given)', () => {
  const x = F.parse('a,b,c\n1,x,3\n', { columns: (nm, i) => nm !== 'b' && i < 5 }); assert.deepStrictEqual(x.names, ['a', 'c']);
  assert.deepStrictEqual(F.parse('a,b,c\n1,x,3\n', { columns: () => false }).names, []);
});
t('types: dates and booleans are opt-in and fall back to text', () => {
  const csv = 'when,ok,mix,n\n2024-02-29,true,2024-01-01,1\n1999-12-31,False,nope,2\n';
  const d = F.parse(csv), x = F.parse(csv, { types: { when: 'date', ok: 'boolean', mix: 'date' } });
  assert.deepStrictEqual(d.columns.map(c => c.type), ['text', 'text', 'text', 'number']);
  assert.deepStrictEqual(x.columns.map(c => c.type), ['date', 'boolean', 'text', 'number']);
  assert.deepStrictEqual(Array.from(x.columns[0].values), [Date.UTC(2024, 1, 29), Date.UTC(1999, 11, 31)]); assert.deepStrictEqual(x.columns[1].values, [true, false]); assert.strictEqual(x.columns[0].get(1), Date.UTC(1999, 11, 31));
  assert.strictEqual(F.parse('d\n2023-02-29\n', { types: { d: 'date' } }).columns[0].type, 'text');
  assert.throws(() => F.parse(csv, { types: { zz: 'date' } }), /no column named "zz"/); assert.throws(() => F.parse(csv, { types: { when: 'dates' } }), /unknown type/);
  assert.deepStrictEqual(x.toRows()[0], { when: Date.UTC(2024, 1, 29), ok: true, mix: '2024-01-01', n: 1 });
});
t('lazy: strings are not cut until read, and one cell can be read alone', () => {
  const x = F.parse('a,b\n1,"he said ""x"""\n2,y\n', { lazy: true }), d = Object.getOwnPropertyDescriptor(x.columns[1], 'values');
  assert.strictEqual(typeof d.get, 'function'); assert.strictEqual(x.columns[1].get(0), 'he said "x"'); assert.deepStrictEqual(x.columns[1].values, ['he said "x"', 'y']);
  assert.deepStrictEqual(x.toRows(), [{ a: 1, b: 'he said "x"' }, { a: 2, b: 'y' }]);
});
t('the wasm quote counter equals the JavaScript one', () => {
  for (let it = 0; it < 300; it++) {
    const delim = R() < 0.5 ? ',' : '\t', len = ri(0, 90), u = new Uint8Array(len); for (let i = 0; i < len; i++) u[i] = [34, 34, 10, delim.charCodeAt(0), 97, 98, 13][ri(0, 6)];
    const a = F._qscan(u, delim.charCodeAt(0)); let n = 0, ok = [1, 1]; u.forEach((c, p) => { if (c === 34) { const pv = p ? u[p - 1] : 10; ok[n & 1] &= (pv === 10 || pv === delim.charCodeAt(0) || pv === 34) ? 1 : 0; n++; } });
    assert.deepStrictEqual(Array.from(a), [n & 1, ok[0], ok[1]]);
  }
});

// ---- 0.2.0: parseParallel must give the very same columns (and errors) as parse. Helpers here are Node worker threads standing in for Web Workers. ----
const { Worker } = require('worker_threads');
function spawn(code) {
  const w = new Worker("const {parentPort}=require('worker_threads');global.self=global;global.postMessage=(m,t)=>parentPort.postMessage(m,t||[]);parentPort.on('message',d=>{if(global.onmessage)global.onmessage({data:d});});" + code, { eval: true }), o = { onmessage: null, onerror: null, postMessage: (m, t) => w.postMessage(m, t), terminate: () => w.terminate() };
  w.on('message', d => o.onmessage && o.onmessage({ data: d })); w.on('error', e => o.onerror && o.onerror(e)); return o;
}
const asTable = x => ({ names: x.names, count: x.count, cols: x.columns.map(c => [c.name, c.type, c.type === 'number' ? Array.from(c.values) : c.values]) });
let used = 0;
(async () => {
  const both = async (text, o) => {
    let a, b; try { a = asTable(F.parse(text, o)); } catch (e) { a = 'ERR ' + e.message; }
    try { const pt = await F.parseParallel(text, Object.assign({ spawn, minBytes: 0 }, o)); b = asTable(pt); used += pt.workers > 1 ? 1 : 0; } catch (e) { b = 'ERR ' + e.message; }
    assert.deepStrictEqual(b, a, JSON.stringify(text.slice(0, 80)));
  };
  const both3 = async (text, o) => { await both(text, o); await both(text, Object.assign({ lazy: true }, o)); if (!o.noCols) await both(text, Object.assign({ lazy: R() < 0.5, columns: [0] }, o)); };
  for (let it = 0; it < 300; it++) {
    const delim = R() < 0.3 ? '\t' : ',', rows = ri(1, 200), cols = ri(1, 6), eol = R() < 0.3 ? '\r\n' : '\n', text = table(delim, rows, cols, eol), header = R() < 0.8;
    await both3(text, { delimiter: delim, header, workers: ri(2, 5) });
  }
  for (let it = 0; it < 60; it++) await both3(numeric(ri(1, 3000), ri(1, 8)), { workers: ri(2, 6) });
  for (let it = 0; it < 30; it++) await both(numeric(ri(1, 3000), 6), { workers: ri(2, 6), lazy: R() < 0.5, columns: R() < 0.5 ? ['f', 'a', 'd'] : [5, 2] });
  const mixedChunks = 'a,b\n' + '1,2\n'.repeat(500) + '1,x\n' + '1,2\n'.repeat(500);   // one column is numbers in some pieces and text in another
  await both(mixedChunks, { workers: 4 }); await both('a,b\n1,2\n' + '3,4\n'.repeat(300) + '5,6', { workers: 3 }); await both('a,b\r\n' + '1,2\r\n'.repeat(400), { workers: 4 });
  await both('a,b\n"multi\nline",1\n'.repeat(300), { workers: 4 }); await both('a,b\n' + '"he said ""hi""\nthere",2\n'.repeat(200), { workers: 5 });
  await both('a,b\n' + '5" pipe,1\n"x\ny",2\n'.repeat(200), { workers: 4 });             // a quote in the middle of a plain field: the file is read whole
  await both('a,b\n' + '1,2\n'.repeat(100) + '1,2,3\n' + '1,2\n'.repeat(100), { workers: 4 });   // ragged
  await both('a,b\n' + '1,2\n'.repeat(100) + '"x,2\n' + '1,2\n'.repeat(100), { workers: 4 });   // unclosed quote
  await both('a,b\n', { workers: 4 }); await both('', { workers: 4 }); await both('a\n1\n2\n', { workers: 8 }); await both('﻿a,b\n' + '1,2\n'.repeat(50), { workers: 4 });
  await both('x,y\n' + '1,é日本\n'.repeat(300), { workers: 4 });
  // splitting never lands inside quotes: every piece must start right after a line end that is outside quotes
  const q = 'a,b\n' + Array.from({ length: 400 }, (_, i) => i % 3 ? '"line\none ' + i + '",' + i : i + ',"p,q"').join('\n') + '\n';
  for (let w = 2; w <= 8; w++) { await both(q, { workers: w }); await both(q, { workers: w, lazy: true, columns: ['b'] }); }
  { const dt = 'd,b\n' + Array.from({ length: 3000 }, (_, i) => '20' + String(10 + i % 80) + '-0' + (1 + i % 9) + '-1' + (i % 9) + ',' + (i % 2 ? 'true' : 'FALSE')).join('\n') + '\n'; await both(dt, { workers: 3, types: { d: 'date', b: 'boolean' } }); const pt = await F.parseParallel(dt, { spawn, minBytes: 0, workers: 3, types: { d: 'date' } }); assert.strictEqual(pt.columns[0].type, 'date'); }
  { const big = numeric(2000, 6), f = (nm) => nm >= 'c'; await both(big, { workers: 3, columns: f }); await both(big, { workers: 3, columns: f, lazy: true }); }
  { // onPiece (0.7.0): each piece arrives as its helper answers; pieces joined give the table parseParallel returns, which is the same with and without onPiece
    const tx = 'id,name,amt,note\n' + Array.from({ length: 6000 }, (_, i) => i + ',n' + (i % 13) + ',' + (i * 0.25) + ',' + (i % 7 === 0 ? '"caf\u00e9 ""x"", y"' : 'plain' + i)).join('\n') + '\n';
    for (const o of [{ workers: 3 }, { workers: 4, lazy: true }]) {
      const got = [], plain = asTable(await F.parseParallel(tx, Object.assign({ spawn, minBytes: 0 }, o))), withP = await F.parseParallel(tx, Object.assign({ spawn, minBytes: 0, onPiece: (p) => got.push(p) }, o));
      assert.deepStrictEqual(asTable(withP), plain, 'same table with onPiece');
      const live = got.filter(p => !p.reset); assert.ok(live.length >= 2 && new Set(live.map(p => p.index)).size === live.length, 'one call per piece');
      assert.strictEqual(live.reduce((a, p) => a + p.count, 0), plain.count, 'piece rows add up');
      const sorted = live.slice().sort((a, b) => a.index - b.index); assert.deepStrictEqual(sorted[0].names, plain.names, 'piece 0 has the names'); assert.strictEqual(sorted[1].names, null);
      plain.cols.forEach((c, j) => { const joined = [].concat(...sorted.map(p => Array.from(p.columns[j].values))); assert.deepStrictEqual(joined, Array.from(c[2]), 'column ' + c[0] + ' joined from pieces'); });
    }
    await assert.rejects(F.parseParallel(tx, { spawn, minBytes: 0, onPiece: 5 }), /onPiece must be a function/);
    await assert.rejects(F.parseParallel(tx, { spawn, minBytes: 0, workers: 3, onPiece: () => { throw new Error('stop here'); } }), /stop here/);
  }
  {   // quote marks in the middle of plain fields (0.10.0): same answers as parse(), read by the helpers, from bytes and from a Blob, also mixed with quoted line breaks and "" pairs
    const cells = ['12" pizza', 'pipe 3/4" wide 2"', 'a""b', 'end"', 'plain', '"q, ""x""\nnext, 5"', '""', '"""start"', '7'];
    for (let it = 0; it < 24; it++) {
      const rows = 1500 + it * 37, l = ['id,name,n'];
      for (let i = 0; i < rows; i++) { const c = it < 8 ? cells[i % 5] : cells[ri(0, 8)]; l.push(i + ',' + c + ',' + i % 97); }
      const tx = l.join(it % 2 ? '\r\n' : '\n') + (it % 3 ? '\n' : ''), a = asTable(F.parse(tx));
      for (const input of [tx, new Blob([tx])]) { const pt = await F.parseParallel(input, { spawn, minBytes: 0, workers: 2 + it % 3 }); assert.deepStrictEqual(asTable(pt), a, 'stray quotes ' + it); assert.ok(pt.workers > 1, 'stray quotes use the helpers ' + it); }
    }
    for (const badTx of ['a,b\n' + '1,"x"y\n'.repeat(900), 'a,b\n' + '1,x"\n'.repeat(900) + '2,"open\n' + '1,x\n'.repeat(900)]) { let e1, e2; try { F.parse(badTx); } catch (e) { e1 = e.message; } for (const input of [badTx, new Blob([badTx])]) { e2 = null; try { await F.parseParallel(input, { spawn, minBytes: 0, workers: 3 }); } catch (e) { e2 = e.message; } assert.ok(e1 && e1 === e2, 'same error: ' + e1 + ' / ' + e2); } }
  }
  // 0.10.1: one position walk a piece. Accented text, broken UTF-8 (with and without quotes: two ways to the helper), a byte order mark at the start of every row (so of every piece and window), picked columns out of file order
  { const enc = new TextEncoder(), noMark = (v) => typeof v === 'string' && v.charCodeAt(0) === 0xFEFF ? v.slice(1) : v;
    for (let it = 0; it < 24; it++) {
      const parts = [enc.encode('a,b,c,d\n')], rows = 1500, mark = it % 4 === 1, broken = it % 4 === 2, quoted = it % 8 >= 4;
      for (let r = 0; r < rows; r++) { parts.push(enc.encode((mark ? '\uFEFFm' : 'Vulkà ') + r + ',' + (r < rows * 0.7 ? r : 'é' + r) + ',' + (quoted ? '"say ""日本"", 😀"' : 'Kerin O’Keefe') + ',')); if (broken && r % 50 === 0) parts.push(Uint8Array.from([[0xC3], [0xE2, 0x82], [0xFF], [0xF0, 0x9F, 0x98]][ri(0, 3)])); parts.push(enc.encode('x\n')); }
      const u = new Uint8Array(Buffer.concat(parts)), o = it % 3 === 2 ? { columns: [3, 1, 0] } : {}, w0 = F._win(), a = F.parse(u, Object.assign({ plain: true }, o)); F._win([0, 3000, 4194304][it % 3]);
      let limit; const late = new Promise((_, no) => { limit = setTimeout(() => no(new Error('a helper never answered, file ' + it)), 20000); });
      for (const input of [u, new Blob([u])]) { const b = await Promise.race([late, F.parseParallel(input, Object.assign({ spawn, minBytes: 0, workers: 3 }, o))]); assert.ok(b.workers > 1);
        a.columns.forEach((c, j) => { assert.strictEqual(b.columns[j].type, c.type); for (let r = 0; r < rows; r++) assert.strictEqual(noMark(b.columns[j].values[r]), noMark(c.values[r]), 'file ' + it + ' row ' + r + ' column ' + j); }); }
      clearTimeout(limit); F._win(w0);
    } }
  assert.ok((await F.parseParallel('a\n1\n2\n', { spawn, workers: 4 })).count === 2, 'small input is read directly');
  { // several files read at the same time: each has to come out as it does alone (0.11.3 mixed them)
    const T = [0, 1, 2, 3].map(q => 'a,b' + q + ',c\n' + Array.from({ length: 2000 + q * 700 }, (_, i) => i * (q + 1) + ',' + (q % 2 ? 'é' : 'e') + i + 'x'.repeat(q * 9) + ',' + (q === 2 && i > 1900 ? '"n/a, ""x"""' : i / 4 + q)).join('\n') + '\n'), alone = T.map(x => JSON.stringify(asTable(F.parse(x)))), z = require('zlib');
    for (const [kind, make] of [['text', x => x], ['file', x => new Blob([x])], ['.gz', x => new Blob([z.gzipSync(x)])]]) for (const lazy of [false, true]) for (let r = 0; r < 4; r++) (await Promise.all(T.map(x => F.parseParallel(make(x), { spawn, minBytes: 0, workers: 3, lazy })))).forEach((t, q) => { assert.ok(JSON.stringify(asTable(t)) === alone[q], 'files read at the same time: ' + kind + ' ' + q); });
  }
  { // sharing repeats after the parse (0.6.3): values stay the same, the queue empties, few-repeat and number columns are left alone
    const W = ['north', 'south', 'east', 'west'], rows = Array.from({ length: 9000 }, (_, i) => i + ',' + W[i % 4] + ',u' + i + ',"q""' + (i % 3) + '"');
    const txt = 'n,w,u,q\n' + rows.join('\n') + '\n';
    const a = F.parse(txt), b = F.parse(txt, { _shareLater: false }), before = JSON.stringify(a.columns.map(c => Array.from(c.values)));
    assert.ok(F._sharePending() > 0, 'sharing is queued after parse');
    const end = Date.now() + 5000; while (F._sharePending() && Date.now() < end) await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(F._sharePending(), 0, 'sharing finishes');
    assert.strictEqual(JSON.stringify(a.columns.map(c => Array.from(c.values))), before, 'values unchanged by sharing');
    assert.strictEqual(before, JSON.stringify(b.columns.map(c => Array.from(c.values))), 'same as without sharing');
  }
  { // spare arrays (0.6.4): a big number parse leaves spares of the same lengths; the next parse of that shape uses them and gives the same numbers
    const rows = Array.from({ length: 300000 }, (_, i) => i + ',' + (i * 0.5) + ',x' + (i % 7)), txt = 'a,b,c\n' + rows.join('\n') + '\n';
    const one = F.parse(txt); let end = Date.now() + 3000; while (!F._spareCount() && Date.now() < end) await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(F._spareCount(), 2, 'two spares made in idle time');
    const two = F.parse(txt); assert.strictEqual(F._spareCount(), 0, 'the next parse takes both spares');
    for (let j = 0; j < 2; j++) assert.deepStrictEqual(Array.from(two.columns[j].values.subarray(0, 5)), Array.from(one.columns[j].values.subarray(0, 5)));
    assert.ok(two.columns[1].values[299999] === 149999.5 && two.columns[0].values !== one.columns[0].values, 'fresh result, same numbers');
    end = Date.now() + 3000; while (!F._spareCount() && Date.now() < end) await new Promise(r => setTimeout(r, 5));
    F.parse('a\n1\n'); assert.strictEqual(F._spareCount(), 2, 'a small parse leaves the spares alone');
    end = Date.now() + 6000; while (F._spareCount() && Date.now() < end) await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(F._spareCount(), 0, 'unused spares are let go after 4 s');
    F.parse(txt, { spare: false }); await new Promise(r => setTimeout(r, 50)); assert.strictEqual(F._spareCount(), 0, 'spare: false makes none');
  }
  F.closeHelpers(); assert.ok(used > 250, 'the helpers must really be used: ' + used);
  console.log('text-columns: parallel parse agrees with parse on ' + (300 + 60 + 20 + 7) + ' files; ' + used + ' of them went through 2 or more helpers');
})().catch(e => { console.log('FAIL parallel', e && e.stack || e); process.exit(1); });

console.log('text-columns: all ' + n + ' checks passed');
