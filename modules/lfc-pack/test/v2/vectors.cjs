// Copyright (c) 2026 LFC Foundry. MIT License.
// Format 2 test files for the Python and Go readers: writes <dir>/<name>.lfc and <name>.want.json (what every reader
// must give back), and checks this copy of lfc-pack reads them back the same. A wanted column is
// { kind: 'num' | 'text', v: [...] } with numbers as the 16 hex digits of their float64 bits (null = empty, which is NaN
// in a number column) and text as strings (null = empty). mj-*.bin are memory-compression containers of one Float64Array
// (the number pages of format 2), with mj-*.want.json { v: [...] } in the same number form.
// The files are made fresh on each run (about 30 MB with the wanted values), so nothing large sits in the repository.
// node modules/lfc-pack/test/v2/vectors.cjs <dir>          write the files, then check this copy reads them back
// node modules/lfc-pack/test/v2/vectors.cjs <dir> check    only check the files already in <dir>
'use strict';
const fs = require('fs'), path = require('path');
const LP = require('../../lfc-pack.js'), T = LP.tables;
const DIR = process.argv[2], CHECK = process.argv[3] === 'check';
const hex = (x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); return Buffer.from(b).reverse().toString('hex'); };
function wantOf(cols) {
  const o = {};
  for (const k in cols) {
    const c = cols[k], num = ArrayBuffer.isView(c);
    o[k] = { kind: num ? 'num' : 'text', v: Array.from(c, (x) => num ? (x !== x ? null : hex(x)) : (x === undefined ? null : x)) };
  }
  return o;
}
let s = 3; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
function table(n, opts) {
  opts = opts || {};
  const CITY = ['Detroit', 'Lansing', 'Flint', 'Grand Rapids', 'Ann Arbor', 'Traverse City', 'Kalamazoo', 'Marquette', 'Saginaw', 'Muskegon'];
  const c = { raw: new Float64Array(n), pa: [], pb: [], pc: [], pd: new Float64Array(n), grp: new Float64Array(n), gname: [], id: new Float64Array(n), price: new Float64Array(n), temp: new Float64Array(n), odd: new Float64Array(n), zip: [], city: [], state: [], region: [], note: [], tag: [], sorted: [] };
  for (let i = 0; i < n; i++) {
    c.raw[i] = i % 23 === 0 ? NaN : r() * r() * 1e300 * (r() < 0.5 ? -1 : 1);
    const pa = (r() * 12) | 0, pb = (r() * 9) | 0; c.pa.push('color-' + pa); c.pb.push('size-' + pb); c.pc.push(i % 211 === 7 ? 'odd one' : 'Product line ' + ((pa * 3 + pb * 5) % 11) + ' ' + 'xyzw'.repeat(1 + (pa + pb) % 5)); const g = (r() * 500) | 0; c.grp[i] = i % 307 === 4 ? NaN : g; c.gname.push(i % 307 === 4 ? null : 'Group ' + g + ' of the made-up catalog, shelf ' + (g * 31 % 97)); c.pd[i] = i % 211 === 9 ? 0.5 : Math.round(Math.sin(((pa * 3 + pb * 5) % 11) * 13.37 + 0.1) * 123456789) / 1000;
    c.id[i] = 5000000000 + i * 7 - (i % 3);
    c.price[i] = i % 53 === 0 ? NaN : Math.round(r() * 1e7) / 100;
    c.temp[i] = Math.round((20 + 10 * Math.sin(i / 300) + r()) * 10) / 10;
    c.odd[i] = i === 1 ? -0 : i === 2 ? Infinity : i === 3 ? -Infinity : i === 4 ? 2 ** 60 + 2048 : i % 41 === 0 ? NaN : Math.round((r() - 0.5) * 1e12) / 100;
    const z = (r() * 700) | 0; c.zip.push(String(48100 + z)); c.city.push(CITY[z % 10]);
    const st = ['MI', 'OH', 'IN', 'WI'][(z >> 2) % 4]; c.state.push(i % 997 === 5 ? 'ON' : st);
    c.region.push(st + '-' + CITY[z % 10].slice(0, 3));
    c.note.push(i % 11 === 0 ? null : i % 17 === 0 ? '' : 'Note ' + i + (i % 5 === 0 ? ' caf\u00e9 \u4e2d\u6587 \ud83d\ude00 \u00ff' : ' ref ' + ((r() * 1e9) | 0)));
    c.tag.push(i % 19 === 0 ? null : 'tag-' + ((r() * (opts.manyWords || 300)) | 0));
    c.sorted.push('k' + String((i * 2654435761 >>> 0) % 5000).padStart(5, '0'));
  }
  return c;
}
function mjVectors() {
  const M = require('../../../memory-compression/memory-compression.js'), out = {};   // the full module: these test files hold forms lfc-pack only reads
  const smooth = Float64Array.from({ length: 1000 }, (_, i) => i * 1.25 + (i % 7));
  const dec = Float64Array.from({ length: 70000 }, (_, i) => i % 97 === 0 ? NaN : Math.round(Math.sin(i / 50) * 100000) / 100);
  const tiny = Float64Array.from([1.5, NaN, -0, 3]);
  const rnd = Float64Array.from({ length: 3000 }, () => r() * 1e9);
  out['mj-smooth'] = [M.pack(smooth, { mode: 'balanced' }), smooth];
  out['mj-decimals'] = [M.pack(dec, { mode: 'balanced' }), dec];
  out['mj-tiny'] = [M.pack(tiny, { mode: 'balanced' }), tiny];
  out['mj-random'] = [M.pack(rnd, { mode: 'balanced' }), rnd];
  // memory-compression 2.x picker columns (lfc-pack 1.2.0 Python and Go readers): every block way, stored bare (count first)
  const PK = M.picker, N = 20000, F = (f) => Float64Array.from({ length: N }, (_, i) => f(i));
  const pk = {
    'ints-div': F(() => Math.floor(r() * 2 ** 40)), 'ints-for': F(() => Math.floor(r() * 100)), 'ints-rle': F((i) => Math.floor(i / 37) % 5),
    'ints-dict': F(() => [17, 123456789, -5, 99999][Math.floor(r() * 4)]), 'ints-pfor': F(() => r() < 0.01 ? Math.floor(r() * 1e12) : Math.floor(r() * 256)),
    'ints-delta': F((i) => 1e9 + i * 13 + Math.floor(r() * 3)), 'ints-delta2': F((i) => i * i), 'ints-dec': F(() => Math.floor(r() * 1000) * 10 ** Math.floor(r() * 8)),
    'ints-lb': F((i) => [5, 900000001, 123, 77777, 31337, 8][(i * 31 + Math.floor(i / 100)) % 6] * 1000 + Math.floor(i / 3000)), 'ints-eg': F(() => Math.floor(Math.exp(r() * 30)) * (r() < 0.5 ? -1 : 1)),
    'ints-const': F(() => 42), alp: F(() => Math.round(r() * 1e6) / 100), fdict: F(() => [Math.PI, Math.E, Math.SQRT2, 1 / 3, 1 / 7][Math.floor(r() * 5)]),
    planes: F(() => r() * 1e300), 'planes-xor': F((i) => 1e5 + i * 1e-9 + r() * 1e-12), specials: F((i) => i % 50 === 0 ? NaN : i % 77 === 0 ? -0 : i % 91 === 0 ? Infinity : r() * 1e-300),
    short: Float64Array.from({ length: 1500 }, () => r() * 1e5), tiny: Float64Array.from({ length: 300 }, () => Math.floor(r() * 1000))
  };
  for (const k in pk) out['mj-pk-' + k] = [PK.pack(pk[k], { format: 2 }), pk[k]];
  out['mj-small-mode'] = [M.pack(smooth, { mode: 'small' }), smooth];
  out['mj-ints'] = [M.pack(Float64Array.from({ length: 5000 }, (_, i) => (i * 37) % 1000), { mode: 'balanced' }), null];
  out['mj-ints'][1] = Float64Array.from({ length: 5000 }, (_, i) => (i * 37) % 1000);
  return out;
}
function streamFile(cols, spec) {
  const w = T.writer(spec), parts = [], n = cols[spec.columns[0].name].length;
  for (let o = 0; o < n; o += 25000) { const ch = {}; for (const c of spec.columns) ch[c.name] = ArrayBuffer.isView(cols[c.name]) ? cols[c.name].subarray(o, Math.min(n, o + 25000)) : cols[c.name].slice(o, Math.min(n, o + 25000)); parts.push(...w.push(ch)); }
  parts.push(...w.finish());
  return Buffer.concat(parts.map((x) => Buffer.from(x.buffer, x.byteOffset, x.length)));
}
(async () => {
  await LP.init();
  const files = {};
  if (!CHECK) {
    // 1) one page, every encoding: numbers (plain, whole-number differences, memory-compression), word lists (sorted and
    //    first-seen), plain text, single and pair links with rule-breaking rows, -0, Infinity, NaN, non-ASCII text
    { let q = 909 >>> 0, k = 1, v = 0; const rr = () => (q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296, bc = { b: new Float64Array(20000) };   // 1.7.0: a bursty walk that uses memory-compression 4.0.0's context table pages (V3 kind 9)
      for (let i = 0; i < 20000; i++) { if (rr() < 0.01) k = k > 1 ? 1 : 1000; v += Math.round((rr() - 0.5) * k); bc.b[i] = v; } files.ctx = [T.pack(bc), bc]; }
    const a = table(3000); files.basic = [T.pack(a, { pairs: true, app: { title: 'basic', n: 1 } }), a];
    // 2) more than one 65,536-row page in every column
    const b = table(70000, { manyWords: 2000 }); files.pages = [T.pack(b, { pairs: true }), b];
    // 2b) pair links and chains, asked for through a remembered plan: pd and pc from (pa, pb), region from zip, city
    //     from region (a linked source), state from (region, pa)
    const pp = table(70000), pn = Object.keys(pp), ix = (k) => pn.indexOf(k);
    const plan = { names: pn.join('\u0000'), links: [[ix('pd'), ix('pa'), ix('pb')], [ix('pc'), ix('pd')], [ix('gname'), ix('grp')], [ix('region'), ix('zip')], [ix('city'), ix('region')], [ix('state'), ix('region'), ix('pa')]] };
    files.pairs = [T.pack(pp, { plan }), pp];
    // 2c) row templates (format 2.1): text made from other text columns of the same row, over two pages, with rows that
    //     keep their own text, nulls, non-ASCII text, a source used twice in one row, the marks the writer avoids, and an
    //     edit that changes a source cell and a templated cell
    const tn = 70000, tt = { code: [], id: [], name: [], url: [], key: [], raw: [] };
    for (let i = 0; i < tn; i++) {
      const id = 'A' + (100000 + i * 7), code = ['\u00e9t\u00e9', 'XY', 'ZQ'][i % 3], nm = 'Firm ' + (i % 997) + (i % 5 ? '' : ' \u4e2d');
      tt.code.push(code); tt.id.push(i % 301 === 0 ? null : id); tt.name.push(nm);
      tt.url.push(i % 401 === 0 ? null : i % 97 === 0 ? 'https://example.org/other/' + i : 'https://example.org/award/' + (tt.id[i] || 'none') + '/');
      tt.key.push(i % 211 === 0 ? 'K\u0001' + i : 'K_' + (tt.id[i] || 'x') + '_' + code + (i % 2 ? '_' + code : ''));
      tt.raw.push(i % 89 === 0 ? nm.toUpperCase() : nm);
    }
    const ft = T.pack(tt, { templates: true });
    if (!T.describe(ft).some((d) => /^template/.test(d.enc))) throw new Error('vectors: no row template was made');
    files.templates = [ft, tt];
    const te2 = T.edit(ft), tw = {}; for (const k in tt) tw[k] = tt[k].slice();
    te2.set('id', 3, 'B999'); tw.id[3] = 'B999'; te2.set('url', 5, 'changed'); tw.url[5] = 'changed'; files.tedited = [te2.save(), tw];
    // 2d) date-time columns (format 2.2, since 1.6.0): every form (T or space; no fraction, 3 or 6 digits), nulls, two
    //     pages, whole seconds (stored as seconds), a leap day, and the same text given as bytes
    const dn = 70000, dt = { ms: [], sp: [], s19: [], s19sp: [], us: [], ussp: [], sec: [], usec: [] };
    for (let i = 0; i < dn; i++) {
      const t = 1709164800000 + i * 61001 + (i % 7) * 13, iso = new Date(t).toISOString().slice(0, 23), nul = i % 97 === 5;
      dt.ms.push(nul ? null : iso); dt.sp.push(iso.replace('T', ' ')); dt.s19.push(iso.slice(0, 19)); dt.s19sp.push(nul ? null : iso.slice(0, 19).replace('T', ' '));
      dt.us.push(iso + String(i % 1000).padStart(3, '0')); dt.ussp.push(nul ? null : (iso + '456').replace('T', ' ')); dt.sec.push(iso.slice(0, 19) + '.000'); dt.usec.push(nul ? null : iso.slice(0, 19).replace('T', ' ') + '.000000');
    }
    const fd = T.pack(dt);
    if (!T.describe(fd).every((d) => d.enc === 'date-time')) throw new Error('vectors: a date column was not stored as date-times: ' + T.describe(fd).map((d) => d.name + ':' + d.enc).join(' '));
    files.dates = [fd, dt];
    const tb = (a) => { const bs = Buffer.from(a.join('')), st = new Int32Array(a.length), en = new Int32Array(a.length); let o = 0; a.forEach((v, i) => { st[i] = o; o += v.length; en[i] = o; }); return { bytes: new Uint8Array(bs), start: st, end: en }; };
    const db = { sp: tb(dt.sp), us: tb(dt.us) }, fdb = T.pack(db);
    if (!T.describe(fdb).every((d) => d.enc === 'date-time')) throw new Error('vectors: date text given as bytes was not stored as date-times');
    files.datebytes = [fdb, { sp: dt.sp, us: dt.us }];
    // 2e) text that starts with the byte order mark U+FEFF (1.8.9): first value of each page, with nulls, in a word list and in front of every value
    const mk = '\uFEFF', mn = 66000, mt = { first: [], nulls: [], words: [], every: [] };
    for (let i = 0; i < mn; i++) { const h = (Math.imul(i + 1, 2654435761) >>> 0).toString(36); mt.first.push((i % 65536 ? '' : mk) + 'row ' + h); mt.nulls.push(i % 9 === 4 ? null : (i % 65536 ? '' : mk) + 'r' + h); mt.words.push(mk + 'word ' + i % 700); mt.every.push(mk + h); }
    files.marks = [T.pack(mt), mt];
    // 3) edits saved in the packed state (patched rows, a source column changed)
    const c = table(5000), f0 = T.pack(c), ed = T.edit(f0), cw = {}; for (const k in c) cw[k] = ArrayBuffer.isView(c[k]) ? Float64Array.from(c[k]) : c[k].slice();
    ed.set('zip', 7, '99999'); cw.zip[7] = '99999'; ed.set('price', 0, 123.5); cw.price[0] = 123.5; ed.set('note', 1, null); cw.note[1] = null; ed.set('city', 9, 'Brand New Town'); cw.city[9] = 'Brand New Town'; ed.set('odd', 4999, -7); cw.odd[4999] = -7;
    let f1 = ed.save(); ed.set('tag', 20, 'tag-new'); cw.tag[20] = 'tag-new'; f1 = ed.save(); files.edited = [f1, cw];
    // 4) a stream file (pages written as they fill)
    const d = table(70000), spec = { columns: [{ name: 'id', type: 'whole', bits: 53 }, { name: 'price', type: 'decimal', scale: 2 }, { name: 'city', type: 'label' }, { name: 'note', kind: 'text' }, { name: 'temp', kind: 'num' }], app: { stream: true } };
    const dc = { id: d.id, price: d.price, city: d.city, note: d.note, temp: d.temp }; files.stream = [streamFile(dc, spec), dc];
    // 4b) (2.0) a format 3 stream with a link (text that follows a word-list column, a few rows breaking it), word codes as
    //     steps (labels in runs), sorted new words (many on page 1), a few-word label and numbers
    { const sn = 140000, s3 = { grp: [], gname: [], small: [], v: new Float64Array(sn) };
      for (let i = 0; i < sn; i++) { const g = i >> 8; s3.grp.push(i % 997 === 3 ? null : 'g' + g); s3.gname.push(i % 509 === 0 ? 'odd ' + i : 'Name \u00e9 ' + (g * 7919 % 100003)); s3.small.push(['a', 'b', 'c', 'd', 'e'][i % 5]); s3.v[i] = i % 211 === 0 ? NaN : i * 0.5; }
      const sp3 = { columns: [{ name: 'grp', kind: 'text' }, { name: 'gname', kind: 'text' }, { name: 'small', type: 'label' }, { name: 'v', kind: 'num' }], app: { stream: true } };
      files.stream3 = [streamFile(s3, sp3), s3]; }
    // 5) one file, several parts
    const e = { a: Float64Array.from([1, 2, 3]), t: ['x', null, '\u00e9'] }, e2 = { b: ['p', 'q', 'p'], n: Float64Array.from([NaN, -0, 5]) };
    files.parts = [T.packFile({ tables: { main: e, extra: e2 }, docs: { cfg: { zoom: 2, names: ['a', '\u00e9'], nested: { ok: true, n: null } } }, blobs: { raw: new Uint8Array([9, 8, 7, 0, 255]) } }), e];
    // 6) (2.0) long text stored as it is at Save (300+ characters a value: non-ASCII, a pair of surrogates, nulls, a repeat)
    //    and the same table after the idle repack (squeezed)
    { const lt = { id: new Float64Array(3000), body: [] };
      for (let i = 0; i < 3000; i++) { lt.id[i] = i * 3; lt.body.push(i % 113 === 7 ? null : i % 500 === 9 ? lt.body[0] : 'Article ' + i + ' \u00e9t\u00e9 \ud83d\ude00 ' + 'lorem ipsum dolor sit amet '.repeat(12 + i % 5) + (i % 2 ? '\u4e2d\u6587' : '')); }
      const lr = T.pack(lt), lq = T.pack(lt, { pairs: true });
      if (!(lr.length > lq.length * 2)) throw new Error('vectors: long text was not stored as it is at Save');
      files.longraw = [lr, lt]; files.longrepack = [lq, lt]; }
    // 7) (2.0) rows inserted and deleted while packed (row order, feature 21), over two pages
    { const ro = table(70000), ed = T.edit(T.pack(ro)), rw = {}; for (const k in ro) rw[k] = Array.from(ro[k]);
      const ins = (at, m) => { const add = {}; for (const k in ro) { add[k] = []; for (let q = 0; q < m; q++) { const v = ro[k][(at * 7 + q * 13) % 70000]; add[k].push(v === undefined ? null : v); } } ed.insertRows(at, add); for (const k in ro) rw[k].splice(at, 0, ...add[k]); };
      const del = (at, m) => { ed.deleteRows(at, m); for (const k in ro) rw[k].splice(at, m); };
      ins(0, 3); del(10, 40); ins(65530, 20); del(69000, 500); ins(rw.id.length, 7);
      const want = {}; for (const k in rw) want[k] = ArrayBuffer.isView(ro[k]) ? Float64Array.from(rw[k], (v) => v === null ? NaN : v) : rw[k];
      files.roworder = [ed.save(), want]; }
    // 8) (2.0) quickOpen: numbers any row of which is read alone, text and word codes squeezed value by value (features 23, 24), two pages
    { const qt = table(70000); qt.talk = []; qt.place = []; const w = ['bright', 'light', 'moving', 'slowly', 'over', 'the', 'lake', '\u00e9t\u00e9', 'orbs', '\ud83d\ude80'];
      for (let i = 0; i < 70000; i++) { let t = ''; for (let q = (r() * 9) | 0; q >= 0; q--) t += w[(r() * 10) | 0] + ' '; qt.talk.push(i % 61 === 3 ? null : i % 5000 === 9 ? t.repeat(40) : t); qt.place.push('town ' + ((r() * 700) | 0)); }
      const fq = T.pack(qt, { quickOpen: true }), hq = T._core.open(fq), tag = (k) => hq.cols.find((c) => c.name === k).e.refs.map((x) => String.fromCharCode(...fq.subarray(x[0], x[0] + 4))).join();
      if (!/SQT1/.test(tag('talk')) || !/SQC1/.test(tag('place'))) throw new Error('vectors: quickOpen text or codes were not squeezed');
      files.quickopen = [fq, qt]; }
    // (2.0, feature 25) date-times that end in Z or lie before 1970, every form, ordinary and quickOpen
    { const nz = 6000, dz = {}, day = 86400000, F = { sec: (t) => t.slice(0, 19), ms: (t) => t, us: (t, i) => t + String(i * 37 % 1000).padStart(3, '0'), whole: (t) => t.slice(0, 19) + '.000000' };
      for (const k in F) for (const z of ['', 'Z']) for (const old of [0, 1]) dz[k + z + old] = Array.from({ length: nz }, (_, i) => i % 97 === 5 ? null : (() => { const t = new Date((old ? k === 'us' || k === 'whole' ? -9e12 : -62135596800000 + (i === 0 ? 0 : day) : 0) + (i === 0 ? 0 : Math.floor(r() * (k === 'us' || k === 'whole' ? old ? 1.7e13 : 9e12 : 2.5e14)))).toISOString().slice(0, 23); return F[k](t, i) + z; })());
      dz.space = dz.msZ1.map((x) => x && x.replace('T', ' ')); dz.spaceUs = dz.usZ1.map((x) => x && x.replace('T', ' '));
      files.datez = [T.pack(dz), dz]; files['datez-quick'] = [await T.packParallel(dz, { quickOpen: true }), dz]; }
    fs.mkdirSync(DIR, { recursive: true });
    for (const k in files) {
      fs.writeFileSync(path.join(DIR, k + '.lfc'), files[k][0]);
      const w = { columns: wantOf(files[k][1]) };
      if (k === 'parts') w.parts = { tables: { extra: wantOf(e2) }, docs: { cfg: { zoom: 2, names: ['a', '\u00e9'], nested: { ok: true, n: null } } }, blobs: { raw: '09080700ff' } };
      fs.writeFileSync(path.join(DIR, k + '.want.json'), JSON.stringify(w));
      console.log(k, files[k][0].length + ' bytes', T.isStream(files[k][0]) ? 'stream' : T.describe(files[k][0]).map((x) => x.name + ':' + x.enc).join(' '), T.isStream(files[k][0]) ? '' : 'sorted word lists: ' + T.open(files[k][0]).cols.filter((x) => !x.link && x.e.enc === 8).map((x) => x.name + '=' + x.e.params[3]).join(' '));
    }
    const mj = mjVectors();
    for (const k in mj) { fs.writeFileSync(path.join(DIR, k + '.bin'), mj[k][0]); fs.writeFileSync(path.join(DIR, k + '.want.json'), JSON.stringify({ v: Array.from(mj[k][1], (x) => x !== x ? null : hex(x)) })); console.log(k, mj[k][0].length + ' bytes', String.fromCharCode(mj[k][0][0], mj[k][0][1]), 'tag', mj[k][0][6] === 14 || mj[k][0][6] === 20 ? mj[k][0][6] : '?'); }
  }
  // check: this copy reads every file back as wanted
  let bad = 0, n = 0;
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.lfc')).sort()) {
    const b = new Uint8Array(fs.readFileSync(path.join(DIR, f))), want = JSON.parse(fs.readFileSync(path.join(DIR, f.replace(/\.lfc$/, '.want.json')), 'utf8'));
    const got = wantOf(T.isStream(b) ? T.readStream(b) : T.readAll(b)); n++;
    if (JSON.stringify(got) !== JSON.stringify(want.columns)) { bad++; console.log('DIFF', f); }
    if (want.parts) { const of = T.openFile(b); if (JSON.stringify(wantOf(T.readAll(of.table('extra')))) !== JSON.stringify(want.parts.tables.extra) || JSON.stringify(of.doc('cfg')) !== JSON.stringify(want.parts.docs.cfg) || Buffer.from(of.blob('raw')).toString('hex') !== want.parts.blobs.raw) { bad++; console.log('DIFF parts', f); } }
  }
  const M = require('../../../memory-compression/memory-compression.js');
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.bin')).sort()) {
    const raw = new Uint8Array(fs.readFileSync(path.join(DIR, f))), wv = JSON.parse(fs.readFileSync(path.join(DIR, f.replace(/\.bin$/, '.want.json')), 'utf8')).v;
    const got = Array.from(f.startsWith('mj-pk-') ? M.picker.unpack(raw, wv.length) : M.unpack(raw), (x) => x !== x ? null : hex(x)); n++;
    if (JSON.stringify(got) !== JSON.stringify(JSON.parse(fs.readFileSync(path.join(DIR, f.replace(/\.bin$/, '.want.json')), 'utf8')).v)) { bad++; console.log('DIFF', f); }
  }
  console.log('format 2 vectors: checked ' + n + ' files, bad ' + bad);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
