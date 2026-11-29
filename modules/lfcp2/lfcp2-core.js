/*!
 * lfcp2-core.js: LFCP format 2 writer and reader for flat tables (work in progress, design draft 1 of 2026.11.29).
 * Columns are cut into pages of 65,536 values. Each column picks its encoding on a sample: numbers through
 * memory-compression 3.x pages, whole-number differences or plain doubles; text as a shared word list plus small
 * codes, or plain lengths plus bytes. A column that is decided by another column ("link") stores only a lookup
 * table from the source column's groups plus the rows that break the rule (at most 1%).
 * Needs ZstdKit (zstd-kit.js) and MemoryCompression (memory-compression.js) loaded first.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Lfcp2Core = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var Z = root.ZstdKit, M = root.MemoryCompression;
  if (typeof require === 'function' && (!Z || !M)) {
    try { Z = Z || require('../zstd-kit/zstd-kit.js'); M = M || require('../memory-compression/memory-compression.js'); } catch (e) { /* page build */ }
  }
  var PAGE = 65536, LEVEL = 3, MAJOR = 2, MAGIC = 0x3143464c, EXC = 0.01;
  var KIND_NUM = 0, KIND_TEXT = 1;
  // encoding ids (design draft 1 registry)
  var E_F64 = 1, E_IDELTA = 4, E_MC = 7, E_DICT = 8, E_LINK = 10, E_TEXT = 12;
  var te = new TextEncoder(), td = new TextDecoder();

  // ---------- small byte tools ----------
  function Buf(cap) { this.b = new Uint8Array(cap || 1024); this.n = 0; }
  Buf.prototype.need = function (k) { if (this.n + k > this.b.length) { var nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; } };
  Buf.prototype.vu = function (v) { this.need(10); while (v >= 128) { this.b[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); } this.b[this.n++] = v; };
  Buf.prototype.bytes = function (x) { this.need(x.length); this.b.set(x, this.n); this.n += x.length; };
  Buf.prototype.out = function () { return this.b.slice(0, this.n); };
  function Rd(b) { this.b = b; this.p = 0; }
  Rd.prototype.vu = function () { var v = 0, m = 1, x; do { x = this.b[this.p++]; v += (x & 127) * m; m *= 128; } while (x & 128); return v; };
  Rd.prototype.str = function () { var n = this.vu(), s = td.decode(this.b.subarray(this.p, this.p + n)); this.p += n; return s; };

  function varints(a, n) { var o = new Buf(n * 2 + 16), i; for (i = 0; i < n; i++) o.vu(a[i]); return o.out(); }
  function unvarints(b, n, out) { var p = 0, i, v, m, x; for (i = 0; i < n; i++) { v = 0; m = 1; do { x = b[p++]; v += (x & 127) * m; m *= 128; } while (x & 128); out[i] = v; } return out; }

  // A piece is stored bytes; zstd when it saves space. raw = 0 means stored as is.
  function zpiece(bytes) {
    if (bytes.length < 32) return { b: bytes, raw: 0 };
    var c = Z.compress(bytes, LEVEL);
    return c.length < bytes.length ? { b: c, raw: bytes.length } : { b: bytes, raw: 0 };
  }
  function plainPiece(bytes) { return { b: bytes, raw: 0 }; }
  function sizeOf(ps) { var s = 0; for (var i = 0; i < ps.length; i++) s += ps[i].b.length + 6; return s; }

  function isNull(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }

  // ---------- nulls ----------
  function nullMap(col, n) {
    var m = null, i;
    for (i = 0; i < n; i++) if (isNull(col[i])) { if (!m) m = new Uint8Array((n + 7) >> 3); m[i >> 3] |= 1 << (i & 7); }
    return m;
  }

  // ---------- numbers ----------
  function encNumWith(how, f, n, pages) {
    // f: Float64Array with NaN for null. pages: list of page starts to encode (all when null)
    var ps = [], s, e, i, k;
    if (how === E_MC) {
      for (s = 0; s < n; s += PAGE) { if (pages && pages.indexOf(s) < 0) continue; ps.push(plainPiece(M.pack(f.subarray(s, Math.min(n, s + PAGE)), { mode: 'balanced' }))); }
      return { enc: E_MC, ps: ps, params: [] };
    }
    var nm = null, nn = 0;
    for (i = 0; i < n; i++) if (f[i] !== f[i]) { if (!nm) nm = new Uint8Array((n + 7) >> 3); nm[i >> 3] |= 1 << (i & 7); }
    var vals = new Float64Array(n); for (i = 0; i < n; i++) if (f[i] === f[i]) vals[nn++] = f[i];
    if (nm) ps.push(zpiece(nm));
    if (how === E_IDELTA) {
      var prev = 0, tmp = new Float64Array(PAGE);
      for (s = 0; s < nn; s += PAGE) {
        e = Math.min(nn, s + PAGE);
        if (pages && pages.indexOf(s) < 0) { prev = vals[e - 1]; continue; }
        for (i = s, k = 0; i < e; i++, k++) { var d = vals[i] - prev; prev = vals[i]; tmp[k] = d >= 0 ? 2 * d : -2 * d - 1; }
        ps.push(zpiece(varints(tmp, e - s)));
      }
      return { enc: E_IDELTA, ps: ps, params: [nm ? 1 : 0, nn] };
    }
    for (s = 0; s < nn; s += PAGE) { if (pages && pages.indexOf(s) < 0) continue; e = Math.min(nn, s + PAGE); ps.push(zpiece(new Uint8Array(vals.buffer.slice(s * 8, e * 8)))); }
    return { enc: E_F64, ps: ps, params: [nm ? 1 : 0, nn] };
  }
  function samplePages(n) { var p = [], s, i = 0; for (s = 0; s < n; s += PAGE, i++) if (i === 0 || i % 16 === 0) p.push(s); return p; }
  function toF64(col, n) {
    if (col instanceof Float64Array) return col;
    var f = new Float64Array(n), i; for (i = 0; i < n; i++) f[i] = isNull(col[i]) ? NaN : +col[i]; return f;
  }
  function encNum(col, n) {
    var f = toF64(col, n), i, x, intOk = true;
    for (i = 0; i < n; i++) { x = f[i]; if (x === x && (x !== Math.floor(x) || Math.abs(x) >= 1125899906842624 || (x === 0 && 1 / x < 0))) { intOk = false; break; } }
    var hows = [E_MC, E_F64]; if (intOk) hows.push(E_IDELTA);
    var sp = n > PAGE * 2 ? samplePages(n) : null, best = null, bs = Infinity;
    for (i = 0; i < hows.length; i++) { var r = encNumWith(hows[i], f, n, sp), sz = sizeOf(r.ps); if (sz < bs) { bs = sz; best = hows[i]; if (!sp) best = r; } }
    var out = sp ? encNumWith(best, f, n, null) : best;
    out.kind = KIND_NUM; return out;
  }
  function decNum(c, n, out) {
    var f = out || new Float64Array(n), ps = c.ps, s, i, k, j;
    if (c.enc === E_MC) { for (s = 0, j = 0; s < n; s += PAGE, j++) M.unpack(ps[j], { into: f.subarray(s, Math.min(n, s + PAGE)) }); return f; }
    var hasNulls = c.params[0], nn = c.params[1], pi = 0, nm = hasNulls ? ps[pi++] : null, vals = nm ? new Float64Array(nn) : f;
    if (c.enc === E_IDELTA) {
      var prev = 0;
      for (s = 0; s < nn; s += PAGE) {
        var e = Math.min(nn, s + PAGE), b = ps[pi++], q = 0, x, u, m;
        for (i = s; i < e; i++) {
          x = b[q++];
          if (x < 128) u = x;
          else { u = x & 127; m = 128; do { x = b[q++]; u += (x & 127) * m; m *= 128; } while (x & 128); }
          prev += (u % 2) ? -(u + 1) / 2 : u / 2; vals[i] = prev;
        }
      }
    } else {
      for (s = 0; s < nn; s += PAGE) { var p = ps[pi++], e2 = Math.min(nn, s + PAGE); vals.set(new Float64Array(p.buffer.slice(p.byteOffset, p.byteOffset + (e2 - s) * 8)), s); }
    }
    if (nm) { for (i = 0, k = 0; i < n; i++) f[i] = (nm[i >> 3] >> (i & 7)) & 1 ? NaN : vals[k++]; }
    return f;
  }

  // ---------- text ----------
  function utf8Len(s) { var n = s.length, i, c, l = n; for (i = 0; i < n; i++) { c = s.charCodeAt(i); if (c >= 128) { l += c < 2048 ? 1 : (c >= 0xd800 && c < 0xdc00) ? 2 : 2; if (c >= 0xd800 && c < 0xdc00) i++; } } return l; }
  // lengths + bytes for a list of strings (no nulls)
  function strBytes(list, from, to) {
    var tot = 0, i, lens = new Float64Array(to - from);
    for (i = from; i < to; i++) { lens[i - from] = utf8Len(list[i]); tot += lens[i - from]; }
    var b = new Uint8Array(tot), p = 0;
    for (i = from; i < to; i++) { var s = list[i]; if (lens[i - from] === s.length) { for (var j = 0; j < s.length; j++) b[p + j] = s.charCodeAt(j); p += s.length; } else { var r = te.encodeInto(s, b.subarray(p)); p += r.written; } }
    return [zpiece(varints(lens, to - from)), zpiece(b)];
  }
  // strings back from lengths + bytes; fast path when the bytes are all ASCII
  function unStr(lb, bb, n, out, o) { return strsFrom(bb, unvarints(lb, n, new Float64Array(n)), n, out, o); }
  function strsFrom(bb, lens, n, out, o) {
    var i, p = 0, all = td.decode(bb);
    if (all.length === bb.length) { for (i = 0; i < n; i++) { out[o + i] = all.substring(p, p + lens[i]); p += lens[i]; } }
    else {
      // not all ASCII: walk the bytes once to turn byte lengths into UTF-16 lengths, then cut the one decoded string
      var c = 0, j, x, e, cl;
      for (i = 0; i < n; i++) { e = p + lens[i]; cl = 0; for (j = p; j < e; j++) { x = bb[j]; if ((x & 0xc0) !== 0x80) cl += x >= 0xf0 ? 2 : 1; } out[o + i] = all.substring(c, c + cl); c += cl; p = e; }
    }
    return out;
  }
  // front coding over words in the given order, on UTF-8 bytes: shared start length, suffix lengths, suffix bytes
  function frontBytes(W, ord) {
    var k = ord.length, pre = new Float64Array(k), sl = new Float64Array(k), parts = new Array(k), prev = new Uint8Array(0), tot = 0, i, j, w;
    for (i = 0; i < k; i++) {
      w = te.encode(W[ord[i]]); j = 0; var m = Math.min(prev.length, w.length); while (j < m && prev[j] === w[j]) j++;
      pre[i] = j; sl[i] = w.length - j; parts[i] = w.subarray(j); tot += w.length - j; prev = w;
    }
    var sb = new Uint8Array(tot), p = 0; for (i = 0; i < k; i++) { sb.set(parts[i], p); p += parts[i].length; }
    return [zpiece(varints(pre, k)), zpiece(varints(sl, k)), zpiece(sb)];
  }
  // rebuilds every word's bytes into one buffer, then makes the strings in one decode
  function unFront(pb, lb, bb, k, out) {
    var pre = unvarints(pb, k, new Float64Array(k)), sl = unvarints(lb, k, new Float64Array(k)), lens = new Float64Array(k), tot = 0, i;
    for (i = 0; i < k; i++) { lens[i] = pre[i] + sl[i]; tot += lens[i]; }
    var all = new Uint8Array(tot), p = 0, q = 0, last = 0;
    for (i = 0; i < k; i++) { if (pre[i]) all.copyWithin(p, last, last + pre[i]); all.set(bb.subarray(q, q + sl[i]), p + pre[i]); q += sl[i]; last = p; p += lens[i]; }
    return strsFrom(all, lens, k, out, 0);
  }
  function codeWidth(k) { return k <= 256 ? 1 : k <= 65536 ? 2 : 4; }
  function codeBytes(codes, from, to, w) {
    var n = to - from, b, i;
    if (w === 1) { b = new Uint8Array(n); for (i = 0; i < n; i++) b[i] = codes[from + i]; return b; }
    if (w === 2) { var u = new Uint16Array(n); for (i = 0; i < n; i++) u[i] = codes[from + i]; return new Uint8Array(u.buffer); }
    var v = new Uint32Array(n); for (i = 0; i < n; i++) v[i] = codes[from + i]; return new Uint8Array(v.buffer);
  }
  // Text column analysis shared by the chooser and the link search: codes by first appearance, nulls get code k.
  function analyzeText(col, n) {
    var m = new Map(), codes = new Uint32Array(n), words = [], i, v, c, nulls = 0;
    for (i = 0; i < n; i++) {
      v = col[i];
      if (isNull(v)) { codes[i] = 0xffffffff; nulls++; continue; }
      c = m.get(v); if (c === undefined) { c = words.length; m.set(v, c); words.push(v); } codes[i] = c;
    }
    var k = words.length; if (nulls) for (i = 0; i < n; i++) if (codes[i] === 0xffffffff) codes[i] = k;
    return { codes: codes, words: words, k: k, nulls: nulls };
  }
  function encText(col, n, A) {
    A = A || analyzeText(col, n);
    var nn = n - A.nulls, ps = [], s, e, i;
    if (A.k < nn * 0.9) {
      // shared word list + one code page per 65,536 rows; null = code k. Two orders are priced on the first page:
      // first appearance (codes as they come), or sorted and front-coded (shared starts cut; codes become ranks).
      var K = A.k + (A.nulls ? 1 : 0), w = codeWidth(K), e1 = Math.min(n, PAGE);
      var wl = strBytes(A.words, 0, A.k), c1 = zpiece(codeBytes(A.codes, 0, e1, w));
      var ord = new Uint32Array(A.k); for (i = 0; i < A.k; i++) ord[i] = i;
      var W = A.words; ord.sort(function (x, y) { return W[x] < W[y] ? -1 : W[x] > W[y] ? 1 : 0; });
      var rank = new Uint32Array(K); for (i = 0; i < A.k; i++) rank[ord[i]] = i; if (A.nulls) rank[A.k] = A.k;
      var rc = new Uint32Array(n); for (i = 0; i < n; i++) rc[i] = rank[A.codes[i]];
      var fw = frontBytes(W, ord), c2 = zpiece(codeBytes(rc, 0, e1, w));
      var sorted = sizeOf(fw) + c2.b.length < sizeOf(wl) + c1.b.length, codes = sorted ? rc : A.codes;
      if (sorted) ps.push(fw[0], fw[1], fw[2]); else ps.push(wl[0], wl[1]);
      ps.push(sorted ? c2 : c1);
      for (s = PAGE; s < n; s += PAGE) ps.push(zpiece(codeBytes(codes, s, Math.min(n, s + PAGE), w)));
      return { kind: KIND_TEXT, enc: E_DICT, ps: ps, params: [A.k, A.nulls ? 1 : 0, w, sorted ? 1 : 0], A: A, gcodes: codes };
    }
    var nm = A.nulls ? nullMap(col, n) : null, list = nm ? [] : col;
    if (nm) { ps.push(zpiece(nm)); for (i = 0; i < n; i++) if (!isNull(col[i])) list.push(col[i]); }
    for (s = 0; s < nn; s += PAGE) { var pr = strBytes(list, s, Math.min(nn, s + PAGE)); ps.push(pr[0], pr[1]); }
    return { kind: KIND_TEXT, enc: E_TEXT, ps: ps, params: [nm ? 1 : 0, nn], A: A };
  }
  function decText(c, n, wantCodes) {
    var ps = c.ps, out = new Array(n), s, i, j, pi = 0;
    if (c.enc === E_DICT) {
      var k = c.params[0], hasNull = c.params[1], w = c.params[2], srt = c.params[3], words = srt ? unFront(ps[0], ps[1], ps[2], k, new Array(k + 1)) : unStr(ps[0], ps[1], k, new Array(k + 1), 0);
      words[k] = null; pi = srt ? 3 : 2;
      var codes = wantCodes ? new Uint32Array(n) : null;
      for (s = 0; s < n; s += PAGE) {
        var p = ps[pi++], e = Math.min(n, s + PAGE), cnt = e - s;
        var arr = w === 1 ? p : w === 2 ? new Uint16Array(p.buffer.slice(p.byteOffset, p.byteOffset + cnt * 2)) : new Uint32Array(p.buffer.slice(p.byteOffset, p.byteOffset + cnt * 4));
        for (i = 0; i < cnt; i++) out[s + i] = words[arr[i]];
        if (codes) codes.set(arr.subarray(0, cnt), s);
      }
      if (wantCodes) { out.codes = codes; out.groups = k + (hasNull ? 1 : 0); }
      return out;
    }
    var hasNulls = c.params[0], nn = c.params[1], nm = hasNulls ? ps[pi++] : null, list = nm ? new Array(nn) : out;
    for (s = 0; s < nn; s += PAGE) { var e2 = Math.min(nn, s + PAGE); unStr(ps[pi], ps[pi + 1], e2 - s, list, s); pi += 2; }
    if (nm) for (i = 0, j = 0; i < n; i++) out[i] = (nm[i >> 3] >> (i & 7)) & 1 ? null : list[j++];
    return out;
  }

  // ---------- groups (what a link looks up by) ----------
  // Text: dictionary codes (nulls = k). Numbers: first-appearance ids of values (NaN = one group).
  function numGroups(f, n) {
    var m = new Map(), g = new Uint32Array(n), i, x, c, nanG = -1;
    for (i = 0; i < n; i++) {
      x = f[i];
      if (x !== x) { if (nanG < 0) { nanG = m.size; m.set('nan', nanG); } g[i] = nanG; continue; }
      c = m.get(x); if (c === undefined) { c = m.size; m.set(x, c); } g[i] = c;
    }
    return { codes: g, groups: m.size };
  }

  // groups of a pair of columns: ids of (group of a1, group of a2) in first-seen order
  // codes renumbered in first-seen order (the canonical groups every link uses)
  function firstSeen(codes, k) {
    var map = new Int32Array(k).fill(-1), n = codes.length, g = new Uint32Array(n), m = 0, i, c;
    for (i = 0; i < n; i++) { c = map[codes[i]]; if (c < 0) c = map[codes[i]] = m++; g[i] = c; }
    return { codes: g, groups: m };
  }
  function pairGroups(G1, G2, n) {
    var m = new Map(), g = new Uint32Array(n), k2 = G2.groups, i, key, c;
    for (i = 0; i < n; i++) { key = G1.codes[i] * k2 + G2.codes[i]; c = m.get(key); if (c === undefined) { c = m.size; m.set(key, c); } g[i] = c; }
    return { codes: g, groups: m.size };
  }

  // ---------- links ----------
  function tryLink(gA, kA, colB, n, isNum, curSize) {
    var first = new Int32Array(kA).fill(-1), exc = [], lim = Math.floor(n * EXC), i, g, eqf = isNum ? function (a, b) { return a === b || (a !== a && b !== b); } : function (a, b) { return a === b || (isNull(a) && isNull(b)); };
    for (i = 0; i < n; i++) { g = gA[i]; if (first[g] < 0) first[g] = i; else if (!eqf(colB[first[g]], colB[i])) { exc.push(i); if (exc.length > lim) return null; } }
    var tab = isNum ? new Float64Array(kA) : new Array(kA);
    for (g = 0; g < kA; g++) tab[g] = colB[first[g]];
    var t = isNum ? encNum(tab, kA) : encText(tab, kA), sz = sizeOf(t.ps) + 16;
    if (sz >= curSize) return null;
    var ei = null, ev = null;
    if (exc.length) {
      var d = new Float64Array(exc.length); for (i = 0; i < exc.length; i++) d[i] = exc[i] - (i ? exc[i - 1] : 0);
      ei = zpiece(varints(d, exc.length));
      var vals = isNum ? new Float64Array(exc.length) : new Array(exc.length); for (i = 0; i < exc.length; i++) vals[i] = colB[exc[i]];
      ev = isNum ? encNum(vals, exc.length) : encText(vals, exc.length);
      sz += ei.b.length + 6 + sizeOf(ev.ps);
    }
    if (sz >= curSize) return null;
    return { kind: isNum ? KIND_NUM : KIND_TEXT, enc: E_LINK, sz: sz, t: t, ei: ei, ev: ev, ne: exc.length, kA: kA };
  }

  // FD check on a sample: share of sample rows where B is not decided by A
  function sampleRows(n, want) {
    if (n <= want) { var a = new Uint32Array(n); for (var i = 0; i < n; i++) a[i] = i; return a; }
    var r = new Uint32Array(want), half = want >> 1, step = (n - half) / (want - half), j;
    for (j = 0; j < half; j++) r[j] = j;
    for (j = half; j < want; j++) r[j] = Math.min(n - 1, Math.floor(half + (j - half) * step));
    return r;
  }

  // ---------- writer ----------
  // cols: { name: Float64Array (NaN = null) | Array of string/null | Array of numbers }
  function pack(cols, opts) {
    opts = opts || {};
    var names = Object.keys(cols), nc = names.length, n = nc ? cols[names[0]].length : 0, i, j;
    for (i = 0; i < nc; i++) if (cols[names[i]].length !== n) throw new Error('LFCP: columns differ in length (' + names[i] + ')');
    var isNum = names.map(function (k) { var c = cols[k]; if (ArrayBuffer.isView(c)) return true; for (var r = 0; r < c.length; r++) { var v = c[r]; if (v === null || v === undefined) continue; return typeof v === 'number'; } return false; });
    // 1) base encodings
    var enc = new Array(nc), groups = new Array(nc);
    for (i = 0; i < nc; i++) {
      if (isNum[i]) { enc[i] = encNum(cols[names[i]], n); }
      else { enc[i] = encText(cols[names[i]], n); groups[i] = firstSeen(enc[i].A.codes, enc[i].A.k + (enc[i].A.nulls ? 1 : 0)); }
      enc[i].size = sizeOf(enc[i].ps);
    }
    // 2) links: candidates from a sample, then a full check of the best few per column.
    // A linked column can be a source for a later link (chains); a source never becomes linked, so there are no loops.
    var link = new Array(nc), isSrc = new Uint8Array(nc);
    if (opts.links !== false && n >= 64 && nc > 1) {
      var S = sampleRows(n, 4096), ns = S.length, sg = new Array(nc), sk = new Int32Array(nc);
      var groupsOf = function (c) { if (!groups[c]) { groups[c] = numGroups(toF64(cols[names[c]], n), n); } return groups[c]; };
      var valsOf = function (c) { return isNum[c] ? toF64(cols[names[c]], n) : cols[names[c]]; };
      for (i = 0; i < nc; i++) {
        var G = groupsOf(i), m = new Map(), a = new Uint32Array(ns);
        for (j = 0; j < ns; j++) { var g = G.codes[S[j]], c2 = m.get(g); if (c2 === undefined) { c2 = m.size; m.set(g, c2); } a[j] = c2; }
        sg[i] = a; sk[i] = m.size;
      }
      var roots = []; for (i = 0; i < nc; i++) if (groupsOf(i).groups < n * 0.5) roots.push(i);
      var t = new Int32Array(ns + 1), slim = Math.floor(ns * EXC * 2) + 1;
      var breaks = function (aa, b, cap) { t.fill(-1, 0, sk[aa]); var ga = sg[aa], gb = sg[b], ex = 0; for (var r = 0; r < ns; r++) { var q = ga[r]; if (t[q] < 0) t[q] = gb[r]; else if (t[q] !== gb[r] && ++ex > cap) break; } return ex; };
      var reaches = function (x, b) {
        var st = [x], seen = new Uint8Array(nc);
        while (st.length) { var y = st.pop(); if (y === b) return true; if (seen[y]) continue; seen[y] = 1; var L = link[y]; if (L) { st.push(L.src); if (L.src2 !== undefined) st.push(L.src2); } }
        return false;
      };
      var setLinked = function (b, L) {
        link[b] = L; isSrc[L.src] = 1; if (L.src2 !== undefined) isSrc[L.src2] = 1;
      };
      for (var b = 0; b < nc; b++) {
        if (enc[b].size < 64) continue;
        var cands = [];
        for (var ri = 0; ri < roots.length; ri++) {
          var aa = roots[ri]; if (aa === b || reaches(aa, b)) continue;
          var bk = breaks(aa, b, slim); if (bk <= slim) cands.push([bk, groupsOf(aa).groups, aa]);
        }
        if (!cands.length) continue;
        cands.sort(function (x, y) { return x[0] - y[0] || x[1] - y[1]; });
        var best = null;
        for (var ci = 0; ci < cands.length && ci < 3; ci++) {
          var A = cands[ci][2], GA = groupsOf(A);
          var r = tryLink(GA.codes, GA.groups, valsOf(b), n, isNum[b], best ? best.sz : enc[b].size);
          if (r) { r.src = A; best = r; }
        }
        if (best) setLinked(b, best);
      }
      // two-column links for what is still unlinked: rank sources by rule-breaking rows on the sample, try pairs of the best 6
      if (opts.pairs !== false) {
        for (b = 0; b < nc; b++) {
          if (link[b] || enc[b].size < 256) continue;
          var rk = [];
          for (ri = 0; ri < roots.length; ri++) { aa = roots[ri]; if (aa === b || reaches(aa, b)) continue; rk.push([breaks(aa, b, ns), aa]); }
          rk.sort(function (x, y) { return x[0] - y[0]; }); rk = rk.slice(0, 6);
          best = null;
          for (var x1 = 0; x1 < rk.length; x1++) for (var x2 = x1 + 1; x2 < rk.length; x2++) {
            var a1 = rk[x1][1], a2 = rk[x2][1], P = pairGroups(groupsOf(a1), groupsOf(a2), n);
            if (P.groups >= n * 0.5) continue;
            r = tryLink(P.codes, P.groups, valsOf(b), n, isNum[b], best ? best.sz : enc[b].size);
            if (r) { r.src = a1; r.src2 = a2; best = r; }
          }
          if (best) setLinked(b, best);
        }
      }
    }
    // 3) lay out: pieces, 8-byte aligned, then index, head, trailer
    var out = [], off = 0, idx = new Buf(4096);
    function put(p) { var pad = (8 - (off & 7)) & 7; if (pad) { out.push(new Uint8Array(pad)); off += pad; } out.push(p.b); var o = off; off += p.b.length; return o; }
    function writeEnc(e) {
      idx.vu(e.kind); idx.vu(e.enc); idx.vu(e.params ? e.params.length : 0); if (e.params) for (var q = 0; q < e.params.length; q++) idx.vu(e.params[q]);
      idx.vu(e.ps.length); for (var q2 = 0; q2 < e.ps.length; q2++) { var o = put(e.ps[q2]); idx.vu(o); idx.vu(e.ps[q2].b.length); idx.vu(e.ps[q2].raw); }
    }
    idx.vu(n); idx.vu(nc);
    for (i = 0; i < nc; i++) {
      var nb = te.encode(names[i]); idx.vu(nb.length); idx.bytes(nb);
      var L = link[i];
      if (L) {
        if (L.src2 !== undefined) { idx.vu(2); idx.vu(L.src); idx.vu(L.src2); } else { idx.vu(1); idx.vu(L.src); }
        idx.vu(L.kA); idx.vu(L.ne); writeEnc(L.t);
        if (L.ne) { writeEnc({ kind: 0, enc: 0, params: [], ps: [L.ei] }); writeEnc(L.ev); }
      } else { idx.vu(0); writeEnc(enc[i]); }
    }
    var raw = idx.out(), zi = Z.compress(raw, LEVEL), useZ = zi.length < raw.length, ib = useZ ? zi : raw;
    var head = new Uint8Array(24), dv = new DataView(head.buffer);
    var pad = (8 - (off & 7)) & 7; if (pad) { out.push(new Uint8Array(pad)); off += pad; }
    out.push(ib); off += ib.length;
    dv.setUint32(0, ib.length, true); dv.setUint32(4, useZ ? raw.length : 0, true); dv.setUint32(8, Z.crc32(ib) >>> 0, true); dv.setUint32(12, 0, true);
    dv.setUint16(16, MAJOR, true); dv.setUint16(18, 0, true); dv.setUint32(20, MAGIC, true);
    out.push(head); off += 24;
    var file = new Uint8Array(off), p2 = 0; for (i = 0; i < out.length; i++) { file.set(out[i], p2); p2 += out[i].length; }
    return file;
  }
  function srcUsed(link, b) { for (var i = 0; i < link.length; i++) if (link[i] && link[i].src === b) return true; return false; }

  // ---------- reader ----------
  function open(file) {
    var n = file.length; if (n < 24) throw new Error('LFCP: file too short');
    var dv = new DataView(file.buffer, file.byteOffset, n);
    if (dv.getUint32(n - 4, true) !== MAGIC) throw new Error('LFCP: not an LFCP file');
    if (dv.getUint16(n - 8, true) !== MAJOR) throw new Error('LFCP: not a format 2 file');
    var ilen = dv.getUint32(n - 24, true), iraw = dv.getUint32(n - 20, true), crc = dv.getUint32(n - 16, true);
    var ib = file.subarray(n - 24 - ilen, n - 24);
    if ((Z.crc32(ib) >>> 0) !== crc) throw new Error('LFCP: index check failed (damaged file)');
    var r = new Rd(iraw ? Z.decompress(ib, iraw) : ib);
    function readEnc() {
      var e = { kind: r.vu(), enc: r.vu(), params: [], refs: [] }, np = r.vu(), q;
      for (q = 0; q < np; q++) e.params.push(r.vu());
      var nps = r.vu(); for (q = 0; q < nps; q++) e.refs.push([r.vu(), r.vu(), r.vu()]);
      return e;
    }
    var rows = r.vu(), nc = r.vu(), cols = [], byName = Object.create(null), i;
    for (i = 0; i < nc; i++) {
      var name = r.str(), c = { name: name, link: r.vu() };
      if (c.link) { c.src = r.vu(); if (c.link === 2) c.src2 = r.vu(); c.kA = r.vu(); c.ne = r.vu(); c.t = readEnc(); if (c.ne) { c.ei = readEnc(); c.ev = readEnc(); } c.kind = c.t.kind; }
      else { c.e = readEnc(); c.kind = c.e.kind; }
      cols.push(c); byName[name] = i;
    }
    return { file: file, rows: rows, cols: cols, byName: byName };
  }
  function load(h, e) {
    var ps = new Array(e.refs.length), i, rf;
    for (i = 0; i < e.refs.length; i++) { rf = e.refs[i]; var b = h.file.subarray(rf[0], rf[0] + rf[1]); ps[i] = rf[2] ? Z.decompress(b, rf[2]) : b; }
    return { kind: e.kind, enc: e.enc, params: e.params, ps: ps };
  }
  function decEnc(h, e, n, wantCodes) { var c = load(h, e); return c.kind === KIND_NUM ? decNum(c, n) : decText(c, n, wantCodes); }
  // groups of a column, as the writer computed them (codes for word-list text, first-appearance ids otherwise)
  function groupsFor(h, ci, memo) {
    var c = h.cols[ci];
    if (memo['g' + ci]) return memo['g' + ci];
    return (memo['g' + ci] = groupsOfCol(h, ci, memo));
  }
  function groupsOfCol(h, ci, memo) {
    var c = h.cols[ci];
    if (!c.link && c.e.enc === E_DICT) { var v = memo[ci] || decEnc(h, c.e, h.rows, true); memo[ci] = v; return firstSeen(v.codes, v.groups); }
    var vals = readCol(h, ci, memo);
    if (c.kind === KIND_NUM) return numGroups(vals, h.rows);
    var A = analyzeText(vals, h.rows); return firstSeen(A.codes, A.k + (A.nulls ? 1 : 0));
  }
  function readCol(h, ci, memo) {
    memo = memo || {};
    if (memo[ci]) return memo[ci];
    var c = h.cols[ci], n = h.rows, out, i;
    if (!c.link) out = decEnc(h, c.e, n, c.e.enc === E_DICT);
    else {
      var G = c.link === 2 ? pairGroups(groupsFor(h, c.src, memo), groupsFor(h, c.src2, memo), n) : groupsFor(h, c.src, memo), tab = decEnc(h, c.t, c.kA, false), codes = G.codes;
      if (c.kind === KIND_NUM) { out = new Float64Array(n); for (i = 0; i < n; i++) out[i] = tab[codes[i]]; }
      else { out = new Array(n); for (i = 0; i < n; i++) out[i] = tab[codes[i]]; }
      if (c.ne) {
        var ei = load(h, c.ei).ps[0], d = unvarints(ei, c.ne, new Float64Array(c.ne)), ev = decEnc(h, c.ev, c.ne, false), p = 0;
        for (i = 0; i < c.ne; i++) { p += d[i]; out[p] = ev[i]; }
      }
    }
    memo[ci] = out; return out;
  }
  function read(file, name, h) {
    h = h || open(file); var ci = h.byName[name]; if (ci === undefined) throw new Error('LFCP: no column ' + name);
    var v = readCol(h, ci, {}); if (v.codes) { delete v.codes; delete v.groups; } return v;
  }
  function readAll(file, h) {
    h = h || open(file); var memo = {}, out = {}, i;
    for (i = 0; i < h.cols.length; i++) out[h.cols[i].name] = readCol(h, i, memo);
    for (var k in out) if (out[k].codes) { delete out[k].codes; delete out[k].groups; }
    return out;
  }
  function init() { return Promise.resolve(Z.init ? Z.init() : 0).then(function () { return M.ready ? M.ready() : 0; }); }
  function describe(file) {
    var h = open(file); return h.cols.map(function (c) {
      var e = c.link ? c.t : c.e, sz = 0; (c.link ? [c.t, c.ei, c.ev] : [c.e]).forEach(function (x) { if (x) x.refs.forEach(function (rf) { sz += rf[1]; }); });
      return { name: c.name, kind: c.kind ? 'text' : 'num', enc: c.link ? 'link<-' + h.cols[c.src].name + (c.link === 2 ? '+' + h.cols[c.src2].name : '') + ' exc ' + c.ne : ({ 1: 'f64', 4: 'int-delta', 7: 'mc3', 8: 'dict', 12: 'text' })[e.enc], bytes: sz };
    });
  }
  return { version: '0.0.1', init: init, pack: pack, open: open, read: read, readAll: readAll, describe: describe, PAGE: PAGE };
});
