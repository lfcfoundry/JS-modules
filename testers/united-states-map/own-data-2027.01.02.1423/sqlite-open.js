/*! sqlite-open.js: part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root). */
(function (root, factory) {
  var api = factory(factory.toString());
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SqliteOpen = api;
}(typeof self !== 'undefined' ? self : this, function (SELF_SRC) {
  'use strict';
/*!
 * sqlite-open.js: read the tables of an SQLite database file into typed columns, in the page, without the SQLite engine. Reading only; no SQL.
 * Version 0.1.5 (API 0)
 *
 *   var db = await SqliteOpen.open(file);                          // a picked File, a Blob or bytes
 *   db.tables;                                                     // [{ name, columns, types, key, links, bytes, sql, ... }]
 *   var t = await db.read('orders');                               // { names, count, columns: [{ name, type, values, get(row) }], toRows() }
 *   await db.read('orders', { columns: ['id', 'total'] });         // only these columns (names, numbers or a yes/no function)
 *   await db.read('orders', { limit: 100 });                       // the first rows only
 *   SqliteOpen.closeHelpers();                                     // lets the background helpers go
 *
 * Column types: 'number' (Float64Array, NaN where the table holds NULL), 'text' (strings, null), 'blob' (Uint8Array, null), 'mixed' (each value as it is).
 */
  var MAGIC = 'SQLite format 3\0', MB = 1048576;
  var B64 = /*WASM:sq:BEGIN*/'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'/*WASM:sq:END*/;
  function fail(m) { return new Error('sqlite-open: ' + m); }
  var DAMAGED = 'the file could not be read to the end; it may be damaged or cut short';

  /* ---- the page decoder: wasm/sq.c, or the same steps in plain JavaScript ---- */
  var MOD = null;
  function bytesOf64(s) { if (typeof Buffer === 'function' && typeof atob !== 'function') return new Uint8Array(Buffer.from(s, 'base64')); var b = atob(s), u = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function wasmEngine() {
    if (MOD === null) { try { MOD = new WebAssembly.Module(bytesOf64(B64)); } catch (e) { MOD = false; } }
    if (!MOD) return null;
    var x; try { x = new WebAssembly.Instance(MOD, {}).exports; } catch (e) { if (SELF_SRC) return null; e = new Error('no room for WebAssembly'); e.noRoom = true; throw e; }   // no room (Chromium allows about 125 WebAssembly memories in a tab): the page goes on in plain JavaScript, a helper hands its work back to the page
    x = Object.assign({}, x); x.base = x.__heap_base.value; x.buf = function () { return x.memory.buffer; };
    x.need = function (end) { var have = x.memory.buffer.byteLength; if (end > have) x.memory.grow(Math.ceil((end - have) / 65536)); };
    return x;
  }
  function units(b, i, end) {   // the UTF-16 length of UTF-8 bytes, or -1 when they are not valid UTF-8 (the same rules as TextDecoder)
    var u = 0, c, n, lo, hi, j;
    while (i < end) {
      c = b[i]; if (c < 128) { i++; u++; continue; } if (c < 0xC2 || c > 0xF4) return -1; lo = 0x80; hi = 0xBF;
      if (c < 0xE0) n = 1; else if (c < 0xF0) { n = 2; if (c === 0xE0) lo = 0xA0; else if (c === 0xED) hi = 0x9F; } else { n = 3; if (c === 0xF0) lo = 0x90; else if (c === 0xF4) hi = 0x8F; }
      if (n >= end - i || b[i + 1] < lo || b[i + 1] > hi) return -1; for (j = 2; j <= n; j++) if ((b[i + j] & 0xC0) !== 0x80) return -1;
      i += n + 1; u += n === 3 ? 2 : 1;
    }
    return u;
  }
  function plainEngine() {   // the same functions, layout and answers as sq.c
    var ab = new ArrayBuffer(MB), u8 = new Uint8Array(ab), PS, U, NC, ALIAS, CAP, N = 0, RP = 0, RC = 0, RPL = 0, ROFF = 0, RLO = 0, RHI = 0, pNUM, pPTR, pLEN, pKIND, NUM, PTR, LEN, KIND, FLAG, TB, BB, dv = new DataView(ab), v0 = 0, big = false, E;
    function bind() { if (!pNUM) return; NUM = new Float64Array(ab, pNUM, NC * CAP); PTR = new Uint32Array(ab, pPTR, NC * CAP); LEN = new Uint32Array(ab, pLEN, NC * CAP); KIND = new Uint8Array(ab, pKIND, NC * CAP); }
    function varint(p) { var x = 0, i, c; for (i = 0; i < 8; i++) { c = u8[p + i]; x = x * 128 + (c & 127); if (c < 128) { v0 = x; return i + 1; } } v0 = x * 256 + u8[p + 8]; return 9; }
    function int(d, l) {
      big = false; if (l <= 6) { var x = u8[d] >= 128 ? u8[d] - 256 : u8[d], j; for (j = 1; j < l; j++) x = x * 256 + u8[d + j]; return x; }
      var hi = dv.getInt32(d), lo = dv.getUint32(d + 4), v = Number((BigInt(hi) << BigInt(32)) | BigInt(lo)); big = v > 9007199254740992 || v < -9007199254740992 || (v === 9007199254740992 && lo !== 0) || (v === -9007199254740992 && lo !== 0); return v;
    }
    function rec(b, len, rlo, rhi) {
      var n = varint(b), hl = v0, o = b + n, c = 0, he, d, end = b + len, r = N, t, k, v, l; if (hl > len || hl < n) return 2; he = b + hl; d = he;
      for (; o < he && c < NC; c++, r += CAP) {
        o += varint(o); t = v0; k = 0; v = NaN;
        if (t >= 12) { l = Math.floor((t - 12) / 2); if (l > end - d) return 2; k = t % 2 ? 2 : 3; PTR[r] = d; LEN[r] = l; if (k === 2) TB[c] += l; else BB[c] += l; d += l; }
        else if (t === 0) { if (c === ALIAS) { k = 1; v = rhi * 4294967296 + rlo; if (rhi < -2097152 || rhi > 2097152 || (rhi === 2097152 && rlo)) { v = Number((BigInt(rhi) << BigInt(32)) | BigInt(rlo)); FLAG[c] |= 32; } } }
        else {
          k = 1;
          if (t <= 6) { l = t === 5 ? 6 : t === 6 ? 8 : t; if (l > end - d) return 2; v = int(d, l); d += l; if (big) FLAG[c] |= 32; }
          else if (t === 7) { if (8 > end - d) return 2; v = dv.getFloat64(d); d += 8; }
          else if (t === 8) v = 0; else if (t === 9) v = 1; else return 2;
        }
        NUM[r] = v; KIND[r] = k; FLAG[c] |= 1 << k;
      }
      for (; c < NC; c++, r += CAP) { NUM[r] = NaN; KIND[r] = 4; FLAG[c] |= 16; }
      N++; return 0;
    }
    E = {
      base: 16, buf: function () { return ab; },
      need: function (end) { if (end > ab.byteLength) { var nb = new ArrayBuffer(Math.max(end + 65536, ab.byteLength * 1.5)), nu = new Uint8Array(nb); nu.set(u8); ab = nb; u8 = nu; dv = new DataView(ab); bind(); } },
      setup: function (ps, usable, nc, alias, cap, base) { var p = (base + 15) & ~15, k = nc * cap; PS = ps; U = usable; NC = nc; ALIAS = alias; CAP = cap; FLAG = new Uint32Array(nc); TB = new Uint32Array(nc); BB = new Uint32Array(nc); pNUM = p; pPTR = p += k * 8; pLEN = p += k * 4; pKIND = p += k * 4; bind(); N = 0; return (p + k + nc * 12 + 15) & ~15; },
      reset: function () { N = 0; FLAG.fill(0); TB.fill(0); BB.fill(0); }, rows: function () { return N; }, num_ptr: function (c) { return pNUM + c * CAP * 8; }, kind_ptr: function (c) { return pKIND + c * CAP; },
      flags: function (c) { return FLAG[c]; }, text_bytes: function (c) { return TB[c]; }, blob_bytes: function (c) { return BB[c]; }, at_page: function () { return RP; }, at_cell: function () { return RC; }, ov_len: function () { return RPL; }, ov_off: function () { return ROFF; }, ov_lo: function () { return RLO; }, ov_hi: function () { return RHI; },
      scan: function (pg, n, p0, c0, first) {
        var pi, p, h, nc, ci, o, pl, lo, hi, q, w;
        for (pi = p0; pi < n; pi++, c0 = 0) {
          p = pg + pi * PS; h = p + (pi === first ? 100 : 0); RP = pi; if (u8[h] !== 13) return 2; nc = (u8[h + 3] << 8) | u8[h + 4]; if (h - p + 8 + nc * 2 > PS) return 2;
          for (ci = c0; ci < nc; ci++) {
            RC = ci; if (N >= CAP) return 1; o = (u8[h + 8 + 2 * ci] << 8) | u8[h + 9 + 2 * ci]; if (o + 4 > PS) return 2;
            o += varint(p + o); pl = v0; q = p + o; w = varint(q); o += w;
            if (w < 8) { lo = v0 % 4294967296; hi = Math.floor(v0 / 4294967296); } else { var b = BigInt(0), z; for (z = 0; z < w; z++) b = z === 8 ? (b << BigInt(8)) | BigInt(u8[q + z]) : (b << BigInt(7)) | BigInt(u8[q + z] & 127); lo = Number(b & BigInt(4294967295)); hi = Number(BigInt.asIntN(32, b >> BigInt(32))); }
            if (pl > U - 35) { if (pl > 0x7fffffff) return 2; RPL = pl; ROFF = o; RLO = lo; RHI = hi; return 3; }
            if (o + pl > PS) return 2; if (rec(p + o, pl, lo, hi)) return 2;
          }
        }
        return 0;
      },
      record: function (ptr, len, lo, hi) { return N >= CAP ? 1 : rec(ptr, len, lo >>> 0, hi | 0); },
      gather: function (c, kind, out, ends, utf8) {
        var e = new Uint32Array(ab, ends, N), k = c * CAP, r, at = 0, s, l, u;
        for (r = 0; r < N; r++, k++) { if (KIND[k] === kind) { s = PTR[k]; l = u = LEN[k]; u8.copyWithin(out, s, s + l); out += l; if (utf8 === 1) { u = units(u8, s, s + l); if (u < 0) { u = 0; FLAG[c] |= 64; } } else if (utf8 === 2 && l & 1) FLAG[c] |= 64; at += u; } e[r] = at; }
        return at;
      }
    };
    return E;
  }

  /* ---- reading pages ---- */
  function source(input) {   // -> { size, read(from, to) -> bytes (or a promise), blob }
    if (input && input.part) return { size: input.size, bytes: input.part, read: function (a, b) { if (a < input.from || b > input.from + input.part.length) throw fail('outside the part'); return input.part.subarray(a - input.from, b - input.from); } };   // a helper's share of a file held in memory
    if (typeof Blob === 'function' && input instanceof Blob) return { size: input.size, blob: input, read: function (a, b) { return input.slice(a, b).arrayBuffer().then(function (x) { return new Uint8Array(x); }); } };
    var u = input instanceof ArrayBuffer ? new Uint8Array(input) : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : null;
    if (!u) throw new TypeError('sqlite-open: give a File, a Blob or bytes');
    return { size: u.length, bytes: u, read: function (a, b) { return u.subarray(a, Math.min(b, u.length)); } };
  }
  function be16(p, o) { return (p[o] << 8) | p[o + 1]; }
  function be32(p, o) { return p[o] * 16777216 + ((p[o + 1] << 16) | (p[o + 2] << 8) | p[o + 3]); }
  function varintAt(p, o) { var v = 0, i, c; for (i = 0; i < 8; i++) { c = p[o + i]; v = v * 128 + (c & 127); if (c < 128) return [v, i + 1]; } return [v * 256 + p[o + 8], 9]; }
  async function pageAt(S, G, n) { var p = n > 0 && await S.read((n - 1) * G.ps, n * G.ps); if (!p || p.length < G.ps) throw fail(DAMAGED + ' (page ' + n + ')'); return p; }
  async function overflow(S, G, p, o, plen, index) {   // the whole of a cell that continues on overflow pages
    var maxL = index ? Math.floor((G.U - 12) * 64 / 255) - 23 : G.U - 35, minL = Math.floor((G.U - 12) * 32 / 255) - 23, local = minL + (plen - minL) % (G.U - 4), out, got, next, q, take;
    if (plen > S.size) throw fail(DAMAGED);
    if (local > maxL) local = minL;
    out = new Uint8Array(plen); out.set(p.subarray(o, o + local)); got = local; next = be32(p, o + local);
    while (got < plen) { q = await pageAt(S, G, next); take = Math.min(G.U - 4, plen - got); out.set(q.subarray(4, 4 + take), got); got += take; next = be32(q, 0); }
    return out;
  }
  /** The leaf pages of a table, in row order; the pages above them are read side by side. */
  async function leavesOf(S, G, root) {
    var level = [root], d, next, i, j, p, h, c, pages, seen = 0;
    for (d = 0; d < 20; d++) {
      p = await pageAt(S, G, level[0]); h = level[0] === 1 ? 100 : 0; if (p[h] === 13 || p[h] === 10) return level;
      next = []; pages = await readMany(S, G, level);
      for (j = 0; j < level.length; j++) {
        p = pages(j); h = level[j] === 1 ? 100 : 0; if (p[h] !== 5) throw fail(p[h] === 2 ? 'this table is stored without row numbers' : DAMAGED + ' (page ' + level[j] + ')');
        c = be16(p, h + 3); if (h + 12 + 2 * c > G.ps) throw fail(DAMAGED); for (i = 0; i < c; i++) next.push(be32(p, be16(p, h + 12 + 2 * i))); next.push(be32(p, h + 8));
      }
      seen += next.length; if (seen > S.size / G.ps + 1) throw fail(DAMAGED); level = next;
    }
    throw fail(DAMAGED);
  }
  /** Reads pages (any order) with few reads: neighbors come in one go. -> function (i) giving the i-th page's bytes */
  async function readMany(S, G, list) {
    if (S.bytes) return function (i) { var p = S.read((list[i] - 1) * G.ps, list[i] * G.ps); if (p.length < G.ps) throw fail(DAMAGED + ' (page ' + list[i] + ')'); return p; };
    var ord = list.slice().sort(function (a, b) { return a - b; }), runs = [], i, r, where = new Map();
    for (i = 0; i < ord.length; i++) { r = runs[runs.length - 1]; if (r && ord[i] - r.b <= 16 && ord[i] - r.a < 4096) r.b = ord[i]; else { r = { a: ord[i], b: ord[i], u: null }; runs.push(r); } where.set(ord[i], r); }
    for (i = 0; i < runs.length; i += 32) await Promise.all(runs.slice(i, i + 32).map(async function (x) { x.u = await S.read((x.a - 1) * G.ps, x.b * G.ps); }));
    return function (i) { var n = list[i], x = where.get(n), p = x.u.subarray((n - x.a) * G.ps, (n - x.a + 1) * G.ps); if (n < 1 || p.length < G.ps) throw fail(DAMAGED + ' (page ' + n + ')'); return p; };
  }
  /** Every record of a tree in order, one page at a time: the list of tables, and tables stored WITHOUT ROWID. onRecord(bytes, rowid) returns true to stop. */
  async function walk(S, G, root, onRecord) {
    var stop = false, count = 0;
    async function cell(p, o, index) { var a = varintAt(p, o), id = 0, b; o += a[1]; if (!index) { b = varintAt(p, o); id = b[0]; o += b[1]; } var max = index ? Math.floor((G.U - 12) * 64 / 255) - 23 : G.U - 35; if (a[0] <= max && o + a[0] > G.ps) throw fail(DAMAGED); stop = (await onRecord(a[0] <= max ? p.subarray(o, o + a[0]) : await overflow(S, G, p, o, a[0], index), id)) === true; }
    async function visit(n, depth) {
      if (depth > 20 || ++count > S.size / G.ps + 1) throw fail(DAMAGED);
      var p = await pageAt(S, G, n), h = n === 1 ? 100 : 0, t = p[h], c = be16(p, h + 3), i, o, leaf = t === 13 || t === 10; if (!leaf && t !== 5 && t !== 2 || h + 12 + 2 * c > G.ps + 4) throw fail(DAMAGED + ' (page ' + n + ')');
      for (i = 0; i < c && !stop; i++) { o = be16(p, h + (leaf ? 8 : 12) + 2 * i); if (!leaf) { await visit(be32(p, o), depth + 1); o += 4; if (stop) return; } if (t !== 5) await cell(p, o, t !== 13); }
      if (!leaf && !stop) await visit(be32(p, h + 8), depth + 1);
    }
    await visit(root, 0);
  }
  function decoderFor(enc) { return new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8', { ignoreBOM: true }); }

  /* ---- CREATE TABLE text: columns, the row number column, keys, links, defaults ---- */
  function tokens(sql) {
    var out = [], i = 0, n = sql.length, c, j, s, end;
    while (i < n) {
      c = sql[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '-' && sql[i + 1] === '-') { j = sql.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
      if (c === '/' && sql[i + 1] === '*') { j = sql.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
      if (c === '"' || c === "'" || c === '`' || c === '[') { end = c === '[' ? ']' : c; s = ''; j = i + 1; for (; j < n; j++) { if (sql[j] === end) { if (end !== ']' && sql[j + 1] === end) { s += end; j++; continue; } break; } s += sql[j]; } out.push({ t: s, q: c }); i = j + 1; continue; }
      j = i; while (j < n && /[A-Za-z0-9_$.\u0080-\uffff]/.test(sql[j])) j++;
      if (j === i) j++; else if (/^[0-9.]+[eE]$/.test(sql.slice(i, j)) && /[+-]/.test(sql[j] || '')) { j++; while (j < n && /[0-9]/.test(sql[j])) j++; }
      s = sql.slice(i, j); out.push({ t: s, q: '', u: s.toUpperCase() }); i = j;
    }
    return out;
  }
  function is(tok, word) { return !!tok && !tok.q && tok.u === word; }
  function group(k, i) { var d = 0, j = i; for (; j < k.length; j++) { if (is(k[j], '(')) d++; else if (is(k[j], ')') && --d === 0) break; } return j; }   // index of the bracket that closes the one at i
  function nameList(k, a, b) { var out = [], first = true, i; for (i = a; i < b; i++) { if (is(k[i], ',')) first = true; else if (first) { out.push(k[i].t); first = false; } } return out; }
  function reference(k, i) { var r = { to: k[i + 1] ? k[i + 1].t : '', toColumns: null }, e; if (is(k[i + 2], '(')) { e = group(k, i + 2); r.toColumns = nameList(k, i + 3, e); } return r; }
  function affinity(type) { var u = type.toUpperCase(); return /INT/.test(u) ? 'number' : /CHAR|CLOB|TEXT/.test(u) ? 'text' : !u || /BLOB/.test(u) ? '' : 'number'; }
  function realText(v) {   // a number with a point or an exponent as SQLite writes it into a text column: always with a point (1e3 -> '1000.0', 1e21 -> '1.0e+21')
    if (!v) return '0.0'; if (!isFinite(v)) return v < 0 ? '-Inf' : 'Inf';
    var m = /^(-?)(\d)(?:\.(\d+))?e([-+]\d+)$/.exec(v.toExponential()), d = m[2] + (m[3] || ''), e = +m[4];
    if (e < -4 || e > 16) return m[1] + d[0] + '.' + (d.slice(1) || '0') + 'e' + (e < 0 ? '-' : '+') + (Math.abs(e) < 10 ? '0' : '') + Math.abs(e);
    if (e < 0) return m[1] + '0.' + '0'.repeat(-e - 1) + d; while (d.length <= e) d += '0'; return m[1] + d.slice(0, e + 1) + '.' + (d.slice(e + 1) || '0');
  }
  function defaultOf(k, i, type) {   // the constant after DEFAULT, as the column would hold it; undefined when it is not a plain constant
    var a = affinity(type), sign = 1, x, v; while (is(k[i], '(')) i++; while (is(k[i], '-') || is(k[i], '+')) { if (is(k[i], '-')) sign = -sign; i++; } x = k[i]; if (!x) return undefined;
    if (x.q) { v = x.t; return a === 'number' && /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(v) ? Number(v) : v; }
    if (x.u === 'NULL') return null; if (x.u === 'TRUE') v = 1; else if (x.u === 'FALSE') v = 0; else if (/^(\d|\.\d)/.test(x.t)) v = sign * Number(x.t); else return undefined;
    return a !== 'text' ? v : /^\d+$/.test(x.t) ? String(BigInt(x.t) * BigInt(sign)) : x.u === 'TRUE' || x.u === 'FALSE' || /^0x/i.test(x.t) ? String(v) : realText(v);
  }
  var RULE = /^(CONSTRAINT|PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES|GENERATED|AS)$/;
  function readCreate(t) {   // fills in t from t.sql
    var k = tokens(t.sql), i = 0, a, b, parts = [], d = 0, s, j, cols = [], key = null, desc = false, inline = -1;
    while (i < k.length && !is(k[i], '(')) i++; if (i >= k.length) return false; a = i; b = group(k, a); s = [];
    for (i = a + 1; i < b; i++) { if (is(k[i], '(')) d++; else if (is(k[i], ')')) d--; if (d === 0 && is(k[i], ',')) { parts.push(s); s = []; } else s.push(k[i]); } parts.push(s);
    t.links = []; t.withoutRowid = false; for (i = b + 1; i < k.length; i++) if (is(k[i], 'WITHOUT')) t.withoutRowid = true;
    parts.forEach(function (p) {
      var i = 0, c, type = [], e, r; if (!p.length) return;
      if (!p[0].q && /^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)$/.test(p[0].u)) {
        if (is(p[0], 'CONSTRAINT')) i = 2;
        if (is(p[i], 'PRIMARY')) { e = group(p, i + 2); key = nameList(p, i + 3, e); }
        else if (is(p[i], 'FOREIGN')) { e = group(p, i + 2); r = reference(p, e + 1); r.from = nameList(p, i + 3, e); t.links.push(r); }
        return;
      }
      c = { name: p[0].t, type: '', def: null, stored: true };
      for (i = 1; i < p.length && !(!p[i].q && RULE.test(p[i].u)); i++) { if (is(p[i], '(')) { e = group(p, i); type.push(p.slice(i, e + 1).map(function (x) { return x.t; }).join('')); i = e; } else type.push(p[i].t); }
      c.type = type.join(' ');
      for (; i < p.length; i++) {
        if (is(p[i], '(')) { i = group(p, i); continue; }
        if (is(p[i], 'PRIMARY')) { key = [c.name]; inline = cols.length; desc = is(p[i + 2], 'DESC'); }
        else if (is(p[i], 'REFERENCES')) { r = reference(p, i); r.from = [c.name]; t.links.push(r); }
        else if (is(p[i], 'DEFAULT')) { c.def = defaultOf(p, i + 1, c.type); if (is(p[i + 1], '(')) i = group(p, i + 1); else i++; }
        else if (is(p[i], 'AS')) { e = group(p, i + 1); c.stored = is(p[e + 1], 'STORED'); i = e; }
      }
      cols.push(c);
    });
    t.key = key; t.computed = cols.filter(function (c) { return !c.stored; }).map(function (c) { return c.name; }); cols = cols.filter(function (c) { return c.stored; }); if (!cols.length) return false;
    t.columns = cols.map(function (c) { return c.name; }); t.types = cols.map(function (c) { return c.type; }); t._def = cols.map(function (c) { return c.def; }); t._alias = -1;
    function at(name) { for (j = 0; j < cols.length; j++) if (cols[j].name.toLowerCase() === name.toLowerCase()) return j; return -1; }
    if (!t.withoutRowid && key && key.length === 1 && (inline < 0 || !desc)) { j = at(key[0]); if (j >= 0 && cols[j].type.toUpperCase() === 'INTEGER') t._alias = j; }
    t._order = null; if (t.withoutRowid && key) { t._order = []; key.forEach(function (n) { var c = at(n); if (c >= 0 && t._order.indexOf(c) < 0) t._order.push(c); }); cols.forEach(function (c, n) { if (t._order.indexOf(n) < 0) t._order.push(n); }); }   // such tables store their key first
    return true;
  }
  /** Links a file does not declare, found from column names alone: a column named like another table's key, or <table>_id for a key named id. Guesses, for tables with no declared links. */
  function guessLinks(tables) {
    function lc(x) { return x.toLowerCase(); } function one(x) { return lc(x).replace(/ies$/, 'y').replace(/s$/, ''); }
    var out = [];
    tables.forEach(function (t) {
      if (t.links.length) return; var own = (t.key || []).map(lc).join('\n'), have = {}; t.columns.forEach(function (c) { have[lc(c)] = c; });
      tables.forEach(function (p) {
        if (p === t || !p.key) return; var k = p.key.map(lc), from = null;
        if (k.join('\n') !== 'id' && k.join('\n') !== own && k.every(function (c) { return have[c]; })) from = k.map(function (c) { return have[c]; });
        else if (k.length === 1 && k[0] === 'id') [one(p.name) + '_id', one(p.name) + 'id', lc(p.name) + '_id', lc(p.name) + 'id'].some(function (c) { if (have[c]) from = [have[c]]; return !!from; });
        if (from) out.push({ table: t.name, from: from, to: p.name, toColumns: p.key.slice(), guess: true });
      });
    });
    return out;
  }

  /* ---- one part of a table -> pieces of columns (runs in a helper or on the page) ---- */
  var ENG = { wasm: null, plain: null };
  function engine(plain) { if (!plain) { if (!ENG.wasm) ENG.wasm = wasmEngine(); if (ENG.wasm) return ENG.wasm; } return ENG.plain || (ENG.plain = plainEngine()); }
  /** job: { G, root, leaves | null (WITHOUT ROWID), nc, alias, want: [column numbers in stored order], limit, plain }. -> [{ n, cols: [{ f, num, kinds, text, ends, blob, blobEnds }] }] */
  async function readPart(S, job) {
    var E = engine(job.plain), k = E === ENG.wasm ? 'wasm' : 'plain'; ENG[k] = null;   // this call has the engine to itself: it waits for the file in between, and another call starting meanwhile makes its own
    try { return await readWith(E, S, job); } finally { ENG[k] = ENG[k] || E; }
  }
  async function readWith(E, S, job) {
    var G = job.G, nc = job.nc, cap = Math.max(256, Math.min(65536, Math.floor(24 * MB / (nc * 17)))), pg = E.setup(G.ps, G.U, nc, job.alias < 0 ? 0xffffffff : job.alias, 1, E.base), out = [], left = job.limit, ov = 0, BP = Math.max(1, Math.floor(4 * MB / G.ps)), at, n, page, i, st, p0, c0, list, first, mem, pl, whole, next = null;
    pg = E.base + nc * cap * 17 + nc * 12 + 64; E.need(pg); pg = E.setup(G.ps, G.U, nc, job.alias < 0 ? 0xffffffff : job.alias, cap, E.base);
    function flush() {
      var n = Math.min(E.rows(), left), piece = { n: n, cols: [] }; if (!n) { E.reset(); return; }
      job.want.forEach(function (c) {
        var f = E.flags(c), o = { f: f }, a, tb = E.text_bytes(c), bb = E.blob_bytes(c), z, b = (ov + 15) & ~15, ends = (b + Math.max(tb, bb) + 15) & ~15;
        if (f & 2) { a = E.num_ptr(c); o.num = E.buf().slice(a, a + n * 8); }
        if (f & 28 && (f & (f - 1) & 31)) { a = E.kind_ptr(c); o.kinds = E.buf().slice(a, a + n); }   // more than one kind of value
        if (f & 12) E.need(ends + E.rows() * 4);
        if (f & 4) { E.gather(c, 2, b, ends, G.enc === 1 ? 1 : 2); if (E.flags(c) & 64) { E.gather(c, 2, b, ends, 0); o.bad = true; } o.ends = E.buf().slice(ends, ends + n * 4); o.text = E.buf().slice(b, b + tb); }
        if (f & 8) { E.gather(c, 3, b, ends, 0); z = E.buf().slice(ends, ends + n * 4); o.blobEnds = z; o.blob = E.buf().slice(b, b + bb); }
        piece.cols.push(o);
      });
      out.push(piece); left -= n; E.reset();
    }
    if (!job.leaves) {
      ov = pg; await walk(S, G, job.root, function (b) {
        if (ov + b.length > pg + 16 * MB && E.rows()) { flush(); ov = pg; } E.need(ov + b.length); new Uint8Array(E.buf(), ov, b.length).set(b);
        st = E.record(ov, b.length, 0, 0); if (st === 1) { flush(); if (left <= 0) return true; whole = b; ov = pg; new Uint8Array(E.buf(), ov, b.length).set(whole); st = E.record(ov, b.length, 0, 0); } if (st) throw fail(DAMAGED);
        ov += b.length; return E.rows() >= left;
      });
      flush(); return out;
    }
    if (left < Infinity) BP = Math.min(BP, 16);
    for (at = 0; at < job.leaves.length && left > 0; at += n) {
      n = Math.min(BP, job.leaves.length - at); list = job.leaves.slice(at, at + n); page = await (next || readMany(S, G, list)); next = null;
      if (S.blob && left === Infinity && at + n < job.leaves.length) { next = readMany(S, G, job.leaves.slice(at + n, at + n + BP)); next.catch(function () {}); }   // the next stretch is read while this one is worked on
      ov = pg + n * G.ps; E.need(ov + 64); mem = new Uint8Array(E.buf()); first = n;
      for (i = 0; i < n; i++) { mem.set(page(i), pg + i * G.ps); if (list[i] === 1) first = i; }
      page = null; p0 = c0 = 0;
      for (;;) {
        st = E.scan(pg, n, p0, c0, first); if (st === 0) break; if (st === 2) throw fail(DAMAGED + ' (page ' + list[E.at_page()] + ')');
        p0 = E.at_page(); c0 = E.at_cell(); if (st === 1) { flush(); ov = pg + n * G.ps; if (left <= 0) break; continue; }
        i = pg + p0 * G.ps; pl = await overflow(S, G, new Uint8Array(E.buf()).slice(i, i + G.ps), E.ov_off(), E.ov_len(), false);
        if (ov + pl.length > pg + n * G.ps + 64 * MB && E.rows()) { flush(); ov = pg + n * G.ps; if (left <= 0) break; }
        E.need(ov + pl.length); new Uint8Array(E.buf(), ov, pl.length).set(pl); if (E.record(ov, pl.length, E.ov_lo(), E.ov_hi())) throw fail(DAMAGED); ov += pl.length; c0++;
      }
      flush();
    }
    return out;
  }

  /* ---- helpers (Web Workers) ---- */
  var POOL = [], nextId = 1;
  function helperBody() {   // runs inside a helper; SqliteOpen is this file's code loaded there
    var line = Promise.resolve();   // one job after the other: a job waits for the file in between, and a second one starting meanwhile would write into the same memory
    onmessage = function (e) {
      var m = e.data; line = line.then(function () { return SqliteOpen._readPart(SqliteOpen._source(m.src), m.job); }).then(function (r) {
        var tr = []; r.forEach(function (p) { p.cols.forEach(function (c) { ['num', 'kinds', 'text', 'ends', 'blob', 'blobEnds'].forEach(function (k) { if (c[k]) tr.push(c[k]); }); }); }); postMessage({ id: m.id, r: r }, tr);
      }, function (err) { postMessage(err && err.noRoom ? { id: m.id, lost: true } : { id: m.id, err: String(err && err.message || err) }); });
    };
  }
  function planHelpers(keep, cap) {   // default helper count, the core-plan rule (modules/core-plan 1.0): real cores (threads / 2 from 8 threads up) minus keep,
    // at most half of the memory at 256 MB a helper (memory unknown: 4 GB), at most cap, at least 1. A count the caller gives still wins.
    var nav = typeof navigator === 'object' && navigator || {}, t = Math.floor(+nav.hardwareConcurrency) || 4, c = t >= 8 ? Math.ceil(t / 2) : t, m = +nav.deviceMemory || 4;
    return Math.max(1, Math.min(c - (keep || 0), Math.floor(m * 2), cap || 8));
  }
  function helperCount(o) { return Math.max(1, Math.min(o && o.workers >= 0 && o.workers !== undefined && o.workers !== null ? Math.floor(o.workers) : planHelpers(typeof navigator === 'object' && navigator && /^Apple/.test(navigator.vendor || '') ? 2 : 1, 8), 64)); }   // one core stays free: the browser's own file reading and the page need it (WebKitGTK: 506 ms with 3 helpers, 746 with 4, on 4 cores)
  var IDLE = { ms: 5000, timer: 0, busy: 0 };
  function idleClose() { if (IDLE.timer) clearTimeout(IDLE.timer); IDLE.timer = 0; if (IDLE.busy || !POOL.length || !(IDLE.ms < Infinity)) return; IDLE.timer = setTimeout(closeHelpers, IDLE.ms); if (IDLE.timer && IDLE.timer.unref) IDLE.timer.unref(); }   // a helper left idle lets its memory go
  function canHelp(o) { return !!(o && o.spawn) || typeof Worker === 'function' && typeof URL === 'function' && !!URL.createObjectURL; }
  function makeHelper(o) {
    var code = 'var SqliteOpen=(' + SELF_SRC + ')("");(' + helperBody.toString() + ')();', url, h = { wait: {} };
    if (o && o.spawn) h.w = o.spawn(code); else { url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); h.w = new Worker(url); URL.revokeObjectURL(url); }
    h.w.onmessage = function (e) { var r = h.wait[e.data.id]; delete h.wait[e.data.id]; if (r) r(e.data); };
    h.w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); h.dead = true; Object.keys(h.wait).forEach(function (i) { var r = h.wait[i]; delete h.wait[i]; r({ lost: true }); }); };
    return h;
  }
  function warm(n, o) { n = n || helperCount(o); if (o && o.idleMs !== undefined) IDLE.ms = o.idleMs; POOL = POOL.filter(function (h) { return !h.dead; }); if (canHelp(o)) while (POOL.length < n) POOL.push(makeHelper(o)); idleClose(); return POOL.length; }
  function closeHelpers() { if (IDLE.timer) clearTimeout(IDLE.timer); IDLE.timer = 0; POOL.forEach(function (h) { h.w.terminate(); h.w.onerror({}); }); POOL = []; }
  function ask(h, msg, give) { return new Promise(function (ok) { if (h.dead) return ok({ lost: true }); var id = nextId++; msg.id = id; h.wait[id] = ok; try { h.w.postMessage(msg, give); } catch (e) { delete h.wait[id]; ok({ lost: true }); } }); }

  /** What each helper reads from: the picked file itself, or, for bytes in memory, a copy of the stretch that holds its pages (a Blob of everything when the pages lie scattered). */
  function sources(S, G, shares) {
    if (S.blob) return shares.map(function () { return S.blob; });
    var span = 0, own = 0, r = shares.map(function (l) { var a = Infinity, b = 0, i; for (i = 0; i < l.length; i++) { if (l[i] < a) a = l[i]; if (l[i] > b) b = l[i]; } a = Math.max(0, (a - 1) * G.ps); b = Math.min(S.size, (b + 64) * G.ps); span += Math.max(0, b - a); own += (l.length + 64) * G.ps; return [a, b]; });
    if (span > own * 1.5) { S.blob = new Blob([S.bytes]); return shares.map(function () { return S.blob; }); }
    return r.map(function (x) { return { part: new Uint8Array(S.bytes.subarray(x[0], x[1])), from: x[0], size: S.size }; });
  }

  /* ---- pieces -> a table ---- */
  function column(name, declared, def, pieces, k, count, enc) {   // k: this column's place in every piece
    var f = 0, col = { name: name, declared: declared, type: 'text', values: null, get: null }, vals = null, at = 0, starts = [], hasDef = def !== null, dec, strs = [];
    pieces.forEach(function (p) { f |= p.cols[k].f; starts.push(at); at += p.n; });
    if (f & 16 && hasDef) f |= def === undefined ? 0 : typeof def === 'number' ? 2 : 4;
    if (f & 32) col.inexact = true;   // whole numbers beyond 2^53 were rounded to the nearest number JavaScript can hold
    if (f & 16 && def === undefined) col.unknownDefault = true;
    col.type = (f & 14) === 2 ? 'number' : (f & 14) === 8 ? 'blob' : f & 8 || (f & 6) === 6 ? 'mixed' : 'text';
    function strOf(i) { var t = pieces[i].cols[k].text; if (strs[i] === undefined) { dec = dec || decoderFor(enc); strs[i] = dec.decode(t); } return strs[i]; }
    function fill(v, i, r0, r1, at) {   // rows [r0, r1) of piece i into v from place at
      var c = pieces[i].cols[k], kd = c.kinds && new Uint8Array(c.kinds), one = c.f & 31, only = one === 1 ? 0 : one === 2 ? 1 : one === 4 ? 2 : one === 8 ? 3 : 4, num = c.num && new Float64Array(c.num), e = c.ends && new Uint32Array(c.ends), be = c.blobEnds && new Uint32Array(c.blobEnds), s = '', exact = true, r, q, a, u, size = 0, shift = enc === 1 ? 0 : 1;
      if (e && c.bad) { exact = false; shift = 0; u = new Uint8Array(c.text); dec = dec || decoderFor(enc); }   // some text here is not valid: cell by cell, wrong bytes become U+FFFD
      else if (e) { s = strOf(i); size = e[e.length - 1] >> shift; if (s.length < size) throw fail('text did not decode to its length'); }
      a = r0 ? (e ? e[r0 - 1] >> shift : 0) : 0;
      for (r = r0; r < r1; r++) {
        q = kd ? kd[r] : one === 3 ? (num[r] === num[r] ? 1 : 0) : only;   // a piece with only numbers and empty cells comes without the list of kinds: the empty ones are NaN
        if (q === 2) { v[at++] = exact ? s.substring(a, e[r] >> shift) : dec.decode(u.subarray(a, e[r] - (enc === 1 ? 0 : (e[r] - a) & 1))); }
        else v[at++] = q === 1 ? num[r] : q === 3 ? new Uint8Array(c.blob, r ? be[r - 1] : 0, be[r] - (r ? be[r - 1] : 0)).slice() : q === 4 && hasDef && def !== undefined ? def : null;
        if (e) a = e[r] >> shift;
      }
      return at;
    }
    if (col.type === 'number') {
      vals = new Float64Array(count); pieces.forEach(function (p, i) { var c = p.cols[k], v = vals.subarray(starts[i], starts[i] + p.n), kd, r; if (c.num) v.set(new Float64Array(c.num)); else v.fill(NaN); if (c.f & 16 && typeof def === 'number') { kd = c.kinds && new Uint8Array(c.kinds); for (r = 0; r < p.n; r++) if (!kd || kd[r] === 4) v[r] = def; } });
      col.values = vals; col.get = function (r) { var x = vals[r]; return x !== x ? null : x; }; pieces.forEach(function (p) { p.cols[k] = null; }); return col;
    }
    Object.defineProperty(col, 'values', { enumerable: true, configurable: true, get: function () { if (!vals) { var v = new Array(count), at = 0, i; for (i = 0; i < pieces.length; i++) { at = fill(v, i, 0, pieces[i].n, at); strs[i] = undefined; } vals = v; pieces = null; strs = null; } return vals; } });
    col.get = function (r) { if (vals) return vals[r]; if (!(r >= 0 && r < count)) return undefined; var i = starts.length - 1, v = [null]; while (starts[i] > r) i--; fill(v, i, r - starts[i], r - starts[i] + 1, 0); return v[0]; };
    return col;
  }
  function pick(want, names) {
    if (want === undefined || want === null) return names.map(function (n, i) { return i; });
    if (typeof want === 'function') return names.map(function (n, i) { return i; }).filter(function (i) { return want(names[i], i); });
    return (Array.isArray(want) ? want : [want]).map(function (w) { var i = typeof w === 'number' ? w : names.indexOf(w); if (!(i >= 0 && i < names.length)) throw fail('no column named ' + w); return i; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, b) { return a - b; });
  }

  /** What kind of file is this, from its first bytes? 'sqlite', or the name of a kind that people mix up with it, or ''. */
  function kindOf(h) {
    var s = '', i; for (i = 0; i < Math.min(h.length, 16); i++) s += String.fromCharCode(h[i]);
    if (s === MAGIC) return 'sqlite'; if (s.slice(8, 12) === 'DUCK') return 'DuckDB database'; if (s.slice(0, 4) === 'PK\x03\x04') return 'zip file'; if (h[0] === 0x1f && h[1] === 0x8b) return 'gzip file';
    if (h[0] === 0x28 && h[1] === 0xb5 && h[2] === 0x2f && h[3] === 0xfd) return 'zstd file'; if (s.slice(0, 4) === 'PAR1') return 'Parquet file'; if (/^\x00\x01\x00\x00Standard (J|A)/.test(s)) return 'Access database'; return '';
  }
  async function sniff(input) { return kindOf(await source(input).read(0, 16)); }

  async function open(input, opts) {
    opts = opts || {}; var S = source(input), h, kind, G, db, dec, list = [], cols5, names = {};
    h = await S.read(0, 100); kind = kindOf(h);
    if (kind !== 'sqlite') throw fail(kind ? 'this is a ' + kind + ', not an SQLite database' : S.size ? 'this is not an SQLite database (or it is encrypted)' : 'the file is empty');
    if (S.blob && S.size <= 8 * MB) { S = source(new Uint8Array(await S.blob.arrayBuffer())); }   // small: one read, no helpers
    G = { ps: be16(h, 16) === 1 ? 65536 : be16(h, 16), U: 0, enc: be32(h, 56) || 1 }; G.U = G.ps - h[20];
    if (h.length < 100 || G.ps < 512 || G.ps & (G.ps - 1) || G.U < 480 || G.enc > 3) throw fail(DAMAGED);
    dec = decoderFor(G.enc);
    await walk(S, G, 1, function (b) {   // sqlite_schema: type, name, tbl_name, rootpage, sql
      var a = varintAt(b, 0), o = a[1], d = a[0], row = [], t, l, v, i; while (o < a[0]) { t = varintAt(b, o); o += t[1]; t = t[0]; l = t >= 12 ? (t - 12) >> 1 : t === 5 ? 6 : t === 6 || t === 7 ? 8 : t < 5 ? t : 0; v = null; if (t >= 13 && t & 1) v = dec.decode(b.subarray(d, d + l)); else if (t >= 1 && t <= 6) { v = 0; for (i = 0; i < l; i++) v = v * 256 + b[d + i]; } else if (t === 9) v = 1; row.push(v); d += l; }
      list.push(row);
    });
    db = { pageSize: G.ps, encoding: ['', 'UTF-8', 'UTF-16LE', 'UTF-16BE'][G.enc], wal: h[18] === 2, tables: [], views: [] };
    list.forEach(function (r) {
      if (r[0] === 'view') db.views.push(r[1]);
      if (r[0] !== 'table' || !(r[3] > 0) || !r[4] || /^sqlite_/i.test(r[1])) return;
      var t = { name: r[1], columns: [], types: [], key: null, links: [], withoutRowid: false, computed: [], sql: r[4] }; if (!readCreate(t)) return;
      Object.defineProperty(t, '_root', { value: r[3] }); ['_def', '_alias', '_order'].forEach(function (k) { var v = t[k]; delete t[k]; Object.defineProperty(t, k, { value: v }); }); names[t.name.toLowerCase()] = t; db.tables.push(t);
    });
    db.guessLinks = function () { return guessLinks(db.tables); };
    /** Reads one table (its name, or its place in db.tables). */
    db.read = async function (which, o) {
      o = Object.assign({}, opts, o); var t = typeof which === 'number' ? db.tables[which] : db.tables.filter(function (x) { return x.name === which; })[0] || names[String(which).toLowerCase()]; if (!t) throw fail('no table named ' + which);
      var want = pick(o.columns, t.columns), stored = want.map(function (c) { return t._order ? t._order.indexOf(c) : c; }), limit = o.limit >= 0 && o.limit !== undefined && o.limit !== null ? Math.floor(o.limit) : Infinity, leaves = t.withoutRowid ? null : await leavesOf(S, G, t._root), n = 0, parts = null, shares, i, per, jobs, count = 0, used = 0;
      function job(l) { return { G: G, root: t._root, leaves: l, nc: t.columns.length, alias: t._alias, want: stored, limit: limit, plain: !!o.plain }; }
      if (limit === 0) parts = [];
      if (!parts && leaves && limit === Infinity && canHelp(o) && leaves.length * G.ps >= (o.minBytes === undefined ? 2 * MB : o.minBytes)) n = Math.min(helperCount(o), leaves.length);
      if (n > 1) {
        IDLE.busy++; warm(n, o); shares = []; per = leaves.length / n; for (i = 0; i < n; i++) shares.push(leaves.slice(Math.round(i * per), Math.round((i + 1) * per)));
        jobs = sources(S, G, shares).map(function (x, i) { return ask(POOL[i], { src: x, job: job(shares[i]) }, x.part ? [x.part.buffer] : []); });
        jobs = await Promise.all(jobs); IDLE.busy--; idleClose(); if (jobs.every(function (m) { return m.r; })) { parts = [].concat.apply([], jobs.map(function (m) { return m.r; })); used = n; }   // anything else: read here, so an error reads the same
      }
      if (!parts) parts = await readPart(S, job(leaves));
      parts.forEach(function (p) { count += p.n; });
      var out = { name: t.name, names: want.map(function (c) { return t.columns[c]; }), count: count, workers: used, columns: null };
      out.columns = want.map(function (c, k) { return column(t.columns[c], t.types[c], t._def[c], parts, k, count, G.enc); });
      out.toRows = function () { var rows = new Array(count), v = out.columns.map(function (c) { return c.values; }), num = out.columns.map(function (c) { return c.type === 'number'; }), r, j, x, y, pq = out.names.indexOf('__proto__'); for (r = 0; r < count; r++) { x = {}; for (j = 0; j < v.length; j++) { y = v[j][r]; if (j === pq) Object.defineProperty(x, out.names[j], { value: num[j] && y !== y ? null : y, enumerable: true, writable: true, configurable: true }); else x[out.names[j]] = num[j] && y !== y ? null : y; } rows[r] = x; } return rows; };
      return out;
    };
    return db;
  }

  return { version: '0.1.5', open: open, sniff: sniff, guessLinks: guessLinks, warm: warm, closeHelpers: closeHelpers, _readPart: readPart, _source: source, _tokens: tokens, _hasWasm: function () { return !!wasmEngine(); } };
}));
