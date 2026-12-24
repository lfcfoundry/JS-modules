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

  // ================================================================ JSON rows in format 3 (2.0)
  // A row array is split into columns: '$shape' holds each row's skeleton (keys, nesting, true/false/null, and a typed hole for
  // each leaf: '#' number, '$' text, 'j' JSON text kept whole), and each leaf path is one ordinary column (numbers or text), so
  // nested rows get word lists, links and number encodings like any table. Rows come back as JSON.parse(JSON.stringify(row)).
  // Column names are leaf paths: keys joined by '.', array places as [i]; '\' '.' '[' ']' '$' '!' in keys are escaped with '\'.
  // A path holding both numbers and text names its text column path + '$'; whole-JSON leaves are path + '!'; a row that is a
  // single value is the column '[]'. Kept whole as JSON text: a nested array or object over 64 items (4,096 at the top), a part
  // deeper than 64, and text with a lone surrogate (format 3 text is UTF-8). A leaf path held by fewer than 1 row in 8 (or
  // past the 2,048 most-held) gets no column: such leaves go, in order, into the row's JSON list in '$rest' ('r' in the shape),
  // so sparse records (health-record Observations: 207 paths, 88% empty cells) are not made into hundreds of empty columns.
  var SHAPE_COL = '$shape', REST_COL = '$rest', ROWS_RARE = 8, ROWS_MAXC = 2048, ROWS_WIDE = 64, ROWS_TOP = 4096, ROWS_DEEP = 64, OP = Object.prototype;
  var wellFormed = typeof ''.isWellFormed === 'function' ? function (s) { return s.isWellFormed(); }
    : function (s) { return !/[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/.test(s); };
  function pathKey(k) { return k === '' ? '\\0' : k.replace(/[\\.\[\]$!]/g, '\\$&'); }
  function plainObj(v) { var p = Object.getPrototypeOf(v); return (p === OP || p === null) && typeof v.toJSON !== 'function'; }
  function jsonVal(v) { var t = JSON.stringify(v); return t === undefined ? undefined : JSON.parse(t); }   // toJSON, boxed values, Maps -> what JSON keeps
  function shredRows(rows) {
    var n = rows.length, shapes = new Array(n), info = new Map(), cols = new Map(), ncol = 0, vals = [], r, sh, it, i, j, v;
    function walk(v, d, top) {   // -> shape text; leaves pushed to vals as [type, value]
      if (v === null) return 'n';
      switch (typeof v) {
        case 'number': if (v !== v || v === Infinity || v === -Infinity) return 'n'; vals.push('#', v === 0 ? 0 : v); return '#';   // -0 is 0, as in JSON text
        case 'string': if (!wellFormed(v)) { vals.push('j', JSON.stringify(v)); return 'j'; } vals.push('$', v); return '$';
        case 'boolean': return v ? 't' : 'f';
        case 'object': break;
        default: JSON.stringify(v); return 'n';   // bigint throws as JSON.stringify does
      }
      if (!Array.isArray(v) && !plainObj(v)) { v = jsonVal(v); if (v === null || typeof v !== 'object') return walk(v, d, top); }
      var lim = top ? ROWS_TOP : ROWS_WIDE, s, k, x, c = 0;
      if (d >= ROWS_DEEP) { vals.push('j', JSON.stringify(v)); return 'j'; }
      if (Array.isArray(v)) {
        if (v.length > lim) { vals.push('j', JSON.stringify(v)); return 'j'; }
        s = '['; for (k = 0; k < v.length; k++) { x = v[k]; s += (k ? ',' : '') + (x === undefined || typeof x === 'function' || typeof x === 'symbol' ? 'n' : walk(x, d + 1, false)); }
        return s + ']';
      }
      for (k in v) if (OP.hasOwnProperty.call(v, k)) c++;
      if (c > lim) { vals.push('j', JSON.stringify(v)); return 'j'; }
      s = '{'; c = 0;
      for (k in v) { if (!OP.hasOwnProperty.call(v, k)) continue; x = v[k]; if (x === undefined || typeof x === 'function' || typeof x === 'symbol') continue;
        s += (c++ ? ',' : '') + JSON.stringify(k) + ':' + walk(x, d + 1, false); }
      return s + '}';
    }
    // tw(): the same walk without building text: each row steps through a tree of shapes seen before (one node per token:
    // keys by name, the rest by symbol), and only a row that ends on a new node has its shape text made (walk above)
    function node() { return { k: null, s: null, sh: null, it: null }; }
    function sym(nd, c) { var a = nd.s || (nd.s = []), x = a[c]; return x || (a[c] = node()); }
    function keyStep(nd, k) { var m = nd.k || (nd.k = new Map()), x = m.get(k); if (!x) { x = node(); m.set(k, x); } return x; }
    function tw(v, d, top, nd) {
      if (v === null) return sym(nd, 9);
      switch (typeof v) {
        case 'number': if (v !== v || v === Infinity || v === -Infinity) return sym(nd, 9); vals.push('#', v === 0 ? 0 : v); return sym(nd, 4);
        case 'string': if (!wellFormed(v)) { vals.push('j', JSON.stringify(v)); return sym(nd, 6); } vals.push('$', v); return sym(nd, 5);
        case 'boolean': return sym(nd, v ? 7 : 8);
        case 'object': break;
        default: JSON.stringify(v); return sym(nd, 9);
      }
      if (!Array.isArray(v) && !plainObj(v)) { v = jsonVal(v); if (v === null || typeof v !== 'object') return tw(v, d, top, nd); }
      var lim = top ? ROWS_TOP : ROWS_WIDE, k, x, c = 0;
      if (d >= ROWS_DEEP) { vals.push('j', JSON.stringify(v)); return sym(nd, 6); }
      if (Array.isArray(v)) {
        if (v.length > lim) { vals.push('j', JSON.stringify(v)); return sym(nd, 6); }
        nd = sym(nd, 2); for (k = 0; k < v.length; k++) { x = v[k]; nd = x === undefined || typeof x === 'function' || typeof x === 'symbol' ? sym(nd, 9) : tw(x, d + 1, false, nd); }
        return sym(nd, 3);
      }
      var ks = Object.keys(v), nk = ks.length;   // a plain object's own keys, in for-in order
      if (nk > lim) { vals.push('j', JSON.stringify(v)); return sym(nd, 6); }
      nd = sym(nd, 0);
      for (c = 0; c < nk; c++) { k = ks[c]; x = v[k]; if (x === undefined || typeof x === 'function' || typeof x === 'symbol') continue;
        nd = tw(x, d + 1, false, keyStep(nd, k)); }
      return sym(nd, 1);
    }
    var ROOT = node();
    function slotsOf(shape) {   // the column of each leaf, in walk order (made once per shape)
      var out = [], p = 0;
      function val(path) {
        var ch = shape.charCodeAt(p), e, k;
        if (ch === 123 || ch === 91) {   // { [
          var obj = ch === 123, i = 0; p++;
          if (shape.charCodeAt(p) === (obj ? 125 : 93)) { p++; return; }
          for (;;) {
            if (obj) { e = keyEnd(shape, p); k = JSON.parse(shape.slice(p, e)); p = e + 1; val(path === null ? pathKey(k) : path + '.' + pathKey(k)); }
            else val((path === null ? '' : path) + '[' + (i++) + ']');
            ch = shape.charCodeAt(p++); if (ch !== 44) return;   // ,
          }
        }
        p++; if (ch === 35 || ch === 36 || ch === 106) out.push([path === null ? '[]' : path, shape[p - 1], p - 1]);
      }
      val(null); return out;
    }
    // pass 1: each row's shape node and its leaves (kept in one list, row by row)
    var nodes = new Array(n), off = new Uint32Array(n + 1), list = [], nd;
    for (r = 0; r < n; r++) {
      off[r] = vals.length; nd = tw(rows[r], 0, true, ROOT); nodes[r] = nd;
      if (nd.cnt === undefined) { nd.cnt = 0; nd.first = r; list.push(nd); } nd.cnt++;
    }
    off[n] = vals.length;
    // pass 2: each shape's text (made once) and how many rows hold each leaf path
    var V = vals, cnt = new Map(), q, key;
    for (i = 0; i < list.length; i++) {
      nd = list[i]; vals = []; nd.sh = walk(rows[nd.first], 0, true); nd.sl = slotsOf(nd.sh);
      for (j = 0; j < nd.sl.length; j++) { key = nd.sl[j][0] + '\u0000' + nd.sl[j][1]; cnt.set(key, (cnt.get(key) || 0) + nd.cnt); }
    }
    vals = V;
    // a path held by at least 1 row in 8 gets its own column (up to 2,048, most-held first); the rest of a row's leaves go,
    // in walk order, into one JSON list per row ('$rest'), their holes marked 'r' in the shape
    var keys = Array.from(cnt.keys()).filter(function (k2) { return cnt.get(k2) * ROWS_RARE >= n; });
    if (keys.length > ROWS_MAXC) { keys.sort(function (x, y) { return cnt.get(y) - cnt.get(x) || (x < y ? -1 : 1); }); keys.length = ROWS_MAXC; }
    var isCol = new Set(keys), REST = {}, restCol = null;
    for (i = 0; i < list.length; i++) {
      nd = list[i]; var sl = nd.sl, it2 = new Array(sl.length), shp = nd.sh, cut = [];
      for (j = 0; j < sl.length; j++) {
        key = sl[j][0] + '\u0000' + sl[j][1];
        if (!isCol.has(key)) { it2[j] = REST; cut.push(sl[j][2]); continue; }
        var c = cols.get(key);
        if (!c) { c = { path: sl[j][0], type: sl[j][1], v: sl[j][1] === '#' ? new Float64Array(n).fill(NaN) : new Array(n).fill(null) }; cols.set(key, c); ncol++; }
        it2[j] = c.v;
      }
      if (cut.length) { var t2 = '', p0 = 0; for (q = 0; q < cut.length; q++) { t2 += shp.slice(p0, cut[q]) + 'r'; p0 = cut[q] + 1; } shp = t2 + shp.slice(p0); if (!restCol) restCol = new Array(n).fill(null); }
      nd.it = it2; nd.st = shp; nd.rest = cut.length > 0;
    }
    // pass 3: the leaves into their columns
    for (r = 0; r < n; r++) {
      nd = nodes[r]; it = nd.it; shapes[r] = nd.st; var o = off[r], rs = null;
      for (j = 0; j < it.length; j++) {
        v = V[o + 2 * j + 1];
        if (it[j] !== REST) { it[j][r] = v; continue; }
        var ty = V[o + 2 * j], tx = ty === '#' ? '' + v : ty === '$' ? JSON.stringify(v) : v;
        rs = rs === null ? '[' + tx : rs + ',' + tx;
      }
      if (rs !== null) restCol[r] = rs + ']';
    }
    var out = {}; out[SHAPE_COL] = shapes; if (restCol) out[REST_COL] = restCol;
    cols.forEach(function (c) { setKey(out, colName(c.path, c.type, function (q) { return cols.has(q + '\u0000#'); }), c.v); });   // setKey: a top-level key named __proto__ stays a column
    return out;
  }
  function colName(path, type, hasNum) { return type === '#' ? path : type === 'j' ? path + '!' : hasNum(path) ? path + '$' : path; }
  function keyEnd(s, p) { var i = p + 1; for (;;) { var c = s.charCodeAt(i); if (c === 92) i += 2; else if (c === 34) return i + 1; else i++; } }
  // rowBuilder(shape, colOf): a function (row index) -> the row, made once per shape; colOf(path, type) gives the column's values
  // a key as the engine's own property-name string: a string read from the file is not one, so every object store with it
  // would look it up again (box reads in Firefox 158: 302 vs 208 ms for 1.8.4 before this)
  function atomKey(k) { var o = {}; Object.defineProperty(o, k, { value: 0, enumerable: true }); return Object.keys(o)[0]; }
  function rowBuilder(shape, colOf, ctx) {
    var p = 0;
    function val(path) {
      var ch = shape.charCodeAt(p), e, k;
      if (ch === 123) {
        var keys = [], fns = [], proto = false; p++;
        if (shape.charCodeAt(p) === 125) { p++; return function () { return {}; }; }
        for (;;) { e = keyEnd(shape, p); k = atomKey(JSON.parse(shape.slice(p, e))); p = e + 1; if (k === '__proto__') proto = true;
          keys.push(k); fns.push(val(path === null ? pathKey(k) : path + '.' + pathKey(k))); if (shape.charCodeAt(p++) !== 44) break; }
        var nk = keys.length;
        return proto ? function (r) { var o = {}, i; for (i = 0; i < nk; i++) Object.defineProperty(o, keys[i], { value: fns[i](r), enumerable: true, writable: true, configurable: true }); return o; }
          : objFn(keys, fns, nk);
      }
      if (ch === 91) {
        var its = [], i = 0; p++;
        if (shape.charCodeAt(p) === 93) { p++; return function () { return []; }; }
        for (;;) { its.push(val((path === null ? '' : path) + '[' + (i++) + ']')); if (shape.charCodeAt(p++) !== 44) break; }
        var ni = its.length, a0 = its[0], a1 = its[1], a2 = its[2];   // short arrays made as literals (packed, like JSON.parse makes them)
        if (ni === 1) return function (r) { return [a0(r)]; };
        if (ni === 2) return function (r) { return [a0(r), a1(r)]; };
        if (ni === 3) return function (r) { return [a0(r), a1(r), a2(r)]; };
        return function (r) { var a = [], q; for (q = 0; q < ni; q++) a.push(its[q](r)); return a; };
      }
      p++;
      if (ch === 116) return function () { return true; };
      if (ch === 102) return function () { return false; };
      if (ch === 110) return function () { return null; };
      if (ch === 114) return function (r) { if (ctx.rest === null) ctx.rest = ctx.all[ctx.at[r]]; return ctx.rest[ctx.ri++]; };   // r: the next value of the row's rest list
      var col = colOf(path === null ? '[]' : path, shape[p - 1]);
      if (ch === 106) return function (r) { return JSON.parse(col[r]); };
      var lf = function (r) { return col[r]; }; lf.c = col; return lf;
    }
    return val(null);
  }
  function objFn(K, F, nk) {   // small objects with their keys held in their own variables (one keyed store each, no loop)
    var k0 = K[0], k1 = K[1], k2 = K[2], k3 = K[3], f0 = F[0], f1 = F[1], f2 = F[2], f3 = F[3];
    if (RB_MODE === 3 && nk <= 12) { var V = F.map(function (f) { return f.c ? (function (c) { return function (r) { return c[r]; }; })(f.c) : f; }), K4 = K.slice(4), k4 = K[4], k5 = K[5], k6 = K[6], k7 = K[7], v0 = V[0], v1 = V[1], v2 = V[2], v3 = V[3], v4 = V[4], v5 = V[5], v6 = V[6], v7 = V[7];
      if (nk === 1) return function (r) { return { [k0]: v0(r) }; };
      if (nk === 2) return function (r) { return { [k0]: v0(r), [k1]: v1(r) }; };
      if (nk === 3) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r) }; };
      if (nk === 4) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r) }; };
      if (nk === 5) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r), [k4]: v4(r) }; };
      if (nk === 6) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r), [k4]: v4(r), [k5]: v5(r) }; };
      if (nk === 7) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r), [k4]: v4(r), [k5]: v5(r), [k6]: v6(r) }; };
      if (nk === 8) return function (r) { return { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r), [k4]: v4(r), [k5]: v5(r), [k6]: v6(r), [k7]: v7(r) }; };
      return function (r) { var o = { [k0]: v0(r), [k1]: v1(r), [k2]: v2(r), [k3]: v3(r), [k4]: v4(r), [k5]: v5(r), [k6]: v6(r), [k7]: v7(r) }, i; for (i = 8; i < nk; i++) o[K[i]] = V[i](r); return o; }; }
    if (RB_MODE >= 1 && nk <= 4) { var c0 = F[0].c || null, c1 = nk > 1 && F[1].c || null, c2 = nk > 2 && F[2].c || null, c3 = nk > 3 && F[3].c || null;
      if (nk === 1) return function (r) { var o = {}; o[k0] = c0 !== null ? c0[r] : f0(r); return o; };
      if (nk === 2) return function (r) { var o = {}; o[k0] = c0 !== null ? c0[r] : f0(r); o[k1] = c1 !== null ? c1[r] : f1(r); return o; };
      if (nk === 3) return function (r) { var o = {}; o[k0] = c0 !== null ? c0[r] : f0(r); o[k1] = c1 !== null ? c1[r] : f1(r); o[k2] = c2 !== null ? c2[r] : f2(r); return o; };
      return function (r) { var o = {}; o[k0] = c0 !== null ? c0[r] : f0(r); o[k1] = c1 !== null ? c1[r] : f1(r); o[k2] = c2 !== null ? c2[r] : f2(r); o[k3] = c3 !== null ? c3[r] : f3(r); return o; }; }
    if (nk === 1) return function (r) { var o = {}; o[k0] = f0(r); return o; };
    if (nk === 2) return function (r) { var o = {}; o[k0] = f0(r); o[k1] = f1(r); return o; };
    if (nk === 3) return function (r) { var o = {}; o[k0] = f0(r); o[k1] = f1(r); o[k2] = f2(r); return o; };
    if (nk === 4) return function (r) { var o = {}; o[k0] = f0(r); o[k1] = f1(r); o[k2] = f2(r); o[k3] = f3(r); return o; };
    if (RB_MODE === 1 && nk <= 16 && !(typeof globalThis === "object" && globalThis.__RBLOOP)) {   // (2.0) up to 16 keys: one store per key, each site always the same key (the loop below stores every key from one site)
      var U = []; for (var u = 0; u < 16; u++) U.push(u < nk ? (F[u].c ? (function (c) { return function (r) { return c[r]; }; })(F[u].c) : F[u]) : null);
      var q0 = K[0], q1 = K[1], q2 = K[2], q3 = K[3], q4 = K[4], q5 = K[5], q6 = K[6], q7 = K[7], q8 = K[8], q9 = K[9], q10 = K[10], q11 = K[11], q12 = K[12], q13 = K[13], q14 = K[14], q15 = K[15];
      var u0 = U[0], u1 = U[1], u2 = U[2], u3 = U[3], u4 = U[4], u5 = U[5], u6 = U[6], u7 = U[7], u8 = U[8], u9 = U[9], u10 = U[10], u11 = U[11], u12 = U[12], u13 = U[13], u14 = U[14], u15 = U[15];
      return function (r) { var o = {}; o[q0] = u0(r); o[q1] = u1(r); o[q2] = u2(r); o[q3] = u3(r); o[q4] = u4(r);
        if (nk > 5) { o[q5] = u5(r); if (nk > 6) { o[q6] = u6(r); if (nk > 7) { o[q7] = u7(r); if (nk > 8) { o[q8] = u8(r); if (nk > 9) { o[q9] = u9(r); if (nk > 10) { o[q10] = u10(r);
        if (nk > 11) { o[q11] = u11(r); if (nk > 12) { o[q12] = u12(r); if (nk > 13) { o[q13] = u13(r); if (nk > 14) { o[q14] = u14(r); if (nk > 15) o[q15] = u15(r); } } } } } } } } } }
        return o; }; }
    if (RB_MODE === 1) { var C = F.map(function (f) { return f.c || null; });
      return function (r) { var o = {}, i, c; for (i = 0; i < nk; i++) { c = C[i]; o[K[i]] = c !== null ? c[r] : F[i](r); } return o; }; }
    return function (r) { var o = {}, i; for (i = 0; i < nk; i++) o[K[i]] = F[i](r); return o; };
  }
  // how rows are rebuilt (open of a JSON rows file, cloud 3-browser timing 12.12): leaf values read straight from their column,
  // and in Firefox objects made as one literal with computed keys (Procedure rebuild 8 vs 21 ms); that literal was 2-3x slower in Chromium
  // 2.0: Firefox rebuilds a column at a time (mode 4; same-page 12.17: Observations 44 vs 47 ms, Encounters 15 vs 18, MedicationRequests 15 vs 20);
  // Chromium and WebKitGTK keep mode 1 (mode 4 was up to 12% slower in Chromium and 20% in WebKitGTK on Observations)
  var RB_MODE = typeof navigator === 'object' && navigator !== null && /Firefox\//.test(navigator.userAgent) ? 4 : 1;
  // rows rebuilt a column at a time (2.0): per shape, the shape is read once into a small tree; then for each object every row's
  // object is made first and each key is filled down all those rows (one key, one column, one tight loop), the way plain rows
  // are rebuilt. A row's rest values are taken by their place in the shape (the k-th rest mark is the row's k-th rest value).
  function shapeTree(shape, colOf) {
    var p = 0, nr = 0;
    function val(path) {
      var ch = shape.charCodeAt(p), e, k;
      if (ch === 123) {
        var keys = [], kids = [], proto = false; p++;
        if (shape.charCodeAt(p) === 125) { p++; return { t: 1 }; }   // {} made new for each row
        for (;;) { e = keyEnd(shape, p); k = atomKey(JSON.parse(shape.slice(p, e))); p = e + 1; if (k === '__proto__') proto = true;
          keys.push(k); kids.push(val(path === null ? pathKey(k) : path + '.' + pathKey(k))); if (shape.charCodeAt(p++) !== 44) break; }
        return { t: 3, keys: keys, kids: kids, proto: proto };
      }
      if (ch === 91) {
        var its = [], i = 0; p++;
        if (shape.charCodeAt(p) === 93) { p++; return { t: 2 }; }   // [] made new for each row
        for (;;) { its.push(val((path === null ? '' : path) + '[' + (i++) + ']')); if (shape.charCodeAt(p++) !== 44) break; }
        return { t: 4, kids: its };
      }
      p++;
      if (ch === 116) return { t: 0, v: true };
      if (ch === 102) return { t: 0, v: false };
      if (ch === 110) return { t: 0, v: null };
      if (ch === 114) return { t: 5, k: nr++ };
      var col = colOf(path === null ? '[]' : path, shape[p - 1]);
      return { t: ch === 106 ? 7 : 6, c: col };
    }
    return val(null);
  }
  // values of node x for the rows ix (null: rows 0..m-1)
  function fillNode(x, ix, m, ctx) {
    var out, q, i, r;
    switch (x.t) {
      case 6: if (ix === null) return x.c; out = new Array(m); for (q = 0; q < m; q++) out[q] = x.c[ix[q]]; return out;
      case 7: out = new Array(m); for (q = 0; q < m; q++) out[q] = JSON.parse(x.c[ix === null ? q : ix[q]]); return out;
      case 0: out = new Array(m); for (q = 0; q < m; q++) out[q] = x.v; return out;
      case 1: out = new Array(m); for (q = 0; q < m; q++) out[q] = {}; return out;
      case 2: out = new Array(m); for (q = 0; q < m; q++) out[q] = []; return out;
      case 5: out = new Array(m); for (q = 0; q < m; q++) { r = ix === null ? q : ix[q]; out[q] = ctx.all[ctx.at[r]][x.k]; } return out;
      case 4: {
        var V = x.kids.map(function (y) { return fillNode(y, ix, m, ctx); }), ni = V.length, a0 = V[0], a1 = V[1], a2 = V[2];
        out = new Array(m);
        if (ni === 1) for (q = 0; q < m; q++) out[q] = [a0[q]];
        else if (ni === 2) for (q = 0; q < m; q++) out[q] = [a0[q], a1[q]];
        else if (ni === 3) for (q = 0; q < m; q++) out[q] = [a0[q], a1[q], a2[q]];
        else for (q = 0; q < m; q++) { var a = []; for (i = 0; i < ni; i++) a.push(V[i][q]); out[q] = a; }
        return out;
      }
      default: {
        var K = x.keys, nk = K.length, k, c, v;
        out = new Array(m); for (q = 0; q < m; q++) out[q] = {};
        for (i = 0; i < nk; i++) {
          k = K[i]; c = x.kids[i];
          if (x.proto) { v = fillNode(c, ix, m, ctx); for (q = 0; q < m; q++) Object.defineProperty(out[q], k, { value: v[q], enumerable: true, writable: true, configurable: true }); continue; }
          if (c.t === 6) { var col = c.c; if (ix === null) for (q = 0; q < m; q++) out[q][k] = col[q]; else for (q = 0; q < m; q++) out[q][k] = col[ix[q]]; continue; }
          v = fillNode(c, ix, m, ctx); for (q = 0; q < m; q++) out[q][k] = v[q];
        }
        return out;
      }
    }
  }
  function buildRowsCols(cols, n) {
    var shapes = cols[SHAPE_COL], out = new Array(n), r, q, s, g = new Map(), list;
    function colOf(path, type) { var nm = colName(path, type, function (z) { return OP.hasOwnProperty.call(cols, z) && ArrayBuffer.isView(cols[z]); }); var c = cols[nm]; if (!c) throw new Error('LFCP: JSON rows column ' + nm + ' is missing (damaged file)'); return c; }
    var ctx = { all: null, at: null }, rc = cols[REST_COL];
    if (rc) { var lst = [], at = new Int32Array(n); for (r = 0; r < n; r++) { if (rc[r] !== null && rc[r] !== undefined) { at[r] = lst.length; lst.push(rc[r]); } } ctx.all = lst.length ? JSON.parse('[' + lst.join(',') + ']') : []; ctx.at = at; }
    for (r = 0; r < n; r++) { s = shapes[r]; list = g.get(s); if (list === undefined) g.set(s, list = []); list.push(r); }
    g.forEach(function (ix, sh) {
      var vals = fillNode(shapeTree(sh, colOf), g.size === 1 ? null : ix, ix.length, ctx);
      if (g.size === 1) for (q = 0; q < n; q++) out[q] = vals[q]; else for (q = 0; q < ix.length; q++) out[ix[q]] = vals[q];
    });
    return out;
  }
  // buildRows(cols, n): cols holds '$shape' and the leaf columns (any rows from..from+n-1, given from 0) -> the row objects
  function buildRows(cols, n) {
    if (RB_MODE === 4) return buildRowsCols(cols, n);
    var shapes = cols[SHAPE_COL], fns = new Map(), out = new Array(n), r, f, s;
    function colOf(path, type) { var nm = colName(path, type, function (q) { return OP.hasOwnProperty.call(cols, q) && ArrayBuffer.isView(cols[q]); }); var c = cols[nm]; if (!c) throw new Error('LFCP: JSON rows column ' + nm + ' is missing (damaged file)'); return c; }
    // every row's rest list parsed in one JSON.parse (one call per row cost Firefox about a third of the open on Observations)
    var ctx = { rest: null, ri: 0, all: null, at: null }, rc = cols[REST_COL];
    if (rc) { var lst = [], at = new Int32Array(n); for (r = 0; r < n; r++) { if (rc[r] !== null && rc[r] !== undefined) { at[r] = lst.length; lst.push(rc[r]); } } ctx.all = lst.length ? JSON.parse('[' + lst.join(',') + ']') : []; ctx.at = at; }
    for (r = 0; r < n; r++) { s = shapes[r]; f = fns.get(s); if (f === undefined) { f = rowBuilder(s, colOf, ctx); fns.set(s, f); } ctx.rest = null; ctx.ri = 0; out[r] = f(r); }
    return out;
  }
  var FEAT_SHAPES = 15;
  function rowsFile(h) { for (var i = 0; i < h.cols.length; i++) { var c = h.cols[i]; if (c.name === SHAPE_COL && c.features && c.features.indexOf(FEAT_SHAPES) >= 0) return true; } return false; }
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
  var V1_ONLY = ['pyramids', 'base'];   // 2.0: sortBy, keepOrder, scramble and summary are format 3 options
  function oldReaders(opts) { return !!opts && opts.oldestReader != null && /^\s*[01](\.|\s*$)/.test(String(opts.oldestReader)); }
  function wantsV1(opts) {
    if (!opts) return false;
    if (opts.format === 1) return true;
    for (var i = 0; i < V1_ONLY.length; i++) if (opts[V1_ONLY[i]] != null && opts[V1_ONLY[i]] !== false) return true;
    return false;
  }
  // 2.0: two-way views in a format 3 file: the same JSON as format 1's section 22, kept as the document part '$views'
  var VIEWS_PART = '$views';
  function v3Parts(obj, opts) {
    var parts = opts && opts.parts ? opts.parts.slice() : [];
    if (opts && opts.views != null && opts.views !== false) { viewSpec(opts.views); var vb = viewsBuild(obj, opts.views, null); if (vb) parts.push({ name: VIEWS_PART, kind: 2, bytes: vb }); }
    if (opts && opts.graph) {   // 2.0: a graph as the document part '$graph' (format 1's section 23 header) and the raw part '$graph.region'
      var gb = graphBuild(opts.graph, obj); gb.header.at = [0, gb.region.length, crcOf(gb.region)];
      parts.push({ name: GRAPH_PART, kind: 2, bytes: te.encode(JSON.stringify(gb.header)) }, { name: GRAPH_PART + '.region', kind: 3, bytes: gb.region });
    }
    return parts.length ? parts : undefined;
  }
  // 2.0: text in, format 3 out (pack(text) with _rows3 while JSON rows are switched off by default). Each line that is JSON is a row
  // (JSON rows above). exact: true keeps the input byte for byte: the lines whose text is not the row's canonical JSON (spacing,
  // key order, number spellings, CRLF, blank lines, text that is not JSON or not UTF-8) go into the document part '$exact' as
  // [line, isRow, text as bytes 0-255], with the line count and whether the text ended with a line end.
  var EXACT_PART = '$exact';
  function v3Text(bytes, opts) {
    var n = bytes.length, rows = [], lines = 0, x = [], s = 0, e, line, txt, v, ok, fd = new TextDecoder('utf-8', { fatal: true }), ex = !!opts.exact;
    var st = 0;
    if (ex) {   // the style most of the first 64 JSON lines are written in
      var votes = [0, 0, 0], s0 = 0, seen = 0;
      while (s0 < n && seen < 64) { var e0 = bytes.indexOf(10, s0); if (e0 < 0) e0 = n; try { var t0 = fd.decode(bytes.subarray(s0, e0)), c0 = JSON.stringify(JSON.parse(t0)); seen++; for (var sv = 0; sv < 3; sv++) if (styled(c0, sv) === t0) votes[sv]++; } catch (er0) { /* not a row */ } s0 = e0 + 1; }
      st = votes[1] > votes[st] ? 1 : 0; if (votes[2] > votes[st]) st = 2;
    }
    while (s < n) {
      e = bytes.indexOf(10, s); if (e < 0) e = n; line = bytes.subarray(s, e); ok = false;
      try { txt = fd.decode(line); if (/\S/.test(txt)) { v = JSON.parse(txt); ok = true; } } catch (er) { ok = false; }
      if (ok) { rows.push(v); var cj; if (ex && (cj = styled(JSON.stringify(v), st)) !== txt) x.push(textEdit(lines, te.encode(cj), line)); }
      else if (ex) x.push([lines, 0, latin1(line)]);
      else if (txt === undefined || /\S/.test(txt)) throw new Error('LfcPack: line ' + (lines + 1) + ' is not JSON (exact: true keeps such lines)');
      lines++; txt = undefined; s = e + 1;
    }
    var o = {}, k; for (k in opts) if (k !== 'exact' && k !== '_rows3') o[k] = opts[k];
    if (ex) o.parts = (o.parts || []).concat([{ name: EXACT_PART, kind: 2, bytes: te.encode(JSON.stringify({ v: 1, lines: lines, end: n > 0 && bytes[n - 1] === 10, style: st, x: x })) }]);
    return { rows: rows, opts: o };
  }
  // a row line that differs from its canonical JSON a little (a number spelled 1.0, one space) is kept as one edit of the
  // canonical text: [line, 2, bytes kept from the start, canonical bytes replaced, the line's own bytes there]; else whole
  function textEdit(i, c, o) {
    var p = 0, q = 0, lc = c.length, lo = o.length; while (p < lc && p < lo && c[p] === o[p]) p++;
    while (q < lc - p && q < lo - p && c[lc - 1 - q] === o[lo - 1 - q]) q++;
    var ins = o.subarray(p, lo - q); return ins.length * 2 + 16 < lo ? [i, 2, p, lc - p - q, latin1(ins)] : [i, 1, latin1(o)];
  }
  // text styles a file's lines may be written in: 0 compact JSON (JSON.stringify); 1 Python's json.dumps (", " and ": ");
  // 2 the same with every character past 126 written as \uXXXX (ensure_ascii)
  function styled(c, st) {
    if (!st) return c;
    var out = '', i, ch, inS = false, last = 0, L = c.length;
    for (i = 0; i < L; i++) {
      ch = c.charCodeAt(i);
      if (inS) { if (ch === 92) i++; else if (ch === 34) inS = false; else if (st === 2 && ch > 126) { out += c.slice(last, i) + '\\u' + ('000' + ch.toString(16)).slice(-4); last = i + 1; } }
      else if (ch === 34) inS = true;
      else if (ch === 44 || ch === 58) { out += c.slice(last, i + 1) + ' '; last = i + 1; }
    }
    return out + c.slice(last);
  }
  function latin1(b) { var out = '', i, CH = 8192; for (i = 0; i < b.length; i += CH) out += String.fromCharCode.apply(null, b.subarray(i, i + CH)); return out; }
  function unLatin1(sx) { var b = new Uint8Array(sx.length), i; for (i = 0; i < sx.length; i++) b[i] = sx.charCodeAt(i); return b; }
  // unpackText for a format 3 JSON rows file: the exact input when saved with exact: true, else one canonical JSON line per row
  function v3TextOut(b, rows) {
    var X = v3Doc(b, EXACT_PART), parts = [], buf = [], nl = new Uint8Array([10]), i, r = 0, q = 0;
    if (!X) { for (i = 0; i < rows.length; i++) buf.push(JSON.stringify(rows[i])); return te.encode(buf.length ? buf.join('\n') + '\n' : ''); }
    if (X.v !== 1 || !Array.isArray(X.x) || !(X.style === undefined || X.style === 0 || X.style === 1 || X.style === 2)) throw new Error('LfcPack: exact part damaged');
    for (i = 0; i < X.lines; i++) {
      var xe = q < X.x.length && X.x[q][0] === i ? X.x[q++] : null;
      if (xe) {
        if (buf.length) { parts.push(te.encode(buf.join('\n') + '\n')); buf = []; }
        if (xe[1] === 2) { var cb = te.encode(styled(JSON.stringify(rows[r]), X.style | 0)); parts.push(cb.subarray(0, xe[2]), unLatin1(xe[4]), cb.subarray(xe[2] + xe[3])); } else parts.push(unLatin1(xe[2]));
        if (i < X.lines - 1 || X.end) parts.push(nl); if (xe[1]) r++;
      }
      else buf.push(styled(JSON.stringify(rows[r++]), X.style | 0));
      if (!xe && i === X.lines - 1 && !X.end) { parts.push(te.encode(buf.join('\n'))); buf = []; }
    }
    if (buf.length) parts.push(te.encode(buf.join('\n') + '\n'));
    var tot = 0; parts.forEach(function (p2) { tot += p2.length; }); var out = new Uint8Array(tot), o2 = 0; parts.forEach(function (p2) { out.set(p2, o2); o2 += p2.length; }); return out;
  }
  var GRAPH_PART = '$graph';
  // 2.0: geo in a format 3 file: rows sorted by their Hilbert key as in format 1 (geoPrep), and the document part '$geo':
  // format 1's section 24 header with v: 3 and the key range of every run of GEO_ZROWS rows (zones), so a box read decodes
  // only the row runs whose keys meet the box
  var GEO_PART = '$geo', GEO_ZROWS = 4096;
  function v3Geo(obj, opts) {   // -> { cols (sorted), opts for the save, part }
    var gp = geoPrep(obj, { geo: opts.geo, sortBy: opts.sortBy, scramble: opts.scramble, exact: opts.exact, base: opts.base }), o = {}, k, z = [], n = gp.P.length, a, b, i;
    for (k in opts) if (k !== 'geo' && k !== 'keepOrder') o[k] = opts[k];
    if (opts.keepOrder) { if (Object.prototype.hasOwnProperty.call(gp.obj, '$row')) throw new TypeError('LFCP: keepOrder adds a $row column; the table already has one'); gp.obj.$row = Float64Array.from(gp.P); o._table = { rowIndex: '$row' }; }
    for (i = 0; i * GEO_ZROWS < n; i++) { a = i * GEO_ZROWS; b = Math.min(a + GEO_ZROWS, gp.nk) - 1; z.push(b >= a ? [gp.ks[a], gp.ks[b]] : null); }
    gp.hd.v = 3; gp.hd.key = null; gp.hd.zrows = GEO_ZROWS; gp.hd.zones = z;
    o.parts = (o.parts || []).concat([{ name: GEO_PART, kind: 2, bytes: te.encode(JSON.stringify(gp.hd)) }]);
    return { cols: gp.obj, opts: o };
  }
  function v3GeoHd(b) { var hd = v3Doc(b, GEO_PART); if (hd && (hd.v !== 3 || !Array.isArray(hd.zones) || !Array.isArray(hd.bounds) || !(hd.zrows > 0))) throw new Error('LfcPack: geo part damaged'); return hd; }
  // bbox for a format 3 file: the rows whose x and y lie inside the box (edges included), in file order; rows.blocksRead = row runs read
  function v3Bbox(b, h, hd, x0, y0, x1, y1, bo) {
    var C = v2s(), runs = geoRuns(hd, x0, y0, x1, y1), rng = [], i, z, ks = bo && bo.keys ? bo.keys.slice() : null, out = [], read = 0;
    for (i = 0; i < hd.zones.length; i++) { z = hd.zones[i]; if (z && geoMeets(runs, z[0], z[1])) { read++; var s = i * hd.zrows, e = Math.min(s + hd.zrows, h.rows); if (rng.length && rng[rng.length - 1][1] === s) rng[rng.length - 1][1] = e; else rng.push([s, e]); } }
    var names = (ks || h.cols.filter(function (c) { return !c.missing && c.name !== '$row'; }).map(function (c) { return c.name; })).map(atomKey), want = names.concat([hd.x, hd.y].filter(function (q) { return names.indexOf(q) < 0; }));
    h._full = {};   // columns without a page reader are decoded once for this box read, not once per page
    try {
    // one read per column per page group (a page is decoded whole), from the first to the last run it holds; rows between runs are skipped
    for (i = 0; i < rng.length;) {
      var pg = Math.floor(rng[i][0] / 65536), i2 = i, lo = rng[i][0], hi; while (i2 + 1 < rng.length && Math.floor(rng[i2 + 1][0] / 65536) === pg && rng[i2][1] <= (pg + 1) * 65536) i2++;
      hi = Math.min(rng[i2][1], (pg + 1) * 65536); if (rng[i2][1] > hi) { rng.splice(i2 + 1, 0, [hi, rng[i2][1]]); rng[i2] = [rng[i2][0], hi]; }
      // x and y first; the other columns only for the rows inside the box
      var cols = Object.create(null), q, j, r, X = C.readRows(b, hd.x, lo, hi, h), Y = hd.y === hd.x ? X : C.readRows(b, hd.y, lo, hi, h), xv, yv, ri, at = [], np, c;
      for (ri = i; ri <= i2; ri++) for (j = rng[ri][0] - lo; j < rng[ri][1] - lo; j++) { xv = X[j]; yv = Y[j]; if (xv >= x0 && xv <= x1 && yv >= y0 && yv <= y1) at.push(j + lo); }
      np = at.length;
      if (np) {
        for (q = 0; q < names.length; q++) { var nm = names[q]; if (nm === hd.x || nm === hd.y) { var src = nm === hd.x ? X : Y, pick = new Float64Array(np); for (j = 0; j < np; j++) pick[j] = src[at[j] - lo]; cols[nm] = pick; } else cols[nm] = C.readRowsAt(b, nm, at, h); }
        for (j = 0; j < np; j++) { r = {}; for (q = 0; q < names.length; q++) { c = cols[names[q]]; setKey(r, names[q], c ? (c[j] !== c[j] && typeof c[j] === 'number' ? null : c[j]) : undefined); } out.push(r); }
      }
      i = i2 + 1;
    }
    } finally { h._full = null; }
    out.blocksRead = read; return out;
  }
  function v3Graph(b, opts) {
    var hd = v3Doc(b, GRAPH_PART); if (!hd) return null;
    if (!hd || hd.v !== 1 || !Array.isArray(hd.at)) throw new Error('LfcPack: graph part damaged');
    var rg = v2s().openFile(b).blob(GRAPH_PART + '.region');
    if (rg.length !== hd.at[1]) throw new Error('LfcPack: graph region out of range');
    if (!(opts && opts.verify === false) && crcOf(rg) !== hd.at[2]) throw new Error('LfcPack: graph region checksum mismatch');
    return graphViews(hd, rg);
  }
  function v3Opts(cols, opts) {   // tables.pack options: views become the '$views' part (format 3 only)
    if (!opts || ((opts.views == null || opts.views === false) && !opts.graph && !opts.geo)) return opts;
    var o = {}, k; for (k in opts) if (k !== 'views' && k !== 'graph' && k !== 'geo') o[k] = opts[k]; o.parts = v3Parts(cols, opts); return o;
  }
  function v3Geo2(cols, o, opts) {   // tables.pack: geo sorts the rows and adds its part
    if (!opts || !opts.geo) return { cols: cols, opts: o };
    var o2 = {}, k; for (k in o) if (k !== 'geo') o2[k] = o[k]; o2.geo = opts.geo; var g = v3Geo(cols, o2); return g;
  }
  function v3Doc(b, name) {
    var h = v2s().open(b), i; for (i = 0; i < h.parts.length; i++) if (h.parts[i].name === name && h.parts[i].kind === 2) return v2s().openFile(b).doc(name);
    return null;
  }
  // a stream file (written page group by page group) has tail flag bit 0 set; it is read by the stream reader
  function v2IsStream(b) { b = v2Bytes(b); return !!b && b.length >= 16 && (new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(b.length - 12, true) & 1) === 1; }
  function v2Keys(b, keys) {
    if (v2IsStream(b)) { var ks = v2s().head(b).cols.map(function (c) { return c.name; }); return keys ? keys.filter(function (k) { return ks.indexOf(k) >= 0; }) : ks; }
    var h = v2s().open(b); return keys ? keys.filter(function (k) { return h.cols.some(function (c) { return c.name === k; }); }) : h.cols.map(function (c) { return c.name; }); }
  function v2Cols(b, keys) {
    if (v2IsStream(b)) { var all = (v2s(), V2S).readAll(b), sel = {}, k0 = Object.keys(all); (keys || k0).forEach(function (k) { setKey(sel, k, all[k]); }); return { n: k0.length ? all[k0[0]].length : 0, cols: sel }; }
    var h = v2s().open(b);
    if (!keys) return { n: h.rows, cols: v2s().readAll(b, h) };
    var cols = {}; for (var i = 0; i < keys.length; i++) setKey(cols, keys[i], v2s().read(b, keys[i], h));
    return { n: h.rows, cols: cols };
  }
  function v2Into(cols, into) {
    if (!into) return cols;
    for (var k in into) {
      var dst = into[k], src = own(cols, k); if (!src || !ArrayBuffer.isView(dst) || !ArrayBuffer.isView(src)) continue;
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
    for (k in cols) if (isTsCol(cols[k])) { if (!o) { o = {}; for (var k2 in cols) setKey(o, k2, cols[k2]); } setKey(o, k, v2TsCol(cols[k])); }
    return o || cols;
  }
  function v2TsCol(x) {
    var f = tsForm(x), n = x.values.length, v = x.values, m = Math.min(n, 4096), seen = new Set(), i;
    var text = function () { return tsText(x, 0, n, f); };
    if (n < 64) return text();
    for (i = 0; i < m; i++) seen.add(v[i]);
    if (seen.size <= m * 0.4) return text();
    var s = null; return { dtCol: true, v: v, unit: x.unit, f: f, n: n, strs: function () { return s || (s = text()); }, head: function (k) { return s ? s.slice(0, k) : tsText(x, 0, Math.min(n, k), f); } };   // head (2.0): the text of the first k rows only, for the first-rows part   // the numbers are scaled and checked where the column is packed (a helper)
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
      var cols = Object.create(null), k, a, parts;
      for (k in obj) {
        a = obj[k];
        if (isDictCol(a) || isTsCol(a) || isByteCol(a)) return old.packColumnsParallel(obj, opts);
        cols[k] = ArrayBuffer.isView(a) && !(a instanceof Float64Array) ? Float64Array.from(a) : a;
      }
      // since 2.0.4: a list that mixes numbers with text, or holds true/false, objects or lists, is kept exactly by format 1 (a table column would turn
      // it into text). A file that also carries app data or parts has to be a table, so there such a column is saved as text.
      try { a = v2().plainCols(cols, !(opts && (opts.app != null || opts.parts))); parts = v3Parts(obj, opts); } catch (e) { return Promise.reject(e); }
      if (!a) return old.packColumnsParallel(obj, opts);
      cols = a;
      var po = { parts: parts, plan: opts && opts.plan, app: opts && opts.app, pairs: opts && opts.pairs, quickOpen: opts && opts.quickOpen, templates: opts && opts.templates, workers: opts && opts.workers, oldestReader: opts && opts.oldestReader, columnFacts: opts && opts.columnFacts, sortBy: opts && opts.sortBy, keepOrder: opts && opts.keepOrder, scramble: opts && opts.scramble, summary: opts && opts.summary, _plain: !(opts && opts.geo) };
      if (opts && opts.geo) { try { po.geo = opts.geo; var gg = v3Geo(cols, po); cols = gg.cols; po = gg.opts; po.parts = (parts || []).concat(po.parts); } catch (e) { return Promise.reject(e); } }
      return v2a().then(function () { return V2C.packParallel(cols, po); });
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
    // packRows(rows, opts): since 2.0 a format 3 file (JSON rows as shape + leaf columns, above). Options only the format 1
    // row writer has (exact, share, block, sortBy, keepOrder, scramble, views and the rest) and oldestReader '1.x' keep format 1.
    var ROWS_V1 = ['exact', 'share', 'block', 'blockBytes', 'access', 'paths', 'meta', 'lazy', 'equals', 'numberTrial', 'sortBy', 'keepOrder', 'scramble'];
    // (2.0 work in progress: format 3 JSON rows are behind opts._rows3 until their Save and open match 1.8.4's in the 3 browsers)
    function rowsV1(opts) {
      if (!opts || !opts._rows3) return true;
      if (wantsV1(opts)) return true;
      for (var i = 0; i < ROWS_V1.length; i++) if (opts[ROWS_V1[i]] != null && opts[ROWS_V1[i]] !== false) return true;
      return opts.oldestReader != null && /^\s*[01](\.|\s*$)/.test(String(opts.oldestReader));
    }
    // JSON records often repeat a value in two places (an id and its identifier, a period and a participant's period): the
    // row-template search is on for JSON rows (health records: Encounter 0.91 of 1.8.4's size with it, 1.97 without)
    function rowsOpts(opts) { var o = Object.assign({}, opts || {}), f = Object.assign({}, o._feature || {}); f[SHAPE_COL] = FEAT_SHAPES; o._feature = f; if (o.templates === undefined) o.templates = true; return o; }
    old.packRows = api.packRows; old.packRowsParallel = api.packRowsParallel;
    api.packRows = function (rows, opts) {
      if (rowsV1(opts) || !Array.isArray(rows)) return old.packRows(rows, opts);
      v2s(); return V2C.pack(shredRows(rows), rowsOpts(opts));
    };
    api.packRowsParallel = function (rows, opts) {
      if (rowsV1(opts) || !Array.isArray(rows)) return old.packRowsParallel(rows, opts);
      return v2a().then(function () { return V2C.packParallel(shredRows(rows), rowsOpts(opts)); });
    };
    // 2.0: equality, anyOf and range reads (and positions: true) on a format 2 or 3 file, as format 1's unpack options: rows whose
    // value under key is === value (a missing key never matches), is one of anyOf's values, or is a number in [min, max]. Only
    // the key's column is read for every row; the other columns only for the rows that match
    function v3Query(b, opts) {
      var C = v2s(), h = C.open(b), n = h.rows, js = rowsFile(h), q = opts.equals || opts.range, key = q.key, i, pos = [];
      if (typeof key !== 'string') throw new Error('LfcPack: equals and range need { key }');
      var test, prim = function (v) { return typeof v === 'number' || typeof v === 'string'; }, simple = true;
      if (opts.range) { var lo = q.min, hi = q.max; test = function (v) { return typeof v === 'number' && v >= lo && v <= hi; }; }
      else if (Array.isArray(q.anyOf)) { var set = new Set(q.anyOf); set.forEach(function (v) { if (!prim(v)) simple = false; }); test = function (v) { return set.has(v); }; }
      else { var want = q.value; simple = prim(want) && want === want; test = function (v) { return v === want; }; }
      var names = [];
      if (js) { var pk = pathKey(key); [pk, pk + '$', pk + '!'].forEach(function (nm) { if (h.byName[nm] !== undefined) names.push(nm); }); }
      else if (h.byName[key] !== undefined) names.push(key);
      if (!names.length && !js) return { pos: new Uint32Array(0), h: h };
      if (!simple || !names.length) {   // values only the shapes hold (true, false, null) or a key kept with the rare fields: rows built and tested
        var all = api.unpackRows(b);
        for (i = 0; i < n; i++) { var r0 = all[i], v0 = js ? (r0 !== null && typeof r0 === 'object' && !Array.isArray(r0) && OP.hasOwnProperty.call(r0, key) ? r0[key] : undefined) : r0[key]; if (v0 !== undefined && test(v0)) pos.push(i); }
        return { pos: Uint32Array.from(pos), h: h, rows: all };
      }
      if (names.length === 1) {   // one column: its matching rows straight as positions
        var nm1 = names[0], isJ1 = nm1.charAt(nm1.length - 1) === '!' && js;
        return { pos: C.matchRows(b, nm1, isJ1 ? function (v) { return test(JSON.parse(v)); } : test, h, true), h: h };
      }
      var hit = new Uint8Array(n);
      names.forEach(function (nm) {
        var isJ = nm.charAt(nm.length - 1) === '!' && js, hm = C.matchRows(b, nm, isJ ? function (v) { return test(JSON.parse(v)); } : test, h);
        for (i = 0; i < n; i++) hit[i] |= hm[i];
      });
      for (i = 0; i < n; i++) if (hit[i]) pos.push(i);
      return { pos: Uint32Array.from(pos), h: h };
    }
    // rows of a table from its columns: every row starts as a copy of one template object (same keys, same order), so the
    // engine shares one object layout and each value store overwrites a slot (a template from JSON.parse, copied with spread)
    function tableRows(ks, ca, m) {
      var nk = ks.length, t = {}, out = new Array(m), i, j, o, v, a;
      if (ks.indexOf('__proto__') >= 0) {   // a column named __proto__ must stay a plain key, never the row's prototype
        for (i = 0; i < m; i++) { o = {}; for (j = 0; j < nk; j++) { v = ca[j][i]; Object.defineProperty(o, ks[j], { value: v !== v ? null : v, enumerable: true, writable: true, configurable: true }); } out[i] = o; }
        return out;
      }
      t = JSON.parse('{' + ks.map(function (k) { return JSON.stringify(k) + ':null'; }).join(',') + '}');   // as 1.8.4's rowsFromCols
      for (i = 0; i < m; i++) { o = { ...t }; for (j = 0; j < nk; j++) { a = ca[j]; v = a[i]; o[ks[j]] = v !== v ? null : v; } out[i] = o; }
      return out;
    }
    function v3QueryRows(b, opts) {
      var Q = v3Query(b, opts), pos = Q.pos, h = Q.h, m = pos.length, C = v2s(), out, i, j;
      if (opts.positions) return pos;
      if (Q.rows) out = Array.prototype.map.call(pos, function (p) { return Q.rows[p]; });
      else if (rowsFile(h)) { var cols = {}; for (i = 0; i < h.cols.length; i++) setKey(cols, h.cols[i].name, m ? C.readRowsAt(b, h.cols[i].name, pos, h) : []); out = buildRows(cols, m); }
      else { var ks = h.cols.filter(function (c) { return !c.missing; }).map(function (c) { return atomKey(c.name); }), cv = Object.create(null); ks.forEach(function (k) { cv[k] = m ? C.readRowsAt(b, k, pos, h) : []; }); out = new Array(m);
        var ca = ks.map(function (k) { return cv[k]; }), nk = ks.length;
        out = tableRows(ks, ca, m); }
      if (opts.keys) { var kk = opts.keys; out = out.map(function (r) { if (r === null || typeof r !== 'object' || Array.isArray(r)) return r; var o2 = {}; kk.forEach(function (k) { if (OP.hasOwnProperty.call(r, k)) setKey(o2, k, r[k]); }); return o2; }); }
      return out;
    }
    api.unpackRows = function (bytes, opts) {
      if (!isV2(bytes)) return old.unpackRows(bytes, opts);
      if (opts && (opts.equals || opts.range) && !v2IsStream(bytes)) return v3QueryRows(v2Bytes(bytes), opts);
      if (!v2IsStream(bytes)) { var hb = v2Bytes(bytes), h0 = v2s().open(hb); if (rowsFile(h0)) return v2JsonRows(hb, h0, opts || {}); }
      var b = v2Bytes(bytes), keys = v2Keys(b, opts && opts.keys), r = v2Cols(b, keys), out = new Array(r.n), pq = keys.indexOf('__proto__'), i, j, o;
      for (i = 0; i < r.n; i++) { o = {}; for (j = 0; j < keys.length; j++) { var v = r.cols[keys[j]][i]; if (j === pq) setKey(o, keys[j], v !== v ? null : v); else o[keys[j]] = v !== v ? null : v; } out[i] = o; }
      return out;
    };
    function v2JsonRows(b, h, opts) {
      var C = v2s(), n = h.rows, from = Math.max(0, Math.min(n, opts.from | 0)), cnt = opts.count == null ? n - from : Math.max(0, Math.min(n - from, opts.count | 0)), cols = {}, i, c, rows;
      for (i = 0; i < h.cols.length; i++) { c = h.cols[i]; if (c.kind === -1) throw new Error('LfcPack: this file has JSON rows that need a newer reader (column ' + c.name + ')'); }
      if (from === 0 && cnt === n) cols = C.readAll(b, h);   // one pass: link and template sources are decoded once
      else for (i = 0; i < h.cols.length; i++) setKey(cols, h.cols[i].name, C.readRows(b, h.cols[i].name, from, from + cnt, h));
      rows = buildRows(cols, cnt);
      if (opts.keys) { var ks = opts.keys; rows = rows.map(function (r) { if (r === null || typeof r !== 'object' || Array.isArray(r)) return r; var o = {}; ks.forEach(function (k) { if (OP.hasOwnProperty.call(r, k)) setKey(o, k, r[k]); }); return o; }); }
      return rows;
    }
    // 2.0: one open() for every kind of file. A format 2 or 3 file (bytes, a Blob or File, or a read function with .size)
    // opens as a table: { format, rows, size, columns(), head, facts(), labels(name), read(name), readAll(), readRows(name,
    // start, end), describe(), skipped, file() }. A format 1 file opens as before (the same object as 1.x).
    // (First version: a Blob or read function is read whole for format 2/3; range reads come with the network step.)
    var open1 = api.open;
    api.open = function (src) {
      var b = v2Bytes(src);
      function asTable(bytes) {
        return v2a().then(function () {
          var C = v2s(), h = C.open(bytes), maj = h.major, pre = C.preSplit && C.preSplit(h);   // starts unsqueezing split long text on running helpers; does not wait
          return tableOf(C, h, maj, bytes);
        });
      }
      function tableOf(C, h, maj, bytes) {
          return {
            format: maj, rows: h.rows, size: bytes.length, skipped: h.skipped || [], oldestReader: h.oldestReader,
            columns: function () { return h.cols.map(function (c) { return c.name; }); },
            head: C.head(bytes), facts: function () { return C.facts(bytes, h); }, labels: function (name) { return C.labels(bytes, name, h); },
            read: function (name) { return C.read(bytes, name, h); }, readAll: function () { return C.readAll(bytes, h); },
            readRows: function (name, s, e) { return C.readRows(bytes, name, s, e, h); }, describe: function () { return C.describe(bytes); },
            file: function () { return C.openFile(bytes); },
            // the format 1 extras, read from this file's parts (null or [] when it has none)
            views: function () { return viewList(v3Doc(bytes, VIEWS_PART)); }, view: function (a, b2) { return viewOf(v3Doc(bytes, VIEWS_PART), a, b2); },
            graph: function (o) { return v3Graph(bytes, o); }, geo: function () { var hd = v3GeoHd(bytes); return hd ? geoInfo(hd) : null; },
            bbox: function (x0, y0, x1, y1, bo) { var hd = v3GeoHd(bytes); if (!hd) return Promise.reject(new Error('LfcPack: bbox needs a file saved with geo')); try { return Promise.resolve(v3Bbox(bytes, h, hd, x0, y0, x1, y1, bo)); } catch (e) { return Promise.reject(e); } }
          };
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
    // 2.0: pack(text, { _rows3 }) writes format 3 JSON rows (exact: true keeps the bytes); unpackText and unpack read them
    var pack1 = api.pack, unpackText1 = api.unpackText, unpack1 = api.unpack;
    api.pack = function (input, opts) {
      if (!opts || !opts._rows3) return pack1.apply(this, arguments);
      for (var q = 0; q < ROWS_V1.length; q++) if (ROWS_V1[q] !== 'exact' && opts[ROWS_V1[q]] != null && opts[ROWS_V1[q]] !== false) return pack1.apply(this, arguments);
      if (oldReaders(opts)) return pack1.apply(this, arguments);
      var b = typeof input === 'string' ? te.encode(input) : v2Bytes(input); if (!b) return pack1.apply(this, arguments);
      v2s(); var t = v3Text(b, opts), o = rowsOpts(t.opts); o.parts = t.opts.parts; return V2C.pack(shredRows(t.rows), o);
    };
    api.unpackText = function (bytes) { if (isV2(bytes) && !v2IsStream(bytes)) { var b = v2Bytes(bytes); return v3TextOut(b, api.unpackRows(b)); } return unpackText1.apply(this, arguments); };
    api.unpack = function (bytes, opts) { if (isV2(bytes)) { if (!v2IsStream(bytes) && (opts && (opts.equals || opts.range) || rowsFile(v2s().open(v2Bytes(bytes))))) return api.unpackRows(bytes, opts); return v2Refuse('unpack')(); } return unpack1.apply(this, arguments); };
    // 2.0: views(bytes) and view(bytes, a, b) also read a format 2 or 3 file's '$views' part
    var view1 = api.view, views1 = api.views, graph1 = api.graph, geo1 = api.geo;
    api.geo = function (bytes) { if (isV2(bytes) && !v2IsStream(bytes)) { var hd = v3GeoHd(v2Bytes(bytes)); return hd ? geoInfo(hd) : null; } return geo1.apply(this, arguments); };
    api.graph = function (bytes, opts) { if (isV2(bytes) && !v2IsStream(bytes)) return v3Graph(v2Bytes(bytes), opts); return graph1.apply(this, arguments); };
    api.views = function (bytes) { if (isV2(bytes) && !v2IsStream(bytes)) return viewList(v3Doc(v2Bytes(bytes), VIEWS_PART)); return views1.apply(this, arguments); };
    api.view = function (bytes, ka, kb) { if (isV2(bytes) && !v2IsStream(bytes)) return viewOf(v3Doc(v2Bytes(bytes), VIEWS_PART), ka, kb); return view1.apply(this, arguments); };
    ['info', 'metadata', 'stats', 'summary', 'pyramids', 'aggregate', 'unpackTables', 'unpackRowsParallel'].forEach(function (nm) {
      var f = api[nm]; if (typeof f !== 'function') return;
      api[nm] = function (bytes) { if (isV2(bytes)) return v2Refuse(nm)(); return f.apply(this, arguments); };
    });
    // the format 2 table API (see README "Tables (format 2)")
    function v2f(o, nm) { return function () { v2s(); var t = o(); return t[nm].apply(t, arguments); }; }
    function C() { return V2C; } function E() { return V2E; } function S2() { return V2S; }
    api.tables = {
      isTableFile: isV2, isStream: v2IsStream,
      head: v2f(C, 'head'), open: v2f(C, 'open'), read: v2f(C, 'read'), readAll: v2f(C, 'readAll'), readRows: v2f(C, 'readRows'), describe: v2f(C, 'describe'), facts: v2f(C, 'facts'), labels: v2f(C, 'labels'), readOriginal: v2f(C, 'readOriginal'), sortKeys: v2f(C, 'sortKeys'),
      pack: function (cols, opts) { v2s(); var t = v3Geo2(v2Ts(cols), v3Opts(cols, opts), opts); return V2C.pack(t.cols, t.opts); },
      packParallel: function (cols, opts) { return v2a().then(function () { var t = v3Geo2(v2Ts(cols), v3Opts(cols, opts), opts); return V2C.packParallel(t.cols, t.opts); }); },
      warm: function (opts) { return v2a().then(function () { return V2C.warm(opts); }); },
      packFile: v2f(C, 'packFile'), openFile: v2f(C, 'openFile'), graphTable: v2f(C, 'graphTable'), closePool: function () { if (V2C) V2C.closePool(); },
      edit: v2f(E, 'edit'), writer: v2f(S2, 'writer'), reader: v2f(S2, 'reader'), readStream: v2f(S2, 'readAll')
    };
    Object.defineProperty(api.tables, '_core', { get: v2, enumerable: true });
    Object.defineProperty(api, '_rowsI', { value: { shredRows: shredRows, buildRows: buildRows, mode: function (m) { RB_MODE = m; } } });   // internals for tests
    api.apiVersion = 2;
  })();
