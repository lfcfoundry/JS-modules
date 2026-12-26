// Copyright (c) 2026 LFC Foundry. MIT License.
// lfcp-readers: every sample file against its original CSV (plus the list of edits), in the Python reader, with and without numpy, and in the Go reader, native and as the page build; then damaged files.
// Run: node modules/lfcp-readers/test/run.js      Needs python3 with zstandard and numpy, and Go (a missing one fails the run; nothing is skipped). Pass or fail only, no speed.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const M = path.resolve(__dirname, '..'), S = path.join(__dirname, 'samples'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'lfcp-readers-')), PY = path.join(__dirname, 'pycheck.py');
let ok = 0, bad = 0;
const check = (what, good, more) => { if (good) ok++; else { bad++; console.log('FAIL ' + what + (more ? ': ' + more : '')); } };
const run = (cmd, args, o) => { const r = cp.spawnSync(cmd, args, Object.assign({ encoding: 'utf8', maxBuffer: 1 << 28 }, o)); return { code: r.status, out: r.stdout || '', err: (r.stderr || '') + (r.error ? r.error.message : '') }; };

// a small CSV parser of its own: rows of { s: bytes as latin1 text, q: was it quoted }
function parse(b) {
  const s = b.toString('latin1'), rows = []; let row = [], i = 0;
  while (i < s.length) {
    let c = '', q = false;
    if (s[i] === '"') { q = true; for (i++; ; i++) { if (s[i] === '"') { if (s[i + 1] !== '"') break; i++; } c += s[i]; } i++; } else { while (i < s.length && s[i] !== ',' && s[i] !== '\n' && s[i] !== '\r') c += s[i++]; }
    row.push({ s: c, q });
    if (s[i] === ',') { i++; if (i === s.length) row.push({ s: '', q: false }); continue; }
    if (s[i] === '\r') i++;
    i++; rows.push(row); row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), win = new TextDecoder('windows-1252');
const text = s => { const b = Buffer.from(s, 'latin1'); try { return utf8.decode(b); } catch (_) { return win.decode(b); } };   // the rule of the layout page

// what a reader must give for a sample: the CSV with the edits applied
function want(name) {
  const base = name.split('.')[0], rows = parse(fs.readFileSync(path.join(S, base + '.csv'))).map(r => r.map(c => c.s === '' && !c.q ? null : text(c.s))), head = rows.shift();
  if (!/\.(edit|clean)/.test(name)) return { head, rows };
  const n = rows.length, marks = new Map(), added = new Map();
  for (const [c, r, v] of JSON.parse(fs.readFileSync(path.join(S, base + '.edits.json'), 'utf8'))) {
    if (v === 'own') continue;
    if (c === 65535) { marks.set(r, v); continue; }
    const cell = v === null ? null : v === '-0' ? { n: -0 } : v[0] === 'n' ? { n: +v.slice(1) } : v.slice(1);
    if (r < n) rows[r][c] = cell; else { if (!added.has(r)) added.set(r, head.map(() => null)); added.get(r)[c] = cell; }
  }
  const out = rows.filter((_, r) => marks.get(r) !== 'n0');
  for (const r of [...marks.keys()].filter(r => r >= n && marks.get(r) === 'n1').sort((a, b) => a - b)) out.push(added.get(r) || head.map(() => null));
  return { head, rows: out };
}
function compare(who, name, csv, w) {
  const rows = parse(csv).map(r => r.map(c => c.s === '' && !c.q ? null : text(c.s))), head = rows.shift() || [];
  let wrong = 0, first = '';
  if (JSON.stringify(head) !== JSON.stringify(w.head) || rows.length !== w.rows.length) { check(who + ' ' + name, false, 'names or row count differ: ' + rows.length + ' rows, want ' + w.rows.length); return; }
  w.rows.forEach((r, i) => r.forEach((x, c) => {
    const g = rows[i][c];
    if (x && typeof x === 'object' ? !(Object.is(+g, x.n) && g !== null) && !(g !== null && Date.parse(g.replace(' ', 'T').replace(/\.0+$/, '') + 'Z') / 1000 === x.n) : g !== x) { if (!wrong++) first = 'row ' + i + ' ' + w.head[c] + ': ' + JSON.stringify(g) + ', want ' + JSON.stringify(x); }
  }));
  check(who + ' ' + name, !wrong, wrong + ' cells, first: ' + first);
}

(async () => {
  const L = require('../web/lfcp-readers.js'); await L.init();
  const go = path.join(T, 'lfcp4-read'), b = run('go', ['build', '-o', go, './cmd/lfcp4-read'], { cwd: path.join(M, 'go') });
  check('the Go reader builds', b.code === 0, b.err.slice(0, 300));
  check('go test', run('go', ['test', '.'], { cwd: path.join(M, 'go') }).code === 0); check('go vet', run('go', ['vet', '.', './cmd/...'], { cwd: path.join(M, 'go') }).code === 0);
  const p = run('python3', ['-c', 'import zstandard, numpy']); check('python3 has zstandard and numpy (pip install zstandard numpy)', p.code === 0, p.err.trim().split('\n').pop());
  const names = fs.readdirSync(S).filter(f => f.endsWith('.f4d') && f !== 'bad-date.f4d').sort(); let cells = 0;
  for (const f of names) {
    const file = path.join(S, f), w = want(f.slice(0, -4)), bytes = fs.readFileSync(file); cells += w.rows.length * w.head.length;
    try { const t = L.open(bytes); compare('page build', f, Buffer.from(t.csv()), w); check('cells as text ' + f, w.head.every((_, c) => { const g = t.cells(c); return w.rows.every((r, i) => typeof r[c] !== 'string' || g[i] === r[c]); }) && JSON.stringify(t.names) === JSON.stringify(w.head)); check('cells ' + f, t.rows === w.rows.length && (!t.rows || t.cells(0, t.rows - 1, 5).length === 1)); t.close(); } catch (e) { check('page build ' + f, false, e.message); }
    const g = cp.spawnSync(go, ['csv', file], { maxBuffer: 1 << 28 }); check('Go opens ' + f, g.status === 0, String(g.stderr)); if (g.status === 0) compare('Go', f, g.stdout, w);
    for (const how of ['csv', 'plain']) { const o = path.join(T, 'o.csv'), r = run('python3', [PY, how, file, o]); check('Python opens ' + f, r.code === 0, r.err.slice(-300)); if (r.code === 0) compare('Python ' + how, f, fs.readFileSync(o), w); }
  }
  for (const f of names) { const r = run('python3', [PY, 'stretch', path.join(S, f)]); check('Python, a stretch of rows at a time, ' + f, r.code === 0, r.err.slice(-300)); }
  for (const [f, n] of [['moved.small', '1'], ['recipes.small', '1'], ['moved.edit.small', '0']]) { const r = run('python3', [PY, 'answers', path.join(S, f + '.f4d')]); check('Python, saved totals of ' + f, r.code === 0 && r.out.trim() === n, r.out + r.err.slice(-300)); }
  // damage: cut off, one bit, eight bits. A reader must say so, or give the same table (a change in unread bytes); never crash, never a wrong value
  let seed = 7, refused = 0, same = 0; const rnd = k => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 4294967296 * k); };
  for (const f of ['odd.f4d', 'odd.edit.small.f4d', 'latin1.clean.f4d', 'moved.small.f4d', 'recipes.edit.small.f4d']) {
    const good = fs.readFileSync(path.join(S, f)), t0 = L.open(good), right = Buffer.from(t0.csv()); t0.close();
    for (let i = 0; i < 400; i++) {
      let u = Uint8Array.from(good); if (i % 3 === 0) u = u.slice(0, rnd(u.length)); else for (let k = i % 3 === 1 ? 1 : 8; k--;) u[rnd(u.length)] ^= 1 << rnd(8);
      let out = null; try { const t = L.open(u); try { out = Buffer.from(t.csv()); } finally { t.close(); } } catch (e) { if (!/^lfcp-readers: /.test(e.message) || /stopped/.test(e.message)) check('damage ' + f + ' ' + i, false, e.message); }
      if (!out) refused++; else if (out.equals(right)) same++; else check('damage ' + f + ' ' + i, false, 'wrong values without a message');
    }
    const r = run('python3', [PY, 'damage', path.join(S, f), '60', '11']); check('Python, damaged ' + f, r.code === 0, r.err.slice(-300));
  }
  check('damaged files refused', refused > 1700, refused + ' refused, ' + same + ' the same');
  for (const [what, u, re] of [['empty', new Uint8Array(0), /not an LFCP format 4 file|cut off/], ['another kind of file', new TextEncoder().encode('a,b\n1,2\n3,4\n5,6\n'), /not an LFCP format 4 file/]]) { let m = ''; try { L.open(u); } catch (e) { m = e.message; } check(what, re.test(m), m); }
  { // room for later additions: an unknown optional part is skipped, an unknown need, version or column kind is refused by name and not called damage
    const Z = require('zlib'), src = fs.readFileSync(path.join(S, 'odd.small.f4d')), hz = src.readUInt32LE(4), t0 = L.open(src), right = Buffer.from(t0.csv()); t0.close();
    const head = Z.zstdDecompressSync(src.subarray(12, 12 + hz)).toString(), body = src.subarray(12 + hz), extra = Z.zstdCompressSync(Buffer.from('saved answers'));
    const make = (edit, tail) => {
      const h = JSON.parse(head); delete h.crc; edit(h); let j = JSON.stringify(h).slice(0, -1); j = Buffer.from(j + ',"crc":' + Z.crc32(j) + '}');
      const z = Z.zstdCompressSync(j, { params: { [Z.constants.ZSTD_c_contentSizeFlag]: 1 }, pledgedSrcSize: j.length }), b = Buffer.alloc(12); b.write('F4D1', 'latin1'); b.writeUInt32LE(z.length, 4); b.writeUInt32LE(j.length, 8); return Buffer.concat([b, z, body, tail || Buffer.alloc(0)]);
    };
    const f = path.join(T, 'room.f4d'), three = u => { fs.writeFileSync(f, u); let m, out = ''; try { const t = L.open(u); out = Buffer.from(t.csv()).toString('latin1'); t.close(); } catch (e) { m = e.message; } const g = run(go, ['csv', f], { encoding: 'latin1' }), p = run('python3', [path.join(M, 'python/lfcp4.py'), 'csv', f], { encoding: 'latin1' }); return [['page build', m || '', out], ['Go', g.err, g.out], ['Python', p.err, p.out]]; };
    for (const [who, m, out] of three(make(h => { h.more = { at: body.length, zz: [body.length, extra.length, 13, Z.crc32(extra)] }; }, extra))) check('extra part skipped, ' + who, !m && out === right.toString('latin1'), m);
    { // a date list may have unused entries (NaN); an entry that is not a whole second is damage
      const h0 = JSON.parse(head), c = h0.cols.findIndex(x => x.ty === 1 && x.lt === 'n'), g = h0.groups[h0.cols[c].list[1]], old = Z.zstdDecompressSync(body.subarray(g[0], g[0] + g[1])).subarray(h0.cols[c].list[2], h0.cols[c].list[2] + h0.cols[c].list[3]);
      for (const [what, v] of [['unused entry', NaN], ['part second', 0.5]]) {
        const x = Buffer.alloc(8); x.writeDoubleLE(v); const raw = Buffer.concat([old, x]), z = Z.zstdCompressSync(raw, { pledgedSrcSize: raw.length });
        for (const [who, m, out] of three(make(h => { h.cols[c].list = [body.length, z.length, raw.length, Z.crc32(z)]; }, z))) check('date list with an ' + what + ', ' + who, v !== v ? !m && out === right.toString('latin1') : /not a whole second/.test(m), m);
      }
    }
    { // a piece must be exactly one whole frame, also when its checksum is right
      const g = JSON.parse(head).groups[0], z = body.subarray(g[0], g[0] + g[1]), none = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, 0, 1, 0, 0]), skip = Buffer.from([0x50, 0x2a, 0x4d, 0x18, 1, 0, 0, 0, 7]);
      for (const [what, p, raw] of [['the piece itself', z, g[2]], ['a byte after a piece', Buffer.concat([z, Buffer.alloc(1)]), g[2]], ['a second frame after a piece', Buffer.concat([z, none]), g[2]], ['a frame to skip after a piece', Buffer.concat([z, skip]), g[2]], ['a frame to skip before a piece', Buffer.concat([skip, z]), g[2]], ['a piece cut short', z.subarray(0, -1), g[2]], ['a piece of another size', z, g[2] + 1]])
        for (const [who, m, out] of three(make(h => { h.groups[0] = [body.length, p.length, raw, Z.crc32(p)]; }, p))) check(what + ', ' + who, p === z && raw === g[2] ? !m && out === right.toString('latin1') : /damaged/.test(m), m || 'was read');
      for (const [who, m] of three(make(h => { h.cols[h.cols.findIndex(c => c.t === 'packed')].nz = [body.length, 6, 0, Z.crc32(none.subarray(0, 6))]; }, none.subarray(0, 6)))) check('an empty piece cut short, ' + who, /damaged/.test(m), m || 'was read');
    }
    for (const [what, edit, re] of [['need', h => { h.need = (h.need || []).concat('zz'); h.cols[0].f = 'other'; }, /newer reader \(zz\)/], ['version', h => { h.f4 = 2; h.cols[0].f = {}; }, /newer reader \(f4 = 2\)/], ['column kind', h => { h.cols[1] = { n: 'x', t: 'odd', f: 5 }; }, /newer reader \(column kind .odd.\)/]])
      for (const [who, m] of three(make(edit))) check('unknown ' + what + ' refused by name, ' + who, re.test(m) && !/damaged/.test(m), m);
  }
  { // broken recipes and row orders, with right checksums
    const Z = require('zlib'), f = path.join(T, 'aimed.f4d'), open = n => { const u = fs.readFileSync(path.join(S, n)), z = u.readUInt32LE(4); return [JSON.parse(Z.zstdDecompressSync(u.subarray(12, 12 + z))), u.subarray(12 + z)]; };
    const rc = (h, k) => h.cols.findIndex(c => c.rc && (!k || c.rc.k === k)), ro = h => h.cols.findIndex(c => c.ro >= 0);
    for (const [what, n, edit, re] of [
      ['a recipe that uses itself', 'recipes', h => { const i = rc(h, 'mul'); h.cols[i].rc.a[0] = i; }, /broken recipe/],
      ['a recipe that uses a recipe', 'recipes', h => { h.cols[rc(h, 'mul')].rc.a[0] = rc(h, 'div'); }, /broken recipe/],
      ['a recipe with a missing column', 'recipes', h => { h.cols[rc(h, 'mul')].rc.a[0] = 99; }, /broken recipe/],
      ['a recipe not announced', 'recipes', h => { h.need = h.need.filter(x => x !== 'rc'); }, /broken recipe/],
      ['a new kind of recipe', 'recipes', h => { h.cols[rc(h)].rc.k = 'pow'; }, /newer reader \(recipe kind .pow.\)/],
      ['a row order in a circle', 'moved', h => { const i = ro(h), k = h.cols[i].ro; h.cols[k].ro = k; }, /circle/],
      ['a row order by a missing column', 'moved', h => { h.cols[ro(h)].ro = 99; }, /broken row order/],
      ['a row order not announced', 'moved', h => { h.need = h.need.filter(x => x !== 'ro'); }, /not announced/],
      ['pieces that do not add up', 'moved', h => { h.rp[0]++; }, /do not match the rows/]]) {
      const [h, body] = open(n + '.small.f4d'); delete h.crc; edit(h); let j = JSON.stringify(h).slice(0, -1); j = Buffer.from(j + ',"crc":' + Z.crc32(j) + '}'); const z = Z.zstdCompressSync(j, { pledgedSrcSize: j.length }), b = Buffer.alloc(12); b.write('F4D1', 'latin1'); b.writeUInt32LE(z.length, 4); b.writeUInt32LE(j.length, 8); const u = Buffer.concat([b, z, body]); fs.writeFileSync(f, u);
      let m = ''; try { const t = L.open(u); try { t.csv(); } finally { t.close(); } } catch (e) { m = e.message; }
      for (const [who, x] of [['page build', m], ['Go', run(go, ['csv', f]).err], ['Python', run('python3', [path.join(M, 'python/lfcp4.py'), 'csv', f]).err]]) check(what + ', ' + who, re.test(x), x || 'was read');
    }
  }
  { // header values of the wrong type, null, and keys that repeat or differ only in capitals, with right checksums: all three readers must give the same answer
    const Z = require('zlib'), f = path.join(T, 'types.f4d'), files = {};
    for (const n of ['odd.edit', 'moved', 'recipes']) { const u = fs.readFileSync(path.join(S, n + '.small.f4d')), z = u.readUInt32LE(4), t = L.open(u); files[n] = [Z.zstdDecompressSync(u.subarray(12, 12 + z)).toString().replace(/,"crc":\d+\}$/, '}'), u.subarray(12 + z), Buffer.from(t.csv()).toString('latin1')]; t.close(); }
    const swap = (a, b) => j => { if (!j.includes(a)) throw new Error('the sample has no ' + a); return j.replace(a, () => b); }, add = (a, b) => swap(a, a + b), end = b => j => j.slice(0, -1) + ',' + b + '}', set = edit => j => { const h = JSON.parse(j); edit(h); return JSON.stringify(h); };
    const list = h => h.cols.find(c => c.t === 'list'), pack = h => h.cols.find(c => c.t === 'packed'), rc = h => h.cols.find(c => c.rc && c.rc.k !== 'cat').rc;
    const bad = true, cases = [];
    for (const v of [false, 0, '', {}]) for (const k of ['need', 'groups']) cases.push(['odd.edit', k + ' is ' + JSON.stringify(v), set(h => { h[k] = v; }), bad]);
    for (const v of [false, '', {}]) for (const k of ['fs', 'pad', 'dp']) cases.push(['odd.edit', k + ' is ' + JSON.stringify(v), set(h => { h.cols[0][k] = v; }), bad]);
    cases.push(
      ['odd.edit', 'f4 and F4', add('"f4":1', ',"F4":2'), bad], ['odd.edit', 'F4 before f4', swap('"f4":1', '"F4":2,"f4":1'), bad], ['odd.edit', 'the same key twice', end('"rows":1500'), bad], ['odd.edit', 'cols and COLS', end('"COLS":[]'), bad],
      ['odd.edit', 'n and N in a column', set(h => { h.cols[1].N = 'x'; }), bad], ['odd.edit', 'segs and \\u017fegs', set(h => { pack(h)['\u017fegs'] = []; }), bad], ['recipes', 'k and K in a recipe', set(h => { rc(h).K = 'sum'; }), bad], ['odd.edit', 'v and V in the edits', set(h => { h.ed.V = 2; }), bad], ['odd.edit', 'unknown keys zz and ZZ', end('"zz":1,"ZZ":2'), bad],
      ['odd.edit', 'only F4', swap('"f4":', '"F4":'), bad], ['odd.edit', 'only ROWS', swap('"rows":', '"ROWS":'), bad], ['odd.edit', 'no f4', set(h => { delete h.f4; }), bad], ['odd.edit', 'f4 is null', set(h => { h.f4 = null; }), bad],
      ['odd.edit', 'a need that is a number', set(h => { h.need.push(1); }), bad], ['odd.edit', 'a column kind that is a number', set(h => { h.cols[1].t = 1; }), bad], ['odd.edit', 'a column that is null', set(h => { h.cols[1] = null; }), bad],
      ['odd.edit', 'null in a place', set(h => { h.groups[0][0] = null; }), bad], ['odd.edit', 'null in a run list', set(h => { h.cols[0].dp = [null]; }), bad], ['odd.edit', 'a segment of three', set(h => { pack(h).segs[0].push(0); }), bad], ['odd.edit', 'a segment of one', set(h => { pack(h).segs[0].length = 1; }), bad],
      ['odd.edit', 'a word list that is a number', set(h => { list(h).words = 2; }), bad], ['moved', 'a value list on a packed column', set(h => { pack(h).list = []; }), bad], ['recipes', 'a recipe with no cell type', set(h => { delete rc(h).t; }), bad], ['odd.edit', 'NaN', swap('"f4":1', '"f4":1,"zz":NaN'), bad],
      // read as before: a key that is null counts as missing, and a key in other capitals is an unknown key
      ['moved', 'keys that are null', set(h => { h.ed = null; h.zz = null; for (const c of h.cols) for (const k of ['words', 'ty', 'nz', 'tx', 'fs', 'pad', 'dp', 'rc', 'ro']) if (c[k] === undefined) c[k] = null; }), false],
      ['moved', 'unknown keys in capitals', set(h => { h.ED = { v: 2 }; h.ZZ = [null]; const c = h.cols.find(c => !c.dp && !c.nz && !c.tx); c.DP = 5; c.NZ = 2; c.TX = 'x'; }), false],
      ['moved', 'capitals inside "more"', set(h => { h.more = Object.assign({}, h.more, { zz: 1, ZZ: [null] }); }), false]);
    for (const [n, what, edit, refuse] of cases) {
      const [head, body, right] = files[n]; let j = Buffer.from(edit(head).slice(0, -1)); j = Buffer.concat([j, Buffer.from(',"crc":' + Z.crc32(j) + '}')]);
      const z = Z.zstdCompressSync(j, { pledgedSrcSize: j.length }), b = Buffer.alloc(12); b.write('F4D1', 'latin1'); b.writeUInt32LE(z.length, 4); b.writeUInt32LE(j.length, 8); const u = Buffer.concat([b, z, body]); fs.writeFileSync(f, u);
      let m = '', out = ''; try { const t = L.open(u); try { out = Buffer.from(t.csv()).toString('latin1'); } finally { t.close(); } } catch (e) { m = e.message; }
      const g = run(go, ['csv', f], { encoding: 'latin1' }), p = run('python3', [path.join(M, 'python/lfcp4.py'), 'csv', f], { encoding: 'latin1' });
      for (const [who, x, o] of [['page build', m, out], ['Go', g.err, g.out], ['Python', p.err, p.out]]) check(what + ', ' + who, refuse ? /damaged file: /.test(x) && !/newer reader|Traceback|panic/.test(x) : !x && o === right, x || (refuse ? 'was read' : 'other values'));
    }
  }
  { // a made-up wrong file: numbers that are not whole seconds stored as dates. Every reader must refuse it, not show them
    const f = path.join(S, 'bad-date.f4d'); let m = ''; try { const t = L.open(fs.readFileSync(f)); try { t.csv(); } finally { t.close(); } } catch (e) { m = e.message; } check('wrong dates, page build', /packing does not fit its type/.test(m), m);
    const g = run(go, ['csv', f]), p = run('python3', [path.join(M, 'python/lfcp4.py'), 'csv', f]); check('wrong dates, Go', g.code === 1 && /packing does not fit/.test(g.err), g.err); check('wrong dates, Python', p.code === 1 && /packing does not fit/.test(p.err), p.err);
  }
  { // one version everywhere (versions.py does not look into the python and go folders)
    const v = require('../../../modules.json').modules.find(m => m.id === 'lfcp-readers').version, at = f => (/Version (\d+\.\d+\.\d+)/.exec(fs.readFileSync(path.join(M, f), 'utf8').slice(0, 1500)) || [])[1];
    for (const f of ['README.md', 'python/lfcp4.py', 'go/lfcp4.go', 'web/lfcp-readers.src.js', 'web/lfcp-readers.js']) check('version in ' + f, at(f) === v, at(f) + ', modules.json says ' + v); check('version in the page', L.version === v);
  }
  fs.rmSync(T, { recursive: true, force: true });
  console.log('lfcp-readers: ' + ok + ' of ' + (ok + bad) + ' checks passed; ' + names.length + ' sample files, ' + cells.toLocaleString('en-US') + ' cells each way; damaged files: ' + refused + ' refused, ' + same + ' read the same');
  process.exit(bad ? 1 : 0);   // the Go part keeps running until the process ends
})().catch(e => { console.log('FAIL', e); process.exit(1); });
