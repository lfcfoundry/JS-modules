// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py; since 1.0.0).
// Format 2 tables: edit a file while it stays packed, and save only what changed.
// edit an LFCP format 2 file while it stays packed, and save only what changed.
// Edits wait in a change list per column; reads merge them on the fly. save() keeps every unchanged piece byte for
// byte, rewrites the head in place at the start of the file (in the room the writer left after it), appends patches,
// re-packed columns and a new index, and counts the bytes left dead. Once dead bytes
// pass 20% of the file, needsRepack() says so, and save({ compact: true }) repacks the whole file at full size.
function v2Edit(C) {
  'use strict';
  var I = C._i, KIND_NUM = 0, MAGIC = 0x3143464c, LIMIT = 0.2;

  // a patched column's head entry: the old facts, kept only where the patches cannot have made them wrong
  // (sorted order, distinct count and top words are dropped; min, max, nulls, longest, types are updated)
  var T_WHOLE = 1, T_DEC = 2, T_DBL = 3, T_DATE = 4, T_TEXT = 6, T_LABEL = 7;
  function headEntry(hb, c, num, patch, base, n, nullsExact) {
    var type = c.type, param = c.param, nulls = c.nulls, mn = c.min, mx = c.max, longest = c.longest, ascii = c.ascii, unsigned = c.unsigned, fmt = c.format || '';
    var re = null; if (type === T_DATE) I.DATE_FORMATS.forEach(function (d) { if (d[1] === fmt) re = d[0]; });
    patch.forEach(function (v, r) {
      var old = base[r], wasNull = old === null || old === undefined || (num && old !== old);
      if (wasNull) nulls--; if (v === null) { nulls++; return; }
      if (num) {
        if (!(v >= mn)) mn = v; if (!(v <= mx)) mx = v; if (v < 0) unsigned = false;
        if (type === T_WHOLE && v !== Math.floor(v)) { type = T_DBL; param = 0; }
        if (type === T_WHOLE) { var a = Math.max(Math.abs(mn), Math.abs(mx) + 1), bits = a <= 128 ? 8 : a <= 32768 ? 16 : a <= 2147483648 ? 32 : 53; if (bits > param) param = bits; }
        if (type === T_DEC) { var p10 = Math.pow(10, param), y = Math.round(v * p10); if (y / p10 !== v) { type = T_DBL; param = 0; } }
      } else {
        var b = I.te.encode(v); if (b.length > longest) longest = b.length;
        for (var j = 0; j < b.length; j++) if (b[j] >= 128) { ascii = false; break; }
        if (type === T_DATE && !(re && re.test(v))) { type = T_TEXT; fmt = ''; }
      }
    });
    if (nullsExact !== undefined) nulls = nullsExact;
    var nb = I.te.encode(c.name), fl = (nulls ? 1 : 0) | (ascii ? 2 : 0) | (num && c.wordsSorted ? 8 : 0) | (unsigned ? 16 : 0) | (c.linkFrom ? 32 : 0) | (c.linkFrom && c.linkFrom.length > 1 ? 64 : 0);
    hb.vu(nb.length); hb.bytes(nb); hb.vu(type); hb.vu(param); hb.vu(fl); hb.vu(0); hb.vu(nulls); hb.vu(0); hb.vu(longest);
    hb.vu(c.linkFrom ? c.linkFrom[0] : 0); hb.vu(c.linkFrom && c.linkFrom.length > 1 ? c.linkFrom[1] : 0); hb.vu(c.encoding);
    if (type === T_WHOLE || type === T_DEC || type === T_DBL) { var f8 = new Uint8Array(16), dv = new DataView(f8.buffer); dv.setFloat64(0, mn === undefined ? 0 : mn, true); dv.setFloat64(8, mx === undefined ? 0 : mx, true); hb.bytes(f8); }
    var fm = I.te.encode(fmt); hb.vu(fm.length); hb.bytes(fm); hb.vu(0);
  }
  function edit(file) {
    var f = file instanceof Uint8Array ? file : new Uint8Array(file), h, cache, changes, nChanges, filePatches, ord, xcols, nBase, nPhys, rowEdits, ord0, nPhys0;
    function rebase(b) {
      f = b; h = C.open(f);
      if (h.flags & 1) throw new Error('LFCP: stream files are edited after a repack to a saved file (save({ compact: true }) on its columns)');
      if (h.skipped && h.skipped.length) throw new Error('LFCP: this file has columns this lfc-pack cannot read (' + h.skipped.join(', ') + '); update lfc-pack to edit it');
      cache = {}; changes = {}; nChanges = 0; filePatches = {}; rowEdits = 0;
      for (var i = 0; i < h.cols.length; i++) if (h.cols[i].np) filePatches[i] = I.patchesOf(h, i);
      // (2.0) rows: changes are kept by stored row number; ord lists stored rows in read order (null: every stored row in
      // order); xcols holds the rows added since the last full Save (stored after the index's rows)
      nBase = h.rmap ? h.rmap.base : h.rows; ord = h.rmap ? Array.from(I.rowOrder(h)) : null; xcols = null; nPhys = nBase; ord0 = ord;
      if (h.rmap) { xcols = Object.create(null); var xn = 0; for (var q = 0; q < ord.length; q++) if (ord[q] >= nBase && ord[q] + 1 > xn + nBase) xn = ord[q] + 1 - nBase;
        if (h.rmap.xt[1]) { var xb = f.subarray(h.rmap.xt[0], h.rmap.xt[0] + h.rmap.xt[1]), xt = h.rmap.xt[2] ? I.Z().decompress(xb, h.rmap.xt[2]) : xb, xh = C.open(xt); xn = Math.max(xn, xh.rows);
          h.cols.forEach(function (c) { xcols[c.name] = xh.byName[c.name] !== undefined ? Array.from(C.read(xt, c.name, xh), function (v) { return c.kind === KIND_NUM && v !== v ? null : v; }) : []; }); }
        h.cols.forEach(function (c) { var a = xcols[c.name] || (xcols[c.name] = []); while (a.length < xn) a.push(null); });
        nPhys = nBase + xn; }
      nPhys0 = nPhys;
    }
    function rowCount() { return ord ? ord.length : nBase; }
    function phys(row) { return ord ? ord[row] : row; }
    rebase(f);
    function idx(name) { var i = h.byName[name]; if (i === undefined) throw new Error('LFCP: no column ' + name); return i; }
    function base(i) { return cache[i] || (cache[i] = I.storedCol(h, i)); }   // stored rows (patches applied)
    function physVal(i, p) {
      var m = changes[i]; if (m && m.has(p)) return m.get(p);
      var v = p < nBase ? base(i)[p] : xcols[h.cols[i].name][p - nBase]; return h.cols[i].kind === KIND_NUM && v !== v ? null : v === undefined ? null : v;
    }
    function get(name, row) {
      var i = idx(name);
      if (!(row >= 0 && row < rowCount())) return undefined;
      return physVal(i, phys(row));
    }
    function set(name, row, value) {
      var i = idx(name);
      if (!(row >= 0 && row < rowCount()) || row !== Math.floor(row)) throw new RangeError('LFCP: row ' + row + ' is outside 0 to ' + (rowCount() - 1));
      row = phys(row);
      if (value !== null && value !== undefined) {
        if (h.cols[i].kind === KIND_NUM ? typeof value !== 'number' : typeof value !== 'string') throw new TypeError('LFCP: column ' + name + ' holds ' + (h.cols[i].kind === KIND_NUM ? 'numbers' : 'text') + '; got ' + typeof value);
      } else value = null;
      var m = changes[i] || (changes[i] = new Map()); if (!m.has(row)) nChanges++; m.set(row, value);
    }
    // the whole column with edits merged (numbers: Float64Array with NaN for null; text: array of strings and nulls)
    function column(name) {
      var i = idx(name), b = base(i), m = changes[i], num = h.cols[i].kind === KIND_NUM;
      if (!ord) {
        if (!m) return b;
        var out = num ? new Float64Array(b) : b.slice();
        m.forEach(function (v, r) { out[r] = v === null && num ? NaN : v; });
        return out;
      }
      var n = ord.length, o2 = num ? new Float64Array(n) : new Array(n), q, v2;
      for (q = 0; q < n; q++) { v2 = physVal(i, ord[q]); o2[q] = v2 === null && num ? NaN : v2; }
      return o2;
    }
    // (2.0) insertRows(at, { name: values }): rows put before row `at` (rowCount() adds them at the end); a column left out
    // gets nulls. deleteRows(at, count). Both are kept as a row order plus the added rows; save() writes only those, and a
    // repack (save({ compact: true }) or the idle repack) makes a plain file again.
    function insertRows(at, cols) {
      var n = rowCount(); if (!(at >= 0 && at <= n) || at !== Math.floor(at)) throw new RangeError('LFCP: insert position ' + at + ' is outside 0 to ' + n);
      var ks = Object.keys(cols || {}), m = -1;
      ks.forEach(function (k) { idx(k); var l = cols[k].length; if (m >= 0 && l !== m) throw new Error('LFCP: insertRows columns have different lengths'); m = l; });
      if (m <= 0) return 0;
      ks.forEach(function (k) { var num = h.cols[idx(k)].kind === KIND_NUM; for (var q = 0; q < m; q++) { var v = cols[k][q]; if (v !== null && v !== undefined && !(num ? typeof v === 'number' : typeof v === 'string')) throw new TypeError('LFCP: column ' + k + ' holds ' + (num ? 'numbers' : 'text') + '; got ' + typeof v); } });
      if (!ord) { ord = new Array(nBase); for (var q2 = 0; q2 < nBase; q2++) ord[q2] = q2; }
      if (!xcols) { xcols = Object.create(null); h.cols.forEach(function (c) { xcols[c.name] = []; }); }
      h.cols.forEach(function (c) { var a = xcols[c.name], src = cols[c.name]; for (var q3 = 0; q3 < m; q3++) { var v = src ? src[q3] : null; a.push(v === undefined || (typeof v === 'number' && v !== v) ? null : v); } });
      var ids = new Array(m); for (var q4 = 0; q4 < m; q4++) ids[q4] = nPhys + q4; nPhys += m;
      ord = ord.slice(0, at).concat(ids, ord.slice(at)); rowEdits++; return m;
    }
    function deleteRows(at, count) {
      var n = rowCount(); count = count === undefined ? 1 : count;
      if (!(at >= 0 && at <= n) || at !== Math.floor(at) || !(count >= 0) || at + count > n) throw new RangeError('LFCP: rows ' + at + ' to ' + (at + count - 1) + ' are outside 0 to ' + (n - 1));
      if (!count) return 0;
      if (!ord) { ord = new Array(nBase); for (var q = 0; q < nBase; q++) ord[q] = q; }
      ord.splice(at, count); rowEdits++; return count;
    }
    function names() { return h.cols.map(function (c) { return c.name; }); }
    function headBody() {
      var dv = new DataView(f.buffer, f.byteOffset, f.byteLength); return f.subarray(I.HEAD_FIXED, I.HEAD_FIXED + dv.getUint32(8, true));
    }
    function appState() { return I.readHeadBody2(headBody()).app; }
    function needsRepack() { return h.dead > f.length * LIMIT; }

    function save(opts) {
      opts = opts || {};
      var nc = h.cols.length, n = h.rows, i;
      if (opts.compact) {
        var all = Object.create(null); for (i = 0; i < nc; i++) all[h.cols[i].name] = column(h.cols[i].name);
        var Zc = I.Z(), keepParts = h.parts.filter(function (pt) { return pt.kind < 4; }).map(function (pt) { var pb = f.subarray(pt.off, pt.off + pt.len); return { name: pt.name, kind: pt.kind, bytes: pt.raw ? Zc.decompress(pb, pt.raw) : pb }; });
        var out = C.pack(all, { pairs: true, app: opts.app !== undefined ? opts.app : appState(), parts: keepParts });
        rebase(out); return out;
      }
      // an edited column keeps its encoding and lists its changed rows as patches (links read through the unpatched
      // values, so nothing that depends on it changes). Past 5% of the rows, the column is re-packed instead, and so is
      // every column read through it (links follow source groups).
      var patch = new Array(nc), redo = new Uint8Array(nc), grew = true, rowMode = !!ord;
      var gone = null, added = null, xOld = null;
      if (rowMode) {   // (2.0) inserted or deleted rows: changes to added rows go into the added rows; the rest become patches
        n = ord.length;
        // rows deleted and added since this file was opened (their nulls change the head's null counts)
        var here = new Uint8Array(nPhys), q9; for (q9 = 0; q9 < ord.length; q9++) here[ord[q9]] = 1;
        gone = []; if (ord0) { for (q9 = 0; q9 < ord0.length; q9++) if (!here[ord0[q9]]) gone.push(ord0[q9]); } else for (q9 = 0; q9 < nBase; q9++) if (!here[q9]) gone.push(q9);
        gone.sort(function (x, y) { return x - y; }); added = []; for (q9 = nPhys0; q9 < nPhys; q9++) if (here[q9]) added.push(q9);
        xOld = Object.create(null); h.cols.forEach(function (c) { xOld[c.name] = xcols[c.name].slice(); });
        for (i = 0; i < nc; i++) if (changes[i]) { var xa = xcols[h.cols[i].name]; changes[i].forEach(function (v, r) { if (r >= nBase) xa[r - nBase] = v; }); }
      }
      for (i = 0; i < nc; i++) if (changes[i]) {
        var all2 = new Map(); if (filePatches[i]) { var fp = filePatches[i]; for (var q = 0; q < fp.pos.length; q++) all2.set(fp.pos[q], h.cols[i].kind === KIND_NUM && fp.vals[q] !== fp.vals[q] ? null : fp.vals[q]); }
        changes[i].forEach(function (v, r) { if (r < nBase) all2.set(r, v); });
        if (all2.size > nBase * 0.05 && !rowMode) redo[i] = 1; else if (all2.size) patch[i] = all2;
      }
      while (grew) {
        grew = false;
        for (i = 0; i < nc; i++) { var c = h.cols[i]; if (!redo[i] && c.link && (c.link === 3 ? c.srcs.some(function (x) { return redo[x]; }) : redo[c.src] || (c.src2 !== undefined && redo[c.src2]))) { redo[i] = 1; grew = true; } }
      }
      var enc = new Array(nc), dead = h.dead, tailFlags;
      for (i = 0; i < nc; i++) if (redo[i]) {
        enc[i] = I.encodeColumn(column(h.cols[i].name), h.cols[i].kind === KIND_NUM, n, h.major === 3).e;
        var c2 = h.cols[i]; (c2.link ? [c2.t, c2.ei, c2.ev, c2.pl] : [c2.e]).concat(c2.np ? [c2.pp, c2.pv] : []).forEach(function (x) { if (x) x.refs.forEach(function (rf) { dead += rf[1]; }); });
      }
      for (i = 0; i < nc; i++) if (patch[i] && h.cols[i].np) [h.cols[i].pp, h.cols[i].pv].forEach(function (x) { x.refs.forEach(function (rf) { dead += rf[1]; }); });
      // newest head: unchanged columns' entries copied, patched and re-packed columns' entries written fresh
      var ob = headBody(), oh = I.readHeadBody2(ob), cb = new I.Buf(ob.length + 256);
      for (i = 0; i < nc; i++) {
        if (rowMode) {   // null counts kept exact; min, max and longest widened by changed and added values (a repack makes them exact)
          var numc = h.cols[i].kind === KIND_NUM, nm0 = h.cols[i].name, wide = new Map(patch[i] || []), xa2 = xcols[nm0], nu = 0, q7, lv;
          var isN = function (v) { return v === null || v === undefined || numc && v !== v; };
          if (changes[i]) { var lc = column(nm0); for (q7 = 0; q7 < lc.length; q7++) if (isN(lc[q7])) nu++; }   // cells changed: count on the rows as read
          else {
            nu = oh.cols[i].nulls; var gb = gone.filter(function (x) { return x < nBase; }), gv = gb.length ? I.storedAt(h, i, gb) : [];
            for (q7 = 0; q7 < gv.length; q7++) if (isN(gv[q7])) nu--;
            for (q7 = 0; q7 < gone.length; q7++) if (gone[q7] >= nBase && isN(xOld[nm0][gone[q7] - nBase])) nu--;
            for (q7 = 0; q7 < added.length; q7++) if (isN(xa2[added[q7] - nBase])) nu++;
          }
          for (q7 = 0; q7 < added.length; q7++) wide.set(added[q7], xa2[added[q7] - nBase]);
          headEntry(cb, oh.cols[i], numc, wide, patch[i] ? base(i) : [], n, nu); continue;
        }
        if (patch[i]) { headEntry(cb, oh.cols[i], h.cols[i].kind === KIND_NUM, patch[i], base(i), n); continue; }
        if (!redo[i]) { var sp = oh.cols[i].span; cb.bytes(ob.subarray(sp[0], sp[1])); continue; }
        var one = I.writeHead([h.cols[i].name], [enc[i]], [null], n, 0, null), rd = new I.Rd(one); rd.vu(); rd.vu(); rd.vu(); rd.vu();
        cb.bytes(one.subarray(rd.p, one.length - 1));
      }
      var app = opts.app !== undefined ? opts.app : oh.app, ab = app ? I.te.encode(JSON.stringify(app)) : new Uint8Array(0); cb.vu(ab.length); cb.bytes(ab);
      var colsApp = cb.out();
      function headWith(shift) {
        var hb = new I.Buf(colsApp.length + 64); hb.vu(2); hb.vu(n); hb.vu(nc);
        I.writeParts(hb, h.parts.filter(function (pt) { return pt.kind < 4; }).map(function (pt) { return { name: pt.name, kind: pt.kind, off: pt.off + shift, len: pt.len, raw: pt.raw }; }));
        hb.bytes(colsApp); return hb.out();
      }
      // the head is rewritten at the start, in place. If it outgrew its room, the file is rewritten with a bigger room
      // (every piece moves by the same amount; nothing is re-packed).
      var area = h.headArea, shift = 0, hbody = headWith(0);
      if (I.HEAD_FIXED + hbody.length > area) {
        var na = (hbody.length + 32 + I.headRoom(hbody.length) + 7) & ~7; shift = I.HEAD_FIXED + na - area; area = I.HEAD_FIXED + na; hbody = headWith(shift);
      }
      // kept bytes: every piece, from the end of the head area up to the old index (the old index and tail are replaced)
      var kept = h.indexStart, parts = [I.startHead(hbody, area - I.HEAD_FIXED, 0, h.major), f.subarray(h.headArea, kept)], off = kept + shift, ix = new I.Buf(4096);
      function put(p) { var pad = (8 - (off & 7)) & 7; if (pad) { parts.push(new Uint8Array(pad)); off += pad; } parts.push(p.b); var o = off; off += p.b.length; return o; }
      var hasDt = 0;
      var f3 = h.major === 3, idx3 = ix, feat = null;   // format 3: each column's entry goes in with its feature list and length (I.putEntry)
      function oldEnc(e) { if (e.enc === I.E_DATE) { hasDt = 1; if (feat) I.dateFeats(e, feat); } if (feat && e.enc) feat[e.enc] = 1; ix.vu(e.kind); ix.vu(e.enc); ix.vu(e.params.length); e.params.forEach(function (q) { ix.vu(q); }); ix.vu(e.refs.length); e.refs.forEach(function (rf) { ix.vu(rf[0] + shift); ix.vu(rf[1]); ix.vu(rf[2]); if (f3) ix.vu((rf[3] || 0) >>> 0); }); }
      function newEnc(e) { if (e.enc === I.E_DATE) { hasDt = 1; if (feat) I.dateFeats(e, feat); } if (feat && e.enc) feat[e.enc] = 1; ix.vu(e.kind); ix.vu(e.enc); ix.vu(e.params ? e.params.length : 0); if (e.params) e.params.forEach(function (q) { ix.vu(q); }); ix.vu(e.ps.length); e.ps.forEach(function (p) { var o = put(p); ix.vu(o); ix.vu(p.b.length); ix.vu(p.raw); if (f3) ix.vu(I.pieceCheck(p)); }); }
      if (rowMode && !f3) throw new Error('LFCP: inserting or deleting rows needs a format 3 file (repack with oldestReader 2.0)');
      ix.vu(rowMode ? nBase : n); ix.vu(nc); if (f3) { ix.vu(2); ix.vu(0); }
      function endCol() { if (f3) { I.putEntry(idx3, feat, ix.out()); ix = idx3; feat = null; } }
      for (i = 0; i < nc; i++) {
        var c3 = h.cols[i], nb = I.te.encode(c3.name); ix.vu(nb.length); ix.bytes(nb);
        if (f3) { feat = {}; if (rowMode) feat[I.FEAT_ROWS] = 1; ix = new I.Buf(256); }
        if (redo[i]) { ix.vu(0); newEnc(enc[i]); ix.vu(0); endCol(); continue; }
        if (c3.link === 3) {
          ix.vu(3); ix.vu(c3.srcs.length); c3.srcs.forEach(function (x) { ix.vu(x); }); ix.vu(c3.P); ix.vu(c3.ne); oldEnc(c3.pat); oldEnc(c3.cd); if (c3.ne) oldEnc(c3.ev); if (feat) feat[13] = 1;
        } else if (c3.link) {
          ix.vu(c3.link); ix.vu(c3.src); if (c3.link === 2) ix.vu(c3.src2); ix.vu(c3.kA); ix.vu(c3.ne); oldEnc(c3.t);
          if (c3.ne) { oldEnc(c3.ei); oldEnc(c3.ev); } if (feat) feat[c3.link === 2 ? 11 : 10] = 1;
          if (c3.nat && feat) { feat[22] = 1; if (c3.pl) oldEnc(c3.pl); }   // (2.0) numbered by root codes: kept as written
        } else { ix.vu(0); oldEnc(c3.e); }
        if (patch[i]) {
          var rowsP = Array.from(patch[i].keys()).sort(function (x, y) { return x - y; }), np = rowsP.length, gaps = new Float64Array(np), last = 0, num = c3.kind === KIND_NUM;
          var vals = num ? new Float64Array(np) : new Array(np);
          for (var j = 0; j < np; j++) { gaps[j] = rowsP[j] - last; last = rowsP[j]; var v = patch[i].get(rowsP[j]); vals[j] = num && v === null ? NaN : v; }
          ix.vu(np); newEnc({ kind: 0, enc: 0, params: [], ps: [I.zpiece(I.varints(gaps, np))] }); newEnc(I.encodeColumn(vals, num, np, f3).e); if (feat) feat[20] = 1;
        } else if (c3.np) { ix.vu(c3.np); oldEnc(c3.pp); oldEnc(c3.pv); if (feat) feat[20] = 1; }
        else ix.vu(0);
        endCol();
      }
      if (f3) {   // the facts part stays where it is; columns changed by this save are marked stale (a repack makes them fresh)
        var fr = h.factsRef, st = {}, sk; for (sk in h.stale || {}) st[sk] = 1; for (i = 0; i < nc; i++) if (redo[i] || patch[i] || rowMode) st[i] = 1;
        var sl = Object.keys(st); if (fr) { ix.vu(fr[0] + shift); ix.vu(fr[1]); ix.vu(fr[2]); ix.vu((fr[3] || 0) >>> 0); } else { ix.vu(0); ix.vu(0); ix.vu(0); ix.vu(0); }
        ix.vu(sl.length); sl.forEach(function (x) { ix.vu(+x); });
      }
      if (rowMode) {   // row order as runs of stored rows, then the added rows as a small table of their own
        if (h.rmap) [h.rmap.ord, h.rmap.xt].forEach(function (rf) { dead += rf[1]; });
        var rb = new I.Buf(64 + ord.length), runs = [], a0 = -1, l0 = 0;
        for (var q8 = 0; q8 < ord.length; q8++) { if (l0 && ord[q8] === a0 + l0) l0++; else { if (l0) runs.push(a0, l0); a0 = ord[q8]; l0 = 1; } } if (l0) runs.push(a0, l0);
        rb.vu(runs.length / 2); runs.forEach(function (x) { rb.vu(x); });
        var op = I.zpiece(rb.out()), oo = put(op), xr = [0, 0, 0];
        if (nPhys > nBase) { var xt = Object.create(null); h.cols.forEach(function (c) { var a = xcols[c.name]; xt[c.name] = c.kind === KIND_NUM ? Float64Array.from(a, function (v) { return v === null ? NaN : v; }) : a.slice(); });
          var xp = { b: C.pack(xt), raw: 0 }; xr = [put(xp), xp.b.length, 0]; }
        ix.vu(dead); ix.vu(n); ix.vu(oo); ix.vu(op.b.length); ix.vu(op.raw); ix.vu(I.pieceCheck(op)); ix.vu(xr[0]); ix.vu(xr[1]); ix.vu(xr[2]);
      } else ix.vu(dead);
      tailFlags = 2 | 4 | (rowMode ? 8 : 0);   // other tables, documents and files stay where they are; their directory is in the start head
      var Z = I.Z(), raw = ix.out(), zi = Z.compress(raw, 3), useZ = zi.length < raw.length, ib = useZ ? zi : raw;
      var pad = (8 - (off & 7)) & 7; if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
      parts.push(ib); off += ib.length;
      var tail = new Uint8Array(24), dv = new DataView(tail.buffer);
      dv.setUint32(0, ib.length, true); dv.setUint32(4, useZ ? raw.length : 0, true); dv.setUint32(8, Z.crc32(ib) >>> 0, true); dv.setUint32(12, tailFlags, true);
      dv.setUint16(16, h.major, true); dv.setUint16(18, f3 ? 0 : hasDt ? 2 : h.cols.some(function (c, ci) { return c.link === 3 && !redo[ci]; }) ? 1 : 0, true); dv.setUint32(20, MAGIC, true);
      parts.push(tail); off += 24;
      var file = new Uint8Array(off), p = 0; for (i = 0; i < parts.length; i++) { file.set(parts[i], p); p += parts[i].length; }
      rebase(file);
      // storage can write only what changed: bytes 0 to head() and kept() to the end. With a shift, the whole file changed.
      save.head = shift ? file.length : area; save.kept = shift ? 0 : kept;
      return file;
    }
    return {
      names: names, rows: rowCount, get: get, set: set, column: column, insertRows: insertRows, deleteRows: deleteRows,
      changes: function () { return nChanges; }, dead: function () { return h.dead; }, needsRepack: needsRepack,
      save: save, kept: function () { return save.kept || 0; }, head: function () { return save.head || 0; }, bytes: function () { return f; }
    };
  }
  return { version: '0.1.0', edit: edit };
}
