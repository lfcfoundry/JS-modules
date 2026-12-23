#!/usr/bin/env node
// lfc-pack format 2 tables in one real browser: pass/fail checks only (no timing). Copyright (c) 2026 LFC Foundry. MIT License.
// Saves made-up tables (numbers, whole numbers, words, long text, nulls, -0, Infinity, non-ASCII text, a column decided by
// another, more than one 65,536-row page, row templates) on helper threads with packColumnsParallel and on this thread with tables.pack,
// then checks every value read back through tables.readAll, tables.read, tables.readRows, unpackColumns,
// unpackColumnsParallel and unpackRows, the head facts, sortKeys, an edit save, a stream file (written in pieces, read whole
// and fed in pieces), a file with extra parts, and that the format 1 readers refuse a format 2 file with a plain message.
// Run: node tests/lfc-pack-v2-browser.js <chromium|firefox|webkit> [out.json]
'use strict';
const fs = require('fs'), path = require('path'), T = require('../tools/test-runner/runner.js');
const SRC = fs.readFileSync(path.resolve(__dirname, '../modules/lfc-pack/lfc-pack.js'));
T.main(async (b, which, outFile) => {
  const srv = await T.serve({ '/p.html': '<!doctype html><meta charset=utf-8><script src="/lfc-pack.js"></script>', '/lfc-pack.js': { body: SRC, type: 'text/javascript' } });
  const p = await b.newPage(); await p.goto(srv.base + '/p.html');
  const res = await p.evaluate(async () => {
    const J = window.LfcPack, Tb = J.tables, bad = [], log = [];
    const same = (a, b) => (Object.is(a, b) || a === b) || ((a === null || a === undefined || (typeof a === 'number' && a !== a)) && (b === null || b === undefined || (typeof b === 'number' && b !== b)));
    function check(label, got, want, from) {
      from = from || 0; let miss = 0, first = '';
      for (let i = 0; i < got.length; i++) if (!same(got[i], want[from + i])) { if (!miss) first = i + ': ' + got[i] + ' vs ' + want[from + i]; miss++; }
      if (got.length !== Math.min(want.length - from, got.length) || miss) bad.push(label + ': ' + miss + ' values differ (first ' + first + ')');
    }
    try {
      await J.init();
      if (J.apiVersion !== 1) bad.push('apiVersion is ' + J.apiVersion);
      // a made-up table: 140,000 rows (3 pages)
      let s = 11; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      const n = 140000, CITY = ['Detroit', 'Lansing', 'Flint', 'Grand Rapids', 'Ann Arbor', 'Traverse City', 'Kalamazoo', 'Marquette'], ST = ['MI', 'OH', 'IN'];
      const id = new Float64Array(n), price = new Float64Array(n), qty = new Float64Array(n), odd = new Float64Array(n), city = [], state = [], zip = [], note = [], word = [];
      for (let i = 0; i < n; i++) {
        id[i] = 1000000 + i * 3; price[i] = i % 97 === 0 ? NaN : Math.round(r() * 100000) / 100; qty[i] = (r() * 40) | 0;
        odd[i] = i === 5 ? -0 : i === 6 ? Infinity : i === 7 ? -Infinity : i % 50 === 0 ? NaN : r() * 1e6 - 5e5;
        const z = (r() * 600) | 0; zip.push(String(48000 + z)); city.push(CITY[z % 8]); state.push(i % 1000 === 3 ? ST[(z + 1) % 3] : ST[z % 3]);
        note.push(i % 13 === 0 ? null : 'Order ' + i + (i % 7 === 0 ? ' café 中文 😀' : ' plain text ' + ((r() * 1e9) | 0)));
        word.push(i % 31 === 0 ? null : i % 29 === 0 ? '' : 'w' + ((r() * 9000) | 0));
      }
      const want = { id, price, qty, odd, city, state, zip, note, word };
      const cols = () => ({ id: Float64Array.from(id), price: Float64Array.from(price), qty: Float64Array.from(qty), odd: Float64Array.from(odd), city: city.slice(), state: state.slice(), zip: zip.slice(), note: note.slice(), word: word.slice() });
      const f1 = await J.packColumnsParallel(cols(), { app: { title: 'made-up' } }), f2 = Tb.pack(cols(), { pairs: true });
      if (!Tb.isTableFile(f1) || !Tb.isTableFile(f2)) bad.push('packColumnsParallel or tables.pack did not write format 2');
      log.push('sizes: helpers ' + f1.length + ', one thread with pairs ' + f2.length);
      const links = Tb.describe(f1).filter((d) => d.enc.indexOf('link') === 0).map((d) => d.name + ' ' + d.enc);
      log.push('links: ' + (links.join('; ') || 'none'));
      for (const [label, f] of [['helpers', f1], ['one thread', f2]]) {
        const all = Tb.readAll(f); for (const k in want) check(label + ' readAll ' + k, all[k], want[k]);
        const h = Tb.open(f); for (const k in want) { check(label + ' read ' + k, Tb.read(f, k, h), want[k]); check(label + ' readRows ' + k, Tb.readRows(f, k, 65530, 65600, h), want[k], 65530); check(label + ' readRows start ' + k, Tb.readRows(f, k, 0, 50, h), want[k]); }
        const u1 = J.unpackColumns(f)[0]; if (u1.n !== n) bad.push(label + ' unpackColumns n'); for (const k in want) check(label + ' unpackColumns ' + k, u1.cols[k], want[k]);
        const u2 = await J.unpackColumnsParallel(f, { keys: ['city', 'odd'] }); check(label + ' unpackColumnsParallel city', u2.city, want.city); check(label + ' unpackColumnsParallel odd', u2.odd, want.odd);
      }
      const rows = J.unpackRows(f1); if (rows.length !== n || rows[13].note !== null || rows[1].city !== city[1] || !Object.is(rows[5].odd, -0)) bad.push('unpackRows');
      // head facts match the data
      const hd = Tb.head(f1), hc = {}; hd.cols.forEach((c) => { hc[c.name] = c; });
      if (hd.rows !== n || hd.mode !== 'static' || !hd.app || hd.app.title !== 'made-up') bad.push('head rows/mode/app');
      if (hc.id.min !== id[0] || hc.id.max !== id[n - 1] || hc.id.sorted !== 'ascending' || hc.id.typeName !== 'whole') bad.push('head id facts ' + JSON.stringify(hc.id));
      if (hc.city.distinct !== 8 || hc.note.nulls !== Math.ceil(n / 13)) bad.push('head city distinct / note nulls');
      // sortKeys order the words like JavaScript's < does
      const sk = Tb.sortKeys(f1, 'city'); if (sk) { for (let i = 1; i < 2000; i++) { const a = city[i - 1], c = city[i]; if ((sk.keys[i - 1] < sk.keys[i]) !== (a < c)) { bad.push('sortKeys order at ' + i); break; } } }
      // edit in the packed state, then save
      const ed = Tb.edit(f1); ed.set('city', 10, 'Brand New Town'); ed.set('price', 0, 1.25); ed.set('note', 1, null); ed.set('zip', 70000, '99999');
      const f3 = ed.save(), w3 = { city: city.slice(), price: Float64Array.from(price), note: note.slice(), zip: zip.slice() }; w3.city[10] = 'Brand New Town'; w3.price[0] = 1.25; w3.note[1] = null; w3.zip[70000] = '99999';
      const a3 = Tb.readAll(f3); for (const k in w3) check('edit ' + k, a3[k], w3[k]); check('edit untouched state', a3.state, state);
      check('edit readRows zip', Tb.readRows(f3, 'zip', 69990, 70010), w3.zip, 69990);
      // stream: written in pieces, read whole, and fed in odd-sized pieces
      const wr = Tb.writer({ columns: [{ name: 'id', type: 'whole', bits: 32 }, { name: 'price', type: 'decimal', scale: 2 }, { name: 'city', type: 'label' }, { name: 'note', kind: 'text' }] }), parts = [];
      for (let o = 0; o < n; o += 30000) { const e = Math.min(n, o + 30000); parts.push(...wr.push({ id: id.subarray(o, e), price: price.subarray(o, e), city: city.slice(o, e), note: note.slice(o, e) })); }
      parts.push(...wr.finish()); let tot = 0; parts.forEach((x) => { tot += x.length; }); const sf = new Uint8Array(tot); let q = 0; parts.forEach((x) => { sf.set(x, q); q += x.length; });
      if (!Tb.isTableFile(sf) || !Tb.isStream(sf)) bad.push('stream file flags');
      const sa = Tb.readStream(sf); for (const k of ['id', 'price', 'city', 'note']) check('stream readAll ' + k, sa[k], want[k]);
      const sv = J.unpackColumns(sf)[0]; check('stream unpackColumns city', sv.cols.city, city);
      let got = 0; const rd = Tb.reader((cs, start) => { check('stream reader city @' + start, cs.city, city, start); got += cs.city.length; });
      for (let o = 0; o < sf.length; o += 77777) rd.feed(sf.subarray(o, Math.min(sf.length, o + 77777)));
      if (got !== n) bad.push('stream reader saw ' + got + ' rows');
      const fin = wr.finalHead(), sh = Tb.head(fin); if (sh.rows !== n || !sh.final) bad.push('stream final head');
      // row templates (1.1.0): text made from other columns of the same row, found when asked (or in an idle repack)
      const tc = cols(); tc.ref = Array.from(id, (x) => 'R' + x); tc.url = tc.ref.map((x, i) => i % 101 === 0 ? null : i % 53 === 0 ? 'own text ' + i : 'https://example.org/ref/' + x + '/' + city[i]); tc.key = tc.ref.map((x, i) => 'K_' + x + '_' + zip[i]);
      const ft = Tb.pack(tc, { templates: true }), ftp = await J.packColumnsParallel(tc, { templates: true }), tmd = Tb.describe(ftp).filter((d) => /^template/.test(d.enc));
      if (!tmd.length) bad.push('no row template was made'); log.push('templates: ' + tmd.map((d) => d.name + ' ' + d.enc).join('; '));
      for (const [label, f] of [['templates one thread', ft], ['templates helpers', ftp]]) {
        const all = Tb.readAll(f); for (const k in tc) check(label + ' readAll ' + k, all[k], tc[k]);
        check(label + ' readRows url', Tb.readRows(f, 'url', 65530, 65600), tc.url, 65530); check(label + ' read url', Tb.read(f, 'url'), tc.url);
      }
      if (Tb.pack(tc).length <= ft.length) bad.push('templates did not make the file smaller');
      const te = Tb.edit(ftp); te.set('zip', 2, '00000'); te.set('url', 4, 'edited url'); const tf = te.save(), tw = tc.url.slice(); tw[4] = 'edited url';
      const ta = Tb.readAll(tf); check('templates edit url', ta.url, tw); if (ta.zip[2] !== '00000') bad.push('templates edit zip');
            // one file, several parts
      const pf = Tb.packFile({ tables: { main: { a: Float64Array.from([1, 2, 3]), t: ['x', null, 'z'] }, extra: { b: ['p', 'q'] } }, docs: { cfg: { zoom: 2, names: ['a', 'é'] } }, blobs: { raw: new Uint8Array([9, 8, 7]) } });
      const of = Tb.openFile(pf); if (JSON.stringify(of.tables()) !== '["extra"]' || of.doc('cfg').names[1] !== 'é' || of.blob('raw')[2] !== 7 || Tb.readAll(of.table('extra')).b[1] !== 'q' || Tb.readAll(pf).t[2] !== 'z') bad.push('packFile / openFile');
      // open() reads both formats since 2.0; the other format 1 readers refuse a format 2 file with a plain message; format 1 still works
      { const h = J.open(f1); if (!h || typeof h !== 'object') bad.push('open() gave nothing for a format 2 file'); }
      for (const fn of ['unpack', 'info', 'summary']) { try { J[fn](f1); bad.push(fn + '() did not refuse a format 2 file'); } catch (e) { if (!/format 2/.test(e.message)) bad.push(fn + '() refused with: ' + e.message); } }
      const v1 = await J.packColumnsParallel({ a: Float64Array.from([1, 2, 3]) }, { format: 1 }); if (Tb.isTableFile(v1) || J.unpackColumns(v1)[0].cols.a[2] !== 3) bad.push('format: 1 save');
      // quickOpen with helpers (text handed over in slices, the page packs numbers itself): the same column bytes as on one thread, every value back
      { await Tb.warm(); const m = 70000, hx = '0123456789abcdef', q = { u: [], ascii: [], mixed: [], bom: [], dz: [], late: [], none: new Array(m).fill(null), many: [], few: [], x: new Float64Array(m) };
        const uuid = () => { let o = ''; for (let i = 0; i < 36; i++) o += i === 8 || i === 13 || i === 18 || i === 23 ? '-' : hx[(r() * 16) | 0]; return o; };
        for (let i = 0; i < m; i++) {
          q.u.push(i < 3 || i % 91 === 0 ? null : uuid()); q.ascii.push(i % 17 === 0 ? '' : i % 19 === 0 ? null : 'row ' + i + ' of ' + ((r() * 1e9) | 0));
          q.mixed.push(i % 2048 > 2045 || i % 2048 < 2 ? '\ud83d\ude00 ' + i + ' \u4e2d\u6587\ud83d\ude00' : i % 23 === 0 ? null : 'caf\u00e9 ' + i + '\u00ff'); q.bom.push((i % 2048 ? '' : '\ufeff') + 'b' + i);
          q.dz.push(i < 2 || i % 77 === 0 ? null : new Date(-3e11 + ((r() * 9e8) | 0) * 1000).toISOString().slice(0, 19) + 'Z'); q.late.push(i < 60000 ? null : 'late \u4e2d ' + i);
          q.many.push('word ' + ((r() * 50000) | 0)); q.few.push(i % 5 ? 'w' + (i % 300) : null); q.x[i] = i % 7 ? i / 4 : NaN;
        }
        const one = Tb.pack(q, { quickOpen: true });
        for (let k = 0; k < 2; k++) { const g = await Tb.packParallel(q, { quickOpen: true }); const sums = (f) => Tb.open(f).cols.map((c) => c.name + JSON.stringify([c.e.enc, c.e.params, c.e.refs.map((x) => [x[1], x[3]])])); const a1 = sums(one), g1 = sums(g), other = a1.filter((x, i) => x !== g1[i]); if (other.length) bad.push('quickOpen with helpers: other bytes than one thread: ' + other.map((x) => x.slice(0, 60)).join(' | ')); const all = Tb.readAll(g); for (const c in q) check('quickOpen helpers ' + c, all[c], q[c]); }
        log.push('quickOpen: ' + Tb.describe(one).map((d) => d.name + ' ' + d.enc).join('; ')); }
      // damaged files are refused
      const dmg = f1.slice(); dmg[dmg.length - 30] ^= 0xff; try { Tb.readAll(dmg); bad.push('damaged index read without error'); } catch (e) { /* refused */ }
      const sd = sf.slice(); sd[Tb.head(sf).headBytes + 40] ^= 0xff; try { Tb.readStream(sd); bad.push('damaged stream page read without error'); } catch (e) { /* refused */ }
    } catch (e) { bad.push('threw: ' + (e && e.stack || e)); }
    return { bad, log };
  });
  await p.close(); srv.close();
  console.log(which + '\n' + res.log.join('\n') + '\n' + (res.bad.length ? 'FAIL\n' + res.bad.join('\n') : 'all format 2 checks passed'));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  return !res.bad.length;
});
