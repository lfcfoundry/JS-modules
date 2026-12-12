// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).
  // ================================================================ format 2 tables (since 1.0.0)
  // The format 2 code (src/v2/core.js, edit.js, stream.js) runs on the same Zstandard build as the rest of this file
  // (ZK below wraps it with zstd-kit's API) and on memory-compression (MC_MAKE, joined in by build.py). Since 1.2.1 it is
  // made on first use (v2() below), so format 1 saves and their helpers no longer pay for it; a format 2 helper worker
  // (LFCP2_WORKER set) still makes it when the file loads, which starts its job loop at once.
  var V2_ROOT = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  var V2C = null, V2E = null, V2S = null, V2_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || null;
  function v2() { if (!V2C) { V2C = v2Core(V2_ROOT, ZK, MC_MAKE(), V2_URL, function () { return '(' + jfFactory.toString() + ')()'; }); V2E = v2Edit(V2C); V2S = v2Stream(V2C); } return V2C; }
  // v2s(): made and ready for a call that answers at once (a read); since 1.2.2 init() leaves format 2 alone until it is used
  var V2_SYNC = false;
  function v2s() { v2(); if (!V2_SYNC) { V2C.initSync(); V2_SYNC = true; } return V2C; }
  if (V2_ROOT.LFCP2_WORKER) v2();
  function v2Bytes(b) {
    if (b instanceof Uint8Array) return b;
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    return null;
  }
  // isTableFile(bytes): true for a format 2 file (major 2 in the last 8 bytes, the "LFC1" mark kept so older readers refuse it cleanly)
  function isV2(b) {
    b = v2Bytes(b); if (!b || b.length < 16) return false;
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length;
    var m = dv.getUint16(n - 8, true); return dv.getUint32(n - 4, true) === 0x3143464c && (m === 2 || m === 3);   // 2.0: format 3 too
  }
  // options only the format 1 table writer has; a save that uses one keeps writing format 1 until 1.1 moves it over
  var V1_ONLY = ['views', 'geo', 'graph', 'pyramids', 'base'];   // 2.0: sortBy, keepOrder, scramble and summary are format 3 options
  function wantsV1(opts) {
    if (!opts) return false;
    if (opts.format === 1) return true;
    for (var i = 0; i < V1_ONLY.length; i++) if (opts[V1_ONLY[i]] != null && opts[V1_ONLY[i]] !== false) return true;
    return false;
  }
  // a stream file (written page group by page group) has tail flag bit 0 set; it is read by the stream reader
  function v2IsStream(b) { b = v2Bytes(b); return !!b && b.length >= 16 && (new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(b.length - 12, true) & 1) === 1; }
  function v2Keys(b, keys) {
    if (v2IsStream(b)) { var ks = v2s().head(b).cols.map(function (c) { return c.name; }); return keys ? keys.filter(function (k) { return ks.indexOf(k) >= 0; }) : ks; }
    var h = v2s().open(b); return keys ? keys.filter(function (k) { return h.cols.some(function (c) { return c.name === k; }); }) : h.cols.map(function (c) { return c.name; }); }
  function v2Cols(b, keys) {
    if (v2IsStream(b)) { var all = (v2s(), V2S).readAll(b), sel = {}, k0 = Object.keys(all); (keys || k0).forEach(function (k) { sel[k] = all[k]; }); return { n: k0.length ? all[k0[0]].length : 0, cols: sel }; }
    var h = v2s().open(b);
    if (!keys) return { n: h.rows, cols: v2s().readAll(b, h) };
    var cols = {}; for (var i = 0; i < keys.length; i++) cols[keys[i]] = v2s().read(b, keys[i], h);
    return { n: h.rows, cols: cols };
  }
  function v2Into(cols, into) {
    if (!into) return cols;
    for (var k in into) {
      var dst = into[k], src = cols[k]; if (!src || !ArrayBuffer.isView(dst) || !ArrayBuffer.isView(src)) continue;
      if (dst.length < src.length) throw new Error('LfcPack: into.' + k + ' holds ' + dst.length + ' values but the file needs ' + src.length);
      dst.set(src); cols[k] = dst.length === src.length ? dst : dst.subarray(0, src.length);
    }
    return cols;
  }
  // timestamp holders ({ kind: 'ts', unit, values, fmt }, as packBlock takes them) in format 2 (1.5.1): turned into the text
  // they stand for by the same code format 1 uses (NaN = empty), so the file is the same bytes as that text given as strings
  // Since 1.6.0 a holder whose values mostly differ (more than 40% of its first 4,096) goes on as its numbers (format 2
  // date-time encoding; the text is made only if the link search needs it), skipping the text and the parse back: the
  // same file, since that text given as strings meets the same rule
  function v2Ts(cols) {
    var o = null, k; if (!cols || typeof cols !== 'object') return cols;
    for (k in cols) if (isTsCol(cols[k])) { o = o || Object.assign({}, cols); o[k] = v2TsCol(cols[k]); }
    return o || cols;
  }
  function v2TsCol(x) {
    var f = tsForm(x), n = x.values.length, v = x.values, m = Math.min(n, 4096), seen = new Set(), i;
    var text = function () { return tsText(x, 0, n, f); };
    if (n < 64) return text();
    for (i = 0; i < m; i++) seen.add(v[i]);
    if (seen.size <= m * 0.4) return text();
    var s = null; return { dtCol: true, v: v, unit: x.unit, f: f, n: n, strs: function () { return s || (s = text()); } };   // the numbers are scaled and checked where the column is packed (a helper)
  }
  function v2Refuse(name) { return function () { throw new Error('LfcPack: ' + name + '() reads format 1 files; this is a format 2 table file. Use LfcPack.tables (open, read, readAll, head).'); }; }
  (function () {
    var old = {}, k, names = ['init', 'packColumnsParallel', 'unpackColumns', 'unpackColumnsParallel', 'unpackRows'];
    for (var i = 0; i < names.length; i++) old[names[i]] = api[names[i]];
    // init() also gets the format 2 code ready (memory-compression's WebAssembly; Zstandard is shared)
    // (1.2.1) a format 1 helper worker starts with init({ _v1: true }), which leaves format 2 unmade
    // since 1.2.2 format 2 gets ready on its first use (its WebAssembly cost every worker 10 to 20 ms); init() also readies it once it is in use
    api.init = function (opts) { return Promise.all([old.init(opts), V2C && !(opts && opts._v1) ? V2C.init() : 0]).then(function () { return api; }); };
    function v2a() { return api.init().then(function () { return v2().init(); }); }
    // packColumnsParallel(cols, opts): since 1.0.0 a format 2 file, unless opts uses a format 1 option (above) or format: 1.
    // opts.plan (one object kept per table between saves), opts.app (any JSON, kept in the start head) and opts.pairs
    // (true: the slower two-column link search, for an idle repack) are format 2 options.
    // Columns given as text bytes, dictionary ids or timestamp holders are format 1 inputs: those saves stay format 1 too.
    // Other typed number arrays (Int32Array and so on) are copied to Float64Array, which format 2 reads.
    api.packColumnsParallel = function (obj, opts) {
      if (wantsV1(opts)) return old.packColumnsParallel(obj, opts);
      var t = colTable(obj, 'packColumnsParallel'); if (t instanceof Error) return Promise.reject(t);
      var cols = {}, k, a;
      for (k in obj) {
        a = obj[k];
        if (isDictCol(a) || isTsCol(a) || isByteCol(a)) return old.packColumnsParallel(obj, opts);
        cols[k] = ArrayBuffer.isView(a) && !(a instanceof Float64Array) ? Float64Array.from(a) : a;
      }
      return v2a().then(function () { return V2C.packParallel(cols, { plan: opts && opts.plan, app: opts && opts.app, pairs: opts && opts.pairs, templates: opts && opts.templates, workers: opts && opts.workers, oldestReader: opts && opts.oldestReader, columnFacts: opts && opts.columnFacts, sortBy: opts && opts.sortBy, keepOrder: opts && opts.keepOrder, scramble: opts && opts.scramble, summary: opts && opts.summary }); });
    };
    // the column readers read both formats; a format 2 table comes back as one block holding every row
    api.unpackColumns = function (bytes, opts) {
      if (!isV2(bytes)) return old.unpackColumns(bytes, opts);
      var b = v2Bytes(bytes), keys = v2Keys(b, opts && opts.keys), r = v2Cols(b, keys);
      return [{ n: r.n, keys: keys, cols: v2Into(r.cols, opts && opts.into) }];
    };
    api.unpackColumnsParallel = function (bytes, opts) {
      if (!isV2(bytes)) return old.unpackColumnsParallel(bytes, opts);
      return v2a().then(function () {
        var b = v2Bytes(bytes), keys = v2Keys(b, opts && opts.keys), r = v2Cols(b, keys), cols = v2Into(r.cols, opts && opts.into);
        if (opts && typeof opts.onBlock === 'function') opts.onBlock({ n: r.n, keys: keys, cols: cols }, 0, 1);
        return cols;
      });
    };
    api.unpackRows = function (bytes, opts) {
      if (!isV2(bytes)) return old.unpackRows(bytes, opts);
      var b = v2Bytes(bytes), keys = v2Keys(b, opts && opts.keys), r = v2Cols(b, keys), out = new Array(r.n), i, j, o;
      for (i = 0; i < r.n; i++) { o = {}; for (j = 0; j < keys.length; j++) { var v = r.cols[keys[j]][i]; o[keys[j]] = v !== v ? null : v; } out[i] = o; }
      return out;
    };
    // 2.0: one open() for every kind of file. A format 2 or 3 file (bytes, a Blob or File, or a read function with .size)
    // opens as a table: { format, rows, size, columns(), head, facts(), labels(name), read(name), readAll(), readRows(name,
    // start, end), describe(), skipped, file() }. A format 1 file opens as before (the same object as 1.x).
    // (First version: a Blob or read function is read whole for format 2/3; range reads come with the network step.)
    var open1 = api.open;
    api.open = function (src) {
      var b = v2Bytes(src);
      function asTable(bytes) {
        return v2a().then(function () {
          var C = v2s(), h = C.open(bytes), maj = h.major;
          return {
            format: maj, rows: h.rows, size: bytes.length, skipped: h.skipped || [], oldestReader: h.oldestReader,
            columns: function () { return h.cols.map(function (c) { return c.name; }); },
            head: C.head(bytes), facts: function () { return C.facts(bytes, h); }, labels: function (name) { return C.labels(bytes, name, h); },
            read: function (name) { return C.read(bytes, name, h); }, readAll: function () { return C.readAll(bytes, h); },
            readRows: function (name, s, e) { return C.readRows(bytes, name, s, e, h); }, describe: function () { return C.describe(bytes); },
            file: function () { return C.openFile(bytes); }
          };
        });
      }
      if (b) return isV2(b) && !v2IsStream(b) ? asTable(b) : open1.apply(this, arguments);
      var size = src && typeof src.size === 'number' ? src.size : -1;
      if (size >= 24 && src && typeof src.slice === 'function' && typeof src.arrayBuffer === 'function') {
        return src.slice(size - 24, size).arrayBuffer().then(function (t) {
          var tb = new Uint8Array(t), dv = new DataView(t), m = dv.getUint16(16, true);
          if (dv.getUint32(20, true) === 0x3143464c && (m === 2 || m === 3) && !(dv.getUint32(12, true) & 1)) return src.arrayBuffer().then(function (all) { return asTable(new Uint8Array(all)); });
          return open1.call(api, src);
        });
      }
      return open1.apply(this, arguments);
    };
    // format 1 only readers refuse a format 2 file with a plain message instead of a damaged-file error
    ['unpack', 'info', 'metadata', 'stats', 'summary', 'pyramids', 'graph', 'geo', 'view', 'views', 'aggregate', 'unpackText', 'unpackTables', 'unpackRowsParallel'].forEach(function (nm) {
      var f = api[nm]; if (typeof f !== 'function') return;
      api[nm] = function (bytes) { if (isV2(bytes)) return v2Refuse(nm)(); return f.apply(this, arguments); };
    });
    // the format 2 table API (see README "Tables (format 2)")
    function v2f(o, nm) { return function () { v2s(); var t = o(); return t[nm].apply(t, arguments); }; }
    function C() { return V2C; } function E() { return V2E; } function S2() { return V2S; }
    api.tables = {
      isTableFile: isV2, isStream: v2IsStream,
      head: v2f(C, 'head'), open: v2f(C, 'open'), read: v2f(C, 'read'), readAll: v2f(C, 'readAll'), readRows: v2f(C, 'readRows'), describe: v2f(C, 'describe'), facts: v2f(C, 'facts'), labels: v2f(C, 'labels'), readOriginal: v2f(C, 'readOriginal'), sortKeys: v2f(C, 'sortKeys'),
      pack: function (cols, opts) { v2s(); return V2C.pack(v2Ts(cols), opts); },
      packParallel: function (cols, opts) { return v2a().then(function () { return V2C.packParallel(v2Ts(cols), opts); }); },
      warm: function (opts) { return v2a().then(function () { return V2C.warm(opts); }); },
      packFile: v2f(C, 'packFile'), openFile: v2f(C, 'openFile'), graphTable: v2f(C, 'graphTable'), closePool: function () { if (V2C) V2C.closePool(); },
      edit: v2f(E, 'edit'), writer: v2f(S2, 'writer'), reader: v2f(S2, 'reader'), readStream: v2f(S2, 'readAll')
    };
    Object.defineProperty(api.tables, '_core', { get: v2, enumerable: true });
    api.apiVersion = 1;
  })();
