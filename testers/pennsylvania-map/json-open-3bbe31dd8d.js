/*! json-open.js: part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root). */
(function (root, factory) {
  var api = factory(factory.toString());
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JsonOpen = api;
}(typeof self !== 'undefined' ? self : this, function (SELF_SRC) {
  'use strict';
/*!
 * json-open.js: read JSON lines, or a JSON list of objects, into typed columns, with background helpers. No row objects are made.
 * Version 0.1.6 (API 0)
 *
 *   var t = await JsonOpen.open(file);                       // a picked File, a Blob, bytes or text -> { names, count, columns: [{ name, type, values, get(row) }], toRows() }
 *   t.columns[0].values;                                     // Float64Array for numbers (NaN where a row has none), else an array
 *   await JsonOpen.open(file, { rows: 'result.items' });     // where the list is, when it sits inside a bigger object (found by itself otherwise)
 *   JsonOpen.closeHelpers();                                 // lets the background helpers go
 *
 * Column types: 'number' (Float64Array), 'text', 'boolean', 'json' (a list inside a row, as its JSON text), 'mixed' (each value as it is). A key inside an inner object is a column of its own: trip.km.
 */
  var MB = 1048576, STEP = 4 * MB, PAD = 64;
  var B64 = /*WASM:jo:BEGIN*/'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IAZ+fCINQiCIfCIMVg0AQQAhASALIAxSDQBBASEBIAogDUIghiARQv////8Pg4QiDFYNACAFpyAKIAxRcSEBCwJAAkAgCyAJVA0AQQAhCAJAIAsgCVINACAKIBBCIIYgDkL/////D4OEIgtUDQEgBacgCiALUXEhCAsgASAIckUNAQtCAUJ/IAEbIAV8IgVC/////////weDIgpQDQEgBUI0iCIJpyIBQc13akGIf0kNAQJAAkAgAUH1B0kNACAAQrQIIAl9Qv////8Pg4YhDCAAIAlCjPj//w98Qv////8Pg4ghCwwBCyAAQvQHIAl9Qv////8Pg4YhC0IAIQwgAUH0B0YNAEIAIQwgACAJQsz4//8PfEL/////D4OIQgBSDQILIApCAYYiCkL/////////D3wiCUL/////D4MiDSAHfiIQQiCIIAlCIIgiCSAHfnwiD0IgiCAJIAZ+fCAPQv////8PgyANIAZ+fCIOQiCIfCEJQQEhAQJAIAsgCkKBgICAgICAEIQiCkL/////D4MiDSAHfiIRQiCIIApCIIgiCiAHfnwiD0IgiCAKIAZ+fCAPQv////8PgyANIAZ+fCINQiCIfCIKVg0AQQAhASALIApSDQBBASEBIAwgDUIghiARQv////8Pg4QiClYNACAFpyAMIApRcSEBCwJAIAsgCVQNAEEAIQgCQCALIAlSDQAgDCAOQiCGIBBC/////w+DhCILVA0BIAWnIAwgC1FxIQgLIAEgCHJBAUYNACAFvyEEDAELQgFCfyABGyAFfCIFQv////////8HgyIKUA0BIAVCNIgiCaciAUHNd2pBiH9JDQECQAJAIAFB9QdJDQAgAEK0CCAJfUL/////D4OGIQwgACAJQoz4//8PfEL/////D4OIIQsMAQsgAEL0ByAJfUL/////D4OGIQtCACEMIAFB9AdGDQBCACEMIAAgCULM+P//D3xC/////w+DiEIAUg0CCyAKQgGGIgpC/////////w98IglC/////w+DIg0gB34iEEIgiCAJQiCIIgkgB358Ig9CIIggCSAGfnwgD0L/////D4MgDSAGfnwiDkIgiHwhCUEBIQECQCALIApCgYCAgICAgBCEIgpC/////w+DIg0gB34iEUIgiCAKQiCIIgogB358Ig9CIIggCiAGfnwgD0L/////D4MgDSAGfnwiDUIgiHwiClYNAEEAIQEgCyAKUg0AQQEhASAMIA1CIIYgEUL/////D4OEIgpWDQAgBacgDCAKUXEhAQsCQCALIAlUDQBBACEIAkAgCyAJUg0AIAwgDkIghiAQQv////8Pg4QiC1QNASAFpyAMIAtRcSEICyABIAhyQQFGDQAgBb8hBAwBC0IBQn8gARsgBXwiBUL/////////B4MiClANASAFQjSIIgmnIgFBzXdqQYh/SQ0BAkACQCABQfUHSQ0AIABCtAggCX1C/////w+DhiEMIAAgCUKM+P//D3xC/////w+DiCELDAELIABC9AcgCX1C/////w+DhiELQgAhDCABQfQHRg0AQgAhDCAAIAlCzPj//w98Qv////8Pg4hCAFINAgsgCkIBhiIJQv////////8PfCIAQv////8PgyIKIAd+Ig9CIIggAEIgiCIAIAd+fCINQiCIIAAgBn58IA1C/////w+DIAogBn58Ig1CIIh8IQBBASEBAkAgCyAJQoGAgICAgIAQhCIJQv////8PgyIKIAd+IhBCIIggCUIgiCIJIAd+fCIHQiCIIAkgBn58IAdC/////w+DIAogBn58IgZCIIh8IgdWDQBBACEBIAsgB1INAEEBIQEgDCAGQiCGIBBC/////w+DhCIHVg0AIAWnIAwgB1FxIQELIAsgAFQNAUEAIQNBACEIAkAgCyAAUg0AIAwgDUIghiAPQv////8Pg4QiAFQNAiAFpyAMIABRcSEICyABIAhyQQFGDQEgBb8hBAsgAiAEOQMAQQEhAwsgAwsL6AIBAEGACAvgAgAAAAAAAPA/AAAAAAAAJEAAAAAAAABZQAAAAAAAQI9AAAAAAACIw0AAAAAAAGr4QAAAAACAhC5BAAAAANASY0EAAAAAhNeXQQAAAABlzc1BAAAAIF+gAkIAAADodkg3QgAAAKKUGm1CAABA5ZwwokIAAJAexLzWQgAANCb1awxDAIDgN3nDQUMAoNiFVzR2QwDITmdtwatDAD2RYORY4UNAjLV4Ha8VRFDv4tbkGktEktVNBs/wgEQAAAAAAAAAAAEAAAAAAAAACgAAAAAAAABkAAAAAAAAAOgDAAAAAAAAECcAAAAAAACghgEAAAAAAEBCDwAAAAAAgJaYAAAAAAAA4fUFAAAAAADKmjsAAAAAAOQLVAIAAAAA6HZIFwAAAAAQpdToAAAAAKByThgJAAAAQHoQ81oAAACAxqR+jQMAAADBb/KGIwAAAIpdeEVjAQAAZKeztuANAADoiQQjx4o='/*WASM:jo:END*/;
  function fail(m) { return new Error('json-open: ' + m); }
  var WHY = { 2: 'the JSON is broken', 4: 'the rows are not objects ({ ... })', 6: 'there are too many different keys', 7: 'the objects are nested too deep', 8: 'the file ends in the middle of a row; it may be cut short' };
  function why(code, at) { return fail(WHY[code] + (at === undefined ? '' : ' (near byte ' + at + ')')); }

  /* ---- bytes in ---- */
  function source(input) {   // -> { size, read(from, to) -> bytes (or a promise), blob, bytes }
    if (input && input.part) return { size: input.size, bytes: input.part, read: function (a, b) { return input.part.subarray(a - input.from, b - input.from); } };   // a helper's share of bytes held in memory
    if (input && input.gz) return unzipped(input.gz, input.feed);
    if (typeof Blob === 'function' && input instanceof Blob) return { size: input.size, blob: input, read: function (a, b) { return input.slice(a, b).arrayBuffer().then(function (x) { return new Uint8Array(x); }); } };
    if (typeof input === 'string') input = new TextEncoder().encode(input);
    var u = input instanceof ArrayBuffer ? new Uint8Array(input) : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : null;
    if (!u) throw new TypeError('json-open: give a File, a Blob, bytes or text');
    return { size: u.length, bytes: u, read: function (a, b) { return u.subarray(a, Math.min(b, u.length)); } };
  }
  /** The unpacked bytes of a .gz file, handed to the browser's unpacker in stretches of step bytes. WebKit gives everything at the very end when it gets the whole file at once. */
  function fed(blob, step) {
    var ds = new DecompressionStream('gzip'), w = ds.writable.getWriter();
    (async function () { var at = 0, next = blob.slice(0, step).arrayBuffer(), c; while (at < blob.size) { c = await next; at += step; if (at < blob.size) { next = blob.slice(at, at + step).arrayBuffer(); next.catch(function () {}); } await w.write(new Uint8Array(c)); } await w.close(); }()).catch(function (e) { w.abort(e).catch(function () {}); });
    return ds.readable;
  }
  /** A .gz file as a source that is unpacked while it is read: front to back only, its size not known before the end (read then gives fewer bytes). */
  function unzipped(blob, feed) {
    var rd = (feed ? fed(blob, feed) : blob.stream().pipeThrough(new DecompressionStream('gzip'))).getReader(), hold = [], pos = 0, have = 0, over = false;
    async function more() { var r; try { r = await rd.read(); } catch (e) { throw fail('the .gz file is damaged, or made of several parts (zip-open reads those)'); } if (r.done) over = true; else { hold.push(r.value); have += r.value.length; } }
    function take(n, keep) { var out = keep && (hold.length && hold[0].length >= n ? null : new Uint8Array(n)), at = 0, c, k; while (n > 0) { c = hold[0]; k = Math.min(n, c.length); if (keep) { if (!out) out = c.subarray(0, k); else out.set(c.subarray(0, k), at); } at += k; n -= k; have -= k; pos += k; if (k === c.length) hold.shift(); else hold[0] = c.subarray(k); } return out || new Uint8Array(0); }
    return { size: Infinity, stream: true, next: async function () { while (!hold.length && !over) await more(); var c = hold.shift(); if (c) { have -= c.length; pos += c.length; } return c; }, peek: async function (n) { while (have < n && !over) await more(); var u = take(Math.min(have, n), true); if (u.length) { hold.unshift(u); have += u.length; pos -= u.length; } return u; }, finish: async function () { while (!over) { take(have); await more(); } },
      read: async function (a, b) { while (pos + have < a && !over) { take(have); await more(); } take(Math.min(have, a - pos)); while (have < b - a && !over) await more(); return take(Math.min(have, b - a), true); } };
  }
  function ws(c) { return c === 32 || c === 10 || c === 13 || c === 9; }
  /** Index after the JSON value that starts at i, or -1 when it goes on past the end. */
  function past(u, i, n) {
    var d = 0, c; for (; i < n; i++) { c = u[i]; if (c === 34) { for (i++; i < n && u[i] !== 34; i++) if (u[i] === 92) i++; if (i >= n) return -1; if (!d) return i + 1; } else if (c === 123 || c === 91) d++; else if (c === 125 || c === 93) { if (!d) return i; if (--d === 0) return i + 1; } else if (!d && (c === 44 || ws(c))) return i; }
    return -1;
  }
  function skip(u, i, n) { while (i < n && ws(u[i])) i++; return i; }
  function textOf(u) { return new TextDecoder('utf-8', { ignoreBOM: true }).decode(u); }
  /** Finds the list of rows inside an object: by its path ('result.items'), or the first list of objects at the top level. -> { at: index behind '[', name } or null */
  function listIn(u, i, n, path) {
    var key, e, v; i = skip(u, i + 1, n);
    while (i < n && u[i] === 34) {
      e = past(u, i, n); if (e < 0) return null; try { key = JSON.parse(textOf(u.subarray(i, e))); } catch (x) { return null; } i = skip(u, e, n); if (u[i] !== 58) return null; i = skip(u, i + 1, n);
      if (path) { if (key === path[0]) return u[i] === 91 && path.length === 1 ? { at: i + 1, name: key } : u[i] === 123 && path.length > 1 ? listIn(u, i, n, path.slice(1)) : null; }
      else if (u[i] === 91) { v = skip(u, i + 1, n); if (u[v] === 123) return { at: i + 1, name: key }; }
      i = past(u, i, n); if (i < 0) return null; i = skip(u, i, n); if (u[i] !== 44) return null; i = skip(u, i + 1, n);
    }
    return null;
  }
  /** Looks at the start of the file. -> { from: where the rows begin, sep: 2 (rows one after another) or 3 (inside a list), name, cut: the bytes from the end of one row to the first key of the next (to cut the file at), or null } */
  function layout(u, whole, path) {
    var n = u.length, i = 0, out = { from: 0, sep: 2, name: '', cut: null }, a, b, c, l, k; if (u[0] === 0xEF && u[1] === 0xBB && u[2] === 0xBF) i = 3; i = skip(u, i, n);
    if (i >= n) throw fail('the file is empty');
    if (path) { l = u[i] === 123 && listIn(u, i, n, path); if (!l) { if (!whole) return { more: true }; throw fail('no list of rows at ' + path.join('.')); } out.from = l.at; out.sep = 3; out.name = path.join('.'); }
    else if (u[i] === 91) { out.from = i + 1; out.sep = 3; }
    else if (u[i] === 123) {
      a = past(u, i, n); if (a > 0) a = skip(u, a, n); out.from = i;
      if (a < 0 || (whole && a >= n)) { l = listIn(u, i, n, null); if (l) { out.from = l.at; out.sep = 3; out.name = l.name; } else if (!whole) return { more: true }; }   // one big object: the rows are in a list inside it
    }
    else throw fail(kindOf(u) ? 'this is a ' + kindOf(u) + ', not JSON' : 'this is not JSON rows (they start with { or [)');
    a = skip(u, out.from, n); if (u[a] === 123) { a = past(u, a, n); if (a > 0) { b = skip(u, a, n); if (out.sep === 3 && u[b] === 44) b = skip(u, b + 1, n); if (u[b] === 123) { c = skip(u, b + 1, n); k = u[c] === 34 ? past(u, c, n) : -1; if (k > 0 && k - a < 400) out.cut = u.slice(a - 1, k); } } }
    return out;
  }
  function kindOf(h) {
    var s = '', i; for (i = 0; i < Math.min(h.length, 16); i++) s += String.fromCharCode(h[i]);
    if (s.slice(0, 4) === 'PK\x03\x04') return 'zip file'; if (h[0] === 0x1f && h[1] === 0x8b) return 'gzip file'; if (h[0] === 0x28 && h[1] === 0xb5 && h[2] === 0x2f && h[3] === 0xfd) return 'zstd file';
    if (s.slice(0, 4) === 'PAR1') return 'Parquet file'; if (s.slice(0, 15) === 'SQLite format 3') return 'SQLite database'; if (s.slice(0, 4) === '%PDF') return 'PDF'; if (/^\s*</.test(s)) return 'web page or XML file'; return '';
  }
  function findLast(u, pat, end) { var i = end - pat.length, j, m = pat.length, f = pat[0]; for (;;) { if (i < 0) return -1; i = u.lastIndexOf(f, i); if (i < 0) return -1; for (j = 1; j < m && u[i + j] === pat[j]; j++); if (j === m) return i; i--; } }
  function findBytes(u, pat, from) { var i = from, j, m = pat.length, f = pat[0]; for (;;) { i = u.indexOf(f, i); if (i < 0 || i + m > u.length) return -1; for (j = 1; j < m && u[i + j] === pat[j]; j++); if (j === m) return i; i++; } }

  /* ---- one part of the rows -> pieces of columns (runs in a helper or on the page) ----
     A piece: { n, paths: [[key, inner key, ...]], cols: [null (only empty so far) | { f, num, kinds, text, ends, bad } | { f, vals }] }. f: bit k = the column holds kind k (0 nothing, 1 number, 2 text, 3 true, 4 false, 5 list), bit 5 a whole number beyond 2^53. */
  var MOD = null, ENG = null;
  function bytesOf64(s) { if (typeof Buffer === 'function' && typeof atob !== 'function') return new Uint8Array(Buffer.from(s, 'base64')); var b = atob(s), u = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function engine() {
    if (MOD === null) { try { MOD = new WebAssembly.Module(bytesOf64(B64)); } catch (e) { MOD = false; } }
    if (!MOD) return null; if (ENG) return ENG; var x; try { x = Object.assign({}, new WebAssembly.Instance(MOD, {}).exports); } catch (e) { if (SELF_SRC) return null; e = new Error('no room for WebAssembly'); e.noRoom = true; throw e; }   // no room (Chromium allows about 125 WebAssembly memories in a tab): the page goes on in plain JavaScript, a helper hands its work back to the page
    x.base = x.__heap_base.value; x.buf = function () { return x.memory.buffer; };
    x.need = function (end) { var have = x.memory.buffer.byteLength; if (end > have) x.memory.grow(Math.ceil((end - have) / 65536)); }; return ENG = x;
  }
  /** A whole .gz file: its first part shows how the rows lie, then the same stream is read on. */
  async function readUnzipped(S, job) {
    var win, u, L, r; for (win = MB; ; win *= 16) {
      u = await S.peek(win); if (u.length > 1 && ((u[0] === 0xFF && u[1] === 0xFE) || (u[0] === 0xFE && u[1] === 0xFF))) { u = await S.read(0, Infinity); S = source(new TextDecoder(u[0] === 0xFF ? 'utf-16le' : 'utf-16be').decode(u)); u = S.bytes; win = Infinity; }
      L = layout(u, u.length < win, job.path); if (!L.more) break;
    }
    r = await readPart(S, { from: L.from, to: S.size, sep: L.sep, last: true, plain: job.plain }); r.name = L.name; return r;
  }
  /** Unpacks a .gz file and cuts it between two rows into pieces of about job.cut bytes for other helpers. give(piece) may return a promise to wait for. -> { count, name }, or { no: true } when the file cannot be cut. */
  async function cutUnzipped(S, job, give) {
    var win, u, L, n = 0, k, count = 0, buf = new Uint8Array(job.cut + MB), rest, c;
    for (win = MB; ; win *= 16) { u = await S.peek(win); if (u.length > 1 && ((u[0] === 0xFF && u[1] === 0xFE) || (u[0] === 0xFE && u[1] === 0xFF))) return { no: true }; L = layout(u, u.length < win, job.path); if (!L.more) break; }
    if (!L.cut) return { no: true }; u = null; await S.read(0, L.from);
    function piece(len, last) { return give({ k: count, src: { part: buf, from: 0, size: len }, job: { from: 0, to: len, sep: count++ ? L.sep === 2 ? 2 : 1 : L.sep, last: last } }); }
    while ((c = await S.next())) {
      if (n + c.length > buf.length) { rest = new Uint8Array(n + c.length + job.cut); rest.set(buf.subarray(0, n)); buf = rest; } buf.set(c, n); n += c.length;
      if (n >= job.cut && (k = findLast(buf, L.cut, n) + 1) > 0) { rest = new Uint8Array(Math.max(job.cut + MB, n - k + job.cut)); rest.set(buf.subarray(k, n)); await piece(k, false); buf = rest; n -= k; }
    }
    await piece(n, true); return { count: count, name: L.name };
  }
  /** job: { from, to, sep, last, plain }. The rows from byte from to byte to; last: the end of the file is in it, otherwise it has to end exactly between two rows. */
  async function readPart(S, job) {
    if (job.gz) return readUnzipped(S, job);
    var E = job.plain ? null : engine(); if (!E) return plainPart(S, job);
    ENG = null; try { return await readWith(E, S, job); } finally { ENG = ENG || E; }   // this call has the engine to itself: it waits for the file in between, and another call starting meanwhile makes its own
  }
  async function readWith(E, S, job) {
    var out = [], ncap = 32, IN = 0, SCR, OUT, room = Math.min(STEP, job.to - job.from) + 65536, at = job.from, have = 0, sep = job.sep, dec = new TextDecoder('utf-8', { ignoreBOM: true }), paths = [[]], st, p, chunk, next, i;
    function place(keep) {   // the grid, then the bytes, the scratch space and the room to lay columns out; keep: bytes that move along
      var cap = Math.max(256, Math.min(65536, Math.floor(24 * MB / (ncap * 17)))), size = ncap * cap * 17 + 65536 * 8 + 64; E.need(E.base + size); IN = E.setup(ncap, cap, E.base);
      SCR = (IN + room + PAD + 15) & ~15; OUT = (SCR + room + PAD + 15) & ~15; E.need(OUT + room); if (keep) new Uint8Array(E.buf(), IN, keep.length).set(keep);
    }
    function held(from) { return new Uint8Array(E.buf(), from, IN + have - from).slice(); }
    function flush() {
      var n = E.rows(), nn = E.nodes(), h = E.hard(), piece = { n: n, paths: [], cols: [] }, i, c, r, q, f, o, w, buf, tb; if (!n) return;
      for (i = paths.length; i < nn; i++) paths.push(paths[E.node_par(i)].concat(dec.decode(new Uint8Array(E.buf(), E.node_key(i), E.node_len(i)))));
      if (h) { q = new Uint32Array(E.buf(), E.hard_ptr(), h * 2).slice(); for (i = 0; i < h; i++) { c = q[i * 2]; r = q[i * 2 + 1]; if (new Uint8Array(E.buf(), E.kind_ptr(c) + r, 1)[0] === 6) E.set_num(c, r, Number(dec.decode(new Uint8Array(E.buf(), E.cell_ptr(c, r), E.cell_len(c, r))))); } }
      w = (OUT + have + 15) & ~15; E.need(Math.max(w + n * 4, OUT + n * 8));
      for (i = 1; i < nn; i++) {
        c = E.node_col(i) >>> 0; if (c === 0xffffffff) { piece.paths.push(paths[i]); piece.cols.push(null); continue; }   // only null so far, or only inner keys; listed all the same, to keep the order of first sight
        f = E.flags(c); o = { f: f }; piece.paths.push(paths[i]); piece.cols.push(o); buf = E.buf();
        if (f & 2) { E.nums(c, OUT); o.num = buf.slice(OUT, OUT + n * 8); }
        if (f & 63 & ((f & 63) - 1)) { r = E.kind_ptr(c); o.kinds = buf.slice(r, r + n); }   // more than one kind of value
        if (f & 36) { tb = E.gather(c, OUT, w, 1); if (E.wrong()) { tb = E.gather(c, OUT, w, 0); o.bad = true; } o.ends = buf.slice(w, w + n * 4); o.text = buf.slice(OUT, OUT + tb); }
      }
      out.push(piece); E.reset();
    }
    E.forget(); place(null);
    for (;;) {
      if (at < job.to) {
        p = Math.min(job.to, at + STEP); chunk = await (next || S.read(at, p)); if (chunk.length < p - at) { if (!S.stream) throw why(8); p = at + chunk.length; job = Object.assign({}, job, { to: p }); } next = null;
        if ((S.blob || S.stream) && p < job.to) { next = S.read(p, Math.min(job.to, p + STEP)); next.catch(function () {}); }   // the next stretch is read while this one is worked on
        if (have + chunk.length > room) { room = Math.max(have + chunk.length + 65536, Math.floor(room * 1.5)); place(held(IN)); }
        new Uint8Array(E.buf(), IN + have, chunk.length).set(chunk); have += chunk.length; at = p; chunk = null;
      }
      p = IN;
      for (;;) {
        st = E.scan(p, IN + have, sep, SCR); sep = E.sep(); p = E.pos(); flush();
        if (st === 3) { chunk = held(p); have = chunk.length; ncap *= ncap < 512 ? 4 : 2; place(chunk); chunk = null; p = IN; }
        else if (st !== 1) break;
      }
      if (st === 5) { if (!job.last) throw fail('part'); if (S.stream) { if (next) await next; await S.finish(); } return out; }
      if (st !== 0 && st !== 8) throw why(st, st === 6 ? undefined : at - (IN + have - p));
      if (at >= job.to) { if (st === 8 || (sep !== 2 && (job.last || sep !== 1))) throw why(8); return out; }
      if (st === 0) have = 0; else { i = IN + have - p; new Uint8Array(E.buf()).copyWithin(IN, p, p + i); have = i; }
    }
  }
  /** The same answers without WebAssembly: each key and value goes through JSON.parse. */
  async function plainPart(S, job) {
    var u = await S.read(job.from, job.to), n = u.length, i = 0, sep = job.sep, out = [], piece, map, e, off = job.from;
    function start() { piece = { n: 0, paths: [], cols: [] }; map = new Map(); }
    function done() { if (piece.n) { piece.cols.forEach(function (c, j) { if (!c.f) piece.cols[j] = null; else { while (c.vals.length < piece.n) c.vals.push(null); if (c.none || c.vals.indexOf(null) >= 0) c.f |= 1; } }); out.push(piece); } start(); }
    function value(a, b) { try { return JSON.parse(textOf(u.subarray(a, b))); } catch (x) { throw why(2, off + a); } }
    function put(path, a, b) {   // one value into its column
      var c = u[a], id = path.join('\u0000'), col = map.get(id), k, v, r = piece.n; if (!col) { col = { f: 0, vals: [] }; map.set(id, col); piece.paths.push(path); piece.cols.push(col); }
      if (c === 123 || c === 91) { value(a, b); v = textOf(u.subarray(a, b)); k = 5; } else { v = value(a, b); k = v === null ? 0 : typeof v === 'number' ? 1 : v === true ? 3 : v === false ? 4 : typeof v === 'string' ? 2 : -1; if (k < 0) throw why(2, off + a); }
      if (k === 2 && /[\ud800-\udfff]/.test(v)) v = new TextDecoder('utf-8', { ignoreBOM: true }).decode(new TextEncoder().encode(v));
      if (k === 1 && Math.abs(v) > 9007199254740992 && !/[.eE]/.test(textOf(u.subarray(a, b)))) col.f |= 128;
      while (col.vals.length < r) col.vals.push(null); if (k) col.f |= 1 << k; col.vals[r] = k ? v : null;
    }
    function object(i, end, path, depth) {   // i: behind the opening brace; end: index of the closing one
      var a, b, key, p; if (depth > 100) throw why(7, off + i); i = skip(u, i, end); if (i === end && !depth) return;
      for (;;) {
        if (u[i] !== 34) throw why(2, off + i); b = past(u, i, end); if (b < 0) throw why(2, off + i); key = value(i, b); i = skip(u, b, end); if (u[i] !== 58) throw why(2, off + i); a = skip(u, i + 1, end); if (a >= end) throw why(2, off + a);
        b = past(u, a, end); if (b < 0) b = end; if (b === a) throw why(2, off + a); p = path.concat(key);
        if (u[a] === 123 && skip(u, a + 1, b) < b - 1) { if (!map.has(p.join('\u0000'))) { map.set(p.join('\u0000'), e = { f: 0, vals: [], none: true }); piece.paths.push(p); piece.cols.push(e); } if (u[b - 1] !== 125) throw why(2, off + b - 1); object(a + 1, b - 1, p, depth + 1); } else put(p, a, b);
        i = skip(u, b, end); if (i === end) return; if (u[i] !== 44) throw why(2, off + i); i = skip(u, i + 1, end);
      }
    }
    start();
    for (;;) {
      i = skip(u, i, n); if (i >= n) break;
      if (sep === 1) { if (u[i] === 93) { if (!job.last) throw fail('part'); done(); return out; } if (u[i] !== 44) throw why(2, off + i); i++; sep = 0; continue; }
      if (sep === 3 && u[i] === 93) { if (!job.last) throw fail('part'); return out; }
      if (u[i] !== 123) throw why(4, off + i); e = past(u, i, n); if (e < 0) throw why(8); var from = i, to = e; if (u[to - 1] !== 125) throw why(2, off + to - 1); object(from + 1, to - 1, [], 0); piece.n++; i = to; if (sep !== 2) sep = 1; if (piece.n === 65536) done();
    }
    if (sep !== 2 && (job.last || sep !== 1)) throw why(8); done(); return out;
  }
  /* ---- helpers (Web Workers) ---- */
  var POOL = [], nextId = 1;
  function helperBody() {   // runs inside a helper; JsonOpen is this file's code loaded there
    var going = {};
    var line = Promise.resolve();   // one job after the other: a job waits for the file in between, and a second one starting meanwhile would write into the same memory
    onmessage = function (e) {
      var m = e.data, out = 0, wake = null, stop = false; if (m.go) { if (going[m.go]) going[m.go](m.stop); return; }
      if (m.job.cut) {   // unpack and give the pieces away; at most 16 of them on their way at once
        going[m.id] = function (end) { out--; stop = stop || end; if (wake) { wake(); wake = null; } };
        JsonOpen._cutUnzipped(JsonOpen._source(m.src), m.job, function (p) { if (stop) throw new Error('stopped'); out++; postMessage({ id: m.id, piece: p }, [p.src.part.buffer]); if (out >= 16) return new Promise(function (ok) { wake = ok; }); }).then(function (r) { delete going[m.id]; postMessage({ id: m.id, end: r }); }, function (err) { delete going[m.id]; postMessage({ id: m.id, err: String(err && err.message || err) }); }); return;
      }
      line = line.then(function () { return JsonOpen._readPart(JsonOpen._source(m.src), m.job); }).then(function (r) {
        var tr = []; r.forEach(function (p) { p.cols.forEach(function (c) { ['num', 'kinds', 'text', 'ends'].forEach(function (k) { if (c && c[k]) tr.push(c[k]); }); }); }); postMessage({ id: m.id, r: r, name: r.name }, tr);
      }, function (err) { postMessage(err && err.noRoom ? { id: m.id, lost: true } : { id: m.id, err: String(err && err.message || err) }); });
    };
  }
  function planHelpers(keep, cap) {   // default helper count, the core-plan rule (modules/core-plan 1.0): real cores (threads / 2 from 8 threads up) minus keep,
    // at most half of the memory at 256 MB a helper (memory unknown: 4 GB), at most cap, at least 1. A count the caller gives still wins.
    var nav = typeof navigator === 'object' && navigator || {}, t = Math.floor(+nav.hardwareConcurrency) || 4, c = t >= 8 ? Math.ceil(t / 2) : t, m = +nav.deviceMemory || 4;
    return Math.max(1, Math.min(c - (keep || 0), Math.floor(m * 2), cap || 8));
  }
  function APPLE() { return typeof navigator === 'object' && !!navigator && /^Apple/.test(navigator.vendor || ''); }
  function helperCount(o) { return Math.max(1, Math.min(o && o.workers >= 0 && o.workers !== undefined && o.workers !== null ? Math.floor(o.workers) : planHelpers(APPLE() ? 2 : 1, 8), 64)); }   // one core stays free: the browser's own file reading and the page need it (WebKitGTK: 506 ms with 3 helpers, 746 with 4, on 4 cores)
  var IDLE = { ms: 5000, timer: 0, busy: 0 };
  function idleClose() { if (IDLE.timer) clearTimeout(IDLE.timer); IDLE.timer = 0; if (IDLE.busy || !POOL.length || !(IDLE.ms < Infinity)) return; IDLE.timer = setTimeout(closeHelpers, IDLE.ms); if (IDLE.timer && IDLE.timer.unref) IDLE.timer.unref(); }   // a helper left idle lets its memory go
  function canHelp(o) { return !!(o && o.spawn) || typeof Worker === 'function' && typeof URL === 'function' && !!URL.createObjectURL; }
  function makeHelper(o) {
    var code = 'var JsonOpen=(' + SELF_SRC + ')("");(' + helperBody.toString() + ')();', url, h = { wait: {} };
    if (o && o.spawn) h.w = o.spawn(code); else { url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); h.w = new Worker(url); URL.revokeObjectURL(url); }
    h.w.onmessage = function (e) { var r = h.wait[e.data.id]; delete h.wait[e.data.id]; if (r) r(e.data); };
    h.w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); h.dead = true; Object.keys(h.wait).forEach(function (i) { var r = h.wait[i]; delete h.wait[i]; r({ lost: true }); }); };
    return h;
  }
  function warm(n, o) { n = n || helperCount(o); if (o && o.idleMs !== undefined) IDLE.ms = o.idleMs; POOL = POOL.filter(function (h) { return !h.dead; }); if (canHelp(o)) while (POOL.length < n) POOL.push(makeHelper(o)); idleClose(); return POOL.length; }
  function closeHelpers() { if (IDLE.timer) clearTimeout(IDLE.timer); IDLE.timer = 0; POOL.forEach(function (h) { h.w.terminate(); h.w.onerror({}); }); POOL = []; }
  function ask(h, msg, give) { return new Promise(function (ok) { if (h.dead) return ok({ lost: true }); var id = nextId++; msg.id = id; h.wait[id] = ok; try { h.w.postMessage(msg, give); } catch (e) { delete h.wait[id]; ok({ lost: true }); } }); }

  /** A .gz file with n helpers: the first unpacks it and cuts it between rows, the others read the pieces while it goes on. The pieces pass through the page, unread and not copied (a direct line between helpers was slower in Firefox). -> { r, name, n }, or null: one helper has to do it. */
  function unzipMany(blob, path, n, opts) {
    warm(n, opts); var H = POOL.slice(0, n), load = H.map(function () { return 0; }), got = [], done = 0, end = null, id = nextId++, over = false;
    return new Promise(function (ok) {
      function finish(r) { if (over) return; over = true; delete H[0].wait[id]; if (!r) try { H[0].w.postMessage({ go: id, stop: true }); } catch (e) { } ok(r); }
      function check() { if (end && done === end.count) finish({ r: [].concat.apply([], got), name: end.name, n: n }); }
      H[0].wait[id] = function on(m) {
        if (over) return; if (m.lost || m.err || (m.end && m.end.no)) return finish(null); if (m.end) { end = m.end; return check(); }
        var p = m.piece, b = 1, i; H[0].wait[id] = on; for (i = 2; i < n; i++) if (load[i] < load[b]) b = i; load[b]++;
        ask(H[b], { src: p.src, job: p.job }, [p.src.part.buffer]).then(function (a) { if (over) return; if (!a.r) return finish(null); load[b]--; got[p.k] = a.r; done++; H[0].w.postMessage({ go: id }); check(); });
      };
      if (H[0].dead) return finish(null); try { H[0].w.postMessage({ id: id, src: { gz: blob, feed: APPLE() ? 262144 : 0 }, job: { path: path, cut: 2 * MB } }); } catch (e) { finish(null); }
    });
  }
  /* ---- pieces -> a table ---- */
  function column(name, cells, sizes, count) {   // cells: this column in every piece, or undefined / null where the piece has no value for it
    var f = 0, col = { name: name, type: 'text', values: null, get: null }, vals = null, starts = [], at = 0, dec, strs = [], kindsHeld;
    cells.forEach(function (c, i) { if (c) f |= c.f; starts.push(at); at += sizes[i]; });
    kindsHeld = (f & 2 ? 1 : 0) + (f & 4 ? 1 : 0) + (f & 24 ? 1 : 0) + (f & 32 ? 1 : 0); col.type = kindsHeld > 1 ? 'mixed' : f & 2 ? 'number' : f & 24 ? 'boolean' : f & 32 ? 'json' : 'text';
    if (f & 128) col.inexact = true;   // whole numbers beyond 2^53 were rounded to the nearest number JavaScript can hold
    if (col.type === 'number') {
      vals = new Float64Array(count); cells.forEach(function (c, i) { var v = vals.subarray(starts[i], starts[i] + sizes[i]), r; if (!c || !(c.num || c.vals)) v.fill(NaN); else if (c.num) v.set(new Float64Array(c.num)); else for (r = 0; r < v.length; r++) v[r] = c.vals[r] === null ? NaN : c.vals[r]; cells[i] = null; });
      col.values = vals; col.get = function (r) { var x = vals[r]; return x !== x ? null : x; }; return col;
    }
    function fill(v, i, r0, r1, at) {   // rows [r0, r1) of piece i into v from place at
      var c = cells[i], r, kd, only, num, e, u, s, a = 0, q; if (!c) { for (r = r0; r < r1; r++) v[at++] = null; return at; } if (c.vals) { for (r = r0; r < r1; r++) v[at++] = c.vals[r]; return at; }
      kd = c.kinds && new Uint8Array(c.kinds); only = 31 - Math.clz32(c.f & 63); num = c.num && new Float64Array(c.num); e = c.ends && new Uint32Array(c.ends);
      if (e) { dec = dec || new TextDecoder('utf-8', { ignoreBOM: true }); if (c.bad) u = new Uint8Array(c.text); else { s = strs[i]; if (s === undefined) s = strs[i] = dec.decode(c.text); } a = r0 ? e[r0 - 1] : 0; }   // bad: some text here is not valid UTF-8, so cell by cell
      for (r = r0; r < r1; r++) { q = kd ? kd[r] : only; v[at++] = q === 2 || q === 5 ? (u ? dec.decode(u.subarray(a, e[r])) : s.substring(a, e[r])) : q === 1 ? num[r] : q === 3 ? true : q === 4 ? false : null; if (e) a = e[r]; }
      return at;
    }
    Object.defineProperty(col, 'values', { enumerable: true, configurable: true, get: function () { if (!vals) { var v = new Array(count), at = 0, i; for (i = 0; i < cells.length; i++) { at = fill(v, i, 0, sizes[i], at); strs[i] = undefined; } vals = v; cells = strs = null; } return vals; } });
    col.get = function (r) { if (vals) return vals[r]; if (!(r >= 0 && r < count)) return undefined; var i = starts.length - 1, v = [null]; while (starts[i] > r) i--; fill(v, i, r - starts[i], r - starts[i] + 1, 0); return v[0]; };
    return col;
  }
  function both(a, b, n) { var x = column('', [a], [n], n), y = column('', [b], [n], n), v = new Array(n), r, q; for (r = 0; r < n; r++) { q = y.get(r); v[r] = q === null ? x.get(r) : q; } return { f: a.f | b.f | 1, vals: v }; }   // two keys with different broken bytes that read the same
  function table(pieces, used, name) {
    var count = 0, sizes = [], where = new Map(), order = [], inner = new Set(), names = new Set(), out;
    pieces.forEach(function (p, i) {
      sizes.push(p.n); count += p.n;
      p.paths.forEach(function (path, k) { var id = path.join('\u0000'), w = where.get(id), j; if (!w) { w = { path: path, id: id, cells: new Array(pieces.length).fill(null), some: false }; where.set(id, w); order.push(w); for (j = 1; j < path.length; j++) inner.add(path.slice(0, j).join('\u0000')); } w.cells[i] = w.cells[i] && p.cols[k] ? both(w.cells[i], p.cols[k], p.n) : p.cols[k] || w.cells[i]; if (p.cols[k]) w.some = true; });
    });
    order = order.filter(function (w) { return w.some || !inner.has(w.id); });   // a key that is null in some rows and an object in others is no column of its own
    out = { names: [], count: count, workers: used, from: name, columns: order.map(function (w) { var n = w.path.join('.'), base = n, k = 2; while (names.has(n)) n = base + '_' + k++; names.add(n); return column(n, w.cells, sizes, count); }) };
    out.names = out.columns.map(function (c) { return c.name; });
    out.toRows = function () { var rows = new Array(count), v = out.columns.map(function (c) { return c.values; }), num = out.columns.map(function (c) { return c.type === 'number'; }), r, j, x, y, pq = out.names.indexOf('__proto__'); for (r = 0; r < count; r++) { x = {}; for (j = 0; j < v.length; j++) { y = v[j][r]; if (j === pq) Object.defineProperty(x, out.names[j], { value: num[j] && y !== y ? null : y, enumerable: true, writable: true, configurable: true }); else x[out.names[j]] = num[j] && y !== y ? null : y; } rows[r] = x; } return rows; };
    return out;
  }

  /** Reads the rows into columns. opts: rows (where the list is: 'result.items'), workers, minBytes, idleMs, plain, spawn. */
  async function open(input, opts) {
    opts = opts || {}; var S = source(input), path = opts.rows ? Array.isArray(opts.rows) ? opts.rows : String(opts.rows).split('.') : null, h = await S.read(0, Math.min(S.size, 4)), win, L, n, cuts, i, u, k, per, jobs, res, used = 0, pieces;
    if (h[0] === 0x1f && h[1] === 0x8b) {   // .gz: unpacked and read at the same time, in helpers from 256 KB up; nothing is copied between threads and the page stays free
      if (typeof DecompressionStream !== 'function') throw fail('this browser cannot unpack .gz files'); u = S.blob || new Blob([S.bytes]); jobs = { gz: true, path: path, plain: !!opts.plain };
      if (u.size >= (opts.minBytes === undefined ? 2 * MB : opts.minBytes) / 8 && !(typeof opts.workers === 'number' && opts.workers <= 1) && canHelp(opts)) {
        IDLE.busy++; warm(1, opts); try { n = opts.plain ? 0 : helperCount(opts); res = n > 1 ? await unzipMany(u, path, n, opts) : null; if (res) return table(res.r, res.n, res.name); warm(1, opts); res = await ask(POOL[0], { src: { gz: u }, job: jobs }); } finally { IDLE.busy--; idleClose(); }
        if (res.err) throw new Error(res.err); if (res.r) return table(res.r, 1, res.name);
      }
      res = await readPart(source({ gz: u }), jobs); return table(res, 0, res.name);
    }
    function job(a, b, first, last) { return { from: a, to: b, sep: first ? L.sep : L.sep === 2 ? 2 : 1, last: last, plain: !!opts.plain }; }
    if (S.blob && S.size <= (opts.minBytes === undefined ? 2 * MB : opts.minBytes)) S = source(await S.blob.arrayBuffer());   // small: one read, no helpers
    if (h.length > 1 && ((h[0] === 0xFF && h[1] === 0xFE) || (h[0] === 0xFE && h[1] === 0xFF))) S = source(new TextDecoder(h[0] === 0xFF ? 'utf-16le' : 'utf-16be').decode(await S.read(0, S.size)));
    for (win = MB; ; win *= 16) { u = await S.read(0, Math.min(S.size, win)); L = layout(u, win >= S.size, path); if (!L.more) break; }
    u = null; if (typeof opts.workers === 'number' && opts.workers <= 1 || !canHelp(opts) || S.size - L.from < (opts.minBytes === undefined ? 2 * MB : opts.minBytes)) n = 0; else n = helperCount(opts);
    if (n) {
      cuts = [L.from]; per = (S.size - L.from) / n;
      if (L.cut) for (i = 1; i < n; i++) { k = Math.floor(L.from + i * per); if (k <= cuts[cuts.length - 1]) continue; u = await S.read(k, Math.min(S.size, k + 65536)); h = findBytes(u, L.cut, 0); if (h < 0) { u = await S.read(k, Math.min(S.size, k + 2 * MB)); h = findBytes(u, L.cut, 0); } if (h >= 0 && k + h + 1 > cuts[cuts.length - 1]) cuts.push(k + h + 1); }
      cuts.push(S.size); n = cuts.length - 1; IDLE.busy++; warm(n, opts);
      try {
        jobs = []; for (i = 0; i < n; i++) { u = S.blob || { part: new Uint8Array(S.bytes.subarray(cuts[i], cuts[i + 1])), from: cuts[i], size: S.size }; jobs.push(ask(POOL[i], { src: u, job: job(cuts[i], cuts[i + 1], i === 0, i === n - 1) }, u.part ? [u.part.buffer] : [])); }
        res = await Promise.all(jobs); if (n > 1 && !res.every(function (m) { return m.r; }) && !res.some(function (m) { return m.lost; })) { n = 1; u = S.blob || { part: new Uint8Array(S.bytes), from: 0, size: S.size }; res = [await ask(POOL[0], { src: u, job: job(L.from, S.size, true, true) }, u.part ? [u.part.buffer] : [])]; }   // a cut that was not between two rows, or broken JSON: once more in one go, which also names the right place
      } finally { IDLE.busy--; idleClose(); }
      if (n === 1 && res[0].err) throw new Error(res[0].err);
      if (res.every(function (m) { return m.r; })) { used = n; pieces = [].concat.apply([], res.map(function (m) { return m.r; })); }
    }
    if (!pieces) pieces = await readPart(S, job(L.from, S.size, true, true));
    return table(pieces, used, L.name);
  }
  return { version: '0.1.6', open: open, warm: warm, closeHelpers: closeHelpers, _readPart: readPart, _source: source, _cutUnzipped: cutUnzipped, _hasWasm: function () { return !!engine(); } };
}));
