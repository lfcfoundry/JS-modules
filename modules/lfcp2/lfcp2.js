/*!
 * lfcp2.js: one front door for LFCP files. Reads the last 16 bytes, then hands the file to the reader for its format major.
 * Major 2 (the rewrite) is read here; major 1 files go to today's decoder-only build (lfc-pack-read.js), which loads only
 * when an old file is opened. Unknown majors and non-LFCP bytes are refused with a plain message.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 0.1.0
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Lfcp2 = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var MAGIC = 0x3143464c; // "LFC1" read as a little-endian u32: kept at the end of every major so old readers refuse cleanly
  var NEWEST = 2;
  var legacy = null, legacyUrl = 'lfc-pack-read.js';

  function bytesOf(b) {
    if (b instanceof Uint8Array) return b;
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    throw new TypeError('LFCP: expected bytes (Uint8Array or ArrayBuffer)');
  }

  // { major, minor } from the trailer, or an Error saying why the bytes are not readable.
  function formatOf(input) {
    var b = bytesOf(input);
    if (b.length < 16) throw new Error('LFCP: not an LFCP file (shorter than 16 bytes)');
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length;
    if (dv.getUint32(n - 4, true) !== MAGIC) throw new Error('LFCP: not an LFCP file (no LFC1 mark at the end)');
    var major = dv.getUint16(n - 8, true), minor = dv.getUint16(n - 6, true);
    if (major < 1 || major > NEWEST) throw new Error('LFCP: unsupported format major ' + major + ' (this reader reads 1 to ' + NEWEST + '); update the reader');
    return { major: major, minor: minor };
  }

  // Where the major-1 reader comes from: a script URL in pages and workers, or the module itself (Node, bundlers).
  function setLegacy(x) { if (typeof x === 'string') legacyUrl = x; else legacy = x; }

  function loadLegacy() {
    if (legacy) return Promise.resolve(legacy);
    if (root.LfcPack) { legacy = root.LfcPack; return Promise.resolve(legacy); }
    if (typeof require === 'function' && typeof module === 'object') {
      try { legacy = require('../lfc-pack/lfc-pack-read.js'); return Promise.resolve(legacy); } catch (e) { /* fall through */ }
    }
    if (typeof importScripts === 'function') { importScripts(legacyUrl); legacy = root.LfcPack; return Promise.resolve(legacy); }
    if (typeof document !== 'undefined') {
      return new Promise(function (ok, bad) {
        var s = document.createElement('script'); s.src = legacyUrl; s.async = true;
        s.onload = function () { legacy = root.LfcPack; legacy ? ok(legacy) : bad(new Error('LFCP: old-format reader did not load')); };
        s.onerror = function () { bad(new Error('LFCP: could not load the old-format reader from ' + legacyUrl)); };
        document.head.appendChild(s);
      });
    }
    return Promise.reject(new Error('LFCP: no way to load the old-format reader here; call Lfcp2.setLegacy(LfcPack)'));
  }

  function join(parts, n) {
    var allNum = parts.every(function (p) { return p && typeof p.length === 'number' && ArrayBuffer.isView(p); }), out, o = 0, i, j;
    if (allNum) { out = new Float64Array(n); for (i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; } return out; }
    out = new Array(n); for (i = 0; i < parts.length; i++) for (j = 0; j < parts[i].length; j++) out[o++] = parts[i][j];
    return out;
  }

  // Major 1 behind the same small interface the major-2 reader will give: names, read(name), readAll().
  function openMajor1(L, b) {
    var blocks = null, names = null, rows = 0;
    function all() {
      if (blocks) return blocks;
      var r = L.unpackColumns(b, { nulls: 'NaN' }); blocks = Array.isArray(r) ? r : [r]; return blocks;
    }
    function readBlocks(keys) { var r = L.unpackColumns(b, { keys: keys, nulls: 'NaN' }); return Array.isArray(r) ? r : [r]; }
    function collect(bl, k) {
      var parts = [], n = 0, i, c;
      for (i = 0; i < bl.length; i++) { c = bl[i].cols[k]; if (!c) { c = new Array(bl[i].n); } parts.push(c); n += bl[i].n; }
      return join(parts, n);
    }
    var h = {
      major: 1,
      read: function (name) { return collect(readBlocks([name]), name); },
      readAll: function () { var bl = all(), out = {}, ks = h.names(); for (var i = 0; i < ks.length; i++) out[ks[i]] = collect(bl, ks[i]); return out; },
      names: function () {
        if (names) return names;
        var seen = Object.create(null), bl = all(); names = [];
        for (var i = 0; i < bl.length; i++) for (var k in bl[i].cols) if (!seen[k]) { seen[k] = 1; names.push(k); }
        return names;
      },
      rows: function () { if (!rows) { var bl = all(); for (var i = 0; i < bl.length; i++) rows += bl[i].n; } return rows; }
    };
    return h;
  }

  // open(bytes) -> Promise of a reader: { major, names(), rows(), read(name), readAll() }.
  function open(input) {
    var b = bytesOf(input), f = formatOf(b);
    if (f.major === 1) return loadLegacy().then(function (L) { return (L.init ? Promise.resolve(L.init()) : Promise.resolve()).then(function () { return openMajor1(L, b); }); });
    return loadMajor2().then(function (C) { return openMajor2(C, b); });
  }

  // Major 2: the static reader (lfcp2-core.js), or the stream reader (lfcp2-stream.js) when tail flag bit 0 is set.
  var core = null, stream = null;
  function setMajor2(c, s) { if (c) core = c; if (s) stream = s; }
  function loadMajor2() {
    core = core || root.Lfcp2Core || null; stream = stream || root.Lfcp2Stream || null;
    if (!core && typeof require === 'function' && typeof module === 'object') {
      try { core = require('./lfcp2-core.js'); stream = stream || require('./lfcp2-stream.js'); } catch (e) { /* fall through */ }
    }
    if (!core) return Promise.reject(new Error('LFCP: load lfcp2-core.js (and lfcp2-stream.js for stream files) before opening a format 2 file'));
    return Promise.resolve(core.init()).then(function () { return core; });
  }
  function openMajor2(C, b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    // every format 2 file starts with the "LFCP" start head (major 2); anything else is damaged or mislabeled
    if (dv.getUint32(0, true) !== 0x5043464c || dv.getUint16(4, true) !== 2) throw new Error('LFCP: damaged format 2 file (no start head)');
    var isStream = (dv.getUint32(b.length - 12, true) & 1) === 1;
    if (isStream) {
      if (!stream) throw new Error('LFCP: this is a stream file; load lfcp2-stream.js to read it');
      var all = null, get = function () { return all || (all = stream.readAll(b)); };
      return {
        major: 2, stream: true,
        names: function () { return Object.keys(get()); },
        rows: function () { var k = Object.keys(get()); return k.length ? get()[k[0]].length : 0; },
        read: function (name) { var v = get()[name]; if (!v) throw new Error('LFCP: no column ' + name); return v; },
        readAll: get
      };
    }
    var h = C.open(b);
    return {
      major: 2, stream: false,
      names: function () { return h.cols.map(function (c) { return c.name; }); },
      rows: function () { return h.rows; },
      read: function (name) { return C.read(b, name, h); },
      readAll: function () { return C.readAll(b, h); },
      head: function () { return C.head(b); }
    };
  }

  return { version: '0.1.0', formatOf: formatOf, open: open, setLegacy: setLegacy, setMajor2: setMajor2, NEWEST: NEWEST };
});
