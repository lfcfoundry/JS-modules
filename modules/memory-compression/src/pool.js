// Copyright (c) 2026 LFC Foundry. MIT License. Part of memory-compression.js; build.py joins the pieces in src/ (this line is left out of the built file).

  // ================================================================ packAsync's workers
  // makePool({ size }): workers that run the number picker for packAsync(value, { workers: pool }). Each worker is this same file loaded from a blob: URL, so a page that sets a content-security-policy
  // needs worker-src blob: for it. Without Worker, or when new Worker() throws, pool.run answers on the page; when a worker is blocked later (the error event) or goes silent for 10 s, the waiting runs reject and packAsync packs the plain way, so the bytes never differ and the promise always settles. pool.close() ends the workers.
  function planHelpers(keep, cap) {   // default helper count, the core-plan rule (modules/core-plan 1.0): real cores (threads / 2 from 8 threads up) minus keep,
    // at most half of the memory at 256 MB a helper (memory unknown: 4 GB), at most cap, at least 1. A count the caller gives still wins.
    var nav = typeof navigator === 'object' && navigator || {}, t = Math.floor(+nav.hardwareConcurrency) || 4, c = t >= 8 ? Math.ceil(t / 2) : t, m = +nav.deviceMemory || 4;
    return Math.max(1, Math.min(c - (keep || 0), Math.floor(m * 2), cap || 8));
  }
  function makePool(opts) {
    opts = opts || {};
    var size = opts.size > 0 ? Math.floor(opts.size) : Math.min(3, planHelpers(1)), ws = [], url = null, pending = {}, nextId = 1, watchdog = opts.timeout > 0 ? opts.timeout : 10000, usable = typeof Worker === 'function' && typeof Blob === 'function' && typeof URL === 'function' && typeof URL.createObjectURL === 'function';
    function fail(why) {                                           // a worker could not start, was blocked (content-security-policy), crashed or went silent: this pool answers on the page from now on, and every waiting run rejects so packAsync packs the plain way
      var id, p, k;
      usable = false;
      for (k = 0; k < ws.length; k++) { try { ws[k].terminate(); } catch (x) { } }
      ws = [];
      if (url) { try { URL.revokeObjectURL(url); } catch (x) { } url = null; }
      for (id in pending) { p = pending[id]; delete pending[id]; p.fail(why); }
    }
    function begin() {
      var src, i, w;
      if (!usable || ws.length) return;
      try {
        src = 'var MC=' + unified.workerSource() + ';self.onmessage=function(ev){var d=ev.data,out=[],tr=[],i,r,b;for(i=0;i<d.jobs.length;i++){r=null;try{if(d.jobs[i].kind===1){r=MC.objects.cols(d.jobs[i].src,d.jobs[i].n,d.jobs[i].a,d.jobs[i].wopts);out.push({id:d.jobs[i].id,ctl:r.ctl,blob:r.blob,v5:r.v5});tr.push(r.ctl.buffer);tr.push(r.blob.buffer);continue;}r=MC.objects.adapt(d.jobs[i].src,d.jobs[i].mode,d.jobs[i].wasm,d.jobs[i].quick,d.jobs[i].fastRead,d.jobs[i].auto,d.jobs[i].level);}catch(e){r=null;if(d.jobs[i].kind===1){out.push({id:d.jobs[i].id,fail:1});continue;}}if(r&&r.bytes){b=r.bytes.slice();out.push({id:d.jobs[i].id,bytes:b,z:r.z,gain:r.gain,v3:r.v3});tr.push(b.buffer);}else out.push({id:d.jobs[i].id,bytes:null,z:0});}self.postMessage({out:out},tr);};';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        for (i = 0; i < size; i++) {
          w = new Worker(url);
          w.onmessage = function (ev) { var o = ev.data.out, k, p; for (k = 0; k < o.length; k++) { p = pending[o[k].id]; if (p) { delete pending[o[k].id]; p.ok(o[k]); } } };
          w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); fail('worker error'); };      // a blocked blob: worker reports here, later than new Worker()
          w.onmessageerror = function () { fail('worker message error'); };
          ws.push(w);
        }
      } catch (err) { fail('no worker'); }
    }
    function run(jobs) {
      var order = [], load = [], mine = [], i, k, w, ps = [], rows = 0, timer = null, results = new Array(jobs.length), all;
      begin();
      if (!usable || !ws.length) return pageJobs(jobs);
      for (i = 0; i < jobs.length; i++) { order.push(i); rows += jobs[i].n; }
      order.sort(function (a, b) { return jobs[b].n - jobs[a].n; });
      for (w = 0; w < ws.length; w++) { load.push(0); mine.push([]); }
      for (k = 0; k < order.length; k++) { w = load.indexOf(Math.min.apply(null, load)); load[w] += jobs[order[k]].n; mine[w].push(order[k]); }
      for (w = 0; w < ws.length; w++) {
        if (!mine[w].length) continue;
        (function (w) {
          var msg = [], tr = [];
          mine[w].forEach(function (ix) {
            var id = nextId++; msg.push({ id: id, kind: jobs[ix].kind, src: jobs[ix].src, n: jobs[ix].n, a: jobs[ix].a, wopts: jobs[ix].wopts, mode: jobs[ix].mode, wasm: jobs[ix].wasm, quick: jobs[ix].quick, fastRead: jobs[ix].fastRead, auto: jobs[ix].auto, level: jobs[ix].level }); tr.push(jobs[ix].src.buffer);
            ps.push(new Promise(function (res, rej) { pending[id] = { fail: function (why) { rej(new Error('MemoryCompression pool: ' + why)); }, ok: function (o) { results[ix] = o.fail ? { fail: 1 } : o.ctl ? { ctl: o.ctl, blob: o.blob, v5: o.v5 } : { bytes: o.bytes || null, z: o.z, gain: o.gain, v3: o.v3 }; res(); } }; }));
          });
          try { ws[w].postMessage({ jobs: msg }, tr); } catch (err) { fail('postMessage failed'); }
        })(w);
      }
      all = Promise.all(ps);
      timer = setTimeout(function () { fail('no answer from the workers'); }, watchdog + rows / 100);              // never wait for ever on a worker that was blocked without an error
      if (timer && timer.unref) timer.unref();
      return all.then(function (r) { clearTimeout(timer); return results; }, function (err) { clearTimeout(timer); throw err; });
    }
    var primed = false, handle;
    function start() {                                             // pool.start(): make the workers now and pack a small made-up list once with them (the result is thrown away), so the first real packAsync does not pay for loading the file and for the first run of the code on both sides
      var sample = [], i;
      begin();
      if (primed || !usable || !ws.length) return Promise.resolve(false);
      primed = true;
      try {
        for (i = 0; i < 2500; i++) sample.push({ id: i, a: (i * 7919) % 900, b: (i * 104729) % 913, w: ((i * 31) % 1000) / 10, t: 1700000000 + i * 37 + (i * i) % 29 });
        return unified.packAsync(sample, { mode: 'balanced', workers: handle }).then(function () { return true; }, function () { return false; });   // resolves true once the first real pack will meet warm workers
      } catch (err) { return Promise.resolve(false); }
    }
    function close() { fail('closed'); }
    handle = { run: run, close: close, start: start, size: size };
    return handle;
  }
  // packColumns(cols, opts): a table given as columns ({key: array or typed array or a nested {key: ...} of the same length}) packed to the SAME bytes
  // pack() writes for the matching list of records, without building or reading the row objects. (prototype)
  function isColObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) && Object.getPrototypeOf(v) === OP; }
  function colsLen(cols) {
    var keys = Object.keys(cols), n = -1, j, v, m;
    if (!keys.length || keys.length > MAX_FUSED_KEYS) return -1;
    for (j = 0; j < keys.length; j++) {
      v = cols[keys[j]];
      m = isColObj(v) ? colsLen(v) : (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))) ? v.length : -1;
      if (m < 0 || (n >= 0 && m !== n)) return -1; n = m;
    }
    return n;
  }
  function colsToRows(cols, n) {
    var keys = Object.keys(cols), out = new Array(n), i, j, o, sub = [];
    for (j = 0; j < keys.length; j++) sub.push(isColObj(cols[keys[j]]) ? colsToRows(cols[keys[j]], n) : cols[keys[j]]);
    for (i = 0; i < n; i++) { o = {}; for (j = 0; j < keys.length; j++) o[keys[j]] = sub[j][i]; out[i] = o; }
    return out;
  }
  Enc.prototype.recordsFrom = function (cols, n) {
    var c = this.ctl, keys = Object.keys(cols), nk = keys.length, j, dir, st, v, path = this.path;
    c.u8(CT_RECORDS); c.varint(1); c.varint(nk);
    for (j = 0; j < nk; j++) { if (wellFormed(keys[j])) { c.u8(0); c.str(keys[j]); } else { c.u8(1); this.str16(keys[j]); } }
    dir = this.dirStart(nk);
    for (j = 0; j < nk; j++) {
      st = this.dirColumnBegin(j, keys, path); v = cols[keys[j]];
      if (isColObj(v)) { this.depth++; this.recordsFrom(v, n); this.depth--; } else this.column(v, n);
      this.dirColumnEnd(dir, st, j);
    }
    this.path = path;
  };
  function packColumns(cols, opts) {
    opts = opts || {};
    if (!TEXT_ENC) jfail('this environment has no TextEncoder');
    if (!isColObj(cols)) jfail('packColumns takes an object of columns');
    var n = colsLen(cols), e, c;
    if (n < 0) jfail('packColumns: every column must be an array or typed array of the same length');
    e = new Enc(opts);
    if (n < MIN_COLUMN || e.refs) return pack(colsToRows(cols, n), opts);
    c = e.ctl; POOL_ON = opts.pool !== false;
    try { e.depth++; c.u8(T_COLS); c.varint(n); e.depth++; e.recordsFrom(cols, n); e.depth -= 2; } finally { POOL_ON = true; }
    return finishPack(e, e.ctl.done(), e.blobs, opts);
  }

