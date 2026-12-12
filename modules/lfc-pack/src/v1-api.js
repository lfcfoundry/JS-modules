// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack-format1.js (joined by build.py in place of src/v2-api.js; since 1.2.5).
  // ================================================================ lfc-pack-format1.js: format 1 only
  // The same code as lfc-pack.js without format 2 (no LfcPack.tables, no memory-compression copy), about a third less to load:
  // for helper workers that only write and read format 1 (LFCP Workbench's import helpers: 46 -> 31 ms per fresh worker in
  // Chromium 156). packColumnsParallel writes format 1 here. A format 2 file is refused with a plain message.
  (function () {
    function v1Bytes(b) {
      if (b instanceof Uint8Array) return b;
      if (b instanceof ArrayBuffer) return new Uint8Array(b);
      if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      return null;
    }
    function isV2(b) {   // as LfcPack.tables.isTableFile in lfc-pack.js: major 2 in the last 8 bytes, the "LFC1" mark kept
      b = v1Bytes(b); if (!b || b.length < 16) return false;
      var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length;
      return dv.getUint32(n - 4, true) === 0x3143464c && (dv.getUint16(n - 8, true) === 2 || dv.getUint16(n - 8, true) === 3);   // 2.0: format 3 too
    }
    ['open', 'unpack', 'info', 'metadata', 'stats', 'summary', 'pyramids', 'graph', 'geo', 'view', 'views', 'aggregate', 'unpackText', 'unpackTables', 'unpackRowsParallel',
      'unpackColumns', 'unpackColumnsParallel', 'unpackRows'].forEach(function (nm) {
      var f = api[nm]; if (typeof f !== 'function') return;
      api[nm] = function (bytes) { if (isV2(bytes)) throw new Error('LfcPack: this is a format 2 table file and lfc-pack-format1.js reads format 1 only. Load lfc-pack.js to read it.'); return f.apply(this, arguments); };
    });
    api.isTableFile = isV2; api.format1Only = true;
    api.apiVersion = 1;
  })();
