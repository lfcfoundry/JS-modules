/*!
 * lfcp2-edit.js: edit an LFCP format 2 file while it stays packed, and save only what changed.
 * Edits wait in a change list per column; reads merge them on the fly. save() keeps every unchanged piece byte for
 * byte, appends the re-packed columns, a new index and a new head, and counts the bytes left dead. Once dead bytes
 * pass 20% of the file, needsRepack() says so, and save({ compact: true }) repacks the whole file at full size.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 0.1.0
 */
(function (root, factory) {
  var core = root.Lfcp2Core || (typeof require === 'function' ? require('./lfcp2-core.js') : null);
  var api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Lfcp2Edit = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  var I = C._i, KIND_NUM = 0, MAJOR = 2, MAGIC = 0x3143464c, LIMIT = 0.2;

  function edit(file) {
    var f = file instanceof Uint8Array ? file : new Uint8Array(file), h, cache, changes, nChanges;
    function rebase(b) {
      f = b; h = C.open(f);
      if (h.flags & 1) throw new Error('LFCP: stream files are edited after a repack to a saved file (save({ compact: true }) on its columns)');
      cache = {}; changes = {}; nChanges = 0;
    }
    rebase(f);
    function idx(name) { var i = h.byName[name]; if (i === undefined) throw new Error('LFCP: no column ' + name); return i; }
    function base(i) { return cache[i] || (cache[i] = C.read(f, h.cols[i].name, h)); }
    function get(name, row) {
      var i = idx(name), m = changes[i];
      if (m && m.has(row)) return m.get(row);
      var v = base(i)[row]; return h.cols[i].kind === KIND_NUM && v !== v ? null : v;
    }
    function set(name, row, value) {
      var i = idx(name);
      if (!(row >= 0 && row < h.rows) || row !== Math.floor(row)) throw new RangeError('LFCP: row ' + row + ' is outside 0 to ' + (h.rows - 1));
      if (value !== null && value !== undefined) {
        if (h.cols[i].kind === KIND_NUM ? typeof value !== 'number' : typeof value !== 'string') throw new TypeError('LFCP: column ' + name + ' holds ' + (h.cols[i].kind === KIND_NUM ? 'numbers' : 'text') + '; got ' + typeof value);
      } else value = null;
      var m = changes[i] || (changes[i] = new Map()); if (!m.has(row)) nChanges++; m.set(row, value);
    }
    // the whole column with edits merged (numbers: Float64Array with NaN for null; text: array of strings and nulls)
    function column(name) {
      var i = idx(name), b = base(i), m = changes[i];
      if (!m) return b;
      var out = h.cols[i].kind === KIND_NUM ? new Float64Array(b) : b.slice(), num = h.cols[i].kind === KIND_NUM;
      m.forEach(function (v, r) { out[r] = v === null && num ? NaN : v; });
      return out;
    }
    function names() { return h.cols.map(function (c) { return c.name; }); }
    function headBody() {
      if (h.headBody) return h.headBody;
      var dv = new DataView(f.buffer, f.byteOffset, f.byteLength); return f.subarray(16, 16 + dv.getUint32(8, true));
    }
    function appState() { return I.readHeadBody2(headBody()).app; }
    function needsRepack() { return h.dead > f.length * LIMIT; }

    function save(opts) {
      opts = opts || {};
      var nc = h.cols.length, n = h.rows, i;
      if (opts.compact) {
        var all = {}; for (i = 0; i < nc; i++) all[h.cols[i].name] = column(h.cols[i].name);
        var out = C.pack(all, { pairs: true, app: opts.app !== undefined ? opts.app : appState() });
        rebase(out); return out;
      }
      // columns to re-pack: edited ones, plus every column that is read through one of them (links follow source groups)
      var redo = new Uint8Array(nc), grew = true;
      for (i = 0; i < nc; i++) if (changes[i]) redo[i] = 1;
      while (grew) {
        grew = false;
        for (i = 0; i < nc; i++) { var c = h.cols[i]; if (!redo[i] && c.link && (redo[c.src] || (c.src2 !== undefined && redo[c.src2]))) { redo[i] = 1; grew = true; } }
      }
      var enc = new Array(nc), dead = h.dead;
      for (i = 0; i < nc; i++) if (redo[i]) {
        enc[i] = I.encodeColumn(column(h.cols[i].name), h.cols[i].kind === KIND_NUM, n).e;
        var c2 = h.cols[i]; (c2.link ? [c2.t, c2.ei, c2.ev] : [c2.e]).forEach(function (x) { if (x) x.refs.forEach(function (rf) { dead += rf[1]; }); });
      }
      // kept bytes: the start head and every piece, up to the old index (the old index and tail are replaced)
      var kept = h.indexStart, parts = [f.subarray(0, kept)], off = kept, ix = new I.Buf(4096);
      function put(p) { var pad = (8 - (off & 7)) & 7; if (pad) { parts.push(new Uint8Array(pad)); off += pad; } parts.push(p.b); var o = off; off += p.b.length; return o; }
      function oldEnc(e) { ix.vu(e.kind); ix.vu(e.enc); ix.vu(e.params.length); e.params.forEach(function (q) { ix.vu(q); }); ix.vu(e.refs.length); e.refs.forEach(function (rf) { ix.vu(rf[0]); ix.vu(rf[1]); ix.vu(rf[2]); }); }
      function newEnc(e) { ix.vu(e.kind); ix.vu(e.enc); ix.vu(e.params ? e.params.length : 0); if (e.params) e.params.forEach(function (q) { ix.vu(q); }); ix.vu(e.ps.length); e.ps.forEach(function (p) { var o = put(p); ix.vu(o); ix.vu(p.b.length); ix.vu(p.raw); }); }
      ix.vu(n); ix.vu(nc);
      for (i = 0; i < nc; i++) {
        var c3 = h.cols[i], nb = I.te.encode(c3.name); ix.vu(nb.length); ix.bytes(nb);
        if (redo[i]) { ix.vu(0); newEnc(enc[i]); continue; }
        if (c3.link) {
          ix.vu(c3.link); ix.vu(c3.src); if (c3.link === 2) ix.vu(c3.src2); ix.vu(c3.kA); ix.vu(c3.ne); oldEnc(c3.t);
          if (c3.ne) { oldEnc(c3.ei); oldEnc(c3.ev); }
        } else { ix.vu(0); oldEnc(c3.e); }
      }
      // newest head: unchanged columns' entries copied, re-packed columns' entries written fresh
      var ob = headBody(), oh = I.readHeadBody2(ob), hb = new I.Buf(ob.length + 256);
      hb.vu(1); hb.vu(n); hb.vu(nc);
      for (i = 0; i < nc; i++) {
        if (!redo[i]) { var sp = oh.cols[i].span; hb.bytes(ob.subarray(sp[0], sp[1])); continue; }
        var one = I.writeHead([h.cols[i].name], [enc[i]], [null], n, 0, null), rd = new I.Rd(one); rd.vu(); rd.vu(); rd.vu();
        hb.bytes(one.subarray(rd.p, one.length - 1));
      }
      var app = opts.app !== undefined ? opts.app : oh.app, ab = app ? I.te.encode(JSON.stringify(app)) : new Uint8Array(0); hb.vu(ab.length); hb.bytes(ab);
      var hbody = hb.out(); ix.vu(dead); ix.vu(hbody.length); ix.bytes(hbody);
      var Z = I.Z(), raw = ix.out(), zi = Z.compress(raw, 3), useZ = zi.length < raw.length, ib = useZ ? zi : raw;
      var pad = (8 - (off & 7)) & 7; if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
      parts.push(ib); off += ib.length;
      var tail = new Uint8Array(24), dv = new DataView(tail.buffer);
      dv.setUint32(0, ib.length, true); dv.setUint32(4, useZ ? raw.length : 0, true); dv.setUint32(8, Z.crc32(ib) >>> 0, true); dv.setUint32(12, 2, true);
      dv.setUint16(16, MAJOR, true); dv.setUint16(18, 0, true); dv.setUint32(20, MAGIC, true);
      parts.push(tail); off += 24;
      var file = new Uint8Array(off), p = 0; for (i = 0; i < parts.length; i++) { file.set(parts[i], p); p += parts[i].length; }
      // the start head stays for first-bytes readers, marked "newer head at the end" (flags bit 1)
      var sdv = new DataView(file.buffer); sdv.setUint16(6, sdv.getUint16(6, true) | 2, true);
      rebase(file);
      save.kept = kept;   // bytes 8 to kept are unchanged from the previous file: storage can write only the rest
      return file;
    }
    return {
      names: names, rows: function () { return h.rows; }, get: get, set: set, column: column,
      changes: function () { return nChanges; }, dead: function () { return h.dead; }, needsRepack: needsRepack,
      save: save, kept: function () { return save.kept || 0; }, bytes: function () { return f; }
    };
  }
  return { version: '0.1.0', edit: edit };
});
