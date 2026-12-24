// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // How many helpers by default: the core-plan rule (modules/core-plan 1.0): real cores (threads / 2 from 8 threads up) minus keep, at most half of
  // the memory at 256 MB a helper (memory unknown: 4 GB), at most 8, at least 1. Node: its own thread count by the same rule. opts.workers still wins.
  function planHelpers(keep) {
    var nav = typeof navigator !== 'undefined' && navigator || {}, t = Math.floor(+nav.hardwareConcurrency) || (typeof require === 'function' && typeof process === 'object' && require('os').cpus().length) || 4;
    var c = t >= 8 ? Math.ceil(t / 2) : t, m = +nav.deviceMemory || 4;
    return Math.max(1, Math.min(c - (keep || 0), Math.floor(m * 2), 8));
  }

  // ================================================================ helper workers: only byte work moves (CRC, zstd, number columns); strings and rows are built on the calling thread
  // 1.8.0: in browsers a helper gets the page's compiled wasm modules in its first message ({ kind: 'mods' }) and starts from them instead of compiling its own copy
  // (16 helpers compiling at once kept WebKitGTK's on the slow tier: a helper's first taxi piece 1.2 s, 0.2-0.5 s with the page's modules)
  function modsNow() { var o = null, k; if (typeof Worker !== 'function' || typeof WebAssembly !== 'object') return null; for (k in MODS) if (MODS[k] instanceof WebAssembly.Module) (o = o || {})[k] = MODS[k]; return o; }
  function workerSource(full, wm) {
    var io = full ? '{ _v1: true' : '{ readOnly: true, _v1: true';
    return 'var JF = (' + jfFactory.toString() + ')(), boot = function (o) { var p; try { p = Promise.resolve(JF.init(o)); } catch (e) { p = Promise.reject(e); } p.catch(function () {}); return p; }, ready = ' + (wm ? 'null' : 'boot(' + io + ' })') + ', send, onMsg;\n' +
      'if (typeof self === "undefined" && typeof require === "function") { var wt = require("worker_threads"); send = function (m, t) { wt.parentPort.postMessage(m, t); }; wt.parentPort.on("message", function (m) { onMsg(m); }); }\n' +
      'else { send = function (m, t) { self.postMessage(m, t); }; self.onmessage = function (e) { onMsg(e.data); }; }\n' +
      'onMsg = function (m) { if (m.kind === "mods") { if (!ready) ready = boot(' + io + ', modules: m.mods }); return; } if (!ready) ready = boot(' + io + ' }); ready.then(function () { if (m.kind === "t") { JF._trimPacker(); return; } if (m.kind === "p") send({ id: m.id, started: true }, []); var go = function () { var r = JF._job(m); send(r.msg, r.transfer); }; if (m.blob) m.blob.slice(m.a, m.e).arrayBuffer().then(function (x) { m.buf = new Uint8Array(x); m.blob = null; go(); }, function (er) { send({ id: m.id, error: "blob read failed: " + (er && er.message || er) }, []); }); else go(); }, function (er) { if (m.kind === "t") return; var tr = []; [m.buf, m.nb, m.np].forEach(function (u) { if (u && u.buffer && tr.indexOf(u.buffer) < 0) tr.push(u.buffer); }); send({ id: m.id, dead: true, why: String(er && er.message || er), m: m }, tr); }); };\n';
  }
  function runJob(m) {   // in a helper: { id, kind, buf, crc, want } -> { msg, transfer }
    try {
      if (m.kind === 'p') {   // pack one run of whole blocks: the slice is dropped as soon as it is packed
        var eqo = []; var out = packMany([{ name: null, bytes: m.buf }], Object.assign({}, m.opts, { _eqout: eqo, _piece: true })); m.buf = null;
        var f = openFile(out);
        return { msg: { id: m.id, bytes: out, bodyEnd: f.footer.sec[SEC_EQF] ? JSON.parse(tdr.decode(f.footer.sec[SEC_EQF]))[0] : f.footer.bodyEnd, blocks: f.blocks, zone: f.zone, tail: (jsonSec(f.footer.sec[SEC_FLAGS]) || {}).tail, picked: m.opts && m.opts._picked, eqf: eqo }, transfer: [out.buffer] };
      }
      if (m.kind === 'w') return { msg: { id: m.id, warm: true }, transfer: [] };
      if (m.kind === 'c') return b28Job(m);   // B28: one number column of a packRowsParallel block   // helper start-up only: the wasm is loaded by the time this answers
      var b = m.buf; if (crcJS(b, 0) !== m.crc) throw new Error('block ' + m.id + ' checksum mismatch');
      var F = m.kind === 'f' ? flatFrames(S.zdec, b, m.want, true) : nestedFrames(S.zdec, b);
      return { msg: { id: m.id, F: F }, transfer: m.kind === 'f' ? flatTransfer(F) : nestedTransfer(F) };
    } catch (e) {
      if (NO_ROOM.test(String(e && e.message))) return m.buf && m.kind !== 'c' ? { msg: { id: m.id, dead: true, why: String(e.message), m: m }, transfer: [m.buf.buffer] } : { msg: { id: m.id, error: String(e.message), lost: true }, transfer: [] };   // out of memory partway: another thread does this job
      return { msg: { id: m.id, error: String(e && e.message || e) }, transfer: [] };
    }
  }
  var NO_ROOM = /allocate memory|out of memory|memory allocation/i;
  // A helper that cannot start (no room for its WebAssembly memory, for example) answers each job with { dead, m } and hands the bytes back (since 2.0.1; before, it
  // never answered and the call waited forever). The job goes to a helper that did start, or to localHelper(): the same job code on the calling thread, so the bytes are the same.
  function runHere(m, onm) {
    init().then(function () { return m.blob ? m.blob.slice(m.a, m.e).arrayBuffer().then(function (x) { m.buf = new Uint8Array(x); m.blob = null; }) : null; })
      .then(function () { var r = m.kind === 'w' ? { id: m.id, warm: true } : runJob(m).msg; return r.dead ? { id: m.id, error: r.why } : r; }).then(onm, function (e) { onm({ id: m.id, error: String(e && e.message || e) }); });
  }
  function localHelper() {
    var onm = null;
    return { here: true, listen: function (f) { onm = f; }, post: function (m) { if (m.kind !== 't') setTimeout(function () { runHere(m, function (r) { if (onm) onm(r); }); }, 0); }, kill: function () { onm = null; } };
  }
  function tmNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function makePool(opts) {   // -> Promise of { unpack(bytes, opts), size, close() }
    opts = opts || {};
    var hc = planHelpers(0);
    var size = opts.workers || Math.min(2, planHelpers(1)), mods0 = modsNow(), src = workerSource(false, !!mods0), ws = [], i, url = null, W, inflight = [], pending = new Map(), nextJob = 0;
    function spawn() {
      var w;
      if (typeof Worker === 'function') { url = url || URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(url); w.onmessage = function (e) { done(w, e.data); }; w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); crashed(w); }; w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); }; if (mods0) w.postMessage({ kind: 'mods', mods: mods0 }); }
      else { W = W || require('worker_threads').Worker; w = new W(src, { eval: true }); w.on('message', function (m) { done(w, m); }); w.on('error', function () { crashed(w); }); w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); }; }
      w.busy = 0; return w;
    }
    function here() { var w = localHelper(); w.busy = 0; w.listen(function (m) { done(w, m); }); return w; }
    // a helper that never started, or whose script stopped: its jobs go back to the front of the queue (their bytes come back, or are copied from the file again; every block's
    // checksum is checked as always); with no helper left the calling thread does the jobs
    function dropHelper(w) { var at = ws.indexOf(w); if (at >= 0) ws.splice(at, 1); if (!ws.length) ws.push(here()); }
    function again(id, p, buf) {
      st.inflightJobs--; st.inflightBytes -= p.bytes; if (p.dropped) { pending.delete(id); return; }
      var j = p.j; j.m.buf = buf || null; jobs.unshift(j); st.queuedJobs++; st.queuedBytes += p.bytes; if (buf) st.queuedCopyBytes += p.bytes; p.bytes = 0; p.w = null; note();
    }
    function lost(w, m) { var p = pending.get(m.id); w.busy--; dropHelper(w); if (!w.busy) w.kill(); if (p) again(m.id, p, m.m.buf); pump(); }
    function crashed(w) { var mine = []; pending.forEach(function (p, id) { if (p.w === w) mine.push([id, p]); }); w.busy = 0; dropHelper(w); w.kill(); mine.reverse().forEach(function (x) { again(x[0], x[1], null); }); pump(); }
    // Byte accounting (since 0.9.0). Every job carries the byte size of the block it sends. "queued" = waiting for a helper; "in flight" = posted,
    // answer not yet back. A job's bytes are released when its answer arrives, when its call is canceled, or when the pool fails; never when it
    // merely starts. Worker count limits jobs, not bytes: maxInflightBytes (opt) is the byte limit for posted jobs. A single block larger than
    // the limit still runs, alone, so a call never waits forever.
    var maxInflight = opts.maxInflightBytes > 0 ? opts.maxInflightBytes : Infinity;
    var st = { queuedJobs: 0, queuedBytes: 0, queuedCopyBytes: 0, inflightJobs: 0, inflightBytes: 0, peakInflightBytes: 0, peakHeldCopyBytes: 0, copiedBytes: 0, canceledJobs: 0, cancelledJobs: 0 };
    function held() { return st.queuedCopyBytes + st.inflightBytes; }
    function note() { if (st.inflightBytes > st.peakInflightBytes) st.peakInflightBytes = st.inflightBytes; if (held() > st.peakHeldCopyBytes) st.peakHeldCopyBytes = held(); }
    var jobs = [], active = 0, wake = null;
    function done(w, m) {
      if (m.dead) { lost(w, m); return; }
      w.busy--; var p = pending.get(m.id); pending.delete(m.id);
      if (p) { st.inflightJobs--; st.inflightBytes -= p.bytes; }
      if (m.error) { if (p) p.reject(new Error(m.error)); } else if (p) p.resolve(m.F);
      pump(); rest();
    }
    function pump() {
      while (jobs.length) {
        var w = null, q; for (q = 0; q < ws.length; q++) if (ws[q].busy < 2 && (!w || ws[q].busy < w.busy)) w = ws[q];
        if (!w) return;
        var j = jobs[0];
        if (st.inflightJobs > 0 && st.inflightBytes + j.bytes > maxInflight) return;   // over the byte limit: wait for an answer (a job alone always runs)
        jobs.shift(); st.queuedJobs--; st.queuedBytes -= j.bytes;
        if (j.m.buf) st.queuedCopyBytes -= j.bytes; else { j.m.buf = j.make(); st.copiedBytes += j.bytes; }   // stable input: the private copy is made only now
        var p = pending.get(j.m.id); p.bytes = j.bytes; p.w = w; p.j = j; st.inflightJobs++; st.inflightBytes += j.bytes; note();
        w.busy++; w.post(j.m, [j.m.buf.buffer]);
      }
    }
    // make: returns the private copy; called at once (default) or at dispatch (stable input). call: the unpack call's record, for canceling.
    function submit(m, bytes, make, lazy, call) {
      return new Promise(function (resolve, reject) {
        m.id = nextJob++; pending.set(m.id, { resolve: resolve, reject: reject, bytes: 0, call: call });
        var j = { m: m, bytes: bytes, make: make, call: call };
        if (!lazy) { m.buf = make(); st.copiedBytes += bytes; st.queuedCopyBytes += bytes; }
        jobs.push(j); st.queuedJobs++; st.queuedBytes += bytes; note(); pump();
      });
    }
    function cancel(call, err) {   // drop this call's queued jobs now; its posted jobs finish in their helper and their answers are dropped
      for (var q = jobs.length - 1; q >= 0; q--) {
        var j = jobs[q]; if (j.call !== call) continue;
        jobs.splice(q, 1); st.queuedJobs--; st.queuedBytes -= j.bytes; if (j.m.buf) st.queuedCopyBytes -= j.bytes; j.m.buf = null; st.canceledJobs++, st.cancelledJobs++;
        var p = pending.get(j.m.id); pending.delete(j.m.id); if (p) p.reject(err);
      }
      pending.forEach(function (p, id) { if (p.call === call && !p.dropped) { p.dropped = true; var r = p.reject; p.resolve = p.reject = function () {}; r(err); } });
    }
    for (i = 0; i < size; i++) ws.push(spawn());
    function unpackPool(bytes, o) {
      o = o || {}; need(false);
      // P13l: equality reads (equals, or equals with anyOf) were not handled here, so pool.unpack returned every row. They go to the calling thread's equality reader,
      // which skips non-matching blocks and builds only the matching rows (Chromium 156, 300,000 rows: 54 ms there against 203 ms for the helpers' read-everything path)
      if (o.equals && !o._columns) { if (o.signal && o.signal.aborted) return Promise.reject(abortError(o.signal)); try { return Promise.resolve(unpack(bytes, o)); } catch (e) { return Promise.reject(e); } }
      var file = openFile(bytes), rn = makeNestedReader(S.zdec, sharedOf(file)), rf = makeFlatReader(S.zdec), range = o.range || null, want = null, k, n = file.blocks.length, i2;
      if (o.keys) { want = Object.create(null); for (k = 0; k < o.keys.length; k++) want[o.keys[k]] = 1; if (range) want[range.key] = 1; }
      var results = new Array(n), out = [], t0 = tmNow(), call = {}, signal = o.signal || null, lazy = !!o.stable;   // stable: true = the caller keeps these bytes unchanged until the call settles, so private copies are made only when a block is sent
      if (signal && signal.aborted) return Promise.reject(abortError(signal));
      for (i2 = 0; i2 < n; i2++) (function (i) {
        if ((o.table != null && (file.blocks[i][5] || 0) !== o.table) || !blockMayMatch(file, i, range)) { results[i] = Promise.resolve([]); return; }
        var b = file.blocks[i], kd = b[4];
        if (b[0] + b[1] > file.footer.bodyEnd) { results[i] = Promise.reject(new Error('block ' + i + ' out of range')); return; }
        if (kd === 'r') { results[i] = Promise.resolve(keepRows(rawRows(readRawBlock(S.zdec, blockBytes(file, i))), range)); return; }
        // Buffer.slice aliases caller storage; workers must receive an owned block copy.
        var makeCopy = function () {
          return typeof Buffer !== 'undefined' && Buffer.isBuffer && Buffer.isBuffer(file.bytes)
            ? new Uint8Array(file.bytes.buffer, file.bytes.byteOffset + b[0], b[1]).slice()
            : file.bytes.slice(b[0], b[0] + b[1]);
        };
        results[i] = submit({ kind: kd, buf: null, crc: b[2], want: kd === 'f' ? want : null }, b[1], makeCopy, lazy, call).then(function (F) {
          if (o._columns) { var cb = rf.columns(F, want, !!o._nan); if (o._onBlock) o._onBlock(cb, i, n); return [cb]; }   // B35: columns of this block, no rows; _onBlock (since 0.14.11): called as each block is read
          if (o._frames) return F;   // B38 (research): the decoded block itself; the caller builds its rows
          var ta = tmNow(), r = kd === 'f' ? rf.assemble(F, want) : rn.assemble(F);
          if (want && kd !== 'f') r = projectRows(r, want);
          r = keepRows(r, range);
          if (o.keys && range && o.keys.indexOf(range.key) < 0) r = projectRows(r, wantOf(o.keys));
          if (o.timing) { o.timing.assembleMs = (o.timing.assembleMs || 0) + (tmNow() - ta); o.timing.lastBlockAt = tmNow() - t0; }   // optional timing: main-thread row building after the helpers return columns
          return r;
        });
      })(i2);
      results.forEach(function (r) { r.catch(function () {}); });   // a canceled call rejects once, below; its other block promises must not report unhandled
      if (o._frames) return Promise.resolve(results);
      var all0 = signal ? null : Promise.all(results);
      if (signal) all0 = new Promise(function (res, rej) {
        var onAbort = function () { var e = abortError(signal); cancel(call, e); rej(e); };
        signal.addEventListener('abort', onAbort, { once: true });
        Promise.all(results).then(function (v) { signal.removeEventListener('abort', onAbort); res(v); }, function (e) { signal.removeEventListener('abort', onAbort); rej(e); });
      });
      // blocks are assembled in the order they finish; the result list is in block order
      return all0.then(function (all) { for (var a = 0; a < all.length; a++) for (var j = 0; j < all[a].length; j++) out.push(all[a][j]); return out; });
    }
    var retired = false;   // _retire: close once every posted and queued block has been answered (a read may still be running when its shared helpers are let go)
    function close() { ws.forEach(function (w) { w.kill(); }); if (url) URL.revokeObjectURL(url); }
    function rest() { if (retired && !pending.size) { retired = false; close(); } }
    function wantOf(keys) { var w = Object.create(null); keys.forEach(function (k) { w[k] = 1; }); return w; }
    function abortError(sg) { var r = sg && sg.reason; if (r instanceof Error) return r; var e = new Error('LfcPack: pool read canceled'); e.name = 'AbortError'; return e; }
    function stats() { var o2 = {}, k2; for (k2 in st) o2[k2] = st[k2]; o2.heldCopyBytes = held(); o2.maxInflightBytes = maxInflight === Infinity ? 0 : maxInflight; return o2; }
    return Promise.resolve({ size: size, unpack: unpackPool, stats: stats, close: close, _retire: function () { retired = true; rest(); } });
  }

  // ---- block-parallel pack (opt-in): consecutive blocks are cut exactly where one thread would cut them, each helper packs its run, and the parts are joined behind one footer; the file is the same bytes the single-thread pack writes
  // B30: Blob-range jobs. A Blob or File input is never read whole on the calling thread: block cuts come from 64 KB windows (same rule: the first newline at or after the cut point,
  // with the B22 head block cut first), and each helper reads its own byte range. Same bytes as packParallel on the bytes.
  function b30Cuts(blob, bb) {
    var n = blob.size, cuts = [0], q = 0, hd = headOn(n, bb);
    function win(at) { return blob.slice(at, Math.min(n, at + 65536)).arrayBuffer().then(function (x) { var u = new Uint8Array(x), k = u.indexOf(10); if (k >= 0) return at + k + 1; if (at + u.length >= n || !u.length) return n; return win(at + u.length); }); }
    function step() { if (q >= n) return cuts; var e = Math.min(n, q + (hd ? HEAD_BYTES : bb)); hd = false; if (e >= n) { cuts.push(n); q = n; return cuts; } return win(e).then(function (e2) { cuts.push(e2); q = e2; return step(); }); }
    return Promise.resolve(step());
  }
  function packParallel(input, opts) {   // -> Promise of bytes
    opts = packOpts(opts);
    var isBlob = typeof Blob !== 'undefined' && input instanceof Blob;
    if (isBlob && (opts.exact || opts.share || opts.balance || (opts.paths === 'auto' && !PATHS_RULE))) return input.arrayBuffer().then(function (x) { return packParallel(new Uint8Array(x), opts); });
    if (isBlob) return init().then(function () { return b30Cuts(input, opts.blockBytes || BLOCK_BYTES); }).then(function (c) { return packParallel0(input, opts, c); });
    return packParallel0(input, opts, null);
  }
  function packParallel0(input, opts, bcuts) {
    return init().then(function () {
      var T0 = Date.now(), blob = bcuts ? input : null, b = blob ? { length: blob.size } : bytesOf(input), bb = opts.blockBytes || BLOCK_BYTES, cuts = [0], q = 0, e, nl, hc = planHelpers(0);
      if (opts.balance && !opts.blockBytes) bb = Math.max(4 << 20, Math.min(bb, Math.ceil(b.length / Math.min(opts.workers || hc, 8))));   // experimental: about one block per helper; the file differs from pack() unless pack gets the same blockBytes
      if (opts.balance === 'even' && !opts.blockBytes) { var nb0 = Math.ceil(b.length / bb), w0 = Math.min(opts.workers || hc, 8); if (w0 > 1 && nb0 > 1) bb = Math.ceil(b.length / (Math.ceil(nb0 / w0) * w0)); }   // experimental: as many blocks as a whole number of rounds for the helpers, so none waits alone at the end; the file differs from pack() unless pack gets the same blockBytes
      var hd = headOn(b.length, bb); if (blob) cuts = bcuts; else while (q < b.length) { e = Math.min(b.length, q + (hd ? HEAD_BYTES : bb)); hd = false; if (e < b.length) { nl = b.indexOf(10, e); e = nl < 0 ? b.length : nl + 1; } cuts.push(e); q = e; }
      var nb = cuts.length - 1, w = Math.min(opts.workers || hc, 8, nb), per = Math.ceil(nb / Math.max(1, w)), groups = [], g, dyn = opts.dynamic !== false;
      if (blob && w < 2) return blob.arrayBuffer().then(function (x) { return pack(new Uint8Array(x), opts); });
      if (opts.exact || opts.share || w < 2) return pack(b, opts);   // exact mode, shared tables (one table built block after block) and small inputs stay on one thread
      if (dyn) for (g = 0; g < nb; g++) groups.push([cuts[g], cuts[g + 1]]);   // one job per block; a helper that finishes takes the next block, so the run does not wait on one slow run of blocks
      else for (g = 0; g < nb; g += per) groups.push([cuts[g], cuts[Math.min(nb, g + per)]]);
      var jopts = {}, k, tm = opts.timing; for (k in opts) if (k !== 'workers' && k !== 'timing') jopts[k] = opts[k]; jopts._nohead = true; jopts._nohead = true;   // B22: chunks are single blocks, the head rule is applied where they are cut
      // per-path strings (see packMany): in a long input, groups sent before group 0 answers each try both layouts on their first big block;
      // once group 0's pick is known, later groups follow it and an early group that picked the other way is packed again, so the file is the one pack() writes
      var pickWait = false, curPick = 1, sentWith = [], redo = [], parked = [], picked = [];
      if (jopts.paths === 'auto' && jopts._pick == null && !PATHS_RULE) { if (b.length < PATHS_TRY * bb) jopts._pick = 1; else if (PATHS_SAMPLE > 0) jopts._pick = samplePick(b, jopts); else pickWait = true; }
      if (tm) { tm.cut = Date.now() - T0; tm.groups = []; }   // optional phase timing: ms from the call start, filled in as the run goes
      return new Promise(function (resolve, reject) {
        var ws = [], results = new Array(groups.length), left = groups.length, failed = false;
        function release(ok) {   // finished helpers wait 3 s for the next call (they already hold the loaded wasm); a failed run ends them
          if (!ok) { ws.forEach(function (x) { x.kill(); }); ws = []; }
          else if (HELPER_TRIM_MS >= 0) { clearTimeout(trimTimer); trimTimer = setTimeout(function () { idleHelpers.forEach(function (x) { x.post({ kind: 't' }, []); }); }, HELPER_TRIM_MS); if (trimTimer.unref) trimTimer.unref(); }   // HELPER_TRIM_MS -1 (default): helpers keep their packer memory until they close 3 s after the last call; giving it back at once made every call grow it again (7-25% slower helper packs)
          idleHelpers = idleHelpers.concat(ws.filter(function (x) { return !x.here; })); ws = []; armIdle(3000);   // also after a failed run: helpers other calls left idle still get their closing time
        }
        function fail(err) { if (failed) return; failed = true; release(false); reject(err instanceof Error ? err : new Error(String(err && err.message || err))); }
        function onMsg(i, m, next, w2) {
          if (m.started) { if (tm) tm.groups[i].started = Date.now() - T0; if (next) { var n2 = next; next = null; n2(); } return; }
          if (m.dead) {   // this helper never started: another one does the job, or this thread
            var at = ws.indexOf(w2), n3 = next; next = null; if (at >= 0) ws.splice(at, 1); w2.kill(); if (failed) return; redo.push(i);
            nDead++; if (n3 && (nDead < 2 || ws.length)) n3(); if (redo.length && parked.length) give(parked.pop(), null);
            if (redo.length && !ws.length) { var lh = localHelper(); ws.push(lh); give(lh, null); }
            return;
          }
          if (m.error) { fail(new Error(m.error)); return; }
          if (tm) tm.groups[i].done = Date.now() - T0;
          if (sentWith[i] === 't') picked[i] = m.picked;
          if (pickWait && i === 0) {
            pickWait = false; curPick = m.picked === 0 ? 0 : 1;
            for (var j = 1; j < results.length; j++) if (results[j] && sentWith[j] === 't' && picked[j] != null && picked[j] !== curPick) { results[j] = undefined; left++; redo.push(j); }
            while (redo.length && parked.length) give(parked.pop(), null);
            if (redo.length) { var w3 = ws.some(function (x) { return x.here; }) ? localHelper() : takeHelper(); ws.push(w3); give(w3, null); }
          } else if (!pickWait && i !== 0 && ((sentWith[i] === 't' && picked[i] != null && picked[i] !== curPick) || (sentWith[i] !== 't' && sentWith[i] !== undefined && sentWith[i] !== curPick))) { redo.push(i); if (w2) give(w2, null); return; }
          results[i] = m; if (w2 && (dyn || redo.length)) give(w2, null); if (--left === 0 && !failed) { release(true); try { var ts = Date.now(); var out = stitch(results, b.length, jopts); if (tm) { tm.stitchMs = Date.now() - ts; tm.total = Date.now() - T0; } resolve(out); } catch (er) { reject(er); } }
        }
        var nextGroup = 0, helpersStarted = 0, nDead = 0;   // nDead: helpers that never started
        function give(w2, nx) {   // hand this helper the next job, or keep it for later calls when none is left
          if (failed) return;
          if (nextGroup >= groups.length && !redo.length) { if (w2) parked.push(w2); if (nx) nx(); return; }
          var i = redo.length ? redo.shift() : nextGroup++, t1 = Date.now(), slice = blob ? null : Uint8Array.prototype.slice.call(b, groups[i][0], groups[i][1]);
          if (tm) tm.groups[i] = { takeMs: 0, copyMs: Date.now() - t1, posted: Date.now() - T0, bytes: groups[i][1] - groups[i][0] };
          w2.listen(function (m) { onMsg(i, m, nx, w2); }, function () { if (ws.indexOf(w2) >= 0) onMsg(i, { dead: true }, nx, w2); });
          var jo = jopts; if (pickWait) { jo = Object.assign({}, jopts, { _tryFirst: true }); sentWith[i] = 't'; } else if (jopts._pick == null && jopts.paths === 'auto' && !PATHS_RULE) { jo = Object.assign({}, jopts, { _pick: curPick }); sentWith[i] = curPick; }
          if (blob) w2.post({ id: i, kind: 'p', buf: null, blob: blob, a: groups[i][0], e: groups[i][1], opts: jo }, []);
          else w2.post({ id: i, kind: 'p', buf: slice, opts: jo }, [slice.buffer]);
        }
        function start() {   // helpers start one at a time: the next one starts when this one has its slice and has begun packing
          if (helpersStarted >= w || (nextGroup >= groups.length && !redo.length) || failed) return;
          helpersStarted++; var w2 = takeHelper(); ws.push(w2); give(w2, start);
        }
        start();
      });
    });
  }
  var idleHelpers = [], idleTimer = null, trimTimer = null, HELPER_TRIM_MS = -1, packUrl = null, packUrlM = null;
  // packRowsParallel(rows, opts) -> Promise of the same bytes packRows writes. B28 (research): the rows are scattered into columns on this thread as packRows does; big number
  // columns (B28_MIN values or more) move to pack helpers (their Float64Arrays are transferred), which encode and compress them while this thread encodes the other columns.
  // Inputs packRows would not send down the row path (exact, block, share, small or not flat) are packed by packRows itself.
  var B28_TEXT = (typeof globalThis !== 'undefined' && globalThis.__B28TEXT !== undefined) ? globalThis.__B28TEXT : 4;
  var B28_AUTO = !(typeof globalThis !== 'undefined' && globalThis.__B28AUTO === 0), b28Starting = false, B28_MAXW = (typeof globalThis !== 'undefined' && globalThis.__B28MAXW) || 4;   // more than 4 helpers: fewer jobs each, so their code stays cold longer
  // B34: packColumnsParallel({ key: array, ... }) -> Promise of the file packRowsParallel writes for the rows { key: array[i], ... }, without building row objects or scattering them.
  // Arrays: plain arrays (any flat values) or number typed arrays (not BigInt), all the same length. The rows view below is only read for the gates, samples and fallbacks.
  // B35: unpackColumnsParallel(bytes, { keys, workers }) -> Promise of { key: array } for the whole table, with no row objects.
  // Helpers decode the blocks (as pool reads do); the calling thread joins each key's block arrays: typed arrays of one kind stay that kind, mixed typed kinds become Float64Array, anything else a plain array.
  // A key missing from some rows gives undefined at those rows. Flat-row blocks only, like unpackColumns.
  var B35_POOL = null, B35_TIMER = null, B35_W = 0;
  // B42: with nulls: 'NaN' every block's number column is already a typed array of one value per row (nanCols); a key that some block lacks entirely is NaN there
  function b35Num(blocks, k) { for (var i = 0; i < blocks.length; i++) { var v = own(blocks[i].cols, k); if (v && (Array.isArray(v) || own(blocks[i].present, k))) return false; } return true; }
  function b35Target(into, k, n, T) {   // since 0.15.0: the caller's Float64Array for key k (unpackColumnsParallel { into }), checked as unpackColumns checks it; the joined column is written there instead of into a new array
    var t = into && own(into, k); if (!t) return new T(n);
    if (!(t instanceof Float64Array)) throw new Error('LfcPack: into.' + k + ' must be a Float64Array');
    if (t.length < n) throw new Error('LfcPack: into.' + k + ' holds ' + t.length + ' values but the file needs ' + n);
    return t.length === n ? t : t.subarray(0, n);
  }
  function b35Join(blocks, n, nan, into) {
    var keys = [], seen = Object.create(null), i, j, k, out = {}, b, v, T, off, a;
    for (i = 0; i < blocks.length; i++) for (j = 0; j < blocks[i].keys.length; j++) { k = blocks[i].keys[j]; if (!seen[k]) { seen[k] = 1; keys.push(k); } }
    for (j = 0; j < keys.length; j++) { k = keys[j]; T = undefined;
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; v = own(b.cols, k); if (!v || own(b.present, k) || Array.isArray(v)) { T = Array; break; } var C = Array.isArray(v) ? Array : v.constructor; if (T === undefined) T = C; else if (T !== C) T = (T === Array || C === Array) ? Array : Float64Array; }
      if (T !== Array) { a = b35Target(into, k, n, T); off = 0; for (i = 0; i < blocks.length; i++) { v = own(blocks[i].cols, k); a.set(v, off); off += v.length; } setKey(out, k, a); continue; }
      if (nan && b35Num(blocks, k)) { a = b35Target(into, k, n, Float64Array); off = 0; for (i = 0; i < blocks.length; i++) { v = own(blocks[i].cols, k); if (v) a.set(v, off); else a.fill(NaN, off, off + blocks[i].n); off += blocks[i].n; } setKey(out, k, a); continue; }
      a = new Array(n); off = 0;
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; v = own(b.cols, k); var pr = own(b.present, k), m = b.n, q, z = 0;
        if (!v) { for (q = 0; q < m; q++) a[off + q] = undefined; }
        else if (!pr) { for (q = 0; q < m; q++) a[off + q] = v[q]; }
        else for (q = 0; q < m; q++) a[off + q] = (pr[q >> 3] >> (q & 7)) & 1 ? v[z++] : undefined;
        off += m; }
      setKey(out, k, a); }
    return out;
  }
  function unpackColumnsParallel(bytes, opts) {   // since 0.16.0: a keepOrder file's row-position column only when asked for by name
    if ((opts && opts.keys) || !(bytes instanceof Uint8Array)) return unpackColumnsParallel0(bytes, opts);
    return init({ readOnly: true }).then(function () { var ri = rowIndexOf(openFile(bytes)); return unpackColumnsParallel0(bytes, ri && ri.keys ? Object.assign({}, opts, { keys: ri.keys }) : opts); });
  }
  function unpackColumnsParallel0(bytes, opts) {
    opts = opts || {};
    var onBlock = opts.onBlock; if (onBlock !== undefined && typeof onBlock !== 'function') return Promise.reject(new Error('LfcPack: onBlock must be a function'));   // since 0.14.11: onBlock(block, index, count) as each block is read, then the joined result as before
    function emit(blocks) { if (onBlock) for (var q = 0; q < blocks.length; q++) onBlock(blocks[q], q, blocks.length); return blocks; }
    // on this thread with onBlock: block by block with a yield between, so each block reaches onBlock as soon as it is read (not after the last one)
    function here(bytes, n) {
      if (!onBlock) return b35Join(unpackColumns(bytes, { keys: opts.keys, nulls: opts.nulls }), n, opts.nulls === 'NaN', opts.into);
      return open(bytes).then(function (rd) {
        var nb = rd.blocks.length, got = [], q;
        for (q = 0; q < nb; q++) if (rd.blocks[q].kind === 'r') return b35Join(emit(unpackColumns(bytes, { keys: opts.keys, nulls: opts.nulls })), n, opts.nulls === 'NaN', opts.into);   // a raw block (a tiny table kept as text): one read, then the calls
        return new Promise(function (res, rej) {
          function step(i) { if (i >= nb) { try { res(b35Join(got, n, opts.nulls === 'NaN', opts.into)); } catch (e) { rej(e); } return; }
            rd.columns(i, { keys: opts.keys, nulls: opts.nulls }).then(function (b) { got.push(b); onBlock(b, i, nb); b31Yield(function () { step(i + 1); }); }).catch(rej); }
          step(0); });
      });
    }
    try { nullsOpt(opts); datesOpt(opts); if (textOpt(opts)) throw new Error("LfcPack: text: 'bytes' is not supported by unpackColumnsParallel (blocks keep their own labels); use unpackColumns or open().columns"); } catch (e) { return Promise.reject(e); }
    if (opts.dates) return init({ readOnly: true }).then(function () {   // dates: 'numbers' (since 0.13.6): read on the calling thread; the result's non-enumerable `dates` says each date column's unit and fmt
      var blocks = emit(unpackColumns(bytes, { keys: opts.keys, nulls: opts.nulls, dates: 'numbers' })), n = 0, i, res, info = {}, k;
      for (i = 0; i < blocks.length; i++) { n += blocks[i].n; for (k in blocks[i].dates) setKey(info, k, blocks[i].dates[k]); }
      res = b35Join(blocks, n, opts.nulls === 'NaN', opts.into); Object.defineProperty(res, 'dates', { value: info }); return res;
    });
    return init({ readOnly: true }).then(function () {
      var file = openFile(bytes), nb = file.blocks.length, n = 0, i, nest = false, hc = planHelpers(0), w = Math.min(opts.workers || planHelpers(1), 4);
      for (i = 0; i < nb; i++) { if (file.blocks[i][4] === 'n') nest = true; n += file.blocks[i][3]; }
      if (nest) return here(bytes, n);   // a nested block (helpers read flat blocks only): this thread
      if (nb < 2 || w < 1) return here(bytes, n);
      if (!B35_POOL && !(globalThis.__B35AUTO === 0)) {   // B35b auto start: the first read joins on this thread (no helper start-up to wait for), then helpers start for the next read
        var out0 = here(bytes, n);
        setTimeout(function () { if (!B35_POOL) { B35_W = w; B35_POOL = makePool({ workers: w }); clearTimeout(B35_TIMER); B35_TIMER = setTimeout(function () { var q = B35_POOL; B35_POOL = null; if (q) q.then(function (p) { p._retire(); }); }, 10000); if (B35_TIMER.unref) B35_TIMER.unref(); } }, 0);
        return out0; }
      clearTimeout(B35_TIMER);
      if (B35_POOL && B35_W !== w) { B35_POOL.then(function (p) { p._retire(); }); B35_POOL = null; }   // other helper count: the old helpers finish the reads they are in, then close
      if (!B35_POOL) { B35_W = w; B35_POOL = makePool({ workers: w }); }
      var pp = B35_POOL;
      return Promise.resolve(pp).then(function (pool) { return pool.unpack(bytes, { _columns: true, _nan: opts.nulls === 'NaN', stable: true, keys: opts.keys, _onBlock: onBlock || null }); }).then(function (blocks) {
        B35_TIMER = setTimeout(function () { var q = B35_POOL; B35_POOL = null; if (q) q.then(function (p) { p._retire(); }); }, 10000); if (B35_TIMER.unref) B35_TIMER.unref();
        return b35Join(blocks, n, opts.nulls === 'NaN', opts.into); });
    });
  }
  // B38 (research): unpackRowsParallel(bytes, { workers }) -> Promise of the rows unpackRows returns, for whole-table reads of flat-row files.
  // Helpers decode the blocks; the calling thread builds each block's rows in block order, with a yield between blocks (as B31 does for saves), so no single pause holds the page for the whole table.
  // Auto start like B35b: the first call reads on this thread and then starts helpers for the next call; they close after 10 s idle. Any other option, a one-block file or a non-flat block goes to unpackRows.
  var B38_POOL = null, B38_TIMER = null, B38_W = 0;
  function b38Arm() { clearTimeout(B38_TIMER); B38_TIMER = setTimeout(function () { var q = B38_POOL; B38_POOL = null; if (q) q.then(function (p) { p._retire(); }); }, 10000); if (B38_TIMER.unref) B38_TIMER.unref(); }
  // WebKit (not V8, UA says AppleWebKit; Chromium has Chrome/ and is V8): helper reads came out 1.28 of unpackRows in WebKitGTK 2.52.6 (owner card, 11.14), so WebKit reads on this thread
  var B38_WK = !V8 && typeof navigator === 'object' && navigator !== null && /AppleWebKit/.test(navigator.userAgent);
  function unpackRowsParallel(bytes, opts) {
    opts = opts || {};
    if (B38_WK && !opts._b38) return init({ readOnly: true }).then(function () { var r = {}, k, o = false; for (k in opts) if (k !== 'workers') { r[k] = opts[k]; o = true; } return unpackRows(bytes, o ? r : undefined); });
    return init({ readOnly: true }).then(function () {
      var rest = {}, k, other = false; for (k in opts) if (k !== 'workers') { rest[k] = opts[k]; other = true; }
      var file = openFile(bytes), nb = file.blocks.length, n = 0, i, flat = true, hc = planHelpers(0), w = Math.min(opts.workers || planHelpers(1), 4);
      for (i = 0; i < nb; i++) { if (file.blocks[i][4] !== 'f') flat = false; n += file.blocks[i][3]; }
      if (rowIndexOf(file)) return unpackRows(bytes, other ? rest : undefined);   // since 0.16.0: a keepOrder file (its row-position column left out, or original order) reads on this thread
      if (other || !flat || nb < 2 || w < 1) return unpackRows(bytes, other ? rest : undefined);
      if (!B38_POOL) { var out0 = unpackRows(bytes); setTimeout(function () { if (!B38_POOL) { B38_W = w; B38_POOL = makePool({ workers: w }); b38Arm(); } }, 0); return out0; }
      clearTimeout(B38_TIMER);
      if (B38_POOL && B38_W !== w) { B38_POOL.then(function (p) { p._retire(); }); B38_POOL = null; }   // other helper count: the old helpers finish the reads they are in, then close
      if (!B38_POOL) { B38_W = w; B38_POOL = makePool({ workers: w }); }
      var pp = B38_POOL;
      return Promise.resolve(pp).then(function (pool) { return pool.unpack(bytes, { _frames: true, stable: true }); }).then(function (rs) {
        var rf = makeFlatReader(S.zdec), out = new Array(n), q = 0, b = 0;
        return new Promise(function (res, rej) {
          function next() { if (b >= rs.length) { b38Arm(); out.length = q; res(out); return; }
            rs[b].then(function (F) { try { var r = rf.assemble(F, null), j; for (j = 0; j < r.length; j++) out[q++] = r[j]; b++; if (b < rs.length) b31Yield(next); else next(); } catch (e) { rej(e); } }, function (e) { b38Arm(); rej(e); }); }
          next(); });
      });
    });
  }
  // a column table ({ key: column }) as the row-like object packRowsBlocks reads: columns are arrays, number typed arrays, or text as { bytes, start, end } (since 0.10.27); null when there are no columns or rows, an Error when a column is not one of those
  function idsMinMax(ids) {   // 1.8.2: [smallest, largest] of a dictionary column's ids as int32 (imm in wasm/flatscan.c; a cold JavaScript loop over every row cost a fresh helper's first Save about 6 ms); null: no kernel, or ids it does not take
    if (!(DCK && (ids instanceof Int32Array || ids instanceof Uint16Array || ids instanceof Uint8Array))) return null;
    var K = bkLoad(); if (!K || !K.x.imm) return null;
    var X = K.x, n = ids.length, p = K.heap, q = p + ((n * 4 + 15) & ~15);
    if (q + 16 > 1610612736) return null;
    if (q + 16 > X.memory.buffer.byteLength) X.memory.grow(Math.ceil((q + 16 - X.memory.buffer.byteLength) / 65536));
    new Int32Array(X.memory.buffer, p, n).set(ids); X.imm(p, n, q); var r = new Int32Array(X.memory.buffer, q, 2); return [r[0], r[1]];
  }
  function colTable(obj, who) {
    var keys = Object.keys(obj || {}), A = [], G = [], n = -1, j, a, L0, o2 = null;
    for (j = 0; j < keys.length; j++) { a = obj[keys[j]]; if (isTsCol(a) && a.fmt !== undefined && (L0 = tsLayout(String(a.fmt)))) { if (!o2) o2 = Object.assign({}, obj); try { o2[keys[j]] = tsLayoutDict(a, L0); } catch (e8) { return e8; } } }   // 1.8.0: other date layouts become their text as bytes
    if (o2) obj = o2;
    for (j = 0; j < keys.length; j++) { a = obj[keys[j]];
      if (isDictCol(a)) { var lc8 = lblCheck(a.labels), i8, NL8 = a.labels.start.length; if (lc8.bad >= 0) return new Error('LfcPack: text column "' + keys[j] + '": label ' + lc8.bad + ' has offsets outside its bytes');   // since 1.8.0: checked once per label table
        var ID8 = a.ids, n8 = ID8.length, mx8 = 0, bd8 = false;   // since 1.8.0: one max over the ids (none needed when the id type cannot reach NL8), the row found only for the error
        if (!((ID8 instanceof Uint8Array && NL8 > 255) || (ID8 instanceof Uint16Array && NL8 > 65535))) { if (n8 >= 1024 && (mx8 = idsMinMax(ID8)) !== null) bd8 = mx8[0] < 0 || mx8[1] >= NL8; else if (ID8 instanceof Uint8Array || ID8 instanceof Uint16Array || ID8 instanceof Uint32Array) { for (i8 = 0; i8 < n8; i8++) if (ID8[i8] > mx8) mx8 = ID8[i8]; bd8 = mx8 >= NL8; } else bd8 = true;
          if (bd8) for (i8 = 0; i8 < n8; i8++) if (!(ID8[i8] >= 0 && ID8[i8] < NL8)) return new Error('LfcPack: text column "' + keys[j] + '": id out of range at row ' + i8); } }
      if (isTsCol(a)) { var tf; try { tf = tsForm(a); } catch (e7) { return e7; } for (var i7 = 0, v7; i7 < a.values.length; i7++) { v7 = a.values[i7]; if (v7 === v7 && !(v7 >= 0)) return new Error('LfcPack: timestamp column "' + keys[j] + '": value ' + i7 + ' is not a time since 1970'); } G.push(function (tc, ff) { var ch = -1, tx = null, nn = tc.values.length; return function (i) { var c = i >> 8; if (c !== ch) { tx = tsText(tc, c << 8, Math.min(256, nn - (c << 8)), ff); ch = c; } return tx[i & 255]; }; }(a, tf)); }   // the text of a value comes from a chunk of 256 formatted at once (the same strings as formatting one at a time; the row previews every packBlock call takes read 1,024 rows in order)
      else if (isDictCol(a)) { G.push(function (dc) { var cache = []; return function (i) { var c = dc.ids[i]; return cache[c] !== undefined ? cache[c] : (cache[c] = td.decode(dc.labels.bytes.subarray(dc.labels.start[c], dc.labels.end[c]))); }; }(a)); }
      else if (isByteCol(a)) { for (var i9 = 0, BL9 = a.bytes.length, s9, e9; i9 < a.start.length; i9++) { s9 = a.start[i9]; e9 = a.end[i9]; if (!(s9 >= 0 && e9 >= s9 && e9 <= BL9)) return new Error('LfcPack: text column "' + keys[j] + '": value ' + i9 + ' has offsets outside its bytes'); } G.push(function (bc) { return function (i) { return td.decode(bc.bytes.subarray(bc.start[i], bc.end[i])); }; }(a)); }
      else if (!Array.isArray(a) && !(ArrayBuffer.isView(a) && !(a instanceof DataView) && !(typeof BigInt64Array !== 'undefined' && (a instanceof BigInt64Array || a instanceof BigUint64Array)))) return new Error('LfcPack: ' + who + ' needs an array, a number typed array or { bytes, start, end } for "' + keys[j] + '"');
      else G.push(null);
      var len = isTsCol(a) ? a.values.length : isDictCol(a) ? a.ids.length : isByteCol(a) ? a.start.length : a.length;
      if (n < 0) n = len; else if (len !== n) return new Error('LfcPack: ' + who + ' columns must all have the same length'); A.push(a); }
    if (n < 0) n = 0;
    var pq = keys.indexOf('__proto__');
    function rowsOf(i0, i1) { var out = new Array(Math.max(0, i1 - i0)), i, r, q; for (i = i0; i < i1; i++) { r = {}; for (q = 0; q < keys.length; q++) if (q === pq) setKey(r, keys[q], G[q] ? G[q](i) : A[q][i]); else r[keys[q]] = G[q] ? G[q](i) : A[q][i]; out[i - i0] = r; } return out; }
    var CT = { __ct: { keys: keys, A: A }, length: n, slice: function (s0, s1) { if (s0 < 0) s0 = Math.max(0, n + s0); if (s1 == null || s1 > n) s1 = n; return rowsOf(s0, s1); } }, z;
    var anyTs = false; for (z = 0; z < A.length; z++) if (isTsCol(A[z])) anyTs = true;
    // a timestamp value in the first 256 rows that does not fit its fmt is refused here; since 1.6.1 only the timestamp columns are formatted for
    // this check (it made 256 whole row objects), and the preview rows are made when read, as for every other table
    if (anyTs) { try { for (j = 0; j < A.length; j++) if (isTsCol(A[j])) for (z = 0; z < Math.min(256, n); z++) G[j](z); } catch (e8) { return e8 instanceof Error ? e8 : new Error(String(e8)); } }
    for (z = 0; z < Math.min(256, n); z++) (function (zz) { var memo; Object.defineProperty(CT, zz, { enumerable: true, configurable: true, get: function () { return memo || (memo = rowsOf(zz, zz + 1)[0]); } }); })(z);   // since 0.14.10: the 256 preview rows are made when read
    return { CT: CT, empty: !keys.length || n === 0, rowsOf: rowsOf, n: n };
  }
  // Save path (since 0.13.3): a piece of plain string arrays that is cut into several blocks gets its low-variety text columns turned into { kind: 'dict' } inputs first, so the blocks share one
  // label table per column (the same as when the caller hands dictionaries over). A column is left alone when it has a non-string, a 0 byte, an unpaired surrogate, or many different values.
  var DICTIFY_MIN = 4096;
  function dictifyColumns(obj, bb) {
    var keys = Object.keys(obj), n = -1, est = 0, j, k, a, i, m, v, any = false, out = null;
    for (j = 0; j < keys.length; j++) { a = obj[keys[j]]; if (!a || typeof a.length !== 'number') return obj; if (n < 0) n = a.length; else if (a.length !== n) return obj;
      if (Array.isArray(a)) { m = Math.min(64, a.length); k = 0; for (i = 0; i < m; i++) k += typeof a[i] === 'string' ? a[i].length + 3 : 8; est += m ? k / m : 8; } else est += isDictCol(a) ? 4 : isByteCol(a) ? 12 : 8; }
    if (n < DICTIFY_MIN || est * n < bb * 1.5) return obj;
    var te = new TextEncoder(), cap = n >> 2, SURR = /[\uD800-\uDFFF\0]/;
    for (j = 0; j < keys.length; j++) { a = obj[keys[j]]; if (!Array.isArray(a) || typeof a[0] !== 'string') continue;
      var map = new Map(), lab = [], ids = new Int32Array(n), c, ok = true;
      for (i = 0; i < n; i++) { v = a[i]; if (typeof v !== 'string') { ok = false; break; } c = map.get(v);
        if (c === undefined) { c = lab.length; if (c >= cap || c >= 65535 || (i === 1023 && c > 768)) { ok = false; break; } map.set(v, c); lab.push(v); }
        ids[i] = c; }
      if (!ok || lab.length < 2) continue;
      if (SURR.test(lab.join(''))) continue;
      var bs = te.encode(lab.join('\0')), st = new Int32Array(lab.length), en = new Int32Array(lab.length), q = 0, z;   // one encode, the labels are split at their 0 bytes
      for (z = 0; z < bs.length; z++) if (bs[z] === 0) { en[q++] = z; st[q] = z + 1; }
      en[q] = bs.length; if (q !== lab.length - 1) continue;
      if (!out) { out = {}; for (k in obj) setKey(out, k, obj[k]); }
      out[keys[j]] = { kind: 'dict', labels: { bytes: bs, start: st, end: en }, ids: ids }; any = true; }
    return any ? out : obj;
  }
  function packColumnsParallel(obj, opts) {   // since 0.17.0: graph: { from, to, weight?, directed?, reverse?, nodes? } adds the graph section (23) after the save
    if (opts && opts.views) { try { viewSpec(opts.views); } catch (e) { return Promise.reject(e); } return packColumnsParallel(obj, Object.assign({}, opts, { views: null, _views: opts.views })); }   // since 0.22.0: built inside the save (packColumnsParallel0)
    if (opts && opts.geo) { var gp; try { gp = geoPrep(obj, opts); } catch (e) { return Promise.reject(e); } return packColumnsParallel(gp.obj, gp.opts).then(function (b) { return addSections(b, [[SEC_GEO, geoSection(gp, b)]]); }); }   // since 0.20.0
    if (!opts || !opts.graph) return packColumnsParallel0(obj, opts);
    var gb; try { gb = graphBuild(opts.graph, obj); } catch (e) { return Promise.reject(e); }
    return packColumnsParallel0(obj, Object.assign({}, opts, { graph: null })).then(function (b) { return addGraph(b, gb); });
  }
  function packColumnsParallel0(obj, opts) {   // since 0.22.0: views (opts._views) run in the summary's idle slots on the main path, or after the save on the others
    if (!opts || !opts._views) return packColumnsParallel1(obj, opts, null);
    var V = { spec: opts._views, obj: obj, ex: null, res: null, err: null, done: false, run: function () { V.done = true; try { V.res = viewsBuild(V.obj, V.spec, V.ex); } catch (e) { V.err = e; } } };
    return packColumnsParallel1(obj, Object.assign({}, opts, { _views: null }), V).then(function (b) { if (!V.done) V.run(); if (V.err) throw V.err; return V.res ? addSections(b, [[SEC_VIEWS, V.res]]) : b; });
  }
  function packColumnsParallel1(obj, opts, V) {
    var t = colTable(obj, 'packColumnsParallel'), so;
    if (t instanceof Error) return Promise.reject(t);
    try { so = opts && opts._presort ? opts._presort : sortOpt(opts); } catch (e) { return Promise.reject(e); }
    if (so) {   // since 0.16.0: sortBy (and keepOrder): the table sorted first, then saved as any table; section 20 says which column (written even with summary: false). _presort: geo sorted it already
      if (!opts._presort) { try { obj = sortTable(obj, so).obj; } catch (e) { return Promise.reject(e); }
        t = colTable(obj, 'packColumnsParallel'); if (t instanceof Error) return Promise.reject(t); }
      opts = Object.assign({}, opts, { _sort: so, _presort: null, sortBy: null, keepOrder: false, scramble: null });
      if (V) { V.obj = obj; V.ex = (so.hide || []).concat(so.keep ? [SORT_ROW] : []); }
      if (opts.summary === false) { var ks = Object.keys(obj).filter(function (k) { return (k !== SORT_ROW || !so.keep) && !(so.hide && so.hide.indexOf(k) >= 0); }); return packRowsParallel(t.empty ? t.rowsOf(0, t.n) : t.CT, opts).then(function (b) { return addSections(b, [[SEC_SUMMARY, sortSection(so, t.n, ks)]]); }); }
    }
    if (t.empty) return packRowsParallel(t.rowsOf(0, t.n), opts);
    if (opts && opts.summary === false) return packRowsParallel(t.CT, opts);
    // since 0.15.0: the column summary (footer section 20) and the line-chart pyramids (21; pyramids: false leaves them out, summary: false both). Number and date columns are summed inside the writer's own
    // pass over each block (blockStats); what is left runs on this thread while every helper has a full queue and after the last block is handed out, so it fills time this thread would wait anyway
    var side = sumJobs(obj, t.n, opts), pr;
    if (V) { var n0 = side.next; side.next = function (early) { if (n0(early)) return true; if (!V.done) { V.run(); return true; } return false; }; }
    side.inline = !V;   // (views add their section after; they keep the old way)
    pr = packRowsParallel(t.CT, Object.assign({}, opts, { _side: side }));
    return pr.then(function (b) { if (side.wrote) return b; return side.done().then(function (x) { return addSections(b, [[SEC_SUMMARY, x.sum], [SEC_PYRAMID, x.pyr]]); }, function () { return b; }); });
  }
  function b34Plain(rows, opts) {   // packRows for a row array; for a column table, the same file from the column blocks with no helpers
    if (!rows.__ct) return packRows(rows, opts);
    var po = packOpts(opts), out; try { out = packRowsBlocks(rows, Object.assign({}, po, { _b26: 1 })); } catch (e) { if (e === B26_BAIL) return pack(rowsBytes(rows.slice(0, rows.length)), opts); throw e; }
    if (out === null) return pack(rowsBytes(rows.slice(0, rows.length)), opts);
    return out.then(function (b) { return b === null ? pack(rowsBytes(rows.slice(0, rows.length)), opts) : b; }, function (e) { if (e === B26_BAIL) return pack(rowsBytes(rows.slice(0, rows.length)), opts); throw e; });
  }
  // since 0.16.0: in a column table a Float64Array (or Float32Array) uses NaN for an empty cell, which the column writer stores as null; the row check should not see it as a NaN value (it sent every
  // table with an empty number cell down the row-object path: no helpers, no column summary parts)
  function ctNaN(rows, smp) {
    if (!rows.__ct) return smp;
    var A = rows.__ct.A, K = rows.__ct.keys, fk = [], i, j, r;
    for (j = 0; j < A.length; j++) if (A[j] instanceof Float64Array || A[j] instanceof Float32Array) fk.push(K[j]);
    if (!fk.length) return smp;
    for (i = 0; i < smp.length; i++) { r = smp[i]; for (j = 0; j < fk.length; j++) if (r[fk[j]] !== r[fk[j]]) r[fk[j]] = null; }
    return smp;
  }
  function packRowsParallel(rows, opts) {
    var so; try { so = rows && rows.__ct ? null : sortOpt(opts); } catch (e) { return Promise.reject(e); }
    if (so) { var sr; try { sr = sortRowArray(rows, so); } catch (e) { return Promise.reject(e); }   // since 0.16.0: sortBy on a row array
      return packRowsParallel(sr.rows, Object.assign({}, opts, { sortBy: null, keepOrder: false, scramble: null })).then(function (b) { return addSections(b, [[SEC_SUMMARY, sortSection(so, rows.length, sr.keys)]]); }); }
    return init().then(function () {
      var pay = 1, po = packOpts(opts), hc = planHelpers(0), w = Math.min(po.workers || planHelpers(1), B28_MAXW);
      if (po.exact || po.block || po.share || rows.length <= 4096 || w < 1 || !flatScalars(ctNaN(rows, rows.length > 2048 ? rows.slice(0, 1024).concat(rows.slice(-1024)) : rows)) || (!rows.__ct && !(pay = b18Pays(rows)))) return packRows(rows.__ct ? rows.slice(0, rows.length) : rows, opts);
      if (JSON.stringify(rows.slice(0, 1024)).length / Math.min(1024, rows.length) * rows.length < B28_TEXT * (po.blockBytes || BLOCK_BYTES)) return b34Plain(rows, opts);   // under B28_TEXT blocks of text the helpers' start and cold code cost more than they save
      if (B28_AUTO && !idleHelpers.length) { var out0 = b34Plain(rows, opts); if (!b28Starting) { b28Starting = true; setTimeout(function () { b28Starting = false; if (idleHelpers.length) return; clearTimeout(idleTimer); for (var h0 = 0, hw; h0 < w; h0++) { hw = newHelper(); hw.listen(dropDead(hw), function () {}); hw.post({ id: -1, kind: 'w' }, []); idleHelpers.push(hw); } armIdle(10000); }, 0); } return out0; }   // no helpers yet: save this call on this thread first, then start them (laptop Firefox: starting them before the save made it 1.06x)   // no helpers yet: start them (they load while this call runs) and save this one on this thread; a cold helper start made first calls up to 1.39x slower
      var hs = [], k, nextId = 0;
      function helperQ(h) {   // answers come back in the order the jobs were posted; a helper goes back to the idle list only once its last answer is in
        var x = { h: h, q: [], drain: false, dead: false };
        h.listen(function ans(m) {
          if (m.dead) { if (m.m.kind === 'w') { x.none = true; return; } x.none = true; runHere(m.m, ans); return; }   // it never started: this thread does its jobs, in the order they were posted
          if (m.warm) return; if (m.lost) { m.error = null; m.gone = true; } var f = x.q.shift(); if (f) { if (m.gone) f[1](lostErr('out of memory')); else if (m.error) f[1](new Error(m.error)); else f[0](m); } if (x.drain && !x.q.length) { x.drain = false; if (x.none) h.kill(); else { idleHelpers.push(h); armIdle(3000); } } },
          function (er) { x.dead = true; while (x.q.length) x.q.shift()[1](er); });
        return x; }
      function rcol(j, pre, col, key, level, tm, chk, sq) {
        var best = hs[0], i; for (i = 1; i < hs.length; i++) if (hs[i].q.length < best.q.length) best = hs[i];
        if (!best || best.q.length >= 2) { if (hs.length < w) { best = helperQ(takeHelper()); hs.push(best); } }
        var nb = pre === 2 ? col.nb : col, msg = { id: nextId++, kind: 'c', pre: pre, nb: nb, np: pre === 2 ? col.np : null, m: pre === 2 ? col.m : 0, c: pre === 2 ? col.c : nb.length, key: key, level: level, tm: tm, chk: chk, sq: sq || null, mo: M_OFF, ts: T_SAVE }, tr = [nb.buffer];
        if (pre === 2 && col.np) tr.push(col.np.buffer);
        return new Promise(function (res, rej) { best.q.push([res, rej]); best.h.post(msg, tr); });
      }
      function release(ok) { hs.forEach(function (x) { if (!ok || x.dead) { x.h.kill(); while (x.q.length) x.q.shift()[1](new Error('LfcPack: helper closed')); } else if (x.q.length) x.drain = true; else if (x.none) x.h.kill(); else idleHelpers.push(x.h); }); hs = []; armIdle(3000); }
      var jo = Object.assign({}, po, { _b26: 1, _rcol: rcol, _hb: pay === 2, _side: opts && opts._side, _busy: function () { if (hs.length < w) return false; for (var z = 0; z < hs.length; z++) if (hs[z].q.length < 2) return false; return true; } }), out;
      try { out = packRowsBlocks(rows, jo); } catch (e) { release(true); if (e === B26_BAIL) return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); throw e; }
      if (out === null) { release(true); return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); }
      return out.then(function (b) { release(true); return b === null ? pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts) : b; }, function (e) { release(e === B26_BAIL); if (e && e.helperLost) return b34Plain(rows, opts); if (e === B26_BAIL) return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); throw e; });
    });
  }
  // The block-size estimate of packRowsBlocks for a column table, worked out from the bytes (since 0.14.5): the same number as JSON.stringify of the first rows divided by the row count plus 1
  // (so blocks are cut where they were), without making a string and an object per cell. For text given as bytes, dictionary columns, number typed arrays (Float64Array only before 1.6.1)
  // and timestamp columns (1.6.1: their text has a fixed width per fmt); 0 otherwise (the caller then takes the old way). A timestamp value the old way would refuse also returns 0, so it is refused as before.
  function numTA(a) { return ArrayBuffer.isView(a) && !(a instanceof DataView) && !(typeof BigInt64Array !== 'undefined' && (a instanceof BigInt64Array || a instanceof BigUint64Array)); }
  function jsonStrLen(B, a, b) { var n = 2, i, c; for (i = a; i < b; i++) { c = B[i]; if (c < 128) { n += c === 34 || c === 92 || c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : c < 32 ? 6 : 1; } else if (c >= 192) n += c >= 240 ? 2 : 1; } return n; }
  function estCols(ct, rows) {
    var A = ct.A, keys = ct.keys, fixed = 2 + rows - 1 + 1, per = 0, perRow = 0, q, a, i, j, c, tot, lc, nd, v, av, dl, pw;
    if (!rows) return 0;
    for (q = 0; q < A.length; q++) { a = A[q]; if (isTsCol(a)) { if (a.values.length < rows) return 0; continue; } if (!isByteCol(a) && !isDictCol(a) && !numTA(a)) return 0; if (numTA(a) && a.length < rows) return 0; }
    for (q = 0; q < A.length; q++) { a = A[q]; perRow += q ? 1 : 0; }   // 0.26.18: the values and their commas only, as the JSON sample of the values (column names are not stored per row)
    perRow += 2;   // the braces
    tot = perRow * rows;
    for (q = 0; q < A.length; q++) { a = A[q];
      if (isTsCol(a)) {   // 1.6.1: "YYYY-MM-DD HH:MM:SS" with its quotes, plus 4 or 7 for a fraction; null (NaN) is 4; checked as tsText checks it
        var f9 = tsForm(a), V9 = a.values, mul9 = a.unit === 's' ? (f9 & 4 ? 1e6 : 1000) : a.unit === 'ms' ? (f9 & 4 ? 1000 : 1) : (f9 & 4 ? 1 : 0.001), lim9 = f9 & 4 ? 9007199254740991 : 253402300799999, cut9 = f9 & 1 ? (f9 & 4 ? 1e6 : 1000) : 1, w9 = f9 & 1 ? 21 : f9 & 4 ? 28 : 25;
        for (i = 0; i < rows; i++) { v = V9[i]; if (v !== v) { tot += 4; continue; } v *= mul9; if (!(v >= 0 && v <= lim9 && v % cut9 === 0)) return 0; tot += w9; } }
      else if (numTA(a)) { for (i = 0; i < rows; i++) { v = a[i]; if (v !== v || v === Infinity || v === -Infinity) tot += 4; else if (v === Math.floor(v) && v > -1e15 && v < 1e15) { av = v < 0 ? -v : v; dl = v < 0 ? 2 : 1; pw = 10; while (av >= pw) { dl++; pw *= 10; } tot += dl; } else tot += String(v).length; } }   // since 0.14.10: a whole number under 1e15 is counted by powers of ten, not by making its text (-0 prints as 0 and counts 1)
      else if (isDictCol(a)) { lc = []; for (i = 0; i < rows; i++) { c = a.ids[i]; if (lc[c] === undefined) lc[c] = jsonStrLen(a.labels.bytes, a.labels.start[c], a.labels.end[c]); tot += lc[c]; } }
      else for (i = 0; i < rows; i++) tot += jsonStrLen(a.bytes, a.start[i], a.end[i]); }
    return (2 + tot + rows - 1) / rows + 1;
  }
  function packRowsBlocks(RA, opts) {   // packManyNow's row path, with blocks that may wait on helpers -> Promise of bytes, or null when a block cannot take the row path
    need(true);
    var bb = opts.blockBytes || BLOCK_BYTES, nm0 = NMARK, wm0 = WMARK, w30 = W3MARK, mm0 = MMARK, ctx = { zs: S.zfull, sh: S.sh, st: null, paths: opts.paths === 'only' ? 'only' : opts.paths !== false, pick: opts._pick, shw: opts._piece && !opts._nolabels ? { tabs: {}, n: 0 } : null }, waits = [], ra, sl, blk;
    if (ctx.pick == null && opts.paths !== 'auto' && !PATHS_RULE) ctx.pick = 1;
    if (ctx.pick == null && opts.paths !== false && opts.paths !== 'only' && PATHS_RULE) ctx.pick = 2;
    if (ctx.pick == null && !opts._tryFirst) ctx.pick = 1;   // no input text: as packManyNow decides for a row input
    var est = (!opts._hb && RA.length <= 1024) ? 0 : (RA.__ct && estCols(RA.__ct, Math.min(1024, RA.length))) || JSON.stringify(RA.__ct ? RA.slice(0, 1024).map(function (r) { return Object.values(r); }) : RA.slice(0, 1024)).length / Math.min(1024, RA.length) + 1, stp = est ? Math.max(1024, Math.floor(bb / est)) : 1024;
    if (opts.evenBlocks && est && RA.length > stp) stp = Math.ceil(RA.length / Math.ceil(RA.length / stp));   // 1.8.1 option (idea: the Save thread): equal blocks instead of full ones plus a small, poorly packed last one
    // since 0.14.10: up to 1,024 rows and no head block make one block whatever the size estimate says, so it is not made
    // 1.6.4: opts._hold (a caller hook, off when absent): called after each block of a multi-block pack; when it returns a promise, the next block waits
    // for it (settled either way). Workbench pauses its background storing this way while a Save packs. Changes no bytes
    // B31 (research): yield to the event loop between blocks (a MessageChannel task, which browsers do not clamp like nested setTimeout), so the calling thread is never busy for more than one block
    var hb0 = opts._hb && headOn(est * RA.length, bb) ? Math.max(1, Math.ceil(HEAD_BYTES / est)) : 0, cnt = hb0 || stp;   // P13i: the B22 head block, as packRows cuts it
    var y31 = !(globalThis.__B31 === 0) && typeof MessageChannel === 'function' && RA.length > stp;
    if (!y31) { for (ra = 0; ra < RA.length; ra += cnt, cnt = stp) { blk = writeFlatBlock(ctx, RA.__ct ? { colsIn: { keys: RA.__ct.keys, A: RA.__ct.A, a: ra, b: Math.min(ra + cnt, RA.length), view: !opts._rcol, sumCap: opts._side ? opts._side.cap : null } } : { rowsIn: RA.slice(ra, ra + cnt) }, opts); if (!blk) return null; waits.push(blk.wait ? blk.wait : Promise.resolve(blk)); } return b31Join(waits); }
    ra = 0;
    return new Promise(function (res, rej) {
      function one() { try { blk = writeFlatBlock(ctx, RA.__ct ? { colsIn: { keys: RA.__ct.keys, A: RA.__ct.A, a: ra, b: Math.min(ra + cnt, RA.length), view: !opts._rcol, sumCap: opts._side ? opts._side.cap : null } } : { rowsIn: RA.slice(ra, ra + cnt) }, opts); if (!blk) { b31Quiet(waits); res(null); return; } waits.push(blk.wait ? blk.wait : Promise.resolve(blk)); ra += cnt; cnt = stp; if (opts._side && opts._busy && opts._busy()) opts._side.next(true); if (ra < RA.length) { var hp = typeof opts._hold === 'function' ? opts._hold() : null; if (hp && typeof hp.then === 'function') hp.then(function () { b31Yield(one); }, function () { b31Yield(one); }); else b31Yield(one); } else res(b31Join(waits)); } catch (e) { b31Quiet(waits); rej(e); } }
      one();
    });
    function b31Join(waits) { if (opts._side) while (opts._side.next(true));   // the summary columns that need no block parts run while the helpers finish the last blocks (the rest merge once every block is in)
      return Promise.all(waits).then(function (bs) {
      var blocks = [], parts = [], zone = [], off = 0, rows = 0, i, b, eqf = [], eqAny = false, eqb;
      for (i = 0; i < bs.length; i++) { b = bs[i]; blocks.push(blockEntry(opts, off, b.bytes, b.rows, b.kind || 'n', 0, b.kind === 'f' ? b.prefix : undefined));   /* B55: per-column checks on parallel saves too */ zone.push(b.zone); eqb = b.kind === 'f' ? eqOf(b) : 0; eqf.push(eqb); if (eqb) eqAny = true; parts.push(b.bytes); off += b.bytes.length; rows += b.rows; }
      var eqs = null; if (eqAny && blocks.length > 1) { var eqr = eqRegion(eqf), eqz = S.zfull.compress(eqr, 3), eqn = 0; if (eqz.length < eqr.length) { eqn = eqr.length; eqr = eqz; } parts.push(eqr); eqs = { id: SEC_EQF, flags: 0, payload: te.encode(JSON.stringify([off, eqr.length, crcJS(eqr, 0), eqn])) }; }   // NX A, as packManyNow
      var secs = [
        { id: SEC_HEADER, flags: 1, payload: te.encode(JSON.stringify({ rows: rows, blocks: blocks.length, writer: 'lfc-pack 0.1.5' })) },
        { id: SEC_BLOCKS, flags: 1, payload: te.encode(JSON.stringify(blocks)) },
        { id: SEC_ZONE, flags: 0, payload: te.encode(JSON.stringify(zone)) },
        { id: SEC_FLAGS, flags: 1, payload: te.encode(JSON.stringify({ exact: false, tail: true })) }
      ].concat(eqs ? [eqs] : [], metaSecs(opts), ctx.shw && ctx.shw.n ? [labelSection(ctx.shw.tabs)] : []);
      var sd = opts._side, sx = null;   // since 0.26.3 the column summary (20) and pyramids (21) go into this footer when every block is in, instead of a second footer and a copy of the whole file after (addSections)
      if (sd && sd.inline) { try { sx = sd.payload(); } catch (e) { sx = null; } if (sx) { sd.wrote = true; if (sx.sum) secs.push({ id: SEC_SUMMARY, flags: 0, payload: sx.sum }); if (sx.pyr) secs.push({ id: SEC_PYRAMID, flags: 0, payload: sx.pyr }); } }
      parts.push(writeFooter(S.zfull, secs, true, MMARK > mm0 ? 5 : ctx.shw && ctx.shw.n ? 4 : W3MARK > w30 ? 3 : WMARK > wm0 ? 2 : NMARK > nm0 ? 1 : 0));
      return concat(parts);
    }); }
  }
  function b31Quiet(ws) { ws.forEach(function (w) { w.catch(function () {}); }); }
  var B31_MC = null, B31_Q = [];
  function b31Yield(f) { if (!B31_MC) { B31_MC = new MessageChannel(); B31_MC.port1.onmessage = function () { var g = B31_Q.shift(); if (!B31_Q.length && B31_MC.port1.unref) B31_MC.port1.unref(); if (g) g(); }; } if (B31_MC.port1.ref) B31_MC.port1.ref(); B31_Q.push(f); B31_MC.port2.postMessage(0); }   // Node: the port keeps the process alive only while a block is waiting for its turn
  // packParallelStream(opts): block-parallel pack for text that arrives in pieces (a parser, a download). push(bytes) any number of times; finish() -> Promise of the file, the same bytes pack() writes.
  // A block is cut where pack cuts it (first line end at or after blockBytes), sent to a helper at once, and packed while later text is still being read; finish() joins the blocks behind one footer.
  // opts as packParallel (workers, blockBytes, level, meta, ...); exact and share are not supported (one table built block after block). push copies what it keeps, so the caller may reuse its buffer.
  function packParallelStream(opts) {
    opts = packOpts(opts);
    if (opts.exact) throw new Error('LfcPack: packParallelStream does not support exact mode');
    if (opts.share) throw new Error('LfcPack: packParallelStream does not support share (each helper would build its own tables); pass share: false');
    var hc = planHelpers(0);
    var bb = opts.blockBytes || BLOCK_BYTES, maxW = Math.max(1, Math.min(opts.workers || hc, 8)), jopts = {}, k;
    for (k in opts) if (k !== 'workers' && k !== 'timing') jopts[k] = opts[k]; jopts._nohead = true;   // B22: chunks are single blocks, the head rule is applied where they are cut
    var acc = new Uint8Array(0), plen = 0, scan = 0, headP = true, total = 0, queue = [], results = [], jobs = 0, left = 0, helpers = [], free = [], failed = null, done = false, finishing = null, resolveFn = null, rejectFn = null;
    function release(ok) {
      if (!ok) { helpers.forEach(function (x) { x.kill(); }); helpers = []; free = []; }
      else { free.forEach(function (x) { if (!x.here) idleHelpers.push(x); }); free = []; helpers = []; armIdle(3000); }
    }
    function fail(err) {
      if (failed) return; failed = err instanceof Error ? err : new Error(String(err && err.message || err)); release(false); queue = [];
      if (rejectFn) rejectFn(failed);
    }
    function give(w, i, chunk) {
      var keep = w.up || w.here ? null : chunk.slice();   // until a helper has answered once, a copy of its first chunk stays here (its script may stop before it says anything)
      w.listen(function on(m) {
        if (!m.dead) w.up = true; if (m.started) return;
        if (m.dead) { lostOne(w, i, m.m.buf); return; }
        if (m.error) { fail(new Error(m.error)); return; }
        results[i] = m; left--;
        if (failed) return;
        if (queue.length) { var q = queue.shift(); give(w, q[0], q[1]); } else free.push(w);
        if (done && left === 0 && resolveFn) finishUp();
      }, function (e) { if (keep && helpers.indexOf(w) >= 0) lostOne(w, i, keep); else fail(e); });
      w.post({ id: i, kind: 'p', buf: chunk, opts: jopts }, [chunk.buffer]);   // chunk: a view of a buffer nothing else uses
    }
    function send(chunk) {
      var i = jobs++; left++; total += chunk.length;
      if (free.length) give(free.pop(), i, chunk);
      else if (helpers.length < maxW) { var w = takeHelper(); helpers.push(w); give(w, i, chunk); }
      else queue.push([i, chunk]);
    }
    function lostOne(w, i, buf) {   // it never started: another helper does the job, or this thread
      if (helpers.indexOf(w) >= 0) helpers.splice(helpers.indexOf(w), 1); w.kill(); if (failed) return;
      if (free.length) give(free.pop(), i, buf); else if (helpers.length) queue.unshift([i, buf]); else { var lh = localHelper(); helpers.push(lh); maxW = 1; give(lh, i, buf); }
    }
    function finishUp() {
      try { var out = stitch(results, total, jopts); release(true); resolveFn(out); } catch (e) { fail(e); }
    }
    return {
      push: function (bytes) {
        if (done) throw new Error('LfcPack: packParallelStream is finished');
        if (failed) throw failed;
        var b = bytesOf(bytes); if (!b.length) return;
        var need = plen + b.length;
        if (need > acc.length) { var g = new Uint8Array(Math.max(need, Math.min(bb + (bb >> 2) + 65536, Math.max(acc.length * 2, 65536)))); g.set(acc.subarray(0, plen)); acc = g; }   // grows to about one block; the text is copied once, here
        acc.set(b, plen); plen = need;
        if (headP && bb > HEAD_MIN && plen > HEAD_MIN) {   // B22: the first block is cut at the first line end at or after HEAD_BYTES once more than HEAD_MIN bytes wait
          headP = false; var hn = acc.indexOf(10, HEAD_BYTES);
          if (hn >= 0 && hn < plen) { var hc2 = hn + 1, hr = plen - hc2, hx = new Uint8Array(Math.max(hr, 0) + 65536); hx.set(acc.subarray(hc2, plen)); send(acc.subarray(0, hc2)); acc = hx; plen = hr; scan = 0; }
        }
        while (plen >= bb) {
          var nl = acc.indexOf(10, Math.max(bb, scan));
          if (nl < 0 || nl >= plen) { scan = plen; return; }     // no line end yet: keep waiting, and do not look at these bytes again
          var cut = nl + 1, rest = plen - cut, next = new Uint8Array(Math.max(rest, 0) + 65536);
          next.set(acc.subarray(cut, plen));
          send(acc.subarray(0, cut));                           // the whole buffer goes to the helper (transferred, not copied again)
          acc = next; plen = rest; scan = 0;
        }
      },
      finish: function () {
        if (done) throw new Error('LfcPack: packParallelStream is finished');
        done = true;
        if (failed) return Promise.reject(failed);
        if (plen) { send(acc.subarray(0, plen)); acc = new Uint8Array(0); plen = 0; }
        if (!jobs) { done = true; return init().then(function () { return pack(new Uint8Array(0), opts); }); }
        return init().then(function () {
          return new Promise(function (resolve, reject) { resolveFn = resolve; rejectFn = reject; if (failed) reject(failed); else if (left === 0) finishUp(); });
        });
      }
    };
  }
  // warmPack(n, { keepMs }): start n pack helpers now (default: as many as packParallel would use, at most 8) and keep them keepMs (default 10,000) for the next packParallel call, which then skips the helper start-up
  function warmPack(n, o) {
    return init().then(function () {
      var hc = planHelpers(0), k = Math.min(n || hc, 8), keep = (o && o.keepMs) || 10000, made = [], i;
      clearTimeout(idleTimer); for (i = idleHelpers.length; i < k; i++) made.push(newHelper());   // new ones only: taking idle ones here started too few
      var pending = made.slice().map(function (w2, j) { return new Promise(function (res, rej) { w2.listen(function (m) { if (m.error) rej(new Error(m.error)); else { if (m.dead) { made.splice(made.indexOf(w2), 1); w2.kill(); } res(); } }, function () { if (made.indexOf(w2) >= 0) made.splice(made.indexOf(w2), 1); res(); }); w2.post({ id: -1 - j, kind: 'w' }, []); }); });
      return Promise.all(pending).then(function () {
        idleHelpers = idleHelpers.concat(made); armIdle(keep);   // the list as it is now: a call that ran meanwhile may have taken or given back helpers
        return idleHelpers.length;
      }, function (e) { made.forEach(function (x) { x.kill(); }); armIdle(keep); throw e; });
    });
  }
  function armIdle(ms) {   // one closing clock for the idle helpers only; busy helpers are never in idleHelpers, so it cannot end a running job
    clearTimeout(idleTimer); idleTimer = null; if (!idleHelpers.length) return;
    idleTimer = setTimeout(function () { idleTimer = null; idleHelpers.forEach(function (x) { x.kill(); }); idleHelpers = []; }, ms); if (idleTimer.unref) idleTimer.unref();
  }
  function takeHelper() {   // a helper kept from the last packParallel call, or a new one
    clearTimeout(idleTimer); idleTimer = null; clearTimeout(trimTimer); while (idleHelpers.length) { var w = idleHelpers.pop(); if (!w.gone) return w; }   // the call's release starts the closing clock again
    return newHelper();
  }
  function dropDead(w) { return function (m) { if (m.dead) { var at = idleHelpers.indexOf(w); if (at >= 0) { idleHelpers.splice(at, 1); w.kill(); } } }; }   // a helper that could not start leaves the idle list
  function lostErr(why) { var e = new Error('helper worker failed: ' + why); e.helperLost = true; return e; }
  function newHelper() {
    var mods = modsNow(), src, w, one0 = null;
    if (typeof Worker === 'function') {
      if (mods) { packUrlM = packUrlM || URL.createObjectURL(new Blob([workerSource(true, true)], { type: 'text/javascript' })); w = new Worker(packUrlM); w.postMessage({ kind: 'mods', mods: mods }); }
      else { packUrl = packUrl || URL.createObjectURL(new Blob([workerSource(true)], { type: 'text/javascript' })); w = new Worker(packUrl); }
      w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); w.gone = lostErr(ev && ev.message); if (one0) one0(w.gone); };   // kept from the start: a script that stopped before the first job is not waited for
      w.listen = function (onm, one) { w.onmessage = function (ev) { onm(ev.data); }; one0 = one; };
      w.post = function (m, t) { if (w.gone) { setTimeout(function () { if (one0) one0(w.gone); }, 0); return; } w.postMessage(m, t); }; w.kill = function () { one0 = null; w.terminate(); };
    } else {
      src = workerSource(true); w = new (require('worker_threads').Worker)(src, { eval: true });
      w.listen = function (onm, one) { w.removeAllListeners('message'); w.removeAllListeners('error'); w.on('message', onm); w.on('error', one); };
      w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); };
    }
    return w;
  }
  function stitch(results, inLen, jopts) {   // join the packed runs, renumber the block table, write the footer as pack does
    var parts = [], blocks = [], zone = [], off = 0, rows = 0, i, j, r, bl, fmin = 0, eqf = [], eqAny = false;
    for (i = 0; i < results.length; i++) {
      r = results[i]; parts.push(r.bytes.subarray(0, r.bodyEnd));
      for (j = 0; j < r.blocks.length; j++) { var eqb = r.eqf && r.eqf[j] || 0; eqf.push(eqb); if (eqb) eqAny = true; }   // NX A: the helper's own block filters
      if (r.bytes[r.bytes.length - 6] > fmin) fmin = r.bytes[r.bytes.length - 6];   // 0.27.0: the highest format minor of the helpers' runs (this test had slipped into the comment above, so parallel files said minor 0)
      for (j = 0; j < r.blocks.length; j++) { bl = r.blocks[j]; blocks.push([bl[0] + off].concat(bl.slice(1))); rows += bl[3]; zone.push(r.zone[j]); }
      off += r.bodyEnd;
    }
    var tail = results[results.length - 1].tail, eqs = null;
    if (eqAny && blocks.length > 1) { var eqr = eqRegion(eqf), eqz = S.zfull.compress(eqr, 3), eqn = 0; if (eqz.length < eqr.length) { eqn = eqr.length; eqr = eqz; } parts.push(eqr); eqs = { id: SEC_EQF, flags: 0, payload: te.encode(JSON.stringify([off, eqr.length, crcJS(eqr, 0), eqn])) }; }
    parts.push(writeFooter(S.zfull, [
      { id: SEC_HEADER, flags: 1, payload: te.encode(JSON.stringify({ rows: rows, blocks: blocks.length, writer: 'lfc-pack 0.1.5' })) },
      { id: SEC_BLOCKS, flags: 1, payload: te.encode(JSON.stringify(blocks)) },
      { id: SEC_ZONE, flags: 0, payload: te.encode(JSON.stringify(zone)) },
      { id: SEC_FLAGS, flags: 1, payload: te.encode(JSON.stringify({ exact: false, tail: tail })) }
    ].concat(eqs ? [eqs] : [], metaSecs(jopts)), true, fmin));
    return concat(parts);
  }
