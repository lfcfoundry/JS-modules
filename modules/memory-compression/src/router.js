// Copyright (c) 2026 LFC Foundry. MIT License. Part of memory-compression.js; build.py joins the pieces in src/ (this line is left out of the built file).

  // ================================================================ one pack / unpack / view that pick the layer
  // Packed data starts with two marker bytes: 'MC' (written by the packing core) or 'MJ' (written by the object layer). unpack() and view() read them; pack() decides from the input.
  function isBytesLike(x) { return x instanceof ArrayBuffer || (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(x)); }
  function isNumberArray(x) {                 // a typed array the number picker can work on (not raw bytes, not a DataView, not 64-bit whole numbers)
    return ArrayBuffer.isView(x) && !(x instanceof DataView) && !(x instanceof Uint8Array) && !(x instanceof Uint8ClampedArray) &&
      !(typeof BigInt64Array !== 'undefined' && (x instanceof BigInt64Array || x instanceof BigUint64Array)) && x.length >= 64;
  }
  function withMode(opts, mode) { var o = {}, k; for (k in opts) o[k] = opts[k]; o.mode = mode; return o; }
  function autoPack(value, opts) {
    opts = opts || {};
    var layer = opts.layer === undefined ? 'auto' : opts.layer, mode = opts.mode, a, b;
    if (layer !== 'auto' && layer !== 'core' && layer !== 'objects') throw new Error("MemoryCompression: layer must be 'auto', 'core' or 'objects'");
    if (layer === 'objects') return jso.pack(value, opts);
    if (layer === 'core') return MC.pack(value, mode === 'balanced' ? withMode(opts, 'fast') : opts);
    if (!isBytesLike(value)) return jso.pack(value, opts);                                   // objects, arrays, text, numbers ...: the object layer
    if (isNumberArray(value) && (mode === 'balanced' || opts.picker === true)) return jso.pack(value, opts);   // asked for the number picker
    if (mode === 'balanced') return MC.pack(value, withMode(opts, 'fast'));
    a = MC.pack(value, opts);
    if (mode === 'small' && isNumberArray(value)) {                                           // smallest wins: the core's deflate path, the number picker with deflate, and the picker alone
      try { b = jso.pack(value, opts); if (b.length < a.length) a = b; } catch (e) { /* the core's result stands */ }
      try { b = jso.pack(value, withMode(opts, 'balanced')); if (b.length < a.length) a = b; } catch (e) { /* the best so far stands */ }
    }
    return a;
  }
  function layerOf(bytes) {
    var u = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
    if (u && u.length >= 2 && u[0] === 0x4D && u[1] === 0x4A) return 'objects';
    return 'core';                                                                            // anything else: the core says "not a MemoryCompression container"
  }
  function autoUnpack(bytes, opts) { return layerOf(bytes) === 'objects' ? jso.unpack(bytes, opts) : MC.unpack(bytes, opts); }
  function autoView(bytes, opts) { return layerOf(bytes) === 'objects' ? jso.view(bytes, opts) : MC.view(bytes, opts); }

  var unified = {}, key;
  for (key in MC) unified[key] = MC[key];                                                     // lz4Compress, deflate, inflate, zlib, gzip, shuffle, crc32 ... as in memory-compression 1.x
  unified.pack = autoPack; unified.unpack = autoUnpack; unified.view = autoView;
  unified.eachPage = function (bytes, fn, opts) {                                           // 4.1.0: a packed number array one page at a time to fn(values, start); values are good only until fn returns
    if (typeof fn !== 'function') throw new Error('MemoryCompression: eachPage needs a function');
    if (layerOf(bytes) === 'objects') return jso.eachPage(bytes, fn, opts);
    fn(MC.unpack(bytes, opts), 0);
  };
  // swapFast(bytes, opts) (4.2.0): the same value packed again with fast-read pages where a page grows at most 1.5 times over its compact form.
  // Meant for idle time after a Save: pages that stay compact are copied from bytes (each one checked value by value), so it costs about one Save.
  // Pass the options the bytes were saved with. Readers of 4.1.0 and later read the result; the values come back exactly.
  unified.swapFast = function (bytes, opts) {
    var o = {}, k, v; for (k in opts || {}) o[k] = opts[k]; o.fastRead = false;
    if (layerOf(bytes) !== 'objects') return bytes;      // plain byte containers have no number pages
    SWAPV3 = { take: true, list: [] };
    try { v = jso.unpack(bytes, opts); SWAPV3.take = false; return jso.pack(v, o); } finally { SWAPV3 = null; }
  };
  function coreAsync(value, opts) { try { return corePack(value, opts); } catch (err) { return Promise.reject(err); } }      // bytes and typed arrays through the core, a chunk (1 MiB) at a time with a yield between chunks
  unified.packAsync = function (value, opts) {                                               // the same bytes as pack(); the number picker runs on workers (opts.workers: a pool from MemoryCompression.pool())
    opts = opts || {}; var layer = opts.layer === undefined ? 'auto' : opts.layer;
    if (opts.mode === 'small' && layer === 'auto' && isNumberArray(value)) return coreAsync(value, opts).then(function (a) {        // smallest wins, as in pack(): the core, the picker with deflate, the picker alone
      return jso.packAsync(value, opts).then(function (b) { if (b.length < a.length) a = b; return jso.packAsync(value, withMode(opts, 'balanced')); }, function () { return jso.packAsync(value, withMode(opts, 'balanced')); }).then(function (b) { return b.length < a.length ? b : a; }, function () { return a; });
    });
    if (layer === 'core' || (layer === 'auto' && isBytesLike(value) && !(isNumberArray(value) && (opts.mode === 'balanced' || opts.picker === true)))) return coreAsync(value, layer === 'core' && opts.mode === 'balanced' || layer === 'auto' && opts.mode === 'balanced' ? withMode(opts, 'fast') : opts);
    return jso.packAsync(value, opts);
  };
  unified.unpackAsync = function (bytes, opts) {                                              // the same value as unpack(); a long list of records is opened in short slices
    try { return layerOf(bytes) === 'objects' ? jso.unpackAsync(bytes, opts) : Promise.resolve(MC.unpack(bytes, opts)); } catch (err) { return Promise.reject(err); }
  };
  var CHROMIUM_UA = typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent || '');     // measured: Chromium 156 first pack of 10,000 records after warm() 29.5 -> 21.8 ms; Firefox 158 no gain (17.0 / 17.5), so not there
  function madeUpRecords(n) {
    var out = [], i, lines = ['bolt', 'nut', 'washer', 'gear'], ctry = ['US', 'DE', 'JP'];
    for (i = 0; i < n; i++) out.push({ order_id: 5000 + i, customer: 'Customer ' + (i % 40), sku: 'SKU-' + ('000' + (i * 7 % 900)).slice(-4), paid: i % 3 !== 0, placed: '2026-0' + (1 + i % 9) + '-1' + (i % 10) + 'T0' + (i % 10) + ':30:00Z', total: Math.round(i * 137.5) / 100, lines: lines.slice(0, 1 + i % 4), ship: { country: ctry[i % 3], postcode: String(10000 + i * 31 % 89999), pos: [Math.round(i * 1.37 * 1e4) / 1e4, Math.round(i * 2.11 * 1e4) / 1e4] } });
    return out;
  }
  unified.warm = function (opts) {                                                            // call once when the page is idle: the first big pack then skips 30 to 60 ms of cold-start work. A made-up 1,200-row list is packed and opened one column at a time, every pack and every open in a task of its own (each about 3 to 10 ms), and the result is thrown away
    opts = opts || {}; var po = { mode: 'balanced', wasm: opts.wasm }, wo = { wasm: opts.wasm }, N = 1200, names = ['id', 'from', 'to', 'w', 'x', 'y', 't', 'kind', 'hot'], make = [
      function (i) { return i; }, function (i) { return i % 97; }, function (i) { return (i * 7) % 211; }, function (i) { return (i % 13) * 0.25; }, function (i) { return i * 0.5; },
      function (i) { return Math.round(Math.sin(i / 50) * 1e5) / 1e3; }, function (i) { return 1700000000000 + i * 977; }, function (i) { return 'k' + (i % 5); }, function (i) { return i % 3 === 0; }];
    function rows(j) { var out = [], i, o; for (i = 0; i < N; i++) { o = {}; o[names[j]] = make[j](i); out.push(o); } return out; }
    function step(j) {                                                                        // column j: a task to pack it, a task to open it
      var b;
      return nextTask().then(function () { b = autoPack(rows(j), po); return nextTask(); }).then(function () { autoUnpack(b, wo); return nextTask(); }).then(function () {
        try { var vw = unified.view(b); vw.column(names[j]); vw.get(5); } catch (e) { /* not worth an error */ }                   // a small view and a pager too, in a task of their own, so their first real use starts warm
        try { var pg = unified.pager(rows(j), { pageRows: 512, livePages: 2 }); pg.get(5); pg.get(700); } catch (e2) { /* same */ }
        return j + 1 < names.length ? step(j + 1) : true;
      });
    }
    return Promise.resolve(unified.ready ? unified.ready() : true).then(function () { return step(0); }).then(function () {
      var sm = Array.isArray(opts.sample) ? opts.sample.slice(0, 300) : null, b2;                                    // the app's own rows (up to 300): packed and opened twice, each in a task of its own
      if (!sm && opts.sample !== false && CHROMIUM_UA) sm = madeUpRecords(300);                                                    // none given: made-up records of the usual mix (whole numbers, short and patterned text, flags, date-times, decimals, lists, a nested record with a coordinate pair) so the first real pack of records starts warm too
      if (!sm || sm.length < 16) return true;
      function rep(k) { return nextTask().then(function () { b2 = autoPack(sm, po); return nextTask(); }).then(function () { autoUnpack(b2, wo); return k < 1 ? rep(k + 1) : true; }); }
      var xs = [], ix, hx = '0123456789abcdef', uu = [], sp = [];                                      // Chromium only (see CHROMIUM_UA above): made-up UUID-text and sparse-optional lists, packed and opened twice each in tasks of their own, so those first real packs start warm too
      function hh(n, i) { var t = ''; for (var q = 0; q < n; q++) t += hx[(i * 7 + q * 5 + (q * i % 11)) & 15]; return t; }
      for (ix = 0; CHROMIUM_UA && opts.sample !== false && !Array.isArray(opts.sample) && ix < 300; ix++) { uu.push({ id: hh(8, ix) + '-' + hh(4, ix + 1) + '-4' + hh(3, ix + 2) + '-a' + hh(3, ix + 3) + '-' + hh(12, ix + 4), n: ix, ok: ix % 2 === 0 }); var o = { id: ix }; if (ix % 3 === 0) o.a = ix * 3; if (ix % 5 === 0) o.b = 'tag' + (ix % 30); if (ix % 7 === 0) o.c = true; if (ix % 11 === 0) o.d = null; if (ix % 2 === 0) o.e = Math.round(ix * 37.1) / 100; sp.push(o); }
      if (CHROMIUM_UA && opts.sample !== false && !Array.isArray(opts.sample)) xs.push(uu, sp);
      function ex(k) { if (k >= xs.length) return true; return nextTask().then(function () { b2 = autoPack(xs[k], po); return nextTask(); }).then(function () { autoUnpack(b2, wo); return nextTask(); }).then(function () { b2 = autoPack(xs[k], po); return nextTask(); }).then(function () { autoUnpack(b2, wo); return ex(k + 1); }); }
      return rep(0).then(function () { return ex(0); });
    }).then(function () { return true; }, function () { return false; });   // a warm-up that fails is not worth an error: false
  };
  unified.pool = makePool;
  unified.packColumns = jso.packColumns;
  unified.layerOf = layerOf;
  unified.freeBuffers = freeBuffers; unified.keeper = keeper; unified.pager = pager; unified.heap = heapInfo; unified.profile = profile; unified.estimateBytes = estimateBytes;
  unified.core = MC; unified.objects = jso; unified.jso = jso; unified.picker = PK;
  return unified;
});
