/*!
 * lfcp-readers.js: opens LFCP format 4 files in a web page with the Go reader (compiled to WebAssembly). For looking into and checking files.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 0.3.0 (API 0)
 *
 * Preview: format 4 is not final yet, so a later version may be needed for the files of the finished format.
 * Needs WebAssembly (page policy 'wasm-unsafe-eval' and nothing else) and DecompressionStream('gzip'). One file, no other dependency, no network.
 * Contains the Go runtime glue wasm_exec.js and a Go-built wasm (licenses: NOTICE-go.txt). Source and rebuild: ../go and build.sh.
 *
 *   await LfcpReaders.init();               // unpacks and starts the wasm once; keep it for the page's life
 *   var t = LfcpReaders.open(bytes);        // Uint8Array of the whole file; throws an Error for a file it refuses
 *   t.rows; t.names; t.kinds; t.edited
 *   t.cells(column, from, count)            // cells as text, the way the original CSV had them; null = empty
 *   t.csv()                                 // Uint8Array: the whole table as CSV
 *   t.close()                               // lets the file go
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LfcpReaders = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var WASM_GZ_B64 = '@@WASM@@';
  var ready = null, go4 = null;

  function loadGo() {
    var g = typeof globalThis !== 'undefined' ? globalThis : self;
/*@@WASM_EXEC@@*/
    return g.Go;
  }

  async function gunzip(b64) {
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }

  function init() {
    if (!ready) {
      ready = (async function () {
        var Go = loadGo(), go = new Go(), r = await WebAssembly.instantiate(await gunzip(WASM_GZ_B64), go.importObject);
        go.run(r.instance);   // runs until the page closes; the Go side parks itself after registering
        for (var i = 0; i < 200 && !globalThis.__lfcp4Go; i++) await new Promise(function (ok) { setTimeout(ok, 1); });
        if (!globalThis.__lfcp4Go) throw new Error('lfcp-readers: the WebAssembly part did not start');
        go4 = globalThis.__lfcp4Go;
      })();
      ready.catch(function () { ready = null; });
    }
    return ready;
  }

  function call(name, args) {
    if (!go4) throw new Error('lfcp-readers: call init() first');
    var r = go4[name].apply(null, args);
    if (!r) throw new Error('lfcp-readers: the reader stopped (out of memory?); reload the page');
    if (r.error !== undefined) throw new Error('lfcp-readers: ' + r.error);
    return r.ok;
  }

  return {
    init: init,
    open: function (bytes) {
      var t = call('open', [bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)]);
      return {
        rows: t.rows, names: t.names, kinds: t.kinds, edited: t.edited,
        cells: function (column, from, count) { return call('cells', [t.id, typeof column === 'string' ? t.names.indexOf(column) : column, from || 0, count === undefined ? t.rows : count]); },
        csv: function () { return call('csv', [t.id]); },
        close: function () { call('close', [t.id]); }
      };
    },
    version: '0.3.0',
    apiVersion: 0
  };
});
