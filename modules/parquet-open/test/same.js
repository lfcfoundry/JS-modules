/* Copyright (c) 2026 LFC Foundry. MIT License.
   Shared by test/run.js (Node) and tests/parquet-open-browser.js (the page): does a table read by parquet-open hold what pyarrow reads from the same file? */
(function (root) {
  'use strict';
  var dv = new DataView(new ArrayBuffer(8));
  function hex(n) { return n.toString(16).padStart(8, '0'); }
  function num(v) { if (v !== v) return 'dnan'; dv.setFloat64(0, v); return 'd' + hex(dv.getUint32(0)) + hex(dv.getUint32(4)); }
  function cell(v) {
    if (v === undefined) return 'undefined'; if (v === null) return '~'; if (v === true) return 'T'; if (v === false) return 'F'; if (typeof v === 'number') return num(v); if (typeof v === 'string') return 's' + v;
    if (v instanceof Uint8Array) return 'b' + Array.from(v, function (x) { return x.toString(16).padStart(2, '0'); }).join(''); if (Array.isArray(v)) return '[' + v.map(cell).join(',') + ']';
    return '{' + Object.keys(v).map(function (k) { return k + ':' + cell(v[k]); }).join(',') + '}';
  }
  /** '' when table t holds rows [lo, lo + t.count) of the wanted columns, else where it first differs. */
  function sameTable(t, want, lo) {
    var i, j, c, w, g, v, flat; lo = lo || 0; if (t.names.join('|') !== want.map(function (c) { return c.name; }).join('|')) return 'names ' + t.names;
    for (j = 0; j < want.length; j++) {
      c = t.columns[j]; w = want[j]; flat = c.type !== 'nested';
      for (i = 0; i < t.count; i++) { g = c.get(i); if (cell(g) !== w.cells[lo + i]) return c.name + ' (' + c.declared + ') row ' + i + ': got ' + cell(g).slice(0, 60) + ', want ' + String(w.cells[lo + i]).slice(0, 60); }
      if (c.values.length !== t.count) return c.name + ' length ' + c.values.length;
      for (i = 0; i < t.count; i++) {
        v = c.nulls && c.nulls[i] ? null : c.type === 'boolean' ? c.values[i] === 1 : c.values[i]; if (cell(v) !== w.cells[lo + i]) return c.name + ' values, row ' + i;
        if (flat && c.nulls && (c.type === 'text' || c.type === 'blob') && c.values[i] !== null && c.nulls[i]) return c.name + ' empty cell not null, row ' + i;
        if (w.exact && c.inexact && c.declared !== 'INT96' && String(c.exact[i]) !== w.exact[lo + i]) return c.name + ' exact, row ' + i + ': ' + c.exact[i] + ', want ' + w.exact[lo + i];
        if (w.exact && !c.inexact && /^U?INT(8|16|32|64)$/.test(c.declared) && v !== null && String(v) !== w.exact[lo + i]) return c.name + ' was rounded without a word, row ' + i;
      }
    }
    return '';
  }
  /** the made-up file 'split': 20,000 rows worked out here instead of being stored */
  function sameSplit(t) {
    var i, s; if (t.count !== 20000) return 'rows ' + t.count;
    for (i = 0; i < 20000; i++) { if (t.columns[0].get(i) !== (i % 9 ? i * 1.5 : null)) return 'n row ' + i; s = i % 13 ? (i % 3 ? '\u00e4' : '') + i * 7919 % 20011 : null; if (t.columns[1].get(i) !== s || t.columns[1].values[i] !== s) return 's row ' + i; if (t.columns[2].get(i).join() !== [i, i + 1].slice(0, i % 3).join()) return 'l row ' + i; } return '';
  }
  function wanted(all, f) { return f.cols.map(function (c) { var x = all.cols[c]; return { name: x.name, cells: x.cells.slice(f.from, f.from + f.rows), exact: x.exact && x.exact.slice(f.from, f.from + f.rows) }; }); }
  function check(t, all, f) { return f.name === 'split' ? sameSplit(t) : t.count !== f.rows ? 'rows ' + t.count + ', want ' + f.rows : sameTable(t, wanted(all, f)); }
  var api = { cell: cell, sameTable: sameTable, wanted: wanted, check: check }; if (typeof module === 'object' && module.exports) module.exports = api; else root.PqSame = api;
}(typeof self !== 'undefined' ? self : this));
