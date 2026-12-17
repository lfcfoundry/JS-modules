// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py; since 1.0.0).
// Format 2 tables: writer and reader.
// LFCP format 2 writer and reader for flat tables.
// Columns are cut into pages of 65,536 values. Each column picks its encoding on a sample: numbers through
// memory-compression 3.x pages, whole-number differences or plain doubles; text as a shared word list plus small
// codes, or plain lengths plus bytes. A column that is decided by another column ("link") stores only a lookup
// table from the source column's groups plus the rows that break the rule (at most 1%).
// Layout: every file starts with its metadata. The start head (24 bytes, then the head body and empty room) holds the
// exact type and facts of every column, the app state and the directory of extra parts; edit saves rewrite it in
// place, so the first head() bytes are always current. Then the pieces (8-byte aligned), the index and a 24-byte tail.
function v2Core(root, Z, M, url, selfSrc) {   // url: this file's address, read when the file loaded (1.2.1: format 2 is made on first use, when document.currentScript is gone); selfSrc (1.5.0): this file's code, for helpers started where there is no address
  // a column named __proto__ stays an own entry (o[k] = v and Object.assign would set the object's prototype instead)
  function ownSet(o, k, v) { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); else o[k] = v; return o; }
  function ownCopy(c) { var o = {}, k; for (k in c) if (Object.prototype.hasOwnProperty.call(c, k)) ownSet(o, k, c[k]); return o; }
  'use strict';
  var PAGE = 65536, LEVEL = 3, MAJOR = 2, MAGIC = 0x3143464c, HEAD_MAGIC = 0x5043464c /* "LFCP" */, EXC = 0.01, EXC_REPACK = 0.05;   // share of rows a link may keep as exceptions: first Save 1%; idle repack and remembered plans 5% (1.8.4, owner card 12.5)
  var KIND_NUM = 0, KIND_TEXT = 1;
  // format 3 (lfc-pack 2.0): the same pieces as format 2; the index lists, for each column, the features a reader needs
  // to read it and the length of its entry, so a reader that lacks a feature skips that column (and names it) instead of
  // refusing the whole file. Feature ids: the encoding ids below, 11 for a two-source link, 20 for patched rows (edit
  // saves). The core set (2.0) is frozen: a later feature gets a new id and ships with a plain fallback or on request.
  var FEAT_LINK2 = 11, FEAT_PATCH = 20;
  var FEATURES = { 1: 'plain doubles', 4: 'whole-number steps', 7: 'memory-compression numbers', 8: 'word list', 10: 'link', 11: 'two-source link', 12: 'plain text', 13: 'row template', 14: 'date-time', 15: 'JSON row shapes', 16: 'UUID text', 20: 'patched rows', 21: 'row order' };
  var KNOWN_FEAT = { 1: 1, 4: 1, 7: 1, 8: 1, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 16: 1, 20: 1, 21: 1 };
  var FEAT_ROWS = 21;   // (2.0) rows inserted or deleted by an edit save: the row order and the added rows (every column lists it)
  var MAJOR3 = 3;
  function isMajor(m) { return m === MAJOR || m === MAJOR3; }
  // oldestReader (Save option, owner's name 12.11): the oldest lfc-pack the file must open in. '2.0' or later (the
  // default): format 3 within the 2.0 core features. Any 1.x: a format 2 file, which lfc-pack 1.x reads.
  function fileMajor(opts) {
    var o = opts && opts.oldestReader; if (o === undefined || o === null) return MAJOR3;
    var m = /^(\d+)(?:\.(\d+))?/.exec(String(o)); if (!m) throw new TypeError("LFCP: oldestReader must look like '2.0' or '1.8'");
    return +m[1] >= 2 ? MAJOR3 : MAJOR;
  }
  function featName(id) { return FEATURES[id] || ('feature ' + id); }
  // sorted word lists restart their shared-start chain every FRONT_BLOCK words, so a reader can rebuild only the words
  // it needs (first screens, readRows) without rebuilding the whole list
  var FRONT_BLOCK = 1024;
  var PART_TABLE = 1, PART_DOC = 2, PART_BLOB = 3, PART_HEAD = 4, HEADN = 64, HEAD_MIN = 16384, PART_SORT = 5, SORTN = 64;   // PART_SORT (2.0): the first SORTN rows of each column sorted up and down, for a sorted first page   // PART_HEAD (2.0): the first HEADN rows again as a small table, for a first page; older readers skip it
  // encoding ids (design draft 1 registry)
  var E_F64 = 1, E_IDELTA = 4, E_MC = 7, E_DICT = 8, E_LINK = 10, E_TEXT = 12, E_TMPL = 13, E_DATE = 14, E_UUID = 16, MINOR = 2;
  var te = new TextEncoder(), td = new TextDecoder();
  // wasm/v2-text.wasm (wasm/v2-text.c, rebuilt by wasm/build-v2-text.sh): word finding and sorting on bytes
  var TEXT_WASM = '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';
  var TW = null;
  function b64bytes(s) { if (typeof atob === 'function') { var b = atob(s), o = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; } return new Uint8Array(Buffer.from(s, 'base64')); }
  function tw() {
    if (TW !== null) return TW;
    try { var x = new WebAssembly.Instance(new WebAssembly.Module(b64bytes(TEXT_WASM)), {}).exports; TW = { x: x, base: (x.__heap_base.value + 15) & ~15 }; } catch (e) { TW = false; }
    return TW;
  }
  function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  // ---------- small byte tools ----------
  function Buf(cap) { this.b = new Uint8Array(cap || 1024); this.n = 0; }
  Buf.prototype.need = function (k) { if (this.n + k > this.b.length) { var nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; } };
  Buf.prototype.vu = function (v) { this.need(10); while (v >= 128) { this.b[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); } this.b[this.n++] = v; };
  Buf.prototype.bytes = function (x) { this.need(x.length); this.b.set(x, this.n); this.n += x.length; };
  Buf.prototype.out = function () { return this.b.slice(0, this.n); };
  function Rd(b) { this.b = b; this.p = 0; }
  Rd.prototype.vu = function () { var v = 0, m = 1, x; do { x = this.b[this.p++]; v += (x & 127) * m; m *= 128; } while (x & 128); return v; };
  // a piece's check value (up to 2^32, so not a small whole number): read by its own copy of vu so the busy vu above keeps returning small whole numbers (WebKit slows every caller of vu otherwise); callers keep it as a signed 32-bit number (| 0) so the ref arrays stay whole-number arrays
  Rd.prototype.vck = function () { var v = 0, m = 1, x; do { x = this.b[this.p++]; v += (x & 127) * m; m *= 128; } while (x & 128); return v; };
  Rd.prototype.str = function () { var n = this.vu(), s = td.decode(this.b.subarray(this.p, this.p + n)); this.p += n; return s; };

  function varints(a, n) { var o = new Buf(n * 2 + 16), i; for (i = 0; i < n; i++) o.vu(a[i]); return o.out(); }
  function unvarints(b, n, out) { var p = 0, i, v, m, x; for (i = 0; i < n; i++) { v = 0; m = 1; do { x = b[p++]; v += (x & 127) * m; m *= 128; } while (x & 128); out[i] = v; } return out; }

  // A piece is stored bytes; zstd when it saves space. raw = 0 means stored as is.
  // idle repack: level 15; a piece over 4 MiB keeps level 9 (one huge text piece took 10x longer at 15+ for a few % size)
  function zlv(n) { return LEVEL === 15 && n > 4194304 ? 9 : LEVEL; }
  // (2.0) a long text piece over 4 MiB at the idle repack on helpers: kept back here and squeezed as 4 frames back to back on the
  // helpers (splitFrames), instead of one frame on the calling thread (Wikipedia: about 1.3 s on the page's own thread before)
  var SPLIT_MIN = 4194304, DEFER = false, FIRST_FRAME = 524288;
  function zpiece(bytes) {
    if (bytes.length < 32) return { b: bytes, raw: 0 };
    if (DEFER && bytes.length > SPLIT_MIN) return { b: bytes, raw: 0, defer: zlv(bytes.length) };
    var c = Z.compress(bytes, zlv(bytes.length));
    return c.length < bytes.length ? { b: c, raw: bytes.length, ck: Z.adler32 ? Z.adler32(c) : -1 } : { b: bytes, raw: 0, ck: -1 };   // ck: the damage check, summed here (helpers too); -1: sum it when written
  }
  function plainPiece(bytes) { return { b: bytes, raw: 0 }; }
  // (2.0) format 3: each piece carries its stored bytes' Adler-32 plus 1, checked when it is read, so a damaged file stops with
  // an error instead of reading wrong values (owner card 12.12). 0 = no check: long text kept as it is at a Save (checking
  // 21 MB of Wikipedia text made its Save 24-39% slower); the idle repack squeezes that text and checks it
  // the Adler-32 of a squeezed piece is worked out inside the Zstandard module as the piece is made, and checked on the copy the
  // unsqueeze makes anyway: only pieces stored as they are pay a copy for their check
  // zlib Adler-32 of a piece's stored bytes (the damage check), in plain JavaScript: 3,800-byte runs keep both sums under 2^31, so they stay small whole numbers (faster in WebKit)
  function adler32(b) {
    var a = 1, c = 0, n = b.length, i = 0, e, e16;
    while (i < n) {
      e = Math.min(n, i + 3800); e16 = e - 15;
      for (; i < e16; i += 16) {
        a += b[i]; c += a; a += b[i + 1]; c += a; a += b[i + 2]; c += a; a += b[i + 3]; c += a;
        a += b[i + 4]; c += a; a += b[i + 5]; c += a; a += b[i + 6]; c += a; a += b[i + 7]; c += a;
        a += b[i + 8]; c += a; a += b[i + 9]; c += a; a += b[i + 10]; c += a; a += b[i + 11]; c += a;
        a += b[i + 12]; c += a; a += b[i + 13]; c += a; a += b[i + 14]; c += a; a += b[i + 15]; c += a;
      }
      for (; i < e; i++) { a += b[i]; c += a; }
      a = (a % 65521) | 0; c = (c % 65521) | 0;
    }
    return ((c << 16) | a) >>> 0;
  }
  function pieceCheck(p) { return p.nock ? 0 : (p.ck >= 0 ? p.ck : adler32(p.b)) + 1; }
  function pieceAt(file, rf, inf) {
    var b = file.subarray(rf[0], rf[0] + rf[1]);
    if (rf[3] && rf[2]) return infChecked(b, rf[2], rf[3] - 1, inf);   // squeezed: summed inside zstd-kit on the copy it makes anyway
    if (rf[3] && ((adler32(b) + 1) | 0) !== rf[3]) throw new Error('LFCP: piece check failed (damaged file)');
    return rf[2] ? (inf ? inf(b, rf[2]) : Z.decompress(b, rf[2])) : b;
  }
  // a checked squeezed piece: into the read arena when inf is the arena reader and there is room, else a new array
  function infChecked(b, raw, a, inf) {
    var o = null; if (inf === inflate && AR.buf && AR.at + raw <= AR.buf.byteLength) { o = new Uint8Array(AR.buf, AR.at, raw); AR.at = (AR.at + raw + 7) & ~7; }
    try { return Z.decompressChecked(b, raw, a, o); } catch (e) { throw new Error('LFCP: piece check failed (damaged file)'); }
  }
  function sizeOf(ps) { var s = 0; for (var i = 0; i < ps.length; i++) s += ps[i].b.length + 6; return s; }

  function isNull(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v); }

  // ---------- nulls ----------
  function nullMap(col, n) {
    var m = null, i;
    for (i = 0; i < n; i++) if (isNull(col[i])) { if (!m) m = new Uint8Array((n + 7) >> 3); m[i >> 3] |= 1 << (i & 7); }
    return m;
  }

  // ---------- numbers ----------
  // pre (1.5.6): the null mask, packed values and pieces already made for this column, shared by encNum's sample tries
  // and its final full encoding (each try used to redo two passes over every row; taxi number columns 30-40 ms each)
  function numPre(f, n) {
    var nm = null, nn = 0, i;
    for (i = 0; i < n; i++) if (f[i] !== f[i]) { if (!nm) nm = new Uint8Array((n + 7) >> 3); nm[i >> 3] |= 1 << (i & 7); }
    var vals = f; if (nm) { vals = new Float64Array(n); for (i = 0; i < n; i++) if (f[i] === f[i]) vals[nn++] = f[i]; } else nn = n;
    return { nm: nm, nn: nn, vals: vals, nmp: null, got: {} };
  }
  function encNumWith(how, f, n, pages, pre) {
    // f: Float64Array with NaN for null. pages: list of page starts to encode (all when null)
    var ps = [], s, e, i, k, got = pre ? (pre.got[how] = pre.got[how] || {}) : {};
    if (how === E_MC) {
      for (s = 0; s < n; s += PAGE) { if (pages && pages.indexOf(s) < 0) continue; ps.push(got[s] || (got[s] = plainPiece(M.pack(f.subarray(s, Math.min(n, s + PAGE)), { mode: 'balanced' })))); }
      return { enc: E_MC, ps: ps, params: [] };
    }
    pre = pre || numPre(f, n);
    var nm = pre.nm, nn = pre.nn, vals = pre.vals;
    if (nm) ps.push(pre.nmp || (pre.nmp = zpiece(nm)));
    if (how === E_IDELTA) {
      var prev = 0, tmp = null;
      for (s = 0; s < nn; s += PAGE) {
        e = Math.min(nn, s + PAGE);
        if (pages && pages.indexOf(s) < 0) { prev = vals[e - 1]; continue; }
        if (!got[s]) { tmp = tmp || new Float64Array(PAGE); for (i = s, k = 0; i < e; i++, k++) { var d = vals[i] - prev; prev = vals[i]; tmp[k] = d >= 0 ? 2 * d : -2 * d - 1; } got[s] = zpiece(varints(tmp, e - s)); }
        else prev = vals[e - 1];
        ps.push(got[s]);
      }
      return { enc: E_IDELTA, ps: ps, params: [nm ? 1 : 0, nn] };
    }
    for (s = 0; s < nn; s += PAGE) { if (pages && pages.indexOf(s) < 0) continue; e = Math.min(nn, s + PAGE); ps.push(got[s] || (got[s] = zpiece(new Uint8Array(vals.buffer.slice(vals.byteOffset + s * 8, vals.byteOffset + e * 8))))); }
    return { enc: E_F64, ps: ps, params: [nm ? 1 : 0, nn] };
  }
  function samplePages(n) { var p = [], s, i = 0; for (s = 0; s < n; s += PAGE, i++) if (i === 0 || i % 16 === 0) p.push(s); return p; }
  function toF64(col, n) {
    if (col instanceof Float64Array) return col;
    var f = new Float64Array(n), i; for (i = 0; i < n; i++) f[i] = isNull(col[i]) ? NaN : +col[i]; return f;
  }
  function encNum(col, n, whole) {   // whole: price on the whole column (link lookup tables)
    var f = toF64(col, n), i, x, intOk = true;
    for (i = 0; i < n; i++) { x = f[i]; if (x === x && (x !== Math.floor(x) || Math.abs(x) >= 1125899906842624 || (x === 0 && 1 / x < 0))) { intOk = false; break; } }
    var hows = [E_MC, E_F64]; if (intOk) hows.push(E_IDELTA);
    var sp = n > PAGE * 2 ? samplePages(n) : null, best = null, bs = Infinity;
    // memory-compression must beat the plain choices by more than 5% (design 1.10: costs nothing; they decode faster)
    // (2.0) a column sampled for its layout (over 2 pages) is priced on its first 16,384 rows, not a whole page (a page of
    // each of 3 layouts cost more than the column's own encoding; files the same size within 2 bytes on 6 tables)
    var pre = numPre(f, n), m0 = whole ? 0 : typeof globalThis !== 'undefined' && globalThis.__NUMSAMP !== undefined ? globalThis.__NUMSAMP | 0 : 16384;
    // (2.0) also columns of 32,769 rows to 2 pages (priced on their whole length 3 times before)
    var b0 = 0, out;
    if (m0 && (sp || n > m0 * 2)) {
      var f0 = f.subarray(0, m0); for (i = 0; i < hows.length; i++) { var r0 = encNumWith(hows[i], f0, m0, null, null), s0 = sizeOf(r0.ps) * (hows[i] === E_MC ? 1.0 / 0.95 : 1); if (s0 < bs) { bs = s0; best = hows[i]; b0 = sizeOf(r0.ps); } }
    }
    if (b0) {
      // (2.0) guard: when the whole column comes out more than 1.25x the size its first 16,384 rows promised, the data changed
      // after the sample, so price on the whole column as before (stage 1 trick tables: up to 4x bigger without this)
      out = encNumWith(best, f, n, null, pre);
      if (sizeOf(out.ps) <= b0 * (n / m0) * 1.25 + 64) { out.kind = KIND_NUM; return out; }
      var keep = out, kb = best; best = null; bs = Infinity;
      for (i = 0; i < hows.length; i++) { var rg = hows[i] === kb && !sp ? keep : encNumWith(hows[i], f, n, sp, pre), sg = sizeOf(rg.ps) * (hows[i] === E_MC ? 1.0 / 0.95 : 1); if (sg < bs) { bs = sg; best = hows[i]; if (!sp) best = rg; } }
      out = typeof best === 'number' ? (best === kb ? keep : encNumWith(best, f, n, null, pre)) : best;
      out.kind = KIND_NUM; return out;
    }
    for (i = 0; i < hows.length; i++) { var r = encNumWith(hows[i], f, n, sp, pre), sz = sizeOf(r.ps) * (hows[i] === E_MC ? 1.0 / 0.95 : 1); if (sz < bs) { bs = sz; best = hows[i]; if (!sp) best = r; } }
    out = typeof best === 'number' ? encNumWith(best, f, n, null, pre) : best;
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
      for (s = 0; s < nn; s += PAGE) { var p = ps[pi++], e2 = Math.min(nn, s + PAGE); vals.set((p.byteOffset & 7) === 0 ? new Float64Array(p.buffer, p.byteOffset, e2 - s) : new Float64Array(p.buffer.slice(p.byteOffset, p.byteOffset + (e2 - s) * 8)), s); }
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
  // (2.0) only the flagged words of a plain word list (others left empty): their bytes found from the lengths, each decoded alone
  function someStr(lb, bb, n, need) {
    var lens = unvarints(lb, n, new Float64Array(n)), out = new Array(n + 1), p = 0, i, j, e, a;
    for (i = 0; i < n; i++) { e = p + lens[i];
      if (need[i]) { a = true; for (j = p; j < e; j++) if (bb[j] > 127) { a = false; break; }
        out[i] = !a ? td.decode(bb.subarray(p, e)) : e - p < 64 ? String.fromCharCode.apply(null, bb.subarray(p, e)) : td.decode(bb.subarray(p, e)); }
      p = e; }
    return out;
  }
  function unStr(lb, bb, n, out, o) { return strsFrom(bb, unvarints(lb, n, new Float64Array(n)), n, out, o); }
  function strsFrom(bb, lens, n, out, o) {
    var i, p = 0;
    if (bb.length >= n * 256) { for (i = 0; i < n; i++) { out[o + i] = td.decode(bb.subarray(p, p + lens[i])); p += lens[i]; } return out; }   // (2.0) long values: one decode each (no byte walk)
    var all = td.decode(bb);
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
    var W = tot > 16384 ? tw() : null;
    if (W) {
      // big word lists: rebuild the bytes in wasm (one memory copy per piece instead of two typed-array calls per word)
      var x = W.x, oPre = W.base, oSl = oPre + k * 4, oSuf = oSl + k * 4, oOut = (oSuf + bb.length + 15) & ~15, end = oOut + tot;
      if (x.ensure(end)) {
        var mem = x.memory.buffer, P = new Uint32Array(mem, oPre, k), S = new Uint32Array(mem, oSl, k);
        for (i = 0; i < k; i++) { P[i] = pre[i]; S[i] = sl[i]; }
        new Uint8Array(mem, oSuf, bb.length).set(bb);
        x.unfront(k, oPre, oSl, oSuf, oOut);
        return strsFrom(new Uint8Array(x.memory.buffer, oOut, tot), lens, k, out, 0);
      }
    }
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
  // Text columns are encoded from UTF-8 bytes: the column is joined into one string, encoded once, and words are found
  // with a typed hash table over byte ranges (no Map, no per-row strings).
  function textBytes(F) {
    var n = F.n, L = F.lens, all = te.encode(F.joined), bl = new Uint32Array(n), off = new Uint32Array(n), i, p = 0, q = 0, l, nulls = 0;
    if (all.length === F.joined.length) { for (i = 0; i < n; i++) { l = L[i]; off[i] = p; if (l === 0xffffffff) { bl[i] = 0; nulls++; } else { bl[i] = l; p += l; } } }
    else {
      var js = F.joined;
      for (i = 0; i < n; i++) {
        l = L[i]; off[i] = p;
        if (l === 0xffffffff) { bl[i] = 0; nulls++; continue; }
        var e = q + l, b = 0, c;
        for (; q < e; q++) { c = js.charCodeAt(q); b += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c < 0xdc00 && q + 1 < e) ? (q++, 4) : 3; }
        bl[i] = b; p += b;
      }
    }
    return { all: all, off: off, len: bl, n: n, nulls: nulls, isNullLen: L };
  }
  function analyzeBytes(T) {
    var n = T.n, all = T.all, off = T.off, len = T.len, NL = T.isNullLen, cap = 1, i, j, h, o, l, id, wo, wl2, eq;
    while (cap < (n - T.nulls) * 2 + 2) cap <<= 1;
    var tab = new Int32Array(cap).fill(-1), mask = cap - 1, codes = new Uint32Array(n), wOff = new Uint32Array(n - T.nulls + 1), wLen = new Uint32Array(n - T.nulls + 1), wHash = new Int32Array(n - T.nulls + 1), k = 0;
    for (i = 0; i < n; i++) {
      if (NL[i] === 0xffffffff) { codes[i] = 0xffffffff; continue; }
      o = off[i]; l = len[i]; h = 0x811c9dc5 ^ l;
      for (j = 0; j + 4 <= l; j += 4) h = Math.imul(h ^ (all[o + j] | (all[o + j + 1] << 8) | (all[o + j + 2] << 16) | (all[o + j + 3] << 24)), 0x01000193) ^ (h >>> 15);
      for (; j < l; j++) h = Math.imul(h ^ all[o + j], 0x01000193);
      h ^= h >>> 16; var slot = h & mask;
      for (;;) {
        id = tab[slot];
        if (id < 0) { tab[slot] = id = k; wOff[k] = o; wLen[k] = l; wHash[k] = h; k++; break; }
        if (wHash[id] === h && wLen[id] === l) { wo = wOff[id]; eq = true; for (j = 0; j < l; j++) if (all[wo + j] !== all[o + j]) { eq = false; break; } if (eq) break; }
        slot = (slot + 1) & mask;
      }
      codes[i] = id;
    }
    if (T.nulls) for (i = 0; i < n; i++) if (codes[i] === 0xffffffff) codes[i] = k;
    return { codes: codes, k: k, nulls: T.nulls, wOff: wOff, wLen: wLen, all: all };
  }
  // Same result as analyzeBytes, from the strings themselves: a Map finds words (fast when the engine already knows the
  // strings' hashes, as after JSON.parse), and only the distinct words are encoded to bytes.
  function analyzeMap(col, n) {
    var m = new Map(), codes = new Uint32Array(n), words = [], i, v, c, nulls = 0;
    for (i = 0; i < n; i++) {
      v = col[i];
      if (v === null || v === undefined) { codes[i] = 0xffffffff; nulls++; continue; }
      if (typeof v !== 'string') v = String(v);
      c = m.get(v); if (c === undefined) { c = words.length; m.set(v, c); words.push(v); } codes[i] = c;
    }
    var k = words.length; if (nulls) for (i = 0; i < n; i++) if (codes[i] === 0xffffffff) codes[i] = k;
    var lens = new Uint32Array(k), tot = 0; for (i = 0; i < k; i++) { lens[i] = words[i].length; tot += lens[i]; }
    var joined = words.join(''), all = te.encode(joined), wOff = new Uint32Array(k), wLen = new Uint32Array(k), p = 0, ascii = all.length === joined.length;
    if (all.length === joined.length) { for (i = 0; i < k; i++) { wOff[i] = p; wLen[i] = lens[i]; p += lens[i]; } }
    else { for (i = 0; i < k; i++) { var b = utf8Len(words[i]); wOff[i] = p; wLen[i] = b; p += b; } }
    return { codes: codes, k: k, nulls: nulls, wOff: wOff, wLen: wLen, all: all, words: words, map: m, ascii: ascii };
  }
  function cmpBytes(all, ao, al, bo, bl) { var m = al < bl ? al : bl, j, d; for (j = 0; j < m; j++) { d = all[ao + j] - all[bo + j]; if (d) return d; } return al - bl; }
  // lengths + bytes of the words in the given order (null order = first seen)
  function wordBytes(A, ord, cnt) {
    // 1.5.6: big lists in wasm (front() with blocks of one word: no shared starts, the same lengths and bytes)
    if ((cnt || A.k) >= 4096 && wasmWords(A) && (!ord || ord instanceof Uint32Array)) {
      var o2 = ord; if (!o2) { o2 = new Uint32Array(A.k); for (var q = 0; q < A.k; q++) o2[q] = q; }
      var r = frontWasm(A, o2, cnt || A.k, 1); if (r) return [zpiece(r[1]), zpiece(r[2])];
    }
    var k = cnt || A.k, lens = new Float64Array(k), tot = 0, i, w;
    for (i = 0; i < k; i++) { w = ord ? ord[i] : i; lens[i] = A.wLen[w]; tot += A.wLen[w]; }
    var b = new Uint8Array(tot), p = 0; for (i = 0; i < k; i++) { w = ord ? ord[i] : i; b.set(A.all.subarray(A.wOff[w], A.wOff[w] + A.wLen[w]), p); p += A.wLen[w]; }
    return [zpiece(varints(lens, k)), zpiece(b)];
  }
  // 1.5.5: big word lists are front-coded in wasm (taxi pick-up times, 829,411 words: 160-290 -> about 70 ms with zstd), same bytes
  function wasmWords(A) { return A.wOff instanceof Uint32Array && A.wLen instanceof Uint32Array; }
  function frontWasm(A, ord, k, block) {
    var W = tw(); if (!W) return null;
    var x = W.x, K = A.wOff.length, tot = A.all.length, oAll = W.base, oOff = (oAll + tot + 15) & ~15, oLen = oOff + K * 4, oOrd = oLen + K * 4,
      oPv = oOrd + k * 4, oSv = oPv + k * 5, oSb = oSv + k * 5, oL = (oSb + tot + 15) & ~15, end = oL + 16;
    if (!x.ensure(end)) return null;
    var mem = x.memory.buffer;
    // the words stay in wasm memory between the sample call and the full call of one encTextA (nothing else uses this
    // module in between); a grown memory is a new buffer, so they are copied again then
    if (A._fwm !== mem) { new Uint8Array(mem, oAll, tot).set(A.all); new Uint32Array(mem, oOff, K).set(A.wOff); new Uint32Array(mem, oLen, K).set(A.wLen); A._fwm = mem; }
    new Uint32Array(mem, oOrd, k).set(ord.subarray(0, k));
    x.front(k, oAll, oOff, oLen, oOrd, block, oPv, oSv, oSb, oL);
    mem = x.memory.buffer; var L = new Uint32Array(mem, oL, 3);
    return [new Uint8Array(mem, oPv, L[0]).slice(), new Uint8Array(mem, oSv, L[1]).slice(), new Uint8Array(mem, oSb, L[2]).slice()];
  }
  function frontWords(A, ord, cnt) {
    if ((cnt || A.k) >= 4096 && wasmWords(A) && ord instanceof Uint32Array) { var fw = frontWasm(A, ord, cnt || A.k, FRONT_BLOCK); if (fw) return [zpiece(fw[0]), zpiece(fw[1]), zpiece(fw[2])]; }
    var k = cnt || A.k, pre = new Float64Array(k), sl = new Float64Array(k), tot = 0, i, j, po = 0, pl = 0, all = A.all;
    for (i = 0; i < k; i++) { var o = A.wOff[ord[i]], l = A.wLen[ord[i]], m = i & (FRONT_BLOCK - 1) ? Math.min(pl, l) : 0; j = 0; while (j < m && all[po + j] === all[o + j]) j++; pre[i] = j; sl[i] = l - j; tot += l - j; po = o; pl = l; }
    var sb = new Uint8Array(tot), p = 0; for (i = 0; i < k; i++) { var o2 = A.wOff[ord[i]] + pre[i]; sb.set(all.subarray(o2, o2 + sl[i]), p); p += sl[i]; }
    return [zpiece(varints(pre, k)), zpiece(varints(sl, k)), zpiece(sb)];
  }
  // word finding in wasm, from a joined column (one string plus UTF-16 lengths; 0xffffffff = null)
  // (2.0) long text at a format 3 Save (stored as it is, squeezed at the idle repack): values encoded straight into one
  // buffer of its own and matched by byte length, so no copy into wasm memory and back and no hash over every byte (WebKitGTK:
  // 25 ms of a 115 ms Wikipedia Save). Gives what analyzeWasm gives the plain path (same codes, k, words in first-seen order);
  // a column with many repeats, or more than 8 different values of one length, goes the usual way.
  // WebKit (JavaScriptCore) only: TextEncoder.encodeInto took 57 ms on Wikipedia's 21 million characters in WebKitGTK 2.52.6,
  // this loop 25; in Firefox 158 (7 vs 33 ms) and Chromium 156 (37 vs 67) encodeInto wins, so they keep it. Same bytes as
  // encodeInto: a lone surrogate becomes EF BF BD. The caller leaves room for 3 bytes a character.
  var JS_UTF8 = typeof globalThis !== 'undefined' && globalThis.__JSUTF8 !== undefined ? !!globalThis.__JSUTF8
    : typeof navigator === 'object' && navigator !== null && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);
  function utf8At(s, u, w) {
    for (var j = 0, L = s.length, c, d; j < L; j++) {
      c = s.charCodeAt(j);
      if (c < 128) u[w++] = c;
      else if (c < 2048) { u[w++] = 192 | c >> 6; u[w++] = 128 | c & 63; }
      else if (c >= 0xd800 && c < 0xe000) {
        if (c < 0xdc00 && j + 1 < L && (d = s.charCodeAt(j + 1)) >= 0xdc00 && d < 0xe000) {
          j++; c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
          u[w++] = 240 | c >> 18; u[w++] = 128 | c >> 12 & 63; u[w++] = 128 | c >> 6 & 63; u[w++] = 128 | c & 63;
        } else { u[w++] = 0xef; u[w++] = 0xbf; u[w++] = 0xbd; }
      }
      else { u[w++] = 224 | c >> 12; u[w++] = 128 | c >> 6 & 63; u[w++] = 128 | c & 63; }
    }
    return w;
  }
  function longJs(F) {
    var n = F.n, L = F.lens, src = F.src, i, j, l, q, sv, nulls = 0, cap = Math.ceil(F.jlen * 1.125) + 1024;
    var buf = new Uint8Array(cap), wrote = 0, off = new Uint32Array(n), len = new Uint32Array(n);
    for (i = 0; i < n; i++) {
      l = L[i]; off[i] = wrote; if (l === 0xffffffff) { len[i] = l; nulls++; continue; }
      sv = src[i]; if (typeof sv !== 'string') sv = String(sv);
      if (cap - wrote < sv.length * 3) { cap = Math.max(cap * 2, wrote + sv.length * 3); var nb = new Uint8Array(cap); nb.set(buf.subarray(0, wrote)); buf = nb; }
      q = JS_UTF8 ? utf8At(sv, buf, wrote) - wrote : te.encodeInto(sv, buf.subarray(wrote)).written; len[i] = q; wrote += q;
    }
    var nn = n - nulls, codes = new Uint32Array(n), byLen = new Map(), k = 0, wOff = new Uint32Array(nn), wLen = new Uint32Array(nn), h, r, c, a, b, m;
    for (i = 0; i < n; i++) {
      l = len[i]; if (l === 0xffffffff) continue;
      h = byLen.get(l); c = -1;
      if (h !== undefined) {
        for (j = 0; j < h.length; j++) {
          r = h[j]; a = off[r]; b = off[i]; for (m = 0; m < l && buf[a + m] === buf[b + m]; m++);
          if (m === l) { c = codes[r]; break; }
        }
      }
      if (c < 0) {
        if (h === undefined) byLen.set(l, [i]); else if (h.length >= 8) return null; else h.push(i);
        c = k++; wOff[c] = off[i]; wLen[c] = l;
      }
      codes[i] = c;
    }
    if (k < nn * 0.9) return null;
    if (nulls) for (i = 0; i < n; i++) if (len[i] === 0xffffffff) codes[i] = k;
    return { codes: codes, k: k, nulls: nulls, wOff: wOff.subarray(0, k), wLen: wLen.subarray(0, k), all: buf.subarray(0, wrote), off: off, len: len, ascii: wrote === F.jlen };
  }
  function analyzeWasm(F) {
    if (F.src && ENC3 && LEVEL !== REPACK_LEVEL && LONG_JS) { var J = longJs(F); if (J) return J; }
    var W = tw(); if (!W) return null;
    var n = F.n, L = F.lens, js = F.joined, jl = js !== undefined ? js.length : F.jlen, x = W.x, base = W.base, i, p = 0, q, l, nulls = 0;
    var cap = 1; while (cap < n * 2 + 2) cap <<= 1;
    var maxB = jl * 3 + 8, oAll = base, oOff = (oAll + maxB + 15) & ~15, oLen = oOff + n * 4, oCodes = oLen + n * 4, oWOff = oCodes + n * 4, oWLen = oWOff + (n + 1) * 4, oWh = oWLen + (n + 1) * 4, oTab = oWh + (n + 1) * 4, oIds = oTab + cap * 4, oTmp = oIds + (n + 1) * 4, oK1 = (oTmp + (n + 1) * 4 + 7) & ~7, oK2 = oK1 + (n + 1) * 8, end = oK2 + (n + 1) * 8;
    if (!x.ensure(end)) return null;
    var mem = x.memory.buffer, u8 = new Uint8Array(mem), wrote, off = new Uint32Array(mem, oOff, n), len = new Uint32Array(mem, oLen, n);
    if (F.src) {   // (2.0) long values: each one encoded on its own gives its byte length (no walk over every character)
      var src = F.src, dst = u8.subarray(oAll, oAll + maxB), sv; wrote = 0;
      for (i = 0; i < n; i++) {
        l = L[i]; off[i] = wrote; if (l === 0xffffffff) { len[i] = l; nulls++; continue; }
        sv = src[i]; if (typeof sv !== 'string') sv = String(sv); q = JS_UTF8 ? utf8At(sv, dst, wrote) - wrote : te.encodeInto(sv, dst.subarray(wrote)).written; len[i] = q; wrote += q;
      }
    }
    else wrote = te.encodeInto(js, u8.subarray(oAll, oAll + maxB)).written;
    if (F.src) { }
    else if (wrote === js.length) { for (i = 0; i < n; i++) { l = L[i]; off[i] = p; if (l === 0xffffffff) { len[i] = l; nulls++; } else { len[i] = l; p += l; } } }
    else {
      q = 0;
      for (i = 0; i < n; i++) {
        l = L[i]; off[i] = p; if (l === 0xffffffff) { len[i] = l; nulls++; continue; }
        var e = q + l, b = 0, c;
        for (; q < e; q++) { c = js.charCodeAt(q); b += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c < 0xdc00 && q + 1 < e) ? (q++, 4) : 3; }
        len[i] = b; p += b;
      }
    }
    var k = x.dedup(n, oAll, oOff, oLen, oCodes, oWOff, oWLen, oWh, oTab, cap);
    x.sortw2(k, oAll, oWOff, oWLen, oIds, oTmp, oK1, oK2);   // 1.5.2: sorts 8 bytes at a time (the merge sort it replaces took 32 ms on 66,596 SEC labels, this 12)
    mem = x.memory.buffer;
    return { codes: new Uint32Array(mem, oCodes, n).slice(), k: k, nulls: nulls, wOff: new Uint32Array(mem, oWOff, k).slice(), wLen: new Uint32Array(mem, oWLen, k).slice(),
      all: new Uint8Array(mem, oAll, wrote).slice(), ord: new Uint32Array(mem, oIds, k).slice(), off: new Uint32Array(mem, oOff, n).slice(), len: new Uint32Array(mem, oLen, n).slice(), ascii: wrote === jl };
  }
  var TEXT_MODE = 'map';
  function longVals(col, n) {   // long (256+ characters on average) and mostly different values on the first 64: repeating long
    // text (grants descriptions: 414 values in 60,000 rows) keeps the word-list path, where each repeat costs a lookup, not an encode
    var i, v, m = 0, t = 0, seen = new Set();
    for (i = 0; i < n && m < 64; i++) { v = col[i]; if (typeof v === 'string') { m++; t += v.length; seen.add(v); } }
    return m >= 8 && t >= m * 256 && seen.size >= m * 0.9;
  }
  var WORDS_B = typeof globalThis !== 'undefined' && globalThis.__WORDSB !== undefined ? !!globalThis.__WORDSB : !(typeof navigator === 'object' && navigator !== null && /Firefox\//.test(navigator.userAgent));   // test switch
  function manyWords(col, n) {
    var m = Math.min(n, 4096), seen = new Set(), q; for (q = 0; q < m; q++) seen.add(col[q]);
    return seen.size > m * 0.4;
  }
  function encText(col, n) {
    if (TEXT_MODE === 'wasm' && tw()) return encTextFlat(flatText(col, n));
    // (2.0) long values (256+ characters on average over the first 64): straight to the byte path. The Map hashes every
    // whole string and then encodes each distinct word, which for long text is the whole column encoded twice
    if (longVals(col, n)) return encTextFlat(flatLong(col, n));
    // try the Map on the strings first; fall back to the byte path for mostly-distinct columns (plain text needs the bytes anyway)
    // (2.0) format 3: a column with many different words (over 40% of the first 4,096 values differ) goes the byte path, the
    // one a Save with helpers takes for it (the helpers get such columns joined): its words are sorted in wasm, 8 bytes at a
    // time, not as strings (SEC labels: 66,596 words, string sort 52 ms in WebKitGTK)
    // Firefox keeps the string path: its own string sort is quick there (36 ms on those labels) and the byte path timed 5% slower
    if (ENC3 && WORDS_B && tw() && manyWords(col, n)) return encTextFlat(flatText(col, n));
    var A = analyzeMap(col, n);
    if (A.k < (n - A.nulls) * 0.9) return encTextA(A, n, null, null);
    return encTextFlat(flatText(col, n));
  }
  // text given as bytes (bcCompact): words found on the bytes as they are (no strings, no encoding step)
  function analyzeWasmB(F) {
    var W = tw(); if (!W) return null;
    var n = F.n, L = F.lens, all = F.all, x = W.x, base = W.base, i, p = 0;
    var cap = 1; while (cap < n * 2 + 2) cap <<= 1;
    var oAll = base, oOff = (oAll + all.length + 15) & ~15, oLen = oOff + n * 4, oCodes = oLen + n * 4, oWOff = oCodes + n * 4, oWLen = oWOff + (n + 1) * 4, oWh = oWLen + (n + 1) * 4, oTab = oWh + (n + 1) * 4, oIds = oTab + cap * 4, oTmp = oIds + (n + 1) * 4, oK1 = (oTmp + (n + 1) * 4 + 7) & ~7, oK2 = oK1 + (n + 1) * 8, end = oK2 + (n + 1) * 8;
    if (!x.ensure(end)) return null;
    var mem = x.memory.buffer; new Uint8Array(mem, oAll, all.length).set(all);
    var off = new Uint32Array(mem, oOff, n), len = new Uint32Array(mem, oLen, n);
    for (i = 0; i < n; i++) { off[i] = p; len[i] = L[i]; p += L[i]; }
    var k = x.dedup(n, oAll, oOff, oLen, oCodes, oWOff, oWLen, oWh, oTab, cap);
    x.sortw2(k, oAll, oWOff, oWLen, oIds, oTmp, oK1, oK2);
    mem = x.memory.buffer;
    return { codes: new Uint32Array(mem, oCodes, n).slice(), k: k, nulls: 0, wOff: new Uint32Array(mem, oWOff, k).slice(), wLen: new Uint32Array(mem, oWLen, k).slice(),
      all: all, ord: new Uint32Array(mem, oIds, k).slice(), off: new Uint32Array(mem, oOff, n).slice(), len: new Uint32Array(mem, oLen, n).slice() };
  }
  // the bytes must be UTF-8 and every value must start on a character (format 1 refuses the same)
  var tdFatal = null;
  function bcCheck(F) {
    var all = F.all, i, m = all.length, p = 0;
    for (i = 0; i < m; i++) if (all[i] >= 128) break;
    if (i === m) return;
    tdFatal = tdFatal || new TextDecoder('utf-8', { fatal: true });
    try { tdFatal.decode(all); } catch (e) { throw new Error('LFCP: text bytes are not valid UTF-8'); }
    for (i = 0; i < F.n; i++) { if (F.lens[i] && (all[p] & 0xc0) === 0x80) throw new Error('LFCP: text bytes value at row ' + i + ' starts inside a character'); p += F.lens[i]; }
  }
  function encTextB(F) {
    bcCheck(F);
    var A = analyzeWasmB(F);
    if (A) return encTextA(A, F.n, F, { all: A.all, off: A.off, len: A.len });
    var n = F.n, off = new Uint32Array(n), len = new Uint32Array(n), i, p = 0; for (i = 0; i < n; i++) { off[i] = p; len[i] = F.lens[i]; p += len[i]; }
    var T = { all: F.all, off: off, len: len, n: n, nulls: 0, isNullLen: F.lens }; A = analyzeBytes(T); return encTextA(A, n, F, T);
  }
  function encTextFlat(F) {
    var A = analyzeWasm(F);
    if (A) return encTextA(A, F.n, F, { all: A.all, off: A.off, len: A.len });
    if (F.joined === undefined) F.joined = Array.prototype.join.call(F.src, '');   // (2.0) long text sent without its joined copy
    var T = textBytes(F); A = analyzeBytes(T); return encTextA(A, F.n, F, T);
  }
  function encTextA(A, n, F, T) {
    var nn = n - A.nulls, ps = [], s, i;
    if (A.k < nn * 0.9) {
      // shared word list + one code page per 65,536 rows; null = code k. Two orders are priced on the first page:
      // first appearance (codes as they come), or sorted and front-coded (shared starts cut; codes become ranks).
      var K = A.k + (A.nulls ? 1 : 0), w = codeWidth(K), e1 = Math.min(n, PAGE);
      var c1 = zpiece(codeBytes(A.codes, 0, e1, w)), wl = null;
      var ord = new Uint32Array(A.k); for (i = 0; i < A.k; i++) ord[i] = i;
      if (A.ord) ord = A.ord;
      else if (A.words) { var sw = A.words.slice().sort(); for (i = 0; i < A.k; i++) ord[i] = A.map.get(sw[i]); }   // the engine's own string sort
      else { var all = A.all, WO = A.wOff, WL = A.wLen; ord.sort(function (x, y) { return cmpBytes(all, WO[x], WL[x], WO[y], WL[y]); }); }
      // big word lists: price both orders on every 8th word (first-seen order vs sorted order); when sorted words win by far
      // more than the codes could lose (ranks cost at most ~10% more than first-seen ids here), skip the full plain list
      var early = false;
      if (A.k >= 4096) {
        var sk = A.k >> 3, sub = new Uint32Array(sk), ssub = new Uint32Array(sk); for (i = 0; i < sk; i++) { sub[i] = i << 3; ssub[i] = ord[i << 3]; }
        var gain = (sizeOf(wordBytes(A, sub, sk)) - sizeOf(frontWords(A, ssub, sk))) * 8;
        early = gain > 0.25 * c1.b.length * (n / e1);
      }
      if (!early) wl = wordBytes(A, null);
      var rank = new Uint32Array(K); for (i = 0; i < A.k; i++) rank[ord[i]] = i; if (A.nulls) rank[A.k] = A.k;
      var rc = new Uint32Array(n); for (i = 0; i < n; i++) rc[i] = rank[A.codes[i]];
      var fw = frontWords(A, ord), c2 = zpiece(codeBytes(rc, 0, e1, w));
      var sorted = early || sizeOf(fw) + c2.b.length < sizeOf(wl) + c1.b.length, codes = sorted ? rc : A.codes;
      if (sorted) ps.push(fw[0], fw[1], fw[2]); else ps.push(wl[0], wl[1]);
      ps.push(sorted ? c2 : c1);
      for (s = PAGE; s < n; s += PAGE) ps.push(zpiece(codeBytes(codes, s, Math.min(n, s + PAGE), w)));
      delete A._fwm;   // the wasm copy of the words is only good inside this call
      return { kind: KIND_TEXT, enc: E_DICT, ps: ps, params: [A.k, A.nulls ? 1 : 0, w, sorted ? 1 : 0], A: A, rc: codes };
    }
    // plain: per page, byte lengths + bytes of the non-null values
    var nm = null;
    if (A.nulls) { nm = new Uint8Array((n + 7) >> 3); for (i = 0; i < n; i++) if (F.lens[i] === 0xffffffff) nm[i >> 3] |= 1 << (i & 7); ps.push(zpiece(nm)); }
    var idx = new Uint32Array(nn), q = 0; for (i = 0; i < n; i++) if (F.lens[i] !== 0xffffffff) idx[q++] = i;
    // (2.0) long text (256+ bytes a value on average) is stored as it is at a format 3 Save and squeezed at the idle repack
    // (owner 12.11: a bigger file between the two is fine); same layout, so older readers read it as before
    var rawLong = ENC3 && LEVEL !== REPACK_LEVEL && nn > 0 && T.all.length >= nn * 256;
    for (s = 0; s < nn; s += PAGE) {
      var e = Math.min(nn, s + PAGE), lens = new Float64Array(e - s), first = T.off[idx[s]], last = T.off[idx[e - 1]] + T.len[idx[e - 1]];
      for (i = s; i < e; i++) lens[i - s] = T.len[idx[i]];
      ps.push(zpiece(varints(lens, e - s)), rawLong ? { b: T.all.subarray(first, last), raw: 0, nock: 1 } : zpiece(T.all.slice(first, last)));
    }
    return { kind: KIND_TEXT, enc: E_TEXT, ps: ps, params: [nm ? 1 : 0, nn], A: A };
  }
  // ---------- date-times (1.6.0, format 2.2) ----------
  // A text column whose every value is one fixed date-time form (YYYY-MM-DD, T or space, HH:MM:SS, then nothing, .mmm or
  // .uuuuuu; years 1970 on) and more than half of whose values differ is stored as numbers: epoch milliseconds (microseconds
  // for the six-digit forms), or whole seconds when no value has a fraction (form bit 8), through the number encodings.
  // params: [form, inner number encoding, inner params...]; the reader writes the text back byte for byte (dateCol).
  // The forms and the date rules are format 1's W columns (flat.js: dateForm, dateAt, dateCol). Taxi pick-up and drop-off
  // times, 1.5 million rows each: about 45% of the format 2 Save as text.
  function digS(s, i, k) { var r = 0, c; for (; k > 0; k--, i++) { c = s.charCodeAt(i) - 48; if (c < 0 || c > 9) return -1; r = r * 10 + c; } return r; }
  function dateAtS(s, o, f) {   // dateAt on a string
    if (s.charCodeAt(o + 4) !== 45 || s.charCodeAt(o + 7) !== 45 || s.charCodeAt(o + 10) !== (f & 2 ? 32 : 84) || s.charCodeAt(o + 13) !== 58 || s.charCodeAt(o + 16) !== 58 || (!(f & 1) && s.charCodeAt(o + 19) !== 46)) return NaN;
    var u = f & 4, fr = f & 1 ? 0 : digS(s, o + 20, u ? 6 : 3); if (!(fr >= 0)) return NaN;
    var t = dateParts(digS(s, o, 4), digS(s, o + 5, 2), digS(s, o + 8, 2), digS(s, o + 11, 2), digS(s, o + 14, 2), digS(s, o + 17, 2), u ? 0 : fr);
    if (!u) return t; t = t * 1000 + fr; return t <= 9007199254740991 ? t : NaN;
  }
  // a text job (joined string or bytes) -> { f, a (NaN = null), nulls } or null. Only for columns of which more than 40% of
  // the first 4,096 values differ: the rule that sends a column to the helpers joined (preText), so a Save on one thread and
  // one on helpers choose the same; a column with fewer stays a word list (smaller, and it can be a link source)
  function dateTicks(col, n) {
    if (n < 64 || !col || !(col.joined !== undefined || col.bc)) return null;
    var a = null, i, f = -1, t, o = 0, nulls = 0, L = col.lens, NUL = 0xffffffff, js = col.joined, B = col.bc ? col.all : null;
    for (i = 0; i < n; i++) if (L[i] !== NUL) { f = dateForm(L[i], B ? B[10] : js.charCodeAt(10)); break; }   // nulls before it add nothing to the joined text
    if (f < 0) return null;
    var W = tw(), len = B ? B.length : js.length;
    if (W && W.x.dates) {   // in wasm (v2-text.c dates()): 1.5 million taxi times about 10 ms where the JavaScript below takes 100 to 190
      var x = W.x, oAll = W.base, oL = (oAll + len + 15) & ~15, oOut = (oL + n * 4 + 7) & ~7, end = oOut + n * 8;
      if (x.ensure(end)) {
        var mem = x.memory.buffer, u8 = new Uint8Array(mem, oAll, len);
        if (B) u8.set(B); else if (te.encodeInto(js, u8).read !== js.length) return null;   // more bytes than characters: not ASCII, so not dates
        new Uint32Array(mem, oL, n).set(L);
        nulls = x.dates(n, oAll, oL, f, oOut) >>> 0; if (nulls === NUL) return null;
        a = new Float64Array(x.memory.buffer, oOut, n).slice();
      }
    }
    if (!a) {
      a = new Float64Array(n);
      var w = dateW(f), sep = f & 2 ? 32 : 84, u = f & 4, nf = f & 1 ? 0 : u ? 6 : 3, last = -1, day = 0, y, mo, d, hh, mi, se, fr, k;
      for (i = 0; i < n; i++) {
        if (L[i] === NUL) { a[i] = NaN; nulls++; continue; }
        if (L[i] !== w) return null;
        if (B) {
          if (B[o + 4] !== 45 || B[o + 7] !== 45 || B[o + 10] !== sep || B[o + 13] !== 58 || B[o + 16] !== 58 || (nf && B[o + 19] !== 46)) return null;
          y = digB(B, o, 4); mo = digB(B, o + 5, 2); d = digB(B, o + 8, 2); hh = digB(B, o + 11, 2); mi = digB(B, o + 14, 2); se = digB(B, o + 17, 2); fr = nf ? digB(B, o + 20, nf) : 0;
        } else {
          if (js.charCodeAt(o + 4) !== 45 || js.charCodeAt(o + 7) !== 45 || js.charCodeAt(o + 10) !== sep || js.charCodeAt(o + 13) !== 58 || js.charCodeAt(o + 16) !== 58 || (nf && js.charCodeAt(o + 19) !== 46)) return null;
          y = digS(js, o, 4); mo = digS(js, o + 5, 2); d = digS(js, o + 8, 2); hh = digS(js, o + 11, 2); mi = digS(js, o + 14, 2); se = digS(js, o + 17, 2); fr = nf ? digS(js, o + 20, nf) : 0;
        }
        if (y < 0 || mo < 0 || d < 0 || hh < 0 || hh > 23 || mi < 0 || mi > 59 || se < 0 || se > 59 || fr < 0) return null;
        k = (y * 100 + mo) * 100 + d;   // the calendar day is worked out once per day (timestamps mostly repeat it)
        if (k !== last) { day = dateParts(y, mo, d, 0, 0, 0, 0); if (!(day >= 0)) return null; last = k; }
        t = day + ((hh * 60 + mi) * 60 + se) * 1000;
        if (u) { t = t * 1000 + fr; if (t > 9007199254740991) return null; } else t += fr;
        a[i] = t; o += w;
      }
    }
    if (nulls === n) return null;
    var m = Math.min(n, 4096), seen = new Set(); for (i = 0; i < m; i++) seen.add(a[i]);
    return seen.size > m * 0.4 ? { f: f, a: a, nulls: nulls } : null;
  }
  function encDate(col, n) {
    var d = dateTicks(col, n); if (!d) return null;
    return encDateA(d.a, d.f, n, d.nulls);
  }
  function encDateA(a, f, n, nulls, sec) {   // a: the stored date numbers (NaN = empty; changed in place); sec (1.6.2): a holds whole seconds already (tsSec)
    var D = f & 4 ? 1e6 : 1000, i, x, asc = 1, prev = -Infinity;
    if (nulls === null) { nulls = 0; for (i = 0; i < n; i++) if (a[i] !== a[i]) nulls++; }
    if (sec) f |= 8;
    else { for (i = 0; i < n; i++) { x = a[i]; if (x === x && x % D !== 0) break; }
      if (i === n) { for (i = 0; i < n; i++) a[i] /= D; f |= 8; } }
    for (i = 0; i < n; i++) { x = a[i]; if (x === x) { if (x < prev) { asc = 0; break; } prev = x; } }
    var e = encNum(a, n);
    // no word groups (counting them cost 60-130 ms on a taxi column): the link search groups the column's sample from these
    // numbers (e.ticks), as it does for number columns, and the distinct count stays 0 (unknown), as for numbers
    return { e: { kind: KIND_TEXT, enc: E_DATE, ps: e.ps, params: [f, e.enc].concat(e.params), ticks: a,
      meta: { kind: 1, nulls: nulls, distinct: 0, longest: dateW(f & 7), ascii: 1, unique: 0, sorted: asc, type: T_DATE, fmt: 'ISO-8601' } }, g: null };
  }
  // a column of strings: joined only when its first value has a date-time form
  function flatDates(col, n) {
    var i, v; if (!col || n < 64) return null;
    for (i = 0; i < n; i++) { v = col[i]; if (v === null || v === undefined) continue; if (typeof v !== 'string' || dateForm(v.length, v.charCodeAt(10)) < 0) return null; break; }
    if (i === n) return null;
    var m = Math.min(n, 4096), seen = new Set(); for (i = 0; i < m; i++) seen.add(col[i]);
    return seen.size > m * 0.4 ? flatText(col, n) : null;
  }
  // the texts of q stored date numbers: dtext() in wasm (v2-text.c; the calendar on 32-bit numbers), else dateCol
  function dateTexts(v, q, f, at) {   // at: where in wasm memory it may write (after what the caller still reads there)
    var W = q >= 512 ? tw() : null;
    if (W && W.x.dtext) {
      var x = W.x, w = dateW(f & 7) + 1, oV = ((at || W.base) + 7) & ~7, oO = oV + q * 8, end = oO + q * w;
      if (x.ensure(end)) {
        new Float64Array(x.memory.buffer, oV, q).set(v.subarray(0, q));
        if (x.dtext(q, oV, f, oO) === 0) return td.decode(new Uint8Array(x.memory.buffer, oO, q * w - 1)).split('\0');
      }
    }
    return dateCol(v.subarray(0, q), q, f);
  }
  function decDate(c, n) {
    var P = c.params, f = P[0], inner = { enc: P[1], ps: c.ps, params: P.slice(2) }, a, i, k = 0, W = n >= 4096 ? tw() : null;
    // one text per distinct value (making 1.5 million strings is most of the read: taxi pick-up times, 829,411 distinct, the
    // texts of every row took 160-290 ms): the numbers are unpacked straight into wasm memory, first-seen ids found there
    // (dedup8), the texts of the distinct values made (dtext), then a gather
    if (W && W.x.dedup8) {
      var x = W.x, cap = 1; while (cap < n * 2) cap <<= 1;
      var oK = (W.base + 7) & ~7, oI = oK + n * 8, oF = oI + n * 4, oT = oF + n * 4, end = oT + cap * 8;
      if (x.ensure(end)) {
        a = decNum(inner, n, new Float64Array(x.memory.buffer, oK, n));
        // the window of numbers looked up directly: cap wide, centered on the middle of 63 spread rows
        var sm = [], st = Math.max(1, Math.floor(n / 63)), lo;
        for (i = 0; i < n; i += st) if (a[i] === a[i]) sm.push(a[i]);
        sm.sort(function (p1, p2) { return p1 - p2; }); lo = sm.length ? Math.floor(sm[sm.length >> 1]) - cap / 2 : NaN;
        var m = x.dedup8(n, oK, oI, oF, oT, cap, lo) >>> 0, mem = x.memory.buffer; a = new Float64Array(mem, oK, n);
        var fr = new Uint32Array(mem, oF, m), v = new Float64Array(m), map = new Int32Array(m), q = 0;
        for (i = 0; i < m; i++) { var y = a[fr[i]]; if (y === y) { map[i] = q; v[q++] = y; } else map[i] = -1; }   // a null (NaN) is no value
        // the ids stay in wasm memory (dtext writes after them; a grown memory is a new buffer, so the view is made after)
        var t = dateTexts(v, q, f, end), out = denseArray(n), z, ids = new Uint32Array(x.memory.buffer, oI, n);
        for (i = 0; i < n; i++) { z = map[ids[i]]; out[i] = z < 0 ? null : t[z]; }
        return out;
      }
    }
    a = decNum(inner, n);
    for (i = 0; i < n; i++) if (a[i] === a[i]) k++;
    if (k === n) return dateCol(a, n, f);
    var vv = new Float64Array(k), out2 = denseArray(n), tt;
    for (i = 0, k = 0; i < n; i++) if (a[i] === a[i]) vv[k++] = a[i];
    tt = dateCol(vv, k, f);
    for (i = 0, k = 0; i < n; i++) if (a[i] === a[i]) out2[i] = tt[k++];
    return out2;
  }


  // ---------- UUID text (format 3, 2.0) ----------
  // A text column whose every value is a UUID in its usual 36-character form (8-4-4-4-12 hex digits, all lower case or all
  // upper case) and more than 40% of whose first 4,096 values differ is stored as its 16 bytes per value, byte 0 of every
  // value of a page first, then byte 1, and so on (ids made together share their first bytes). Format 1 kept such ids as
  // raw bytes; format 2 kept the text (health-record ids: 9.5 bytes a row as text at Save, about 7.5 this way).
  // params: [nulls (0/1), upper case (0/1)]; pieces: the empty-cell bits when nulls, then one piece per page of PAGE rows.
  var HEXV = new Int8Array(128).fill(-1);
  (function () { var i; for (i = 0; i < 10; i++) HEXV[48 + i] = i; for (i = 0; i < 6; i++) { HEXV[97 + i] = 10 + i; HEXV[65 + i] = 10 + i; } })();
  function uuidCase(s, o) {   // 1 lower, 2 upper, 3 digits only, 0 not a UUID (s: the text, o: where the value starts)
    var i, c, k = 3;
    for (i = 0; i < 36; i++) {
      c = s.charCodeAt(o + i);
      if (i === 8 || i === 13 || i === 18 || i === 23) { if (c !== 45) return 0; continue; }
      if (c >= 48 && c <= 57) continue;
      if (c >= 97 && c <= 102) { k &= 1; } else if (c >= 65 && c <= 70) { k &= 2; } else return 0;
      if (!k) return 0;
    }
    return k;
  }
  function encUuid(col, n) {
    if (!col || n < 64) return null;
    var js, L, i, o = 0, k = 3, nulls = 0, c;
    if (col.joined !== undefined && !col.bc) { js = col.joined; L = col.lens; }
    else if (Array.isArray(col)) {
      for (i = 0; i < n; i++) { c = col[i]; if (c === null || c === undefined) continue; if (typeof c !== 'string' || c.length !== 36) return null; break; }
      if (i === n) return null;
      var m = Math.min(n, 4096), seen = new Set(); for (i = 0; i < m; i++) seen.add(col[i]); if (seen.size <= m * 0.4) return null;
      var f = flatText(col, n); js = f.joined; L = f.lens; col = f;
    } else return null;
    for (i = 0; i < n; i++) {
      if (L[i] === 0xffffffff) { nulls++; continue; }
      if (L[i] !== 36 || !(k &= uuidCase(js, o))) return null;
      o += 36;
    }
    if (nulls === n) return null;
    var ps = [], nm = null, s, e, q, j, r, p;
    if (nulls) { nm = new Uint8Array((n + 7) >> 3); for (i = 0; i < n; i++) if (L[i] === 0xffffffff) nm[i >> 3] |= 1 << (i & 7); ps.push(zpiece(nm)); }
    var POS = [0, 2, 4, 6, 9, 11, 14, 16, 19, 21, 24, 26, 28, 30, 32, 34];
    for (s = 0, o = 0; s < n; s += PAGE) {
      e = Math.min(n, s + PAGE); var cnt = 0; for (i = s; i < e; i++) if (L[i] !== 0xffffffff) cnt++;
      var b = new Uint8Array(cnt * 16);
      for (i = s, r = 0; i < e; i++) {
        if (L[i] === 0xffffffff) continue;
        for (j = 0; j < 16; j++) { p = o + POS[j]; b[j * cnt + r] = (HEXV[js.charCodeAt(p)] << 4) | HEXV[js.charCodeAt(p + 1)]; }
        o += 36; r++;
      }
      ps.push(zpiece(b));
    }
    var up = k === 2 ? 1 : 0, A = analyzeBytes(textBytes(col)), g = firstSeen(A.codes, A.k + (A.nulls ? 1 : 0));
    return { e: { kind: KIND_TEXT, enc: E_UUID, ps: ps, params: [nulls ? 1 : 0, up],
      meta: { kind: 1, nulls: nulls, distinct: A.k, longest: 36, ascii: 1, unique: A.k === n - nulls ? 1 : 0, sorted: 0, type: T_TEXT, fmt: 'UUID' } }, g: g };
  }
  var HEX2L = null, HEX2U = null;
  function decUuid(c, n) {
    var P = c.params, hasN = P[0], up = P[1], ps = c.ps, nm = hasN ? ps[0] : null, out = denseArray(n), s, e, i, j, r, cnt, b, t;
    if (!HEX2L) { HEX2L = new Uint16Array(256); HEX2U = new Uint16Array(256); var hl = '0123456789abcdef', hu = '0123456789ABCDEF';
      for (i = 0; i < 256; i++) { HEX2L[i] = hl.charCodeAt(i >> 4) | (hl.charCodeAt(i & 15) << 8); HEX2U[i] = hu.charCodeAt(i >> 4) | (hu.charCodeAt(i & 15) << 8); } }
    var H = up ? HEX2U : HEX2L, POS = [0, 2, 4, 6, 9, 11, 14, 16, 19, 21, 24, 26, 28, 30, 32, 34], pg = hasN ? 1 : 0;
    for (s = 0; s < n; s += PAGE, pg++) {
      e = Math.min(n, s + PAGE); cnt = 0; for (i = s; i < e; i++) if (!nm || !(nm[i >> 3] & (1 << (i & 7)))) cnt++;
      b = ps[pg]; if (b.length !== cnt * 16) throw new Error('LFCP: UUID page has the wrong size (damaged file)');
      var tx = new Uint8Array(cnt * 36), w16;
      for (r = 0; r < cnt; r++) { var o = r * 36; tx[o + 8] = tx[o + 13] = tx[o + 18] = tx[o + 23] = 45;
        for (j = 0; j < 16; j++) { w16 = H[b[j * cnt + r]]; tx[o + POS[j]] = w16 & 255; tx[o + POS[j] + 1] = w16 >> 8; } }
      t = td.decode(tx);
      for (i = s, r = 0; i < e; i++) { if (nm && (nm[i >> 3] & (1 << (i & 7)))) continue; out[i] = t.substring(r * 36, r * 36 + 36); r++; }
    }
    return out;
  }
  // first-seen groups of a text column from plain values (reader side, and links on decoded text)
  function textGroups(col, n) { var A = analyzeBytes(textBytes(flatText(col, n))); return firstSeen(A.codes, A.k + (A.nulls ? 1 : 0)); }
  function codeView(p, w, cnt) {
    if (w === 1) return p;
    if ((p.byteOffset & (w - 1)) === 0) return w === 2 ? new Uint16Array(p.buffer, p.byteOffset, cnt) : new Uint32Array(p.buffer, p.byteOffset, cnt);
    return w === 2 ? new Uint16Array(p.buffer.slice(p.byteOffset, p.byteOffset + cnt * 2)) : new Uint32Array(p.buffer.slice(p.byteOffset, p.byteOffset + cnt * 4));
  }
  // only the codes of a word-list column (what a link needs from its source): no words, no strings
  // output arrays for reads: made dense up front (faster to fill than new Array(n) in all 3 browsers: 0.42 vs 0.74 ms
  // per 100,000 values in Firefox)
  function denseArray(n) { return new Array(n).fill(null); }
  function decCodes(c, n) {
    var ps = c.ps, k = c.params[0], w = c.params[2], pi = c.params[3] ? 3 : 2, codes = new Uint32Array(n), s;
    for (s = 0; s < n; s += PAGE) { var cnt = Math.min(n, s + PAGE) - s; codes.set(codeView(ps[pi++], w, cnt).subarray(0, cnt), s); }
    return { codes: codes, groups: k + (c.params[1] ? 1 : 0) };
  }
  function decText(c, n, wantCodes) {
    if (c.enc === E_DATE) return decDate(c, n);
    if (c.enc === E_UUID) return decUuid(c, n);
    var ps = c.ps, out = denseArray(n), s, i, j, pi = 0;
    if (c.enc === E_DICT) {
      var k = c.params[0], hasNull = c.params[1], w = c.params[2], srt = c.params[3], words = srt ? unFront(ps[0], ps[1], ps[2], k, new Array(k + 1)) : unStr(ps[0], ps[1], k, new Array(k + 1), 0);
      words[k] = null; pi = srt ? 3 : 2;
      var codes = wantCodes ? new Uint32Array(n) : null;
      var fw = w === 1 ? fillWords1 : w === 2 ? fillWords2 : fillWords4;
      for (s = 0; s < n; s += PAGE) {
        var p = ps[pi++], e = Math.min(n, s + PAGE), cnt = e - s;
        var arr = codeView(p, w, cnt);
        fw(out, s, words, arr, cnt);
        if (codes) codes.set(arr.subarray(0, cnt), s);
      }
      if (wantCodes) { wantCodes.codes = codes; wantCodes.groups = k + (hasNull ? 1 : 0); }   // codes go to the caller's holder, not onto the array
      return out;
    }
    var hasNulls = c.params[0], nn = c.params[1], nm = hasNulls ? ps[pi++] : null;
    if (!nm) { for (s = 0; s < nn; s += PAGE) { var e2 = Math.min(nn, s + PAGE); unStr(ps[pi], ps[pi + 1], e2 - s, out, s); pi += 2; } return out; }
    // with nulls: cut each page's strings straight into their rows (no second list)
    var row = 0;
    for (s = 0; s < nn; s += PAGE) {
      var e3 = Math.min(nn, s + PAGE), cnt = e3 - s, lens = unvarints(ps[pi], cnt, new Float64Array(cnt)), bb = ps[pi + 1], all = td.decode(bb), p = 0, q = 0, x, l, cl, z;
      var ascii = all.length === bb.length; pi += 2;
      for (i = 0; i < cnt; i++) {
        while ((nm[row >> 3] >> (row & 7)) & 1) out[row++] = null;
        l = lens[i];
        if (ascii) cl = l; else { cl = 0; for (z = p; z < p + l; z++) { x = bb[z]; if ((x & 0xc0) !== 0x80) cl += x >= 0xf0 ? 2 : 1; } }
        out[row++] = all.substring(q, q + cl); p += l; q += cl;
      }
    }
    while (row < n) out[row++] = null;
    return out;
  }

  // ---------- groups (what a link looks up by) ----------
  // Text: dictionary codes (nulls = k). Numbers: first-appearance ids of values (NaN = one group).
  // first-seen ids of (hi, lo) pairs of 32-bit words, with an open-addressing table in typed arrays (no Map, no boxed numbers)
  // first-seen ids of (hi, lo) pairs of 32-bit words, with an open-addressing table in typed arrays (no Map, no boxed
  // numbers). The table is kept between calls so repeated reads make no garbage. hi/lo may be one interleaved array
  // (stride 2, as a Float64Array's words) when lo is null.
  // 1.5.7: the table starts small and doubles when half full (sized for n rows it was 3 arrays of 2n slots, 48 MB on
  // taxi, cleared on every call and read at random: a source column of fares grouped in 20-23 ms)
  var PT = { cap: 0, kh: null, kl: null, id: null };
  function pairIds(hi, lo, n, g) {
    var cap = 4096, full = 1; while (full < n * 2) full <<= 1; if (cap > full) cap = full;
    if (PT.cap < cap) { PT.cap = cap; PT.kh = new Int32Array(cap); PT.kl = new Int32Array(cap); PT.id = new Int32Array(cap); }
    var kh = PT.kh, kl = PT.kl, id = PT.id, mask = cap - 1, m = 0, i, h, x, y, il = lo === null, grow = cap >> 1;
    id.fill(-1, 0, cap);
    for (i = 0; i < n; i++) {
      if (il) { y = hi[2 * i] | 0; x = hi[2 * i + 1] | 0; } else { x = hi[i] | 0; y = lo[i] | 0; }
      h = Math.imul(x ^ (x >>> 16), 0x85ebca6b) ^ y; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h = Math.imul(h ^ (h >>> 16), 0x9e3779b1); h = (h ^ (h >>> 15)) & mask;
      while (id[h] >= 0 && (kh[h] !== x || kl[h] !== y)) h = (h + 1) & mask;
      if (id[h] < 0) {
        g[i] = id[h] = m++; kh[h] = x; kl[h] = y;
        if (m > grow) {   // double the table and put every key back
          var oc = cap, okh = kh, okl = kl, oid = id, j, x2, y2;
          cap <<= 1; mask = cap - 1; grow = cap >> 1;
          okh = okh.slice(0, oc); okl = okl.slice(0, oc); oid = oid.slice(0, oc);
          if (PT.cap < cap) { PT.cap = cap; PT.kh = new Int32Array(cap); PT.kl = new Int32Array(cap); PT.id = new Int32Array(cap); }
          kh = PT.kh; kl = PT.kl; id = PT.id; id.fill(-1, 0, cap);
          for (j = 0; j < oc; j++) if (oid[j] >= 0) {
            x2 = okh[j]; y2 = okl[j];
            h = Math.imul(x2 ^ (x2 >>> 16), 0x85ebca6b) ^ y2; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h = Math.imul(h ^ (h >>> 16), 0x9e3779b1); h = (h ^ (h >>> 15)) & mask;
            while (id[h] >= 0) h = (h + 1) & mask;
            id[h] = oid[j]; kh[h] = x2; kl[h] = y2;
          }
        }
      } else g[i] = id[h];
    }
    return m;
  }
  // number groups: first-seen ids of values; 0 and -0 are one group, every NaN is one group
  var NG = null;
  function numGroups(f, n) {
    // whole numbers in a small range (codes, years, counts): a direct table instead of hashing
    var mn = Infinity, mx = -Infinity, ok = true, i0, v0, nan = false;
    for (i0 = 0; i0 < n; i0++) { v0 = f[i0]; if (v0 !== v0) { nan = true; continue; } if (v0 !== (v0 | 0)) { ok = false; break; } if (v0 < mn) mn = v0; if (v0 > mx) mx = v0; }
    if (ok && (mx - mn) <= Math.max(1024, n * 4)) {
      var span = (mx >= mn ? mx - mn + 1 : 0) + 1, t = new Int32Array(span).fill(-1), g0 = new Uint32Array(n), m0 = 0, slot, c0;
      for (i0 = 0; i0 < n; i0++) { v0 = f[i0]; slot = v0 !== v0 ? span - 1 : v0 - mn; c0 = t[slot]; if (c0 < 0) c0 = t[slot] = m0++; g0[i0] = c0; }
      return { codes: g0, groups: m0 };
    }
    if (!NG || NG.length < n) NG = new Float64Array(Math.max(n, 1024));
    var c = NG, i, x;
    for (i = 0; i < n; i++) { x = f[i]; c[i] = x !== x ? NaN : x === 0 ? 0 : x; }
    var g = new Uint32Array(n);
    return { codes: g, groups: pairIds(new Uint32Array(c.buffer, 0, n * 2), null, n, g) };
  }

  // codes renumbered in first-seen order (the canonical groups every link uses)
  function firstSeen(codes, k) {
    var map = new Int32Array(k).fill(-1), n = codes.length, g = new Uint32Array(n), m = 0, i, c;
    for (i = 0; i < n; i++) { c = map[codes[i]]; if (c < 0) c = map[codes[i]] = m++; g[i] = c; }
    return { codes: g, groups: m };
  }
  function pairBreaks(g1, g2, k2, gb, ns, cap) {
    var m = new Map(), ex = 0, r, key, v;
    for (r = 0; r < ns; r++) { key = g1[r] * k2 + g2[r]; v = m.get(key); if (v === undefined) m.set(key, gb[r]); else if (v !== gb[r] && ++ex > cap) break; }
    pairBreaks.groups = m.size;
    return ex;
  }
  function pairGroups(G1, G2, n) {
    var g = new Uint32Array(n), k2 = G2.groups, i, key, c;
    if (G1.groups * k2 <= Math.max(65536, n * 2)) {
      var t = new Int32Array(G1.groups * k2).fill(-1), m2 = 0;
      for (i = 0; i < n; i++) { key = G1.codes[i] * k2 + G2.codes[i]; c = t[key]; if (c < 0) c = t[key] = m2++; g[i] = c; }
      return { codes: g, groups: m2 };
    }
    return { codes: g, groups: pairIds(G1.codes, G2.codes, n, g) };
  }

  // ---------- links ----------
  // the row whose value stands for each group, and the rows that differ from it (at most lim, else null).
  // The group's first row is tried first; if that breaks the limit (an odd first row turns its whole group into
  // exceptions, as after a few edited cells), each group's most common value is found in one Boyer-Moore pass instead.
  function linkRep(gA, kA, colB, n, eqf, lim) {
    var first = new Int32Array(kA).fill(-1), exc = [], i, g;
    for (i = 0; i < n; i++) { g = gA[i]; if (first[g] < 0) first[g] = i; else if (!eqf(colB[first[g]], colB[i])) { exc.push(i); if (exc.length > lim) break; } }
    if (exc.length <= lim) return { at: first, exc: exc };
    // every vote lost pairs two different values, at least one of them not the group's final value: more lost votes than
    // the limit means more exceptions than the limit, so an unrelated column stops early
    var cnt = new Int32Array(kA), lost = 0;
    for (i = 0; i < n; i++) { g = gA[i]; if (cnt[g] === 0) { first[g] = i; cnt[g] = 1; } else if (eqf(colB[first[g]], colB[i])) cnt[g]++; else { cnt[g]--; if (++lost > lim) return null; } }
    exc = [];
    for (i = 0; i < n; i++) { g = gA[i]; if (!eqf(colB[first[g]], colB[i])) { exc.push(i); if (exc.length > lim) return null; } }
    return { at: first, exc: exc };
  }
  // the same for typed values (numbers, or word codes): each group's value is kept in a small table instead of read back
  // from the column at random (1.5.7: those reads missed the cache on taxi's 1.5 million rows); NaN equals NaN, and -0 differs
  // from 0 (1.7.0: a -0 row in a group whose value is 0 read back as 0)
  function linkRepT(gA, kA, colB, n, lim) {
    var first = new Int32Array(kA).fill(-1), rv = new Float64Array(kA), exc = [], i, g, v, r;
    for (i = 0; i < n; i++) { g = gA[i]; v = colB[i]; if (first[g] < 0) { first[g] = i; rv[g] = v; } else { r = rv[g]; if (r === v ? r === 0 && 1 / r !== 1 / v : r === r || v === v) { exc.push(i); if (exc.length > lim) break; } } }
    if (exc.length <= lim) return { at: first, exc: exc };
    var cnt = new Int32Array(kA), lost = 0;
    for (i = 0; i < n; i++) { g = gA[i]; v = colB[i]; if (cnt[g] === 0) { first[g] = i; rv[g] = v; cnt[g] = 1; } else { r = rv[g]; if (r === v ? r !== 0 || 1 / r === 1 / v : r !== r && v !== v) cnt[g]++; else { cnt[g]--; if (++lost > lim) return null; } } }
    exc = [];
    for (i = 0; i < n; i++) { g = gA[i]; v = colB[i]; r = rv[g]; if (r === v ? r === 0 && 1 / r !== 1 / v : r === r || v === v) { exc.push(i); if (exc.length > lim) return null; } }
    return { at: first, exc: exc };
  }
  // colB: the values, or for text given as bytes { codes, str(row) }: its word codes (equal codes = equal text) and one value as a string
  function tryLink(gA, kA, colB, n, isNum, curSize, frac, hiCap) {   // frac: the share of rows that may break the link; hiCap: the size a link with more than 1% exception rows must get under to be kept (it stops early otherwise)
    var lim = Math.floor(n * (frac === undefined ? EXC : frac)), i, g, eqf = isNum ? function (a, b) { return a === b ? a !== 0 || 1 / a === 1 / b : a !== a && b !== b; } : function (a, b) { return a === b || (isNull(a) && isNull(b)); };
    var bw = !isNum && colB && colB.str ? colB : null;
    if (bw) { colB = bw.codes; eqf = function (a, b) { return a === b; }; }
    var rep = ArrayBuffer.isView(colB) ? linkRepT(gA, kA, colB, n, lim) : linkRep(gA, kA, colB, n, eqf, lim); if (!rep) return null;
    var first = rep.at, exc = rep.exc;
    if (hiCap !== undefined && exc.length > n * EXC && hiCap < curSize) curSize = hiCap;   // 1.8.4: the caller would drop it anyway; skip encoding its exceptions (cricket idle repack)
    var tab = isNum ? new Float64Array(kA) : new Array(kA);
    for (g = 0; g < kA; g++) tab[g] = bw ? bw.str(first[g]) : colB[first[g]];
    // (2.0) lookup tables are priced on their whole length, as in 1.8.6: their first 16,384 values often promise a size the
    // whole table misses, so the sample was thrown away and the table priced again (grants Save +12-23% in WebKitGTK)
    var t = isNum ? encNum(tab, kA, 1) : encText(tab, kA), sz = sizeOf(t.ps) + 16;
    if (sz >= curSize) return null;
    var ei = null, ev = null;
    if (exc.length) {
      var d = new Float64Array(exc.length); for (i = 0; i < exc.length; i++) d[i] = exc[i] - (i ? exc[i - 1] : 0);
      ei = zpiece(varints(d, exc.length));
      var vals = isNum ? new Float64Array(exc.length) : new Array(exc.length); for (i = 0; i < exc.length; i++) vals[i] = bw ? bw.str(exc[i]) : colB[exc[i]];
      ev = isNum ? encNum(vals, exc.length, 1) : encText(vals, exc.length);
      sz += ei.b.length + 6 + sizeOf(ev.ps);
    }
    if (sz >= curSize) return null;
    return { kind: isNum ? KIND_NUM : KIND_TEXT, enc: E_LINK, sz: sz, t: t, ei: ei, ev: ev, ne: exc.length, kA: kA };
  }

  // ---------- row templates (1.1.0) ----------
  // A text column made from other text columns of the same row (a web address around an id, a key built from two
  // codes, a name copied from another column) is stored as a short pattern per row: literal text and "the value of
  // source column j in this row". Patterns are kept as parts (never as marked text), rows that fit no pattern used twice
  // keep their own text, and nulls stay null. Sources are plain or linked text columns; a templated column is never a
  // source, so there are no loops. Idea credit: Corra, correlation-aware column compression (arxiv.org/abs/2403.17229).
  // like pair links, templates are looked for when asked (opts.templates: true) or in an idle repack (opts.pairs: true):
  // the search costs 10-38% of a first Save on tables that have them (cloud, 3 browsers, 11.30)
  function useTemplates(opts) { return opts.templates === true || (opts.templates !== false && opts.pairs === true); }
  function strOf(v) { return v === null || v === undefined ? null : typeof v === 'string' ? v : String(v); }
  // parts of one row: [lit0, slot, lit1, slot, lit2, ...] (always starts and ends with literal text, maybe empty)
  function rowParts(s, vals) {
    var parts = [s], j, k, q;
    for (j = 0; j < vals.length; j++) {
      var v = vals[j][0]; if (s.indexOf(v) < 0) continue;
      var np = [];
      for (k = 0; k < parts.length; k++) {
        if (k & 1) { np.push(parts[k]); continue; }
        var lit = parts[k], from = 0;
        while ((q = lit.indexOf(v, from)) >= 0) { np.push(lit.substring(from, q), vals[j][1]); from = q + v.length; }
        np.push(lit.substring(from));
      }
      parts = np;
    }
    return parts;
  }
  // template one column over every row: { pats: [parts], codes (pattern id; P = own text, P + 1 = null), ev: [own text] }
  // Sources come longest first (by their sample lengths), so a long value is matched before a short one inside it.
  function templateRows(colB, srcCols, n) {
    var P = new Map(), pats = [], cnt = [], codes = new Uint32Array(n), i, j, vals = [], s, v, q, key, parts, id, ns = srcCols.length, s0 = srcCols[0];
    var last = -1, lp = null, la = 0, lb = 0;   // the pattern of the last templated row, tried first (rows come in runs)
    for (i = 0; i < n; i++) {
      s = colB[i]; if (s === null || s === undefined) { codes[i] = 0xffffffff; continue; }
      if (typeof s !== 'string') s = String(s);
      if (last >= 0) {
        // any pattern that rebuilds this row exactly will do: check the last one without building anything new
        var ok = false;
        if (lp.length === 3) {
          v = srcCols[lp[1]][i]; if (v !== null && v !== undefined && typeof v !== 'string') v = String(v);
          ok = v !== null && v !== undefined && v.length >= 2 && s.length === la + v.length + lb && (la === 0 || s.startsWith(lp[0])) && (lb === 0 || s.endsWith(lp[2])) && s.startsWith(v, la);
        } else {
          var rb = lp[0], okp = true;
          for (j = 1; j < lp.length; j += 2) { v = srcCols[lp[j]][i]; if (v === null || v === undefined) { okp = false; break; } rb += (typeof v === 'string' ? v : String(v)) + lp[j + 1]; }
          ok = okp && rb === s;
        }
        if (ok) { cnt[last]++; codes[i] = last; continue; }
      }
      parts = null;
      if (ns === 1) {
        // one source, found once (the common case): the key is made straight from the two literal ends
        v = s0[i]; if (v !== null && v !== undefined && typeof v !== 'string') v = String(v);
        if (v === null || v === undefined || v.length < 2 || (q = s.indexOf(v)) < 0) { codes[i] = 0xfffffffe; continue; }
        if (s.indexOf(v, q + v.length) < 0) {
          if (q === 0 && v.length === s.length) key = '\u00010';
          else key = s.substring(0, q) + '\u00010\u0001' + s.substring(q + v.length);
          if (key.indexOf('\u0001') !== key.lastIndexOf('\u0001') - 2 && key !== '\u00010') { codes[i] = 0xfffffffe; continue; }   // the text holds the mark itself
          id = P.get(key);
          if (id === undefined) { id = pats.length; P.set(key, id); pats.push(q === 0 && v.length === s.length ? ['', 0, ''] : [s.substring(0, q), 0, s.substring(q + v.length)]); cnt.push(0); }
          cnt[id]++; codes[i] = id; last = id; lp = pats[id]; la = lp[0].length; lb = lp[2].length; continue;
        }
      }
      if (s.indexOf('\u0000') >= 0 || s.indexOf('\u0001') >= 0) { codes[i] = 0xfffffffe; continue; }
      vals.length = 0;
      for (j = 0; j < ns; j++) { v = srcCols[j][i]; if (v === null || v === undefined) continue; if (typeof v !== 'string') v = String(v); if (v.length >= 2) vals.push([v, j]); }
      if (!vals.length) { codes[i] = 0xfffffffe; continue; }
      parts = rowParts(s, vals);
      if (parts.length === 1) { codes[i] = 0xfffffffe; continue; }
      key = parts[0]; for (j = 1; j < parts.length; j += 2) key += '\u0000' + parts[j] + '\u0002' + parts[j + 1];
      id = P.get(key);
      if (id === undefined) { id = pats.length; P.set(key, id); pats.push(parts); cnt.push(0); }
      cnt[id]++; codes[i] = id; last = id; lp = parts; if (lp.length === 3) { la = lp[0].length; lb = lp[2].length; }
    }
    // patterns used once cost more than the text they save: those rows keep their own text
    var keep = new Int32Array(pats.length).fill(-1), kp = [], ev = [];
    for (j = 0; j < pats.length; j++) if (cnt[j] >= 2) { keep[j] = kp.length; kp.push(pats[j]); }
    var Pn = kp.length;
    for (i = 0; i < n; i++) {
      var c = codes[i];
      if (c === 0xffffffff) codes[i] = Pn + 1;
      else if (c === 0xfffffffe || keep[c] < 0) { codes[i] = Pn; ev.push(strOf(colB[i])); }
      else codes[i] = keep[c];
    }
    return { pats: kp, codes: codes, ev: ev };
  }
  // the pattern list as two pieces: varints (per pattern: part count, then per part 2 x byte length for literal text or
  // 2 x slot + 1 for a source) and the literal bytes, one after another
  function patternPieces(pats) {
    var nums = [], bytes = [], tot = 0, j, k;
    for (j = 0; j < pats.length; j++) {
      var p = pats[j]; nums.push(p.length);
      for (k = 0; k < p.length; k++) {
        if (k & 1) nums.push(p[k] * 2 + 1);
        else { var b = te.encode(p[k]); nums.push(b.length * 2); bytes.push(b); tot += b.length; }
      }
    }
    var lb = new Uint8Array(tot), q = 0; for (j = 0; j < bytes.length; j++) { lb.set(bytes[j], q); q += bytes[j].length; }
    var f = new Float64Array(nums.length); for (j = 0; j < nums.length; j++) f[j] = nums[j];
    return [zpiece(varints(f, nums.length)), zpiece(lb)];
  }
  function encTemplate(T, n) {
    var P = T.pats.length, w = codeWidth(P + 2), cps = [], s;
    for (s = 0; s < n; s += PAGE) cps.push(zpiece(codeBytes(T.codes, s, Math.min(n, s + PAGE), w)));
    var pat = { kind: 0, enc: 0, params: [], ps: patternPieces(T.pats) }, cd = { kind: 0, enc: 0, params: [w], ps: cps };
    var ev = T.ev.length ? encText(T.ev, T.ev.length) : null;
    return { P: P, ne: T.ev.length, pat: pat, cd: cd, ev: ev, sz: sizeOf(pat.ps) + sizeOf(cd.ps) + (ev ? sizeOf(ev.ps) : 0) + 16 };
  }
  // the search, in two halves. templatePlan() needs only the columns (so Save can start it before the base encodings
  // and run the full passes on helper threads): candidate sources from a 256-row sample (a source's value sits inside
  // the target in at least 20% of the rows where both have one), then sources are chosen on the sample (a source that
  // only matches by chance, like a short code inside a longer key, splits rows into many patterns: it is dropped when
  // the sample has as few patterns and own-text rows without it). Sources go longest first.
  function templatePlan(cols, names, isNum, n) {
    var nc = names.length, i, j, r, S = sampleRows(n, 256), ns = S.length, text = [], list = [];
    if (n < 64 || nc < 2) return list;
    for (i = 0; i < nc; i++) if (!isNum[i]) text.push(i);
    if (text.length < 2) return list;
    var sv = new Array(nc), meanLen = new Float64Array(nc), full = new Float64Array(nc);
    for (j = 0; j < text.length; j++) {
      var c = text[j], col = cols[names[c]], a = new Array(ns), tl = 0, tc = 0;
      for (r = 0; r < ns; r++) { a[r] = strOf(col[S[r]]); if (a[r] !== null) { tl += a[r].length; tc++; } }
      sv[c] = a; meanLen[c] = tc ? tl / tc : 0; full[c] = tl / ns * n;
    }
    var score = function (b, srcs) { var R = templateRows(sv[b], srcs.map(function (A) { return sv[A]; }), ns), d = 0, P = R.pats.length; for (r = 0; r < ns; r++) if (R.codes[r] === P) d++; return d + P; };
    for (var ti = 0; ti < text.length; ti++) {
      var b = text[ti], vb = sv[b], cands = [];
      if (full[b] < 16384) continue;   // too little text to save 2 KB
      // few distinct values: the word list already stores the column in almost nothing (and links catch copies)
      var dset = new Set(); for (r = 0; r < ns; r++) dset.add(vb[r]); if (dset.size < ns * 0.2) continue;
      for (j = 0; j < text.length; j++) {
        var A = text[j]; if (A === b) continue;
        var va = sv[A], t = 0, h = 0, miss = 0;
        for (r = 0; r < ns; r++) {
          var x = va[r], y = vb[r]; if (x === null || y === null || x.length < 2) continue;
          t++; if (y.indexOf(x) >= 0) h++; else if (++miss > 16 && h === 0) break;   // nothing in the first rows: not a source
        }
        if (t >= 16 && h >= t * 0.2) cands.push([h / t, A]);
      }
      if (!cands.length) continue;
      cands.sort(function (x, y) { return y[0] - x[0]; });
      var all = cands.slice(0, 4).map(function (x) { return x[1]; }).sort(function (x, y) { return meanLen[y] - meanLen[x]; }), cs = all, sc = score(b, cs);
      for (var dq = cs.length - 1; dq >= 0 && cs.length > 1; dq--) { var less = cs.filter(function (A2, z) { return z !== dq; }), s2 = score(b, less); if (s2 <= sc) { cs = less; sc = s2; } }
      if (sc > ns * 0.6) continue;   // most sample rows fit no shared pattern
      // two columns that copy each other (a name and its raw form): one full pass, for the first of the two
      if (cs.length === 1 && list.some(function (L2) { return L2.b === cs[0] && L2.cs.length === 1 && L2.cs[0] === b; })) continue;
      list.push({ b: b, all: all, cs: cs });
    }
    return list;
  }
  // one target over every row with its chosen sources (on a helper thread or here)
  function templateTry(colB, srcCols, n) {
    var res = templateRows(colB, srcCols, n);
    if (res.ev.length > n * 0.8) return null;
    var e = encTemplate(res, n), p0 = res.pats[0];
    e.copy = res.pats.length === 1 && p0.length === 3 && p0[0] === '' && p0[2] === '' ? 1 : 0;   // 2.0: the column copies its source
    return e;
  }
  // the second half, after the base encodings and links: a template must save at least 10% of the column and 2 KB;
  // linked columns and link sources are left alone; the biggest savings win, and a target whose source became
  // templated is tried again (here) without that source
  function findTemplates(cols, names, n, enc, link, isSrc, plan, tries, T, copyFirst) {
    var nc = names.length, tm = new Array(nc), used = new Uint8Array(nc), isTm = new Uint8Array(nc), j, k = [];
    for (j = 0; j < plan.length; j++) {
      var b = plan[j].b; if (link[b] || isSrc[b] || enc[b].kind !== KIND_TEXT || enc[b].size < 4096) continue;
      if (plan[j].cs.some(function (A) { return link[A] && link[A].kind !== KIND_TEXT; })) continue;
      var e = tries[j] === undefined ? templateTry(cols[names[b]], plan[j].cs.map(function (A) { return cols[names[A]]; }), n) : tries[j];
      if (!e) continue;
      e.srcs = plan[j].cs; e.gain = enc[b].size - e.sz;
      if (e.gain >= Math.max(2048, enc[b].size * 0.1)) k.push({ p: plan[j], e: e });
    }
    // 2.0: copies first (a JSON record's id and its identifier value): a column that copies another is templated from it, so
    // targets that could use either take the source (before, a bigger target took the copy as its source and the copy stayed whole)
    k.sort(function (x, y) { return (copyFirst ? (y.e.copy | 0) - (x.e.copy | 0) : 0) || y.e.gain - x.e.gain; });   // (format 3 only: format 2 stays the 1.8.4 bytes)
    for (j = 0; j < k.length; j++) {
      var bj = k[j].p.b; if (used[bj]) continue;
      var e1 = k[j].e;
      if (e1.srcs.some(function (A) { return isTm[A]; })) {
        var c2 = k[j].p.all.filter(function (A) { return !isTm[A]; });
        e1 = c2.length ? templateTry(cols[names[bj]], c2.map(function (A) { return cols[names[A]]; }), n) : null;
        if (e1) { e1.srcs = c2; e1.gain = enc[bj].size - e1.sz; if (e1.gain < Math.max(2048, enc[bj].size * 0.1)) e1 = null; }
      }
      if (!e1) continue;
      tm[bj] = e1; isTm[bj] = 1; used[bj] = 1;
      for (var q = 0; q < e1.srcs.length; q++) used[e1.srcs[q]] = 1;   // a source is never templated
    }
    if (T) T.tmTries = k.length;
    return tm;
  }

  // FD check on a sample: share of sample rows where B is not decided by A
  function sampleRows(n, want) {
    if (n <= want) { var a = new Uint32Array(n); for (var i = 0; i < n; i++) a[i] = i; return a; }
    var r = new Uint32Array(want), half = want >> 1, step = (n - half) / (want - half), j;
    for (j = 0; j < half; j++) r[j] = j;
    for (j = half; j < want; j++) r[j] = Math.min(n - 1, Math.floor(half + (j - half) * step));
    return r;
  }


  // ---------- headstart metadata: exact types and column facts, so readers skip guessing ----------
  // type ids: 1 whole number (bits), 2 decimal (scale), 3 double, 4 date-time kept as text (format), 6 text, 7 label
  var T_WHOLE = 1, T_DEC = 2, T_DBL = 3, T_DATE = 4, T_TEXT = 6, T_LABEL = 7;
  // page facts (format 3, 2.0): for each page of PAGE rows its empty cells, lowest, highest and sum. The sum is exact for
  // whole numbers and decimals (counted in units of the decimal scale; pgx[p] 0 when a page sum passed 2^53), a
  // compensated double sum otherwise. Made in the same pass that finds the column's type, so no extra pass for most columns.
  // one page of a number column in its own small function (engines optimize a small loop on its own: the same loop nested
  // inside numMeta made Firefox 158 cricket Save on 3 helpers about 14% slower). S: [empty, lowest, highest, sum, whole (1/0),
  // rising (1/0), falling (1/0), last value]; the last four carry over from page to page.
  function numPage(f, s, e, S) {
    var pn = 0, pmn = Infinity, pmx = -Infinity, ps = 0, isInt = S[4], asc = S[5], desc = S[6], prev = S[7], i, x;
    for (i = s; i < e; i++) {
      x = f[i]; if (x !== x) { pn++; continue; }
      if (x < pmn) pmn = x; if (x > pmx) pmx = x;
      ps += x;
      if (isInt && x !== Math.floor(x)) isInt = 0;
      if (prev === prev) { if (x < prev) asc = 0; if (x > prev) desc = 0; } prev = x;
    }
    S[0] = pn; S[1] = pmn; S[2] = pmx; S[3] = ps; S[4] = isInt; S[5] = asc; S[6] = desc; S[7] = prev;
  }
  function numMeta(f, n) {
    var mn = Infinity, mx = -Infinity, nulls = 0, isInt = true, asc = true, desc = true, i, scale = 0, p10 = 1;
    var np = Math.ceil(n / PAGE) || 1, pgN = new Uint32Array(np), pgMin = new Float64Array(np), pgMax = new Float64Array(np), pgS = new Float64Array(np), pgx = new Uint8Array(np), pg, e, pn, S = new Float64Array([0, 0, 0, 0, 1, 1, 1, NaN]);
    for (pg = 0, i = 0; pg < np; pg++, i = e) {
      e = Math.min(n, i + PAGE); numPage(f, i, e, S); pn = S[0];
      nulls += pn; pgN[pg] = pn; pgMin[pg] = pn === e - i ? NaN : S[1]; pgMax[pg] = pn === e - i ? NaN : S[2]; pgS[pg] = S[3]; pgx[pg] = S[4] && Math.abs(S[3]) <= 9007199254740991 ? 1 : 0;
      if (S[1] < mn) mn = S[1]; if (S[2] > mx) mx = S[2];
    }
    isInt = S[4] === 1; asc = S[5] === 1; desc = S[6] === 1;
    if (!isInt) pgx.fill(0);
    var pf = { n: pgN, min: pgMin, max: pgMax, sum: pgS, exact: pgx, scale: 0 };
    var m = { kind: 0, nulls: nulls, min: nulls === n ? 0 : mn, max: nulls === n ? 0 : mx, sorted: nulls === n ? 0 : asc ? 1 : desc ? 2 : 0, pages: pf };
    if ((LEVEL === REPACK_LEVEL || QUICK) && n - nulls > 1) m.quick = quickLook(f, n, n - nulls, mn, mx);   // quick-look (format 3): at the idle repack
    if (isInt && isFinite(mn) && isFinite(mx)) {
      var a = Math.max(Math.abs(mn), Math.abs(mx) + 1); m.type = T_WHOLE; m.bits = a <= 128 ? 8 : a <= 32768 ? 16 : a <= 2147483648 ? 32 : 53;
      if (mn >= 0) m.unsigned = 1;
    } else {
      // smallest decimal scale (up to 6) that holds every value exactly
      m.type = T_DBL;
      for (scale = 1, p10 = 10; scale <= 6; scale++, p10 *= 10) {
        var tS = new Float64Array(np), ok = decSums(f, n, p10, tS);
        if (ok) { var tX = new Uint8Array(np); for (pg = 0; pg < np; pg++) tX[pg] = Math.abs(tS[pg]) <= 9007199254740991 ? 1 : 0; pf.sum = tS; pf.exact = tX; pf.scale = scale; m.type = T_DEC; m.scale = scale; break; }
      }
    }
    return m;
  }
  // quick-look for a number column (made at the idle repack, read by apps before any page): the exact quantile grid (QL_Q
  // points: lowest, 1/(QL_Q-1) steps, highest) and QL_B even bins from lowest to highest with their row counts
  var QL_Q = 257, QL_B = 64, QUICK = false, ENC3 = false;   // ENC3: a format 3 Save (encodings older readers lack may be used)   // QUICK: summary: true asks for the quick-look at Save
  function quickLook(f, n, m, mn, mx) {
    var v = new Float64Array(m), i, j = 0, x; for (i = 0; i < n; i++) { x = f[i]; if (x === x) v[j++] = x; }
    v.sort();
    var q = new Float64Array(QL_Q), b = new Uint32Array(QL_B), w = mx - mn;
    for (i = 0; i < QL_Q; i++) q[i] = v[Math.round(i * (m - 1) / (QL_Q - 1))];
    if (w > 0 && isFinite(w)) for (i = 0; i < m; i++) { j = Math.floor((v[i] - mn) / w * QL_B); b[j >= QL_B ? QL_B - 1 : j]++; } else b[0] = m;
    return { q: q, bins: b };
  }
  // true when every value is a decimal of this scale; then out[p] holds each page's sum in units of 1/p10 (whole numbers, exact under 2^53)
  function decSums(f, n, p10, out) {   // per page in its own small function, as numPage
    for (var s0 = 0, pg = 0; s0 < n; s0 += PAGE, pg++) { var y = decPage(f, s0, s0 + PAGE < n ? s0 + PAGE : n, p10); if (y !== y) return false; out[pg] = y; }
    return true;
  }
  function decPage(f, s, e, p10) {   // the page's sum in units of 1 / p10, or NaN when a value does not fit the scale
    var py = 0, i, x, y;
    for (i = s; i < e; i++) { x = f[i]; if (x !== x) continue; y = Math.round(x * p10); if (y / p10 !== x || Math.abs(y) > 9007199254740991) return NaN; py += y; }
    return py;
  }

  var DATE_FORMATS = [
    [/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'], [/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/, 'ISO-8601'],
    [/^\d{8}$/, 'YYYYMMDD'], [/^\d{1,2}\/\d{1,2}\/\d{4}( \d{1,2}:\d{2}(:\d{2})?)?$/, 'M/D/YYYY h:mm'], [/^\d{1,2}\.\d{1,2}\.\d{4}$/, 'D.M.YYYY']
  ];
  function countCode(cs, s, e, k) { var c = 0; for (var i = s; i < e; i++) if (cs[i] === k) c++; return c; }
  function textMeta(e, n) {
    var A = e.A, k = A.k, i, longest = 0, ascii = 1, all = A.all, maxB = 0;
    for (i = 0; i < k; i++) if (A.wLen[i] > longest) longest = A.wLen[i];
    // (1.5.5) the word finders know it already: UTF-8 as long as UTF-16 means ASCII only
    if (A.ascii !== undefined) ascii = A.ascii ? 1 : 0; else for (i = 0; i < all.length; i++) if (all[i] >= 128) { ascii = 0; break; }
    var m = { kind: 1, nulls: A.nulls, distinct: k, longest: longest, ascii: ascii, unique: k === n - A.nulls ? 1 : 0, sorted: 0 };
    // format 3 page facts: empty cells per page (the null code is k)
    var np = Math.ceil(n / PAGE) || 1, pgN = new Uint32Array(np);
    if (A.nulls && A.codes) { var cs = A.codes, pi, c0, tot = 0; for (pi = 0; pi < np; pi++) { c0 = countCode(cs, pi * PAGE, Math.min(n, (pi + 1) * PAGE), k); pgN[pi] = c0; tot += c0; } if (tot !== A.nulls) pgN = null; }
    if (pgN) m.pages = { n: pgN };
    m.type = e.enc === E_DICT && k <= Math.max(256, (n - A.nulls) * 0.5) ? T_LABEL : T_TEXT;
    // date-time kept as text: one of a few known forms on the first 64 words (all of them must match)
    if (k) {
      var take = Math.min(k, 64), wrd = [], j;
      for (i = 0; i < take; i++) wrd.push(td.decode(all.subarray(A.wOff[i], A.wOff[i] + A.wLen[i])));
      for (j = 0; j < DATE_FORMATS.length; j++) { var re = DATE_FORMATS[j][0], hit = true; for (i = 0; i < take; i++) if (!re.test(wrd[i])) { hit = false; break; } if (hit) { m.type = T_DATE; m.fmt = DATE_FORMATS[j][1]; break; } }
    }
    if (e.enc === E_DICT) {
      var codes = e.rc, K = k + (A.nulls ? 1 : 0), cnt = new Uint32Array(K), srt = e.params[3], up = srt ? 1 : 0;
      for (i = 0; i < n; i++) cnt[codes[i]]++;
      if (srt) { for (i = 1; i < n; i++) if (codes[i] < codes[i - 1] && codes[i] !== k && codes[i - 1] !== k) { up = 0; break; } }
      m.wordsSorted = srt; m.sorted = up; m.counts = cnt;
      // format 3: a word list kept in first-seen order gets its sort ranks (code -> rank) at the idle repack (up to 4,096
      // words), so apps sort and filter by code
      if (!srt && k > 1 && k <= RANK_MAX && m.type === T_LABEL && LEVEL === REPACK_LEVEL && wasmWords(A)) {   // at the idle repack only: sorting at Save cost cricket Save with helpers about 10% in Firefox 158
        var ord = new Uint32Array(k), rk = new Uint32Array(k), al = A.all, wo = A.wOff, wl = A.wLen; for (i = 0; i < k; i++) ord[i] = i;
        ord.sort(function (x, y) { return cmpBytes(al, wo[x], wl[x], wo[y], wl[y]); });
        for (i = 0; i < k; i++) rk[ord[i]] = i;
        m.ranks = rk;
      }
    }
    return m;
  }
  function f64bytes(x) { var b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x, true); return b; }
  // start head: what a reader needs before the first page (types, facts, encodings, links), plain binary
  // start head: "LFCP", u16 major, u16 flags (1 stream, 4 stream facts final), u32 body length, u32 body check,
  // u32 area (body plus empty room, 8-aligned), u32 0; then the body and the room. Data starts at 24 + area, so an edit
  // save rewrites the head in place at the start of the file (the room absorbs growth).
  var HEAD_FIXED = 24;
  function headRoom(len) { return Math.max(256, Math.ceil(len / 16)); }
  function startHead(body, area, flags, major) {   // major: 3 for a format 3 file (streams stay format 2 until their new layout)
    var o = new Uint8Array(HEAD_FIXED + area), dv = new DataView(o.buffer);
    dv.setUint32(0, HEAD_MAGIC, true); dv.setUint16(4, major || MAJOR, true); dv.setUint16(6, flags, true); dv.setUint32(8, body.length, true);
    dv.setUint32(12, Z.crc32(body) >>> 0, true); dv.setUint32(16, area, true); o.set(body, HEAD_FIXED); return o;
  }
  // the parts directory (other tables, documents, files): name, kind, offset, length, unpacked length
  function writeParts(h, list) {
    h.vu(list.length);
    for (var i = 0; i < list.length; i++) { var pn = te.encode(list[i].name); h.vu(pn.length); h.bytes(pn); h.vu(list[i].kind); h.vu(list[i].off); h.vu(list[i].len); h.vu(list[i].raw); }
  }
  function readParts(r) { var np = r.vu(), out = []; for (var i = 0; i < np; i++) out.push({ name: r.str(), kind: r.vu(), off: r.vu(), len: r.vu(), raw: r.vu() }); return out; }
  function writeHead(names, enc, link, n, fileBudget, appState, partsDir) {
    var h = new Buf(1024), i, j;
    h.vu(2); h.vu(n); h.vu(names.length);   // head version 2, rows, columns, then the parts directory
    writeParts(h, partsDir || []);
    for (i = 0; i < names.length; i++) {
      var m = enc[i].meta || {}, nb = te.encode(names[i]), L = link[i];
      h.vu(nb.length); h.bytes(nb);
      h.vu(m.type || 0); h.vu(m.type === T_WHOLE ? m.bits : m.type === T_DEC ? m.scale : 0);
      var flags = (m.nulls ? 1 : 0) | (m.ascii ? 2 : 0) | (m.unique ? 4 : 0) | (m.wordsSorted ? 8 : 0) | (m.unsigned ? 16 : 0) | (L ? 32 : 0) | (L && L.src2 !== undefined ? 64 : 0);
      h.vu(flags); h.vu(m.sorted || 0); h.vu(m.nulls || 0); h.vu(m.distinct || 0); h.vu(m.longest || 0);
      h.vu(L ? L.src : 0); h.vu(L && L.src2 !== undefined ? L.src2 : 0); h.vu(L ? E_LINK : enc[i].headEnc || enc[i].enc);
      if (m.kind === 0) { h.bytes(f64bytes(m.min)); h.bytes(f64bytes(m.max)); }
      var fm = m.fmt ? te.encode(m.fmt) : new Uint8Array(0); h.vu(fm.length); h.bytes(fm);
      // per-word counts for label columns, most frequent first, within the budget (1% of the file, shared by columns)
      if (m.type === T_LABEL && m.counts && fileBudget > 0) {
        var K = m.counts.length, ord = new Uint32Array(K); for (j = 0; j < K; j++) ord[j] = j;
        var cn = m.counts; ord.sort(function (a, b) { return cn[b] - cn[a]; });
        var take = Math.min(K, Math.max(0, Math.floor(fileBudget / 6))); fileBudget -= take * 6;
        h.vu(take); for (j = 0; j < take; j++) { h.vu(ord[j]); h.vu(cn[ord[j]]); }
      } else h.vu(0);
    }
    var app = appState ? te.encode(JSON.stringify(appState)) : new Uint8Array(0); h.vu(app.length); h.bytes(app);
    return h.out();
  }
  function readHeadBody(b) {
    var r = new Rd(b), v = r.vu(), rows = r.vu(), nc = r.vu(), cols = [], i, j, parts = v >= 2 ? readParts(r) : [];
    for (i = 0; i < nc; i++) {
      var at = r.p, c = { name: r.str(), type: r.vu(), param: r.vu() }, fl = r.vu();
      c.nullable = !!(fl & 1); c.ascii = !!(fl & 2); c.unique = !!(fl & 4); c.wordsSorted = !!(fl & 8); c.unsigned = !!(fl & 16);
      c.sorted = ['', 'ascending', 'descending'][r.vu()] || ''; c.nulls = r.vu(); c.distinct = r.vu(); c.longest = r.vu();
      var s1 = r.vu(), s2 = r.vu(); if (fl & 32) { c.linkFrom = [s1]; if (fl & 64) c.linkFrom.push(s2); }
      c.encoding = r.vu();
      if (c.type === T_WHOLE || c.type === T_DEC || c.type === T_DBL) { var dv = new DataView(r.b.buffer, r.b.byteOffset + r.p, 16); c.min = dv.getFloat64(0, true); c.max = dv.getFloat64(8, true); r.p += 16; }
      var fl2 = r.vu(); if (fl2) { c.format = td.decode(r.b.subarray(r.p, r.p + fl2)); r.p += fl2; }
      var tc = r.vu(); if (tc) { c.topWords = []; for (j = 0; j < tc; j++) c.topWords.push([r.vu(), r.vu()]); }
      c.typeName = ({ 1: 'whole', 2: 'decimal', 3: 'double', 4: 'date-time text', 6: 'text', 7: 'label' })[c.type] || 'unknown';
      Object.defineProperty(c, 'span', { value: [at, r.p] });   // this column's bytes in the head body (the editor copies unchanged ones)
      cols.push(c);
    }
    var al = r.vu(), app = al ? JSON.parse(td.decode(r.b.subarray(r.p, r.p + al))) : null;
    return { version: v, rows: rows, cols: cols, app: app, parts: parts };
  }
  // reads only the start of a file (works on the first bytes of a stream): { mode, rows, cols: [...], app }
  function head(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < HEAD_FIXED) throw new Error('LFCP: need at least 24 bytes for the head');
    var dv = new DataView(b.buffer, b.byteOffset, b.length);
    if (dv.getUint32(0, true) !== HEAD_MAGIC) throw new Error('LFCP: no format 2 or 3 head at the start');
    var major = dv.getUint16(4, true), flags = dv.getUint16(6, true), hl = dv.getUint32(8, true), crc = dv.getUint32(12, true), area = dv.getUint32(16, true);
    if (!isMajor(major)) throw new Error('LFCP: unsupported format major ' + major);
    if (b.length < HEAD_FIXED + hl) throw new Error('LFCP: head needs ' + (HEAD_FIXED + hl) + ' bytes, have ' + b.length);
    var body = b.subarray(HEAD_FIXED, HEAD_FIXED + hl); if ((Z.crc32(body) >>> 0) !== crc) throw new Error('LFCP: head check failed (damaged file)');
    var o = readHeadBody(body); o.mode = flags & 1 ? 'stream' : 'static'; o.headBytes = HEAD_FIXED + area; o.major = major;
    if (flags & 1) o.final = !!(flags & 4);   // a stream's start head is final once the writer rewrote it with the whole stream's facts
    return o;
  }

  // ---------- writer ----------
  // cols: { name: Float64Array (NaN = null) | Array of string/null | Array of numbers }
  // text given as bytes (1.5.0): { bytes: Uint8Array of UTF-8, start, end } with one start and one end offset per value
  // (any integer arrays), as format 1's packBlock takes it, so a caller holding text as bytes makes no JS strings. A value
  // with start === end is empty text (""), as in format 1. The file is the same bytes as the same text given as strings.
  // a date column given as numbers (1.6.0; timestamp holders, see v2-api.js v2Ts): { dtCol: true, v (the holder's values,
  // NaN = empty), unit, f (form), n, strs() (its text, made only if something needs it) }. Saved as encoding 14 straight from
  // the numbers (scaled and checked by tsTicks where the column is packed): the same file as its text given as strings
  function isDT(c) { return !!c && c.dtCol === true; }
  // a holder's numbers as stored date numbers (ms, or us for the six-digit forms; NaN = empty), checked as tsText checks them
  function tsTicks(v, unit, f, n) {
    var mul = unit === 's' ? (f & 4 ? 1e6 : 1000) : unit === 'ms' ? (f & 4 ? 1000 : 1) : (f & 4 ? 1 : 0.001), lim = f & 4 ? 9007199254740991 : 253402300799999, cut = f & 1 ? (f & 4 ? 1e6 : 1000) : 1, a = new Float64Array(n), i, t;
    for (i = 0; i < n; i++) { t = v[i]; if (t !== t) { a[i] = NaN; continue; } t *= mul;
      if (!(t >= 0 && t <= lim && (cut === 1 ? t === Math.floor(t) : t % cut === 0))) throw new Error('LfcPack: timestamp column value ' + i + ' is outside the years 1970 to 9999 or has more precision than its fmt'); a[i] = t; }
    return a;
  }
  // 1.6.2: a holder in seconds, form without six digits, every value whole and in range: the seconds as they are (tsTicks made them milliseconds,
  // then encDateA checked each with a remainder and divided back; remainders of doubles over 2^31 are slow). null otherwise (tsTicks decides, same errors)
  function tsSec(v, unit, f, n) {   // 1.6.3: whole milliseconds that are all whole seconds too (divided by 1,000 once)
    if ((unit !== 's' && unit !== 'ms') || (f & 4)) return null;
    var a = new Float64Array(n), i, t, q;
    if (unit === 's') { for (i = 0; i < n; i++) { t = v[i]; if (t !== t) { a[i] = NaN; continue; } if (!(t >= 0 && t <= 253402300799 && t === Math.floor(t))) return null; a[i] = t; } }
    else for (i = 0; i < n; i++) { t = v[i]; if (t !== t) { a[i] = NaN; continue; } q = t / 1000; if (!(t >= 0 && t <= 253402300799999 && t === Math.floor(t) && q === Math.floor(q))) return null; a[i] = q; }
    return a;
  }
  function isBC(c) { return !!c && !Array.isArray(c) && !ArrayBuffer.isView(c) && c.bytes instanceof Uint8Array && c.start != null && c.end != null && typeof c.start.length === 'number' && c.start.length === c.end.length; }
  function colLen(c) { return isDT(c) ? c.n : isBC(c) ? c.start.length : c.length; }
  // one compact copy: values back to back in row order (what the plain text pages and the word finder read); checks the offsets
  function bcCompact(c) {
    var B = c.bytes, S = c.start, E = c.end, n = S.length, i, a, e, tot = 0, same = true, p = 0;
    for (i = 0; i < n; i++) {
      a = S[i]; e = E[i];
      if (!(a >= 0 && e >= a && e <= B.length) || a !== Math.floor(a) || e !== Math.floor(e)) throw new Error('LFCP: text bytes offsets out of range at row ' + i);
      if (a !== p) same = false; p = e; tot += e - a;
    }
    var lens = new Uint32Array(n); for (i = 0; i < n; i++) lens[i] = E[i] - S[i];
    var all = same && n && S[0] === 0 ? B.subarray(0, tot) : n ? null : new Uint8Array(0);
    if (!all) {
      all = new Uint8Array(tot); p = 0;
      for (i = 0; i < n; i++) { a = S[i]; e = E[i]; if (e - a > 16) { all.set(B.subarray(a, e), p); p += e - a; } else for (; a < e; a++) all[p++] = B[a]; }
    }
    return { bc: true, all: all, lens: lens, n: n, isNum: false };
  }
  function bcStrings(c) { var B = c.bytes, S = c.start, E = c.end, n = S.length, out = new Array(n), i; for (i = 0; i < n; i++) out[i] = td.decode(B.subarray(S[i], E[i])); return out; }
  function prep(cols) {
    var names = Object.keys(cols), nc = names.length, n = nc ? colLen(cols[names[0]]) : 0, i;
    for (i = 0; i < nc; i++) if (colLen(cols[names[i]]) !== n) throw new Error('LFCP: columns differ in length (' + names[i] + ')');
    var isNum = names.map(function (k) { var c = cols[k]; if (isBC(c) || isDT(c)) return false; if (ArrayBuffer.isView(c)) return true; for (var r = 0; r < c.length; r++) { var v = c[r]; if (v === null || v === undefined) continue; return typeof v === 'number'; } return false; });
    return { names: names, nc: nc, n: n, isNum: isNum };
  }
  // one column's base encoding plus its link groups (text only; number groups are made when needed)
  // a text column analyzed on the main thread (Map codes on the original strings plus the sorted order): only typed arrays
  // cross to the helper, which does the encoding (helpers would otherwise hash every string again, about 2x slower)
  // Columns with many distinct words (over 40% of the first 4,096 rows) stay on the helper's byte path, and big word
  // lists (over 16,384) are sorted on the helper, so this thread's share stays small.
  function preText(col, n) {
    var m = Math.min(n, 4096), seen = new Set(), i; for (i = 0; i < m; i++) seen.add(col[i]);
    if (seen.size > m * 0.4) return null;
    var A = analyzeMap(col, n); if (A.k >= (n - A.nulls) * 0.9) return null;
    var pre = { codes: A.codes, k: A.k, nulls: A.nulls, wOff: A.wOff, wLen: A.wLen, all: A.all, ascii: A.ascii };
    if (A.k <= 16384) { var sw = A.words.slice().sort(), ord = new Uint32Array(A.k); for (i = 0; i < A.k; i++) ord[i] = A.map.get(sw[i]); pre.ord = ord; }
    return { pre: pre, isNum: false, n: n };
  }
  function encodeColumn(col, isNum, n) {
    if (isBC(col)) col = bcCompact(col);
    if (!isNum && col && (col.dtCol || col.dtj)) { var s0 = tsSec(col.v, col.unit, col.f, n), dz = s0 ? encDateA(s0, col.f, n, null, true) : encDateA(tsTicks(col.v, col.unit, col.f, n), col.f, n, null); dz.e.size = sizeOf(dz.e.ps); return dz; }
    if (!isNum && ENC3 && !(col && col.pre)) { var uu = encUuid(col, n); if (uu) { uu.e.size = sizeOf(uu.e.ps); return uu; } }   // format 3: UUID text as 16 bytes
    if (!isNum) { var dt = col && col.pre ? null : encDate(col && (col.joined !== undefined || col.bc) ? col : flatDates(col, n), n); if (dt) { dt.e.size = sizeOf(dt.e.ps); return dt; } }
    var e = isNum ? encNum(col, n) : (col && col.pre ? encTextA(col.pre, col.n, null, null) : col && col.bc ? encTextB(col) : col && col.joined !== undefined ? encTextFlat(col) : encText(col, n)), g = isNum ? null : firstSeen(e.A.codes, e.A.k + (e.A.nulls ? 1 : 0));
    e.meta = isNum ? numMeta(toF64(col, n), n) : textMeta(e, n);
    e.size = sizeOf(e.ps); delete e.A; delete e.rc;
    return { e: e, g: g };
  }
  // zstd level of a save: 3, and REPACK_LEVEL for an idle repack (pairs: true). Level 9 since 1.2.4 (owner card 12.3): files
  // 3 to 9% smaller on 6 tables for a repack 1.2 to 1.8 times longer; level 19 was 4.5 to 15% smaller but 5 to 16 times longer.
  var REPACK_LEVEL = 15;
  var LONG_JS = !(typeof globalThis !== 'undefined' && globalThis.__NOLONGJS);   // test switch: off = the wasm path (same results)
  function levelOf(opts) { return opts.pairs === true ? REPACK_LEVEL : 3; }
  function atLevel(lv, fn) { var old = LEVEL; LEVEL = lv; try { return fn(); } finally { LEVEL = old; } }
  // the row-template search reads strings: text given as bytes is turned into strings for a Save that looks for templates
  function bcTpl(cols, opts) {
    if (!useTemplates(opts)) return cols;
    var o = null, k; for (k in cols) if (isBC(cols[k]) || isDT(cols[k])) { o = o || ownCopy(cols); ownSet(o, k, isDT(cols[k]) ? cols[k].strs() : bcStrings(cols[k])); }
    return o || cols;
  }
  // ---------- row order (format 3; format 1's sortBy, keepOrder and scramble, moved in) ----------
  // sortBy: 'col' or ['col', 'desc']: rows stably sorted by that column (empty cells last both ways; numbers by value, text
  // by UTF-16 code units, mixed kinds false < true < numbers < text). keepOrder: true adds a '$row' column (each row's place
  // before the sort). scramble: true or a whole-number seed: rows in a seeded random order (each page a fair sample);
  // the order is rebuilt from the seed. The facts part says which (table facts), and readOriginal() gives the rows back.
  function rank(v) { return v === null || v === undefined || (typeof v === 'number' && v !== v) ? 4 : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' ? 2 : 3; }
  function sortOrder(col, n, desc) {
    var ord = new Uint32Array(n), i, sg = desc ? -1 : 1; for (i = 0; i < n; i++) ord[i] = i;
    if (ArrayBuffer.isView(col)) {
      return ord.sort(function (a, b) { var x = col[a], y = col[b]; if (x !== x) return y !== y ? a - b : 1; if (y !== y) return -1; return x < y ? -sg : x > y ? sg : a - b; });
    }
    return ord.sort(function (a, b) {
      var x = col[a], y = col[b], rx = rank(x), ry = rank(y);
      if (rx === 4 || ry === 4) return rx === ry ? a - b : rx === 4 ? 1 : -1;
      if (rx !== ry) return (rx - ry) * sg;
      return x < y ? -sg : x > y ? sg : a - b;
    });
  }
  function rng(seed) { var t = seed >>> 0; return function () { t = (t + 0x6D2B79F5) >>> 0; var z = Math.imul(t ^ (t >>> 15), 1 | t); z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z; return ((z ^ (z >>> 14)) >>> 0) / 4294967296; }; }   // mulberry32 (Tommy Ettinger, public domain)
  function scrambleOrder(n, seed) { var ord = new Uint32Array(n), i, j, t, r = rng(seed); for (i = 0; i < n; i++) ord[i] = i; for (i = n - 1; i > 0; i--) { j = Math.floor(r() * (i + 1)); t = ord[i]; ord[i] = ord[j]; ord[j] = t; } return ord; }
  function permute(c, ord) {
    var n = ord.length, o, i;
    if (ArrayBuffer.isView(c)) { o = new c.constructor(n); for (i = 0; i < n; i++) o[i] = c[ord[i]]; return o; }
    if (Array.isArray(c)) { o = new Array(n); for (i = 0; i < n; i++) o[i] = c[ord[i]]; return o; }
    throw new TypeError('LFCP: sortBy, keepOrder and scramble take columns given as arrays or number arrays (not text bytes or date holders)');
  }
  function orderRows(cols, opts) {
    var sb = opts.sortBy, sc = opts.scramble, k;
    if ((sb === undefined || sb === null) && !sc) { if (opts.keepOrder) throw new TypeError('LFCP: keepOrder goes with sortBy'); return cols; }
    if (sb != null && sc) throw new TypeError('LFCP: sortBy and scramble do not go together');
    var names = Object.keys(cols), n = names.length ? colLen(cols[names[0]]) : 0, ord, tf = {};
    if (sb != null) {
      var key = Array.isArray(sb) ? sb[0] : sb, desc = Array.isArray(sb) && sb[1] === 'desc';
      if (!(key in cols)) throw new TypeError('LFCP: sortBy names a column the table does not have: ' + key);
      ord = sortOrder(cols[key], n, desc); tf.sortedBy = key; tf.order = desc ? 'desc' : 'asc';
    } else { var seed = sc === true ? 1 : sc; if (!(seed === (seed >>> 0))) throw new TypeError('LFCP: scramble is true or a whole-number seed'); ord = scrambleOrder(n, seed); tf.scrambled = { seed: seed }; }
    var out = {}; for (k in cols) ownSet(out, k, permute(cols[k], ord));
    if (opts.keepOrder) { if ('$row' in cols) throw new TypeError('LFCP: keepOrder adds a $row column; the table already has one'); out.$row = Float64Array.from(ord); tf.rowIndex = '$row'; }
    opts._table = tf; return out;
  }
  function pack(cols, opts) {
    opts = opts || {}; cols = orderRows(cols, opts); cols = bcTpl(cols, opts);
    return atLevel(levelOf(opts), function () { return packAt(cols, opts); });
  }
  // one helper job's column (on a helper, or stolen by this thread): its level, quick-look and format 3 flags, then back
  // squeeze kept-back pieces (zpiece above) as 4 frames on the helpers; a piece that would not get smaller stays as it is
  function splitFrames(enc, pl, low) {
    var waits = [];
    enc.forEach(function (e) { if (e && e.ps) e.ps.forEach(function (p, pi) {
      if (!p.defer) return;
      // (2.0) frame 0 is the first FIRST_FRAME bytes only, so a first screen of rows unsqueezes about half a MiB, not a quarter of the text
      var b = p.b, n = b.length, k0 = Math.max(2, Math.min(8, pl.size || 4)), ff = root.__NOFF ? 0 : FIRST_FRAME, step = Math.ceil((n - ff) / k0), k = k0 + (ff ? 1 : 0), parts = new Array(k), lvl = p.defer, q;
      var cut = function (q) { return q === 0 ? 0 : Math.min(n, ff + (q - (ff ? 1 : 0)) * step); };
      for (q = 0; q < k; q++) (function (q) {
        var job = { zc: b.slice(cut(q), cut(q + 1) || n), level: lvl };
        waits.push(pl.run(job, low, 5).then(function (r) { parts[q] = r ? r.zc : Z.compress(job.zc, lvl); }));
      })(q);
      waits.push(null); var at = waits.length - 1;
      waits[at] = Promise.all(waits.slice(at - k, at)).then(function () {
        var tot = 0, o = 0, j; for (j = 0; j < k; j++) tot += parts[j].length;
        if (tot >= n) { e.ps[pi] = { b: b, raw: 0 }; return; }
        var out = new Uint8Array(tot); for (j = 0; j < k; j++) { out.set(parts[j], o); o += parts[j].length; }
        e.ps[pi] = { b: out, raw: n };
      });
    }); });
    return Promise.all(waits);
  }
  function jobEncode(j) {
    if (j.hd) return { hb: packAt(j.hd, j.ho) };   // the first-rows part of a helper Save
    if (j.zd) return { zd: Z.decompressInto ? Z.decompressInto(j.zd, j.n, new Uint8Array(j.n)) : Z.decompress(j.zd, j.n) };   // one frame of a split piece, unsqueezed at open
    if (j.zc) return { zc: atLevel(j.level, function () { return Z.compress(j.zc, j.level); }) };   // one frame of a split piece
    var q0 = QUICK, f0 = ENC3; QUICK = !!j.quick; ENC3 = !!j.f3;
    try { return atLevel(j.level || 3, function () { return encodeColumn(j.joined !== undefined || j.pre || j.bc || j.dtj ? j : j.col, j.isNum, j.n); }); } finally { QUICK = q0; ENC3 = f0; }
  }
  function packAt(cols, opts) {
    QUICK = !!opts.summary; ENC3 = fileMajor(opts) === MAJOR3; try { return packAt2(cols, opts); } finally { QUICK = false; ENC3 = false; }
  }
  function packAt2(cols, opts) {
    var P = prep(cols), enc = new Array(P.nc), groups = new Array(P.nc), i, T = opts.timing ? { t0: now() } : null;
    for (i = 0; i < P.nc; i++) { var r = encodeColumn(cols[P.names[i]], P.isNum[i], P.n); enc[i] = r.e; groups[i] = r.g; }
    return finish(cols, P, enc, groups, opts, T);
  }
  // Save on helper threads: base encodings in parallel (one column per job), then links and layout on this thread.
  function packParallel(cols, opts) {
    opts = opts || {}; cols = orderRows(cols, opts); cols = bcTpl(cols, opts);
    var P = prep(cols), T = opts.timing ? { t0: now() } : null, pl = getPool(opts.workers);
    if (!pl || P.nc < 2) return Promise.resolve(atLevel(levelOf(opts), function () { return packAt(cols, opts); }));   // rows already ordered above
    var lv = levelOf(opts);
    var enc = new Array(P.nc), groups = new Array(P.nc), jobs = [], here = [], i, low = !!opts._low, dropped = false;
    if (!low) WARM_STOP = true;
    var fo = opts;   // the first-rows part goes to a helper first, so it is done while the column jobs are handed out
    if (!low && !opts.pairs) { var hj = headJob(cols, P.names, P.n, opts); if (hj) { fo = {}; for (var k6 in opts) fo[k6] = opts[k6]; fo._headBytes = null; jobs.push(pl.run(hj, false, 1).then(function (r) { fo._headBytes = r && r.hb || null; })); } }
    // 1.5.4: jobs that are quick to hand over go first, so helpers start while this thread prepares the rest: mostly distinct
    // text (sent joined, the biggest helper jobs) and text given as bytes, then numbers, then repeating text (word codes made
    // here first), biggest first. cost = a rough helper time per row (a number column = 1), used to share jobs out
    var order = P.names.map(function (k, i2) { return i2; }), cost = [];
    var rank = order.map(function (c) {
      if (P.isNum[c]) { cost[c] = 1; return 1; }
      var x = cols[P.names[c]]; if (isDT(x)) { cost[c] = 1; return 1; }   // a quick job, quick to hand over
      // text as bytes: helper time grows with the bytes per row (1.5.7; a flat 3 put every number column on one helper behind
      // the text: e-commerce as bytes, Firefox 68-106 -> 43-70 ms)
      if (isBC(x)) { var bn = x.start.length ? Math.max(0, x.end[x.start.length - 1] - x.start[0]) : 0; cost[c] = 1 + bn / Math.max(1, P.n) / 20; return 3; }
      var m = Math.min(P.n, 4096), seen = new Set(), q; for (q = 0; q < m; q++) seen.add(x[q]);
      if (seen.size > m * 0.4) {
        // 1.6.0: mostly distinct date-times are quick helper jobs (read as numbers) but slow to join here (50-100 ms for 1.5
        // million taxi times): they go after the number columns, so the helpers start on those first
        for (q = 0; q < m && (x[q] === null || x[q] === undefined); q++);
        if (q < m && typeof x[q] === 'string' && dateForm(x[q].length, x[q].charCodeAt(10)) >= 0) { cost[c] = 1.5; return 0.5; }
        cost[c] = 5; return 3;
      }
      cost[c] = 0.3 + 3 * seen.size / Math.max(1, m); return 0;
    });
    order.sort(function (a, b) { return rank[b] - rank[a] || cost[b] - cost[a] || b - a; });
    for (i = 0; i < order.length; i++) (function (ci) {
      var c0 = cols[P.names[ci]], lg = !low && !P.isNum[ci] && !isDT(c0) && !isBC(c0) && longVals(c0, P.n), job = lg ? { col: c0, isNum: false, n: P.n } : P.isNum[ci] ? { col: c0, isNum: true, n: P.n } : isDT(c0) ? { dtj: true, v: c0.v, unit: c0.unit, f: c0.f, isNum: false, n: P.n } : isBC(c0) ? bcCompact(c0) : (preText(c0, P.n) || flatText(c0, P.n));
      if (job.bc && job.all.byteLength !== job.all.buffer.byteLength) job.all = job.all.slice();   // a view into a bigger buffer would copy all of it to the helper
      if (lv !== 3) job.level = lv;
      if (opts.summary) job.quick = 1;
      if (fileMajor(opts) === MAJOR3) job.f3 = 1;
      // (2.0) long values stay on this thread: handing a long joined string to a helper cost about 50 ms on Wikipedia in Chromium
      if (lg) { here.push(function () { var r; DEFER = lv !== 3; try { r = jobEncode(job); } finally { DEFER = false; } enc[ci] = r.e; groups[ci] = r.g; }); return; }
      jobs.push(pl.run(job, low, cost[ci]).then(function (r) { if (!r) { dropped = true; return; } enc[ci] = r.e; groups[ci] = r.g; }));
    })(order[i]);
    if (here.length) jobs.push(later().then(function () { here.forEach(function (f) { f(); }); return splitFrames(enc, pl, low); }));
    // the calling thread packs queued columns itself while the helpers are busy or still starting (one per turn, so helper
    // answers are handled in between); the last jobs it leaves to helpers, which are about to be free
    if (!low) jobs.push(later().then(function steal() {
      var it = pl.steal(); if (!it) return null;
      try { var r = jobEncode(it.job); it.ok(r); }
      catch (e) { it.bad(e); }
      return later().then(steal);
    }));
    // row templates: while the helpers make the base encodings, this thread is free: it runs the sample search and the
    // full passes here, one target at a time, letting the helpers' messages in between (so their queue keeps moving)
    if (useTemplates(opts)) {
      jobs.push(later().then(function () {
        P.tplan = atLevel(lv, function () { return templatePlan(cols, P.names, P.isNum, P.n); }); P.ttries = new Array(P.tplan.length);
        var k = 0;
        function next() {
          if (k >= P.tplan.length) { if (T) T.plan = now() - T.t0; return null; }
          var t = P.tplan[k]; P.ttries[k] = atLevel(lv, function () { return templateTry(cols[P.names[t.b]], t.cs.map(function (A) { return cols[P.names[A]]; }), P.n); }); k++;
          return later().then(next);
        }
        return next();
      }));
    }
    return Promise.all(jobs).then(function () { if (dropped) return null; return atLevel(lv, function () { return finish(cols, P, enc, groups, fo, T); }); });
  }

  // ---------- helper threads ----------
  var SELF_URL = url || (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || null, POOL = null;
  function transferList(r) {
    var t = [], seen = new Set();
    function add(b) { if (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength && !seen.has(b.buffer)) { seen.add(b.buffer); t.push(b.buffer); } }
    if (r.zc) { add(r.zc); return t; }
    if (r.zd) { add(r.zd); return t; }
    if (r.hb) { add(r.hb); return t; }
    r.e.ps.forEach(function (p) { add(p.b); }); if (r.g) add(r.g.codes); if (r.e.ticks) add(r.e.ticks);
    return t;
  }
  // A text column crosses to a helper thread as one joined string plus lengths: copying one string is far cheaper than
  // copying 200,000 small ones. A null has length 0xffffffff.
  function flatLong(col, n) {   // (2.0) long text: lengths and the values themselves, no joined copy (joining took 50 ms on Wikipedia in Firefox)
    var lens = new Uint32Array(n), i, v, t = 0;
    for (i = 0; i < n; i++) { v = col[i]; lens[i] = (v === null || v === undefined) ? 0xffffffff : typeof v === 'string' ? v.length : String(v).length; if (lens[i] !== 0xffffffff) t += lens[i]; }
    return { src: col, jlen: t, lens: lens, isNum: false, n: n };
  }
  function flatText(col, n) {
    var lens = new Uint32Array(n), i, v;
    for (i = 0; i < n; i++) { v = col[i]; lens[i] = (v === null || v === undefined) ? 0xffffffff : typeof v === 'string' ? v.length : String(v).length; }
    return { joined: Array.prototype.join.call(col, ''), lens: lens, isNum: false, n: n };
  }
  function unflatText(d) {
    var n = d.n, out = new Array(n), s = d.joined, L = d.lens, p = 0, i, l;
    for (i = 0; i < n; i++) { l = L[i]; if (l === 0xffffffff) out[i] = null; else { out[i] = s.substring(p, p + l); p += l; } }
    return out;
  }
  function workerMain() {
    init().then(function () { root.postMessage({ ready: 1 }); });   // 1.5.1: the pool gives jobs only to helpers that said they are ready
    root.onmessage = function (ev) {
      var d = ev.data;
      init().then(function () {
        try {
          var r = jobEncode(d); root.postMessage({ id: d.id, r: r }, transferList(r));
        }
        catch (e) { root.postMessage({ id: d.id, err: String(e && e.message || e) }); }
      });
    };
  }
  // the next turn of the event loop (a MessageChannel message: no timer clamp), so helper replies are handled first
  var LATER = null;
  function later() {
    return new Promise(function (ok) {
      if (typeof setImmediate === 'function') { setImmediate(ok); return; }   // Node (1.5.0): an open MessageChannel port keeps the process from exiting
      if (typeof MessageChannel === 'undefined') { setTimeout(ok, 0); return; }
      if (!LATER) { LATER = { ch: new MessageChannel(), q: [] }; LATER.ch.port1.onmessage = function () { var f = LATER.q.shift(); if (f) f(); }; }
      LATER.q.push(ok); LATER.ch.port2.postMessage(0);
    });
  }
  function getPool(size, fromWarm) {
    if (POOL) return POOL;
    // a file loaded inside a worker (importScripts) has no document.currentScript, so it has no address and saves on its own
    // thread; since 1.5.0 warm() starts its helpers from this file's own code, as format 1 helpers do. Only warm() starts them
    // there: helpers started by the Save itself made the first e-commerce Save 19 to 23% slower than packing on the one thread
    if ((!SELF_URL && !(selfSrc && fromWarm)) || typeof Worker === 'undefined' || typeof Blob === 'undefined') return null;
    var hw = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4, nw = size || Math.max(1, Math.min(8, hw - 1));
    var src = SELF_URL ? 'self.LFCP2_WORKER=1;importScripts(' + JSON.stringify(SELF_URL) + ');' : 'self.LFCP2_WORKER=1;self.LfcPack=' + selfSrc() + ';';
    var url; try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } catch (e) { return null; }
    // 1.5.1: a helper gets jobs only once it has said it is ready (a job posted to a helper still loading waited for it), and the
    // calling thread takes queued jobs itself while no helper is free (steal), so a Save never waits on helpers still starting.
    // warm()'s jobs are low: a real Save's first job drops the queued ones (they answer null) so it never waits behind them.
    var ws = [], idle = [], queue = [], cb = {}, seq = 0, ready = 0, fromSrc = !SELF_URL;
    for (var i = 0; i < nw; i++) (function () {
      var w; try { w = new Worker(url); } catch (e) { return; }
      w.onmessage = function (ev) {
        var d = ev.data; if (d.ready) { ready++; w._rdy = 1; w._load = 0; w._n = 0; idle.push(w); pump(); return; }
        var f = cb[d.id]; delete cb[d.id]; w._load -= f[2]; if (--w._n <= 0) { w._n = 0; w._load = 0; idle.push(w); } pump(); d.err ? f[1](new Error(d.err)) : f[0](d.r);
      };
      w.onerror = function (ev) { ev.preventDefault && ev.preventDefault(); };
      ws.push(w);
    })();
    if (!ws.length) return null;
    function pump() { while (idle.length && queue.length) { var w = idle.pop(), j = queue.shift(); w._n++; w._load += cb[j.id][2]; w.postMessage(j); } }
    function dropLow() { for (var q = queue.length - 1; q >= 0; q--) if (queue[q].low) { var f = cb[queue[q].id]; delete cb[queue[q].id]; queue.splice(q, 1); f[0](null); } }
    POOL = { size: ws.length,
      // 1.5.4: a Save's job goes at once to the ready helper with the least estimated work posted, even a busy one (it waits
      // in that helper's own queue). Jobs kept here reach a helper only when this thread handles a helper's answer, so while
      // the calling thread prepared text for 22-70 ms, helpers that had finished sat idle. warm()'s low jobs stay here (droppable).
      run: function (job, low, cost) { return new Promise(function (ok, bad) {
        if (!low) dropLow(); job.id = ++seq; if (low) job.low = 1; cb[job.id] = [ok, bad, cost || 1];
        if (!low && ready) {
          var best = null; for (var q = 0; q < ws.length; q++) if (ws[q]._rdy && (!best || ws[q]._load < best._load)) best = ws[q];
          var ii = idle.indexOf(best); if (ii >= 0) idle.splice(ii, 1);
          best._n++; best._load += cost || 1; best.postMessage(job); return;
        }
        queue.push(job); pump(); }); },
      // a queued (not low) job for the calling thread while no helper is ready yet, for helpers warm() started inside a worker
      // only (stealing while helpers were busy made steady Saves slower, SEC numbers WebKitGTK 160-188 -> 172-220 ms; on a page,
      // stealing at the first Save left the helpers cold for the next ones: 2nd e-commerce Save WebKitGTK 111-145 -> 288-413 ms)
      steal: function () {
        if (!queue.length || ready || !fromSrc) return null;
        for (var q = queue.length - 1; q >= 0; q--) if (!queue[q].low) { var j = queue.splice(q, 1)[0], f = cb[j.id]; delete cb[j.id]; return { job: j, ok: f[0], bad: f[1] }; }
        return null;
      },
      ready: function () { return ready; },
      close: function () { ws.forEach(function (w) { w.terminate(); }); POOL = null; } };
    return POOL;
  }
  if (root.LFCP2_WORKER && typeof importScripts === 'function') workerMain();
  // warm(opts): start the Save helpers now and run a made-up Save (16,384 rows of numbers, codes, linked labels and numbers,
  // mostly distinct text and dates per helper) three times through them and this thread, so the first real packParallel
  // skips the helpers' start-up and the engines' first slow runs (one run of 4,096 rows left WebKitGTK's link search cold:
  // e-commerce first Save 382 ms against 179 after three runs of 16,384). The helpers stay for later Saves (closePool ends them). Same promise every time.
  var WARM = null, WARM_STOP = false;
  function warm(opts) {
    if (WARM) return WARM;
    var pl = getPool(opts && opts.workers, true), nw = pl ? pl.size : 1, n = 16384, cols = {}, i, w, r = 12345;
    function rnd() { r = (Math.imul(r, 1103515245) + 12345) | 0; return (r >>> 8) / 16777216; }
    for (w = 0; w < nw; w++) {
      var a = new Float64Array(n), b = new Float64Array(n), f = new Float64Array(n), c = new Array(n), d = new Array(n), e = new Array(n), g = new Array(n);
      for (i = 0; i < n; i++) {
        var k = (rnd() * 300) | 0, odd = rnd() < 0.003;
        a[i] = Math.round(rnd() * 100000) / 100; b[i] = i * 3 + (k & 3); f[i] = odd ? 1 : (k * 7919 % 1000) / 4;
        c[i] = k === 0 ? null : 'C' + k; e[i] = odd ? 'odd' : 'label ' + (k * 7 % 97) + (k & 1 ? ' red' : ' blue');
        d[i] = 'id-' + ((rnd() * 1e9) | 0) + '-' + i; g[i] = '2026-' + (10 + (i >> 12) % 3) + '-' + (10 + (i >> 9) % 18) + ' ' + (10 + (i >> 5) % 14) + ':' + (10 + i % 50);
      }
      cols['a' + w] = a; cols['b' + w] = b; cols['c' + w] = c; cols['d' + w] = d; cols['e' + w] = e; cols['f' + w] = f; cols['g' + w] = g;
    }
    // a real Save stops it: queued made-up jobs are dropped and the runs left are skipped
    WARM_STOP = false;
    var reps = 3, go = function () { return WARM_STOP ? null : packParallel(cols, { workers: opts && opts.workers, _low: true }); }, p = go();
    for (i = 1; i < reps; i++) p = p.then(later).then(go);
    WARM = p.then(function () { return true; }, function () { return false; });
    return WARM;
  }

  // (2.0) the first HEADN values of a column in any form pack() takes, or null (then no first-rows part is written)
  function headSlice(a, n) {
    if (!a) return null;
    if (Array.isArray(a) || ArrayBuffer.isView(a)) return a.length === n ? a.slice(0, HEADN) : null;
    if (a.bytes && a.start && a.end) return a.start.length === n ? { bytes: a.bytes, start: a.start.slice(0, HEADN), end: a.end.slice(0, HEADN) } : null;
    if (a.dtCol && a.n === n) return a.head ? a.head(HEADN) : a.strs().slice(0, HEADN);   // a date-time holder: the text it stands for (the same part as that text given as strings)
    if (a.kind === 'ts' && a.values && a.values.length === n) { var o = {}, k; for (k in a) o[k] = a[k]; o.values = a.values.slice(0, HEADN); return o; }
    return null;
  }
  // (2.0) the job that packs the first-rows part: { hd: first HEADN values of every column, ho: pack options }, or null
  function headJob(cols, names, n, opts) {
    if (fileMajor(opts) !== MAJOR3 || n < HEAD_MIN || opts._inHead || root.__NOHEAD) return null;
    var hd = {}, ho = {}, i, k;
    for (i = 0; i < names.length; i++) { var hs = headSlice(cols[names[i]], n); if (!hs) return null; hd[names[i]] = hs; }
    for (k in opts) if (typeof opts[k] !== 'function' && k !== 'parts' && k !== 'pairs' && k !== 'timing' && k !== 'workers' && k !== '_headBytes' && k !== '_low') ho[k] = opts[k];
    ho.facts = false; ho._inHead = true;
    return { hd: hd, ho: ho };
  }
  // (2.0) the row numbers of the first SORTN rows of column a sorted up (dir 0) or down (dir 1): empty rows last, equal values
  // in row order (a stable sort). a: an array or typed array of n values; null for other forms
  function sortTop(a, n, dir) {
    if (!(Array.isArray(a) || ArrayBuffer.isView(a)) || a.length !== n) return null;
    var best = new Int32Array(SORTN), m = 0, i, v, j, y, p;
    for (i = 0; i < n; i++) {
      v = a[i]; if (v === null || v === undefined || v !== v) continue;
      if (m === SORTN) { p = a[best[SORTN - 1]]; if (v === p || (dir ? v < p : v > p)) continue; j = SORTN - 1; } else j = m++;
      while (j > 0) { y = best[j - 1]; p = a[y]; if (v === p || (dir ? v < p : v > p)) break; best[j] = y; j--; }
      best[j] = i;
    }
    for (i = 0; i < n && m < SORTN; i++) { v = a[i]; if (v === null || v === undefined || v !== v) best[m++] = i; }
    return best.subarray(0, m);
  }
  // (2.0) the sorted-first-page part: { ix (JSON bytes: union rows r, per column [up positions, down positions]), hd (the union rows as columns) } or null
  function sortJob(cols, names, n, opts) {
    if (fileMajor(opts) !== MAJOR3 || n < HEAD_MIN || opts._inHead || root.__SORT === false) return null;   // on for every table (owner card 12.17); globalThis.__SORT = false turns it off for timing
    var tops = {}, seen = new Uint8Array(n), rows = [], i, k, a, t, q;
    for (i = 0; i < names.length; i++) { a = cols[names[i]]; var up = sortTop(a, n, 0), dn = up && sortTop(a, n, 1); if (!dn) return null; tops[names[i]] = [up, dn];
      for (k = 0; k < 2; k++) { t = tops[names[i]][k]; for (q = 0; q < t.length; q++) if (!seen[t[q]]) { seen[t[q]] = 1; rows.push(t[q]); } } }
    rows.sort(function (x, y) { return x - y; }); var at = new Map(), hd = {}, ix = { r: rows, c: {} };
    for (i = 0; i < rows.length; i++) at.set(rows[i], i);
    for (i = 0; i < names.length; i++) { a = cols[names[i]]; var g = ArrayBuffer.isView(a) ? new a.constructor(rows.length) : new Array(rows.length); for (q = 0; q < rows.length; q++) g[q] = a[rows[q]]; hd[names[i]] = g;
      ix.c[names[i]] = tops[names[i]].map(function (tt) { return Array.prototype.map.call(tt, function (r) { return at.get(r); }); }); }
    return { ix: te.encode(JSON.stringify(ix)), hd: hd };
  }
  function finish(cols, P, enc, groups, opts, T) {
    var names = P.names, nc = P.nc, n = P.n, isNum = P.isNum, i, j;
    if (T) T.base = now() - T.t0;
    // 2) links: candidates from a sample, then a full check of the best few per column.
    // A linked column can be a source for a later link (chains); a source never becomes linked, so there are no loops.
    var link = new Array(nc), isSrc = new Uint8Array(nc), hiX = new Uint8Array(nc), hiS = new Uint8Array(nc);
    // a text column given as bytes is compared by its word codes and decoded only where a link keeps a value; since 1.5.3
    // text given as strings is compared by its word codes too (the helpers made them): e-commerce Description link check
    // 8-9 -> 3-4 ms in WebKitGTK, same files
    var txtVals = function (c) {
      var x = cols[names[c]]; if (isDT(x)) return x.strs();
      if (!isBC(x)) return groups[c] ? { codes: groups[c].codes, str: function (r) { return x[r]; } } : x;
      if (!groups[c] && enc[c].ticks) groups[c] = numGroups(enc[c].ticks, n);   // a date column given as bytes: equal numbers are equal text
      var B = x.bytes, S = x.start, E = x.end; return { codes: groups[c].codes, str: function (r) { return td.decode(B.subarray(S[r], E[r])); } };
    };
    // remembered links (opts.plan from an earlier save of the same table): check those only, skip the search
    var plan = opts.plan && opts.plan.links && opts.plan.names === names.join('\u0000') ? opts.plan.links : null;
    // 1.8.4: idle repack and remembered plans allow 5% exception rows, but a link with more than 1% is never a source and is never made onto a
    // linked source (no stacked links), and it must save a byte per 16 rows; first Save keeps 1% (same bytes)
    var xb = (opts.pairs === true || plan) ? EXC_REPACK : EXC;
    if (plan && opts.links !== false) {
      var gOf = function (c) { if (!groups[c]) groups[c] = numGroups(enc[c].ticks || toF64(cols[names[c]], n), n); return groups[c]; };
      for (i = 0; i < plan.length; i++) {
        var pb2 = plan[i][0], ps1 = plan[i][1], ps2 = plan[i][2], G2 = ps2 === undefined ? gOf(ps1) : pairGroups(gOf(ps1), gOf(ps2), n);
        var rr = tryLink(G2.codes, G2.groups, isNum[pb2] ? toF64(cols[names[pb2]], n) : txtVals(pb2), n, isNum[pb2], enc[pb2].size, xb);
        if (rr) { rr.src = ps1; if (ps2 !== undefined) rr.src2 = ps2; link[pb2] = rr; }
      }
    } else if (opts.links !== false && n >= 64 && nc > 1) {
      var S = sampleRows(n, 4096), ns = S.length, sg = new Array(nc), sk = new Int32Array(nc);
      var groupsOf = function (c) { if (!groups[c]) { groups[c] = numGroups(enc[c].ticks || toF64(cols[names[c]], n), n); } return groups[c]; };
      var valsOf = function (c) { return isNum[c] ? toF64(cols[names[c]], n) : txtVals(c); };
      // sample groups; number columns are grouped on the sample only (full groups are made if one becomes a source)
      var sNum = new Float64Array(ns), sIds = new Uint32Array(ns);
      for (i = 0; i < nc; i++) {
        var a = new Uint32Array(ns), m = new Map(), g, c2;
        if ((isNum[i] && !groups[i]) || enc[i].ticks) {
          var f = enc[i].ticks || toF64(cols[names[i]], n); for (j = 0; j < ns; j++) sNum[j] = f[S[j]];
          var sg2 = numGroups(sNum, ns); a = sg2.codes; sk[i] = sg2.groups;
        } else {
          var G = groupsOf(i);
          for (j = 0; j < ns; j++) { g = G.codes[S[j]]; c2 = m.get(g); if (c2 === undefined) { c2 = m.size; m.set(g, c2); } a[j] = c2; }
          sk[i] = m.size;
        }
        sg[i] = a;
      }
      // roots: columns with fewer distinct values than half the rows (numbers judged on the sample)
      var roots = []; for (i = 0; i < nc; i++) if ((isNum[i] && !groups[i]) || enc[i].ticks ? sk[i] < ns * 0.5 : groupsOf(i).groups < n * 0.5) roots.push(i);
      // 1.8.4: a link with more than 1% exception rows must save a byte per 16 rows, so a column of n / 16 + 2 KB or less can never keep one:
      // it is searched exactly as at 1% (cricket idle repack spent 20-26% more time on such columns for no link)
      var xbOf = function (c) { return xb > EXC && enc[c].size > n / 16 + 2048 ? xb : EXC; };
      var t = new Int32Array(ns + 1), slim = Math.floor(ns * xb * 2) + 1, slim1 = Math.floor(ns * EXC * 2) + 1;
      var breaks = function (aa, b, cap) {
        var ga = sg[aa], gb = sg[b], ex = 0, r, q;
        if (cap < ns && ns >= 1024) {   // quick look at every 4th sample row first
          t.fill(-1, 0, sk[aa]); var c4 = (cap >> 2) + 1;
          for (r = 0; r < ns; r += 4) { q = ga[r]; if (t[q] < 0) t[q] = gb[r]; else if (t[q] !== gb[r] && ++ex > c4) return cap + 1; }
          ex = 0;
        }
        t.fill(-1, 0, sk[aa]);
        for (r = 0; r < ns; r++) { q = ga[r]; if (t[q] < 0) t[q] = gb[r]; else if (t[q] !== gb[r] && ++ex > cap) break; }
        return ex;
      };
      // (tried 12.3: counting the sample's rule-breaks against each group's most common value as well, as the full check
      // in tryLink now does: the same files on 6 tables and 7 edited ones, and 15 to 20 ms more per Save on SBA awards in Firefox)
      var reaches = function (x, b) {
        var st = [x], seen = new Uint8Array(nc);
        while (st.length) { var y = st.pop(); if (y === b) return true; if (seen[y]) continue; seen[y] = 1; var L = link[y]; if (L) { st.push(L.src); if (L.src2 !== undefined) st.push(L.src2); } }
        return false;
      };
      var totalSize = 0; for (i = 0; i < nc; i++) totalSize += enc[i].size;
      var gcount = function (c) { return groupsOf(c).groups; };
      // estimated bytes of a link of column b on a source with kA groups and a rule-break share br
      var estLink = function (b, kA, br) {
        var e = enc[b], kB = groups[b] ? groups[b].groups : sk[b] * (n / ns), tab;
        if (e.kind === KIND_TEXT && e.enc === E_DICT) {
          var np = e.params[3] ? 3 : 2, wb = 0; for (var q = 0; q < np; q++) wb += e.ps[q].b.length;
          tab = wb * Math.min(1, kA / kB) + kA * Math.ceil(Math.log2(kB + 1)) / 8 * 0.8;
        } else tab = e.size * Math.min(1, kA / n) * 1.3;
        var ne = br * n; return tab + ne * (3 + e.size / n * 1.5) + 32;
      };
      var setLinked = function (b, L) {
        link[b] = L; isSrc[L.src] = 1; if (L.src2 !== undefined) isSrc[L.src2] = 1;
      };
      // columns are linked in the order of their estimated saving (priced on the sample), biggest first, so of two columns
      // that could each follow the other, the one that saves more is linked (column order used to decide: e-commerce
      // linked StockCode from Description once odd first rows were allowed, 1.6% bigger than the other way)
      // the price is rough (a link was priced at 20,300 bytes and came out at 4,190): the idle repack also tries a link priced
      // up to 25% over the column's own size (1.2.4: at level 9 the column shrank under that price and an edit test lost its link)
      var slack = opts.pairs === true ? 1.25 : 1;
      var plans = [];
      for (var b = 0; b < nc; b++) {
        if (enc[b].size < 2048) continue;
        var cands = [], ci, slimB = Math.floor(ns * xbOf(b) * 2) + 1;
        for (var ri = 0; ri < roots.length; ri++) {
          var aa = roots[ri]; if (aa === b) continue;
          var bk = breaks(aa, b, slimB); if (bk <= slimB) cands.push([bk, sk[aa] * (n / ns), aa]);
        }
        if (!cands.length) continue;
        // price each candidate from distinct counts and the sample's rule-breaks; check only the best one on every row
        // (fullPricing: trial-encode the best 3, as the size ceiling)
        for (ci = 0; ci < cands.length; ci++) cands[ci].push(estLink(b, cands[ci][1], cands[ci][0] / ns));
        // 1.8.4: a candidate let in only by the 5% cap must also be priced to save a byte per 16 rows (the rule it must meet to be kept)
        if (slimB > slim1) cands = cands.filter(function (c) { return c[0] <= slim1 || enc[b].size * slack - c[3] >= n / 16; });
        if (!cands.length) continue;
        cands.sort(function (x, y) { return x[3] - y[3]; });
        if (!opts.fullPricing && cands[0][3] >= enc[b].size * slack) continue;
        plans.push([enc[b].size - cands[0][3], b, cands]);
      }
      plans.sort(function (x, y) { return y[0] - x[0] || x[1] - y[1]; });
      for (var pi = 0; pi < plans.length; pi++) {
        b = plans[pi][1];
        cands = plans[pi][2].filter(function (c) { return !reaches(c[2], b); });      // a source that reaches b would close a loop
        if (!cands.length || (!opts.fullPricing && cands[0][3] >= enc[b].size * slack)) continue;
        var best = null, tries = opts.fullPricing ? 3 : 1;
        for (ci = 0; ci < cands.length && ci < tries; ci++) {
          var A = cands[ci][2]; if (hiX[A]) continue; var GA = groupsOf(A);
          var r = tryLink(GA.codes, GA.groups, valsOf(b), n, isNum[b], best ? best.sz : enc[b].size, (link[A] || hiS[b]) ? EXC : xbOf(b), opts.fullPricing ? undefined : enc[b].size - Math.max(2048, enc[b].size * 0.1, n / 16));
          if (r) { r.src = A; best = r; }
        }
        // a link must pay for the reads it costs: at least 10% of the column and 2 KB smaller (design 1.10: costs at most
        // 1.2% of the file and drops the links that cost the most read time per byte saved)
        if (best && enc[b].size - best.sz >= Math.max(2048, enc[b].size * 0.1, best.ne > n * EXC ? n / 16 : 0)) { setLinked(b, best); if (best.ne > n * EXC) { hiX[b] = 1; hiS[best.src] = 1; } }
      }
      if (T) T.single = now() - T.t0;
      // two-column links for what is still unlinked: rank sources by rule-breaking rows on the sample, try pairs of the best 6
      // pair links are found only when asked (opts.pairs: true), as in an idle repack: they cost 25-35% of a first Save
      // and the app finds them later while the user is idle (design 1.10); remembered pairs (opts.plan) are always checked
      if (opts.pairs === true) {
        for (b = 0; b < nc; b++) {
          // (tried 11.29: limiting pairs to 1%-20% rule-breaks, the best 3 sources, or columns over 2% of the file
          // cost 1.8% to 4.8% on SBA, so the search stays wide and is priced on the sample instead)
          if (link[b] || enc[b].size < 2048) continue;
          if (T) T.tb = now();
          var rk = [], slimP = slim1;   // 1.8.4: pair links keep 1% (wider pairs cost cricket idle repack time and won no bytes on the test files)
          for (ri = 0; ri < roots.length; ri++) { aa = roots[ri]; if (aa === b || hiX[aa] || reaches(aa, b)) continue; rk.push([breaks(aa, b, ns), aa]); }
          rk.sort(function (x, y) { return x[0] - y[0]; }); rk = rk.slice(0, 6);
          // price every pair of the best 6 on the sample first; check only the best 2 pairs on every row
          var pc = [];
          for (var x1 = 0; x1 < rk.length; x1++) for (var x2 = x1 + 1; x2 < rk.length; x2++) {
            var pb = pairBreaks(sg[rk[x1][1]], sg[rk[x2][1]], sk[rk[x2][1]], sg[b], ns, slimP);
            // skip pairs that are nearly unique on the sample, and pairs whose estimated link is not smaller
            // and pairs whose estimated saving cannot reach the pair rule below (10% of the column, a byte per 16 rows)
            if (pb <= slimP && pairBreaks.groups < ns * 0.5 &&
                (opts.fullPricing || enc[b].size * 1.25 - estLink(b, Math.min(pairBreaks.groups * (n / ns), gcount(rk[x1][1]) * gcount(rk[x2][1])), pb / ns) > (pb > slim1 ? n / 16 : 0))) {   // 1.8.4: pairs let in only by the 5% cap are priced against the byte per 16 rows they must save
              pc.push([pb, rk[x1][1], rk[x2][1]]);
            }
          }
          pc.sort(function (x, y) { return x[0] - y[0]; });
          if (T) { var tq = now(); T.pairSample = (T.pairSample || 0) + (tq - (T.tb || tq)); }
          best = null;
          for (var pi2 = 0; pi2 < pc.length && pi2 < 2; pi2++) {
            var a1 = pc[pi2][1], a2 = pc[pi2][2], P = pairGroups(groupsOf(a1), groupsOf(a2), n);
            if (P.groups >= n * 0.5) continue;
            r = tryLink(P.codes, P.groups, valsOf(b), n, isNum[b], best ? best.sz : enc[b].size, EXC, enc[b].size - Math.max(2048, n / 16, enc[b].size * 0.1));
            if (T) { T.pairTries = (T.pairTries || 0) + 1; if (r) T.pairWins = (T.pairWins || 0) + 1; }
            if (r) { r.src = a1; r.src2 = a2; best = r; }
          }
          if (T) T.pairFull = (T.pairFull || 0) + (now() - tq);
          // a pair link reads two sources: it must save at least 10% of the column and a byte per 16 rows
          if (best && enc[b].size - best.sz >= Math.max(2048, n / 16, enc[b].size * 0.1)) { setLinked(b, best); if (best.ne > n * EXC) { hiX[b] = 1; hiS[best.src] = 1; hiS[best.src2] = 1; } }
        }
      }
    }
    if (T) T.links = now() - T.t0;
    var tplan = !useTemplates(opts) ? [] : P.tplan || templatePlan(cols, names, isNum, n), tmpl = tplan.length ? findTemplates(cols, names, n, enc, link, isSrc, tplan, P.ttries || [], T, fileMajor(opts) === MAJOR3) : [], hasTm = 0;
    for (i = 0; i < nc; i++) if (tmpl[i]) { hasTm = 1; enc[i].headEnc = E_TMPL; }
    if (T) T.templates = now() - T.t0;
    if (opts.plan && typeof opts.plan === 'object') {
      opts.plan.names = names.join('\u0000'); opts.plan.links = [];
      for (i = 0; i < nc; i++) if (link[i]) opts.plan.links.push(link[i].src2 === undefined ? [i, link[i].src] : [i, link[i].src, link[i].src2]);
    }
    // 3) lay out: pieces, 8-byte aligned, then index, head, trailer
    var out = [], off = 0, idx = new Buf(4096), fmaj = fileMajor(opts), ix = idx;
    var est = 0; for (i = 0; i < nc; i++) { est += link[i] ? link[i].sz : tmpl[i] ? tmpl[i].sz : enc[i].size; if (enc[i].meta && !enc[i].meta.distinct && groups[i] && !enc[i].ticks) enc[i].meta.distinct = groups[i].groups; }
    var hb = writeHead(names, enc, link, n, opts.facts === false || fmaj === MAJOR3 ? 0 : Math.floor(est * 0.01), opts.app);   // format 3: word counts live in the facts part (all of them, within the same 1%)
    var partsIn = opts.parts || [], dirEst = 1;
    // (2.0) format 3 at the idle squeeze, HEAD_MIN rows or more: the first HEADN rows are also saved as a small format 3 table (one part),
    // so a first page reads a few KB instead of unsqueezing a 65,536-row page of every column. Switch: globalThis.__NOHEAD.
    // (2.0) format 3, HEAD_MIN rows or more: the first HEADN rows are also saved as a small format 3 table (one part), so a
    // first page reads a few KB instead of unsqueezing a 65,536-row page of every column. Made on a helper during a helper
    // Save (opts._headBytes), here at the idle squeeze and at a one-thread Save (2.0, part 5: no measurable Save cost in 3 browsers,
    // first page 15-62 -> 0.2-1.7 ms). Switch: globalThis.__NOHEAD.
    var hbytes = opts._headBytes;
    if (hbytes === undefined && !opts._inHead) { var hj = headJob(cols, names, n, opts); if (hj) { var q0 = QUICK, f0 = ENC3; try { hbytes = packAt(hj.hd, hj.ho); } finally { QUICK = q0; ENC3 = f0; } } }
    if (hbytes) partsIn = partsIn.concat([{ name: '$head', kind: PART_HEAD, bytes: hbytes }]);
    if (opts.pairs && !opts._inHead) { var sj = sortJob(cols, names, n, opts); if (sj) { var hj2 = headJob(cols, names, n, opts), q1 = QUICK, f1 = ENC3, tb;
      try { tb = packAt(sj.hd, hj2 ? hj2.ho : { facts: false, _inHead: true }); } finally { QUICK = q1; ENC3 = f1; }
      var sb = new Uint8Array(4 + sj.ix.length + tb.length); new DataView(sb.buffer).setUint32(0, sj.ix.length, true); sb.set(sj.ix, 4); sb.set(tb, 4 + sj.ix.length);
      partsIn = partsIn.concat([{ name: '$sort', kind: PART_SORT, bytes: sb }]); } }
    for (i = 0; i < partsIn.length; i++) dirEst += te.encode(partsIn[i].name).length + 24;
    var area = (hb.length + dirEst + headRoom(hb.length) + 7) & ~7;
    out.push(null); off = HEAD_FIXED + area;   // the start head goes here once the parts directory is known
    function put(p) { var pad = (8 - (off & 7)) & 7; if (pad) { out.push(new Uint8Array(pad)); off += pad; } out.push(p.b); var o = off; off += p.b.length; return o; }
    var hasDt = 0;
    var feat = null;   // format 3: the features of the column being written
    function writeEnc(e) {
      if (e.enc === E_DATE) hasDt = 1;
      if (feat && e.enc) feat[e.enc] = 1;
      ix.vu(e.kind); ix.vu(e.enc); ix.vu(e.params ? e.params.length : 0); if (e.params) for (var q = 0; q < e.params.length; q++) ix.vu(e.params[q]);
      ix.vu(e.ps.length); for (var q2 = 0; q2 < e.ps.length; q2++) { var o = put(e.ps[q2]); ix.vu(o); ix.vu(e.ps[q2].b.length); ix.vu(e.ps[q2].raw); if (fmaj === MAJOR3) ix.vu(pieceCheck(e.ps[q2])); }
    }
    idx.vu(n); idx.vu(nc);
    if (fmaj === MAJOR3) { idx.vu(2); idx.vu(0); }   // format 3: the oldest reader the file was written for (2.0)
    for (i = 0; i < nc; i++) {
      var nb = te.encode(names[i]); idx.vu(nb.length); idx.bytes(nb);
      if (fmaj === MAJOR3) { feat = {}; ix = new Buf(256); }
      var L = link[i], TM = tmpl[i];
      if (TM) {
        // a row template: 3, source count and sources, pattern count, own-text rows, then patterns, codes, own text
        ix.vu(3); ix.vu(TM.srcs.length); for (j = 0; j < TM.srcs.length; j++) ix.vu(TM.srcs[j]);
        ix.vu(TM.P); ix.vu(TM.ne); writeEnc(TM.pat); writeEnc(TM.cd); if (TM.ne) writeEnc(TM.ev);
        if (feat) feat[E_TMPL] = 1;
      } else if (L) {
        if (L.src2 !== undefined) { ix.vu(2); ix.vu(L.src); ix.vu(L.src2); } else { ix.vu(1); ix.vu(L.src); }
        ix.vu(L.kA); ix.vu(L.ne); writeEnc(L.t);
        if (L.ne) { writeEnc({ kind: 0, enc: 0, params: [], ps: [L.ei] }); writeEnc(L.ev); }
        if (feat) feat[L.src2 !== undefined ? FEAT_LINK2 : E_LINK] = 1;
      } else { ix.vu(0); writeEnc(enc[i]); }
      if (feat) { if (opts._feature && Object.prototype.hasOwnProperty.call(opts._feature, names[i]) && opts._feature[names[i]]) feat[opts._feature[names[i]]] = 1; putEntry(idx, feat, ix.out()); ix = idx; feat = null; }
    }
    if (fmaj === MAJOR3) { var fp = zpiece(factsBytes(names, enc, n, opts)); idx.vu(put(fp)); idx.vu(fp.b.length); idx.vu(fp.raw); idx.vu(pieceCheck(fp)); idx.vu(0); }   // the facts part, then no stale columns
    // parts: more named tables (each a whole format 2 file inside this one, with its own head), documents (canonical
    // JSON in one zstd piece) and raw files (stored as they are). Their directory is in the start head.
    var dir = [], tflag = 0;
    for (i = 0; i < partsIn.length; i++) { var pt = partsIn[i], pz = pt.kind === PART_DOC || pt.kind === PART_HEAD || pt.kind === PART_SORT ? zpiece(pt.bytes) : { b: pt.bytes, raw: 0 }, po = put(pz); dir.push({ name: pt.name, kind: pt.kind, off: po, len: pz.b.length, raw: pz.raw }); }
    if (dir.length) { var hr = new Rd(hb); hr.vu(); hr.vu(); hr.vu(); var pre = hr.p, hb2 = new Buf(hb.length + dirEst); hb2.bytes(hb.subarray(0, pre)); writeParts(hb2, dir); hb2.bytes(hb.subarray(pre + 1)); hb = hb2.out(); }
    out[0] = startHead(hb, area, 0, fmaj);
    var raw = idx.out(), zi = Z.compress(raw, zlv(raw.length)), useZ = zi.length < raw.length, ib = useZ ? zi : raw;
    var head = new Uint8Array(24), dv = new DataView(head.buffer);
    var pad = (8 - (off & 7)) & 7; if (pad) { out.push(new Uint8Array(pad)); off += pad; }
    out.push(ib); off += ib.length;
    dv.setUint32(0, ib.length, true); dv.setUint32(4, useZ ? raw.length : 0, true); dv.setUint32(8, Z.crc32(ib) >>> 0, true); dv.setUint32(12, tflag, true);
    dv.setUint16(16, fmaj, true); dv.setUint16(18, fmaj === MAJOR3 ? 0 : hasDt ? 2 : hasTm ? 1 : 0, true); dv.setUint32(20, MAGIC, true);   // format 3 has no minor (feature lists instead). Format 2: minor 1: row templates; minor 2 (1.6.0): date-time columns
    out.push(head); off += 24;
    var file = new Uint8Array(off), p2 = 0; for (i = 0; i < out.length; i++) { file.set(out[i], p2); p2 += out[i].length; }
    if (T) { T.total = now() - T.t0; opts.timing.push(T); }
    return file;
  }
  // ---------- format 3 facts part ----------
  // What apps used to work out for themselves, stored once at Save: per column its empty cells, and per page of PAGE rows
  // its empty cells and (numbers) lowest, highest and sum, exact for whole numbers and decimals; plus what the app handed
  // in (columnFacts: decimals shown, date layout, type), which the data alone cannot tell ("10.0" read as the number 10).
  // Layout: vu 1 (version), vu columns; per column: vu kind (0 numbers, 1 text), vu empty cells, vu pages (0: none),
  // vu decimal scale of the sums, then per page vu empty cells and, for numbers, f64 lowest, f64 highest, f64 sum,
  // u8 exact; then vu length and the app's column facts as JSON ({} when none).
  var RANK_MAX = 4096;
  var CF_KEYS = { decimals: 1, dateLayout: 1, type: 1, unit: 1, label: 1 };
  function checkColumnFacts(cf, names) {
    if (cf === undefined || cf === null) return null;
    if (typeof cf !== 'object' || Array.isArray(cf)) throw new TypeError('LFCP: columnFacts must be { column name: { decimals, dateLayout, type, unit, label } }');
    var o = {}, k, q, v;
    for (k in cf) {
      if (names.indexOf(k) < 0) throw new TypeError('LFCP: columnFacts names a column the table does not have: ' + k);
      v = cf[k]; if (!v || typeof v !== 'object') throw new TypeError('LFCP: columnFacts.' + k + ' must be an object');
      o[k] = {};
      for (q in v) {
        if (!CF_KEYS[q]) throw new TypeError('LFCP: columnFacts.' + k + '.' + q + ' is not a known fact (decimals, dateLayout, type, unit, label)');
        if (q === 'decimals' && !(v[q] === (v[q] | 0) && v[q] >= 0 && v[q] <= 20)) throw new TypeError('LFCP: columnFacts.' + k + '.decimals must be a whole number from 0 to 20');
        if (q !== 'decimals' && typeof v[q] !== 'string') throw new TypeError('LFCP: columnFacts.' + k + '.' + q + ' must be text');
        o[k][q] = v[q];
      }
    }
    return o;
  }
  function factsBytes(names, enc, n, opts) {
    var b = new Buf(256 + names.length * 64), i, p, m, pg, f8 = new Float64Array(1), u8 = new Uint8Array(f8.buffer);
    function f64(x) { f8[0] = x; b.bytes(u8); }
    var budget = 0, j; for (i = 0; i < names.length; i++) budget += enc[i].size || 0; budget = opts.facts === false ? 0 : Math.max(256, Math.floor(budget * 0.01));   // label counts and ranks: within 1% of the file (design A5)
    b.vu(1); b.vu(names.length);
    for (i = 0; i < names.length; i++) {
      m = enc[i].meta || {}; pg = m.pages;
      b.vu(m.kind === 0 ? 0 : 1); b.vu(m.nulls || 0); b.vu(pg ? pg.n.length : 0); b.vu(pg && pg.scale ? pg.scale : 0);
      if (pg) for (p = 0; p < pg.n.length; p++) { b.vu(pg.n[p]); if (m.kind === 0) { f64(pg.min[p]); f64(pg.max[p]); f64(pg.sum[p]); b.bytes([pg.exact[p]]); } }
      if (m.kind !== 0) {
        // label columns: every word's count (code order, the empty-cell code last) and, for first-seen lists, sort ranks; within the budget
        var cn = m.type === T_LABEL && m.counts ? m.counts : null, rk = cn && m.ranks ? m.ranks : null, cost = (cn ? cn.length * 3 : 0) + (rk ? rk.length * 2 : 0);
        if (cost > budget) { cn = null; rk = null; } else budget -= cost;
        b.vu(cn ? cn.length : 0); if (cn) for (j = 0; j < cn.length; j++) b.vu(cn[j]);
        b.vu(rk ? rk.length : 0); if (rk) for (j = 0; j < rk.length; j++) b.vu(rk[j]);
      }
    }
    var cf = te.encode(JSON.stringify(checkColumnFacts(opts.columnFacts, names) || {})); b.vu(cf.length); b.bytes(cf);
    // quick-look (since 2.0): per column vu points (0: none) and f64 quantile grid, vu bins and their row counts; within what is left of the budget
    if (opts.summary) budget = Infinity;   // asked for by name: the full grid, whatever its size
    for (i = 0; i < names.length; i++) {
      var ql = (enc[i].meta || {}).quick, qn = ql ? ql.q.length : 0, step = 1;
      while (qn > 17 && qn * 8 + 192 > budget) { qn = (qn >> 1) + 1; step *= 2; }   // a coarser grid (129, 65, 33, 17 points) when the budget is small
      if (!ql || qn * 8 + 192 > budget) { b.vu(0); b.vu(0); continue; }
      budget -= qn * 8 + 192; b.vu(qn); for (j = 0; j < qn; j++) f64(ql.q[j * step]); b.vu(ql.bins.length); for (j = 0; j < ql.bins.length; j++) b.vu(ql.bins[j]);
    }
    var tfb = te.encode(JSON.stringify(opts._table || {})); b.vu(tfb.length); b.bytes(tfb);   // table facts: sortedBy and order, rowIndex, scrambled
    return b.out();
  }
  // facts(file): { rows, columns: { name: { empty, pages: [{ rows, empty, min, max, sum }], sum, sumExact, ...app facts } } }
  // sum is the whole column's sum: exact (a decimal string, BigInt arithmetic) when every page sum is exact, else a double.
  function facts(file, h) {
    h = h || open(file); if (!h.factsRef) return null;
    var fr = h.factsRef, r = new Rd(pieceAt(h.file, fr)), dv, out = {}, i, p;
    if (r.vu() !== 1) throw new Error('LFCP: facts part version not known');
    var nc = r.vu(), cols = [];
    for (i = 0; i < nc; i++) {
      var kind = r.vu(), c = { empty: r.vu() }, np = r.vu(), sc = r.vu(), pages = [], allX = true, big = BigInt(0), dsum = 0;
      for (p = 0; p < np; p++) {
        var pr = Math.min(PAGE, h.rows - p * PAGE), q = { rows: pr, empty: r.vu() };
        if (kind === 0) { dv = new DataView(r.b.buffer, r.b.byteOffset + r.p, 25); q.min = dv.getFloat64(0, true); q.max = dv.getFloat64(8, true); var sm = dv.getFloat64(16, true), ex = r.b[r.p + 24]; r.p += 25;
          if (q.min !== q.min) { q.min = null; q.max = null; }
          q.sum = sc ? sm / Math.pow(10, sc) : sm; if (ex) big += BigInt(sm); else allX = false; dsum += q.sum; }
        pages.push(q);
      }
      if (np) c.pages = pages;
      if (kind !== 0) { var nk = r.vu(), q7; if (nk) { c.counts = new Uint32Array(nk); for (q7 = 0; q7 < nk; q7++) c.counts[q7] = r.vu(); } nk = r.vu(); if (nk) { c.ranks = new Uint32Array(nk); for (q7 = 0; q7 < nk; q7++) c.ranks[q7] = r.vu(); } }
      if (kind === 0 && np) {
        c.min = null; c.max = null; for (p = 0; p < np; p++) if (pages[p].min !== null) { if (c.min === null || pages[p].min < c.min) c.min = pages[p].min; if (c.max === null || pages[p].max > c.max) c.max = pages[p].max; }
        if (allX) { c.sumExact = scaled(big, sc); c.sum = Number(c.sumExact); } else c.sum = dsum;
      }
      cols.push(c);
    }
    var cl = r.vu(), app = cl ? JSON.parse(td.decode(r.b.subarray(r.p, r.p + cl))) : {}; r.p += cl;
    if (r.p < r.b.length) for (i = 0; i < nc; i++) {   // quick-look: quantiles (257 points, lowest to highest) and even bins from min to max
      var nq = r.vu(), qg = null, nb2, bn = null, q8;
      if (nq) { qg = new Float64Array(nq); dv = new DataView(r.b.buffer, r.b.byteOffset + r.p, nq * 8); for (q8 = 0; q8 < nq; q8++) qg[q8] = dv.getFloat64(q8 * 8, true); r.p += nq * 8; }
      nb2 = r.vu(); if (nb2) { bn = new Uint32Array(nb2); for (q8 = 0; q8 < nb2; q8++) bn[q8] = r.vu(); }
      if (qg) cols[i].quantiles = qg; if (bn) cols[i].bins = { lo: cols[i].min, hi: cols[i].max, counts: bn };
    }
    var table = {}; if (r.p < r.b.length) { var tl = r.vu(); if (tl) table = JSON.parse(td.decode(r.b.subarray(r.p, r.p + tl))); r.p += tl; }
    for (i = 0; i < nc && i < h.cols.length; i++) {
      var nm = h.cols[i].name, a = app[nm]; if (a) for (var k in a) cols[i][k] = a[k];
      if (h.stale && h.stale[i]) cols[i] = { stale: true };   // changed by an edit save since the facts were made
      out[nm] = cols[i];
    }
    var res = { rows: h.rows, columns: out }; for (var tk in table) res[tk] = table[tk];
    return res;
  }
  // readOriginal(file): every column in the order the app saved the rows in (a keepOrder or scrambled save), without $row
  function readOriginal(file, h) {
    h = h || open(file); var all = readAll(file, h), F = facts(file, h), n = h.rows, ord = null, k, i;
    if (F && F.rowIndex && all[F.rowIndex]) { ord = all[F.rowIndex]; delete all[F.rowIndex]; }
    else if (F && F.scrambled) ord = scrambleOrder(n, F.scrambled.seed);
    else if (F && F.sortedBy) throw new Error('LFCP: this file was saved sorted without keepOrder; its original order was not kept');
    if (!ord) return all;
    var out = {}; for (k in all) { var c = all[k], o = ArrayBuffer.isView(c) ? new c.constructor(n) : new Array(n); for (i = 0; i < n; i++) o[ord[i]] = c[i]; ownSet(out, k, o); }
    return out;
  }
  // labels(file, name): a word-list column's words, each word's count and sort rank, read from the facts part and the
  // word list alone (the column's codes are not decoded): { words, counts, ranks, empty }. words[code]; counts[code];
  // ranks[code] = place in sorted order. null when the column has no word list or its counts did not fit the budget.
  function labels(file, name, h) {
    h = h || open(file); var ci = h.byName[name], c = h.cols[ci]; if (ci === undefined) throw new Error('LFCP: no column ' + name);
    if (c.missing) throw cantRead(c);
    if (c.link || c.e.enc !== E_DICT) return null;
    var F = facts(file, h), fc = F && F.columns[name]; if (!fc || !fc.counts || fc.stale) return null;
    var e = c.e, k = e.params[0], srt = e.params[3], nr = srt ? 3 : 2, ps = [], i, rf;
    for (i = 0; i < nr; i++) { rf = e.refs[i]; ps.push(pieceAt(h.file, rf)); }
    var words = srt ? unFront(ps[0], ps[1], ps[2], k, new Array(k)) : unStr(ps[0], ps[1], k, new Array(k), 0), ranks = fc.ranks;
    if (srt) { ranks = new Uint32Array(k); for (i = 0; i < k; i++) ranks[i] = i; }
    return { words: words, counts: fc.counts.subarray(0, k), empty: fc.empty, ranks: ranks || null };
  }
  function scaled(big, sc) {   // a BigInt count of 10^-sc units as decimal text
    if (!sc) return big.toString();
    var neg = big < BigInt(0), t = (neg ? -big : big).toString(); while (t.length <= sc) t = '0' + t;
    return (neg ? '-' : '') + t.slice(0, t.length - sc) + '.' + t.slice(t.length - sc);
  }
  // format 3 column entry: feature count, feature ids (ascending), entry length, then the entry as format 2 writes it
  function putEntry(idx, feat, body) {
    var ids = Object.keys(feat).map(Number).sort(function (a, b) { return a - b; }), q;
    idx.vu(ids.length); for (q = 0; q < ids.length; q++) idx.vu(ids[q]);
    idx.vu(body.length); idx.bytes(body);
  }
  function srcUsed(link, b) { for (var i = 0; i < link.length; i++) if (link[i] && link[i].src === b) return true; return false; }

  // ---------- reader ----------
  function open(file) {
    var n = file.length; if (n < 24) throw new Error('LFCP: file too short');
    var dv = new DataView(file.buffer, file.byteOffset, n);
    if (dv.getUint32(n - 4, true) !== MAGIC) throw new Error('LFCP: not an LFCP file');
    var major = dv.getUint16(n - 8, true);
    if (!isMajor(major)) throw new Error(major > MAJOR3 ? 'LFCP: this file is format ' + major + '; update lfc-pack to read it' : 'LFCP: not a format 2 or 3 file');
    if (major === MAJOR && dv.getUint16(n - 6, true) > MINOR) throw new Error('LFCP: this file uses format 2.' + dv.getUint16(n - 6, true) + ' features; update lfc-pack to read it');
    var ilen = dv.getUint32(n - 24, true), iraw = dv.getUint32(n - 20, true), crc = dv.getUint32(n - 16, true);
    var ib = file.subarray(n - 24 - ilen, n - 24);
    if ((Z.crc32(ib) >>> 0) !== crc) throw new Error('LFCP: index check failed (damaged file)');
    var r = new Rd(iraw ? Z.decompress(ib, iraw) : ib);
    function readEnc() {
      var e = { kind: r.vu(), enc: r.vu(), params: [], refs: [] }, np = r.vu(), q;
      for (q = 0; q < np; q++) e.params.push(r.vu());
      var nps = r.vu(); for (q = 0; q < nps; q++) e.refs.push(major === MAJOR3 ? [r.vu(), r.vu(), r.vu(), r.vck() | 0] : [r.vu(), r.vu(), r.vu()]);
      return e;
    }
    var rows = r.vu(), nc = r.vu(), cols = [], byName = Object.create(null), i, tflags = dv.getUint32(n - 12, true), oldest = major === MAJOR3 ? [r.vu(), r.vu()] : [1, 0], skipped = [];
    for (i = 0; i < nc; i++) {
      var name = r.str(), feats = null, endAt = 0;
      if (major === MAJOR3) {
        feats = []; var nf = r.vu(), q4; for (q4 = 0; q4 < nf; q4++) feats.push(r.vu());
        var elen = r.vu(); endAt = r.p + elen;
        var miss = feats.filter(function (f) { return !KNOWN_FEAT[f]; });
        if (miss.length) {   // a newer feature: skip the column's entry, name it, read the rest
          r.p = endAt; var cu = { name: name, link: 0, kind: -1, features: feats, missing: miss, e: null };
          cols.push(cu); byName[name] = i; skipped.push(name); continue;
        }
      }
      var c = { name: name, link: r.vu() }; if (feats) c.features = feats;
      if (c.link === 3) {
        c.srcs = []; var nsr = r.vu(); for (var q3 = 0; q3 < nsr; q3++) c.srcs.push(r.vu());
        c.P = r.vu(); c.ne = r.vu(); c.pat = readEnc(); c.cd = readEnc(); if (c.ne) c.ev = readEnc();
        c.t = c.pat; c.ei = c.cd; c.kind = KIND_TEXT;   // t / ei / ev: the piece lists other code walks (sizes, dead bytes)
      } else if (c.link) { c.src = r.vu(); if (c.link === 2) c.src2 = r.vu(); c.kA = r.vu(); c.ne = r.vu(); c.t = readEnc(); if (c.ne) { c.ei = readEnc(); c.ev = readEnc(); } c.kind = c.t.kind; }
      else { c.e = readEnc(); c.kind = c.e.kind; }
      // tail flag 4 (edit saves): each column then lists its patched rows (positions piece + values) after its encoding
      if (tflags & 4) { c.np = r.vu(); if (c.np) { c.pp = readEnc(); c.pv = readEnc(); } }
      if (feats && r.p !== endAt) throw new Error('LFCP: column entry length does not match (damaged file)');
      cols.push(c); byName[name] = i;
    }
    var factsRef = null, stale = null;
    if (major === MAJOR3) { factsRef = [r.vu(), r.vu(), r.vu(), r.vck() | 0]; var ns = r.vu(); if (ns) { stale = {}; for (var q6 = 0; q6 < ns; q6++) stale[r.vu()] = 1; } if (!factsRef[1]) factsRef = null; }
    // end section (tail flag 2, written by edit saves): dead bytes, then the newest head body
    // tail flag 2 (edit saves): bytes left dead by re-packed columns
    var dead = (tflags & 2) ? r.vu() : 0;
    // (2.0) tail flag 8 (edit saves with inserted or deleted rows): the rows as read (order of stored rows, as runs) and
    // the added rows (a small table of their own, after the stored rows); index rows = stored rows, the file's rows = order's length
    var rmap = null;
    if (tflags & 8) { rmap = { base: rows, n: r.vu(), ord: [r.vu(), r.vu(), r.vu(), r.vck() | 0], xt: [r.vu(), r.vu(), r.vu()] }; rows = rmap.n; }
    // the start head: its area (data starts after it) and the parts directory, which sits before the column facts
    var parts = [], headArea = 0;
    if (n >= HEAD_FIXED && dv.getUint32(0, true) === HEAD_MAGIC) {
      var hl3 = dv.getUint32(8, true); headArea = HEAD_FIXED + dv.getUint32(16, true);
      var hr2 = new Rd(file.subarray(HEAD_FIXED, HEAD_FIXED + hl3)); if (hr2.vu() >= 2) { hr2.vu(); hr2.vu(); parts = readParts(hr2); }
    }
    var isSrc = new Uint8Array(nc); for (i = 0; i < nc; i++) if (cols[i].link === 3) cols[i].srcs.forEach(function (x) { isSrc[x] = 1; }); else if (cols[i].link) { isSrc[cols[i].src] = 1; if (cols[i].src2 !== undefined) isSrc[cols[i].src2] = 1; }
    // a column built on a skipped column cannot be read either
    for (var pass = 0, more = skipped.length > 0; more && pass < nc; pass++) {
      more = false;
      for (i = 0; i < nc; i++) { var cc = cols[i]; if (cc.missing) continue; var srcs = cc.link === 3 ? cc.srcs : cc.link ? [cc.src].concat(cc.src2 !== undefined ? [cc.src2] : []) : [];
        for (var q5 = 0; q5 < srcs.length; q5++) if (cols[srcs[q5]].missing) { cc.missing = cols[srcs[q5]].missing; cc.via = cols[srcs[q5]].name; skipped.push(cc.name); more = true; break; } }
    }
    return { file: file, major: major, oldestReader: oldest[0] + '.' + oldest[1], rows: rows, cols: cols, byName: byName, isSrc: isSrc, dead: dead, parts: parts, headArea: headArea, indexStart: n - 24 - ilen, flags: tflags, skipped: skipped, factsRef: factsRef, stale: stale, rmap: rmap };
  }
  // read arena: pieces decompress into one reused buffer (8-byte steps), so a read makes no garbage for them. Decoders
  // copy out of pieces, so the arena is reset at the start of each read() / readAll().
  var AR = { buf: null, at: 0, on: true };
  function arenaStart(h) {
    h._rd = 1;   // a whole read has started: preSplit's helpers (not yet posted) are not needed
    if (!AR.on || !Z.decompressInto) return;
    if (!h.rawTotal) { var t = 0; h.cols.forEach(function (c) { (c.link ? [c.t, c.ei, c.ev] : [c.e]).forEach(function (x) { if (x) x.refs.forEach(function (rf) { t += ((rf[2] || 0) + 7) & ~7; }); }); }); h.rawTotal = t; }
    if (!AR.buf || AR.buf.byteLength < h.rawTotal) AR.buf = new ArrayBuffer(Math.ceil(h.rawTotal * 1.25 / 65536) * 65536);
    AR.at = 0;
  }
  function inflate(b, raw) {
    if (AR.buf && AR.at + raw <= AR.buf.byteLength) { var o = new Uint8Array(AR.buf, AR.at, raw); AR.at = (AR.at + raw + 7) & ~7; return Z.decompressInto(b, raw, o); }
    return Z.decompress(b, raw);
  }
  // (2.0) the frames of a squeezed piece: [start, length, size] each, or null when a frame does not give its size
  function zframes(b) {
    var out = [], o = 0, n = b.length;
    while (o < n) {
      if (o + 6 > n || b[o] !== 0x28 || b[o + 1] !== 0xB5 || b[o + 2] !== 0x2F || b[o + 3] !== 0xFD) return null;
      var d = b[o + 4], fcs = d >> 6, ss = (d >> 5) & 1, ck = (d >> 2) & 1, did = [0, 1, 2, 4][d & 3], fl = [ss, 2, 4, 8][fcs], q = o + 5 + (ss ? 0 : 1) + did, sz = 0, k;
      if (!fl) return null;
      for (k = fl - 1; k >= 0; k--) sz = sz * 256 + b[q + k];
      if (fl === 2) sz += 256;
      q += fl;
      for (;;) { if (q + 3 > n) return null; var bh = b[q] | (b[q + 1] << 8) | (b[q + 2] << 16), last = bh & 1, ty = (bh >> 1) & 3; q += 3 + (ty === 1 ? 1 : bh >>> 3); if (last) break; }
      if (ck) q += 4;
      if (q > n) return null;
      out.push([o, q - o, sz]); o = q;
    }
    return out;
  }
  // (2.0) bytes [from, to) of a piece squeezed as several frames, unsqueezing only the frames that hold them: { b, at } where b
  // starts at byte at of the piece; null for a one-frame piece (read it whole as before). Frame lists are kept per opened file.
  function framesFor(h, rf, from, to) {
    if (!rf[2] || rf[2] <= SPLIT_MIN) return null;
    var fl = h._fr || (h._fr = {}), fr = fl[rf[0]];
    if (fr === undefined) { var b0 = h.file.subarray(rf[0], rf[0] + rf[1]), z = zframes(b0), t = 0, j; if (z && z.length > 1) { for (j = 0; j < z.length; j++) { z[j].push(t); t += z[j][2]; } if (t !== rf[2]) z = null; } else z = null; fr = fl[rf[0]] = z; }
    if (!fr) return null;
    var i0 = 0, i1, k, at, tot = 0, o;
    while (i0 < fr.length - 1 && fr[i0][3] + fr[i0][2] <= from) i0++;
    for (i1 = i0; i1 < fr.length - 1 && fr[i1][3] + fr[i1][2] < to; i1++);
    at = fr[i0][3]; for (k = i0; k <= i1; k++) tot += fr[k][2];
    var out = new Uint8Array(tot); o = 0;
    for (k = i0; k <= i1; k++) { var f = fr[k], src = h.file.subarray(rf[0] + f[0], rf[0] + f[0] + f[1]); if (Z.decompressInto) Z.decompressInto(src, f[2], out.subarray(o, o + f[2])); else out.set(Z.decompress(src, f[2]), o); o += f[2]; }
    return { b: out, at: at };
  }
  // (2.0) at open, with helpers already running (after a Save or warm()): pieces squeezed as several frames (long text at the
  // idle repack) are unsqueezed on the helpers, all of it after open() has returned, and kept for the first read that comes
  // after they answered (repacked Wikipedia read 60 ms after open: 78-125 -> 19-56 ms in 3 browsers; a read right after open
  // unsqueezes on its own as before). open() itself does not wait: waiting cut open + read all by only 9-23% and made a
  // facts-only open 39-47 ms slower. globalThis.__NOPRE turns it off (timing pages).
  function preSplit(h) {
    var pl = POOL;
    if (!pl || !pl.ready() || root.__NOPRE) return;
    later().then(function () { if (h._rd) return; h.cols.forEach(function (c) { if (c.e && !c.link) c.e.refs.forEach(function (rf) {
      if (!rf[2] || rf[2] <= SPLIT_MIN) return;
      var b = h.file.subarray(rf[0], rf[0] + rf[1]), fr = zframes(b), t = 0, j, at = [], ps = [], out;
      if (!fr || fr.length < 2) return;
      for (j = 0; j < fr.length; j++) { at.push(t); t += fr[j][2]; }
      if (t !== rf[2]) return;
      out = new Uint8Array(t);
      for (j = 0; j < fr.length; j++) (function (f, o) { ps.push(pl.run({ zd: b.slice(f[0], f[0] + f[1]), n: f[2] }, false, 5).then(function (r) { if (!r || r.zd.length !== f[2]) throw 0; out.set(r.zd, o); })); })(fr[j], at[j]);
      Promise.all(ps).then(function () { (h.pre || (h.pre = {}))[rf[0]] = out; }, function () {});
    }); }); });
  }
  function load(h, e) {
    var ps = new Array(e.refs.length), i, rf;
    for (i = 0; i < e.refs.length; i++) { rf = e.refs[i]; var pr = h.pre && h.pre[rf[0]]; if (pr) delete h.pre[rf[0]];   // helper bytes serve one read, then are let go
      ps[i] = rf[2] && pr ? pr : pieceAt(h.file, rf, inflate); }
    return { kind: e.kind, enc: e.enc, params: e.params, ps: ps };
  }
  // (2.0) a date-time column's numbers for some rows only, when they are stored page by page (memory-compression pages): only the
  // pages holding them are unsqueezed (a first page of 60 rows read the whole column before: taxi 4.8 ms a column in Chromium).
  // at: sorted row numbers, or null for rows start..end-1. null back when the column is not stored that way.
  function datePart(h, e, at, start, end) {
    var n = h.rows, m = at ? at.length : end - start, out = new Float64Array(m), i = 0, pg, s0, c0, rf, b, src;
    if (e.params[1] !== E_MC) return null;
    if (!AT_TMP) AT_TMP = new Float64Array(PAGE);
    while (i < m) {
      var r = at ? at[i] : start + i; pg = Math.floor(r / PAGE); s0 = pg * PAGE; c0 = Math.min(n, s0 + PAGE) - s0; rf = e.refs[pg]; b = h.file.subarray(rf[0], rf[0] + rf[1]);
      src = AT_TMP.subarray(0, c0); M.unpack(rf[2] ? Z.decompress(b, rf[2]) : b, { into: src });
      if (at) { for (; i < m && at[i] < s0 + c0; i++) out[i] = src[at[i] - s0]; }
      else { var z = Math.min(end, s0 + c0); out.set(src.subarray(r - s0, z - s0), i); i += z - r; }
    }
    return out;
  }
  // small loops in their own functions: engines optimize them on their own (inside readCol they ran 3-10x slower in WebKitGTK)
  function byFirstSeen(codes, n, K, tab, byCode) {
    var seen = new Uint8Array(K), m = 0, i, cd;
    for (i = 0; i < n && m < K; i++) { cd = codes[i]; if (!seen[cd]) { seen[cd] = 1; byCode[cd] = tab[m++]; } }
  }
  // one copy per code width, so each loop sees one array type (a loop shared by Uint8/16/32 codes ran slower in Firefox)
  function fillWords1(out, s, words, arr, cnt) { for (var i = 0; i < cnt; i++) out[s + i] = words[arr[i]]; }
  function fillWords2(out, s, words, arr, cnt) { for (var i = 0; i < cnt; i++) out[s + i] = words[arr[i]]; }
  function fillWords4(out, s, words, arr, cnt) { for (var i = 0; i < cnt; i++) out[s + i] = words[arr[i]]; }
  function gatherF(by, codes, n) { var out = new Float64Array(n); for (var i = 0; i < n; i++) out[i] = by[codes[i]]; return out; }
  function gatherA(by, codes, n) { var out = denseArray(n); for (var i = 0; i < n; i++) out[i] = by[codes[i]]; return out; }
  function decEnc(h, e, n, wantCodes) { var c = load(h, e); return c.kind === KIND_NUM ? decNum(c, n) : decText(c, n, wantCodes); }
  // groups of a column, as the writer computed them (codes for word-list text, first-appearance ids otherwise)
  function groupsFor(h, ci, memo) {
    var c = h.cols[ci];
    if (memo['g' + ci]) return memo['g' + ci];
    return (memo['g' + ci] = groupsOfCol(h, ci, memo));
  }
  function groupsOfCol(h, ci, memo) {
    var c = h.cols[ci], n = h.rows, i;
    if (!c.link && c.e.enc === E_DICT) { var v = memo['c' + ci] || decCodes(load(h, c.e), n); return firstSeen(v.codes, v.groups); }
    if (c.link && c.link < 3) {
      // a linked column's groups come from its source's groups through the lookup table: work on small integers,
      // and look values up only for the table (kA entries) and the exceptions
      var P = linkParts(h, ci, memo), m = new Map(), tab = P.tab, kA = tab.length, tid = new Uint32Array(kA), next = 0, key, x, id;
      var kf = c.kind === KIND_NUM ? function (v) { return v !== v ? 'nan' : v === 0 ? 0 : v; } : function (v) { return v === null || v === undefined ? NUL_KEY : v; };
      for (i = 0; i < kA; i++) { key = kf(tab[i]); id = m.get(key); if (id === undefined) { id = next++; m.set(key, id); } tid[i] = id; }
      var codes = P.codes, ids = new Uint32Array(n);
      for (i = 0; i < n; i++) ids[i] = tid[codes[i]];
      for (i = 0; i < P.ne; i++) { key = kf(P.ev[i]); id = m.get(key); if (id === undefined) { id = next++; m.set(key, id); } ids[P.pos[i]] = id; }
      return firstSeen(ids, next);
    }
    var vals = readCol(h, ci, memo); if (memo['b' + ci]) vals = memo['b' + ci];
    if (c.kind === KIND_NUM) return numGroups(vals, n);
    return textGroups(vals, n);
  }
  var NUL_KEY = {};
  function linkParts(h, ci, memo) {
    if (memo['L' + ci]) return memo['L' + ci];
    var c = h.cols[ci], n = h.rows, i;
    var G = c.link === 2 ? pairGroups(groupsFor(h, c.src, memo), groupsFor(h, c.src2, memo), n) : groupsFor(h, c.src, memo);
    var P = { codes: G.codes, tab: decEnc(h, c.t, c.kA, null), ne: c.ne, pos: null, ev: null };
    if (c.ne) {
      var d = unvarints(load(h, c.ei).ps[0], c.ne, new Float64Array(c.ne)), pos = new Uint32Array(c.ne), p = 0;
      for (i = 0; i < c.ne; i++) { p += d[i]; pos[i] = p; }
      P.pos = pos; P.ev = decEnc(h, c.ev, c.ne, null);
    }
    return (memo['L' + ci] = P);
  }
  function readCol(h, ci, memo) {
    memo = memo || {};
    if (memo[ci]) return memo[ci];
    var c = h.cols[ci], n = h.rows, out, i;
    if (c.link === 1 && !h.isSrc[ci] && !h.cols[c.src].link && h.cols[c.src].e.enc === E_DICT) {
      // fast path: a single link on a word-list column. Map each source code to its table entry once (the first-seen
      // order is found by scanning codes only until every code has been seen), then gather straight from the codes.
      var sc = memo['c' + c.src] || (memo['c' + c.src] = decCodes(load(h, h.cols[c.src].e), n)), K = sc.groups, codes = sc.codes;
      var tab = decEnc(h, c.t, c.kA, null), byCode = c.kind === KIND_NUM ? new Float64Array(K) : new Array(K);
      byFirstSeen(codes, n, K, tab, byCode);
      if (c.kind === KIND_NUM) out = gatherF(byCode, codes, n); else out = gatherA(byCode, codes, n);
      if (c.ne) {
        var d = unvarints(load(h, c.ei).ps[0], c.ne, new Float64Array(c.ne)), ev = decEnc(h, c.ev, c.ne, null), pp = 0;
        for (i = 0; i < c.ne; i++) { pp += d[i]; out[pp] = ev[i]; }
      }
    } else if (c.link === 3) { out = readTemplate(h, c, c.srcs.map(function (x) { readCol(h, x, memo); return memo['b' + x] || memo[x]; }), n);
    } else if (!c.link) { var hold = c.e.enc === E_DICT && h.isSrc[ci] ? (memo['c' + ci] = {}) : null; out = decEnc(h, c.e, n, hold); }
    else {
      var P = linkParts(h, ci, memo), tab = P.tab, codes = P.codes;
      out = c.kind === KIND_NUM ? gatherF(tab, codes, n) : gatherA(tab, codes, n);
      for (i = 0; i < P.ne; i++) out[P.pos[i]] = P.ev[i];
    }
    if (c.np) { memo['b' + ci] = out; out = withPatches(h, ci, out); }   // links read through the unpatched values
    memo[ci] = out; return out;
  }
  // a templated column's first m rows from its sources' values: patterns parsed once, then one pass over the codes
  function patternsOf(ps, P) {
    var vb = ps[0], lb = ps[1], q = 0, lp = 0, out = new Array(P), j, k;
    function vu() { var x = 0, m = 1, b; do { b = vb[q++]; x += (b & 127) * m; m *= 128; } while (b & 128); return x; }
    for (j = 0; j < P; j++) {
      var np = vu(), parts = new Array(np);
      for (k = 0; k < np; k++) { var x = vu(); if (x & 1) parts[k] = (x - 1) / 2; else { parts[k] = td.decode(lb.subarray(lp, lp + x / 2)); lp += x / 2; } }
      out[j] = parts;
    }
    return out;
  }
  function readTemplate(h, c, S, m) {
    var P = c.P, pats = patternsOf(load(h, c.pat).ps, P), cd = load(h, c.cd), w = cd.params[0], ev = c.ne ? decEnc(h, c.ev, c.ne, null) : null;
    var out = denseArray(m), q = 0, s, i, pg = 0;
    var a0 = new Array(P), sl = new Int32Array(P), b0 = new Array(P), kind = new Uint8Array(P), j;
    for (j = 0; j < P; j++) { var p = pats[j]; if (p.length === 3) { a0[j] = p[0]; sl[j] = p[1]; b0[j] = p[2]; kind[j] = p[0] === '' && p[2] === '' ? 1 : 2; } }
    for (s = 0; s < m; s += PAGE, pg++) {
      var cnt = Math.min(h.rows, s + PAGE) - s, arr = codeView(cd.ps[pg], w, cnt), e = Math.min(m, s + cnt);
      for (i = s; i < e; i++) {
        var x = arr[i - s];
        if (x < P) {
          var kd = kind[x];
          if (kd === 1) out[i] = S[sl[x]][i];
          else if (kd === 2) out[i] = a0[x] + S[sl[x]][i] + b0[x];
          else { var pp = pats[x], str = pp[0]; for (j = 1; j < pp.length; j += 2) str += S[pp[j]][i] + pp[j + 1]; out[i] = str; }
        } else if (x === P) out[i] = ev[q++];
        else out[i] = null;
      }
    }
    return out;
  }
  // sortKeys(file, name): integer sort keys for a word-list column, so an app sorts rows by small integers instead of
  // comparing strings. { keys: Uint32Array (one per row; nulls sort last), k }. When the words are stored in sort order
  // (head flag wordsSorted) the keys are the stored codes themselves; otherwise only the k distinct words are sorted.
  // Byte order (the same as JavaScript's < on strings outside surrogate pairs). null when the column is not a word list.
  function sortKeys(file, name, h) {
    h = h || open(file); var ci = h.byName[name], c = h.cols[ci];
    if (c && c.missing) throw cantRead(c);
    if (ci === undefined) throw new Error('LFCP: no column ' + name);
    if (c.link || c.np || c.e.enc !== E_DICT) return null;
    var e = load(h, c.e), k = e.params[0], v = decCodes(e, h.rows), codes = v.codes, i;
    if (e.params[3]) return { keys: codes, k: k };
    var words = unStr(e.ps[0], e.ps[1], k, new Array(k), 0), ord = new Uint32Array(k), rank = new Uint32Array(k + 1);
    for (i = 0; i < k; i++) ord[i] = i;
    ord.sort(function (a, b) { return words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : 0; });
    for (i = 0; i < k; i++) rank[ord[i]] = i; rank[k] = k;
    for (i = 0; i < codes.length; i++) codes[i] = rank[codes[i]];
    return { keys: codes, k: k };
  }
  // readRows(file, name, start, end): rows start..end-1 of one column, unpacking only the pages that hold them (the
  // first screen of a big table needs one page per column). Columns read through links, and pages that cannot be cut
  // (delta numbers, columns with a null map) fall back to the whole column.
  // (2.0) the first-rows part of an opened file: { b, h } or null (cached on the opened file)
  function headPart(h) {
    if (h._hd !== undefined) return h._hd;
    h._hd = null;
    if (!h.parts || h.rows < HEAD_MIN) return null;
    for (var i = 0; i < h.parts.length; i++) { var p = h.parts[i]; if (p.kind === PART_HEAD) { var b = h.file.subarray(p.off, p.off + p.len); if (p.raw) b = Z.decompress(b, p.raw); var hh = open(b); if (hh.rows === HEADN) h._hd = { b: b, h: hh }; break; } }
    return h._hd;
  }
  // (2.0) the sorted-first-page part of an opened file: { ix, b, h } or null (cached on the opened file)
  function sortPart(h) {
    if (h._sp !== undefined) return h._sp;
    h._sp = null; if (!h.parts) return null;
    for (var i = 0; i < h.parts.length; i++) { var p = h.parts[i]; if (p.kind === PART_SORT) { var b = h.file.subarray(p.off, p.off + p.len); if (p.raw) b = Z.decompress(b, p.raw);
      var L = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true), ix = JSON.parse(td.decode(b.subarray(4, 4 + L))), tb = b.slice(4 + L); h._sp = { ix: ix, b: tb, h: open(tb) }; break; } }
    return h._sp;
  }
  // (2.0) sortedRows(file, name, down, start, end, names): rows start..end-1 of the table sorted by column name (up, or down when
  // down is true; empty values last, equal values in row order), as { rows: row numbers, cols: { name: values } } for the columns in
  // names (all when not given). Read from the sorted-first-page part when end <= SORTN; null when the file has no such part.
  function sortedRows(file, name, down, start, end, names, h) {
    h = h || open(file); var sp = sortPart(h); start = Math.max(0, start | 0); end = end === undefined ? SORTN : end | 0;
    if (!sp || end > SORTN || !sp.ix.c[name]) return null;
    var pos = sp.ix.c[name][down ? 1 : 0].slice(start, end), m = pos.length, ord = pos.map(function (p, i) { return i; }), i, k;
    ord.sort(function (x, y) { return pos[x] - pos[y]; }); var at = new Int32Array(m); for (i = 0; i < m; i++) at[i] = pos[ord[i]];
    var out = { rows: new Int32Array(m), cols: {} }; for (i = 0; i < m; i++) out.rows[i] = sp.ix.r[pos[i]];
    names = names || h.cols.map(function (c) { return c.name; });
    for (k = 0; k < names.length; k++) { var v = m ? readRowsAt(sp.b, names[k], at, sp.h) : [], o = ArrayBuffer.isView(v) ? new v.constructor(m) : new Array(m); for (i = 0; i < m; i++) o[ord[i]] = v[i]; out.cols[names[k]] = o; }
    return out;
  }
  function readRows(file, name, start, end, h) {
    h = h || open(file); var ci = h.byName[name], c = h.cols[ci], n = h.rows, i, out;
    if (c && c.missing) throw cantRead(c);
    if (end !== undefined && (end | 0) <= HEADN && (end | 0) > (start | 0) && ci !== undefined) { var hp = headPart(h); if (hp && hp.h.byName[name] !== undefined) return readRows(hp.b, name, start, end, hp.h); }
    if (h.rmap && ci !== undefined) { var mcol = mappedCol(h, ci); start = Math.max(0, start | 0); end = Math.min(n, end === undefined ? n : end | 0); return mcol.slice(start, Math.max(start, end)); }
    if (ci === undefined) throw new Error('LFCP: no column ' + name);
    start = Math.max(0, start | 0); end = Math.min(n, end === undefined ? n : end | 0); if (end < start) end = start;
    if (h._full && c.link) { var fl = h._full[name] || (h._full[name] = read(file, name, h)); return fl.slice(start, end); }   // a box read: a link or template column is made once, not once per page group
    var e = c.e, piece = function (j) { return pieceAt(h.file, e.refs[j]); };
    var p0 = Math.floor(start / PAGE), p1 = Math.floor(Math.max(start, end - 1) / PAGE), m = end - start, pg, s, a, b2;
    if (!c.link && e.enc === E_MC) {
      out = new Float64Array(m);
      for (pg = p0; pg <= p1 && m; pg++) { s = pg * PAGE; var cnt = Math.min(n, s + PAGE) - s, tmp = new Float64Array(cnt); M.unpack(piece(pg), { into: tmp }); a = Math.max(start, s); b2 = Math.min(end, s + cnt); out.set(tmp.subarray(a - s, b2 - s), a - start); }
    } else if (!c.link && e.enc === E_DICT) {
      var k = e.params[0], w = e.params[2], srt = e.params[3], first = srt ? 3 : 2, words;
      if (srt && m * 2 < k) words = frontSome(piece(0), piece(1), piece(2), k, codesIn(piece, first, w, n, start, end, k));   // (2.0) only the words the rows use
      else if (srt && k > FRONT_BLOCK * 4) words = someWords(piece(0), piece(1), piece(2), k, codesIn(piece, first, w, n, start, end));
      else words = srt ? unFront(piece(0), piece(1), piece(2), k, new Array(k + 1)) : unStr(piece(0), piece(1), k, new Array(k + 1), 0);
      words[k] = null; out = denseArray(m);
      for (pg = p0; pg <= p1 && m; pg++) { s = pg * PAGE; var cnt2 = Math.min(n, s + PAGE) - s, arr = codeView(piece(first + pg), w, cnt2); a = Math.max(start, s); b2 = Math.min(end, s + cnt2); for (i = a; i < b2; i++) out[i - start] = words[arr[i - s]]; }
    } else if (!c.link && e.enc === E_F64 && !e.params[0]) {
      out = new Float64Array(m);
      for (pg = p0; pg <= p1 && m; pg++) { s = pg * PAGE; var pb = piece(pg), cnt3 = Math.min(n, s + PAGE) - s, f8 = new Float64Array(pb.buffer.slice(pb.byteOffset, pb.byteOffset + cnt3 * 8)); a = Math.max(start, s); b2 = Math.min(end, s + cnt3); out.set(f8.subarray(a - s, b2 - s), a - start); }
    } else if (!c.link && e.enc === E_TEXT && !e.params[0]) {
      out = denseArray(m);
      for (pg = p0; pg <= p1 && m; pg++) {
        // only the wanted strings: their byte range from the lengths, then one decode
        s = pg * PAGE; var cnt4 = Math.min(n, s + PAGE) - s, lens = unvarints(piece(2 * pg), cnt4, new Float64Array(cnt4));
        a = Math.max(start, s); b2 = Math.min(end, s + cnt4); var from = 0; for (i = s; i < a; i++) from += lens[i - s];
        var to = from; for (i = a; i < b2; i++) to += lens[i - s];
        var fb = framesFor(h, e.refs[2 * pg + 1], from, to), bb = fb ? fb.b : piece(2 * pg + 1), o4 = fb ? fb.at : 0;   // (2.0) a piece squeezed as several frames: only the frames that hold the wanted bytes
        strsFrom(bb.subarray(from - o4, to - o4), lens.subarray(a - s, b2 - s), b2 - a, out, a - start);
      }
    } else if (!c.link && e.enc === E_DATE) {
      // (2.0) only the wanted rows made into text: the date numbers decoded (kept for the rest of a box read), then the texts of start..end-1
      var DP = e.params, mk = h._full ? '#' + name : null, sub = !(mk && h._full[mk]) && end - start < n ? datePart(h, e, null, start, end) : null;
      if (!sub) { var ld = load(h, e), nums = mk && h._full[mk] || decNum({ enc: DP[1], ps: ld.ps, params: DP.slice(2) }, n); if (mk) h._full[mk] = nums; sub = nums.slice(start, end); }
      var kk = 0; for (i = 0; i < m; i++) if (sub[i] === sub[i]) kk++;
      if (kk === m) out = dateCol(sub, m, DP[0]);
      else { var vv = new Float64Array(kk), tt; for (i = 0, kk = 0; i < m; i++) if (sub[i] === sub[i]) vv[kk++] = sub[i]; tt = dateCol(vv, kk, DP[0]); out = denseArray(m); for (i = 0, kk = 0; i < m; i++) out[i] = sub[i] === sub[i] ? tt[kk++] : null; }
    } else if (c.link === 3) {
      var tv = readTemplate(h, c, c.srcs.map(function (x) { return readRowsBase(h, x, end); }), end); out = tv.slice(start, end);
    } else if (c.link) {
      // first-seen group ids of rows before `end` depend only on those rows, so a link needs its sources' first `end`
      // rows (through readRows again, unpatched), not whole columns
      var key = function (v) { return v === null || v === undefined || v !== v ? NUL_KEY : v === 0 ? 0 : v; };
      var ids = dictLinkIds(h, c, end), sa, sb, ga, gb, pm, id, x, y;
      if (!ids) { sa = readRowsBase(h, c.src, end); sb = c.link === 2 ? readRowsBase(h, c.src2, end) : null; ga = new Map(); gb = new Map(); pm = new Map(); ids = new Uint32Array(end); }
      for (i = 0; sa && i < end; i++) {
        x = ga.get(key(sa[i])); if (x === undefined) { x = ga.size; ga.set(key(sa[i]), x); }
        if (sb) { y = gb.get(key(sb[i])); if (y === undefined) { y = gb.size; gb.set(key(sb[i]), y); } var pk = x * 4294967296 + y; id = pm.get(pk); if (id === undefined) { id = pm.size; pm.set(pk, id); } ids[i] = id; }
        else ids[i] = x;
      }
      var tab = decEnc(h, c.t, c.kA, null); out = c.kind === KIND_NUM ? new Float64Array(m) : denseArray(m);
      for (i = start; i < end; i++) out[i - start] = tab[ids[i]];
      if (c.ne) {
        var d = unvarints(load(h, c.ei).ps[0], c.ne, new Float64Array(c.ne)), ev = null, q = 0;
        for (i = 0; i < c.ne; i++) { q += d[i]; if (q >= end) break; if (q >= start) { ev = ev || decEnc(h, c.ev, c.ne, null); out[q - start] = ev[i]; } }
      }
    } else {
      var full = h._full ? h._full[name] || (h._full[name] = read(file, name, h)) : read(file, name, h); return full.slice(start, end);   // h._full: a box read's own memo, so it decodes such a column once
    }
    if (c.np) { var P = patchesOf(h, ci); for (i = 0; i < P.pos.length; i++) if (P.pos[i] >= start && P.pos[i] < end) out[P.pos[i] - start] = P.vals[i]; }
    return out;
  }
  // (2.0) readRowsAt(file, name, at, h): the values of the rows listed in at (rising row numbers, within one page group for
  // speed). A date-time column makes text only for those rows; others read the span of rows from the first to the last.
  // (2.0) whole numbers kept as running differences, read at rising rows `at` into out (NaN for an empty row): the values are
  // decoded in order only up to the last row asked; no list of every value is made
  function idAt(ld, at, out) {
    var ps = ld.ps, nn = ld.params[1], pi = 0, nm = ld.params[0] ? ps[pi++] : null, m = at.length, prev = 0, vi = 0, pe = 0, b = null, q = 0, k = 0, r = 0, i, x, u, mm, want;
    for (i = 0; i < m; i++) {
      var row = at[i];
      if (nm) { for (; r < row; r++) if (!((nm[r >> 3] >> (r & 7)) & 1)) k++; if ((nm[row >> 3] >> (row & 7)) & 1) { out[i] = NaN; continue; } want = k; }
      else want = row;
      while (vi <= want) {
        if (vi === pe) { b = ps[pi++]; q = 0; pe = Math.min(nn, pe + PAGE); }
        x = b[q++]; if (x < 128) u = x; else { u = x & 127; mm = 128; do { x = b[q++]; u += (x & 127) * mm; mm *= 128; } while (x & 128); }
        prev += (u % 2) ? -(u + 1) / 2 : u / 2; vi++;
      }
      out[i] = prev;
    }
  }
  var AT_TMP = null;   // readRowsAt's page of numbers (64 K values, 512 KB), kept for the next call
  function readRowsAt(file, name, at, h) {
    h = h || open(file); var m = at.length, out, i; if (!m) return [];
    var ci = h.byName[name], c = h.cols[ci]; if (ci === undefined) throw new Error('LFCP: no column ' + name);
    if (c.missing) throw cantRead(c);
    if (h.rmap) { var mc2 = mappedCol(h, ci); out = c.kind === KIND_NUM ? new Float64Array(m) : denseArray(m); for (i = 0; i < m; i++) out[i] = mc2[at[i]]; return out; }
    if (!c.link && !c.np && c.e.enc === E_DATE) {
      var DP = c.e.params, mk = '#' + name, v = !(h._full && h._full[mk]) ? datePart(h, c.e, at) : null, k = 0;
      if (!v) { var ld = load(h, c.e), nums = h._full && h._full[mk] || decNum({ enc: DP[1], ps: ld.ps, params: DP.slice(2) }, h.rows); if (h._full) h._full[mk] = nums; v = new Float64Array(m); for (i = 0; i < m; i++) v[i] = nums[at[i]]; }
      for (i = 0; i < m; i++) if (v[i] === v[i]) k++;
      if (k === m) return dateCol(v, m, DP[0]);
      var vv = new Float64Array(k), tt; for (i = 0, k = 0; i < m; i++) if (v[i] === v[i]) vv[k++] = v[i]; tt = dateCol(vv, k, DP[0]);
      out = denseArray(m); for (i = 0, k = 0; i < m; i++) out[i] = v[i] === v[i] ? tt[k++] : null; return out;
    }
    out = c.kind === KIND_NUM ? new Float64Array(m) : denseArray(m);
    var e = c.e;
    if (!c.link && !c.np && e.enc === E_DICT) {   // the word list once, then each page's codes for the rows asked
      var piece = function (j) { return dictPiece(h, ci, j); };
      var k = e.params[0], w = e.params[2], srt = e.params[3], first = srt ? 3 : 2, words, n = h.rows, pg = -1, arr = null, q;
      if (m * 2 < k) {   // far fewer rows than words: the codes asked, then only those words made into text (as 1.8.4 does; sorted lists too, 2.0)
        var cd = new Uint32Array(m), need = new Uint8Array(k + 1);
        for (i = 0; i < m; i++) { q = Math.floor(at[i] / PAGE); if (q !== pg) { pg = q; arr = codeView(piece(first + pg), w, Math.min(n, pg * PAGE + PAGE) - pg * PAGE); } cd[i] = arr[at[i] - pg * PAGE]; need[cd[i]] = 1; }
        words = srt ? frontSome(piece(0), piece(1), piece(2), k, need) : someStr(piece(0), piece(1), k, need); words[k] = null;
        for (i = 0; i < m; i++) out[i] = words[cd[i]];
        return out;
      }
      words = srt ? unFront(piece(0), piece(1), piece(2), k, new Array(k + 1)) : unStr(piece(0), piece(1), k, new Array(k + 1), 0); words[k] = null;
      var CD = h._codes && h._codes[ci]; if (CD && CD.codes.length > at[m - 1]) { for (i = 0; i < m; i++) out[i] = words[CD.codes[at[i]]]; return out; }
      for (i = 0; i < m; i++) { q = Math.floor(at[i] / PAGE); if (q !== pg) { pg = q; arr = codeView(piece(first + pg), w, Math.min(n, pg * PAGE + PAGE) - pg * PAGE); } out[i] = words[arr[at[i] - pg * PAGE]]; }
      return out;
    }
    if (c.link && c.link !== 3 && !c.np && linkAt(h, c, at, out)) return out;   // a plain-word-list link: no span of text made
    if (c.link === 1 && !c.np && linkOneAt(file, h, c, at, out)) return out;   // one source: its rows scanned only until the groups asked are numbered
    if (c.link) { var span = readRows(file, name, at[0], at[m - 1] + 1, h); for (i = 0; i < m; i++) out[i] = span[at[i] - at[0]]; return out; }   // a link needs its sources' rows up to the last one anyway
    if (!c.link && !c.np && e.enc === E_IDELTA && !h._full) { idAt(load(h, e), at, out); return out; }   // running differences: decoded up to the last row asked, nothing stored
    if (!(e.enc === E_MC || (e.enc === E_F64 || e.enc === E_TEXT) && !e.params[0])) {   // no page reader for this layout: the column once
      var full = h._full ? h._full[name] || (h._full[name] = read(file, name, h)) : read(file, name, h); for (i = 0; i < m; i++) out[i] = full[at[i]]; return out;
    }
    if (!c.link && !c.np && (e.enc === E_MC || e.enc === E_F64 && !e.params[0])) {   // numbers: each page once into one scratch list, then only the rows asked
      var pc = function (j) { return pieceAt(h.file, e.refs[j]); }, n2 = h.rows;
      if (!AT_TMP) AT_TMP = new Float64Array(PAGE);
      for (i = 0; i < m;) {
        var pg2 = Math.floor(at[i] / PAGE), s2 = pg2 * PAGE, cnt2 = Math.min(n2, s2 + PAGE) - s2, src;
        if (e.enc === E_MC) { src = AT_TMP.subarray(0, cnt2); M.unpack(pc(pg2), { into: src }); }
        else { var pb2 = pc(pg2); src = (pb2.byteOffset & 7) === 0 ? new Float64Array(pb2.buffer, pb2.byteOffset, cnt2) : new Float64Array(pb2.buffer.slice(pb2.byteOffset, pb2.byteOffset + cnt2 * 8)); }
        for (; i < m && at[i] < s2 + cnt2; i++) out[i] = src[at[i] - s2];
      }
      return out;
    }
    for (i = 0; i < m;) {   // one read per page group, from the first to the last row asked in it
      var p0 = Math.floor(at[i] / PAGE), j = i; while (j + 1 < m && Math.floor(at[j + 1] / PAGE) === p0) j++;
      var sp = readRows(file, name, at[i], at[j] + 1, h), s0 = at[i]; for (; i <= j; i++) out[i] = sp[at[i] - s0];
    }
    return out;
  }
  // (2.0) matchRows(file, name, test, h): a Uint8Array with 1 for each row whose value passes test, testing each word of a
  // word list once and then comparing codes (no text made per row); other layouts read the column and test each value
  function matchRows(file, name, test, h, asPos) {
    h = h || open(file); var ci = h.byName[name], c = h.cols[ci], n = h.rows, hit = asPos ? null : new Uint8Array(n), i;
    var e0 = c.e;
    if (!h.rmap && !c.link && !c.np && e0.enc === E_DICT && hit === null) {   // positions wanted: tested page by page from the codes, no copy of every code
      var pz = function (j) { return dictPiece(h, ci, j); }, k0 = e0.params[0], ok0 = new Uint8Array(k0 + 1), any0 = 0;
      var ws = e0.params[3] ? unFront(pz(0), pz(1), pz(2), k0, new Array(k0 + 1)) : unStr(pz(0), pz(1), k0, new Array(k0 + 1), 0);
      for (i = 0; i < k0; i++) if (test(ws[i])) { ok0[i] = 1; any0 = 1; }
      return any0 ? codePos(pz, e0.params[3] ? 3 : 2, e0.params[2], n, ok0) : new Uint32Array(0);
    }
    var D = h.rmap ? null : dictCodes(h, ci, n);
    if (D) {
      var e = c.e, piece = function (j) { return pieceAt(h.file, e.refs[j]); };
      var k = e.params[0], words = e.params[3] ? unFront(piece(0), piece(1), piece(2), k, new Array(k + 1)) : unStr(piece(0), piece(1), k, new Array(k + 1), 0), ok = new Uint8Array(k + 1), any = 0, cd = D.codes;
      for (i = 0; i < k; i++) if (test(words[i])) { ok[i] = 1; any = 1; }
      if (any) for (i = 0; i < n; i++) hit[i] = ok[cd[i]];
      return hit;
    }
    var col = read(file, name, h); if (!hit) hit = new Uint8Array(n); for (i = 0; i < n; i++) { var v = col[i]; if (v !== null && v !== undefined && v === v && test(v)) hit[i] = 1; }
    if (asPos) { var ps = []; for (i = 0; i < n; i++) if (hit[i]) ps.push(i); return Uint32Array.from(ps); }
    return hit;
  }
  // (2.0) a link's group ids for rows 0..end-1 from its sources' word codes (no strings made): first-seen order of the code
  // (or code pair), as the writer numbered the groups; null when a source is not a plain word list
  // a word-list column's decompressed parts, kept for the life of one opened file (a lookup's test, its rows and its links share them)
  function dictPiece(h, ci, j) {
    var pm = h._pc || (h._pc = {}), a = pm[ci] || (pm[ci] = []), got = a[j]; if (got) return got;
    return (a[j] = pieceAt(h.file, h.cols[ci].e.refs[j]));
  }
  // (2.0) a plain-word-list link's values at rising rows `at`: the source codes of those rows, then first-seen group numbers
  // counted only until every code asked for has been seen (most first appear early), so the rest of the source is not scanned
  // (2.0) a one-source link read at rows `at` (rising): group numbers are given in first-seen order, so the source is read page by
  // page from the top only until every value the rows asked hold has been seen (taxi, 60 scattered rows: the whole column before)
  function linkOneAt(file, h, c, at, out) {
    var A = h.cols[c.src]; if (A.link || A.np || A.missing) return false;
    var m = at.length, n = h.rows, i, j, kk, left = 0, need = new Map(), ga = new Map(), sv = readRowsAt(file, A.name, at, h);
    var key = function (v) { return v === null || v === undefined || v !== v ? NUL_KEY : v === 0 ? 0 : v; };
    for (i = 0; i < m; i++) { kk = key(sv[i]); if (!need.has(kk)) { need.set(kk, -1); left++; } }
    for (var s0 = 0; left && s0 < n; s0 += PAGE) {
      var src = readRows(file, A.name, s0, Math.min(n, s0 + PAGE), h);
      for (j = 0; j < src.length && left; j++) { kk = key(src[j]); if (ga.has(kk)) continue; var g = ga.size; ga.set(kk, g); if (need.get(kk) === -1) { need.set(kk, g); left--; } }
    }
    if (left) return false;
    var tab = decEnc(h, c.t, c.kA, null); for (i = 0; i < m; i++) out[i] = tab[need.get(key(sv[i]))];
    if (c.ne) {
      var d = unvarints(load(h, c.ei).ps[0], c.ne, new Float64Array(c.ne)), ev = null, q = 0, k = 0;
      for (i = 0; i < c.ne && k < m; i++) { q += d[i]; while (k < m && at[k] < q) k++; while (k < m && at[k] === q) { ev = ev || decEnc(h, c.ev, c.ne, null); out[k++] = ev[i]; } }
    }
    return true;
  }
  function linkAt(h, c, at, out) {
    var A = h.cols[c.src], B = c.link === 2 ? h.cols[c.src2] : null, m = at.length, n = h.rows, i, j;
    var ok = function (x) { return !x.link && !x.np && x.e.enc === E_DICT; }; if (!ok(A) || B && !ok(B)) return false;
    var codesAt = function (ci, x) { var e = x.e, w = e.params[2], first = e.params[3] ? 3 : 2, r = new Uint32Array(m), pg = -1, arr = null, q;
      for (i = 0; i < m; i++) { q = Math.floor(at[i] / PAGE); if (q !== pg) { pg = q; arr = codeView(dictPiece(h, ci, first + pg), w, Math.min(n, pg * PAGE + PAGE) - pg * PAGE); } r[i] = arr[at[i] - pg * PAGE]; }
      return r; };
    var ka = A.e.params[0] + 1, kb = B ? B.e.params[0] + 1 : 1, ca = codesAt(c.src, A), cb = B ? codesAt(c.src2, B) : null, gid = new Map(), left = 0, key;
    for (i = 0; i < m; i++) { key = B ? ca[i] * kb + cb[i] : ca[i]; if (!gid.has(key)) { gid.set(key, -1); left++; } }
    var g = 0, seen = B ? new Map() : new Int32Array(ka).fill(-1), wa = A.e.params[2], fa = A.e.params[3] ? 3 : 2, wb = B ? B.e.params[2] : 0, fb = B && B.e.params[3] ? 3 : 2;
    for (var pg = 0; left && pg * PAGE < n; pg++) {
      var s0 = pg * PAGE, cnt = Math.min(n, s0 + PAGE) - s0, xa = codeView(dictPiece(h, c.src, fa + pg), wa, cnt), xb = B ? codeView(dictPiece(h, c.src2, fb + pg), wb, cnt) : null;
      for (j = 0; j < cnt && left; j++) {
        if (!B) { if (seen[xa[j]] >= 0) continue; seen[xa[j]] = g; key = xa[j]; }
        else { key = xa[j] * kb + xb[j]; if (seen.has(key)) continue; seen.set(key, g); }
        if (gid.get(key) === -1) { gid.set(key, g); left--; } g++;
      }
    }
    var gi = new Uint32Array(m), tab; for (i = 0; i < m; i++) gi[i] = gid.get(B ? ca[i] * kb + cb[i] : ca[i]);
    if (c.t.enc === E_TEXT && !c.t.params[0] && c.kA <= PAGE && m * 2 < c.kA) {   // text groups: only the ones asked made into text
      var need = new Uint8Array(c.kA), tp = load(h, c.t).ps; for (i = 0; i < m; i++) need[gi[i]] = 1; tab = someStr(tp[0], tp[1], c.kA, need);
    } else tab = decEnc(h, c.t, c.kA, null);
    for (i = 0; i < m; i++) out[i] = tab[gi[i]];
    if (c.ne) {
      var end = at[m - 1] + 1, d = unvarints(load(h, c.ei).ps[0], c.ne, new Float64Array(c.ne)), ev = null, q = 0, x = 0;
      for (var t = 0; t < c.ne; t++) { q += d[t]; if (q >= end) break; while (x < m && at[x] < q) x++; while (x < m && at[x] === q) { ev = ev || decEnc(h, c.ev, c.ne, null); out[x++] = ev[t]; } }   // a row asked twice gets its exception both times
    }
    return true;
  }
  // rows whose word code is flagged in ok, page by page (a growing list of positions, no list of every row)
  function codePos(pz, first, w, n, ok) {
    var out = new Uint32Array(1024), m = 0, pg, s0, cnt, arr, i;
    for (pg = 0; pg * PAGE < n; pg++) { s0 = pg * PAGE; cnt = Math.min(n, s0 + PAGE) - s0; arr = codeView(pz(first + pg), w, cnt);
      for (i = 0; i < cnt; i++) if (ok[arr[i]]) { if (m === out.length) { var o2 = new Uint32Array(m * 2); o2.set(out); out = o2; } out[m++] = s0 + i; } }
    return out.subarray(0, m);
  }
  function dictCodes(h, ci, end) {
    var memo = h._codes || (h._codes = {}), got = memo[ci]; if (got && got.codes.length >= end) return got;   // one decode per opened file (a lookup's test and its links share it)
    var r = dictCodes0(h, ci, end); if (r) memo[ci] = r; return r;
  }
  function dictCodes0(h, ci, end) {
    var c = h.cols[ci], e = c.e; if (c.link || c.np || e.enc !== E_DICT) return null;
    var piece = function (j) { return dictPiece(h, ci, j); };
    var k = e.params[0], w = e.params[2], first = e.params[3] ? 3 : 2, n = h.rows, out = new Uint32Array(end), pg, s0, cnt, arr, i;
    for (pg = 0; pg * PAGE < end; pg++) { s0 = pg * PAGE; cnt = Math.min(n, s0 + PAGE) - s0; arr = codeView(piece(first + pg), w, cnt); for (i = 0; i < cnt && s0 + i < end; i++) out[s0 + i] = arr[i]; }
    return { codes: out, k: k };
  }
  function dictLinkIds(h, c, end) {
    var A = dictCodes(h, c.src, end); if (!A) return null;
    var B = c.link === 2 ? dictCodes(h, c.src2, end) : null; if (c.link === 2 && !B) return null;
    var ids = new Uint32Array(end), i, g = 0, x;
    if (!B) { var m = new Int32Array(A.k + 1).fill(-1), ca = A.codes; for (i = 0; i < end; i++) { x = m[ca[i]]; if (x < 0) { x = m[ca[i]] = g++; } ids[i] = x; } return ids; }
    var pm = new Map(), cb = B.codes, kb = B.k + 1; for (i = 0; i < end; i++) { var key = A.codes[i] * kb + cb[i]; x = pm.get(key); if (x === undefined) { x = g++; pm.set(key, x); } ids[i] = x; }
    return ids;
  }
  // which word blocks the codes of rows start..end-1 use (one flag per FRONT_BLOCK words)
  function codesIn(piece, first, w, n, start, end, k) {   // k given: one flag per word (Uint8Array) instead of per block
    var need = k ? new Uint8Array(k + 1) : {}, pg, s, i, a, b;
    for (pg = Math.floor(start / PAGE); pg * PAGE < end; pg++) {
      s = pg * PAGE; var cnt = Math.min(n, s + PAGE) - s, arr = codeView(piece(first + pg), w, cnt); a = Math.max(start, s); b = Math.min(end, s + cnt);
      if (k) for (i = a; i < b; i++) need[arr[i - s]] = 1; else for (i = a; i < b; i++) need[Math.floor(arr[i - s] / FRONT_BLOCK)] = 1;
    }
    return need;
  }
  // rebuilds only the needed blocks of a sorted, front-coded word list (other entries stay empty)
  // (2.0) a sorted, front-coded word list: only the words flagged in need (one flag per word) made into text. Each word is
  // rebuilt in one small scratch buffer from its block's start up to the block's last needed word (SEC plabel, 60 rows: whole
  // 1,024-word blocks for nearly every block before)
  function frontSome(pb, lb, bb, k, need) {
    var pre = unvarints(pb, k, new Float64Array(k)), sl = unvarints(lb, k, new Float64Array(k)), out = new Array(k + 1), q = 0, i, blk, buf = new Uint8Array(256), L;
    for (blk = 0; blk * FRONT_BLOCK < k; blk++) {
      var s = blk * FRONT_BLOCK, e = Math.min(k, s + FRONT_BLOCK), last = -1;
      for (i = e - 1; i >= s; i--) if (need[i]) { last = i; break; }
      if (last < 0) { for (i = s; i < e; i++) q += sl[i]; continue; }
      for (i = s; i < e; i++) {
        if (i <= last) {
          L = pre[i] + sl[i]; if (L > buf.length) { var nb = new Uint8Array(Math.max(L, buf.length * 2)); nb.set(buf); buf = nb; }
          buf.set(bb.subarray(q, q + sl[i]), pre[i]);
          if (need[i]) { var x = buf.subarray(0, L), a = L < 64, j; if (a) for (j = 0; j < L; j++) if (x[j] > 127) { a = false; break; } out[i] = a ? String.fromCharCode.apply(null, x) : td.decode(x); }
        }
        q += sl[i];
      }
    }
    return out;
  }
  function someWords(pb, lb, bb, k, need) {
    var pre = unvarints(pb, k, new Float64Array(k)), sl = unvarints(lb, k, new Float64Array(k)), out = new Array(k + 1), q = 0, i, blk, j;
    for (blk = 0; blk * FRONT_BLOCK < k; blk++) {
      var s = blk * FRONT_BLOCK, e = Math.min(k, s + FRONT_BLOCK);
      if (!need[blk]) { for (i = s; i < e; i++) q += sl[i]; continue; }
      var tot = 0, lens = new Float64Array(e - s); for (i = s; i < e; i++) { lens[i - s] = pre[i] + sl[i]; tot += lens[i - s]; }
      var all = new Uint8Array(tot), p = 0, last = 0;
      for (i = s; i < e; i++) { if (pre[i]) all.copyWithin(p, last, last + pre[i]); for (j = 0; j < sl[i]; j++) all[p + pre[i] + j] = bb[q + j]; q += sl[i]; last = p; p += lens[i - s]; }
      strsFrom(all, lens, e - s, out, s);
    }
    return out;
  }
  // a link source's first rows as the writer saw them (patches left out)
  function readRowsBase(h, ci, end) {
    var memo = h.rowMemo || (h.rowMemo = {}), got = memo[ci];
    if (got && got.length >= end) return got;   // sources shared by several links are read once per open file
    var c = h.cols[ci], np = c.np, v;
    c.np = 0; try { v = readRows(h.file, c.name, 0, end, h); } finally { c.np = np; }
    return (memo[ci] = v);
  }
  // a column's patched rows: { pos, vals } (positions ascending)
  function patchesOf(h, ci) {
    var c = h.cols[ci]; if (!c.np) return null;
    var d = unvarints(load(h, c.pp).ps[0], c.np, new Float64Array(c.np)), pos = new Uint32Array(c.np), p = 0, i;
    for (i = 0; i < c.np; i++) { p += d[i]; pos[i] = p; }
    return { pos: pos, vals: decEnc(h, c.pv, c.np, null) };
  }
  function withPatches(h, ci, base) {
    var P = patchesOf(h, ci), out = h.cols[ci].kind === KIND_NUM ? new Float64Array(base) : base.slice(), i;
    for (i = 0; i < P.pos.length; i++) out[P.pos[i]] = P.vals[i];
    return out;
  }
  function cantRead(c) { return new Error('LFCP: column ' + c.name + (c.via ? ' is built on column ' + c.via + ', which' : '') + ' needs ' + c.missing.map(featName).join(', ') + ', which this lfc-pack does not have; update lfc-pack to read it (the other columns read as usual)'); }
  // (2.0) the stored row numbers in read order (rows inserted by an edit come after the index's rows)
  function rowOrder(h) {
    if (h._ord) return h._ord;
    var R = h.rmap, rf = R.ord, rd = new Rd(pieceAt(h.file, rf)), nr = rd.vu(), o = new Uint32Array(R.n), k = 0, q, j, a, l;
    for (q = 0; q < nr; q++) { a = rd.vu(); l = rd.vu(); for (j = 0; j < l; j++) o[k++] = a + j; }
    if (k !== R.n) throw new Error('LFCP: row order does not match the row count (damaged file)');
    return (h._ord = o);
  }
  function orderRuns(h) {   // the row order as [start, count, start, count, ...]
    if (h._runs) return h._runs;
    var R = h.rmap, rf = R.ord, rd = new Rd(pieceAt(h.file, rf)), nr = rd.vu(), o = [], k = 0, q;
    for (q = 0; q < nr; q++) { o.push(rd.vu()); o.push(rd.vu()); k += o[o.length - 1]; }
    if (k !== R.n) throw new Error('LFCP: row order does not match the row count (damaged file)');
    return (h._runs = o);
  }
  // (2.0) a column of a file with inserted or deleted rows: its stored rows (patches applied), the added rows, in read order
  // (2.0) a column's stored rows only (patches applied, inserted rows and row order not applied), for edits
  function storedCol(h, ci) {
    if (!h.rmap) return readCol(h, ci, {});
    var R = h.rmap; h.rows = R.base; h.rmap = null; try { return readCol(h, ci, {}); } finally { h.rows = R.n; h.rmap = R; }
  }
  function storedAt(h, ci, at) {   // stored rows `at` (rising, all below the index's row count), patches applied
    if (!h.rmap) return readRowsAt(h.file, h.cols[ci].name, at, h);
    var R = h.rmap; h.rows = R.base; h.rmap = null; try { return readRowsAt(h.file, h.cols[ci].name, at, h); } finally { h.rows = R.n; h.rmap = R; }
  }
  function mappedCol(h, ci, memo) {   // memo (optional): shared by readAll so a link's source column is decoded once
    var mc = h._mc || (h._mc = {}); if (mc[ci]) return mc[ci];
    var R = h.rmap, c = h.cols[ci], num = c.kind === KIND_NUM, base, extra = null, i;
    h.rows = R.base; h.rmap = null; try { base = readCol(h, ci, memo || {}); } finally { h.rows = R.n; h.rmap = R; }
    if (R.xt[1]) { if (!h._xt) { var xb = h.file.subarray(R.xt[0], R.xt[0] + R.xt[1]); h._xt = R.xt[2] ? Z.decompress(xb, R.xt[2]) : xb; h._xh = open(h._xt); }
      if (h._xh.byName[c.name] !== undefined) extra = read(h._xt, c.name, h._xh); }
    // copy whole runs (a stored run is one slice of the stored column, an added run one slice of the added rows)
    var runs = orderRuns(h), n = R.n, nb = R.base, out, k = 0, a, l, q, cut;
    if (num) {
      out = new Float64Array(n);
      for (q = 0; q < runs.length; q += 2) {
        a = runs[q]; l = runs[q + 1];
        if (a < nb) { cut = Math.min(l, nb - a); out.set(base.subarray(a, a + cut), k); k += cut; a += cut; l -= cut; }
        if (l > 0) { if (extra) out.set(extra.subarray(a - nb, a - nb + l), k); else out.fill(NaN, k, k + l); k += l; }
      }
    } else {
      var parts = [];
      for (q = 0; q < runs.length; q += 2) {
        a = runs[q]; l = runs[q + 1];
        if (a < nb) { cut = Math.min(l, nb - a); parts.push(cut === nb ? base : base.slice(a, a + cut)); a += cut; l -= cut; }
        if (l > 0) parts.push(extra ? extra.slice(a - nb, a - nb + l) : new Array(l).fill(null));
      }
      if (parts.length === 1) out = parts[0];
      else if (parts.length <= 4096) out = Array.prototype.concat.apply([], parts);
      else { out = denseArray(n); for (q = 0, k = 0; q < parts.length; q++) for (var j9 = 0, pz = parts[q]; j9 < pz.length; j9++) out[k++] = pz[j9]; }
    }
    return (mc[ci] = out);
  }
  function read(file, name, h) {
    h = h || open(file); var ci = h.byName[name]; if (ci === undefined) throw new Error('LFCP: no column ' + name);
    if (h.cols[ci].missing) throw cantRead(h.cols[ci]);
    arenaStart(h); return h.rmap ? mappedCol(h, ci) : readCol(h, ci, {});
  }
  function readAll(file, h) {
    h = h || open(file); var memo = {}, out = {}, i; arenaStart(h);
    for (i = 0; i < h.cols.length; i++) if (!h.cols[i].missing) { var nm0 = h.cols[i].name, v0 = h.rmap ? mappedCol(h, i, memo) : readCol(h, i, memo); ownSet(out, nm0, v0); }   // columns this reader cannot read are left out and listed in open(file).skipped
    return out;
  }
  // ---------- one file, many parts (Workbench tables, Netflow nodes and links, Story Editor documents, fonts) ----------
  // packFile({ tables: { name: cols }, docs: { name: JSON value }, blobs: { name: bytes } }, opts): the first table is the
  // file's main table (read with open/read/readAll as usual); the others are whole format 2 files inside this one.
  function packFile(spec, opts) {
    opts = opts || {}; var tn = Object.keys(spec.tables || {}), parts = [], k;
    for (var i = 1; i < tn.length; i++) parts.push({ name: tn[i], kind: PART_TABLE, bytes: pack(spec.tables[tn[i]], { pairs: opts.pairs, facts: opts.facts }) });
    for (k in spec.docs || {}) parts.push({ name: k, kind: PART_DOC, bytes: te.encode(JSON.stringify(spec.docs[k])) });
    for (k in spec.blobs || {}) { var bb = spec.blobs[k]; parts.push({ name: k, kind: PART_BLOB, bytes: bb instanceof Uint8Array ? bb : new Uint8Array(bb.buffer || bb, bb.byteOffset || 0, bb.byteLength) }); }
    var o = {}; for (k in opts) o[k] = opts[k]; o.parts = parts;
    return pack(tn.length ? spec.tables[tn[0]] : {}, o);
  }
  // openFile(bytes): { main, tables(), table(name), docs(), doc(name), blobs(), blob(name) }
  function openFile(file) {
    var h = open(file), by = {};
    h.parts.forEach(function (p) { by[p.name] = p; });
    function bytesOf(p) { var b = file.subarray(p.off, p.off + p.len); return p.raw ? Z.decompress(b, p.raw) : b; }
    function names(kind) { return h.parts.filter(function (p) { return p.kind === kind; }).map(function (p) { return p.name; }); }
    function part(name, kind) { var p = by[name]; if (!p || p.kind !== kind) throw new Error('LFCP: no ' + ['', 'table', 'document', 'file'][kind] + ' named ' + name); return p; }
    return {
      main: h,
      tables: function () { return names(PART_TABLE); },
      table: function (name) { return bytesOf(part(name, PART_TABLE)); },   // a format 2 file: open / read / readAll / head work on it
      docs: function () { return names(PART_DOC); },
      doc: function (name) { return JSON.parse(td.decode(bytesOf(part(name, PART_DOC)))); },
      blobs: function () { return names(PART_BLOB); },
      blob: function (name) { return bytesOf(part(name, PART_BLOB)); }
    };
  }
  // links of a graph as a table sorted by source (2 to 14% smaller than in their original order); keepOrder adds the
  // original position of each link so the app can restore it
  function graphTable(from, to, keepOrder) {
    var m = from.length, ord = new Uint32Array(m), i; for (i = 0; i < m; i++) ord[i] = i;
    ord.sort(function (a, b) { return from[a] - from[b] || to[a] - to[b] || a - b; });
    var f = new Float64Array(m), t = new Float64Array(m); for (i = 0; i < m; i++) { f[i] = from[ord[i]]; t[i] = to[ord[i]]; }
    var cols = { from: f, to: t }; if (keepOrder) cols.order = Float64Array.from(ord); return cols;
  }
  function init() { return Promise.resolve(Z.init ? Z.init() : 0).then(function () { return M.ready ? M.ready() : 0; }); }
  // initSync(): Zstandard ready now; memory-compression starts its own WebAssembly and works without it until then (1.2.2)
  function initSync() { if (Z.initSync) Z.initSync(); if (M.ready) M.ready(); }
  function describe(file) {
    var h = open(file); return h.cols.map(function (c) {
      if (c.missing) return { name: c.name, kind: 'unknown', enc: 'needs ' + c.missing.map(featName).join(', '), bytes: 0 };
      var e = c.link ? c.t : c.e, sz = 0; (c.link ? [c.t, c.ei, c.ev] : [c.e]).forEach(function (x) { if (x) x.refs.forEach(function (rf) { sz += rf[1]; }); });
      return { name: c.name, kind: c.kind ? 'text' : 'num', enc: c.link === 3 ? 'template<-' + c.srcs.map(function (x) { return h.cols[x].name; }).join('+') + ' patterns ' + c.P + ' own ' + c.ne : c.link ? 'link<-' + h.cols[c.src].name + (c.link === 2 ? '+' + h.cols[c.src2].name : '') + ' exc ' + c.ne : ({ 1: 'f64', 4: 'int-delta', 7: 'mc3', 8: 'dict', 12: 'text', 14: 'date-time', 16: 'uuid' })[e.enc], bytes: sz };
    });
  }
  var internals = { pieceCheck: pieceCheck, storedAt: storedAt, storedCol: storedCol, FEAT_ROWS: FEAT_ROWS, rowOrder: rowOrder, fileMajor: fileMajor, MAJOR3: MAJOR3, sortOrder: sortOrder, putEntry: putEntry, isDT: isDT, E_DATE: E_DATE, Buf: Buf, Rd: Rd, zpiece: zpiece, varints: varints, unvarints: unvarints, unFront: unFront, strsFrom: strsFrom, codeWidth: codeWidth, codeBytes: codeBytes, codeView: codeView, numMeta: numMeta, encNum: encNum, decNum: decNum, Z: function () { return Z; }, M: function () { return M; }, te: te, td: td, PAGE: PAGE, MAJOR: MAJOR, MAGIC: MAGIC, HEAD_MAGIC: HEAD_MAGIC, HEAD_FIXED: HEAD_FIXED, headRoom: headRoom, startHead: startHead, writeParts: writeParts, readHeadBody: readHeadBody, readCol: readCol, arenaStart: arenaStart, patchesOf: patchesOf, DATE_FORMATS: DATE_FORMATS, encodeColumn: encodeColumn, writeHead: writeHead, readHeadBody2: readHeadBody, prep: prep, Rd: Rd, encNumWith: encNumWith, load: load, decText: decText, analyzeMap: analyzeMap, encTextA: encTextA, frontWords: frontWords, wordBytes: wordBytes, templatePlan: templatePlan, templateTry: templateTry, tryLink: tryLink, numGroups: numGroups };
  return { _i: internals, version: '0.1.0', head: head, init: init, initSync: initSync, pack: pack, packParallel: packParallel, warm: warm, preSplit: preSplit, closePool: function () { if (POOL) POOL.close(); WARM = null; }, setText: function (m) { TEXT_MODE = m; }, poolSize: function () { return POOL ? POOL.size : 0; }, selfUrl: function () { return SELF_URL; }, open: open, read: read, readAll: readAll, describe: describe, facts: facts, labels: labels, readOriginal: readOriginal, packFile: packFile, openFile: openFile, sortKeys: sortKeys, readRows: readRows, readRowsAt: readRowsAt, sortedRows: sortedRows, matchRows: matchRows, graphTable: graphTable, PAGE: PAGE };
}
