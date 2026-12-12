// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py; since 1.0.0).
// Format 2 tables: stream mode.
// LFCP format 2 stream mode. A writer that sends out each 65,536-row page group
// as soon as it is full, and a reader that uses page groups as they arrive. Text columns carry, in each page, only the
// words first seen there (sorted and front-coded inside the page); the end of the file adds a rank map per text
// column so codes still sort as integers.
// Metadata at the front: the start head lists every column with its declared type (whole, decimal, double, date,
// text, label) and leaves room after itself; each page group opens with a facts header (nulls, min and max, new words,
// longest new word) before its data; finalHead() gives the start head again with the whole stream's facts, for a
// writer that can go back and rewrite the first bytes of its file.
function v2Stream(C) {
  'use strict';
  var I = C._i, Buf = I.Buf, Rd = I.Rd, te = I.te, td = I.td, PAGE = I.PAGE;
  var GROUP_MAGIC = 0x50474c32; // page group mark
  // page check: low 32 bits of XXH64 (about 6x faster than CRC-32 in the test browsers)
  function pageCheck(b) { return parseInt(Z().xxh64(b).slice(8), 16) >>> 0; }
  function Z() { return I.Z(); }
  function putPiece(o, bytes) { var p = I.zpiece(bytes); o.vu(p.b.length); o.vu(p.raw); o.bytes(p.b); }
  function getPiece(r) { var len = r.vu(), raw = r.vu(), b = r.b.subarray(r.p, r.p + len); r.p += len; return raw ? Z().decompress(b, raw) : b; }
  function isNull(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }
  var FT_TABLE = 18, DT = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/;   // (2.0) stream feature: a page of one column kept as a small saved table
  function dvar(c, n) {   // codes as zigzag steps, each a varint (codes stay below 2^30, so steps fit 32-bit integers)
    var o = new Uint8Array(n * 5 + 8), q = 0, p = 0, j, d, z;
    for (j = 0; j < n; j++) {
      d = c[j] - p; p = c[j]; z = d >= 0 ? 2 * d : -2 * d - 1;
      while (z >= 128) { o[q++] = (z & 127) | 128; z >>>= 7; }
      o[q++] = z;
    }
    return o.subarray(0, q);
  }
  function undvar(b, n) {   // codes stay below 2^30, so each zigzag varint fits a 32-bit integer
    var o = new Uint32Array(n), p = 0, q = 0, j, z, x, s;
    for (j = 0; j < n; j++) {
      x = b[q++]; z = x & 127; s = 7;
      while (x & 128) { x = b[q++]; z |= (x & 127) << s; s += 7; }
      p = (p + ((z >>> 1) ^ -(z & 1))) | 0; o[j] = p;
    }
    return o;
  }
  function undvarFill(b, n, col, o, D) {
    var p = 0, q = 0, j, z, x, s;
    for (j = 0; j < n; j++) {
      x = b[q++]; z = x & 127; s = 7;
      while (x & 128) { x = b[q++]; z |= (x & 127) << s; s += 7; }
      p = (p + ((z >>> 1) ^ -(z & 1))) | 0; col[o + j] = D[p];
    }
  }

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
  // a page's word codes (new words get 0x80000000 | their index in fresh); a run of the same value costs one compare
  // base > 0: first-seen ids are final (base + index in fresh), so no second pass over the codes
  function codes3(v, n, mp, fresh, codes, base) {
    var pv = null, pc = 0, x, id, nulls = 0, j;
    for (j = 0; j < n; j++) { x = v[j]; if (x === pv && x !== null && x !== undefined) { codes[j] = pc; continue; } if (x === null || x === undefined || (typeof x === 'number' && x !== x)) { codes[j] = 0; nulls++; continue; } pv = x; if (typeof x !== 'string') x = String(x); id = mp.get(x);
      if (id === undefined) { if (base) { id = base + fresh.length; mp.set(x, id); fresh.push(x); } else { id = 0x80000000 | fresh.length; mp.set(x, -1 - fresh.length); fresh.push(x); } }
      else if (id < 0) id = 0x80000000 | (-1 - id);
      codes[j] = id; pc = id; }
    return nulls;
  }
  function newIds(codes, n, fid) { for (var j = 0; j < n; j++) if (codes[j] & 0x80000000) codes[j] = fid[codes[j] & 0x7fffffff]; }
  function hasNegZero(f, n) { for (var j = 0; j < n; j++) if (f[j] === 0 && 1 / f[j] < 0) return true; return false; }
  // a link page into col: a source word seen for the first time takes the next new value; listed rows take their exception
  function linkFill(col, base, cs, n, V, has, nk, ex, exv, ne) {
    var q = 0, e = 0, nx = ne ? ex[0] : -1, j, c;
    for (j = 0; j < n; j++) { c = cs[j]; if (!has[c]) { has[c] = 1; col[base + j] = V[c] = nk[q++]; } else if (j === nx) { col[base + j] = exv[e++]; nx = e < ne ? nx + ex[e] : -1; } else col[base + j] = V[c]; }
  }
  function writer(spec) {
    var cols = spec.columns, nc = cols.length, rows = 0, groups = [], off = 0, pend = cols.map(function () { return []; }), poff = new Float64Array(nc);
    var isText = cols.map(function (c) { var t = TYPES[c.type]; return t ? t >= 4 : c.kind === 'text'; });
    var dict = cols.map(function (c, i) { return isText[i] ? { map: new Map(), words: [], runs: [] } : null; });
    // running facts per column (for finalHead)
    var F = cols.map(function () { return { nulls: 0, min: Infinity, max: -Infinity, whole: true, ascii: true, longest: 0 }; });
    var started = false, area = 0, maj = I.fileMajor(spec), P = null, S3 = null;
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
      return I.startHead(hb, area, 1, maj);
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
    // (2.0) format 3 page group. The first page group carries the plan, made from 4,096 sample rows of it (no trial
    // Save): each column is numbers (one layout priced once on 16,384 rows, then kept), repeating text (one word list that
    // grows over the whole stream; each page sends only its new words), mostly-distinct or date-time text (the page as a
    // small saved table: UUIDs, dates and long text get their saved layouts), or a link to a repeating-text column found
    // on the sample (the value of each new source word, plus the rows that break the rule). Each column's data starts with
    // its feature id, so a reader that lacks one names the column instead of guessing.
    function group3(n, slices) {
      var g = new Buf(1 << 16), fx = new Buf(16 + nc * 20), i, j, PC = [];
      g.vu(n);
      if (!P) { P = plan3(slices, n); S3 = cols.map(function () { return { map: new Map(), words: 0 }; }); var pj = te.encode(JSON.stringify(P)); g.vu(pj.length); g.bytes(pj); } else g.vu(0);
      var bodies = new Array(nc), order = [];
      for (i = 0; i < nc; i++) if (P.cls[i] !== 'L') order.push(i);
      for (i = 0; i < nc; i++) if (P.cls[i] === 'L') order.push(i);
      var fxs = new Array(nc);
      for (var oi = 0; oi < nc; oi++) { i = order[oi]; var cb = new Buf(1024); fxs[i] = col3(cb, i, slices[i], n, PC, slices); bodies[i] = cb.out(); }
      for (i = 0; i < nc; i++) { var q = fxs[i]; F[i].nulls += q[0]; if (isText[i]) { fx.vu(q[0]); fx.vu(q[1]); fx.vu(q[2]); } else { fx.vu(q[0]); fx.bytes(q[1]); } }
      var fb = fx.out(); g.vu(fb.length); g.bytes(fb);
      for (i = 0; i < nc; i++) { g.vu(bodies[i].length); g.bytes(bodies[i]); }
      var body = g.out(), hd = new Uint8Array(12), dv = new DataView(hd.buffer);
      dv.setUint32(0, GROUP_MAGIC, true); dv.setUint32(4, body.length, true); dv.setUint32(8, pageCheck(body), true);
      var out = new Uint8Array(12 + body.length); out.set(hd); out.set(body, 12);
      groups.push([off, n]); off += out.length; rows += n; return out;
    }
    // one column of a format 3 page group into cb; returns its facts [nulls, newWords, longestNew] or [nulls, min/max bytes]
    function col3(cb, i, v, n, PC, slices) {
      var c = P.cls[i], S = S3[i], R = F[i], j;
      if (c === 'N') {
        var f = v instanceof Float64Array ? v : Float64Array.from(v, function (y) { return isNull(y) ? NaN : +y; });
        var st = numFacts(f, n), mn = st[1], mx = st[2]; if (mn < R.min) R.min = mn; if (mx > R.max) R.max = mx; if (st[3] !== 1) R.whole = false;
        if (S.how === undefined) {   // layout priced once on the first 16,384 rows (memory-compression must win by more than 5%)
          var m0 = Math.min(n, 16384), f0 = f.subarray(0, m0), hows = [7, 1], bs = Infinity, ok = true, x0;
          for (j = 0; j < m0; j++) { x0 = f0[j]; if (x0 === x0 && (x0 !== Math.floor(x0) || Math.abs(x0) >= 1125899906842624 || (x0 === 0 && 1 / x0 < 0))) { ok = false; break; } }
          if (ok) hows.push(4);
          hows.forEach(function (hw) { var r0 = I.encNumWith(hw, f0, m0, null, null), s0 = 0; r0.ps.forEach(function (pp) { s0 += pp.b.length; }); if (hw === 7) s0 /= 0.95; if (s0 < bs) { bs = s0; S.how = hw; } });
        }
        if (S.how === 4 && (st[3] !== 1 || mn <= -1125899906842624 || mx >= 1125899906842624 || mn <= 0 && mx >= 0 && hasNegZero(f, n))) S.how = 7;   // a later page with fractions: back to memory-compression
        // no empty cells (counted above): numPre's pass over the page is skipped
        var e = I.encNumWith(S.how, f, n, null, st[0] === 0 ? { nm: null, nn: n, vals: f, nmp: null, got: {} } : null); cb.vu(e.enc); cb.vu(e.params.length); e.params.forEach(function (pp) { cb.vu(pp); }); cb.vu(e.ps.length); e.ps.forEach(function (pp) { cb.vu(pp.b.length); cb.vu(pp.raw); cb.bytes(pp.b); });
        var mb = new Uint8Array(16), mdv = new DataView(mb.buffer); mdv.setFloat64(0, mn <= mx ? mn : NaN, true); mdv.setFloat64(8, mn <= mx ? mx : NaN, true);
        return [st[0], mb];
      }
      if (c === 'T') {   // the page as a small saved table
        var one = {}; one[cols[i].name] = v; var pf = C.pack(one); cb.vu(FT_TABLE); cb.vu(pf.length); cb.bytes(pf);
        var ph = C.head(pf).cols[0], lg = ph.longest;   // the small table's head already counted nulls, longest and plain-ASCII
        if (!ph.ascii && ph.nulls < n) R.ascii = false;
        if (lg > R.longest) R.longest = lg; return [ph.nulls, 0, lg];
      }
      if (c === 'D' || S.demoted) return dictPage3(cb, i, v, n, S, R, PC);
      // a link chosen on the sample: if a page breaks its rule on more than 10% of rows, that page and the rest of the stream
      // send the column as a word list instead (each column's data names its own feature, so a reader follows the switch)
      var tb = new Buf(1024), lr = linkPage3(tb, i, v, n, S, R, PC, P.src[i]);
      if (lr[3] > n * 0.1) { S.demoted = true; S.arr = null; return dictPage3(cb, i, v, n, S, R, PC); }
      cb.bytes(tb.out()); return lr;
    }
    function dictPage3(cb, i, v, n, S, R, PC) {
      var D = dict[i], fresh = [], codes = new Uint32Array(n), mp = S.map, j, nulls = codes3(v, n, mp, fresh, codes, S.sorted === 0 ? D.words.length + 1 : 0);
      var direct = S.sorted === 0;
      if (S.sorted === undefined) S.sorted = fresh.length > 64 ? 1 : 0;   // sorted, front-coded new words when page 1 brings many
      var k = fresh.length, ord = S.sorted ? fresh.slice().sort() : fresh, fid = new Uint32Array(k), base = D.words.length + 1;
      if (S.sorted) { var pos = new Map(); for (j = 0; j < k; j++) pos.set(ord[j], j); for (j = 0; j < k; j++) fid[j] = base + pos.get(fresh[j]); } else for (j = 0; j < k; j++) fid[j] = base + j;
      if (!direct) { for (j = 0; j < k; j++) mp.set(fresh[j], fid[j]); if (k) newIds(codes, n, fid); }
      if (k) D.runs.push(D.words.length);
      for (j = 0; j < k; j++) D.words.push(ord[j]);
      PC[i] = codes;
      var fc = frontPage(ord, k), longNew = fc.longest; if (!fc.ascii) R.ascii = false; if (longNew > R.longest) R.longest = longNew;
      cb.vu(8); cb.vu(S.sorted); cb.vu(base - 1); cb.vu(k);
      if (S.sorted) { putPiece(cb, I.varints(fc.pre, k)); putPiece(cb, I.varints(fc.sl, k)); putPiece(cb, fc.sb); }
      else { var ln = new Float64Array(k); for (j = 0; j < k; j++) ln[j] = fc.pre[j] + fc.sl[j]; putPiece(cb, I.varints(ln, k)); putPiece(cb, te.encode(ord.join(''))); }
      var K = D.words.length + 1, w = I.codeWidth(K);
      var cp = null;
      if (S.mode === undefined) { var a1 = I.zpiece(I.codeBytes(codes, 0, n, w)), a2 = I.zpiece(dvar(codes, n)); S.mode = a2.b.length < a1.b.length * 0.9 ? 1 : 0; cp = S.mode ? a2 : a1; }   // codes as steps only when 10% smaller on page 1: steps read slower than fixed width (the priced piece is the one written)
      cb.vu(S.mode ? 9 : w); if (cp) { cb.vu(cp.b.length); cb.vu(cp.raw); cb.bytes(cp.b); } else putPiece(cb, S.mode ? dvar(codes, n) : I.codeBytes(codes, 0, n, w));
      return [nulls, k, longNew];
    }
    function linkPage3(cb, i, v, n, S, R, PC, si) {
      var AR = S.arr || (S.arr = []), cs = PC[si], nk = [], ex = [], exv = [], last = 0, nulls = 0, lg = 0, ka, vb, y, j;
      for (j = 0; j < n; j++) { ka = cs[j]; vb = v[j]; if (isNull(vb)) { vb = null; nulls++; } else { if (typeof vb !== 'string') vb = String(vb); if (vb.length > lg) lg = vb.length; } y = AR[ka]; if (y === undefined) { AR[ka] = vb; nk.push(vb); } else if (y !== vb) { ex.push(j - last); last = j; exv.push(vb); } }
      if (lg > R.longest) R.longest = lg;
      var jn = JSON.stringify(nk), je = JSON.stringify(exv); if (R.ascii && !/^[\x00-\x7f]*$/.test(jn + je)) R.ascii = false;
      cb.vu(10); putPiece(cb, te.encode(jn)); cb.vu(ex.length); putPiece(cb, I.varints(ex, ex.length)); putPiece(cb, te.encode(je));
      return [nulls, 0, lg, ex.length];
    }
    // plan from 4,096 sample rows of the first page group: numbers 'N'; text 'T' (date-time or 90%+ distinct) or 'D';
    // a text column whose value follows a repeating-text column's word (at most 1% of rows break it) becomes 'L'
    function plan3(slices, n) {
      var cls = [], src = [], wsz = [], m = Math.min(n, 4096), step = n / m, Sx = new Uint32Array(m), dist = [], SC = [], i, j, q;
      for (j = 0; j < m; j++) Sx[j] = Math.floor(j * step);
      for (i = 0; i < nc; i++) {
        var v = slices[i], mm = new Map(), a = new Int32Array(m), nn = 0, f0 = null, x, cd;
        var tl = 0;
        for (q = 0; q < m; q++) { x = v[Sx[q]]; if (isNull(x)) x = null; else { nn++; if (f0 === null) f0 = String(x); } cd = mm.get(x); if (cd === undefined) { cd = mm.size; mm.set(x, cd); if (typeof x === 'string') tl += x.length; } a[q] = cd; }
        SC.push({ a: a, k: mm.size }); dist.push(mm.size); src.push(-1); wsz.push(tl);
        cls.push(!isText[i] ? 'N' : DT.test(f0 || '') || mm.size >= nn * 0.9 && nn >= m / 4 ? 'T' : 'D');   // mostly-empty columns stay word lists
      }
      var TB = new Int32Array(m + 1);
      function breaksS(ai, bi, cap) { var A = SC[ai].a, Bc = SC[bi].a, x = 0, yy; TB.fill(-1, 0, SC[ai].k); for (q = 0; q < m; q++) { yy = TB[A[q]]; if (yy < 0) TB[A[q]] = Bc[q]; else if (yy !== Bc[q] && ++x > cap) return Infinity; } return x + SC[ai].k; }
      // a column that others follow stays a word list (a source is never itself a link)
      var used = new Uint8Array(nc), tg = [];
      for (i = 0; i < nc; i++) if (isText[i] && cls[i] === 'D' && dist[i] >= 2) tg.push(i);
      tg.sort(function (x, y) { return wsz[y] - wsz[x] || y - x; });   // the column with the most word text first (it gains most as a link); ties: the earlier column stays the source
      for (var ti = 0; ti < tg.length; ti++) {
        var bi = tg[ti]; if (used[bi]) continue;
        var best = -1, bestX = Infinity;
        for (var ai = 0; ai < nc; ai++) { if (ai === bi || cls[ai] !== 'D') continue; var bx = breaksS(ai, bi, m * 0.01); if (bx < bestX) { bestX = bx; best = ai; } }
        if (best >= 0 && dist[best] < dist[bi] * 8 && bestX < Infinity) { cls[bi] = 'L'; src[bi] = best; used[best] = 1; }
      }
      for (i = 0; i < nc; i++) if (cls[i] === 'L' && cls[src[i]] !== 'D') { cls[i] = 'D'; src[i] = -1; }   // a link's source stays a word list
      return { cls: cls, src: src };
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
        out.push(maj === 3 ? group3(take, slices) : group(take, slices)); have -= take;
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
          if (!isText[i] || maj === 3) { x.vu(0); continue; }   // (2.0) format 3 streams carry no rank maps: sort ranks are made at the idle repack
          // each page's new words are already sorted: merge those runs (a full sort took 90 ms on 87k words in WebKitGTK)
          var W = dict[i].words, k = W.length, rank = mergeRanks(W, dict[i].runs.concat([k]));
          x.vu(k); putPiece(x, new Uint8Array(rank.buffer));
        }
        var ib = x.out(), tail = new Uint8Array(24), dv = new DataView(tail.buffer);
        dv.setUint32(0, ib.length, true); dv.setUint32(4, 0, true); dv.setUint32(8, Z().crc32(ib) >>> 0, true); dv.setUint32(12, 1, true);
        dv.setUint16(16, maj, true); dv.setUint16(18, 1, true); dv.setUint32(20, I.MAGIC, true);
        var end = new Uint8Array(ib.length + 24); end.set(ib); end.set(tail, ib.length); out.push(end);
        return out;
      },
      // after finish(): the start head with the whole stream's facts (rows, exact types, nulls, min/max, word counts,
      // longest), the same length as the first bytes sent. Write it over the start of the file when the file allows it.
      finalHead: function () {
        var hb = headBody(true); if (hb.length > area) throw new Error('LFCP: final facts do not fit the start room');
        return I.startHead(hb, area, 1 | 4, maj);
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
    var buf = new Uint8Array(0), pos = 0, head = null, dict = null, rowsSeen = 0, P = null, LM = null;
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
        pos += 12 + len; var start = rowsSeen, facts = []; onGroup(head.major === 3 ? decodeGroup3(body, facts) : decodeGroup(body, facts), start, facts);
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
    // (2.0) a format 3 page group (see group3 in the writer)
    function decodeGroup3(body, facts) {
      var r = new Rd(body), n = r.vu(), out = {}, i, j, o = rowsSeen, nc = head.cols.length;
      var pl = r.vu(); if (pl) { P = JSON.parse(td.decode(body.subarray(r.p, r.p + pl))); r.p += pl; LM = head.cols.map(function () { return []; }); P.isSrc = []; P.cls.forEach(function (k, q) { if (k === 'L') P.isSrc[P.src[q]] = 1; }); }
      if (!P) throw new Error('LFCP: joined mid-stream (format 3 streams need their first page group)');
      rowsSeen += n;
      var fl = r.vu(), fr = new Rd(body.subarray(r.p, r.p + fl)); r.p += fl;
      for (i = 0; i < nc; i++) {
        if (head.cols[i].encoding === 8) facts.push({ nulls: fr.vu(), newWords: fr.vu(), longestNew: fr.vu() });
        else { var nu = fr.vu(), mdv = new DataView(fr.b.buffer, fr.b.byteOffset + fr.p, 16); fr.p += 16; facts.push({ nulls: nu, min: mdv.getFloat64(0, true), max: mdv.getFloat64(8, true) }); }
      }
      var at = [], ln = [];
      for (i = 0; i < nc; i++) { ln.push(r.vu()); at.push(r.p); r.p += ln[i]; }
      var codesOf = [], order = [];
      for (i = 0; i < nc; i++) if (P.cls[i] !== 'L') order.push(i);
      for (i = 0; i < nc; i++) if (P.cls[i] === 'L') order.push(i);
      for (var oi = 0; oi < nc; oi++) {
        i = order[oi]; var c = head.cols[i], cr = new Rd(body.subarray(at[i], at[i] + ln[i])), ft = cr.vu(), num = c.encoding !== 8;
        var col = into ? into[c.name] : num ? new Float64Array(n) : new Array(n), base = into ? o : 0;
        if (ft === 1 || ft === 4 || ft === 7) {
          var np = cr.vu(), params = []; for (j = 0; j < np; j++) params.push(cr.vu());
          var nps = cr.vu(), ps = []; for (j = 0; j < nps; j++) ps.push(getPiece(cr));
          I.decNum({ enc: ft, params: params, ps: ps }, n, col.subarray(base, base + n));
        } else if (ft === FT_TABLE) {
          var tl = cr.vu(), tv = C.read(cr.b.subarray(cr.p, cr.p + tl), c.name); cr.p += tl;
          if (num) for (j = 0; j < n; j++) col[base + j] = tv[j] === null ? NaN : tv[j]; else for (j = 0; j < n; j++) col[base + j] = tv[j];
        } else if (ft === 8) {
          var D = dict[i], srt = cr.vu(), before = cr.vu(), k = cr.vu(), fresh;
          if (before !== D.length - 1) throw new Error('LFCP: joined mid-stream (column ' + c.name + ' had ' + before + ' words before this page; this reader saw ' + (D.length - 1) + ')');
          if (srt) { var pb = getPiece(cr), lb = getPiece(cr), bb = getPiece(cr); fresh = I.unFront(pb, lb, bb, k, new Array(k)); }
          else { var lp = getPiece(cr), wb = getPiece(cr); fresh = I.strsFrom(wb, I.unvarints(lp, k, new Float64Array(k)), k, new Array(k), 0); }
          for (j = 0; j < k; j++) D.push(fresh[j]);
          var w = cr.vu(), cp = getPiece(cr);
          if (w === 9 && into && !P.isSrc[i]) undvarFill(cp, n, col, base, D);   // no link reads these codes: words straight in
          else {
            var codes = w === 9 ? undvar(cp, n) : I.codeView(cp, w, n);
            (w === 1 ? fill1 : w === 2 ? fill2 : fill4)(col, base, D, codes, n);
            codesOf[i] = codes; if (!into) col.codes = codes;
          }
        } else if (ft === 10) {
          var nk = JSON.parse(td.decode(getPiece(cr))), ne = cr.vu(), ex = I.unvarints(getPiece(cr), ne, new Float64Array(ne)), exv = JSON.parse(td.decode(getPiece(cr)));
          var cs = codesOf[P.src[i]], L = LM[i], K = dict[P.src[i]].length;
          if (!cs) throw new Error('LFCP: damaged stream (link ' + c.name + ' has no source page)');
          if (!L.v) { L.v = []; L.has = new Uint8Array(0); }
          if (L.has.length < K) { var h2 = new Uint8Array(Math.max(K, L.has.length * 2)); h2.set(L.has); L.has = h2; while (L.v.length < h2.length) L.v.push(null); }
          linkFill(col, base, cs, n, L.v, L.has, nk, ex, exv, ne);
        } else throw new Error('LFCP: column ' + c.name + ' needs a newer reader (stream feature ' + ft + ')');
        if (!into) out[c.name] = col;
      }
      return out;
    }
    return { feed: feed, head: function () { return head; }, rows: function () { return rowsSeen; }, words: function (i) { return dict ? dict[i] : null; } };   // words(i)[c] is code c's word (code 0 = null)
  }
  // whole stream file -> { name: column }
  function readAll(file) {
    // the row count is the end index's first number: make each whole column once and decode pages straight into it
    var n = file.length, h = C.head(file), bad = 'LFCP: stream has no whole end index (cut short or damaged)';
    if (n < 24 + h.headBytes) throw new Error(bad);
    var dv = new DataView(file.buffer, file.byteOffset, n), ilen = dv.getUint32(n - 24, true);
    if (dv.getUint32(n - 4, true) !== I.MAGIC || ilen > n - 24 - h.headBytes) throw new Error(bad);
    var ib = file.subarray(n - 24 - ilen, n - 24); if ((Z().crc32(ib) >>> 0) !== dv.getUint32(n - 16, true)) throw new Error(bad);
    var rows = new Rd(ib).vu(), out = {};
    h.cols.forEach(function (c) { out[c.name] = c.encoding === 8 ? new Array(rows).fill(null) : new Float64Array(rows); });
    var rd = reader(function () {}, out); rd.feed(file.subarray(0, n - 24 - ilen));
    if (rd.rows() !== rows) throw new Error('LFCP: stream pages hold ' + rd.rows() + ' rows, its end index says ' + rows + ' (damaged)');
    return out;
  }
  return { version: '0.2.0', writer: writer, reader: reader, readAll: readAll };
}
