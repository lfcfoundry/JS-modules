/*!
 * lfcp2-stream.js: LFCP format 2 stream mode (work in progress). A writer that sends out each 65,536-row page group
 * as soon as it is full, and a reader that uses page groups as they arrive. Text columns carry, in each page, only the
 * words first seen there (sorted and front-coded inside the page); the end of the file adds a rank map per text
 * column so codes still sort as integers. Needs lfcp2-core.js first.
 * Metadata at the front: the start head lists every column with its declared type (whole, decimal, double, date,
 * text, label) and leaves room after itself; each page group opens with a facts header (nulls, min and max, new words,
 * longest new word) before its data; finalHead() gives the start head again with the whole stream's facts, for a
 * writer that can go back and rewrite the first bytes of its file.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 */
(function (root, factory) {
  var core = root.Lfcp2Core || (typeof require === 'function' ? require('./lfcp2-core.js') : null);
  var api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Lfcp2Stream = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  var I = C._i, Buf = I.Buf, Rd = I.Rd, te = I.te, td = I.td, PAGE = I.PAGE;
  var GROUP_MAGIC = 0x50474c32; // page group mark
  // page check: low 32 bits of XXH64 (about 6x faster than CRC-32 in the test browsers)
  function pageCheck(b) { return parseInt(Z().xxh64(b).slice(8), 16) >>> 0; }
  function Z() { return I.Z(); }
  function putPiece(o, bytes) { var p = I.zpiece(bytes); o.vu(p.b.length); o.vu(p.raw); o.bytes(p.b); }
  function getPiece(r) { var len = r.vu(), raw = r.vu(), b = r.b.subarray(r.p, r.p + len); r.p += len; return raw ? Z().decompress(b, raw) : b; }
  function isNull(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }

  // writer({ columns: [{ name, kind: 'num' | 'text', type, scale, bits, format }], app })
  //   -> { push(cols) -> Uint8Array[], finish() -> Uint8Array[], finalHead() -> Uint8Array }
  // push takes up to any number of rows; whole pages go out as they fill, the rest waits for the next push or finish.
  // type (optional) declares the column's exact type up front: 'whole' (bits), 'decimal' (scale), 'double', 'date'
  // (format, kept as text), 'text' or 'label'. Without it, numbers say 'double' and text says 'text' until finalHead().
  var TYPES = { whole: 1, decimal: 2, double: 3, date: 4, text: 6, label: 7 };
  // small loops in their own functions (engines optimize these on their own; inside a big function they ran slower)
  function findWords(v, n, map, fresh, ci) {
    var nulls = 0, j, x, id;
    for (j = 0; j < n; j++) { x = v[j]; if (x === null || x === undefined) { ci[j] = 0; nulls++; continue; } if (typeof x !== 'string') x = String(x); id = map.get(x); if (id === undefined) { id = -1 - fresh.length; map.set(x, id); fresh.push(x); } ci[j] = id; }
    return nulls;
  }
  function frontPage(ord, k) {
    var joined = ord.join(''), all = te.encode(joined), ascii = all.length === joined.length, wl = new Uint32Array(k), j, q;
    if (ascii) for (j = 0; j < k; j++) wl[j] = ord[j].length;
    else for (j = 0; j < k; j++) { var w = ord[j], b = 0, c; for (q = 0; q < w.length; q++) { c = w.charCodeAt(q); b += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c < 0xdc00 && q + 1 < w.length) ? (q++, 4) : 3; } wl[j] = b; }
    var pre = new Float64Array(k), sl = new Float64Array(k), sb = new Uint8Array(all.length), p = 0, po = 0, pl = 0, o = 0, longest = 0;
    for (j = 0; j < k; j++) {
      var l = wl[j], m = pl < l ? pl : l; q = 0; while (q < m && all[po + q] === all[o + q]) q++;
      pre[j] = q; sl[j] = l - q; sb.set(all.subarray(o + q, o + l), p); p += l - q; if (l > longest) longest = l; po = o; pl = l; o += l;
    }
    return { pre: pre, sl: sl, sb: sb.subarray(0, p), longest: longest, ascii: ascii };
  }
  // sort ranks of W, made of sorted runs starting at runs[0], runs[1], ... (last entry = W.length): merge two runs at a time
  function mergeRanks(W, runs) {
    var k = W.length, a = new Uint32Array(k), b = new Uint32Array(k), i, r, t;
    for (i = 0; i < k; i++) a[i] = i;
    var bounds = runs.slice();
    while (bounds.length > 2) {
      var nb = [0];
      for (r = 0; r + 1 < bounds.length; r += 2) {
        var lo = bounds[r], mid = bounds[r + 1], hi = r + 2 < bounds.length ? bounds[r + 2] : mid, p = lo, q = mid, o = lo;
        while (p < mid && q < hi) b[o++] = W[a[q]] < W[a[p]] ? a[q++] : a[p++];
        while (p < mid) b[o++] = a[p++]; while (q < hi) b[o++] = a[q++];
        nb.push(hi);
      }
      if (nb[nb.length - 1] !== k) nb.push(k);
      t = a; a = b; b = t; bounds = nb;
    }
    var rank = new Uint32Array(k); for (i = 0; i < k; i++) rank[a[i]] = i;
    return rank;
  }
  function finalCodes(ci, fr, codes, n) { for (var j = 0; j < n; j++) { var c = ci[j]; codes[j] = c < 0 ? fr[-1 - c] : c; } }
  function numFacts(f, n) {
    var nulls = 0, mn = Infinity, mx = -Infinity, wh = 1, j, y;
    for (j = 0; j < n; j++) { y = f[j]; if (y !== y) { nulls++; continue; } if (y < mn) mn = y; if (y > mx) mx = y; if (wh && y !== Math.floor(y)) wh = 0; }
    return [nulls, mn, mx, wh];
  }
  function writer(spec) {
    var cols = spec.columns, nc = cols.length, rows = 0, groups = [], off = 0, pend = cols.map(function () { return []; }), poff = new Float64Array(nc);
    var isText = cols.map(function (c) { var t = TYPES[c.type]; return t ? t >= 4 : c.kind === 'text'; });
    var dict = cols.map(function (c, i) { return isText[i] ? { map: new Map(), words: [], runs: [] } : null; });
    // running facts per column (for finalHead)
    var F = cols.map(function () { return { nulls: 0, min: Infinity, max: -Infinity, whole: true, ascii: true, longest: 0 }; });
    var started = false, area = 0;
    function headBody(final) {
      var h = new Buf(512), i; h.vu(2); h.vu(final ? rows : 0); h.vu(nc); h.vu(0);
      for (i = 0; i < nc; i++) {
        var c = cols[i], t = TYPES[c.type] || (isText[i] ? 6 : 3), param = t === 1 ? (c.bits || 53) : t === 2 ? (c.scale || 0) : 0, f = F[i], fmt = c.format || '';
        if (final && !c.type && !isText[i] && f.whole && f.min <= f.max) { var a = Math.max(Math.abs(f.min), Math.abs(f.max) + 1); t = 1; param = a <= 128 ? 8 : a <= 32768 ? 16 : a <= 2147483648 ? 32 : 53; }
        var nb = te.encode(c.name), fl = (!final || f.nulls ? 1 : 0) | (final && isText[i] && f.ascii ? 2 : 0) | (final && !isText[i] && f.min >= 0 ? 16 : 0);
        h.vu(nb.length); h.bytes(nb); h.vu(t); h.vu(param); h.vu(fl); h.vu(0); h.vu(final ? f.nulls : 0); h.vu(final && isText[i] ? dict[i].words.length : 0); h.vu(final ? f.longest : 0);
        h.vu(0); h.vu(0); h.vu(isText[i] ? 8 : 7);
        if (!isText[i]) { var mm = new Uint8Array(16), dv = new DataView(mm.buffer), ok = final && f.min <= f.max; dv.setFloat64(0, ok ? f.min : 0, true); dv.setFloat64(8, ok ? f.max : 0, true); h.bytes(mm); }
        var fb = te.encode(fmt); h.vu(fb.length); h.bytes(fb); h.vu(0);
      }
      var app = spec.app ? te.encode(JSON.stringify(spec.app)) : new Uint8Array(0); h.vu(app.length); h.bytes(app);
      return h.out();
    }
    function startBytes() {
      var hb = headBody(false);
      // room for the final facts (bigger counts) so finalHead() fits in the same bytes
      area = (hb.length + I.headRoom(hb.length) + 24 * nc + 7) & ~7;
      return I.startHead(hb, area, 1);
    }
    function group(n, slices) {
      var g = new Buf(1 << 16), fx = new Buf(16 + nc * 20), i, j;
      g.vu(n);
      var bodies = [];
      for (i = 0; i < nc; i++) {
        var v = slices[i], cb = new Buf(1024), R = F[i], nulls = 0;
        if (isText[i]) {
          var D = dict[i], before = D.words.length, fresh = [], ci = new Int32Array(n), codes = new Uint32Array(n);
          nulls = findWords(v, n, D.map, fresh, ci);
          // new words sorted inside the page and front-coded; ids continue from the words seen before
          var ord = fresh.slice().sort(), k = ord.length;
          // the Map holds -1 - (index in fresh) for this page's new words: turn it into the final id, and keep the index -> id
          if (k) D.runs.push(before);
          var fr2 = new Uint32Array(k), mp = D.map;
          for (j = 0; j < k; j++) { var wj = ord[j]; fr2[-1 - mp.get(wj)] = before + j + 1; mp.set(wj, before + j + 1); D.words.push(wj); }
          finalCodes(ci, fr2, codes, n);
          // all new words encoded at once (one encode call per page instead of one per word), then front-coded on the bytes
          var fc = frontPage(ord, k), pre = fc.pre, sl = fc.sl, sb = fc.sb, longNew = fc.longest; if (!fc.ascii) R.ascii = false;
          cb.vu(before); cb.vu(k); putPiece(cb, I.varints(pre, k)); putPiece(cb, I.varints(sl, k)); putPiece(cb, sb);
          var K = D.words.length + 1, wdt = I.codeWidth(K); cb.vu(wdt); putPiece(cb, I.codeBytes(codes, 0, n, wdt));
          if (longNew > R.longest) R.longest = longNew;
          fx.vu(nulls); fx.vu(k); fx.vu(longNew);
        } else {
          var f = v instanceof Float64Array ? v : Float64Array.from(v, function (y) { return isNull(y) ? NaN : +y; });
          var st = numFacts(f, n), mn = st[1], mx = st[2], wh = st[3] === 1; nulls = st[0];
          if (mn < R.min) R.min = mn; if (mx > R.max) R.max = mx; if (!wh) R.whole = false;
          putPiece(cb, I.M().pack(f, { mode: 'balanced' }));
          var mb = new Uint8Array(16), mdv = new DataView(mb.buffer); mdv.setFloat64(0, mn <= mx ? mn : NaN, true); mdv.setFloat64(8, mn <= mx ? mx : NaN, true);
          fx.vu(nulls); fx.bytes(mb);
        }
        R.nulls += nulls; bodies.push(cb.out());
      }
      // the page's facts header comes before its data: a reader can skip or pick pages without decoding them
      var fb = fx.out(); g.vu(fb.length); g.bytes(fb);
      for (i = 0; i < nc; i++) { g.vu(bodies[i].length); g.bytes(bodies[i]); }
      var body = g.out(), hd = new Uint8Array(12), dv = new DataView(hd.buffer);
      dv.setUint32(0, GROUP_MAGIC, true); dv.setUint32(4, body.length, true); dv.setUint32(8, pageCheck(body), true);
      var out = new Uint8Array(12 + body.length); out.set(hd); out.set(body, 12);
      groups.push([off, n]); off += out.length; rows += n; return out;
    }
    function cut(p, a, b) { return ArrayBuffer.isView(p) ? p.subarray(a, b) : p.slice(a, b); }
    function drain(force) {
      var out = [], have = pend[0].reduce(function (a, b) { return a + b.length; }, 0) - poff[0];
      while (have >= PAGE || (force && have > 0)) {
        var take = Math.min(PAGE, have), slices = [], i;
        for (i = 0; i < nc; i++) {
          var parts = pend[i], s = [], need = take;
          // poff[i]: rows of the first pending part already sent (no copy of the rest of a big part per page)
          while (need > 0) { var p = parts[0], left = p.length - poff[i]; if (left <= need) { s.push(poff[i] ? cut(p, poff[i], p.length) : p); parts.shift(); poff[i] = 0; need -= left; } else { s.push(cut(p, poff[i], poff[i] + need)); poff[i] += need; need = 0; } }
          var isF = !isText[i];
          if (s.length === 1 && (isF ? s[0] instanceof Float64Array : Array.isArray(s[0]))) { slices.push(s[0]); continue; }
          var joined = isF ? new Float64Array(take) : new Array(take), o = 0;
          for (var a = 0; a < s.length; a++) { for (var b = 0; b < s[a].length; b++) joined[o++] = isF ? (isNull(s[a][b]) ? NaN : +s[a][b]) : s[a][b]; }
          slices.push(joined);
        }
        out.push(group(take, slices)); have -= take;
      }
      return out;
    }
    return {
      push: function (chunk) {
        var out = []; if (!started) { started = true; var sb = startBytes(); off = sb.length; out.push(sb); }
        for (var i = 0; i < nc; i++) pend[i].push(chunk[cols[i].name]);
        return out.concat(drain(false));
      },
      finish: function () {
        var out = []; if (!started) { started = true; var sb = startBytes(); off = sb.length; out.push(sb); }
        out = out.concat(drain(true));
        // end index: rows, page groups (offset, rows), and a rank map per text column (code -> sort rank)
        var x = new Buf(1024), i, j; x.vu(rows); x.vu(groups.length);
        for (i = 0; i < groups.length; i++) { x.vu(groups[i][0]); x.vu(groups[i][1]); }
        for (i = 0; i < nc; i++) {
          if (!isText[i]) { x.vu(0); continue; }
          // each page's new words are already sorted: merge those runs (a full sort took 90 ms on 87k words in WebKitGTK)
          var W = dict[i].words, k = W.length, rank = mergeRanks(W, dict[i].runs.concat([k]));
          x.vu(k); putPiece(x, new Uint8Array(rank.buffer));
        }
        var ib = x.out(), tail = new Uint8Array(24), dv = new DataView(tail.buffer);
        dv.setUint32(0, ib.length, true); dv.setUint32(4, 0, true); dv.setUint32(8, Z().crc32(ib) >>> 0, true); dv.setUint32(12, 1, true);
        dv.setUint16(16, I.MAJOR, true); dv.setUint16(18, 1, true); dv.setUint32(20, I.MAGIC, true);
        var end = new Uint8Array(ib.length + 24); end.set(ib); end.set(tail, ib.length); out.push(end);
        return out;
      },
      // after finish(): the start head with the whole stream's facts (rows, exact types, nulls, min/max, word counts,
      // longest), the same length as the first bytes sent. Write it over the start of the file when the file allows it.
      finalHead: function () {
        var hb = headBody(true); if (hb.length > area) throw new Error('LFCP: final facts do not fit the start room');
        return I.startHead(hb, area, 1 | 4);
      }
    };
  }

  // reader(): feed(bytes) as they arrive; onGroup(cols, rowStart, rowCount) is called for each complete page group.
  // Works without the end of the file. words(i) gives a text column's words seen so far (code c -> words[c - 1]).
  function fill1(col, o, D, codes, n) { for (var j = 0; j < n; j++) col[o + j] = D[codes[j]]; }
  function fill2(col, o, D, codes, n) { for (var j = 0; j < n; j++) col[o + j] = D[codes[j]]; }
  function fill4(col, o, D, codes, n) { for (var j = 0; j < n; j++) col[o + j] = D[codes[j]]; }
  // into (optional, used by readAll): { name: whole column } to decode straight into, instead of one array per page
  function reader(onGroup, into) {
    var buf = new Uint8Array(0), pos = 0, head = null, dict = null, rowsSeen = 0;
    function feed(chunk) {
      if (pos >= buf.length) { buf = chunk; pos = 0; }
      else { var nb = new Uint8Array(buf.length - pos + chunk.length); nb.set(buf.subarray(pos)); nb.set(chunk, buf.length - pos); buf = nb; pos = 0; }
      if (!head) { if (buf.length < I.HEAD_FIXED) return; var dv0 = new DataView(buf.buffer, buf.byteOffset, buf.length); if (buf.length < I.HEAD_FIXED + dv0.getUint32(16, true)) return; head = C.head(buf); pos = head.headBytes; dict = head.cols.map(function () { return [null]; }); }
      for (;;) {
        if (buf.length - pos < 12) return;
        var dv = new DataView(buf.buffer, buf.byteOffset + pos, 12);
        if (dv.getUint32(0, true) !== GROUP_MAGIC) return;   // end index reached (or damaged)
        var len = dv.getUint32(4, true); if (buf.length - pos < 12 + len) return;
        var body = buf.subarray(pos + 12, pos + 12 + len); if (pageCheck(body) !== dv.getUint32(8, true)) throw new Error('LFCP: page group check failed');
        pos += 12 + len; var start = rowsSeen, facts = []; onGroup(decodeGroup(body, facts), start, facts);
      }
    }
    // facts (filled in): per column { nulls, min, max } for numbers or { nulls, newWords, longestNew } for text
    function decodeGroup(body, facts) {
      var r = new Rd(body), n = r.vu(), out = {}, i, j, o = rowsSeen;
      rowsSeen += n;
      var fl = r.vu(), fr = new Rd(body.subarray(r.p, r.p + fl)); r.p += fl;
      for (i = 0; i < head.cols.length; i++) {
        if (head.cols[i].encoding === 8) facts.push({ nulls: fr.vu(), newWords: fr.vu(), longestNew: fr.vu() });
        else { var nu = fr.vu(), mdv = new DataView(fr.b.buffer, fr.b.byteOffset + fr.p, 16); fr.p += 16; facts.push({ nulls: nu, min: mdv.getFloat64(0, true), max: mdv.getFloat64(8, true) }); }
      }
      for (i = 0; i < head.cols.length; i++) {
        var cl = r.vu(), end = r.p + cl, c = head.cols[i], cr = new Rd(body.subarray(r.p, end));
        if (c.encoding === 8) {
          var D = dict[i], before = cr.vu(), k = cr.vu();
          if (before !== D.length - 1) throw new Error('LFCP: joined mid-stream (column ' + c.name + ' had ' + before + ' words before this page; this reader saw ' + (D.length - 1) + ')');
          var pb = getPiece(cr), lb = getPiece(cr), bb = getPiece(cr), fresh = I.unFront(pb, lb, bb, k, new Array(k));
          for (j = 0; j < k; j++) D.push(fresh[j]);
          var w = cr.vu(), cp = getPiece(cr), codes = I.codeView(cp, w, n), col = into ? into[c.name] : new Array(n), at = into ? o : 0;
          (w === 1 ? fill1 : w === 2 ? fill2 : fill4)(col, at, D, codes, n);
          if (!into) { col.codes = codes; out[c.name] = col; }
        } else if (into) I.M().unpack(getPiece(cr), { into: into[c.name].subarray(o, o + n) });   // straight into the column
        else out[c.name] = I.M().unpack(getPiece(cr));
        r.p = end;
      }
      return out;
    }
    return { feed: feed, head: function () { return head; }, words: function (i) { return dict ? dict[i] : null; } };   // words(i)[c] is code c's word (code 0 = null)
  }
  // whole stream file -> { name: column }
  function readAll(file) {
    // the row count is the end index's first number: make each whole column once and decode pages straight into it
    var n = file.length, dv = new DataView(file.buffer, file.byteOffset, n), ilen = dv.getUint32(n - 24, true), h = C.head(file);
    var rows = new Rd(file.subarray(n - 24 - ilen, n - 24)).vu(), out = {};
    h.cols.forEach(function (c) { out[c.name] = c.encoding === 8 ? new Array(rows).fill(null) : new Float64Array(rows); });
    reader(function () {}, out).feed(file);
    return out;
  }
  return { version: '0.2.0', writer: writer, reader: reader, readAll: readAll };
});
