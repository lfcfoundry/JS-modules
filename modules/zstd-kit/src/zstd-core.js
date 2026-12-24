// Copyright (c) 2026 LFC Foundry. MIT License. Source part of zstd-kit.js and lfc-pack.js (each joined by its build.py).

  // ================================================================ zstd on top of a wasm instance (wasm/zstd-glue.c)
  function makeZstd(inst) {
    var X = inst.exports, mem = X.memory, inP = 0, inCap = 0, outP = 0, outCap = 0;
    function view(p, n) { return new Uint8Array(mem.buffer, p, n); }
    function ensureIn(n) { if (n > inCap) { if (inP) X.free(inP); inCap = Math.max(n, inCap * 2, 65536); inP = X.malloc(inCap); if (!inP) { inCap = 0; throw new Error('out of wasm memory'); } } }
    function ensureOut(n) { if (n > outCap) { if (outP) X.free(outP); outCap = Math.max(n, outCap * 2, 65536); outP = X.malloc(outCap); if (!outP) { outCap = 0; throw new Error('out of wasm memory'); } } }
    function contentSize(src) {
      ensureIn(Math.min(src.length, 32)); view(inP, Math.min(src.length, 32)).set(src.subarray(0, 32));
      var n = X.content_size(inP, Math.min(src.length, 32)); return n === 0xFFFFFFFF ? -1 : n;
    }
    // the most bytes a frame (or several in a row) can hold, from its block headers: a raw or repeated block names its size, a packed one is 128 KB at most
    function mostIn(b) {
      var p = 0, n = 0, h, t, z; while (p + 6 <= b.length) {
        h = b[p + 4]; if (b[p + 1] === 0x2A && b[p + 2] === 0x4D && b[p + 3] === 0x18 && (b[p] & 0xF0) === 0x50) { p += 8 + b[p + 4] + b[p + 5] * 256 + b[p + 6] * 65536 + b[p + 7] * 16777216; continue; }
        if (b[p] !== 0x28 || b[p + 1] !== 0xB5 || b[p + 2] !== 0x2F || b[p + 3] !== 0xFD) break;
        p += 5 + (h & 32 ? 0 : 1) + [0, 1, 2, 4][h & 3] + (h >> 6 ? 1 << (h >> 6) : h & 32 ? 1 : 0);
        do { if (p + 3 > b.length) return n; t = b[p] | b[p + 1] << 8 | b[p + 2] << 16; z = t >> 3; p += 3; n += (t & 6) === 4 ? 131072 : Math.min(z, 131072); p += (t & 6) === 2 ? 1 : z; } while (!(t & 1));
        if (h & 4) p += 4;
      } return n;
    }
    // room for outLen bytes: when that means more memory, a size the frame cannot hold is refused first (WebAssembly memory never shrinks again)
    function room(src, outLen) { if (outLen > outCap && outLen > 65536 && outLen > mostIn(src)) throw new Error('zstd: damaged data'); ensureOut(outLen); }
    // decompressed bytes as a view into wasm memory: valid until the next call on this instance
    function decompressView(src, outLen) {
      if (outLen == null) outLen = contentSize(src); if (outLen < 0) throw new Error('zstd: unknown content size');
      ensureIn(src.length); view(inP, src.length).set(src); room(src, outLen);
      var r = X.decompress(outP, outLen, inP, src.length);
      if (X.is_error(r) || r !== outLen) throw new Error('zstd: damaged data');
      return view(outP, outLen);
    }
    // W-arena: decompress into the output buffer at byte offset `at` (the caller has reserved room with reserve()); the view stays valid while the wasm memory does not move
    function decompressAt(src, outLen, at) {
      ensureIn(src.length); view(inP, src.length).set(src);
      var r = X.decompress(outP + at, outLen, inP, src.length);
      if (X.is_error(r) || r !== outLen) throw new Error('zstd: damaged data');
      return view(outP + at, outLen);
    }
    var api = {
      decompressAt: decompressAt,
      reserve: function (inN, outN) { if (inN > inCap) { if (inP) X.free(inP); inCap = 0; inP = 0; ensureIn(inN); } if (outN > outCap) { if (outP) X.free(outP); outCap = 0; outP = 0; ensureOut(outN); } },
      outCap: function () { return outCap; },
      inCap: function () { return inCap; },
      memBuf: function () { return mem.buffer; },
      contentSize: contentSize,
      mostIn: mostIn,
      decompressView: decompressView,
      decompress: function (src, outLen) { return decompressView(src, outLen).slice(); },
      heapUsed: function () { return X.heap_used(); },
      hasEncoder: !!X.compress
    };
    // checksums computed inside the module (rebuilds from wasm/zstd-glue.c); the input goes through the module's input buffer in pieces of up to 4 MB
    if (X.crc32) api.crc32 = function (b) {
      var o, n, c = 0; for (o = 0; o < b.length; o += 4194304) { n = Math.min(4194304, b.length - o); ensureIn(n); view(inP, n).set(b.subarray(o, o + n)); c = X.crc32(inP, n, c) >>> 0; } return c;
    };
    // (1.2.0) Adler-32 damage checks, apart from the plain calls so those stay as they were.
    // decompressChecked(src, outLen, a, dst): the Adler-32 of src (summed on the copy already in the module) must be a, else it throws; dst (optional) gets the bytes
    if (X.adler32) {
      // adler32(b): zlib Adler-32 of b, summed 16 bytes at a time inside the module (b is copied in first; 4 MB at a time)
      api.adler32 = function (b) { var a = 1, o, n; for (o = 0; o < b.length || o === 0; o += 4194304) { n = Math.min(4194304, b.length - o); ensureIn(n); view(inP, n).set(b.subarray(o, o + n)); a = X.adler32(inP, n, a) >>> 0; if (!n) break; } return a; };
      api.decompressChecked = function (src, outLen, a, dst) {
        ensureIn(src.length); view(inP, src.length).set(src);
        if ((X.adler32(inP, src.length, 1) | 0) !== (a | 0)) throw new Error('zstd: damaged data (check failed)');
        room(src, outLen); var r = X.decompress(outP, outLen, inP, src.length);
        if (X.is_error(r) || r !== outLen) throw new Error('zstd: damaged data');
        if (dst) { dst.set(view(outP, outLen)); return dst; } return view(outP, outLen).slice();
      };
    }
    if (X.xxh64) api.xxh64 = function (b) {   // XXH64, seed 0, of the whole input in one piece: [low 32 bits, high 32 bits]
      ensureIn(b.length); view(inP, b.length).set(b); var lo = X.xxh64(inP, b.length) >>> 0; return [lo, X.xxh64_hi() >>> 0];
    };
    // about 2,048 evenly spaced bytes: at least 85% printable ASCII, newline or zero
    function textLike(b) { var st = Math.max(1, (b.length / 2048) | 0), n = 0, p = 0, q, c; for (q = 0; q < b.length; q += st) { c = b[q]; n++; if ((c >= 32 && c < 127) || c === 10 || c === 0) p++; } return p >= n * 0.85; }
    if (X.compress) {
      // most: when given, the caller only wants the frame if it takes at most that many bytes; null otherwise (zstd stops at the block that overflows, and a frame that fits is the same bytes)
      api.compress = function (src, level, windowLog, most) {
        ensureIn(src.length); view(inP, src.length).set(src); var cap = X.bound(src.length); ensureOut(cap);
        var lim = most != null && most + (most >> 2) + 256 < cap ? Math.max(0, most) : 0, dcap = lim ? lim + (lim >> 2) + 256 : cap;   // zstd stores a block raw when its output space is tight, so it gets a quarter more room than asked and a fit is judged after
        if (X.tune && (level == null || level === 3) && !windowLog && src.length >= MIN_SAMPLED && textLike(src)) return tuned(src, cap, lim, dcap);
        var r = X.compress(outP, dcap, inP, src.length, level == null ? 3 : level, windowLog || 0);
        if (lim && (X.is_error(r) || r > lim)) return null;
        if (X.is_error(r)) throw new Error('zstd: compress failed');
        return view(outP, r).slice();
      };
      // text-like frames at the default level: level 3 against two finer settings (fast strategy, 2^17 hash, shortest match 6 or 7; 2^18 until 1.1.0).
      // A frame over 256 KB is judged on its middle 32 KB, or 64 KB from 2 MB up (128 KB until 1.1.0: since then 4% to 33% quicker, output 0.1% to 0.4% bigger on logs and CSV; 64 KB from 2 MB since 1.1.1, where 32 KB picked a slower setting on cricket 4 MB) and compressed once with the winner; a smaller one is compressed all three ways and the smallest kept.
      // Logs 3.6% smaller, FHIR 1.0%, events 0.4%, pack time unchanged; the reader needs nothing new (plain zstd frames).
      var TUNES = [[0, 0, 0, 0], [1, 17, 0, 6], [1, 17, 0, 7]], SAMPLE = 32768, BIG_SAMPLE = 65536, BIG_FROM = 2097152, MIN_SAMPLED = 262144;
      var tuned = function (src, cap, lim, dcap) {
        var i, r, best = -1, size = Infinity, out = null;
        if (src.length >= MIN_SAMPLED) {
          var sl = Math.min(src.length >= BIG_FROM ? BIG_SAMPLE : SAMPLE, src.length >> 3), so = (src.length >> 1) - (sl >> 1);
          for (i = 0; i < TUNES.length; i++) { X.tune(TUNES[i][0], TUNES[i][1], TUNES[i][2], TUNES[i][3]); r = X.compress(outP, cap, inP + so, sl, 3, 0); if (!X.is_error(r) && r < size) { size = r; best = i; } else if (i) break; }   // the next setting is tried only when the one before it won
          X.tune(TUNES[best][0], TUNES[best][1], TUNES[best][2], TUNES[best][3]); r = X.compress(outP, lim ? dcap : cap, inP, src.length, 3, 0); X.tune(0, 0, 0, 0);
          if (lim && (X.is_error(r) || r > lim)) return null;
          if (X.is_error(r)) throw new Error('zstd: compress failed');
          return view(outP, r).slice();
        }
        for (i = 0; i < TUNES.length; i++) { X.tune(TUNES[i][0], TUNES[i][1], TUNES[i][2], TUNES[i][3]); r = X.compress(outP, cap, inP, src.length, 3, 0); if (!X.is_error(r) && (!out || r < out.length)) out = view(outP, r).slice(); }
        X.tune(0, 0, 0, 0);
        if (!out) throw new Error('zstd: compress failed');
        return out;
      };
      api.release = function () { X.release(); if (inP) X.free(inP); if (outP) X.free(outP); inP = outP = 0; inCap = outCap = 0; };
    }
    return api;
  }
