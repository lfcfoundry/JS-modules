/*!
 * lfc-pack.js: JSON archive format LFC-pack (.json.lfc): blocks of rows, each field stored as columns, zstd inside, a footer with zone maps.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 0.27.2 (API 0)
 *
 * Needs WebAssembly (zstd, the tokenizer and the string deduplicator are compiled from C; page policy 'wasm-unsafe-eval' and nothing else). No other dependency, one file.
 * Contains zstd 1.5.7 (BSD-3-Clause, Meta Platforms), compiled to wasm32; see NOTICE-zstd.txt next to this file.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LfcPack = api;
})(typeof self !== 'undefined' ? self : this, function jfFactory() {
  'use strict';
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ small helpers
  var te = new TextEncoder(), td = new TextDecoder(), tlat = new TextDecoder('latin1'), tdr = new TextDecoder('utf-8', { fatal: true });   // tdr: readers; text that is not valid UTF-8 is refused (SPEC 3), the writer's td replaces bad bytes
  var hasBuffer = typeof Buffer !== 'undefined' && Buffer.from;
  function concat(parts) {
    var n = 0, i; for (i = 0; i < parts.length; i++) n += parts[i].length;
    var o = new Uint8Array(n), p = 0; for (i = 0; i < parts.length; i++) { o.set(parts[i], p); p += parts[i].length; }
    return o;
  }
  function u32le(v) { var b = new Uint8Array(4); b[0] = v; b[1] = v >>> 8; b[2] = v >>> 16; b[3] = v >>> 24; return b; }
  function rd32(b, p) { return (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0; }
  function rd16(b, p) { return b[p] | (b[p + 1] << 8); }
  function fromB64(s) {
    if (hasBuffer) return new Uint8Array(Buffer.from(s, 'base64'));
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);   // native decoder (Chromium 140+, Firefox 133+, WebKit 18.2+), much faster than atob + a loop
    var bin = atob(s), o = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o;
  }
  function fnvStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
  function setKey(o, k, v) { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); else o[k] = v; }
  function bytesOf(x) {   // Uint8Array view of ArrayBuffer, typed array, Buffer or string (UTF-8)
    if (typeof x === 'string') return te.encode(x);
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    throw new TypeError('bytes, ArrayBuffer or string expected');
  }
  // CRC32 in plain JavaScript (zlib polynomial, slice-by-4); the wasm copy in the core module is used when it is loaded
  var CRCT = null;
  function crcJS(b, c) {
    if (!CRCT) { CRCT = new Uint32Array(1024); for (var n = 0; n < 256; n++) { var v = n; for (var k = 0; k < 8; k++) v = v & 1 ? 0xEDB88320 ^ (v >>> 1) : v >>> 1; CRCT[n] = v >>> 0; }
      for (n = 0; n < 256; n++) { v = CRCT[n]; for (var t = 1; t < 4; t++) { v = CRCT[v & 255] ^ (v >>> 8); CRCT[t * 256 + n] = v >>> 0; } } }
    var T = CRCT, p = 0, len = b.length; c = ~(c | 0);
    for (; p + 4 <= len; p += 4) { c ^= b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24); c = T[768 + (c & 255)] ^ T[512 + ((c >>> 8) & 255)] ^ T[256 + ((c >>> 16) & 255)] ^ T[c >>> 24]; }
    for (; p < len; p++) c = T[(c ^ b[p]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }
  // a block whose tables are damaged but whose checksum is right (or a bug) must give one plain error, not a stray TypeError
  function guard(fn) {
    return function () {
      try { return fn.apply(this, arguments); }
      catch (e) { if (e && e.wa) throw e; var m = e && e.message; if (typeof m === 'string' && /^(zstd|LfcPack|damaged|not an LFC|block |footer)/.test(m)) throw e; throw new Error('damaged block: ' + m); }
    };
  }
  // ================================================================ memory-compression's V3 number format (built from modules/memory-compression/src/v3.js; do not edit here)
  var MCV3 = (function () {
  function wasmForbidden() { return false; }   // lfc-pack does not read page policies; a failed WebAssembly start falls back to the JavaScript inside
  function idleSoon() { }   // memory-compression's buffer pool hint; lfc-pack keeps no pool
  function b64bytes(t) { if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(t); var bin = atob(t), u = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }

  // ================================================================ the number format of 3.0.0 (V3): a column of doubles in pages of 65,536
  // Each page: a transform (whole numbers, or ALP decimals with exceptions; or runs, a dictionary, lookback, multiples), then latents through bins plus 4-way tANS.
  // The JavaScript below and the WebAssembly helpers (wasm/v3/bt3e.c packs, wasm/v3/bt3.c unpacks) write and read exactly the same bytes; the JavaScript runs when WebAssembly is off.
  // Column bytes (inside the picker's container): vi(count), vi(V3_MARK), then per page vi(bytes * 2 + big), vi(values) when big, the page bytes.
  // Readers before 3.0.0 refuse V3_MARK cleanly (they read it as a block size over their limit).
  var V3 = (function () {
    // ---------------------------------------------------------------- the back end: latents (whole numbers 0 <= v < 2^53) as adaptive bins (lower bound + fixed offset width)
    // with the bin of each value coded by 4 interleaved tANS states, in batches of 256 (tANS bits of the batch, then its offsets).
    // Idea credit: Pcodec format (bins + 4-way interleaved tANS + batches of 256), https://github.com/pcodec/pcodec/blob/main/docs/format.md
    var P32 = 4294967296;
    function bl(u) { return u < 1 ? 0 : u < P32 ? 32 - Math.clz32(u) : 64 - Math.clz32(Math.floor(u / P32)); }   // bit length of a whole number < 2^53

    // ---------------------------------------------------------------- bytes and bits
    function Wr() { this.b = new Uint8Array(1024); this.n = 0; }
    Wr.prototype.need = function (k) { if (this.n + k > this.b.length) { var nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; } };
    Wr.prototype.u8 = function (v) { this.need(1); this.b[this.n++] = v; };
    Wr.prototype.vi = function (x) { this.need(10); while (x >= 128) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); } this.b[this.n++] = x; };
    Wr.prototype.bytes = function (u) { this.need(u.length); this.b.set(u, this.n); this.n += u.length; };
    Wr.prototype.out = function () { return this.b.slice(0, this.n); };
    function Rd(u8) { this.b = u8; this.p = 0; }
    Rd.prototype.u8 = function () { if (this.p >= this.b.length) throw new Error('cut'); return this.b[this.p++]; };
    Rd.prototype.vi = function () { var x = 0, m = 1, c, k = 0; do { if (this.p >= this.b.length || k++ > 8) throw new Error('cut'); c = this.b[this.p++]; x += (c & 127) * m; m *= 128; } while (c & 128); return x; };
    // bit writer, least significant bit first; up to 53 bits per put
    function BW(cap) { this.w = new Uint32Array(cap + 2); this.pos = 0; }
    BW.prototype.put = function (v, nb) {
      if (!nb) return;
      if (nb > 32) { this.put(v % P32, 32); this.put(Math.floor(v / P32), nb - 32); return; }
      if (this.pos + 64 > this.w.length * 32) { var nw = new Uint32Array(this.w.length * 2 + 4); nw.set(this.w); this.w = nw; }
      var lo = v >>> 0, i = this.pos >>> 5, o = this.pos & 31;
      this.w[i] |= lo << o; if (o + nb > 32) this.w[i + 1] |= lo >>> (32 - o);
      this.pos += nb;
    };
    BW.prototype.bytes = function () { return new Uint8Array(this.w.buffer, 0, Math.ceil(this.pos / 8)).slice(); };
    function BR(u8) { var k = Math.ceil(u8.length / 4) + 2; this.w = new Uint32Array(k); new Uint8Array(this.w.buffer).set(u8); this.pos = 0; this.max = u8.length * 8; }
    BR.prototype.get = function (nb) {
      if (!nb) return 0;
      if (nb > 32) { var lo = this.get(32); return lo + this.get(nb - 32) * P32; }
      var i = this.pos >>> 5, o = this.pos & 31; var v = this.w[i] >>> o; if (o + nb > 32) v |= this.w[i + 1] << (32 - o);
      this.pos += nb; return nb === 32 ? v >>> 0 : (v & ((1 << nb) - 1)) >>> 0;
    };

    // ---------------------------------------------------------------- bins: chosen by dynamic programming over up to 256 candidate units (consecutive value ranges)
    // Costs are whole numbers in 1/256 bit (a fixed log2 table), so the WebAssembly encoder makes exactly the same choices.
    var LMAX = 12, S = 4096, UE = 32, SE = 2048;      // cut sample size; units per estimate (the final bins use 256); estimate sample size
    var T8 = [0,1,3,4,6,7,9,10,11,13,14,16,17,18,20,21,22,24,25,26,28,29,30,32,33,34,36,37,38,40,41,42,44,45,46,47,49,50,51,52,54,55,56,57,59,60,61,62,63,65,66,67,68,69,71,72,73,74,75,77,78,79,80,81,82,84,85,86,87,88,89,90,92,93,94,95,96,97,98,99,100,102,103,104,105,106,107,108,109,110,111,112,113,114,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,169,170,171,172,173,174,175,176,177,178,178,179,180,181,182,183,184,185,185,186,187,188,189,190,191,192,192,193,194,195,196,197,198,198,199,200,201,202,203,203,204,205,206,207,208,208,209,210,211,212,212,213,214,215,216,216,217,218,219,220,220,221,222,223,224,224,225,226,227,228,228,229,230,231,231,232,233,234,234,235,236,237,238,238,239,240,241,241,242,243,244,244,245,246,247,247,248,249,249,250,251,252,252,253,254,255,255];
    function lg(x) { var b = bl(x) - 1; return b * 256 + T8[b >= 8 ? Math.floor(x / Math.pow(2, b - 8)) - 256 : x * Math.pow(2, 8 - b) - 256]; }      // about log2(x) * 256, x >= 1 whole
    function sample(lat, S) {                   // one value from each block of st values, at a hashed place in the block (an even stride would alias with periodic data)
      var n = lat.length, st = Math.ceil(n / S), m = Math.ceil(n / st), s = new Float64Array(m);
      for (var k = 0; k < m; k++) { var b0 = k * st, bs = Math.min(st, n - b0); s[k] = lat[b0 + (Math.imul(k + 1, 0x9E3779B1) >>> 0) % bs]; }
      return s;
    }
    function units(lat, UU) {                    // { lo, hi, c } per unit, from the sorted values (small inputs only: larger pages take their bins from a sample, sampleBins)
      var n = lat.length, us = [];
      var s = Float64Array.from(lat).sort(), U = Math.min(UU, n), heavy = n / (2 * U); var i = 0, cur = null;
      while (i < n) {
        var j = i + 1; while (j < n && s[j] === s[i]) j++;
        if (j - i >= heavy) { us.push({ lo: s[i], hi: s[i], c: j - i }); cur = null; }        // a heavy value gets a unit of its own
        else if (cur && cur.c < n / U) { cur.hi = s[i]; cur.c += j - i; }
        else { cur = { lo: s[i], hi: s[i], c: j - i }; us.push(cur); }
        i = j;
      }
      return us;
    }
    function chooseBins(lat, UU) {
      var n = lat.length, us = units(lat, UU || 256), K = us.length, best = new Float64Array(K + 1).fill(Infinity), from = new Int32Array(K + 1);
      var L = Math.min(LMAX, Math.max(4, bl(n) - 1)), binCost = (24 + L) * 256, ln = lg(n);       // table bits per bin (about: the lower bound step, the width, the weight)
      best[0] = 0;
      for (var b = 1; b <= K; b++) {
        var c = 0;
        for (var a = b - 1; a >= 0; a--) {
          c += us[a].c;
          var cost = best[a] + c * (ln - lg(c) + bl(us[b - 1].hi - us[a].lo) * 256) + binCost;
          if (cost < best[b]) { best[b] = cost; from[b] = a; }
        }
      }
      var bins = []; for (var b = K; b > 0; b = from[b]) { var a = from[b]; bins.push({ lo: us[a].lo, ob: bl(us[b - 1].hi - us[a].lo) }); }
      bins.reverse();
      return { bins: bins, L: L, cost: best[K] };
    }
    // final bins for a large page, from the cut sample alone (no pass that counts every value): sample units with counts scaled to n,
    // a heavy value keeps a zero-width unit (with an empty unit after it), and every other unit reaches up to the next unit's start
    function sampleBins(lat) {
      var n = lat.length, mn = lat[0], mx = lat[0];
      for (var q = 1; q < n; q++) { var v = lat[q]; if (v < mn) mn = v; if (v > mx) mx = v; }
      var s = sample(lat, S); s.sort(); var m = s.length, heavy = m / 512, cap = m / 256, us = [], i = 0, cur = null;
      while (i < m) {
        var j = i + 1; while (j < m && s[j] === s[i]) j++;
        if (j - i >= heavy) { us.push({ lo: s[i], hi: s[i], c: j - i }); cur = null; }
        else if (cur && cur.c < cap) { cur.hi = s[i]; cur.c += j - i; }
        else { cur = { lo: s[i], hi: s[i], c: j - i }; us.push(cur); }
        i = j;
      }
      var u2 = []; if (mn < us[0].lo) u2.push({ lo: mn, hi: us[0].lo - 1, c: 0 });
      for (var q = 0; q < us.length; q++) {
        var u = us[q]; u2.push(u);
        if (u.lo === u.hi && u.c >= heavy && (q + 1 === us.length ? u.hi < mx : us[q + 1].lo > u.hi + 1)) u2.push({ lo: u.hi + 1, hi: u.hi + 1, c: 0 });
      }
      us = u2; var K = us.length;
      for (var q = 0; q + 1 < K; q++) if (us[q].c === 0 || us[q].lo !== us[q].hi || us[q].c < heavy) us[q].hi = us[q + 1].lo - 1;
      if (mx > us[K - 1].hi) us[K - 1].hi = mx;
      for (var q = 0; q < K; q++) us[q].c = Math.floor((us[q].c * n + Math.floor(m / 2)) / m);
      var best = new Float64Array(K + 1).fill(Infinity), from = new Int32Array(K + 1);
      var L = Math.min(LMAX, Math.max(4, bl(n) - 1)), binCost = (24 + L) * 256, ln = lg(n);
      best[0] = 0;
      for (var b = 1; b <= K; b++) {
        var c = 0;
        for (var a = b - 1; a >= 0; a--) {
          c += us[a].c;
          var cost = best[a] + (c ? c * (ln - lg(c) + bl(us[b - 1].hi - us[a].lo) * 256) : 0) + binCost;
          if (cost < best[b]) { best[b] = cost; from[b] = a; }
        }
      }
      var bins = []; for (var b = K; b > 0; b = from[b]) bins.push({ lo: us[from[b]].lo, ob: 0 });
      bins.reverse();
      return { bins: bins, L: L };
    }
    // estimated bytes of encode(lat), from the bins cost of an evenly spaced sample of at most S values (to choose between ways, then encode only the winner)
    function est(lat) {
      var n = lat.length; if (n <= 1) return 4;
      if (n <= SE) return chooseBins(lat, UE).cost / 2048 + 4;
      var s = sample(lat, SE);
      return chooseBins(s, UE).cost * (n / s.length) / 2048 + 4;
    }
    // est() of lat / g, where g is the gcd of only the places est() looks at (the exact gcd is found later, for the chosen way only)
    function estG(lat) {
      var n = lat.length; if (n <= 1) return 4;
      var s = n <= SE ? Float64Array.from(lat) : sample(lat, SE); var g = 0;
      for (var i = 0; i < s.length && g !== 1; i++) { var a = s[i], b = g; while (b) { var t = a % b; a = b; b = t; } g = a; }
      if (g > 1) for (var i = 0; i < s.length; i++) s[i] /= g;
      return n <= SE ? chooseBins(s, UE).cost / 2048 + 4 : chooseBins(s, UE).cost * (n / s.length) / 2048 + 4;
    }

    // ---------------------------------------------------------------- tANS tables
    function quantize(cnt, n, L) {           // weights adding to 2^L, every used bin at least 1
      var T = 1 << L, w = new Int32Array(cnt.length); var tot = 0, big = 0;
      for (var i = 0; i < cnt.length; i++) if (cnt[i]) { w[i] = Math.max(1, Math.floor(cnt[i] * T / n)); tot += w[i]; if (cnt[i] > cnt[big]) big = i; }
      w[big] += T - tot;
      if (w[big] < 1) { // rare: too many tiny bins; take from the largest ones
        var need = 1 - w[big]; w[big] = 1;
        while (need > 0) { var m = 0; for (var i = 0; i < w.length; i++) if (w[i] > w[m]) m = i; if (w[m] <= 1) throw new Error('weights'); w[m]--; need--; }
      }
      return w;
    }
    // the table size (at least 16 entries, so the spread step stays odd): going down from L0 while the estimated bits do not grow (weights, states and symbols, in 1/256 bit); a smaller table is faster to build when decoding
    function pickL(cnt, n, L0, K) {
      function cost(w, L) { var c = 4 * L * 256; for (var k = 0; k < K; k++) c += (cnt[k] ? cnt[k] * (L * 256 - lg(w[k])) : 0) + vlen(w[k] - 1) * 2048; return c; }
      var bL = L0, bw = quantize(cnt, n, L0), bc = cost(bw, L0);
      for (var L = L0 - 1; L >= Math.max(4, bl(K - 1)); L--) { var w = quantize(cnt, n, L), c = cost(w, L); if (c > bc) break; bL = L; bw = w; bc = c; }
      return { L: bL, wt: bw };
    }
    function spread(w, L) {                  // the FSE spread: each symbol's slots scattered over the table
      var T = 1 << L, sym = new Uint16Array(T), step = (T >> 1) + (T >> 3) + 3, mask = T - 1; var p = 0;
      for (var s = 0; s < w.length; s++) for (var k = 0; k < w[s]; k++) { sym[p] = s; p = (p + step) & mask; }
      if (p !== 0) throw new Error('spread');
      return sym;
    }
    function decTable(w, L) {                // per state: symbol, bits to read, base of the next state
      var T = 1 << L, sym = spread(w, L), nxt = Int32Array.from(w), ts = new Uint16Array(T), tn = new Uint8Array(T), tb = new Uint16Array(T);
      for (var u = 0; u < T; u++) { var s = sym[u], x = nxt[s]++, nb = L - (31 - Math.clz32(x)); ts[u] = s; tn[u] = nb; tb[u] = (x << nb) - T; }
      return { ts: ts, tn: tn, tb: tb };
    }
    function encTable(w, L) {                // for each symbol, its slots in rising order (the encoder state is slot + T)
      var T = 1 << L, sym = spread(w, L), start = new Int32Array(w.length + 1), slots = new Uint16Array(T), fill = new Int32Array(w.length);
      for (var s = 0; s < w.length; s++) start[s + 1] = start[s] + w[s];
      for (var u = 0; u < T; u++) { var s = sym[u]; slots[start[s] + fill[s]++] = u; }
      return { start: start, slots: slots };
    }

    // ---------------------------------------------------------------- encode / decode one page of latents
    function encode(lat) {
      var n = lat.length, w = new Wr(); w.vi(n); if (!n) return w.out();
      var big = n > 2 * S, cb = big ? sampleBins(lat) : chooseBins(lat), bins = cb.bins, K = bins.length; var L = cb.L;
      var idx = new Uint16Array(n), cnt = new Uint32Array(K), mx = big ? new Float64Array(K) : null;
      if (big) for (var k = 0; k < K; k++) mx[k] = bins[k].lo;
      for (var i = 0; i < n; i++) {          // bin of each value: the last bin whose lower bound is at most the value (binary search)
        var a = 0, b = K - 1; var v = lat[i]; while (a < b) { var m = (a + b + 1) >> 1; if (bins[m].lo <= v) a = m; else b = m - 1; }
        idx[i] = a; cnt[a]++; if (big && v > mx[a]) mx[a] = v;
      }
      if (big) {                             // bins chosen from the sample: widths from the values each bin really holds; empty bins dropped
        var mp = new Uint16Array(K), j = 0;
        for (var k = 0; k < K; k++) { mp[k] = j; if (cnt[k]) { bins[j] = { lo: bins[k].lo, ob: bl(mx[k] - bins[k].lo) }; cnt[j] = cnt[k]; j++; } }
        if (j < K) { K = j; bins.length = K; cnt = cnt.subarray(0, K); for (var i = 0; i < n; i++) idx[i] = mp[idx[i]]; }
      }
      var wt = null, pl; if (K > 1) { pl = pickL(cnt, n, L, K); L = pl.L; wt = pl.wt; }
      var T = 1 << L;
      w.vi(K); w.u8(L); var prev = 0;
      for (var k = 0; k < K; k++) { w.vi(bins[k].lo - prev); prev = bins[k].lo + 1; w.u8(bins[k].ob); }   // each lower bound as a step from the one before (plus one)
      var bw = new BW(Math.ceil(n * 2) + 64);
      if (K === 1) { for (var i = 0; i < n; i++) bw.put(lat[i] - bins[0].lo, bins[0].ob); w.bytes(bw.bytes()); return w.out(); }
      for (var k = 0; k < K; k++) w.vi(wt[k] - 1);
      var et = encTable(wt, L), xs = [T, T, T, T], ebits = new Float64Array(n), enb = new Uint8Array(n);
      for (var i = n - 1; i >= 0; i--) {     // tANS backwards: the bits written when value i is encoded are read right after value i is decoded
        var j = i & 3, s = idx[i], ws = wt[s]; var x = xs[j], nb = 0;
        while ((x >> nb) >= 2 * ws) nb++;
        ebits[i] = x & ((1 << nb) - 1); enb[i] = nb;
        xs[j] = et.slots[et.start[s] + (x >> nb) - ws] + T;
      }
      for (var j = 0; j < 4; j++) bw.put(xs[j] - T, L);      // the 4 starting states of the decoder
      for (var b0 = 0; b0 < n; b0 += 256) {
        var b1 = Math.min(n, b0 + 256);
        for (var i = b0; i < b1; i++) bw.put(ebits[i], enb[i]);
        for (var i = b0; i < b1; i++) { var bn = bins[idx[i]]; bw.put(lat[i] - bn.lo, bn.ob); }
      }
      w.bytes(bw.bytes()); return w.out();
    }
    function decode(u8) {
      var r = new Rd(u8), n = r.vi(), out; if (n > BIGP) throw new Error('bad count'); out = new Float64Array(n); if (!n) return out;
      var K = r.vi(), L = r.u8(), lo = new Float64Array(K), ob = new Uint8Array(K); var prev = 0;
      if (!(K >= 1 && K <= 4096 && L >= 1 && L <= LMAX)) throw new Error('bad bins');
      for (var k = 0; k < K; k++) { lo[k] = prev + r.vi(); ob[k] = r.u8(); if (ob[k] > 53) throw new Error('bad bins'); prev = lo[k] + 1; }
      if (K === 1) { var br = new BR(u8.subarray(r.p)); for (var i = 0; i < n; i++) out[i] = lo[0] + br.get(ob[0]); return out; }
      var wt = new Int32Array(K); var tot = 0; for (var k = 0; k < K; k++) { wt[k] = r.vi() + 1; tot += wt[k]; }
      if (tot !== 1 << L) throw new Error('bad weights');
      var dt = decTable(wt, L), br = new BR(u8.subarray(r.p)), xs = new Int32Array(4), bi = new Uint16Array(256);
      for (var j = 0; j < 4; j++) xs[j] = br.get(L);
      for (var b0 = 0; b0 < n; b0 += 256) {
        var b1 = Math.min(n, b0 + 256);
        for (var i = b0; i < b1; i++) { var j = i & 3, x = xs[j]; bi[i - b0] = dt.ts[x]; xs[j] = dt.tb[x] + br.get(dt.tn[x]); }
        for (var i = b0; i < b1; i++) { var k = bi[i - b0]; out[i] = lo[k] + br.get(ob[k]); }
      }
      return out;
    }
    // ---------------------------------------------------------------- one page: a page of doubles -> transform (whole numbers, or ALP decimals with exceptions)
    // -> latent step (plain: (d - min) / g, or delta: differences / g - their min) -> the back end above.
    // ALP: Afroozeh, Kuffo and Boncz, "ALP: Adaptive Lossless floating-Point Compression", SIGMOD 2024, https://doi.org/10.1145/3626717
    var F10 = [], IF10 = []; for (var i = 0; i <= 22; i++) { F10.push(Number('1e' + i)); IF10.push(Number('1e-' + i)); }
    var MAXI = 2251799813685248, MAXL = 9007199254740991;      // 2^51 (largest whole number a page keeps as such), 2^53 - 1 (largest latent)
    function alpTry(x, e, f, dv) { var d = Math.round(x * F10[e] / F10[f]); if (Math.abs(d) > MAXI) return null; return (dv ? d * F10[f] / F10[e] : d * F10[f] * IF10[e]) === x && !(x === 0 && 1 / x < 0) ? d : null; }
    function scl(v, e, f, dv) { return dv ? v * F10[f] / F10[e] : v * F10[f] * IF10[e]; }      // dv: divide by 10^e (exact more often), else multiply by 10^-e (faster)
    function alpParams(a) {                  // 32 looked-at values; each exact value costs the bits of its step from the one before (as 2.27.0)
      var n = a.length, step = Math.max(1, Math.floor(n / 32)), s = [], q; var bc = 1e18, best = [0, 0];
      for (var i = 0; i < n && s.length < 32; i += step) s.push(a[i]);
      for (var e = 0; e <= 18; e++) for (var f = 0; f <= e; f++) {
        var ex = 0, c = 0, prev = 0;
        for (q = 0; q < s.length; q++) { var d = alpTry(s[q], e, f); if (d === null) ex++; else { c += bl(Math.abs(d - prev)); prev = d; } }
        c += ex * 80; if (c < bc) { bc = c; best = [e, f]; }
      }
      return best;
    }
    function gcdA(x, n) { var g = 0; for (var i = 0; i < n; i++) { var a = Math.abs(x[i]), b = g; while (b) { var t = a % b; a = b; b = t; } g = a; if (g === 1) break; } return g || 1; }
    function PW() { this.b = []; }
    PW.prototype.u8 = function (v) { this.b.push(v); };
    PW.prototype.vi = function (x) { while (x >= 128) { this.b.push((x % 128) | 128); x = Math.floor(x / 128); } this.b.push(x); };
    PW.prototype.zi = function (x) { this.vi(x < 0 ? -2 * x - 1 : 2 * x); };
    PW.prototype.arr = function (u) { for (var i = 0; i < u.length; i++) this.b.push(u[i]); };
    PW.prototype.f64 = function (v) { var t = new Uint8Array(new Float64Array([v]).buffer); for (var i = 0; i < 8; i++) this.b.push(t[i]); };
    function PR(u8) { this.b = u8; this.p = 0; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.length); }
    PR.prototype.u8 = function () { return this.b[this.p++]; };
    PR.prototype.vi = function () { var x = 0, m = 1, c; do { c = this.b[this.p++]; x += (c & 127) * m; m *= 128; } while (c & 128); return x; };
    PR.prototype.zi = function () { var z = this.vi(); return z % 2 ? -(z + 1) / 2 : z / 2; };
    PR.prototype.f64 = function () { var v = this.dv.getFloat64(this.p, true); this.p += 8; return v; };

    function latents(d, n) {                 // plain, delta or delta order 2, chosen by estimate; only the winner is encoded: { mode, base, g, dmin, d1, bytes }
      var c = latc(d, n); c.bytes = encode(c.lat); return c;
    }
    function latc(d, n) {                    // the chosen way with its latents and estimated size, not yet encoded; each way's divisor is guessed from the sampled places, the exact one found only for the chosen way
      var mn = Infinity; for (var i = 0; i < n; i++) if (d[i] < mn) mn = d[i];
      var l0 = new Float64Array(n); for (var i = 0; i < n; i++) l0[i] = d[i] - mn;
      var best = { mode: 0, base: mn, dmin: 0, lat: l0, est: estG(l0) };
      function done() { var l = best.lat, g = gcdA(l, l.length); if (g > 1) for (var i = 0; i < l.length; i++) l[i] /= g; best.g = g; return best; }
      if (n > 1) {
        var df = new Float64Array(n - 1); for (var i = 1; i < n; i++) df[i - 1] = d[i] - d[i - 1];
        var dm = Infinity; for (var i = 0; i < n - 1; i++) if (df[i] < dm) dm = df[i];
        var dx = -Infinity; for (var i = 0; i < n - 1; i++) { df[i] -= dm; if (df[i] > dx) dx = df[i]; }
        if (dx <= MAXL) {                    // differences of values up to 2^51 stay exact; their spread must stay below 2^53
          var e1 = estG(df); if (e1 < best.est) best = { mode: 1, base: d[0], dmin: dm, lat: df, est: e1 };
          if (dx > 1125899906842624) return done();   // second differences could pass 2^53
          if (best.mode !== 1) return done();  // second differences only when first differences already helped (training set: no size change)
        } else return done();
      }
      if (n > 2) {                           // delta order 2 (smooth growth such as running totals): mode 2, base = d[0], d1 = d[1] - d[0]
        var d2 = new Float64Array(n - 2); var m2 = Infinity;
        for (var i = 2; i < n; i++) { d2[i - 2] = (d[i] - d[i - 1]) - (d[i - 1] - d[i - 2]); if (d2[i - 2] < m2) m2 = d2[i - 2]; }
        for (var i = 0; i < n - 2; i++) d2[i] -= m2;
        var e2 = estG(d2); if (e2 + 8 < best.est) best = { mode: 2, base: d[0], dmin: m2, d1: d[1] - d[0], lat: d2, est: e2 };
      }
      return done();
    }
    function bytesOf(w) { return Uint8Array.from(w.b); }
    function planDict(x, rn) {               // kind 3: the different values (most used first) as a page of their own, then each value's place. rn: the runs of x (planRuns), counted run by run: the same plan, fewer lookups
      var n = x.length, m = new Map(), xs = rn ? rn.vals : x, ls = rn ? rn.lens : null, nm = xs.length;
      for (var i = 0; i < nm; i++) { var k = xs[i], w = ls ? ls[i] + 1 : 1; if (k !== k || (k === 0 && 1 / k < 0)) return null; var c = m.get(k); if (c === undefined) { if (m.size >= n / 8) return null; m.set(k, w); } else m.set(k, c + w); }      // -0 and NaN keep the other ways
      var keys = Array.from(m.keys()).sort(function (p, q) { return m.get(q) - m.get(p) || p - q; }), at = new Map(); for (var i = 0; i < keys.length; i++) at.set(keys[i], i);
      var idx = new Float64Array(n);
      if (ls) { for (var r = 0, o = 0; r < nm; r++) { idx.fill(at.get(xs[r]), o, o + ls[r] + 1); o += ls[r] + 1; } } else for (var i = 0; i < n; i++) idx[i] = at.get(x[i]);
      var kp = planPage(Float64Array.from(keys));
      return { D: keys.length, est: kp.est + est(idx) + 8, write: function () { var kb = kp.write(), ib = encode(idx), w = new PW(); w.u8(3); w.vi(keys.length); w.vi(kb.length); w.arr(kb); w.vi(ib.length); w.arr(ib); return bytesOf(w); } };
    }
    function planRuns(x, q, bound) {                // kind 6: runs of one repeated value: the run values as a page of their own, then the run lengths minus one. q: the shortest average run tried (4, or 2 late in planPage)
      var n = x.length, vals = [], lens = [];
      var i = 0;
      while (i < n) { var j = i + 1; while (j < n && Object.is(x[j], x[i])) j++; vals.push(x[i]); lens.push(j - i - 1); if (vals.length * q > n) return null; i = j; }
      var lf = Float64Array.from(lens), el = est(lf);
      if (bound !== undefined && el + 8 + bound * 1.5 * vals.length / n >= bound) return null;      // the run lengths, and the run values at 1.5 times the page's cost a value, cost more than the best way so far (training: 2 loses part of sorted FHIR values' gain)
      var vp = planPage(Float64Array.from(vals), 0, vals.length * 4 > n ? -2 : undefined);      // short runs (2 to 4 values on average): the run values planned the light way (no recent values, no dictionary)
      return { runs: vals.length, vals: vals, lens: lf, est: vp.est + el + 8, write: function () { var vb = vp.write(), lb = encode(lf), w = new PW(); w.u8(6); w.vi(vals.length); w.vi(vb.length); w.arr(vb); w.vi(lb.length); w.arr(lb); return bytesOf(w); } };
    }
    function planPage(x, mult, hint) {       // each way gives an estimated size; only the smallest is written. mult: the multiples page of kind 7 (no dictionary: training and held-out sets, no size change)
      if (hint === 5) return plan0(x, mult);      // lookback won the page before: the runs and the dictionary are left out (they seldom win then)
      if (hint === -2) return plan0(x, mult, true);      // the values of short runs: no recent values, no dictionary
      var n = x.length, pr = n >= 64 ? planRuns(x, 4) : null;      // hint 6: runs won the page before (see pack()): runs again whenever the page has them
      if (pr && (pr.runs * RUNQ <= n || hint === 6)) return pr;      // long runs (on average RUNQ or more values): runs win; skip the other ways
      var pd = n >= 64 && !mult ? planDict(x, pr) : null;
      if (pd && n >= 16384 && pd.D * DICTQ <= n) return pr && pr.est < pd.est ? pr : pd;      // large page, few different values (on average DICTQ or more uses each): skip the other ways
      if (!pr && n >= 64 && !mult) pr = planRuns(x, 2);      // short runs (2 to 4 values on average) only for pages that try every way (training: sorted FHIR values 7.8% smaller); first, so their size caps the slower ways below
      if (pr && n >= 16384 && pr.runs * 2 <= n) return pd && pd.est < pr.est ? pd : pr;      // large page whose values come in runs (2 or more on average): skip the slower ways of plan0 (training: no size change; held-out: +22 bytes in 6.6 MB)
      var best = plan0(x, mult, false, pr ? pr.est : Infinity);
      if (n >= 64 && best.est > 16) {
        if (pr && pr.est < best.est) best = pr;
        if (pd && pd.est < best.est) best = pd;
      }
      return best;
    }
    var DICTQ = 32;                        // with n >= 16384: training total 154 bytes smaller and no file larger; held-out sizes unchanged
    var RUNQ = 32;
    var LBP = 8192;                        // lookback prefix                         // runs averaging 32 values or more skip the other ways (training set: no size change)
    function encodePage(x, hint) { return planPage(x, 0, hint).write(); }
    function plan0(x, mult, nolb, cap) {      // cap: a size another way already reaches; the multiples and lookback are only taken (and the lookback pass only made) below it                 // mult: the multiples page of kind 7 (no second level of multiples: training and held-out sets, no size change)
      var n = x.length; var e = 0, f = 0, dv = 0, ints = true;
      for (var i = 0; i < n; i++) { var v = x[i]; if (!Number.isInteger(v) || Math.abs(v) > MAXI || (v === 0 && 1 / v < 0)) { ints = false; break; } }
      var d = new Float64Array(n), pos = [], raw = [];
      var rawPlan = { est: 1 + 8 * n, write: function () { var w = new PW(); w.u8(2); for (var i = 0; i < n; i++) w.f64(x[i]); return bytesOf(w); } };
      if (ints) d.set(x);
      else {
        var ef = alpParams(x); e = ef[0]; f = ef[1]; var last = 0;
        { var em = 0, ed = 0; for (var i = 0; i < n; i++) { if (alpTry(x[i], e, f, 0) === null) em++; if (alpTry(x[i], e, f, 1) === null) ed++; } dv = ed < em ? 1 : 0; }      // division only when it saves exceptions
        for (var i = 0; i < n; i++) { var q = alpTry(x[i], e, f, dv); if (q === null) { pos.push(i); raw.push(x[i]); d[i] = last; } else { d[i] = q; last = q; } }
        if (pos.length * 2 > n) return rawPlan;      // not decimals: raw for now (stage 2 later: byte planes)
      }
      var xc = 9 * pos.length + 8;         // about the bytes of the exceptions and the header
      var capT = (cap === undefined ? Infinity : cap) - xc;
      var L = latc(d, n), mb = 0, rr0 = null, qb = null, tot = L.est;      // ways are compared by estimate; only the winner is encoded
      {                                      // a common multiplier that most values share (Pcodec's IntMult idea): d = q * b + r, q through latents, r on its own
        var bestK = 0;
        if (!mult) for (var k = 1; k <= 15; k++) { var b = F10[k]; var c = 0; for (var i = 0; i < n; i += 16) if (d[i] % b === 0) c++; if (c * 16 >= n * 0.6) bestK = k; else break; }
        if (bestK) { var k = bestK;      // only the best multiplier (training set: no size change; trying one less cost a full pass)
          var b = F10[k], q = new Float64Array(n), rr = new Float64Array(n);
          for (var i = 0; i < n; i++) { var t = Math.floor(d[i] / b); if (t * b > d[i]) t--; q[i] = t; rr[i] = d[i] - t * b; }      // exact floor division
          var Lq = latc(q, n), re = est(rr);
          if (Lq.est + re + 10 < Math.min(tot, capT)) { L = Lq; mb = b; rr0 = rr; qb = q; tot = Lq.est + re + 10; }
        }
      }
      var lb = null;
      {                                      // lookback (Pcodec's Lookback idea, exact matches only): a value seen before is stored as how far back it was last seen; new values go through latents
        var skip = !!mult || !!nolb;                   // none on the multiples page of kind 7 (training: 26 bytes smaller, held-out unchanged; sec packs about 10% faster).
                                             // Large page: the first LBP values first; skip the full pass when they promise too little (training set: 33 bytes smaller, no file larger; held-out unchanged. Threshold 1.05: training sizes the same down to 0.95)
        if (!skip && n >= 2 * LBP) { var m = new Map(), ds = new Float64Array(LBP), nvp = []; var h = 0;
          for (var i = 0; i < LBP; i++) { var j = m.get(d[i]); if (j !== undefined) { ds[i] = i - j; h++; } else nvp.push(d[i]); m.set(d[i], i); }
          skip = h * 8 < LBP || (latc(Float64Array.from(nvp), nvp.length).est + est(ds) + 30) * n / LBP > Math.min(tot, capT) * 1.05; }
        var last = new Map(), dist = new Float64Array(n), nv = []; var hits = 0;
        if (!skip) for (var i = 0; i < n; i++) { var j = last.get(d[i]); if (j !== undefined && i - j <= 65535) { dist[i] = i - j; hits++; } else { dist[i] = 0; nv.push(d[i]); } last.set(d[i], i); }
        if (hits * 8 >= n && nv.length) {
          var Ln = latc(Float64Array.from(nv), nv.length), de = est(dist), sz = Ln.est + de + 30;
          if (sz < Math.min(tot, capT)) { lb = { Ln: Ln, dist: dist, nn: nv.length }; tot = sz; }
        }
      }
      if (tot + xc >= rawPlan.est) return rawPlan;
      return { est: tot + xc, write: function () {
        var w = new PW();
        function hdr(k) { w.u8(k); if (k !== 0 && k !== 1) w.u8(ints ? 0 : 1); if (!ints) { w.u8(e | dv << 7); w.u8(f); } }
        function exc() { w.vi(pos.length); var pq = -1; for (var k = 0; k < pos.length; k++) { w.vi(pos[k] - pq - 1); pq = pos[k]; w.f64(raw[k]); } }
        if (lb) {
          var Lb = encode(lb.Ln.lat), db = encode(lb.dist);
          hdr(5); exc();
          w.vi(lb.nn); w.u8(lb.Ln.mode); w.zi(lb.Ln.base); w.vi(lb.Ln.g); w.zi(lb.Ln.dmin); if (lb.Ln.mode === 2) w.zi(lb.Ln.d1);
          w.vi(Lb.length); w.arr(Lb); w.vi(db.length); w.arr(db);
          return bytesOf(w);
        }
        var rb = mb ? encode(rr0) : null;
        if (mb) {                            // kind 7: the multiples as a page of their own (often runs: smaller and much faster to read than a second bins stream)
          var qq = planPage(qb, 1);
          if (qq.est + 4 < L.est + 8) {
            var qp = qq.write();
            hdr(7); exc();
            w.u8(F10.indexOf(mb)); w.vi(qp.length); w.arr(qp); w.vi(rb.length); w.arr(rb);
            return bytesOf(w);
          }
        }
        var Lb = encode(L.lat);
        hdr(ints ? 0 : 1); w.u8(L.mode); w.zi(L.base); w.vi(L.g); w.zi(L.dmin); if (L.mode === 2) w.zi(L.d1);
        exc();
        w.vi(Lb.length); w.arr(Lb);
        w.u8(mb ? F10.indexOf(mb) : 0); if (mb) { w.vi(rb.length); w.arr(rb); }
        return bytesOf(w);
      } };
    }
    function decodePage(u8, n) {
      var r = new PR(u8), kind = r.u8(), out = new Float64Array(n);
      if (kind === 2) { for (var i = 0; i < n; i++) out[i] = r.f64(); return out; }
      if (kind === 5) {
        var isAlp = r.u8(), e7 = isAlp ? r.u8() : 0, e = e7 & 127, dv = e7 >> 7, f = isAlp ? r.u8() : 0, ne = r.vi(), pos = [], raw = []; var pp = -1;
        for (var k = 0; k < ne; k++) { pp += r.vi() + 1; pos.push(pp); raw.push(r.f64()); }
        var nn = r.vi(), mode = r.u8(), base = r.zi(), g = r.vi(), dmin = r.zi(), d1 = mode === 2 ? r.zi() : 0, ll = r.vi(), lat = decode(u8.subarray(r.p, r.p + ll)); r.p += ll;
        var dl = r.vi(), dist = decode(u8.subarray(r.p, r.p + dl)), nv = expand(mode, base, g, dmin, d1, lat, nn, new Float64Array(nn));
        var k = 0; for (var i = 0; i < n; i++) out[i] = dist[i] ? out[i - dist[i]] : nv[k++];
        if (isAlp) for (var i = 0; i < n; i++) out[i] = scl(out[i], e, f, dv);
        for (var q = 0; q < ne; q++) out[pos[q]] = raw[q];
        return out;
      }
      if (kind === 7) {
        var isAlp = r.u8(), e7 = isAlp ? r.u8() : 0, e = e7 & 127, dv = e7 >> 7, f = isAlp ? r.u8() : 0, ne = r.vi(), pos = [], raw = []; var pp = -1;
        for (var k = 0; k < ne; k++) { pp += r.vi() + 1; pos.push(pp); raw.push(r.f64()); }
        var mb = F10[r.u8()], ql = r.vi(), q = decodePage(u8.subarray(r.p, r.p + ql), n); r.p += ql;
        var rl = r.vi(), rr = decode(u8.subarray(r.p, r.p + rl));
        for (var i = 0; i < n; i++) out[i] = q[i] * mb + rr[i];
        if (isAlp) for (var i = 0; i < n; i++) out[i] = scl(out[i], e, f, dv);
        for (var k = 0; k < ne; k++) out[pos[k]] = raw[k];
        return out;
      }
      if (kind === 6) {
        var R = r.vi(), vl = r.vi(); if (!(R >= 1 && R <= n)) throw new Error('bad runs'); var vals = decodePage(u8.subarray(r.p, r.p + vl), R); r.p += vl;
        var ll = r.vi(), lens = decode(u8.subarray(r.p, r.p + ll)); var o = 0;
        for (var k = 0; k < R; k++) { var v = vals[k], e = o + lens[k] + 1; if (e > n) throw new Error('bad runs'); for (; o < e; o++) out[o] = v; }
        if (o !== n) throw new Error('bad runs'); return out;
      }
      if (kind === 3) {
        var D = r.vi(), kl = r.vi(); if (!(D >= 1 && D <= n)) throw new Error('bad dictionary'); var keys = decodePage(u8.subarray(r.p, r.p + kl), D); r.p += kl;
        var il = r.vi(), idx = decode(u8.subarray(r.p, r.p + il)); for (var i = 0; i < n; i++) out[i] = keys[idx[i]]; return out;
      }
      var e7 = kind === 1 ? r.u8() : 0, e = e7 & 127, dv = e7 >> 7, f = kind === 1 ? r.u8() : 0, mode = r.u8(), base = r.zi(), g = r.vi(), dmin = r.zi(), d1 = mode === 2 ? r.zi() : 0, ne = r.vi(), pos = [], raw = [];
      var pp = -1; for (var k = 0; k < ne; k++) { pp += r.vi() + 1; pos.push(pp); raw.push(r.f64()); }
      var len = r.vi(), lat = decode(u8.subarray(r.p, r.p + len));
      expand(mode, base, g, dmin, d1, lat, n, out);
      r.p += len; var mk = r.u8(), mb = mk ? F10[mk] : 0;
      if (mb) { var rl = r.vi(), rr = decode(u8.subarray(r.p, r.p + rl)); for (var i = 0; i < n; i++) out[i] = out[i] * mb + rr[i]; }
      if (kind === 1) for (var i = 0; i < n; i++) out[i] = scl(out[i], e, f, dv);
      for (var k = 0; k < ne; k++) out[pos[k]] = raw[k];
      return out;
    }
    function expand(mode, base, g, dmin, d1, lat, n, out) {
      if (mode === 0) for (var i = 0; i < n; i++) out[i] = base + g * lat[i];
      else if (mode === 1) { var v = base; out[0] = v; for (var i = 1; i < n; i++) { v += g * lat[i - 1] + dmin; out[i] = v; } }
      else { var v = base, dv = d1; out[0] = v; if (n > 1) { v += dv; out[1] = v; } for (var i = 2; i < n; i++) { dv += g * lat[i - 2] + dmin; v += dv; out[i] = v; } }
      return out;
    }
    var PAGE = 65536;
    function longRuns(a, p, e) { var lim = (e - p) / RUNQ; var r = 1; for (var i = p + 1; i < e; i++) if (!Object.is(a[i], a[i - 1]) && ++r > lim) return false; return true; }      // stops once the runs are too many (other data: after about PAGE / RUNQ values)
    var BIGP = 1 << 21;                    // a runs page may grow past PAGE in whole steps while every step has long runs: one header for long sorted columns (sba action date: 439 -> 342 bytes; training: no file larger). At most 2^21, so the run values and lengths stay within one page
    function pageEnd(a, p) {
      var n = a.length; var e = Math.min(n, p + PAGE);
      if (e - p < PAGE || e === n || !longRuns(a, p, e)) return e;
      while (e < n && e - p < BIGP) { var f = Math.min(n, e + PAGE), m = f - e; if (m < 64 || !longRuns(a, e, f)) break; e = f; }
      return e;
    }

    // ---------------------------------------------------------------- the column container and the WebAssembly helpers
    var V3_MARK = 4194304, V3E_B64 = /*V3E:BEGIN*/''/*V3E:END*/, V3D_B64 = /*V3D:BEGIN*/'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'/*V3D:END*/;
    function inst(b64) { return { x: new WebAssembly.Instance(new WebAssembly.Module(b64bytes(b64)), {}).exports }; }
    var E = null, ES = 0, DW = null, DS = 0;      // instances; state 0 not tried, 1 made, 2 refused
    function wGet(dec) {
      if (dec ? DS : ES) return dec ? DW : E;
      var w = null;
      try { if (typeof WebAssembly === 'object' && (dec ? V3D_B64 : V3E_B64) && !wasmForbidden()) { w = inst(dec ? V3D_B64 : V3E_B64); w.mem = w.x.memory; w.base = (w.x.__heap_base.value + 15) & ~15; } } catch (e) { w = null; }
      if (dec) { DW = w; DS = w ? 1 : 2; } else { E = w; ES = w ? 1 : 2; }
      return w;
    }
    function room(w, bytes) { var need = w.base + bytes, have = w.mem.buffer.byteLength; if (need > 1073741824) return false; if (need > have) { try { w.mem.grow(Math.ceil((need - have) / 65536)); } catch (e) { return false; } idleSoon(); } return true; }
    function trim() { if (E && E.mem.buffer.byteLength > 33554432) { E = null; ES = 0; } if (DW && DW.mem.buffer.byteLength > 33554432) { DW = null; DS = 0; } if (OB && OB.length > 4194304) OB = null; }      // the output buffer pack() keeps between calls too      // a helper that grew past 32 MB is let go when the page is idle (WebAssembly memory never shrinks)
    function encW(w, x, s, t, hint) {      // values s to t of x (a page already copied in by load()) through the WebAssembly packer; null when it cannot (the JavaScript then packs the very same bytes)
      var n = t - s, xP = w.xP + s * 8, oP = w.oP, cap = n * 9 + 1024, sP = (oP + cap + 15) & ~15, scap = Math.min(n, 65536) * 256 + n * 16 + 1048576, r, k;
      for (k = 0; k < 2; k++, scap *= 4) {      // measured working memory: at most about 200 bytes a value plus 150 KB; a second try with 4 times more
        if (!room(w, sP + scap - w.base)) return null;
        r = w.x.v3_enc(xP, n, oP, cap, sP, scap, hint);
        if (r >= 0) return new Uint8Array(w.mem.buffer, oP, r);
      }
      return null;
    }
    function load(w, x) {            // copies a page into the packer's memory; false when it cannot
      var n = x.length; w.xP = w.base; w.oP = (w.xP + n * 8 + 15) & ~15;
      if (!room(w, w.oP + n * 9 + 1024 - w.base)) return false;
      new Float64Array(w.mem.buffer, w.xP, n).set(x); return true;
    }
    function decW(w, src, m, out, at) {      // one page through the WebAssembly reader into out[at ...]; false when it cannot
      var len = src.length, sP = w.base, oP = (sP + len + 32 + 15) & ~15, scP = (oP + m * 8 + 15) & ~15, scap = Math.min(m, 65536) * 40 + len * 4 + 1048576, t;
      for (t = 0; t < 2; t++, scap *= 4) {
        if (!room(w, scP + scap - w.base)) return false;
        new Uint8Array(w.mem.buffer, sP, len).set(src); new Uint8Array(w.mem.buffer, sP + len, 32).fill(0);
        if (w.x.v3_page(sP, len, m, oP, scP, scap) === 0) { out.set(new Float64Array(w.mem.buffer, oP, m), at); return true; }
      }
      return false;
    }
    function vlen(x) { return x < 128 ? 1 : x < 16384 ? 2 : x < 2097152 ? 3 : 4; }
    var OB = null, SUB = 16384, XF = new Float64Array(1), XU = new Uint32Array(XF.buffer);
    function ex2(r) { XF[0] = r; return ((XU[1] >>> 20) & 2047) - 1023; }      // the power of two of r > 0 (little-endian; V3 packs only there)
    // A page of 32,768 to 65,536 values is cut into pages of 16,384 when their value ranges are on average 4 or more powers of two narrower than the whole page's
    // (the pattern changes inside the page). Tuned on the training set only: the one page that gains splits (s-obs.value 37,947 -> 24,434 bytes, 5.0 powers of two),
    // the others stay whole (at most 2.5). Pages of 16,384 pack about as fast as one page of 65,536; pages of 8,192 were up to 3 times slower.
    function splitWorth(a, p, e) {
      var mn = Infinity, mx = -Infinity, q, qe, i, v, m1, m2, rs = [], ns = [], sum = 0, ep, k, d;
      for (q = p; q < e; q = qe) {
        qe = Math.min(e, q + SUB); m1 = Infinity; m2 = -Infinity;
        for (i = q; i < qe; i++) { v = a[i]; if (v < m1) m1 = v; if (v > m2) m2 = v; }      // v3_split in bt3e.c gives the same answer about 5 times faster
        if (!(m1 > -Infinity && m2 < Infinity)) return false;      // NaN or an endless value: no
        rs.push(m2 - m1); ns.push(qe - q); if (m1 < mn) mn = m1; if (m2 > mx) mx = m2;
      }
      if (!(mx > mn)) return false;
      ep = ex2(mx - mn);
      for (k = 0; k < rs.length; k++) { d = rs[k] > 0 ? ep - ex2(rs[k]) : 16; sum += (d < 16 ? d : 16) * ns[k]; }
      return sum >= 4 * (e - p);
    }
    // pack(a, wasm, labels): the column bytes. labels: an array that receives one label per page ("V3:" and the page kind)
    function pack(a, wasm, labels) {
      var n = a.length, w = wasm === false ? null : wGet(false), o = 0, p, e, q, qe, m, k, KN = ['INTS', 'ALP', 'RAW', 'DICT', '', 'LOOKBACK', 'RUNS', 'MULT'];
      function need(x) { var nb; if (o + x > OB.length) { nb = new Uint8Array(Math.max(OB.length * 2, o + x)); nb.set(OB.subarray(0, o)); OB = nb; } }
      function vi(x) { while (x >= 128) { OB[o++] = (x % 128) | 128; x = Math.floor(x / 128); } OB[o++] = x; }
      var hint = -1, np = 0;
      function one(s, t, f, inW) {      // inW: the page is in the packer's memory from value p on; its bytes go straight into the output buffer
        var h = f === 0 && np % 8 ? hint : -1, b = inW ? encW(w, a, s - p, t - p, h) : null;      // a page of 65,536 after one that runs won tries runs first; every 8th page tries every way
        if (!b) b = encodePage(a.subarray(s, t), h);
        if (f === 0) { hint = b[0]; np++; }
        need(b.length + 10); vi(b.length * 4 + f); if (f === 1) vi(t - s); OB.set(b, o); o += b.length;
        if (labels) labels.push('V3:' + KN[b[0]]);
      }
      if (!OB || OB.length < 1024) OB = new Uint8Array(65536);
      need(16); vi(n); vi(V3_MARK);
      for (p = 0; p < n; p = e) {
        e = pageEnd(a, p); m = e - p; k = w ? load(w, a.subarray(p, e)) : false;
        if (m > PAGE) one(p, e, 1, k);
        else if (m >= 2 * SUB && (k ? w.x.v3_split(w.xP, m) === 1 : splitWorth(a, p, e))) for (q = p; q < e; q = qe) { qe = Math.min(e, q + SUB); one(q, qe, 2, k); }
        else one(p, e, 0, k);
      }
      return OB.slice(0, o);
    }
    // open(bytes, p, n): the pages of a column whose mark was read up to p; { at, ms, starts, lens } per page. Throws on damaged data.
    // Each page: vi(bytes * 4 + f), f 0: min(65,536, the rest) values; 1: a long-runs page, vi(values) follows; 2: min(16,384, the rest) values (a page cut in 4)
    function open(u, p, n) {
      var at = [], ms = [], starts = [], lens = [], i = 0, x, m, len, f;
      function vi() { var v = 0, mul = 1, c, k = 0; do { if (p >= u.length || k++ > 7) throw new Error('cut'); c = u[p++]; v += (c & 127) * mul; mul *= 128; } while (c & 128); return v; }
      while (i < n) {
        x = vi(); len = Math.floor(x / 4); f = x % 4;
        if (f === 0) m = Math.min(PAGE, n - i);
        else if (f === 2) m = Math.min(SUB, n - i);
        else if (f === 1) { m = vi(); if (!(m > PAGE && m <= BIGP && m <= n - i && (m % PAGE === 0 || m === n - i))) throw new Error('bad page'); }
        else throw new Error('bad page');
        if (len < 1 || p + len > u.length) throw new Error('cut');
        at.push(i); ms.push(m); starts.push(p); lens.push(len); p += len; i += m;
      }
      if (p !== u.length) throw new Error('extra data');
      return { at: at, ms: ms, starts: starts, lens: lens };
    }
    // page k of an opened column into out (out[at[k]] onward)
    function page(u, P, k, out, wasm) {
      var src = u.subarray(P.starts[k], P.starts[k] + P.lens[k]), m = P.ms[k], at = P.at[k], w = wasm === false ? null : wGet(true);
      if (w && decW(w, src, m, out, at)) return;
      out.set(decodePage(src, m), at);
    }
    (function () {      // compile the reader in the background when this file loads (the packer is compiled on first use)
      try { if (typeof WebAssembly === 'object' && typeof WebAssembly.compile === 'function' && V3D_B64 && !wasmForbidden()) WebAssembly.compile(b64bytes(V3D_B64)).then(function (mo) { if (!DS) { try { DW = { x: new WebAssembly.Instance(mo, {}).exports }; DW.mem = DW.x.memory; DW.base = (DW.x.__heap_base.value + 15) & ~15; DS = 1; } catch (e) { DW = null; } } }, function () {}); } catch (e) { /* the plain code runs */ }
    })();
    return { MARK: V3_MARK, PAGE: PAGE, pack: pack, open: open, page: page, trim: trim, encodePage: encodePage, decodePage: decodePage, pageEnd: pageEnd };
  })();

  return V3;
  })();
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ WebAssembly modules (built from wasm/*.c by wasm/build.sh and wasm/build-core.sh; embedded by wasm/embed.py)
  var WASM = /*WASM:BEGIN*/{"zstd-dec":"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AQACCyAULQACQRB0IBlyIRkLIBQtAAFBCHQgGWohGQsgB0F/ai0AACIGRQ0CIAZnIAhBA3RrQQlqIRggFCEICyAFQQxqIAcgAyAJaxCkgICAACIGQYh/Sw0CIARBBGohAyAOQX1qIRogAkEKaiEbIBBBBGohHCAUQQRqIR0CQAJAIA4gDWtBBE8NACANIQIgDCEHIAshBAwBCyAFKAIMIR4CQAJAIA0gGkkNACANIQIgDCEHIAshBAwBC0EAIBFrQR9xIQYgBSgCFCEfIAUoAhAhCSAFKAIcISAgCyEEIAwhByANIQIDQCAAIAMgCiASdCAGdkECdGoiIS8BADsAACAhLQACISIgIS0AAyEjIAQgAyAXIBV0IAZ2QQJ0aiIhLwEAOwAAICEtAAIhJCAhLQADISUgByADIBkgGHQgBnZBAnRqIiEvAQA7AAAgIS0AAiEmICEtAAMhJyACIAMgHiAJdCAGdkECdGoiIS8BADsAACAhLQACISggIS0AAyEhIAAgI2oiIyADIAogEiAiaiISdCAGdkECdGoiAC8BADsAACAALQACISIgAC0AAyEpIAQgJWoiBCADIBcgFSAkaiIVdCAGdkECdGoiAC8BADsAACAALQACISQgAC0AAyElIAcgJ2oiByADIBkgGCAmaiIYdCAGdkECdGoiAC8BADsAACAALQACISYgAC0AAyEnIAIgIWoiKiADIB4gCSAoaiIAdCAGdkECdGoiAi8BADsAACAFIAAgAi0AAmoiCTYCECASICJqIQACQAJAIBMgG08NACAAIRJBAyEiDAELIABBB3EhEiATIABBA3ZrIhMoAAAhCkEAISILIAItAAMhACAVICRqIQJBAyEhAkACQCAWIBxPDQAgAiEVQQMhJAwBCyACQQdxIRUgFiACQQN2ayIWKAAAIRdBACEkCyAYICZqIQICQAJAIAggHU8NACACIRgMAQsgAkEHcSEYIAggAkEDdmsiCCgAACEZQQAhIQsgKiAAaiECAkACQCAfICBPDQBBAyEmDAELIAUgCUEHcSIANgIQIB8gCUEDdmsiHygAACEeQQAhJiAAIQkLICMgKWohACAEICVqIQQgByAnaiEHAkAgAiAaTw0AICQgInIgIXIgJnJFDQELCyAFIB82AhQLIAUgHjYCDAsgACALSw0BIAQgDEsNAUFsIQYgByANSw0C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QQxqNgIAIABBtNABaiABQbDQAWooAgA2AgAPCyAAQgA3A4jqAQt0AQN/AkAgAEUNACAAQbjVAWooAgAhASAAQbTVAWooAgAhAgJAAkACQAJAIAAoAgAiA0UNACACRQ0CIAEgAyACEYCAgIAAAAwBCyACRQ0CCyABIAAgAhGAgICAAAAMAgsgAxCBgICAAAsgABCBgICAAAtBAAsTAAJAIAANAEEADwsgACgCqNUBC4YCAQJ/QQAhAQJAIAAoAgAiAkUgACgCBEVzDQACQAJAIAJFDQAgACgCCEHA7AUgAhGBgICAAAAhAgwBC0HA7AUQgICAgAAhAgsgAkUNACACQQA2ApzrASACQQA2ApDrASACQQA2AtTrASACQQA2AsTrASACQgA3AqTrASACQQA2ArjpASACQQA2ArzsBSACQgA3A+jrASACQgA3ArzrASACQQA2AqzrASACQgE3ApTrASACQQA2AuzqASACQYGAgMAANgLM6wEgAiAAKQIANwL86gEgAkGE6wFqIABBCGooAgA2AgAgAkEANgK46wEgAkIANwOw6wEgAkEANgLw6gEgAiEBCyABC5kCAQR/AkACQCAARQ0AQUAhASAAKAKQ6wENASAAQYTrAWooAgAhAiAAQYDrAWooAgAhASAAKAKY6wEQqYCAgAAaIABBADYCqOsBIABCADcDmOsBAkAgACgCwOsBIgNFDQACQCABRQ0AIAIgAyABEYCAgIAAAAwBCyADEIGAgIAACyAAQQA2AsDrAQJAIAAoAqzrASIDRQ0AAkACQAJAAkACQCADKAIAIgRFDQAgAUUNAiACIAQgARGAgICAAAAMAQsgAUUNAgsgAiADIAERgICAgAAADAILIAQQgYCAgAALIAMQgYCAgAALIABBADYCrOsBCwJAIAFFDQAgAiAAIAERgICAgAAADAELIAAQgYCAgAALQQAhAQsgAQtnAQF/Qbh/IQMCQEEBQQUgAhsiAiABSw0AIAAgAmpBf2otAAAiA0EDcUECdEGgkICAAGooAgAgAmogA0EEdkEMcUGwkICAAGooAgBqIANBIHEiAkVqIANBwABJIAJBBXZxaiEDCyADC50FAwR/An4BfyOAgICAAEEQayIEJICAgIAAAkACQCABDQBBfyEFIAINAQsCQEEBQQUgAxsiBiACTQ0AAkACQCACRQ0AIANBAUYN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AkAgAUUNACACRQ0AAkACQCACQQdLDQAgACAAKAKs6QEiAzYCuOkBIAAoArDpASEEIAAgATYCsOkBIAAgASAEIANrajYCtOkBIABBrOkBaiEADAELAkAgASgAAEG3yMLhfkYNACAAIAAoAqzpASIDNgK46QEgACgCsOkBIQQgACABNgKw6QEgACABIAQgA2tqNgK06QEgAEGs6QFqIQAMAQsgACABKAAENgKg6wFBYiEDIABBEGogASACELeAgIAAIgRBiH9LDQEgAEKBgICAEDcDiOoBIAAgACgCrOkBIgM2ArjpASAAKAKw6QEhBSAAIAEgBGoiBDYCsOkBIAAgBCAFIANrajYCtOkBIABBrOkBaiEACyAAIAEgAmo2AgBBACEDCyADC9QBAQF/AkAgAEHA6QFqIAEgAiAAKALs6gEQroCAgAAiAUGIf00NACABDwtBuH8hAwJAIAENAAJAIAAoArDrAUEBRw0AIAAoAqzrAUUNACAAELaAgIAACwJAIABB3OkBaigCACIBRQ0AQWAhAyAAKAKg6wEgAUcNAQsCQAJAIABB4OkBaigCAEUNACAAIAAoAvDqASIBRTYC9OoBIAENASAAQZDqAWpCABCWgICAABoMAQsgAEEANgL06gELIAAgACkD8OkBIAKtfDcD8OkBQQAhAwsgAwtOAAJAAkACQCAAKAKo6wFBAWoOAwIAAQALIAAoApjrARCpgICAABogAEEANgKo6wEgAEIANwOY6wFBAA8LIABBADYCqOsBCyAAKAKc6wELcgECfyOAgICAAEEQayIEJICAgIAAIARBCGpBADYCACAEQgA3AwACQAJAIAQQq4CAgAAiBQ0AQUAhAwwBCyAFIAAgASACIANBAEEAIAUQtICAgAAQsICAgAAhAyAFEKyAgIAAGgsgBEEQaiSAgICAACADC98BAQd/I4CAgIAAQRBrIgEkgICAgAACQCAAKAKc6wFFDQAgACgCrOsBIQIgASAAQdzpAWooAgAiAzYCDCACKAIEQX9qIgQgAUEMakEEQgAQlICAgACncSEFAkADQCACKAIAIAUiBkECdGooAgAQqoCAgAAiByADRg0BIAYgBHFBAWohBSAHDQALCyACKAIAIAZBAnRqKAIAIgVFDQAgACgCmOsBEKmAgIAAGiAAQQA2ApjrASAAQX82AqjrASAAIAU2Apzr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NgKMAgJAIAIgByAXa00NACACIAcgFmtLDQoCQCAVIAQgF2siBGoiECALaiAVSw0AIAcgECAL/AoAAAwCCyAHIBBBACAEa/wKAAAgBCALaiELIAcgBGshByAXIQQLAkAgAkEQSQ0AIAQpAAAhLCAHQQhqIARBCGopAAA3AAAgByAsNwAAIAtBEUgNASAHIAtqIQsgBEEgaiECIAdBEGohBANAIAJBcGoiBykAACEsIARBCGogB0EIaikAADcAACAEICw3AAAgAikAACEsIARBGGogAkEIaikAADcAACAEICw3ABAgAkEgaiECIARBIGoiBCALSQ0ADAILCwJAAkAgAkEHSw0AIAcgBC0AADoAACAHIAQtAAE6AAEgByAELQACOgACIAcgBC0AAzoAAyAHIAQgAkECdCICQYChgIAAaigCAGoiBCgAADYABCAEIAJBoKGAgABqKAIAayEEDAELIAcgBCkAADcAAAsgC0EJSQ0AIAcgC2ohDwJAIAdBCGoiAiAEQQhqIhBrQQ9KDQADQCACIBApAAA3AAAgEEEIaiEQIAJBCGoiAiAPSQ0ADAILCyAQKQAAISwgAkEIaiAQQQhqKQAANwAAIAIgLDcAACALQRlIDQAgBEEoaiECIAdBGGohBANAIAJBcGoiBykAACEsIARBCGogB0EIaikAADcAACAEICw3AAAgAikAACEsIARBGGogAkEIaikAADcAACAEICw3ABAgAkEgaiECIARBIGoiBCAPSQ0ACwsCQCAJQYh/TQ0AIAkhCAwJCyAKIAw2AgggCiASNgIEIAogAzYCACAFIAlqIQUgAyAZaiEEICAhFAwDCyALQWBqIQcCQAJAIAsgFEsNACAFIAooAgQiECAEaiIJaiAHSw0AIBMgBWsgCUEgak8NAQsgBkHIAGpBCGogCkEIaigCADYCACAGIAopAgA3A0ggBSATIAcgBkHIAGogBkGMAmogFCAXIBYgFRDFgICAACEJDAILIAUgBGohByAKKAIIIQogAikAACEsIAVBCGogAkEIaikAADcAACAFICw3AAACQCAEQRFJDQAgAikAECEsIAVBGGogAkEYaikAADcAACAFICw3ABAgBEFwakERSA0AIAJBMGohAiAFQSBqIQQDQCACQXBqIg8pAAAhLCAEQQhqIA9BCGopAAA3AAAgBCAsNwAAIAIpAAAhLCAEQRhqIAJBCGopAAA3AAAgBCAsNwAQIAJBIGohAiAEQSBqIgQgB0kNAAsLIAcgCmshBCAGIAs2AowCAkAgCiAHIBdrTQ0AIAogByAWa0sNCAJAIBUgBCAXayIEaiICIBBqIBVLDQAgByACIBD8CgAADAMLIAcgAkEAIARr/AoAACAEIBBqIRAgByAEayEHIBchBAsCQCAKQRBJDQAgBCkAACEsIAdBCGogBEEIaikAADcAACAHICw3AAAgEEERSA0CIAcgEGohCyAEQSBqIQIgB0EQaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIAtJDQAMAwsLAkACQCAKQQdLDQAgByAELQAAOgAAIAcgBC0AAToAASAHIAQtAAI6AAIgByAELQADOgADIAcgBCAKQQJ0IgJBgKGAgABqKAIAaiIEKAAANgAEIAQgAkGgoYCAAGooAgBrIQQMAQsgByAEKQAANwAACyAQQQlJDQEgByAQaiEKAkAgB0EIaiICIARBCGoiC2tBD0oNAANAIAIgCykAADcAACALQQhqIQsgAkEIaiICIApJDQAMAwsLIAspAAAhLCACQQhqIAtBCGopAAA3AAAgAiAsNwAAIBBBGUgNASAEQShqIQIgB0EYaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIApJDQAMAgsLAkACQCAGKAKMAiIKIAZBoAFqIBFBB3FBDGxqIgIoAgAiB2oiECAUSw0AIAUgAigCBCILIAdqIglqIB9LDQAgEyAFayAJQSBqTw0BCyAGQdgAakEIaiACQQhqKAIANgIAIAYgAikCADcDWCAFIBMgBkHYAGogBkGMAmogFCAXIBYgFRDEgICAACEJDAELIAUgB2ohBCACKAIIIQIgCikAACEsIAVBCGogCkEIaikAADcAACAFICw3AAACQCAHQRFJDQAgCikAECEsIAVBGGogCkEYaikAADcAACAFICw3ABAgB0FwakERSA0AIApBMGohCiAFQSBqIQcDQCAKQXBqIg8pAAAhLCAHQQhqIA9BCGopAAA3AAAgByAsNwAAIAopAAAhLCAHQRhqIApBCGopAAA3AAAgByAsNwAQIApBIGohCiAHQSBqIgcgBEkNAAsLIAQgAmshByAGIBA2AowCAkAgAiAEIBdrTQ0AIAIgBCAWa0sNBwJAIBUgByAXayIHaiIKIAtqIBVLDQAgBCAKIAv8CgAADAILIAQgCkEAIAdr/AoAACAHIAtqIQsgBCAHayEEIBchBwsCQCACQRBJDQAgBykAACEsIARBCGogB0EIaikAADcAACAEICw3AAAgC0ERSA0BIAQgC2ohCyAHQSBqIQIgBEEQaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIAtJDQAMAgsLAkACQCACQQdLDQAgBCAHLQAAOgAAIAQgBy0AAToAASAEIActAAI6AAIgBCAHLQADOgADIAQgByACQQJ0IgJBgKGAgABqKAIAaiIHKAAANgAEIAcgAkGgoYCAAGooAgBrIQcMAQsgBCAHKQAANwAACyALQQlJDQAgBCALaiEQAkAgBEEIaiICIAdBCGoiCmtBD0oNAANAIAIgCikAADcAACAKQQhqIQogAkEIaiICIBBJDQAMAgsLIAopAAAhLCACQQhqIApBCGopAAA3AAAgAiAsNwAAIAtBGUgNACAHQShqIQIgBEEYaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIBBJDQALCwJAIAlBiH9NDQAgCSEIDAYLIAZBoAFqIBFBB3FBDGxqIgQgDDYCCCAEIBI2AgQgBCADNgIAIAUgCWohBSADIBlqIQQLIAQgEmohGSARQQFqIhEgDUcNAAsgDSERCyAGKAJwIAYoAnRHDQIgBigCbEEgRw0CAkAgESAYayIDIA1ODQAgAEG47AFqIRogAEGY7AFqIQ8gAEGI7AVqIRAgAEGI7AFqIQkgE0FgaiEKA0AgBkGgAWogA0EHcUEMbGohBAJAAkACQCAAKAKE7AFBAkcNAAJAIAYoAowCIgsgBCgCACICaiISIAAoAoDsASIHTQ0AAkAgByALRg0AIAcgC2siByATIAVrSw0IIAUgCyAHEMOAgIAAIAQgAiAHayICNgIAIAUgB2ohBQsgAEEANgKE7AEgBCgCCCEHIAYgCTYCjAICQAJAAkAgAkGAgARKDQAgBSAEKAIEIgsgAmoiEWogCksNACATIAVrIBFBIGpPDQELIAZBCGpBCGogBEEIaigCADYCACAGIAQpAgA3AwggBSATIAZBCGogBkGMAmogECAXIBYgFRDEgICAACERDAELIAUgAmohBCAJIAJqIRIgCSkAACEsIAVBCGogCUEIaikAADcAACAFICw3AAACQCACQRFJDQAgDykAACEsIAVBGGogD0EIaikAADcAACAFICw3ABAgAkFwakERSA0AIAVBIGohAiAaIQwDQCAMQXBqIhkpAAAhLCACQQhqIBlBCGopAAA3AAAgAiAsNwAAIAwpAAAhLCACQRhqIAxBCGopAAA3AAAgAiAsNwAQIAxBIGohDCACQSBqIgIgBEkNAAsLIAQgB2shAiAGIBI2AowCAkAgByAEIBdrTQ0AIAcgBCAWa0sNCgJAIBUgAiAXayICaiISIAtqIBVLDQAgBCASIAv8CgAADAILIAQgEkEAIAJr/AoAACACIAtqIQsgBCACayEEIBchAgsCQCAHQRBJDQAgAikAACEsIARBCGogAkEIaikAADcAACAEICw3AAAgC0ERSA0BIAQgC2ohCyACQSBqIQIgBEEQaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIAtJDQAMAgsLAkACQCAHQQdLDQAgBCACLQAAOgAAIAQgAi0AAToAASAEIAItAAI6AAIgBCACLQADOgADIAQgAiAHQQJ0IgdBgKGAgABqKAIAaiICKAAANgAEIAIgB0GgoYCAAGooAgBrIQIMAQsgBCACKQAANwAACyALQQlJDQAgBCALaiEMAkAgBEEIaiIHIAJBCGoiEmtBD0oNAANAIAcgEikAADcAACASQQhqIRIgB0EIaiIHIAxJDQAMAgsLIBIpAAAhLCAHQQhqIBJBCGopAAA3AAAgByAsNwAAIAtBGUgNACACQShqIQIgBEEYaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIAxJDQALCwJAIBFBiX9JDQAgESEIDAkLIAUgEWohBSAQIRQMAwsgEkFgaiEHAkACQCASIBRLDQAgBSAEKAIEIgwgAmoiEWogB0sNACATIAVrIBFBIGpPDQELIAZBGGpBCGogBEEIaigCADYCACAGIAQpAgA3AxggBSATIAcgBkEYaiAGQYwCaiAUIBcgFiAVEMWAgIAAIREMAgsgBSACaiEHIAQoAgghBCALKQAAISwgBUEIaiALQQhqKQAANwAAIAUgLDcAAAJAIAJBEUkNACALKQAQISwgBUEYaiALQRhqKQAANwAAIAUgLDcAECACQXBqQRFIDQAgC0EwaiELIAVBIGohAgNAIAtBcGoiGSkAACEsIAJBCGogGUEIaikAADcAACACICw3AAAgCykAACEsIAJBGGogC0EIaikAADcAACACICw3ABAgC0EgaiELIAJBIGoiAiAHSQ0ACwsgByAEayECIAYgEjYCjAICQCAEIAcgF2tNDQAgBCAHIBZrSw0IAkAgFSACIBdrIgJqIgsgDGogFUsNACAHIAsgDPwKAAAMAwsgByALQQAgAmv8CgAAIAIgDGohDCAHIAJrIQcgFyECCwJAIARBEEkNACACKQAAISwgB0EIaiACQQhqKQAANwAAIAcgLDcAACAMQRFIDQIgByAMaiELIAJBIGohAiAHQRBqIQQDQCACQXBqIgcpAAAhLCAEQQhqIAdBCGopAAA3AAAgBCAsNwAAIAIpAAAhLCAEQRhqIAJBCGopAAA3AAAgBCAsNwAQIAJBIGohAiAEQSBqIgQgC0kNAAwDCwsCQAJAIARBB0sNACAHIAItAAA6AAAgByACLQABOgABIAcgAi0AAjoAAiAHIAItAAM6AAMgByACIARBAnQiBEGAoYCAAGooAgBqIgIoAAA2AAQgAiAEQaChgIAAaigCAGshAgwBCyAHIAIpAAA3AAALIAxBCUkNASAHIAxqIRICQCAHQQhqIgQgAkEIaiILa0EPSg0AA0AgBCALKQAANwAAIAtBCGohCyAEQQhqIgQgEkkNAAwDCwsgCykAACEsIARBCGogC0EIaikAADcAACAEICw3AAAgDEEZSA0BIAJBKGohAiAHQRhqIQQDQCACQXBqIgcpAAAhLCAEQQhqIAdBCGopAAA3AAAgBCAsNwAAIAIpAAAhLCAEQRhqIAJBCGopAAA3AAAgBCAsNwAQIAJBIGohAiAEQSBqIgQgEkkNAAwCCwsCQAJAIAYoAowCIhIgBCgCACICaiIMIBRLDQAgBSAEKAIEIgsgAmoiEWogCksNACATIAVrIBFBIGpPDQELIAZBKGpBCGogBEEIaigCADYCACAGIAQpAgA3AyggBSATIAZBKGogBkGMAmogFCAXIBYgFRDEgICAACERDAELIAUgAmohByAEKAIIIQQgEikAACEsIAVBCGogEkEIaikAADcAACAFICw3AAACQCACQRFJDQAgEikAECEsIAVBGGogEkEYaikAADcAACAFICw3ABAgAkFwakERSA0AIBJBMGohEiAFQSBqIQIDQCASQXBqIhkpAAAhLCACQQhqIBlBCGopAAA3AAAgAiAsNwAAIBIpAAAhLCACQRhqIBJBCGopAAA3AAAgAiAsNwAQIBJBIGohEiACQSBqIgIgB0kNAAsLIAcgBGshAiAGIAw2AowCAkAgBCAHIBdrTQ0AIAQgByAWa0sNBwJAIBUgAiAXayICaiISIAtqIBVLDQAgByASIAv8CgAADAILIAcgEkEAIAJr/AoAACACIAtqIQsgByACayEHIBchAgsCQCAEQRBJDQAgAikAACEsIAdBCGogAkEIaikAADcAACAHICw3AAAgC0ERSA0BIAcgC2ohCyACQSBqIQIgB0EQaiEEA0AgAkFwaiIHKQAAISwgBEEIaiAHQQhqKQAANwAAIAQgLDcAACACKQAAISwgBEEYaiACQQhqKQAANwAAIAQgLDcAECACQSBqIQIgBEEgaiIEIAtJDQAMAgsLAkACQCAEQQdLDQAgByACLQAAOgAAIAcgAi0AAToAASAHIAItAAI6AAIgByACLQADOgADIAcgAiAEQQJ0IgRBgKGAgABqKAIAaiICKAAANgAEIAIgBEGgoYCAAGooAgBrIQIMAQsgByACKQAANwAACyALQQlJDQAgByALaiEMAkAgB0EIaiIEIAJBCGoiEmtBD0oNAANAIAQgEikAADcAACASQQhqIRIgBEEIaiIEIAxJDQAMAgsLIBIpAAAhLCAEQQhqIBJBCGopAAA3AAAgBCAsNwAAIAtBGUgNACACQShqIQIgB0EYaiEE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KAKA7AEiAk0NASAFQQFIDQYMAgsgBygCbCIaIARqIhAgACgCgOwBIgJLDQELIBBBYGohAiAHIAQ2AnAgByADNgJ0IAcgCDYCeAJAAkACQCAQIApLDQAgCyAEIANqIhFqIAJLDQAgCSALayARQSBqTw0BCyAHQShqQQhqIAdB8ABqQQhqKAIANgIAIAcgBykDcDcDKCALIAkgAiAHQShqIAdB7ABqIAogDiANIAwQxYCAgAAhEQwBCyALIARqIQIgGikAACEbIAtBCGogGkEIaikAADcAACALIBs3AAACQCAEQRFJDQAgGikAECEbIAtBGGogGkEYaikAADcAACALIBs3ABAgBEFwakERSA0AIBpBMGohGiALQSBqIQQDQCAaQXBqIhIpAAAhGyAEQQhqIBJBCGopAAA3AAAgBCAbNwAAIBopAAAhGyAEQRhqIBpBCGopAAA3AAAgBCAbNwAQIBpBIGohGiAEQSBqIgQgAkkNAAsLIAIgCGshBCAHIBA2AmwCQCAIIAIgDmtNDQAgCCACIA1rSw0GAkAgDCAEIA5rIgRqIhAgA2ogDEsNACACIBAgA/wKAAAMAgsgAiAQQQAgBGv8CgAAIAcgBCADaiIDNgJ0IAIgBGshAiAOIQQLAkAgCEEQSQ0AIAQpAAAhGyACQQhqIARBCGopAAA3AAAgAiAbNwAAIANBEUgNASACIANqIQggBEEgaiEEIAJBEGohAgNAIARBcGoiAykAACEbIAJBCGogA0EIaikAADcAACACIBs3AAAgBCkAACEbIAJBGGogBEEIaikAADcAACACIBs3ABAgBEEgaiEEIAJBIGoiAiAISQ0ADAILCwJAAkAgCEEHSw0AIAIgBC0AADoAACACIAQtAAE6AAEgAiAELQACOgACIAIgBC0AAzoAAyACIAQgCEECdCIDQYChgIAAaigCAGoiBCgAADYABCAEIANBoKGAgABqKAIAayEEIAcoAnQhAwwBCyACIAQpAAA3AAALIANBCUkNACACIANqIRoCQCACQQhqIgggBEEIaiIQa0EPSg0AA0AgCCAQKQAANwAAIBBBCGohECAIQQhqIgggGkkNAAwCCwsgECkAACEbIAhBCGogEEEIaikAADcAACAIIBs3AAAgA0EZSA0AIARBKGohBCACQRhqIQIDQCAEQXBqIgMpAAAhGyACQQhqIANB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aiAIQQhqKQAANwAAIAMgGzcAACAFQRlIDQAgBEEoaiEEIAJBGGohAgNAIARBcGoiAykAACEbIAJBCGogA0EIaikAADcAACACIBs3AAAgBCkAACEbIAJBGGogBEEIaikAADcAACACIBs3ABAgBEEgaiEEIAJBIGoiAiAQSQ0ACwsgEUGIf0sNBCALIBFqIQsgGkF/aiIaDQALCyAHKAI8IAcoAkBHDQFBbCERIAcoAjhBIEcNAiAAQazQAWohBEEAIQIDQCAEIAJqIAdBNGogAmpBLGooAgA2AgAgAkEEaiICQQxHDQALIAcoAmwhCAsCQAJAIAAoAoTsAUECRg0AIAshAgwBC0G6fyERIAogCGsiBCAJIAtrSw0CQQAhAgJAIAtFDQAgCyAIIAT8CgAAIAsgBGohAgsgAEEANgKE7AEgAEGI7AVqIQogAEGI7AFqIQgLQbp/IREgCiAIayIEIAkgAmtLDQECQAJAIAINAEEAIQIMAQsgAiAIIAT8CgAAIAIgBGohAgsgAiABayERDAELQWwhEQsgB0GAAWokgICAgAAgEQutGQIWfwF+I4CAgIAAQeAAayIHJICAgIAAAkACQCAAKAKE7AENACABIAJBACACQQBKG2ohCAwBCyAAKAL86wEhCAsgByAAKAL46gEiAjYCTCACIAAoAojrAWohCQJAAkACQCAFDQAgASEKDAELIAAoArjpASELIAAoArTpASEMIAAoArDpASENIABBATYCjOoBQazQASECA0AgB0EUaiACakGAsH5qIAAgAmooAgA2AgAgAkEEaiICQbjQAUcNAAtBbCEOIARFDQEgByADNgIgIAcgA0EEajYCJAJAAkAgBEEESQ0AIAcgAyAEakF8aiICNgIcIAcgAigAACICNgIUIAJBgICACEkNAyAHQQggAkEYdmdBH3NrNgIYIARBiH9NDQEMAwsgByADNgIcIAcgAy0AACICNgIUAkACQAJAIARBfmoOAgEAAgsgAy0AAkEQdCACciECCyAHIAMtAAFBCHQgAmo2AhQLIAMgBGpBf2otAAAiAkUNAiAHIAJnIARBA3RrQQlqNgIYCyAHQRRqQRRqIAdBFGogACgCABDAgICAACAHQTBqIAdBFGogACgCCBDAgICAACAHQThqIAdBFGogACgCBBDAgICAACAIQWBqIQ8gB0EUakEsaiEQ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6QEgACgCsOkBIQMgACABNgKw6QEgACABIAMgAmtqNgK06QELC7kFAgJ/AX4gACADaiEFAkACQCADQQdKDQAgA0EBSA0BA0AgACACLQAAOgAAIAJBAWohAiAAQQFqIgAgBUkNAAwCCwsCQCAEQQFHDQACQAJAIAAgAmsiBkEHSw0AIAAgAi0AADoAACAAIAItAAE6AAEgACACLQACOgACIAAgAi0AAzoAAyAAIAIgBkECdCIGQYChgIAAaigCAGoiAigAADYABCACIAZBoKGAgABqKAIAayECDAELIAAgAikAADcAAAsgA0F4aiEDIABBCGohACACQQhqIQILAkAgBSABSw0AIAAgA2ohBQJAIARBAUcNACAAIAJrQQ9KDQADQCAAIAIpAAA3AAAgAkEIaiECIABBCGoiACAFSQ0ADAMLCyACKQAAIQcgAEEIaiACQQhqKQAANwAAIAAgBzcAACADQRFJDQEgAkEgaiEBIABBEGohAgNAIAFBcGoiACkAACEHIAJBCGogAEEIaikAADcAACACIAc3AAAgASkAACEHIAJBGGogAUEIaikAADcAACACIAc3ABAgAUEgaiEBIAJBIGoiAiAFSQ0ADAILCwJAAkAgACABTQ0AIAAhAQwBCyABIABrIQYCQAJAIARBAUcNACAAIAJrQQ9KDQAgAiEDA0AgACADKQAANwAAIANBCGohAyAAQQhqIgAgAUkNAAwCCwsgAikAACEHIABBCGogAkEIaikAADcAACAAIAc3AAAgBkERSA0AIAJBIGohAyAAQRBqIQADQCADQXBqIgQpAAAhByAAQQhqIARBCGopAAA3AAAgACAHNwAAIAMpAAAhByAAQRhqIANBCGopAAA3AAAgACAHNwAQIANBIGohAyAAQSBqIgAgAUkNAAsLIAIgBmohAgsgASAFTw0AA0AgASACLQAAOgAAIAJBAWohAiABQQFqIgEgBUkNAAsLCwvIGQEAQYAIC8AZAAAAAAEAAAADAAAABwAAAA8AAAAfAAAAPwAAAH8AAAD/AAAA/wEAAP8DAAD/BwAA/w8AAP8fAAD/PwAA/38AAP//AAD//wEA//8DAP//BwD//w8A//8fAP//PwD//38A////AP///wH///8D////B////w////8f////P////38AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAACWAAAA2AAAAH0BAAB3AAAAqgAAAM0AAAACAgAAcAAAALEAAADHAAAAGwIAAG4AAADFAAAAwgAAAIQCAABrAAAA3QAAAMAAAADfAgAAawAAAAABAAC9AAAAcQMAAGoAAABnAQAAvAAAAI8EAABtAAAARgIAALsAAAAiBgAAcgAAALACAAC7AAAAsAYAAHoAAAA5AwAAugAAAK0HAACIAAAA0AMAALkAAABTCAAAlgAAAJwEAAC6AAAAFggAAK8AAABhBQAAuQAAAMMGAADKAAAAhAUAALkAAACfBgAAygAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAEAAAAFAAAADQAAAB0AAAA9AAAAfQAAAP0AAAD9AQAA/QMAAP0HAAD9DwAA/R8AAP0/AAD9fwAA/f8AAP3/AQD9/wMA/f8HAP3/DwD9/x8A/f8/AP3/fwD9//8A/f//Af3//wP9//8H/f//D/3//x/9//8//f//fwABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fAwAAAAQAAAAFAAAABgAAAAcAAAAIAAAACQAAAAoAAAALAAAADAAAAA0AAAAOAAAADwAAABAAAAARAAAAEgAAABMAAAAUAAAAFQAAABYAAAAXAAAAGAAAABkAAAAaAAAAGwAAABwAAAAdAAAAHgAAAB8AAAAgAAAAIQAAACIAAAAjAAAAJQAAACcAAAApAAAAKwAAAC8AAAAzAAAAOwAAAEMAAABTAAAAYwAAAIMAAAADAQAAAwIAAAMEAAADCAAAAxAAAAMgAAADQAAAA4AAAAMAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEBAQECAgMDBAQFBwgJCgsMDQ4PEAAAAAAAAAAAAAAAAAAAAAEAAAACAAAAAwAAAAQAAAAFAAAABgAAAAcAAAAIAAAACQAAAAoAAAALAAAADAAAAA0AAAAOAAAADwAAABAAAAASAAAAFAAAABYAAAAYAAAAHAAAACAAAAAoAAAAMAAAAEAAAACAAAAAAAEAAAACAAAABAAAAAgAAAAQAAAAIAAAAEAAAACAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAEBAQECAgMDBAYHCAkKCwwNDg8QAQAAAAQAAAAIAAAAAAAAAAEAAAACAAAABAAAAAAAAAACAAAABAAAAAgAAAAAAAAAAQAAAAIAAAADAAAABAAAAAUAAAAGAAAABwAAAAgAAAAJAAAACgAAAAsAAAAMAAAADQAAAA4AAAAPAAAAEAAAABIAAAAUAAAAFgAAABgAAAAcAAAAIAAAACgAAAAwAAAAQAAAAIAAAAAAAQAAAAIAAAAEAAAACAAAABAAAAAgAAAAQAAAAIAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAQEBAQICAwMEBgcICQoLDA0ODxAAAAAAAAAAAAAAAAABAAEBBgAAAAAAAAQAAAAAEAAABAAAAAAgAAAFAQAAAAAAAAUDAAAAAAAABQQAAAAAAAAFBgAAAAAAAAUHAAAAAAAABQkAAAAAAAAFCgAAAAAAAAUMAAAAAAAABg4AAAAAAAEFEAAAAAAAAQUUAAAAAAABBRYAAAAAAAIFHAAAAAAAAwUgAAAAAAAEBTAAAAAgAAYFQAAAAAAABwWAAAAAAAAIBgABAAAAAAoGAAQAAAAADAYAEAAAIAAABAAAAAAAAAAEAQAAAAAAAAUCAAAAIAAABQQAAAAAAAAFBQAAACAAAAUHAAAAAAAABQgAAAAgAAAFCgAAAAAAAAULAAAAAAAABg0AAAAgAAEFEAAAAAAAAQUSAAAAIAABBRYAAAAAAAIFGAAAACAAAwUgAAAAAAADBSgAAAAAAAYEQAAAABAABgRAAAAAIAAHBYAAAAAAAAkGAAIAAAAACwYACAAAMAAABAAAAAAQAAAEAQAAACAAAAUCAAAAIAAABQMAAAAgAAAFBQAAACAAAAUGAAAAIAAABQgAAAAgAAAFCQAAACAAAAULAAAAIAAABQwAAAAAAAAGDwAAACAAAQUSAAAAIAABBRQAAAAgAAIFGAAAACAAAgUcAAAAIAADBSgAAAAgAAQFMAAAAAAAEAYAAAEAAAAPBgCAAAAAAA4GAEAAAAAADQYAIAAAAAAAAAAAAAAAAAAAAQAAAAEAAAAFAAAADQAAAB0AAAA9AAAAfQAAAP0AAAD9AQAA/QMAAP0HAAD9DwAA/R8AAP0/AAD9fwAA/f8AAP3/AQD9/wMA/f8HAP3/DwD9/x8A/f8/AP3/fwD9//8A/f//Af3//wP9//8H/f//D/3//x/9//8//f//fwABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fAQABAQUAAAAAAAAFAAAAAAAABgQ9AAAAAAAJBf0BAAAAAA8F/X8AAAAAFQX9/x8AAAADBQUAAAAAAAcEfQAAAAAADAX9DwAAAAASBf3/AwAAABcF/f9/AAAABQUdAAAAAAAIBP0AAAAAAA4F/T8AAAAAFAX9/w8AAAACBQEAAAAQAAcEfQAAAAAACwX9BwAAAAARBf3/AQAAABYF/f8/AAAABAUNAAAAEAAIBP0AAAAAAA0F/R8AAAAAEwX9/wcAAAABBQEAAAAQAAYEPQAAAAAACgX9AwAAAAAQBf3/AAAAABwF/f//DwAAGwX9//8HAAAaBf3//wMAABkF/f//AQAAGAX9//8AAAAAAAAAAAADAAAABAAAAAUAAAAGAAAABwAAAAgAAAAJAAAACgAAAAsAAAAMAAAADQAAAA4AAAAPAAAAEAAAABEAAAASAAAAEwAAABQAAAAVAAAAFgAAABcAAAAYAAAAGQAAABoAAAAbAAAAHAAAAB0AAAAeAAAAHwAAACAAAAAhAAAAIgAAACMAAAAlAAAAJwAAACkAAAArAAAALwAAADMAAAA7AAAAQwAAAFMAAABjAAAAgwAAAAMBAAADAgAAAwQAAAMIAAADEAAAAyAAAANAAAADgAAAAwABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQEBAQICAwMEBAUHCAkKCwwNDg8QAAAAAAAAAAAAAAABAAEBBgAAAAAAAAYDAAAAAAAABAQAAAAgAAAFBQAAAAAAAAUGAAAAAAAABQgAAAAAAAAFCQAAAAAAAAULAAAAAAAABg0AAAAAAAAGEAAAAAAAAAYTAAAAAAAABhYAAAAAAAAGGQAAAAAAAAYcAAAAAAAABh8AAAAAAAAGIgAAAAAAAQYlAAAAAAABBikAAAAAAAIGLwAAAAAAAwY7AAAAAAAEBlMAAAAAAAcGgwAAAAAACQYDAgAAEAAABAQAAAAAAAAEBQAAACAAAAUGAAAAAAAABQcAAAAgAAAFCQAAAAAAAAUKAAAAAAAABgwAAAAAAAAGDwAAAAAAAAYSAAAAAAAABhUAAAAAAAAGGAAAAAAAAAYbAAAAAAAABh4AAAAAAAAGIQAAAAAAAQYjAAAAAAABBicAAAAAAAIGKwAAAAAAAwYzAAAAAAAEBkMAAAAAAAUGYwAAAAAACAYDAQAAIAAABAQAAAAwAAAEBAAAABAAAAQFAAAAIAAABQcAAAAgAAAFCAAAACAAAAUKAAAAIAAABQsAAAAAAAAGDgAAAAAAAAYRAAAAAAAABhQAAAAAAAAGFwAAAAAAAAYaAAAAAAAABh0AAAAAAAAGIAAAAAAAEAYDAAEAAAAPBgOAAAAAAA4GA0AAAAAADQYDIAAAAAAMBgMQAAAAAAsGAwgAAAAACgYDBAAAAAAAAAAAAAAAAAAAAQAAAAMAAAAHAAAADwAAAB8AAAA/AAAAfwAAAP8AAAD/AQAA/wMAAP8HAAD/DwAA/x8AAP8/AAD/fwAA//8AAP//AQD//wMA//8HAP//DwD//x8A//8/AP//fwD///8A////Af///wP///8H////D////x////8/////fwAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAIAAAABAAAABAAAAAQAAAAEAAAABAAAAAgAAAAIAAAACAAAAAcAAAAIAAAACQAAAAoAAAALAAAA"}/*WASM:END*/;
  var SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
  function hasSimd() { try { return WebAssembly.validate(SIMD_PROBE); } catch (e) { return false; } }
  var S = { core: null, zdec: null, zfull: null, ready: null, wready: null };   // loaded instances
  /* The big modules are stored deflated (4-byte size, then raw DEFLATE, then base64): a long base64 text in a script costs Firefox far more to read
     than its size suggests, and the file is less than half as big. A module stored as plain wasm (it starts with  asm) is used as it is. */
  var inflateRaw = (function () {
    var LB = new Uint16Array([3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258]), LE = new Uint8Array([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0]);
    var DB = new Uint16Array([1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577]), DE = new Uint8Array([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13]);
    var CLO = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
    // table: entry = (symbol << 4) | length, indexed by the next `bits` input bits (LSB first, codes bit-reversed)
    function build(lens, n, bits) { var cnt = new Uint16Array(16), next = new Uint16Array(16), i, code = 0, t = new Uint32Array(1 << bits);
      for (i = 0; i < n; i++) cnt[lens[i]]++; cnt[0] = 0; for (i = 1; i < 16; i++) { code = (code + cnt[i - 1]) << 1; next[i] = code; }
      for (i = 0; i < n; i++) { var l = lens[i]; if (!l) continue; var c = next[l]++, r = 0; for (var k = 0; k < l; k++) { r = (r << 1) | (c & 1); c >>= 1; } for (var j = r; j < (1 << bits); j += 1 << l) t[j] = (i << 4) | l; }
      return t; }
    var maxBits = function (lens, n) { var m = 1; for (var i = 0; i < n; i++) if (lens[i] > m) m = lens[i]; return m; };
    return function (src, size) {
      var out = new Uint8Array(size || src.length * 4), op = 0, p = 0, bb = 0, bn = 0, fin = 0;
      function need(n) { while (bn < n) { bb |= (p < src.length ? src[p] : 0) << bn; p++; bn += 8; } }
      function bits(n) { need(n); var v = bb & ((1 << n) - 1); bb >>>= n; bn -= n; return v; }
      function grow(n) { if (op + n > out.length) { var o = new Uint8Array(Math.max(out.length * 2, op + n)); o.set(out); out = o; } }
      var fixL, fixD;
      while (!fin) { fin = bits(1); var type = bits(2);
        if (type === 0) { bb = 0; bn = 0; var len = src[p] | (src[p + 1] << 8); p += 4; grow(len); out.set(src.subarray(p, p + len), op); op += len; p += len; continue; }
        var lt, dt, lb, db;
        if (type === 1) { if (!fixL) { var l = new Uint8Array(288), d = new Uint8Array(30), i; for (i = 0; i < 144; i++) l[i] = 8; for (; i < 256; i++) l[i] = 9; for (; i < 280; i++) l[i] = 7; for (; i < 288; i++) l[i] = 8; for (i = 0; i < 30; i++) d[i] = 5; fixL = build(l, 288, 9); fixD = build(d, 30, 5); } lt = fixL; dt = fixD; lb = 9; db = 5; }
        else { var hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = new Uint8Array(19), k; for (k = 0; k < hc; k++) cl[CLO[k]] = bits(3);
          var ct = build(cl, 19, 7), all = new Uint8Array(hl + hd); k = 0;
          while (k < hl + hd) { need(7); var e = ct[bb & 127]; bb >>>= e & 15; bn -= e & 15; var s = e >> 4;
            if (s < 16) all[k++] = s; else { var rep, v = 0; if (s === 16) { v = all[k - 1]; rep = 3 + bits(2); } else if (s === 17) rep = 3 + bits(3); else rep = 11 + bits(7); while (rep--) all[k++] = v; } }
          var ll = all.subarray(0, hl), dl = all.subarray(hl); lb = maxBits(ll, hl); db = maxBits(dl, hd); lt = build(ll, hl, lb); dt = build(dl, hd, db); }
        for (;;) { need(lb); var en = lt[bb & ((1 << lb) - 1)]; bb >>>= en & 15; bn -= en & 15; var sym = en >> 4;
          if (sym < 256) { if (op >= out.length) grow(1); out[op++] = sym; continue; } if (sym === 256) break;
          sym -= 257; var L = LB[sym] + (LE[sym] ? bits(LE[sym]) : 0); need(db); var ed = dt[bb & ((1 << db) - 1)]; bb >>>= ed & 15; bn -= ed & 15; var ds = ed >> 4, D = DB[ds] + (DE[ds] ? bits(DE[ds]) : 0);
          grow(L); var from = op - D; if (D >= L) { out.copyWithin(op, from, from + L); op += L; } else { for (var q = 0; q < L; q++) out[op++] = out[from + q]; } } }
      return op === out.length ? out : out.subarray(0, op); };
  })();
  function isWasm(b) { return b[0] === 0 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d; }
  var ZLIB = null; try { if (hasBuffer && typeof require === 'function') ZLIB = require('zlib'); } catch (e) { ZLIB = null; }
  function unz(b) {   // sync unpack: Node's zlib, else the small inflater above
    if (isWasm(b)) return b;
    var n = rd32(b, 0);
    if (ZLIB && ZLIB.inflateRawSync) { var o = ZLIB.inflateRawSync(b.subarray(4)); if (o.length === n) return new Uint8Array(o.buffer, o.byteOffset, o.byteLength); }
    return inflateRaw(b.subarray(4), n);
  }
  var STREAM_OK = (function () {   // the browser's own unpacker, streamed straight into the compiler (unpacking overlaps compiling)
    try { return !ZLIB && typeof Response === 'function' && typeof Blob === 'function' && typeof WebAssembly.instantiateStreaming === 'function' && !!new DecompressionStream('deflate-raw'); } catch (e) { return false; }
  })();
  function wasmBytes(name) { if (!WASM[name]) throw new Error('wasm module missing: ' + name); return unz(fromB64(WASM[name])); }
  function instantiateNamed(n) {
    if (!WASM[n]) return Promise.reject(new Error('wasm module missing: ' + n));
    var b = fromB64(WASM[n]);
    if (isWasm(b) || !STREAM_OK) return WebAssembly.instantiate(unz(b), {});
    var res;
    try { res = new Response(new Blob([b.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate-raw')), { headers: { 'content-type': 'application/wasm' } }); } catch (e) { return WebAssembly.instantiate(unz(b), {}); }
    return WebAssembly.instantiateStreaming(res, {}).catch(function () { return WebAssembly.instantiate(unz(b), {}); });
  }
  function coreName() { return hasSimd() ? 'core' : 'core-plain'; }
  // async: the page's main thread may not compile big modules synchronously
  function loadAsync(names) {
    return Promise.all(names.map(function (n) { return MODS[n] ? new WebAssembly.Instance(MODS[n], {}) : instantiateNamed(n).then(function (r) { MODS[n] = r.module; return r.instance; }); }));
  }
  // compiled modules are kept, so trim() makes a fresh instance (fresh, small memory) without compiling again: a new compile starts on the browser's first, slower code tier
  var MODS = {};
  function loadSync(name) { return new WebAssembly.Instance(MODS[name] || (MODS[name] = new WebAssembly.Module(wasmBytes(name))), {}); }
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
    // decompressed bytes as a view into wasm memory: valid until the next call on this instance
    function decompressView(src, outLen) {
      if (outLen == null) outLen = contentSize(src); if (outLen < 0) throw new Error('zstd: unknown content size');
      ensureIn(src.length); view(inP, src.length).set(src); ensureOut(outLen);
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
      decompressView: decompressView,
      decompress: function (src, outLen) { return decompressView(src, outLen).slice(); },
      heapUsed: function () { return X.heap_used(); },
      hasEncoder: !!X.compress
    };
    // checksums computed inside the module (rebuilds from wasm/zstd-glue.c); the input goes through the module's input buffer in pieces of up to 4 MB
    if (X.crc32) api.crc32 = function (b) {
      var o, n, c = 0; for (o = 0; o < b.length; o += 4194304) { n = Math.min(4194304, b.length - o); ensureIn(n); view(inP, n).set(b.subarray(o, o + n)); c = X.crc32(inP, n, c) >>> 0; } return c;
    };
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
      // A frame over 256 KB is judged on its middle 32 KB (128 KB until 1.1.0: since then 4% to 33% quicker, output 0.1% to 0.4% bigger on logs and CSV) and compressed once with the winner; a smaller one is compressed all three ways and the smallest kept.
      // Logs 3.6% smaller, FHIR 1.0%, events 0.4%, pack time unchanged; the reader needs nothing new (plain zstd frames).
      var TUNES = [[0, 0, 0, 0], [1, 17, 0, 6], [1, 17, 0, 7]], SAMPLE = 32768, MIN_SAMPLED = 262144;
      var tuned = function (src, cap, lim, dcap) {
        var i, r, best = -1, size = Infinity, out = null;
        if (src.length >= MIN_SAMPLED) {
          var sl = Math.min(SAMPLE, src.length >> 3), so = (src.length >> 1) - (sl >> 1);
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
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ the NDJSON tokenizer (wasm/core.c) and its JavaScript path for rows the wasm walker hands back
  var MAXD = 100;
  var CODES_KEY = 2147483001;   // column key of the string-code column
  function depthOver(o, lim) {
    var st = [o, 0], d, v, i, k;
    while (st.length) { d = st.pop(); v = st.pop();
      if (v !== null && typeof v === 'object') { if (d >= lim) return true;
        if (Array.isArray(v)) { for (i = 0; i < v.length; i++) st.push(v[i], d + 1); } else { for (k in v) st.push(v[k], d + 1); } } }
    return false;
  }
  var SIDE_CAP = 1 << 19, ROW_CAP = 1 << 18, NUM_CAP = 4 << 20, IN_CAP = 48 << 20;
  function makeShredder(inst) {
    // bind(): views over one core instance; rebind() points the same functions at a fresh instance (trim), so the engine keeps its warmed-up code
    var X, mem, v;
    // bind(): the instance's functions; views(): typed views over the buffers setup() laid out for the current block (they move and grow with the block size)
    function bind(i) { X = i.exports; mem = X.memory; v = null; }
    function views(len) { var b = mem.buffer, k = new Uint32Array(b, X.caps_ptr(), 8), tc = k[0], nc = k[1], sc = k[2], wc = k[3], oc = k[4], hc = k[5]; v = {
      IN: new Uint8Array(b, X.in_ptr(), len), TEXT: new Uint8Array(b, X.text_ptr(), tc),
      NODD: new Uint32Array(b, X.nodd_ptr(), oc * 4), ODD: new Uint8Array(b, X.odd_ptr(), 1 << 18),
      RS: new Uint32Array(b, X.rowstart_ptr(), ROW_CAP), RE: new Uint32Array(b, X.rowend_ptr(), ROW_CAP),
      NUMV: new Float64Array(b, X.numv_ptr(), nc), NUMP: new Uint32Array(b, X.nump_ptr(), nc),
      SIDE: new Uint32Array(b, X.side_ptr(), sc * 3), SLOWN: new Uint32Array(b, X.slown_ptr(), wc * 3),
      IDS: new Uint32Array(b, X.ids_ptr(), ROW_CAP), SK: new Uint8Array(b, X.sk_ptr(), 1 << 20),
      SHAPES: new Uint8Array(b, X.shapes_ptr(), hc), SHOFF: new Uint32Array(b, X.shoff_ptr(), (1 << 16) + 1),
      ST: new Uint32Array(b, X.state_ptr(), 16)
    }; }
    bind(inst);
    // opts.exact: also collect the lists that restore the original bytes (rows with odd spacing or escapes, number spellings)
    function shred(bytes, opts) {
      var exact = !!(opts && opts.exact); X.set_exact(exact ? 1 : 0);
      if (bytes.length > IN_CAP) throw new Error('block too large');
      var ip = X.in_reserve(bytes.length); if (!ip) throw new Error('capacity');   // memory grows only as far as this block needs (core.c setup)
      new Uint8Array(mem.buffer, ip, bytes.length).set(bytes); if (!X.setup(bytes.length, exact ? 1 : 0)) throw new Error('capacity');
      views(bytes.length); X.reset(bytes.length);
      var sideAll = [], drained = 0, fb = 0, fbOdd = [], r, i;
      function drain() { X.state_ptr(); var sn = v.ST[2];
        for (var j = drained; j < sn; j++) { var s = v.SIDE[j * 3 + 1], e = v.SIDE[j * 3 + 2]; sideAll.push([v.SIDE[j * 3], JSON.parse('"' + td.decode(v.IN.subarray(s, e)) + '"')]); }
        drained = sn; }
      for (;;) {
        r = X.run(); drain(); if (r === 0) break; if (r === 2) throw new Error('capacity');
        fb++;
        var S = v.ST, textPos = S[0], numN = S[1], strN = S[3], rowN = S[4];
        var line = td.decode(v.IN.subarray(S[6], S[7])), row = JSON.parse(line);
        if (exact) { var ln = td.decode(v.IN.subarray(S[10], S[7])).replace(/^(?:[ \t\r]*\n)+/, ''); if (ln.charAt(ln.length - 1) === '\r') ln = ln.slice(0, -1);
          var same = false; try { same = JSON.stringify(row) === ln; } catch (e) { same = false; } if (!same) fbOdd.push([rowN, ln]); }
        var raw = depthOver(row, MAXD);
        var putStr = function (t) { var ok = t.indexOf('\0') < 0, q; if (ok) for (q = 0; q < t.length; q++) if (t.charCodeAt(q) > 127) { ok = false; break; }
          if (ok) { for (q = 0; q < t.length; q++) v.TEXT[textPos + q] = t.charCodeAt(q); textPos += t.length; } else sideAll.push([strN, t]);
          v.TEXT[textPos++] = 0; strN++; };
        var walk = function (o, p) {
          if (typeof o === 'string') { putStr(o); return 1; }
          if (typeof o === 'number') { v.NUMV[numN] = o; v.NUMP[numN++] = fnvStr(p); return 2; }
          if (typeof o === 'boolean') { v.NUMV[numN] = o ? 1 : 0; v.NUMP[numN++] = fnvStr(p + '?'); return 3; }
          if (o === null) return 4;
          if (Array.isArray(o)) return o.map(function (x) { return walk(x, p + '[]'); });
          var s = {}; for (var k in o) setKey(s, k, walk(o[k], p + '.' + k)); return s;
        };
        var sk, b, t0 = textPos, n0 = numN, s0 = strN, d0 = sideAll.length;
        if (!raw) { sk = JSON.stringify(walk(row, '')); b = te.encode(sk);
          if (b.length > v.SK.length) { textPos = t0; numN = n0; strN = s0; sideAll.length = d0; raw = true; } }   // a row whose shape outgrows the shape buffer (one huge document): kept whole as text
        if (raw) { putStr(line); sk = '5'; b = te.encode(sk); } v.SK.set(b); var id = X.commit_shape(b.length); v.IDS[rowN] = id;
        X.set_state(textPos, numN, v.ST[2], strN, rowN + 1);
      }
      // exactness lists: rows flagged structural in C (spaces, escapes) and fallback rows get one exact check; rows whose only oddity is number spelling are read from the flagged number spans
      var oddRows = [], spell = []; var rn0 = v.ST[4], nOdd = v.ST[11];
      if (exact) {
        for (i = 0; i < rn0; i++) if (v.ODD[i]) { var l2 = td.decode(v.IN.subarray(v.RS[i], v.RE[i])).replace(/^(?:[ \t\r]*\n)+/, ''); if (l2.charAt(l2.length - 1) === '\r') l2 = l2.slice(0, -1);
          var c = null; try { c = JSON.stringify(JSON.parse(l2)); } catch (e2) { c = null; } if (c !== l2) oddRows.push([i, l2]); }
        for (i = 0; i < fbOdd.length; i++) oddRows.push(fbOdd[i]);
        var cur = -1, list = null;
        for (var e3 = 0; e3 < nOdd; e3++) { var rr = v.NODD[e3 * 4]; if (v.ODD[rr]) continue; var text = tlat.decode(v.IN.subarray(v.NODD[e3 * 4 + 2], v.NODD[e3 * 4 + 3]));
          if (JSON.stringify(Number(text)) === text) continue; if (rr !== cur) { list = []; spell.push([rr, list]); cur = rr; } list.push([v.NODD[e3 * 4 + 1], text]); }
        oddRows.sort(function (a, b) { return a[0] - b[0]; });
      }
      for (i = 0; i < v.ST[9]; i++) v.NUMV[v.SLOWN[i * 3]] = Number(td.decode(v.IN.subarray(v.SLOWN[i * 3 + 1], v.SLOWN[i * 3 + 2])));
      var S2 = v.ST, textLen = S2[0], numN2 = S2[1], strN2 = S2[3], rowN2 = S2[4], shapeN = S2[5];
      // numbers by path hash, in first-seen order: grouped inside the wasm module when it has num_group (one slice per column), otherwise counted then filled here
      var ng = X.num_group ? X.num_group(numN2) >>> 0 : 0xFFFFFFFF, cols, h, cc;
      if (ng !== 0xFFFFFFFF) {
        var GH = new Uint32Array(mem.buffer, X.ng_hash_ptr(), ng), GO = new Uint32Array(mem.buffer, X.ng_off_ptr(), ng + 1), NS = new Float64Array(mem.buffer, X.nums_ptr(), numN2);
        cols = new Map(); for (i = 0; i < ng; i++) cols.set(GH[i], NS.slice(GO[i], GO[i + 1]));
      } else {
      var counts = new Map();
      for (i = 0; i < numN2; i++) { h = v.NUMP[i]; cc = counts.get(h); if (cc === undefined) counts.set(h, 1); else counts.set(h, cc + 1); }
      cols = new Map(); var slot = new Map();
      counts.forEach(function (n, hh) { var a = new Float64Array(n); cols.set(hh, a); slot.set(hh, { a: a, i: 0 }); });
      for (i = 0; i < numN2; i++) { cc = slot.get(v.NUMP[i]); cc.a[cc.i++] = v.NUMV[i]; }
      }
      sideAll.sort(function (a, b) { return a[0] - b[0]; });
      var skelList = []; for (i = 0; i < shapeN; i++) skelList.push(td.decode(v.SHAPES.subarray(v.SHOFF[i], v.SHOFF[i + 1])));
      return { textLen: Math.max(textLen - 1, 0), count: strN2, side: sideAll, cols: cols, skelList: skelList, ids: v.IDS.slice(0, rowN2), n: rowN2, fallback: fb, oddRows: oddRows, spell: spell };
    }
    var o = { shred: shred, x: X, mem: mem, text: function () { return v && v.TEXT; }, rebind: function (i) { bind(i); o.x = X; o.mem = mem; } };
    return o;
  }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ nested block (kind 'n'): shape table, per-block string dictionary, typed-byte columns, all zstd
  // Layout: u32 header length, JSON header, then zstd frames in this order: dictionary text, side strings, shapes, row shape ids, then each column.
  // Column = typed bytes at the narrowest width that holds every value: 0 u8, 1 u16, 2 u32, 3 i8, 4 i16, 5 i32, 6 f64, 7 decimals (writer only: see decimalColumn).
  var KIND = [Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float64Array];
  function colKind(c) {
    var mn = Infinity, mx = -Infinity, i, x;
    for (i = 0; i < c.length; i++) { x = c[i]; if ((x | 0) !== x) { if (x !== Math.floor(x) || x === Infinity || x === -Infinity) return 6; } else if (x === 0 && 1 / x < 0) return 6; if (x < mn) mn = x; if (x > mx) mx = x; }   // int32 values take the cheap test
    if (mn >= 0) return mx < 256 ? 0 : mx < 65536 ? 1 : mx < 4294967296 ? 2 : 6;
    return mn >= -128 && mx < 128 ? 3 : mn >= -32768 && mx < 32768 ? 4 : mn >= -2147483648 && mx < 2147483648 ? 5 : 6;
  }
  function typedColumn(c) {   // -> [kind, count, bytes]
    var k = colKind(c), t = (c instanceof KIND[k]) ? c : new KIND[k](c);   // the constructor, not .from(): the same values, without the iterator protocol (2x slower in Firefox)
    return [k, c.length, new Uint8Array(t.buffer, t.byteOffset, t.byteLength)];
  }
  // width 7: a column of whole numbers or decimals (up to nine decimals, exact) whose varints are clearly shorter than its typed bytes, kept when it also compresses smaller: byte 0 is the decimals d in bits 0 to 3 (bit 7 set: differences against the value k places back instead of the numbers, with k - 1 in bits 4 to 6), then the varints of z(whole) or z(whole - previous whole) with whole = value * 10^d; value = whole / 10^d. null when it does not pay (not exact, or the varints would take half of the doubles' size or more)
  function decimalColumn(c, rawBytes) {
    var n = c.length, i, sc, d, x, p = 0, prev, sa = 0, sb = 0, allInt = true, out, u, delta;
    if (n < 2 || rawBytes <= n) return null;   // one byte per value or less: varints (at least one byte each) cannot be clearly shorter
    for (i = 0; i < n; i++) { x = c[i]; if (!(x - x === 0) || (x === 0 && 1 / x < 0)) return null; if (allInt && !(Number.isInteger(x) && x < 1125899906842624 && x > -1125899906842624)) allInt = false; }
    if (allInt) sc = 1; else { sc = decimalScale(c); if (!sc) return null; }
    var b = allInt ? c : DS_INTS; DS_INTS = null;   // decimalScale left the exact whole numbers behind
    // varint sizes: counted on the whole column up to 4096 values, otherwise on 8 windows of 512 values spread evenly (the choice only has to be clear, the frame that is written is exact). Differences are taken against the value k places back, k = 1 to 4: a column that interleaves series (the x and y of coordinate pairs) is much smaller with k = 2
    var win = n <= 4096 ? 1 : 8, wl = n <= 4096 ? n : 512, w, from, cnt = 0, k, sk = [0, 0, 0, 0, 0];
    for (w = 0; w < win; w++) {
      from = win === 1 ? 0 : Math.floor((n - wl) * w / (win - 1));
      for (i = from; i < from + wl; i++) {
        x = b[i]; sa += vlen(x >= 0 ? x * 2 : -x * 2 - 1); cnt++;
        for (k = 1; k <= 4; k++) { u = x - (i >= k ? b[i - k] : 0); sk[k] += vlen(u >= 0 ? u * 2 : -u * 2 - 1); }
      }
    }
    sa = sa * n / cnt; for (k = 1; k <= 4; k++) sk[k] = sk[k] * n / cnt;
    var bk = 1; for (k = 2; k <= 4; k++) if (sk[k] < sk[bk] * 0.95) bk = k;   // a larger stride has to be clearly better
    sb = sk[bk];
    if (Math.min(sa, sb) >= rawBytes * 0.6) return null;   // only a column whose varints are clearly shorter than its typed bytes is compressed both ways
    delta = sb < sa;
    var tot = 0; for (i = 0; i < n; i++) { x = b[i]; u = delta ? x - (i >= bk ? b[i - bk] : 0) : x; tot += vlen(u >= 0 ? u * 2 : -u * 2 - 1); }
    d = Math.round(Math.log10(sc)); out = new Uint8Array(1 + tot); out[0] = d | (delta ? 128 | ((bk - 1) << 4) : 0); p = 1;
    for (i = 0; i < n; i++) {
      x = b[i]; u = delta ? x - (i >= bk ? b[i - bk] : 0) : x; u = u >= 0 ? u * 2 : -u * 2 - 1;
      while (u >= 128) { out[p++] = (u % 128) | 128; u = Math.floor(u / 128); }
      out[p++] = u;
    }
    return out;
  }
  function decodeDecimalColumn(raw, n) {   // one pass: varint, zigzag, the running sum k places back (a ring of k values) and the scale
    var d = raw[0] & 15, delta = raw[0] & 128, k = ((raw[0] >> 4) & 7) + 1, sc = Math.pow(10, d), o = new Float64Array(n), w = delta && k > 1 ? new Float64Array(k) : null, p = 1, j = 0, i, c, u, m, s, run = 0;
    if (d > 9) throw new Error('damaged block: bad decimal column');
    for (i = 0; i < n; i++) {
      c = raw[p++];
      if (c < 128) u = (c >>> 1) ^ -(c & 1);   // up to three bytes: whole-number zigzag (the common case)
      else { u = c & 127; c = raw[p++]; if (c < 128) { u |= c << 7; u = (u >>> 1) ^ -(u & 1); } else { u |= (c & 127) << 7; c = raw[p++]; if (c < 128) { u |= c << 14; u = (u >>> 1) ^ -(u & 1); }
        else { u |= (c & 127) << 14; m = 2097152; do { c = raw[p++]; u += (c & 127) * m; m *= 128; } while (c & 128); u = (u % 2 === 0) ? u / 2 : -(u + 1) / 2; } } }
      if (delta && k === 1) { s = run + u; if (s > 9007199254740992 || s < -9007199254740992) throw new Error('damaged block: number column out of range'); run = s; o[i] = s / sc; }   // one step back: a plain running sum
      else if (delta) { s = w[j] + u; if (s > 9007199254740992 || s < -9007199254740992) throw new Error('damaged block: number column out of range'); w[j] = s; if (++j === k) j = 0; o[i] = s / sc; }
      else o[i] = u / sc;
    }
    if (p > raw.length) throw new Error('damaged block: decimal column cut off');
    return new Uint8Array(o.buffer);
  }
  function writeNestedBlock(ctx, input, opts) {
    var zs = ctx.zs, level = opts.level == null ? 3 : opts.level;
    var s = ctx.sh.shred(input, opts), X = ctx.sh.x, mem = ctx.sh.mem, i;
    var nn = X.dd_run(s.textLen, s.count); if (nn !== s.count) throw new Error('capacity');
    var dN = X.dd_n(), olen = X.dd_out_len();
    var codes = new Uint32Array(mem.buffer, X.dd_codes_ptr(), nn).slice();
    // strings with escapes or non-ASCII characters are kept once each in a side list; their codes point past the dictionary
    var sideMap = new Map(), sideStr = [];
    for (i = 0; i < s.side.length; i++) { var str = s.side[i][1], k = sideMap.get(str); if (k === undefined) { k = sideStr.length; sideMap.set(str, k); sideStr.push(str); } codes[s.side[i][0]] = dN + k; }
    var ns = sideStr.length, dlen = Math.max(olen - 1, 0), N = codes.length, m;
    if (ctx.st) return sharedNestedBlock(ctx, s, codes, dN, dN ? tlat.decode(new Uint8Array(mem.buffer, X.dd_out_ptr(), dlen)).split('\0') : [], sideStr, level);
    var big = codes.length >= PATHS_SURE, bp0 = null;
    if (big && ctx.pick === 2) {   // paths: 'auto': a big block judges by itself, from how much string text per-path strings would keep twice (no trial, so pack and packParallel agree)
      var po0 = pathOrder(s, codes);
      bp0 = dupShare(po0, dN, dN + sideStr.length, dlen, mem, X) > PATHS_DUP * s.textLen ? false : byPath(s, codes, dN + sideStr.length, po0);
    }
    var pb = ctx.paths && bp0 !== false && !(big && ctx.pick === 0) ? pathNestedBlock(ctx, s, codes, dN, dlen, sideStr, level, bp0) : null;
    if (pb && big && ctx.pick === 2) return pb;   // with paths: both ways, the smaller one is kept; a big block follows ctx.pick once it is known (see packMany)
    if (pb && (ctx.paths === 'only' || (big && ctx.pick === 1))) return pb;
    // first-appearance flags: the writer renumbers the dictionary in order of first use (unused entries drop out), so a string's first appearance always carries "the next number" and only repeats need a stored code
    var old = new Uint8Array(mem.buffer, X.dd_out_ptr(), dlen), offs = new Uint32Array(dN + 1), pos = 0, nz;
    for (i = 0; i < dN; i++) { offs[i] = pos; nz = old.indexOf(0, pos); pos = nz < 0 ? dlen + 1 : nz + 1; } offs[dN] = dlen + 1;
    var remap = new Int32Array(dN).fill(-1), used = [], nu = 0, c;
    for (i = 0; i < N; i++) { c = codes[i]; if (c < dN && remap[c] < 0) { remap[c] = nu++; used.push(c); } }
    var flags = new Uint8Array((N + 7) >> 3), rep = [], seenF = new Uint8Array(nu);
    for (i = 0; i < N; i++) { c = codes[i]; if (c < dN) { m = remap[c]; if (!seenF[m]) { seenF[m] = 1; flags[i >> 3] |= 1 << (i & 7); } else rep.push(m); } else rep.push(nu + (c - dN)); }
    var tl = 0; for (i = 0; i < nu; i++) tl += offs[used[i] + 1] - offs[used[i]];
    var E = nu + ns, text = new Uint8Array(E > 0 ? tl - nu + E - 1 + (nu > 0 ? 0 : 0) : 0), tp = 0;
    for (i = 0; i < nu; i++) { var a0 = offs[used[i]], a1 = offs[used[i] + 1] - 1; text.set(old.subarray(a0, a1), tp); tp += a1 - a0; if (i < E - 1) tp++; }
    var sideIdx = []; for (i = 0; i < ns; i++) sideIdx.push(nu + i);
    var cols = s.cols, repT = typedColumn(rep), zflags = zs.compress(flags, level), zrep = zs.compress(repT[2], level);
    var ztext = zs.compress(text, level), sideB = te.encode(JSON.stringify({ idx: sideIdx, str: sideStr })), zside = zs.compress(sideB, level);
    var si = skelIds(zs, s, level), skB = si.skB, zskel = si.zskel, tid = si.tid, zids = si.zids;
    var nc = colsOf(zs, s, level), zc = nc.zc, zone = nc.zone, cmB = nc.cmB, zcm = nc.zcm;
    var hdr = te.encode(JSON.stringify({ k: 'n', n: s.n, count: E, fa: [flags.length, zflags.length, repT[0], repT[1], zrep.length, N], len: [text.length, sideB.length, skB.length], p: [ztext.length, zside.length, zskel.length],
      ids: [tid[0], tid[1], zids.length], cm: [cmB.length, zcm.length] }));
    var parts = [u32le(hdr.length), hdr, zcm, ztext, zside, zskel, zids, zflags, zrep]; for (i = 0; i < zc.length; i++) parts.push(zc[i][3]);
    var bytes = concat(parts), win = pb && (ctx.paths === 'only' || pb.bytes.length <= bytes.length);
    if (big && pb && ctx.pick == null) ctx.pick = win ? 1 : 0;
    if (win) return pb;
    return { bytes: bytes, rows: s.n, zone: zone, skelList: s.skelList, oddRows: s.oddRows, spell: s.spell, fallback: s.fallback };
  }

  // ---- per-path strings ({ paths: true }, header sp: 1): every string path of the block (".properties.name", ".items[].sku") has its own run of dictionary entries, first-appearance flags and repeats.
  // A path's strings are few and alike, so its repeats are small numbers that compress well; a string used at two paths is kept once for each.
  function stringPaths(t) {   // the paths of the string cells of one shape, in walk order (shape 1 and 5)
    var out = [];
    (function walk(s, p) { var i, k; if (s === 1 || s === 5) out.push(p); else if (Array.isArray(s)) { for (i = 0; i < s.length; i++) walk(s[i], p + '[]'); } else if (s && typeof s === 'object') { for (k in s) walk(s[k], p + '.' + k); } })(JSON.parse(t), '');
    return out;
  }
  // the string cells regrouped by path: cell codes path after path, and per path its entries (codes in order of first use there), a flag per cell (flag bytes start fresh for each path) and a repeat for every cell that is not a first use
  var PATHS_SURE = 4096, PATHS_TRY = 5, PATHS_DUP = 0.11;   // string cells from which a block keeps per-path strings without building the other layout too
  var STAMP = new Int32Array(0), LOC = new Uint32Array(0), STAMPN = 0;   // which path last met a code (a fresh number per path and block, so nothing is cleared between blocks)
  var SPH = new Map();
  function pathOrder(s, codes) {   // the string cells regrouped by path -> { pc: codes path after path, st: where each path starts, ph: path hashes, cnt: cells per path }
    var N = codes.length, sk = s.skelList, K = sk.length, i, j, k, p, q, a, n, sp = new Array(K), pix = new Map(), ph = [], kn = new Uint32Array(K), ids = s.ids;
    if (SPH.size > 65536) SPH.clear();
    for (k = 0; k < K; k++) { var hs = SPH.get(sk[k]); if (!hs) { var ps = stringPaths(sk[k]); hs = new Array(ps.length); for (j = 0; j < ps.length; j++) hs[j] = fnvStr(ps[j]); SPH.set(sk[k], hs); }   // since 0.4.4: path hashes per shape, kept across blocks
      a = new Int32Array(hs.length); for (j = 0; j < hs.length; j++) { var h = hs[j]; q = pix.get(h); if (q === undefined) { q = ph.length; pix.set(h, q); ph.push(h); } a[j] = q; } sp[k] = a; }
    for (i = 0; i < s.n; i++) kn[ids[i]]++;
    var P = ph.length, cnt = new Uint32Array(P), tot = 0;
    for (k = 0; k < K; k++) { a = sp[k]; for (j = 0; j < a.length; j++) cnt[a[j]] += kn[k]; tot += a.length * kn[k]; }
    if (tot !== N) throw new Error('string cell count');
    var st = new Uint32Array(P + 1), fill = new Uint32Array(P), pc = new Uint32Array(N), ci = 0;
    for (p = 0; p < P; p++) { st[p + 1] = st[p] + cnt[p]; fill[p] = st[p]; }
    for (i = 0; i < s.n; i++) { a = sp[ids[i]]; for (j = 0, n = a.length; j < n; j++) pc[fill[a[j]]++] = codes[ci++]; }
    return { pc: pc, st: st, ph: ph, cnt: cnt };
  }
  function byPath(s, codes, M, po) {
    po = po || pathOrder(s, codes); var pc = po.pc, st = po.st, ph = po.ph, cnt = po.cnt, P = ph.length, N = codes.length, nfb = 0, i, c, p, b;
    for (p = 0; p < P; p++) nfb += (cnt[p] + 7) >> 3;
    if (STAMP.length < M) { STAMP = new Int32Array(Math.max(M, STAMP.length * 2)); LOC = new Uint32Array(STAMP.length); STAMPN = 0; }
    if (STAMPN > 2000000000 - P) { STAMP.fill(0); STAMPN = 0; }
    var stamp = STAMP, loc = LOC, ent = new Uint32Array(N), rep = new Uint32Array(N), en = 0, rn = 0, flags = new Uint8Array(nfb), fb = 0, table = [], e0, o, sv;
    for (p = 0; p < P; p++) {
      e0 = en; sv = ++STAMPN; b = st[p];
      for (i = b; i < st[p + 1]; i++) { c = pc[i]; if (stamp[c] !== sv) { stamp[c] = sv; loc[c] = en - e0; ent[en++] = c; o = i - b; flags[fb + (o >> 3)] |= 1 << (o & 7); } else rep[rn++] = loc[c]; }
      table.push([ph[p], en - e0, cnt[p]]); fb += (cnt[p] + 7) >> 3;
    }
    return { ent: ent.subarray(0, en), rep: rep.subarray(0, rn), flags: flags, table: table };
  }
  // bytes of string text that per-path strings would store a second time; compared with the block's text bytes (a string used at several paths is kept once per path).
  // Real FHIR records: 13% (per-path strings 16% larger); many paths with short repeated words: under 9% (per-path 8-43% smaller); orders: 0
  function dupShare(po, dN, M, dlen, mem, X) {   // from the path order alone (no repeat lists), so a block that ends up plain pays less
    var old = new Uint8Array(mem.buffer, X.dd_out_ptr(), dlen), len = new Uint32Array(dN), pos = 0, nz, i, c, p, all = 0, once = 0, pc = po.pc, st = po.st, P = po.ph.length, seen = new Uint8Array(dN + 1);
    for (i = 0; i < dN; i++) { nz = old.indexOf(0, pos); if (nz < 0) nz = dlen; len[i] = nz - pos; pos = nz + 1; }
    if (STAMP.length < M) { STAMP = new Int32Array(Math.max(M, STAMP.length * 2)); LOC = new Uint32Array(STAMP.length); STAMPN = 0; }
    if (STAMPN > 2000000000 - P) { STAMP.fill(0); STAMPN = 0; }
    var stamp = STAMP, sv;
    for (p = 0; p < P; p++) { sv = ++STAMPN; for (i = st[p]; i < st[p + 1]; i++) { c = pc[i]; if (stamp[c] === sv) continue; stamp[c] = sv; var L = c < dN ? len[c] : 8; all += L; if (c < dN && !seen[c]) { seen[c] = 1; once += L; } } }
    return all - once;   // bytes
  }
  function pathFrames(zs, bp, level) {   // -> [header sf, frames]
    var repT = typedColumn(bp.rep), zflags = zs.compress(bp.flags, level), zrep = zs.compress(repT[2], level), tabB = te.encode(JSON.stringify(bp.table)), ztab = zs.compress(tabB, level);
    return [[tabB.length, ztab.length, bp.flags.length, zflags.length, repT[0], repT[1], zrep.length], [ztab, zflags, zrep]];
  }
  function pathNestedBlock(ctx, s, codes, dN, dlen, sideStr, level, bp0) {
    var zs = ctx.zs, X = ctx.sh.x, mem = ctx.sh.mem, sk = s.skelList, ids = s.ids, i, k, c;
    var bp = bp0 || byPath(s, codes, dN + sideStr.length), ent = bp.ent;
    // dictionary text: the entries in that order, ASCII strings from the tokenizer's dictionary, an empty placeholder for each side string
    var old = new Uint8Array(mem.buffer, X.dd_out_ptr(), dlen), offs = new Uint32Array(dN + 1), pos = 0, nz;
    for (i = 0; i < dN; i++) { offs[i] = pos; nz = old.indexOf(0, pos); pos = nz < 0 ? dlen + 1 : nz + 1; } offs[dN] = dlen + 1;
    var E = ent.length, tl = 0, sideIdx = [], sideS = [];
    for (i = 0; i < E; i++) { c = ent[i]; if (c < dN) tl += offs[c + 1] - offs[c] - 1; else { sideIdx.push(i); sideS.push(sideStr[c - dN]); } }
    var text = new Uint8Array(E > 0 ? tl + E - 1 : 0), tp = 0;
    for (i = 0; i < E; i++) { c = ent[i]; if (c < dN) { text.set(old.subarray(offs[c], offs[c + 1] - 1), tp); tp += offs[c + 1] - 1 - offs[c]; } if (i < E - 1) tp++; }
    var pf = pathFrames(zs, bp, level);
    var ztext = zs.compress(text, level), sideB = te.encode(JSON.stringify({ idx: sideIdx, str: sideS })), zside = zs.compress(sideB, level);
    var si = skelIds(zs, s, level), skB = si.skB, zskel = si.zskel, tid = si.tid, zids = si.zids;
    var nc = colsOf(zs, s, level), zc = nc.zc;
    var hdr = te.encode(JSON.stringify({ k: 'n', n: s.n, sp: 1, count: E, len: [text.length, sideB.length, skB.length], p: [ztext.length, zside.length, zskel.length],
      ids: [tid[0], tid[1], zids.length], sf: pf[0], cm: [nc.cmB.length, nc.zcm.length] }));
    var parts = [u32le(hdr.length), hdr, nc.zcm, ztext, zside, zskel, zids].concat(pf[1]); for (k = 0; k < zc.length; k++) parts.push(zc[k][3]);
    return { bytes: concat(parts), rows: s.n, zone: nc.zone, skelList: sk, oddRows: s.oddRows, spell: s.spell, fallback: s.fallback };
  }

  function skelIds(zs, s, level) {   // the shape list and row ids frames are also the same for both string layouts: made once per block
    if (s.si) return s.si;
    var skB = te.encode(s.skelList.join('\n')), tid = typedColumn(s.ids);
    return (s.si = { skB: skB, zskel: zs.compress(skB, level), tid: tid, zids: zs.compress(tid[2], level) });
  }
  function colsOf(zs, s, level) { return s.nc || (s.nc = nestedCols(zs, s.cols, level)); }   // the column frames are the same for both string layouts: made once per block
  function nestedCols(zs, cols, level) {   // the number columns of a nested block: frames, zone-map entries and the column table
    var zc = [], zone = [];
    cols.forEach(function (c, hash) {
      var t = typedColumn(c), dc = hash !== CODES_KEY ? decimalColumn(c, t[2].length) : null, zdc = dc ? zs.compress(dc, level) : null, zraw = null;
      if (zdc && dc.length <= t[2].length * 0.3) zc.push([hash, 7, t[1], zdc, dc.length]);   // varints under 30% of the typed bytes: the typed bytes are not even compressed
      else { zraw = zs.compress(t[2], level); if (zdc && zdc.length < zraw.length) zc.push([hash, 7, t[1], zdc, dc.length]); else zc.push([hash, t[0], t[1], zraw]); }
      if (hash !== CODES_KEY && c.length) { var mn = Infinity, mx = -Infinity, j; for (j = 0; j < c.length; j++) { if (c[j] < mn) mn = c[j]; if (c[j] > mx) mx = c[j]; } zone.push([hash, mn, mx, c.length]); }
    });
    // column table (hash, width code, count, frame length) is its own zstd frame: files with many distinct paths have thousands of entries
    var cmB = te.encode(JSON.stringify(zc.map(function (z) { return z.length > 4 ? [z[0], z[1], z[2], z[3].length, z[4]] : [z[0], z[1], z[2], z[3].length]; }))), zcm = zs.compress(cmB, level);
    return { zc: zc, zone: zone, cmB: cmB, zcm: zcm };
  }
  // ---- shared tables ({ share: true }): a string or row shape that an earlier block of the file already had moves to file-wide tables (footer section 16) when it is seen again; everything else stays in the block's own lists, as in a plain nested block.
  // In such a block (header g: 1) a string code below the block's own entry count picks the block's entry, a higher one the file-wide string (code - count); shape ids work the same with the block's own shape count (kc). No first-appearance flags: the codes are stored as typed bytes.
  var SEEN_CAP = 1 << 20;   // strings and shapes remembered as "seen once" (a cap on writer memory; past it, new strings stay in their blocks)
  function sharedState() { return { sm: new Map(), s: [], ss: new Map(), km: new Map(), k: [], ks: new Map(), j: null }; }
  function stPlace(map, list, seen, str, j) {   // -> file-wide id, or -1 when the block keeps the value
    var g = map.get(str);
    if (g !== undefined) return g;
    if (seen.has(str)) { g = list.length; list.push(str); map.set(str, g); seen.delete(str); j.ops.push([seen, str, map]); j.gnew += str.length; return g; }
    if (seen.size < SEEN_CAP) { seen.set(str, 1); j.ops.push([seen, str, null]); }
    return -1;
  }
  function sharedUndo(st) {   // the block was not kept (the flat layout won, or it is cut and retried): forget what it added
    var j = st.j, i, o; if (!j) return;
    for (i = j.ops.length - 1; i >= 0; i--) { o = j.ops[i]; if (o[2]) { o[2].delete(o[1]); o[0].set(o[1], 1); } else o[0].delete(o[1]); }
    st.s.length = j.sl; st.k.length = j.kl; st.used = j.pu; st.j = null;
  }
  function sharedNestedBlock(ctx, s, codes, dN, dstr, sideStr, level) {
    var st = ctx.st, zs = ctx.zs, N = codes.length, M = dN + sideStr.length, i, c, str, g;
    st.j = { sl: st.s.length, kl: st.k.length, ops: [], gnew: 0, pu: !!st.used }; st.used = true;
    // strings: one decision per distinct string, in order of first use; the block's own ASCII strings first, then its own side strings (as in a plain block)
    var fin = new Int32Array(M).fill(-1), how = new Uint8Array(M), asc = [], sid = [];
    for (i = 0; i < N; i++) {
      c = codes[i]; if (how[c]) continue;
      str = c < dN ? dstr[c] : sideStr[c - dN]; g = stPlace(st.sm, st.s, st.ss, str, st.j);
      if (g >= 0) { fin[c] = g; how[c] = 3; } else if (c < dN) { fin[c] = asc.length; asc.push(str); how[c] = 1; } else { fin[c] = sid.length; sid.push(str); how[c] = 2; }
    }
    var nu = asc.length, L = nu + sid.length, out = new Uint32Array(N);
    for (c = 0; c < M; c++) if (how[c] === 2) fin[c] += nu; else if (how[c] === 3) fin[c] += L;
    for (i = 0; i < N; i++) out[i] = fin[codes[i]];
    // row shapes
    var sk = s.skelList, K = sk.length, kf = new Int32Array(K), kg = new Uint8Array(K), kloc = [];
    for (i = 0; i < K; i++) { g = stPlace(st.km, st.k, st.ks, sk[i], st.j); if (g >= 0) { kf[i] = g; kg[i] = 1; } else { kf[i] = kloc.length; kloc.push(sk[i]); } }
    var LK = kloc.length; for (i = 0; i < K; i++) if (kg[i]) kf[i] += LK;
    var ids = new Uint32Array(s.n); for (i = 0; i < s.n; i++) ids[i] = kf[s.ids[i]];
    var sideIdx = []; for (i = 0; i < sid.length; i++) sideIdx.push(nu + i);
    var text = te.encode(L ? asc.concat(sid.map(function () { return ''; })).join('\0') : ''), ztext = zs.compress(text, level);
    var sideB = te.encode(JSON.stringify({ idx: sideIdx, str: sid })), zside = zs.compress(sideB, level);
    var skB = te.encode(kloc.join('\n')), zskel = zs.compress(skB, level);
    var tid = typedColumn(ids), zids = zs.compress(tid[2], level), k, ptab = null, ztab = null, tabB = null;
    var tcd = typedColumn(out), zcd = zs.compress(tcd[2], level);
    if (ctx.paths) {   // with per-path strings: the same codes path after path (sp: 2), a path table [hash, cells] in front; kept when smaller (it reads as fast, the flags of 3.5a would not)
      var po = pathOrder(s, out), pt = [], pcd = typedColumn(po.pc), zpcd = zs.compress(pcd[2], level);
      for (k = 0; k < po.ph.length; k++) pt.push([po.ph[k], po.cnt[k]]);
      var pB = te.encode(JSON.stringify(pt)), zpB = zs.compress(pB, level);
      if (ctx.paths === 'only' || zpcd.length + zpB.length + 24 < zcd.length) { ptab = pt; tabB = pB; ztab = zpB; tcd = pcd; zcd = zpcd; }
    }
    var nc = colsOf(zs, s, level), zc = nc.zc;
    var hj = { k: 'n', n: s.n, g: 1, count: L, kc: LK, len: [text.length, sideB.length, skB.length], p: [ztext.length, zside.length, zskel.length],
      ids: [tid[0], tid[1], zids.length], cd: [tcd[0], tcd[1], zcd.length], cm: [nc.cmB.length, nc.zcm.length] };
    if (ptab) { hj.sp = 2; hj.pt = [tabB.length, ztab.length]; }
    var hdr = te.encode(JSON.stringify(hj));
    var parts = [u32le(hdr.length), hdr, nc.zcm, ztext, zside, zskel, zids].concat(ptab ? [ztab] : [], [zcd]); for (k = 0; k < zc.length; k++) parts.push(zc[k][3]);
    return { bytes: concat(parts), rows: s.n, zone: nc.zone, skelList: s.skelList, oddRows: s.oddRows, spell: s.spell, fallback: s.fallback, gnew: st.j.gnew };
  }

  // per-path strings (sp = 1): the path table, then each path's codes from its own flags and repeats, path after path -> { tab, codes: entry numbers (path base + local number), NT, ET }
  function pathCodes(zs, h, take) {
    var sf = h.sf, tab = JSON.parse(tdr.decode(zs.decompressView(take(sf[1]), sf[0]))), pfl = zs.decompress(take(sf[3]), sf[2]), i;
    if (!(sf[4] >= 0 && sf[4] <= 2)) throw new Error('damaged block: bad repeat width');
    var prz = zs.decompress(take(sf[6]), sf[5] * KIND[sf[4]].BYTES_PER_ELEMENT), prp = new KIND[sf[4]](prz.buffer, prz.byteOffset, sf[5]);
    if (!Array.isArray(tab)) throw new Error('damaged block: string path table');
    var NT = 0, ET = 0, RT = 0, FT = 0, te_, x;
    for (i = 0; i < tab.length; i++) { te_ = tab[i]; if (!Array.isArray(te_) || te_.length < 3 || !(te_[1] >= 0 && te_[2] >= te_[1] && (te_[1] > 0 || te_[2] === 0)) || te_[1] % 1 || te_[2] % 1) throw new Error('damaged block: string path table'); NT += te_[2]; ET += te_[1]; RT += te_[2] - te_[1]; FT += (te_[2] + 7) >> 3; }
    if (RT !== sf[5] || FT !== sf[2]) throw new Error('damaged block: string path table');
    var pco = new Uint32Array(NT), base = 0, cell = 0, rr = 0, fo = 0, e, nx, m8, b8, u;
    for (i = 0; i < tab.length; i++) {
      e = tab[i][1]; m8 = tab[i][2]; nx = 0;
      for (u = rr; u < rr + m8 - e; u++) if (prp[u] >= e) throw new Error('damaged block: string code out of range');
      for (u = 0; u + 8 <= m8; u += 8) {
        b8 = pfl[fo + (u >> 3)];
        if (b8 === 0) { for (x = 0; x < 8; x++) pco[cell++] = base + prp[rr++]; }
        else if (b8 === 255) { for (x = 0; x < 8; x++) pco[cell++] = base + nx++; }
        else for (x = 0; x < 8; x++) pco[cell++] = (b8 >> x) & 1 ? base + nx++ : base + prp[rr++];
      }
      for (; u < m8; u++) pco[cell++] = (pfl[fo + (u >> 3)] >> (u & 7)) & 1 ? base + nx++ : base + prp[rr++];
      if (nx !== e) throw new Error('damaged block: string flags');
      base += e; fo += (m8 + 7) >> 3;
    }
    return { tab: tab, codes: pco, NT: NT, ET: ET };
  }
  function codeColumn(a) { return [CODES_KEY, 2, a.length, new Uint8Array(a.buffer)]; }   // a: Uint32Array (kind 2), used as it is
  // ---- reader: one shared descriptor walker builds the rows of every shape; plans are cached per shape for the whole file
  function parseBlockHeader(bytes) {
    var hl = rd32(bytes, 0); return { h: JSON.parse(tdr.decode(bytes.subarray(4, 4 + hl))), p: 4 + hl };
  }
  // the byte work of reading a block (zstd and parsing the small tables); also what a helper worker runs. Everything returned owns its buffer, so it can be transferred.
  function nestedFrames(zs, bytes) {
    var ph = parseBlockHeader(bytes), h = ph.h, p = ph.p, i;
    function take(n) { var x = bytes.subarray(p, p + n); p += n; return x; }
    var cmeta = JSON.parse(tdr.decode(zs.decompressView(take(h.cm[1]), h.cm[0])));
    var dict = zs.decompress(take(h.p[0]), h.len[0]);
    var side = JSON.parse(tdr.decode(zs.decompressView(take(h.p[1]), h.len[1])));
    var skel = tdr.decode(zs.decompressView(take(h.p[2]), h.len[2]));
    var ids = [h.ids[0], h.ids[1], zs.decompress(take(h.ids[2]), h.ids[1] * KIND[h.ids[0]].BYTES_PER_ELEMENT)], cols = [];
    if ((h.sp === 1 && h.g === 1) || (h.sp === 2 && h.g !== 1)) throw new Error('damaged block: bad string layout');
    if (h.g === 1) {   // shared tables: the string codes are stored as they are
      var gtab = null;
      if (h.sp === 2) {   // typed codes path after path: the path table [hash, cells], then the codes of 3.6
        var t2 = JSON.parse(tdr.decode(zs.decompressView(take(h.pt[1]), h.pt[0]))), sum = 0;
        if (!Array.isArray(t2)) throw new Error('damaged block: string path table');
        gtab = [];
        for (i = 0; i < t2.length; i++) { if (!Array.isArray(t2[i]) || t2[i].length < 2 || !(t2[i][1] >= 0) || t2[i][1] % 1) throw new Error('damaged block: string path table'); sum += t2[i][1]; gtab.push([t2[i][0], 0, t2[i][1]]); }
        if (sum !== h.cd[1]) throw new Error('damaged block: string path table');
      }
      if (!(h.cd[0] >= 0 && h.cd[0] <= 2)) throw new Error('damaged block: bad string code width');
      var gcd = zs.decompress(take(h.cd[2]), h.cd[1] * KIND[h.cd[0]].BYTES_PER_ELEMENT);
      for (i = 0; i < cmeta.length; i++) { var cg = cmeta[i]; if (cg[1] === 7) cols.push([cg[0], 6, cg[2], decodeDecimalColumn(zs.decompress(take(cg[3]), cg[4]), cg[2])]); else cols.push([cg[0], cg[1], cg[2], zs.decompress(take(cg[3]), cg[2] * KIND[cg[1]].BYTES_PER_ELEMENT)]); }
      cols.push([CODES_KEY, h.cd[0], h.cd[1], gcd]);
      return { t: 'n', n: h.n, g: 1, sp: gtab, count: h.count, kc: h.kc, dict: dict, side: side, skel: skel, ids: ids, cols: cols };
    }
    if (h.sp === 1 && h.g !== 1) {   // per-path strings
      var pq = pathCodes(zs, h, take);
      for (i = 0; i < cmeta.length; i++) { var cs = cmeta[i]; if (cs[1] === 7) cols.push([cs[0], 6, cs[2], decodeDecimalColumn(zs.decompress(take(cs[3]), cs[4]), cs[2])]); else cols.push([cs[0], cs[1], cs[2], zs.decompress(take(cs[3]), cs[2] * KIND[cs[1]].BYTES_PER_ELEMENT)]); }
      if (pq.ET !== h.count) throw new Error('damaged block: string path table');
      cols.push(codeColumn(pq.codes));
      return { t: 'n', n: h.n, sp: pq.tab, count: h.count, dict: dict, side: side, skel: skel, ids: ids, cols: cols };
    }
    var zfl = zs.decompress(take(h.fa[1]), h.fa[0]), zrp = zs.decompress(take(h.fa[4]), h.fa[3] * KIND[h.fa[2]].BYTES_PER_ELEMENT);
    for (i = 0; i < cmeta.length; i++) { var cd = cmeta[i]; if (cd[1] === 7) cols.push([cd[0], 6, cd[2], decodeDecimalColumn(zs.decompress(take(cd[3]), cd[4]), cd[2])]); else cols.push([cd[0], cd[1], cd[2], zs.decompress(take(cd[3]), cd[2] * KIND[cd[1]].BYTES_PER_ELEMENT)]); }
    // codes back from the flags: a flagged cell takes the next new number, any other cell takes the next stored repeat
    var NC = h.fa[5], rp = new KIND[h.fa[2]](zrp.buffer, zrp.byteOffset, h.fa[3]), ck = h.count < 256 ? 0 : h.count < 65536 ? 1 : 2, codes = new KIND[ck](NC), nxt = 0, r = 0;
    var fb, e8, q, ib = 0;
    for (; ib + 8 <= NC; ib += 8) {   // eight cells per flag byte: all new (255) and all repeats (0) are the common bytes
      fb = zfl[ib >> 3];
      if (fb === 0) { codes[ib] = rp[r]; codes[ib + 1] = rp[r + 1]; codes[ib + 2] = rp[r + 2]; codes[ib + 3] = rp[r + 3]; codes[ib + 4] = rp[r + 4]; codes[ib + 5] = rp[r + 5]; codes[ib + 6] = rp[r + 6]; codes[ib + 7] = rp[r + 7]; r += 8; }
      else if (fb === 255) { for (q = 0; q < 8; q++) codes[ib + q] = nxt++; }
      else for (q = 0; q < 8; q++) codes[ib + q] = (fb >> q) & 1 ? nxt++ : rp[r++];
    }
    for (; ib < NC; ib++) codes[ib] = (zfl[ib >> 3] >> (ib & 7)) & 1 ? nxt++ : rp[r++];
    cols.push([CODES_KEY, ck, NC, new Uint8Array(codes.buffer)]);
    return { t: 'n', n: h.n, dict: dict, side: side, skel: skel, ids: ids, cols: cols };
  }
  nestedFrames = guard(nestedFrames);
  function nestedTransfer(F) { var t = [F.dict.buffer, F.ids[2].buffer], i; for (i = 0; i < F.cols.length; i++) t.push(F.cols[i][3].buffer); return t; }
  var NONASCII = /[\x80-\xff]/;   // dictionary text is ASCII (LAYOUT-SPEC 3.4)
  // tables: the file's shared tables ({ s: strings, k: row shapes }, footer section 16), or null
  function makeNestedReader(zs, tables) {
    var STRS = null, TI = 0, COLS = new Map(), SCOLS = new Map(), PLAN = new Map(), SPLAN = new Map(), GPLN = [], GPLS = [], SPM = false;
    // plans are cached per shape text; blocks with per-path strings (sp) get their own plans, whose string cells read from the column of their path
    function planOf(t) { var P = SPM ? SPLAN : PLAN, f = P.get(t); if (!f) { f = desc(JSON.parse(t), ''); P.set(t, f); } return f; }
    function col(h) { var c = COLS.get(h); if (!c) { c = { h: h, a: null, i: 0 }; COLS.set(h, c); } return c; }
    function scol(h) { var c = SCOLS.get(h); if (!c) { c = { h: h, a: null, i: 0 }; SCOLS.set(h, c); } return c; }   // same shape as a number column, so the row builder sees one kind of object
    function desc(s, p) {
      if (s === 1) return SPM ? { t: 8, c: scol(fnvStr(p)) } : { t: 1 };
      if (s === 2) return { t: 2, c: col(fnvStr(p)) };
      if (s === 3) return { t: 3, c: col(fnvStr(p + '?')) };
      if (s === 4) return { t: 4 };
      if (s === 5) return SPM ? { t: 9, c: scol(fnvStr(p)) } : { t: 5 };
      var i;
      if (Array.isArray(s)) { var subs = []; for (i = 0; i < s.length; i++) subs.push(desc(s[i], p + '[]')); return { t: 6, subs: subs }; }
      var keys = Object.keys(s), n = keys.length, kind = new Uint8Array(n), cc = new Array(n), sb = new Array(n), proto = false;
      for (i = 0; i < n; i++) { var c = s[keys[i]]; if (keys[i] === '__proto__') proto = true;
        if (c === 1) { if (SPM) { kind[i] = 8; cc[i] = scol(fnvStr(p + '.' + keys[i])); } else kind[i] = 1; } else if (c === 2) { kind[i] = 2; cc[i] = col(fnvStr(p + '.' + keys[i])); } else if (c === 3) { kind[i] = 3; cc[i] = col(fnvStr(p + '.' + keys[i] + '?')); }
        else if (c === 4) kind[i] = 4; else { kind[i] = 0; sb[i] = desc(c, p + '.' + keys[i]); } }
      return { t: 7, keys: keys, kind: kind, cc: cc, subs: sb, proto: proto, n: n };
    }
    function build(p) {
      var t = p.t, c, i;
      if (t === 7) {
        var keys = p.keys, kind = p.kind, cc = p.cc, subs = p.subs, n = p.n, o = {}, v;
        for (i = 0; i < n; i++) {
          switch (kind[i]) { case 1: v = STRS[TI++]; break; case 8: c = cc[i]; v = c.a[c.i++]; break; case 2: c = cc[i]; v = c.a[c.i++]; break; case 3: c = cc[i]; v = c.a[c.i++] === 1; break; case 4: v = null; break; default: v = build(subs[i]); }
          if (p.proto && keys[i] === '__proto__') Object.defineProperty(o, keys[i], { value: v, enumerable: true, writable: true, configurable: true }); else o[keys[i]] = v;
        }
        return o;
      }
      if (t === 1) return STRS[TI++];
      if (t === 2) { c = p.c; return c.a[c.i++]; }
      if (t === 3) { c = p.c; return c.a[c.i++] === 1; }
      if (t === 4) return null;
      if (t === 5) return JSON.parse(STRS[TI++]);
      if (t === 8) { c = p.c; return c.a[c.i++]; }
      if (t === 9) { c = p.c; return JSON.parse(c.a[c.i++]); }
      var sb = p.subs, m = sb.length, arr = new Array(m); for (i = 0; i < m; i++) arr[i] = build(sb[i]); return arr;
    }
    // keys option: advance the streams past a value without making it
    function skipP(p) {
      var t = p.t, c, i;
      if (t === 7) { var kind = p.kind, cc = p.cc, subs = p.subs, n = p.n; for (i = 0; i < n; i++) { switch (kind[i]) { case 1: TI++; break; case 8: case 2: case 3: cc[i].i++; break; case 4: break; default: skipP(subs[i]); } } return; }
      if (t === 1 || t === 5) { TI++; return; }
      if (t === 2 || t === 3 || t === 8 || t === 9) { p.c.i++; return; }
      if (t === 4) return;
      var sb = p.subs; for (i = 0; i < sb.length; i++) skipP(sb[i]);
    }
    // a top-level object row with only the wanted keys, in the order of the keys option (what projectRows gives); a nested value of a wanted key is built whole
    function buildW(p, want) {
      if (p.t !== 7) return null;
      var wi = p.wi;
      if (!wi || p.wk !== want) {
        wi = []; for (var k in want) { var ix = p.keys.indexOf(k); if (ix >= 0) wi.push(ix); }
        var mask = new Uint8Array(p.n); for (var q = 0; q < wi.length; q++) mask[wi[q]] = 1;
        p.wi = wi; p.wm = mask; p.wk = want;
      }
      var keys = p.keys, kind = p.kind, cc = p.cc, subs = p.subs, n = p.n, mask = p.wm, i, c, v, vals = [], o = {};
      for (i = 0; i < n; i++) {
        if (mask[i] === 0) { switch (kind[i]) { case 1: TI++; break; case 8: case 2: case 3: cc[i].i++; break; case 4: break; default: skipP(subs[i]); } continue; }
        switch (kind[i]) { case 1: v = STRS[TI++]; break; case 8: c = cc[i]; v = c.a[c.i++]; break; case 2: c = cc[i]; v = c.a[c.i++]; break; case 3: c = cc[i]; v = c.a[c.i++] === 1; break; case 4: v = null; break; default: v = build(subs[i]); }
        vals[i] = v;
      }
      for (i = 0; i < wi.length; i++) setKey(o, keys[wi[i]], vals[wi[i]]);
      return o;
    }
    // assemble one block from its decompressed frames (nestedFrames): the dictionary strings and column arrays the row builder reads
    function openBlock(F) {
      var dt = tlat.decode(F.dict), D, sd = F.side, i, cols = new Map(), g = F.g === 1;
      if (NONASCII.test(dt)) throw new Error('damaged block: dictionary text is not ASCII');
      D = dt.split('\0');
      if (F.sp && !g && !(F.count === 0 || D.length === F.count)) throw new Error('damaged block: dictionary count');
      if (g) { if (!tables) throw new Error('damaged file: shared tables missing'); if (!(F.count >= 0 && (F.count === 0 || D.length === F.count))) throw new Error('damaged block: dictionary count'); }
      for (i = 0; i < sd.idx.length; i++) { if (!(sd.idx[i] >= 0 && sd.idx[i] < D.length)) throw new Error('damaged block: side list index out of range'); D[sd.idx[i]] = sd.str[i]; }
      for (i = 0; i < F.cols.length; i++) { var cd = F.cols[i]; cols.set(cd[0], new KIND[cd[1]](cd[3].buffer, cd[3].byteOffset, cd[2])); }
      var skl = g && !F.kc ? [] : F.skel.split('\n');
      if (g && skl.length !== F.kc) throw new Error('damaged block: shape count');
      return { n: F.n, g: g, sp: F.sp || null, L: g ? F.count : 0, ids: new KIND[F.ids[0]](F.ids[2].buffer, F.ids[2].byteOffset, F.ids[1]), skel: skl, cols: cols, dict: D, codes: cols.get(CODES_KEY) };
    }
    // the value of top-level key index ix of one row, advancing the streams past the whole row (no objects made); undefined if the row has no such key
    function peekRow(p, ix) {
      if (p.t !== 7) { skipP(p); return undefined; }
      var kind = p.kind, cc = p.cc, subs = p.subs, n = p.n, i, c, v;
      for (i = 0; i < n; i++) {
        if (i === ix) { switch (kind[i]) { case 1: v = STRS[TI++]; break; case 8: c = cc[i]; v = c.a[c.i++]; break; case 2: c = cc[i]; v = c.a[c.i++]; break; case 3: c = cc[i]; v = c.a[c.i++] === 1; break; case 4: v = null; break; default: skipP(subs[i]); v = undefined; } continue; }
        switch (kind[i]) { case 1: TI++; break; case 8: case 2: case 3: cc[i].i++; break; case 4: break; default: skipP(subs[i]); }
      }
      return v;
    }
    function eqOff(p, ix) { if (ix < 0) return -1; for (var j = 0, o = 0; j < ix; j++) { if (p.kind[j] === 1) o++; else if (p.kind[j] === 0) return -1; } return o; }   // P13g: plain strings before key ix (-1: an object or list comes first)
    function rowsOf(b, want, eqk, eqv, rng) {
      var D = b.dict, cd = b.codes, n = cd ? cd.length : 0, E = new Array(n), i, c;
      if (b.g) { var L = b.L, GS = tables.s; for (i = 0; i < n; i++) { c = cd[i]; if ((E[i] = c < L ? D[c] : GS[c - L]) === undefined) throw new Error('damaged block: string code out of range'); } }
      else for (i = 0; i < n; i++) { if ((E[i] = D[cd[i]]) === undefined) throw new Error('damaged block: string code out of range'); }
      STRS = E; TI = 0; SPM = !!b.sp;
      var sl = b.skel, fnById = new Array(sl.length);
      for (i = 0; i < sl.length; i++) fnById[i] = planOf(sl[i]);
      var ids = b.ids, out = new Array(b.n), LK = sl.length, id, tab = b.sp, sc, GPL = SPM ? GPLS : GPLN;
      if (b.g) { var GK = tables.k;   // plans of the shared shapes this block uses, before the columns are bound (a plan registers its columns)
        for (i = 0; i < b.n; i++) { id = ids[i]; if (id >= LK && GPL[id - LK] === undefined) { if (id - LK >= GK.length) throw new Error('damaged block: shape id out of range'); GPL[id - LK] = planOf(GK[id - LK]); } } }
      if (tab) {   // every path of the table reads its own stretch of the codes; a path no shape has, two entries for one path, or a stretch not read to its end is damage
        SCOLS.forEach(function (x) { x.a = null; x.i = 0; });
        var ends = new Uint32Array(tab.length);
        for (i = 0, c = 0; i < tab.length; i++) { sc = SCOLS.get(tab[i][0]); if (!sc || sc.a !== null) throw new Error('damaged block: string path table'); sc.a = E; sc.i = c; c += tab[i][2]; ends[i] = c; }
      }
      COLS.forEach(function (c) { c.a = b.cols.get(c.h); c.i = 0; });
      if (rng === 2) {   // P13f: rows lo..hi-1 alone (eqv = [lo, hi]); the other rows are skipped, not made, and the streams are still read to their ends
        var wlo = eqv[0], whi = eqv[1], wr = new Array(Math.max(0, whi - wlo)), wp;
        for (i = 0; i < b.n; i++) { id = ids[i]; wp = id < LK ? fnById[id] : GPL[id - LK]; if (i < wlo || i >= whi) skipP(wp); else wr[i - wlo] = build(wp); }
        if (tab) for (i = 0; i < tab.length; i++) { sc = SCOLS.get(tab[i][0]); if (sc.i !== ends[i]) throw new Error('damaged block: string cells left over'); }
        return wr;
      }
      if (eqk !== undefined) {    // P13c: find the matching rows first (no objects), then build only those. P13f: rng set, eqv is [min, max] and a row matches when its number under eqk is inside (as keepRows tests)
        var planAt = function (i) { var d = ids[i]; return d < LK ? fnById[d] : GPL[d - LK]; }, sel = [], pl, ix;
        // P13g: one pass. The key's value is read where it sits without moving any cursor (a number, true/false or per-path string column at its own cursor; a plain string at TI plus the strings of the keys before it, when only plain values come before it), then the row is built or skipped. A row whose key follows an object or list falls back to the two passes below
        var one = [], ok1 = true, kk, cq, pv1;
        for (i = 0; i < b.n; i++) { pl = planAt(i); if (pl.t !== 7) { skipP(pl); continue; } if (pl.eqk !== eqk) { pl.eqk = eqk; pl.eqi = pl.keys.indexOf(eqk); pl.eqo = eqOff(pl, pl.eqi); } ix = pl.eqi; if (ix < 0) { skipP(pl); continue; }
          kk = pl.kind[ix]; if (kk === 1) { if (pl.eqo < 0) { ok1 = false; break; } pv1 = STRS[TI + pl.eqo]; } else if (kk === 8 || kk === 2) { cq = pl.cc[ix]; pv1 = cq.a[cq.i]; } else if (kk === 3) { cq = pl.cc[ix]; pv1 = cq.a[cq.i] === 1; } else if (kk === 4) pv1 = null; else pv1 = undefined;
          if (rng ? typeof pv1 === 'number' && pv1 >= eqv[0] && pv1 <= eqv[1] : pv1 === eqv) { if (want) { var o1 = b.g ? null : buildW(pl, want); one.push(o1 === null ? projectRows([build(pl)], want)[0] : o1); } else one.push(build(pl)); } else skipP(pl); }
        if (ok1) { if (tab) for (i = 0; i < tab.length; i++) { sc = SCOLS.get(tab[i][0]); if (sc.i !== ends[i]) throw new Error('damaged block: string cells left over'); } return one; }
        TI = 0; COLS.forEach(function (c) { c.i = 0; }); if (tab) for (i = 0, c = 0; i < tab.length; i++) { SCOLS.get(tab[i][0]).i = c; c += tab[i][2]; }
        for (i = 0; i < b.n; i++) { pl = planAt(i); if (pl.t !== 7) { skipP(pl); continue; } if (pl.eqk !== eqk) { pl.eqk = eqk; pl.eqi = pl.keys.indexOf(eqk); pl.eqo = eqOff(pl, pl.eqi); } ix = pl.eqi; if (ix < 0) { skipP(pl); continue; } var pv = peekRow(pl, ix); if (rng ? typeof pv === 'number' && pv >= eqv[0] && pv <= eqv[1] : pv === eqv) sel.push(i); }
        if (tab) for (i = 0; i < tab.length; i++) { sc = SCOLS.get(tab[i][0]); if (sc.i !== ends[i]) throw new Error('damaged block: string cells left over'); }
        var m = sel.length, res = new Array(m); if (!m) return res;
        TI = 0; COLS.forEach(function (c) { c.i = 0; }); if (tab) for (i = 0, c = 0; i < tab.length; i++) { SCOLS.get(tab[i][0]).i = c; c += tab[i][2]; }
        for (i = 0, c = 0; i < b.n && c < m; i++) { pl = planAt(i); if (i !== sel[c]) { skipP(pl); continue; } if (want) { var o = b.g ? null : buildW(pl, want); res[c++] = o === null ? projectRows([build(pl)], want)[0] : o; } else res[c++] = build(pl); }
        return res;
      }
      if (b.g) { for (i = 0; i < b.n; i++) { id = ids[i]; out[i] = build(id < LK ? fnById[id] : GPL[id - LK]); } if (want) out = projectRows(out, want); }   /* grouped blocks build whole rows, then keep the wanted keys */
      else if (want) { for (i = 0; i < b.n; i++) { id = fnById[ids[i]]; out[i] = buildW(id, want); if (out[i] === null) { out[i] = projectRows([build(id)], want)[0]; } } }
      else for (i = 0; i < b.n; i++) out[i] = build(fnById[ids[i]]);
      if (tab) for (i = 0; i < tab.length; i++) { sc = SCOLS.get(tab[i][0]); if (sc.i !== ends[i]) throw new Error('damaged block: string cells left over'); }
      return out;
    }
    openBlock = guard(openBlock); rowsOf = guard(rowsOf);
    return { open: openBlock, rowsOf: rowsOf, readBlock: function (bytes, want) { return rowsOf(openBlock(nestedFrames(zs, bytes)), want); }, readEq: function (bytes, want, k, v) { return rowsOf(openBlock(nestedFrames(zs, bytes)), want, k, v); }, readRange: function (bytes, lo, hi) { return rowsOf(openBlock(nestedFrames(zs, bytes)), null, null, [lo, hi], 2); }, readSel: function (bytes, want, verify, k, lo, hi) { return rowsOf(openBlock(nestedFrames(zs, bytes)), want, k, [lo, hi], true); }, assemble: function (F) { return rowsOf(openBlock(F)); } };
  }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ flat-rows block (kind 'f'): every row is an object; one presence bit plane per key, one typed column per key
  // Layout: u32 header length, JSON header, then zstd frames: meta (keys and column table), presence planes, then the frames of each column.
  // Column types: V varints (delta when sorted, zigzag otherwise, whole numbers or two-decimal numbers), B bit-packed offsets, F float64 bytes, T booleans,
  // A lists of whole numbers (link lists: lengths plus deltas), H fixed-length lowercase hex, L log templates (automatic: kept only when 5% smaller than plain and a writer-side sample shows full-line reads are not slower (templates:true skips the read check, false turns them off)), U lowercase UUID as 16 bytes, I IPv4 as 4 bytes, D block dictionary plus codes, s strings, j JSON text (anything else).
  var LV_FLAT = 2;   // B46 (owner 11.14): level 2 saves logs 0.86-0.90 of level 3 for +0.4% bytes; taxi the same time and slightly smaller
  function vlen(x) { return x < 128 ? 1 : x < 16384 ? 2 : x < 2097152 ? 3 : x < 268435456 ? 4 : x < 34359738368 ? 5 : x < 4398046511104 ? 6 : x < 562949953421312 ? 7 : 8; }
  function zz(x) { return x >= 0 ? x * 2 : -x * 2 - 1; }
  function unzz(x) { return (x % 2 === 0) ? x / 2 : -(x + 1) / 2; }
  function varints(a) {
    var n = 0, i, u, o, p = 0;
    for (i = 0; i < a.length; i++) { u = a[i]; n += 1; while (u >= 128) { n++; u = Math.floor(u / 128); } }
    o = new Uint8Array(n);
    for (i = 0; i < a.length; i++) { u = a[i]; while (u >= 128) { o[p++] = (u % 128) | 128; u = Math.floor(u / 128); } o[p++] = u; }
    return o;
  }
  // same as unvarints, into an Int32Array so list values stay small integers (packed integer arrays are cheaper to make and to read); null when a value needs 31 bits or more
  function unvarints32(b, n) {
    var out = new Int32Array(n), p = 0, i, c, u;
    for (i = 0; i < n; i++) {
      c = b[p++]; if (c < 128) { out[i] = c; continue; }
      u = c & 127; c = b[p++]; if (c < 128) { out[i] = u + c * 128; continue; }
      u += (c & 127) * 128; c = b[p++]; if (c < 128) { out[i] = u + c * 16384; continue; }
      u += (c & 127) * 16384; c = b[p++]; if (c < 128) { out[i] = u + c * 2097152; continue; }
      return null;   // 28 bits or more: leave it to the general reader
    }
    return out;
  }
  function unvarints(b, n) {
    var out = new Float64Array(n), p = 0, i, c, u, m;
    for (i = 0; i < n; i++) {
      c = b[p++]; if (c < 128) { out[i] = c; continue; }
      u = c & 127; c = b[p++]; if (c < 128) { out[i] = u + c * 128; continue; }   // two bytes: the common case for ids below 16384
      u += (c & 127) * 128; c = b[p++]; if (c < 128) { out[i] = u + c * 16384; continue; }
      u += (c & 127) * 16384; m = 2097152; do { c = b[p++]; u += (c & 127) * m; m *= 128; } while (c & 128); out[i] = u;
    }
    return out;
  }
  function bitpack(codes, w) {
    var n = codes.length, out = new Uint8Array(Math.ceil(n * w / 8) + 5), bp = 0, i, byte, sh, v;
    for (i = 0; i < n; i++) { byte = bp >> 3; sh = bp & 7; v = codes[i] << sh; out[byte] |= v & 255; if (w + sh > 8) out[byte + 1] |= (v >> 8) & 255; if (w + sh > 16) out[byte + 2] |= (v >> 16) & 255; if (w + sh > 24) out[byte + 3] |= (v >>> 24) & 255; bp += w; }
    return out.subarray(0, Math.ceil(n * w / 8));
  }
  function bitunpack(b, n, w) {
    var out = w > 16 ? new Uint32Array(n) : w > 8 ? new Uint16Array(n) : new Uint8Array(n), mask = w >= 32 ? 0xFFFFFFFF : (1 << w) - 1, bp = 0, i, byte;
    var safe = b.length >= 4 ? Math.min(n, Math.floor(((b.length - 4) * 8) / w) + 1) : 0;   // values whose 4-byte window stays inside b: no out-of-range reads in the hot loop (they slow Firefox)
    for (i = 0; i < safe; i++) { byte = bp >> 3; out[i] = ((b[byte] | (b[byte + 1] << 8) | (b[byte + 2] << 16) | (b[byte + 3] << 24)) >>> (bp & 7)) & mask; bp += w; }
    for (; i < n; i++) { byte = bp >> 3; out[i] = (((b[byte] | 0) | ((b[byte + 1] | 0) << 8) | ((b[byte + 2] | 0) << 16) | ((b[byte + 3] | 0) << 24)) >>> (bp & 7)) & mask; bp += w; }
    return out;
  }
  var HEXC = '0123456789abcdef', HEXA = new Uint8Array([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 97, 98, 99, 100, 101, 102]), HEX2 = (function () { var b = new Uint8Array(512), i; for (i = 0; i < 256; i++) { b[2 * i] = HEXA[i >> 4]; b[2 * i + 1] = HEXA[i & 15]; } return new Uint16Array(b.buffer); })(), RX_HEX = /^[0-9a-f]+$/, RX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var RX_IP = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/, RX_LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?:[^\ud800-\udbff]|^)[\udc00-\udfff]/;
  var NATIVE_WF = typeof ''.isWellFormed === 'function';
  function hexv(c) { return c < 58 ? c - 48 : c - 87; }   // '0'-'9', 'a'-'f' (the column check already proved the characters)
  function wellFormed(s) { return NATIVE_WF ? s.isWellFormed() : !RX_LONE.test(s); }
  function allOf(v, f) { for (var i = 0; i < v.length; i++) if (!f(v[i])) return false; return true; }
  function hasNegZero(x) {
    var st = [x], v, k, i;
    while (st.length) { v = st.pop(); if (typeof v === 'number') { if (v === 0 && 1 / v < 0) return true; } else if (v !== null && typeof v === 'object') { if (Array.isArray(v)) for (i = 0; i < v.length; i++) st.push(v[i]); else for (k in v) st.push(v[k]); } }
    return false;
  }
  function jsonx(x) {   // JSON text that keeps -0
    if (typeof x === 'number') return x === 0 && 1 / x < 0 ? '-0' : JSON.stringify(x);
    if (x === null || typeof x !== 'object') return JSON.stringify(x);
    var i, o = [];
    if (Array.isArray(x)) { for (i = 0; i < x.length; i++) o.push(jsonx(x[i])); return '[' + o.join(',') + ']'; }
    for (var k in x) o.push(JSON.stringify(k) + ':' + jsonx(x[k]));
    return '{' + o.join(',') + '}';
  }
  function jsonText(x) { return hasNegZero(x) ? jsonx(x) : JSON.stringify(x); }
  // ---- log templates: digit and long-hex runs become slots; the template text, template ids, pooled numeric slots and pooled text slots are separate streams
  // template slots: a run of 8 or more lowercase hex characters with at least one letter is one slot (tried first), any other number is a number slot.
  // (Trying digits first split ids like 1789c0bf1b into 1789, c, 0, bf, 1, b: 7,159 templates instead of 1 on the logs sample.)
  var RX_SLOT = /(?=[0-9a-f]{8,})[0-9a-f]*[a-f][0-9a-f]*|-?\d+/g, RX_CANON = /^(-?[1-9]\d{0,14}|0)$/;
  // auto mode only: templates can only be smaller when many values share a template, so look at up to 512 evenly spaced values first (near-unique columns skip the full pass, which cost half of the flat pack time on a 40-key set)
  function templatesPlausible(v) {
    var n = v.length, step = Math.max(1, Math.floor(n / 512)), seen = new Set(), c = 0, i;
    var ps = [];
    for (i = 0; i < n && c < 512; i += step, c++) seen.add(slotScan(v[i], ps));
    return seen.size * 2 <= c;
  }
  // RX_SLOT by hand, one pass: returns t with every slot replaced by \x01 and puts the slot texts in ps (what t.replace(RX_SLOT, '\x01') and t.match(RX_SLOT) give, without two regex runs)
  function slotScan(t, ps) {
    var n = t.length, i = 0, last = 0, out = '', c, j, h;
    ps.length = 0;
    while (i < n) {
      c = t.charCodeAt(i);
      if ((c >= 48 && c <= 57) || (c >= 97 && c <= 102)) {   // a run of 8 or more hex digits from here with a letter in it
        j = i; h = false;
        while (j < n) { c = t.charCodeAt(j); if (c >= 97 && c <= 102) h = true; else if (c < 48 || c > 57) break; j++; }
        if (h && j - i >= 8) { out += t.slice(last, i) + '\x01'; ps.push(t.slice(i, j)); i = last = j; continue; }
        c = t.charCodeAt(i);
      }
      j = c === 45 ? i + 1 : i;   // -?\d+
      if (j < n && (c = t.charCodeAt(j)) >= 48 && c <= 57) { j++; while (j < n && (c = t.charCodeAt(j)) >= 48 && c <= 57) j++; out += t.slice(last, i) + '\x01'; ps.push(t.slice(i, j)); i = last = j; continue; }
      i++;
    }
    return last ? out + t.slice(last) : t;
  }
  function templateFrames(v) {   // -> { frames, nT } or null
    var n = v.length, tmap = new Map(), tl = [], ids = new Array(n), slots = new Map(), i, k, t, id, ps = [], key, arr;
    for (i = 0; i < n; i++) {
      t = v[i]; if (t.indexOf('\x01') >= 0) return null;
      t = slotScan(t, ps);
      id = tmap.get(t); if (id === undefined) { id = tl.length; if (id > 65535) return null; tmap.set(t, id); tl.push(t); }
      ids[i] = id;
      if (ps) for (k = 0; k < ps.length; k++) { key = id * 4096 + k; if (k >= 4096) return null; arr = slots.get(key); if (!arr) { arr = []; slots.set(key, arr); } arr.push(ps[k]); }
    }
    var kinds = [], num = [], txt = [];
    slots.forEach(function (vals) {
      if (allOf(vals, function (x) { return RX_CANON.test(x); })) {
        kinds.push(1); var d = new Array(vals.length), prev = 0; for (var q = 0; q < vals.length; q++) { var x = +vals[q]; d[q] = zz(x - prev); prev = x; } num.push(varints(d));
      } else { kinds.push(0); txt.push(vals.join('\n')); }
    });
    var ib = new Uint8Array(n * 2); for (i = 0; i < n; i++) { ib[i] = ids[i] & 255; ib[n + i] = ids[i] >> 8; }
    return { frames: [te.encode(tl.join('\0')), ib, te.encode(txt.join('\0')), concat(num), new Uint8Array(kinds)], nT: tl.length };
  }
  // Rebuild of the template lines in a small wasm module (tpl4.c; build.sh makes tpl4.wasm, the string below is its base64): one pass writes every line as bytes, then one decode and one split like plain strings.
  // Linear memory is sized from the frame lengths for every call (memory.grow, never shrunk); more than 1.5 GB or no WebAssembly -> the JS path below.
  var TPLW = null, TPLB64 = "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";
  function tplw() {
    if (TPLW) return TPLW;
    if (!MODS['TPLB64']) MODS['TPLB64'] = new WebAssembly.Module(fromB64(TPLB64));
    var x = new WebAssembly.Instance(MODS['TPLB64'], {}).exports;
    return (TPLW = { x: x, heap: x.__heap_base.value });
  }
  function untemplate(n, fr) {
    if (!n) return [];
    if (typeof WebAssembly !== 'object' || fr[0].length > 8000000 || n > 4000000) return untemplateJS(n, fr);
    var f0 = fr[0], ids = fr[1], nb = fr[3], tx = fr[2], kd = fr[4], q, t, nt = 1, nm = 0;
    for (q = 0; q < f0.length; q++) { if (f0[q] === 0) nt++; else if (f0[q] === 1) nm++; }
    if (nt > 65536) return untemplateJS(n, fr);
    var tlen = new Uint32Array(nt), tmk = new Uint32Array(nt), cnt = new Uint32Array(nt);
    for (q = 0, t = 0; q < f0.length; q++) { if (f0[q] === 0) t++; else { tlen[t]++; if (f0[q] === 1) tmk[t]++; } }
    for (q = 0; q < n; q++) { t = ids[q] | (ids[n + q] << 8); if (t >= nt) return untemplateJS(n, fr); cnt[t]++; }
    var bound = n + tx.length + 16;
    for (t = 0; t < nt; t++) bound += cnt[t] * (tlen[t] - tmk[t] + tmk[t] * 21);
    var W = tplw(), o = W.heap + 15 & ~15, P = {}, end;
    function lay(name, bytes) { P[name] = o; o = (o + bytes + 15) & ~15; }
    lay('tb', f0.length + 1); lay('ib', ids.length); lay('nb', nb.length + 1); lay('tx', tx.length + 1); lay('kd', Math.max(nm, 1)); lay('out', bound);
    lay('toff', 4 * (nt + 1)); lay('sb', 4 * nt); lay('tc', 4 * nt); lay('seen', nt); lay('ms', 4 * (nt + 1)); lay('mk', 4 * Math.max(nm, 1)); lay('npos', 4 * Math.max(nm, 1)); lay('tpos', 4 * Math.max(nm, 1)); lay('acc', 8 * Math.max(nm, 1));
    end = o; if (end > 1610612736) return untemplateJS(n, fr);
    var mem = W.x.memory; if (end > mem.buffer.byteLength) mem.grow(Math.ceil((end - mem.buffer.byteLength) / 65536));
    var m8 = new Uint8Array(mem.buffer);
    m8.set(f0, P.tb); m8.set(ids, P.ib); m8.set(nb, P.nb); m8.set(tx, P.tx); m8.set(kd, P.kd);
    var r = W.x.rebuild(P.tb, f0.length, nt, P.ib, n, P.nb, P.tx, tx.length, P.kd, P.out, P.toff, P.sb, P.tc, P.seen, P.ms, P.mk, P.npos, P.tpos, P.acc);
    if (r > bound) throw new Error('LfcPack: template rebuild overran its buffer');
    return td.decode(m8.subarray(P.out, P.out + r)).split('\0');
  }
  function untemplateJS(n, fr) {
    var tl = n ? tdr.decode(fr[0]).split('\0') : [], parts = tl.map(function (t) { return t.split('\x01'); }), ids = fr[1], kinds = fr[4], tx = fr[2].length ? td.decode(fr[2]).split('\0') : [], nb = fr[3];
    var i, k, cnt = new Uint32Array(tl.length), id, first = new Uint8Array(tl.length), order = [];
    for (i = 0; i < n; i++) { id = ids[i] | (ids[n + i] << 8); cnt[id]++; if (!first[id]) { first[id] = 1; for (k = 0; k < parts[id].length - 1; k++) order.push(id * 4096 + k); } }
    var store = new Map(), np = 0, tp = 0, j, m, c, u, mul, a, vals, out = new Array(n);
    for (j = 0; j < order.length; j++) {
      c = cnt[(order[j] / 4096) | 0];
      if (kinds[j]) { vals = new Array(c); a = 0; for (m = 0; m < c; m++) { var b = nb[np++]; u = b & 127; mul = 128; while (b & 128) { b = nb[np++]; u += (b & 127) * mul; mul *= 128; } a += unzz(u); vals[m] = String(a); } }
      else vals = tx[tp++].split('\n');
      store.set(order[j], vals);
    }
    // per template: its slot value arrays, looked up once instead of once per cell
    var slotArr = new Array(tl.length), arr, s, vs, m;
    for (id = 0; id < tl.length; id++) { arr = parts[id]; vs = new Array(arr.length - 1); for (k = 1; k < arr.length; k++) vs[k - 1] = store.get(id * 4096 + k - 1); slotArr[id] = vs; }
    var seen = new Uint32Array(tl.length);
    for (i = 0; i < n; i++) {
      id = ids[i] | (ids[n + i] << 8); arr = parts[id]; vs = slotArr[id]; c = seen[id]++; m = arr.length;
      if (m === 1) { out[i] = arr[0]; continue; }
      s = arr[0];
      for (k = 1; k < m; k++) s += vs[k - 1][c] + arr[k];
      out[i] = s;
    }
    return out;
  }
  function isIdList(a) {
    if (!Array.isArray(a)) return false;
    for (var i = 0; i < a.length; i++) { var x = a[i]; if (typeof x !== 'number' || !(x >= 0 && x < 4294967296) || x % 1 !== 0 || (x === 0 && 1 / x < 0)) return false; }
    return true;
  }
  // writer-side sample check: rebuilding full lines from templates must not be slower than splitting plain strings (best of 5 on up to 8192 values, each line touched so joined strings are flattened; run only when templates are already smaller)
  var clock = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };
  function touch(a) { var x = 0, i; for (i = 0; i < a.length; i++) x += a[i].charCodeAt(0) | 0; return x; }   // reading a character flattens the joined strings, as any use of a line does
  // time fn over enough repeats to fill about 8 ms (a 1 ms browser clock then reads within about 12%, enough for a 5% margin over several rounds), per call
  function perCall(fn) {
    var reps = 1, t0, dt;
    for (;;) { t0 = clock(); for (var r = 0; r < reps; r++) fn(); dt = clock() - t0; if (dt >= 8 || reps >= 256) return dt / reps; reps *= 2; }
  }
  // the template read check (readNoSlower) times reads for at least about 48 ms, so it runs at most once per column key per session: tmplSlow is set when one column failed it
  // (other columns and later blocks and calls skip templates and stay plain), tmplPass holds the keys that passed
  // auto mode starts with tmplSlow set: the check failed on every column we measured (template reads 1.3 to 4.3 times slower than the plain layout in Chromium, Firefox, WebKitGTK and Node,
  // 2026.11.05), so it cost 115 to 155 ms of every first logs or events pack only to choose the plain layout; templates stay available with { templates: true }
  var tmplSlow = true, tmplPass = new Set();
  function templatesReadOk(v, key) {
    if (tmplSlow) return false;
    if (key !== undefined && tmplPass.has(key)) return true;
    if (readNoSlower(v)) { if (key !== undefined) tmplPass.add(key); return true; }
    tmplSlow = true; return false;
  }
  function readNoSlower(v) {
    var smp = v.length > 8192 ? v.slice(0, 8192) : v, tf = templateFrames(smp), plain, r, bt = Infinity, bp = Infinity, x;
    if (!tf) return false;
    plain = te.encode(smp.join('\0'));
    for (r = 0; r < 3; r++) {
      x = perCall(function () { touch(untemplate(smp.length, tf.frames)); }); if (r && x < bt) bt = x;
      x = perCall(function () { touch(td.decode(plain).split('\0')); }); if (r && x < bp) bp = x;
    }
    return bt <= bp * 1.05;
  }
  // a column's candidate encodings; every frame is { raw: Uint8Array } and gets compressed by the caller
  // numbers with up to 9 decimals: the smallest power of ten that turns every value into a whole number and back exactly (value = whole / scale), or 0 when there is none; the decimals are counted on up to 512 evenly spaced values and then checked on all of them (a miss counts all values once)
  function decimalsSlow(x) { var t = String(x), e = t.indexOf('.'); return e < 0 ? 0 : t.indexOf('e') >= 0 ? -1 : t.length - e - 1; }
  var P10D = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9];
  // same answer as decimalsSlow (the digits after the point in the shortest text of x), but found by trying round trips for magnitudes below 4e6 instead of formatting the number (formatting costs about 0.5 us per value)
  function decimalsOf(x) {
    var a = x < 0 ? -x : x, d, s;
    if (a < 1e21 && a === Math.floor(a)) return 0;   // a whole number below 1e21 prints without a point (this also skips the slow formatting of large whole numbers such as microsecond timestamps)
    if (a < 4e6 && a >= 1e-6) { for (d = 1; d <= 9; d++) { s = P10D[d]; if (Math.round(x * s) / s === x) return d; } }
    return decimalsSlow(x);
  }
  function scaledInts(v, scale) { var n = v.length, b = new Float64Array(n), i, x; for (i = 0; i < n; i++) { x = Math.round(v[i] * scale); if (!(Math.abs(x) < 9007199254740992 / 8 && x / scale === v[i])) return null; b[i] = x; } return b; }
  var DS_INTS = null;   // the whole numbers of the column decimalScale just accepted (so the caller does not compute them again)
  function decimalScale(v) {
    var n = v.length, st = Math.max(1, Math.floor(n / 512)), d = 0, i, q, pass, sc;
    for (pass = 0; pass < 2; pass++) {
      d = 0;
      for (i = 0; i < n; i += pass ? 1 : st) { q = decimalsOf(v[i]); if (q < 0 || q > 9) return 0; if (q > d) d = q; }
      sc = Math.pow(10, d); if (d && (DS_INTS = scaledInts(v, sc))) return sc;
      if (pass === 0 && st === 1) return 0;
    }
    return 0;
  }
  // decimalScale for a typed column given to the encoder (n >= NK_MIN): the same answer, but the whole-number check is one pass in the number kernel's memory (scaleints) and the whole numbers stay there as a view (DS_INTS) for the kernel run, so no array of n doubles is built and copied. Valid only until the kernel's memory grows.
  function decimalScaleW(v) {
    var n = v.length, K;
    if (!(v instanceof Float64Array) || n < NK_MIN || !(K = nkw()).x.scaleints) return decimalScale(v);
    var st = Math.max(1, Math.floor(n / 512)), d, i, q, pass, sc, X, mem;
    for (pass = 0; pass < 2; pass++) {
      d = 0;
      if (pass && K.x.maxdec) {   // since 0.26.6 the full pass runs in the kernel (maxdec: the same digit counts as decimalsOf); values it cannot decide come back here one at a time
        K = nkLoad(v, n); var dr = new Float64Array(K.x.memory.buffer, (K.heap + n * 8 + 7) & ~7, 1);   // the kernel's result slot, free until numcol
        for (i = 0; i < n; i++) { dr[0] = d; i = K.x.maxdec(K.heap, n, i, dr.byteOffset); d = dr[0]; if (i >= n) break; q = decimalsOf(v[i]); if (q < 0 || q > 9) return 0; if (q > d) d = q; } }
      else for (i = 0; i < n; i += pass ? 1 : st) { q = decimalsOf(v[i]); if (q < 0 || q > 9) return 0; if (q > d) d = q; }
      sc = Math.pow(10, d);
      if (d) {
        K = nkLoad(v, n); mem = K.x.memory; X = (K.heap + n * 40 + 512 + 7) & ~7;
        if (X + n * 8 + 229536 > mem.buffer.byteLength) mem.grow(Math.ceil((X + n * 8 + 229536 - mem.buffer.byteLength) / 65536));   // + numcolc's tables past them (nkRun reads them in place)
        if (K.x.scaleints(K.heap, n, sc, X)) { DS_INTS = new Float64Array(mem.buffer, X, n); return sc; }
      }
      if (pass === 0 && st === 1) return 0;
    }
    return 0;
  }
  // Choosing a column's layout: each candidate's compressed size is estimated, and only the winner is compressed in full. A frame of 64 KB or less is compressed exactly (that result is
  // kept); a longer one is estimated from 4 evenly spaced 16 KB slices, scaled up and capped at its raw size. When the best two estimates are within 2% of each other both are compressed in
  // full and the smaller is kept (a tie goes to the candidate tried first), so a close call is always decided exactly. Same file format; a column's pick can differ from an exact pick only
  // when the estimates were more than 2% apart yet wrong.
  // since 0.14.6: a frame that two layout candidates share (the dictionary's label bytes) is compressed once; the same frame object, level and compressor give the same bytes
  var Z_MEMO = typeof WeakMap === 'function' ? new WeakMap() : null;
  function zMemo(zs, f, level) { var m = Z_MEMO && Z_MEMO.get(f); if (m && m.zs === zs && m.lv === level) return m.c; var c = zs.compress(f, level); if (Z_MEMO) Z_MEMO.set(f, { zs: zs, lv: level, c: c }); return c; }
  function sizeOf(zs, level, fr) {
    var t = 0, z = [], exact = true, q, f, L, c, k, o, s, K = 4, sl = 16384;
    for (q = 0; q < fr.length; q++) {
      f = fr[q]; L = f.length;
      if (L <= 65536) { c = zMemo(zs, f, level); if (c.length < L) { z.push([L, c, 1]); t += c.length; } else { z.push([L, f, 0]); t += L; } }
      else { exact = false; s = new Uint8Array(K * sl); for (k = 0; k < K; k++) { o = Math.floor((L - sl) * k / (K - 1)) & ~7; s.set(f.subarray(o, o + sl), k * sl); } c = zs.compress(s, level); t += Math.min(L, Math.ceil(c.length * L / s.length)); }
    }
    return { size: t, z: exact ? z : null };
  }
  function addCand(zs, level, best, t, p, fr, n, st) {   // -> the new best (it carries the runner-up in .next)
    var e = sizeOf(zs, level, fr), c = { lv: level, t: t, p: p, fr: fr, z: e.z, size: e.size, n: n, st: st, next: null, ord: best ? best.cnt : 0, cnt: best ? best.cnt + 1 : 1 };
    if (!best) return c;
    best.cnt = c.cnt;
    if (e.size < best.size) { c.next = best; return c; }
    if (!best.next || e.size < best.next.size) best.next = c;
    return best;
  }
  function fullOf(zs, level, c) {
    var t = 0, z = [], q, f, k;
    if (c.z) return c;
    if (c.lv !== undefined) level = c.lv;
    for (q = 0; q < c.fr.length; q++) { f = c.fr[q]; k = zs.compress(f, level); if (k.length < f.length) { z.push([f.length, k, 1]); t += k.length; } else { z.push([f.length, f, 0]); t += f.length; } }
    c.z = z; c.size = t; return c;
  }
  function settle(zs, level, best) {   // the chosen candidate with its real frames
    var b = best, r, o;
    if (!b || !b.fr) return b;
    r = b.next;
    if (r && r.size <= b.size * 1.02 && (!b.z || !r.z)) { fullOf(zs, level, b); fullOf(zs, level, r); if (r.size < b.size || (r.size === b.size && r.ord < b.ord)) b = r; }
    else fullOf(zs, level, b);
    if ((b.t === 's' || b.t === 'D') && !(b.p && b.p.sh)) { b.r0 = b.fr[0]; b.dl = b.fr.dl; }   // NX A: the uncompressed values (or labels), for the block filter
    b.fr = null; b.next = null; return b;
  }
  // 'W' (since 0.11.0): a text column whose every cell is a date-time written "YYYY-MM-DDTHH:MM:SS.mmm" (f 0) or "YYYY-MM-DDTHH:MM:SS" (f 1), a real calendar date in years 1970 to 9999, no nulls. Stored as the epoch
  // milliseconds (whole numbers, the number layouts V/B/F) and rebuilt as the same text, so it reads back identical. Anything else is written as before.
  var DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function dig(x, i, k) { var r = 0, c; for (; k > 0; k--, i++) { c = x.charCodeAt(i) - 48; if (c < 0 || c > 9) return -1; r = r * 10 + c; } return r; }
  function dateParts(y, mo, d, h, mi, se, ms) {   // -> epoch ms (1970 on), or NaN if the parts are not a real date-time
    if (!(y >= 1970) || mo < 1 || mo > 12 || d < 1 || h < 0 || h > 23 || mi < 0 || mi > 59 || se < 0 || se > 59 || ms < 0) return NaN;
    if (d > DIM[mo - 1] + (mo === 2 && (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 1 : 0)) return NaN;
    var yy = mo <= 2 ? y - 1 : y, era = Math.floor(yy / 400), yoe = yy - era * 400, doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1, doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return (((era * 146097 + doe - 719468) * 24 + h) * 60 + mi) * 60000 + se * 1000 + ms;
  }
  // The date forms (the W column's f): bit 1 (value 1) = no fraction, bit 2 (value 2) = a space between the date and the time instead of T, bit 4 = six fraction digits stored as whole microseconds (years up to 2255); f 0 = T and .mmm, 1 = T only, 2 = space and .mmm, 3 = space only, 4 = T and .uuuuuu, 6 = space and .uuuuuu. The values are epoch milliseconds, or microseconds for 4 and 6.
  function dateW(f) { return f & 4 ? 26 : f & 1 ? 19 : 23; }
  function dateForm(len, s10) { var f = len === 19 ? 1 : len === 23 ? 0 : len === 26 ? 4 : -1; return f < 0 ? -1 : s10 === 84 ? f : s10 === 32 ? f | 2 : -1; }
  var DM_KEY = -1, DM_DAYS = 0;   // the last year-month-day seen by dateMs and its day number (a column of timestamps mostly repeats the day, so the calendar arithmetic runs once per day)
  function dateMs(x, f) {   // -> the epoch value (ms, or us for forms 4 and 6), or NaN if x is not exactly that form
    if (x.length !== dateW(f) || x.charCodeAt(4) !== 45 || x.charCodeAt(7) !== 45 || x.charCodeAt(10) !== (f & 2 ? 32 : 84) || x.charCodeAt(13) !== 58 || x.charCodeAt(16) !== 58 || (!(f & 1) && x.charCodeAt(19) !== 46)) return NaN;
    var u = f & 4, fr = 0, c, k, i;
    if (!(f & 1)) { for (k = u ? 6 : 3, i = 20; k > 0; k--, i++) { c = x.charCodeAt(i) - 48; if (c < 0 || c > 9) return NaN; fr = fr * 10 + c; } }
    var a = x.charCodeAt(0) - 48, b = x.charCodeAt(1) - 48, c2 = x.charCodeAt(2) - 48, d3 = x.charCodeAt(3) - 48, mo = (x.charCodeAt(5) - 48) * 10 + x.charCodeAt(6) - 48, dd = (x.charCodeAt(8) - 48) * 10 + x.charCodeAt(9) - 48;
    var h = (x.charCodeAt(11) - 48) * 10 + x.charCodeAt(12) - 48, mi = (x.charCodeAt(14) - 48) * 10 + x.charCodeAt(15) - 48, se = (x.charCodeAt(17) - 48) * 10 + x.charCodeAt(18) - 48;
    // every digit is checked once, together: a non-digit makes one of the 0..9 tests fail (the pairs above can hide a +/- cancel, so the digits are tested one by one)
    var q = x.charCodeAt(5) - 48, r2 = x.charCodeAt(6) - 48, s8 = x.charCodeAt(8) - 48, s9 = x.charCodeAt(9) - 48, h1 = x.charCodeAt(11) - 48, h2 = x.charCodeAt(12) - 48, m1 = x.charCodeAt(14) - 48, m2 = x.charCodeAt(15) - 48, e1 = x.charCodeAt(17) - 48, e2 = x.charCodeAt(18) - 48;
    if (a < 0 || a > 9 || b < 0 || b > 9 || c2 < 0 || c2 > 9 || d3 < 0 || d3 > 9 || q < 0 || q > 9 || r2 < 0 || r2 > 9 || s8 < 0 || s8 > 9 || s9 < 0 || s9 > 9 || h1 < 0 || h1 > 9 || h2 < 0 || h2 > 9 || m1 < 0 || m1 > 9 || m2 < 0 || m2 > 9 || e1 < 0 || e1 > 9 || e2 < 0 || e2 > 9) return NaN;
    if (h > 23 || mi > 59 || se > 59) return NaN;
    var y = a * 1000 + b * 100 + c2 * 10 + d3, key = (y * 100 + mo) * 100 + dd, days;
    if (key === DM_KEY) days = DM_DAYS;
    else {
      var t0 = dateParts(y, mo, dd, 0, 0, 0, 0); if (t0 !== t0) return NaN;
      days = t0 / 86400000; DM_KEY = key; DM_DAYS = days;
    }
    var t = ((days * 24 + h) * 60 + mi) * 60000 + se * 1000 + (u ? 0 : fr);
    if (!u) return t; t = t * 1000 + fr; return t <= 9007199254740991 ? t : NaN;
  }
  function digB(b, i, k) { var r = 0, c; for (; k > 0; k--, i++) { c = b[i] - 48; if (c < 0 || c > 9) return -1; r = r * 10 + c; } return r; }
  function dateAt(b, o, f) {   // one date-time (19, 23 or 26 bytes by the form f) at o -> the epoch value (ms, or us for forms 4 and 6), or NaN
    if (b[o + 4] !== 45 || b[o + 7] !== 45 || b[o + 10] !== (f & 2 ? 32 : 84) || b[o + 13] !== 58 || b[o + 16] !== 58 || (!(f & 1) && b[o + 19] !== 46)) return NaN;
    var u = f & 4, fr = f & 1 ? 0 : digB(b, o + 20, u ? 6 : 3); if (!(fr >= 0)) return NaN;
    var t = dateParts(digB(b, o, 4), digB(b, o + 5, 2), digB(b, o + 8, 2), digB(b, o + 11, 2), digB(b, o + 14, 2), digB(b, o + 17, 2), u ? 0 : fr);
    if (!u) return t; t = t * 1000 + fr; return t <= 9007199254740991 ? t : NaN;
  }
  // The same answer as a Set of the values, from an open-addressing table over the double's two 32-bit halves (-0 and 0 count as one value, as does NaN; 8 to 12 times faster than the Set on 100,000 dates in Node 22): a Float64Array takes the table, anything else the Set
  function dateMany(a, n) {
    var half = n >> 1, i;
    if (!(a instanceof Float64Array) || n < 64) { var h = new Set(); for (i = 0; i < n; i++) { h.add(a[i]); if (h.size > half) return true; } return false; }
    var sz = 16, tab, u, cnt = 0, lo, hi, x, q, j;
    while (sz < (half + 2) * 2) sz <<= 1;
    tab = new Int32Array(sz).fill(-1); u = new Uint32Array(a.buffer, a.byteOffset, n * 2);
    for (i = 0; i < n; i++) {
      x = a[i]; if (x === 0) { lo = 0; hi = 0; } else if (x !== x) { lo = 0; hi = 2146959360; } else { lo = u[2 * i]; hi = u[2 * i + 1]; }
      q = Math.imul(lo, 0x9E3779B1) ^ Math.imul(hi, 0x85EBCA77); q = (q ^ (q >>> 15)) & (sz - 1);
      for (;;) { j = tab[q]; if (j < 0) { tab[q] = i; if (++cnt > half) return true; break; } if (x === a[j] || (x !== x && a[j] !== a[j])) break; q = (q + 1) & (sz - 1); }
    }
    return false;
  }   // more than n / 2 distinct values: fewer would be written as a dictionary
  function dateNumsB(b, n) {   // b: n values joined by 0 bytes (ASCII), more than n / 2 distinct (the caller knows) -> { f, a } or null
    if (n < 2) return null;
    var f = b.length === n * 20 - 1 ? 1 : b.length === n * 24 - 1 ? 0 : b.length === n * 27 - 1 ? 4 : -1, w, a, i, o, t; if (f < 0 || (b[10] !== 84 && b[10] !== 32)) return null; if (b[10] === 32) f |= 2; w = dateW(f) + 1;
    a = new Float64Array(n);
    for (i = 0, o = 0; i < n; i++, o += w) { if (i < n - 1 && b[o + w - 1] !== 0) return null; t = dateAt(b, o, f); if (!(t >= 0)) return null; a[i] = t; }
    return { f: f, a: a };
  }
  function dateNumsBC(B, S, E, a0, n) {   // a text column as bytes plus offsets -> { f, a } or null (also null when fewer than n / 2 + 1 values differ)
    if (n < 2) return null;
    var f = dateForm(E[a0] - S[a0], B[S[a0] + 10]), w = dateW(f), arr = new Float64Array(n), i, t; if (f < 0) return null;
    if (n >= 1024) {   // B72: three windows (start, middle, end) of 256 values; when each holds at most 60% distinct values the column cannot pass the more-than-half rule worth taking, so the full parse is skipped (a column of 15 distinct dates cost +51% to refuse, a 46% distinct one +54%)
      var wi, wo, wj, ws, lo = [0, (n >> 1) - 128, n - 256], dist = 0, sd;
      for (wi = 0; wi < 3; wi++) { wo = lo[wi]; sd = new Set(); for (wj = 0; wj < 256; wj++) { if (E[a0 + wo + wj] - S[a0 + wo + wj] !== w) return null; ws = dateAt(B, S[a0 + wo + wj], f); if (!(ws >= 0)) return null; sd.add(ws); } if (sd.size * 5 > 256 * 3) dist = 1; }
      if (!dist) return null;
    }
    for (i = 0; i < n; i++) { if (E[a0 + i] - S[a0 + i] !== w) return null; t = dateAt(B, S[a0 + i], f); if (!(t >= 0)) return null; arr[i] = t; }
    return dateMany(arr, n) ? { f: f, a: arr } : null;
  }
  function p2(v) { return v < 10 ? '0' + v : '' + v; }
  function dateText(t, f) {
    var ms = t % 1000, s = (t - ms) / 1000, sec = s % 60, m = (s - sec) / 60, min = m % 60, hq = (m - min) / 60, h = hq % 24, z = (hq - h) / 24 + 719468, era = Math.floor(z / 146097), doe = z - era * 146097,
      yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365), y = yoe + era * 400, doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153),
      d = doy - Math.floor((153 * mp + 2) / 5) + 1, mo = mp < 10 ? mp + 3 : mp - 9; if (mo <= 2) y++;
    return y + '-' + p2(mo) + '-' + p2(d) + 'T' + p2(h) + ':' + p2(min) + ':' + p2(sec) + (f ? '' : '.' + (ms < 10 ? '00' : ms < 100 ? '0' : '') + ms);
  }
  var P2 = new Uint8Array(200); for (var pi = 0; pi < 100; pi++) { P2[pi * 2] = 48 + ((pi / 10) | 0); P2[pi * 2 + 1] = 48 + (pi % 10); }
  function dateCol(nums, n, f, raw) {   // the text of n epoch-millisecond values: the digits go into one byte buffer (the calendar day is worked out once per day), decoded and cut once
    var sc = f & 8 ? (f & 4 ? 1e6 : 1000) : 1; f &= 7;   // form bit 8 (since 0.12.3): the stored numbers are whole seconds, the text needs them times 1,000 (times 1,000,000 for the six-digit forms)
    if (f !== 0 && f !== 1 && f !== 2 && f !== 3 && f !== 4 && f !== 6) throw new Error('damaged block: unknown date form');
    var X = BD_DEC && n >= 512 ? bdx() : null;
    if (X && X.datefmt) {   // the digits are written in WebAssembly (bdec.wasm, datefmt); a value outside the date range makes it stop and the JavaScript loop below refuses the block
      var ww = dateW(f) + 1, L = bdLay([n * 8, n * ww]), mem = bdMem(L.end), put = new Float64Array(mem, L.at[0], n), ii;
      for (ii = 0; ii < n; ii++) put[ii] = nums[ii] * sc;
      if (X.datefmt(L.at[0], n, f, L.at[1]) === 0) return raw ? { b: new Uint8Array(X.memory.buffer, L.at[1], n * ww - 1).slice(), w: ww } : tdr.decode(new Uint8Array(X.memory.buffer, L.at[1], n * ww - 1)).split('\0');
    }
    var w = dateW(f), u = f & 4, us = 0, buf = new Uint8Array(n * (w + 1)), o = 0, i, t, day, lastDay = -1, rem, ms, sod, hh, mm, ss, x, y = 0, mo = 0, d = 0, ymd0 = 0, ymd1 = 0, ymd2 = 0, ymd3 = 0, ymd5 = 0, ymd6 = 0, ymd8 = 0, ymd9 = 0;
    for (i = 0; i < n; i++, o += w + 1) {
      t = nums[i] * sc; if (!(t >= 0 && t <= (u ? 9007199254740991 : 253402300799999) && t % 1 === 0)) throw new Error('damaged block: date out of range');
      if (u) { us = t % 1000; t = (t - us) / 1000; }
      day = Math.floor(t / 86400000);
      if (day !== lastDay) { lastDay = day; var z = day + 719468, era = Math.floor(z / 146097), doe = z - era * 146097, yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365), doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153);
        y = yoe + era * 400; d = doy - Math.floor((153 * mp + 2) / 5) + 1; mo = mp < 10 ? mp + 3 : mp - 9; if (mo <= 2) y++;
        ymd0 = 48 + ((y / 1000) | 0); ymd1 = 48 + (((y / 100) | 0) % 10); ymd2 = 48 + (((y / 10) | 0) % 10); ymd3 = 48 + (y % 10); ymd5 = 48 + ((mo / 10) | 0); ymd6 = 48 + (mo % 10); ymd8 = 48 + ((d / 10) | 0); ymd9 = 48 + (d % 10); }
      buf[o] = ymd0; buf[o + 1] = ymd1; buf[o + 2] = ymd2; buf[o + 3] = ymd3; buf[o + 4] = 45; buf[o + 5] = ymd5; buf[o + 6] = ymd6; buf[o + 7] = 45; buf[o + 8] = ymd8; buf[o + 9] = ymd9; rem = (t - day * 86400000) | 0; ms = rem % 1000; sod = (rem - ms) / 1000; hh = (sod / 3600) | 0; mm = ((sod - hh * 3600) / 60) | 0; ss = sod - hh * 3600 - mm * 60;
      buf[o + 10] = f & 2 ? 32 : 84; buf[o + 11] = P2[hh * 2]; buf[o + 12] = P2[hh * 2 + 1]; buf[o + 13] = 58; buf[o + 14] = P2[mm * 2]; buf[o + 15] = P2[mm * 2 + 1]; buf[o + 16] = 58; buf[o + 17] = P2[ss * 2]; buf[o + 18] = P2[ss * 2 + 1];
      if (!(f & 1)) { x = (ms / 100) | 0; ms -= x * 100; buf[o + 19] = 46; buf[o + 20] = 48 + x; buf[o + 21] = P2[ms * 2]; buf[o + 22] = P2[ms * 2 + 1]; if (u) { x = (us / 100) | 0; us -= x * 100; buf[o + 23] = 48 + x; buf[o + 24] = P2[us * 2]; buf[o + 25] = P2[us * 2 + 1]; } }
      buf[o + w] = 0;
    }
    return raw ? { b: buf.slice(0, o - 1), w: w + 1 } : n ? tdr.decode(buf.subarray(0, o - 1)).split('\0') : [];
  }
  var DATES_LOG = null;   // while a read asks for dates: 'numbers', the date columns it decoded as { a: Float64Array, f: form }
  function setDatesLog(l) { var o = DATES_LOG; DATES_LOG = l; return o; }
  // text: 'bytes' (since 0.14.0): plain text columns come back as { bytes, start, end } and dictionary columns as { kind: 'dict', labels: { bytes, start, end }, ids }, the shapes packBlock takes, with no JavaScript string built per value; other text layouts (templates, hex, dates as text, columns with empty cells stored as nulls) still come back as strings; dictionary columns that use a shared label table share one read-only labels object
  var TEXT_BYTES = false;
  function setTextBytes(v) { var o = TEXT_BYTES; TEXT_BYTES = v; return o; }
  function cutNul(u, n) {   // u: n values joined by 0 bytes -> { bytes (a copy), start, end }
    var b = u.slice(), start, end, pos = 0, i, k, len = b.length, K, X, p, bp, sp, ep, buf, c;
    if (n > 1 && len >= 8192 && hasSimd()) {   // since 0.14.9: one 16-byte-at-a-time pass in wasm (nulpos in flatscan.c) finds every cut, about 5 times faster than one indexOf per value
      try {
        K = sdw(); X = K.x; p = K.heap; bp = p; p = (p + len + 31) & ~15; sp = p; p = (p + n * 4 + 15) & ~15; ep = p; p = (p + n * 4 + 15) & ~15;
        if (X.nulpos && p <= 1610612736) {
          if (p > X.memory.buffer.byteLength) X.memory.grow(Math.ceil((p - X.memory.buffer.byteLength) / 65536));
          buf = X.memory.buffer; new Uint8Array(buf, bp, len).set(b); c = X.nulpos(bp, len, sp, ep, n - 1);
          if (c < n - 1) throw new Error('damaged block: text column cut off');
          start = new Int32Array(buf, sp, n).slice(); end = new Int32Array(buf, ep, n).slice(); start[0] = 0; end[n - 1] = len;
          return { bytes: b, start: start, end: end };
        }
      } catch (e) { if (e && /damaged block/.test(e.message)) throw e; }
    }
    start = new Int32Array(n); end = new Int32Array(n);
    for (i = 0; i < n; i++) { k = i === n - 1 ? len : b.indexOf(0, pos); if (k < 0) throw new Error('damaged block: text column cut off'); start[i] = pos; end[i] = k; pos = k + 1; }
    return { bytes: b, start: start, end: end };
  }
  function dictBytes(frames, n, p) {
    var u = frames[0], nl = 1, k, ids, lb;
    if (p.sh) { lb = labBytesOf(p.sh); nl = lb.start.length; } else { k = u.indexOf(0); while (k >= 0) { nl++; k = u.indexOf(0, k + 1); } lb = cutNul(u, nl); }
    ids = p.w ? bitunpack(frames[1], n, p.w) : p.wide ? new Uint16Array(frames[1].buffer.slice(frames[1].byteOffset, frames[1].byteOffset + n * 2)) : frames[1].slice(0, n);
    if (ids instanceof Uint32Array) ids = new Int32Array(ids.buffer);
    for (k = 0; k < n; k++) if (ids[k] >= nl) throw new Error('damaged block: dictionary code out of range');
    return { kind: 'dict', labels: lb, ids: ids };
  }
  function dateFmt(f) { return 'YYYY-MM-DD' + (f & 2 ? ' ' : 'T') + 'HH:MM:SS' + (f & 1 ? '' : f & 4 ? '.ffffff' : '.fff'); }
  function dateNums(v, n) {   // -> { f, a } or null
    if (n < 2 || typeof v[0] !== 'string') return null;
    var f = dateForm(v[0].length, v[0].charCodeAt(10)), a = new Float64Array(n), i, t; if (f < 0) return null;
    for (i = 0; i < n; i++) { if (typeof v[i] !== 'string') return null; t = dateMs(v[i], f); if (!(t >= 0)) return null; a[i] = t; }
    return dateMany(a, n) ? { f: f, a: a } : null;
  }
  // since 0.15.0: while a column summary is being made, every number and date column the writer reads leaves its part here per block (SUMCAP.cols[key][first row], blockStats), so the summary needs no pass of its own
  var SUMCAP = null, SUMA = 0;
  function sumCapDates(key, a, f) { var e = blockStats(a, a.length, SUMA, SUMCAP.R); e.u = f & 4; capPut(SUMCAP, key, e); }   // six-digit forms hold microseconds (scaled when merged)
  var WMARK = 0, W3MARK = 0;   // count the date columns written (WMARK), and those in a space-separated or six-digit form (W3MARK), so a pack call can tell whether its file needs format minor 2 or 3
  function dateWrap(dn, zs, level, key) {   // the date numbers as the best number layout, as one 'W' column; null if the number layouts did not get a typed column
    var a = dn.a, nn = a.length, D = dn.f & 4 ? 1e6 : 1000, i, f = dn.f, b;
    if (SUMCAP && typeof key === 'string') sumCapDates(key, a, f);
    for (i = 0; i < nn && a[i] % D === 0; i++);
    if (i === nn && nn > 0) { b = new Float64Array(nn); for (i = 0; i < nn; i++) b[i] = a[i] / D; a = b; f |= 8; }   // every value a whole number of seconds (taxi timestamps, plain YYYY-MM-DDTHH:MM:SS): store seconds, 4 bytes where the text form needs 8
    var wi = settle(zs, level, encodeColumn0(a, zs, level, 0, undefined, key, { nz: 0, ai: 1 }));
    if (!wi || !(wi.t === 'V' || wi.t === 'B' || wi.t === 'F' || wi.t === 'M')) return null;
    WMARK++; if (f >= 2) W3MARK++; return { t: 'W', p: { t: wi.t, p: wi.p, f: f }, n: wi.n, z: wi.z, size: wi.size, st: wi.st };
  }
  // 'M' (since 0.27.0): a number column stored in memory-compression's number format (V3: runs, a dictionary, decimals, multiples or lookback per page, then bins and tANS; src/mcv3.js is built from
  // modules/memory-compression/src/v3.js, so both modules write and read the same bytes). One frame: the V3 column bytes. Tried for columns of M_MIN values or more; kept only when smaller, like every candidate
  var MMARK = 0;   // counts the blocks' M columns (also inside N and W), so a pack call can mark its file format minor 5
  var M_MIN = 256, M_ON = !(typeof globalThis !== 'undefined' && globalThis.__NOM);
  function mWant(n, best) { return M_ON && n >= M_MIN && !!best; }
  function tryMCand(cand, values, n) {
    var frame;
    try { frame = MCV3.pack(values); } catch (e) { return; }
    cand('M', {}, [frame], n);
  }
  function colM(u, n) {
    var p = 0, cnt, mk, P, o, k;
    function vi() { var v = 0, mul = 1, c, q = 0; do { if (p >= u.length || q++ > 7) throw new Error('damaged block: M column cut off'); c = u[p++]; v += (c & 127) * mul; mul *= 128; } while (c & 128); return v; }
    cnt = vi(); mk = vi(); if (cnt !== n || mk !== MCV3.MARK) throw new Error('damaged block: M column header');
    P = MCV3.open(u, p, n); o = new Float64Array(n);
    for (k = 0; k < P.at.length; k++) MCV3.page(u, P, k, o);
    return o;
  }
  function encodeColumn(v, zs, level, tmode, sj, key) {
    var nb = nullBest(v, zs, level, tmode, key); if (nb) return nb;
    if (DATE_MODE) { var dn = dateNums(v, v.length), w = dn && dateWrap(dn, zs, level, key); if (w) return w; }
    return settle(zs, level, encodeColumn0(v, zs, level, tmode, sj, key));
  }
  var DATE_MODE = !(typeof globalThis !== 'undefined' && globalThis.__NODATE);
  // research prototype (null plane, type N): a column whose values are one scalar kind plus some nulls keeps the typed encoding of its non-null values, plus one bit plane that marks the nulls
  var NMARK = 0;   // counts the null-plane (N) columns written, so a pack call can tell whether its file needs format minor 1
  var NULL_MODE = (typeof globalThis !== 'undefined' && globalThis.__NULLMODE) || 'plane';
  // B13 fused pass: a column of numbers and nulls in one scan: the null bit plane, the numbers in a Float64Array, and what the number encoder would otherwise scan for (negative zero, whole numbers). undefined: some value is not a number or null, or there is no null or no number
  var NN_FLAGS = [0, 0];
  function nullNumbers(v, n) {
    var nn = new Float64Array(n), pl = new Uint8Array((n + 7) >> 3), m = 0, i, x, nz = 0, ai = 1;
    for (i = 0; i < n; i++) {
      x = v[i];
      if (x === null) pl[i >> 3] |= 1 << (i & 7);
      else if (typeof x === 'number') { nn[m++] = x; if (ai && !(x % 1 === 0 && x < 1125899906842624 && x > -1125899906842624)) ai = 0; if (x === 0 && 1 / x < 0) nz = 1; }
      else return undefined;
    }
    if (m === 0 || m === n) return undefined;
    NN_FLAGS[0] = nz; NN_FLAGS[1] = ai;
    return { nn: nn.subarray(0, m), pl: pl, m: m, nz: nz, ai: ai };
  }
  function nullNumBest(fz, v, n, zs, level, tmode, key) {
    var inner = settle(zs, level, encodeColumn0(fz.nn, zs, level, tmode, undefined, key, fz));
    if (inner.t === 'j') return null;
    var pl = fz.pl, pz = zs.compress(pl, level), pzz = pz.length < pl.length ? [pl.length, pz, 1] : [pl.length, pl, 0], size = pzz[1].length, i;
    for (i = 0; i < inner.z.length; i++) size += inner.z[i][1].length;
    if (NULL_MODE === 'both') { var j = settle(zs, level, encodeColumn0(v, zs, level, tmode, undefined, key)); if (j.size <= size) return j; }
    NMARK++; return { t: 'N', p: { t: inner.t, p: inner.p, m: fz.m }, n: n, z: [pzz].concat(inner.z), size: size, nn: fz.nn, r0: inner.r0, dl: inner.dl };
  }
  function nullBest(v, zs, level, tmode, key) {
    var n = v.length, i, x, k = null, m = 0, kind;
    if (NULL_MODE === 'off') return null;
    if (n > 1 && typeof v === 'object' && v[0] !== undefined) { var fz = nullNumbers(v, n); if (fz !== undefined) return nullNumBest(fz, v, n, zs, level, tmode, key); }
    for (i = 0; i < n; i++) { x = v[i]; if (x === null) continue; kind = typeof x; if (kind !== 'number' && kind !== 'boolean' && kind !== 'string') return null; if (k === null) k = kind; else if (k !== kind) return null; m++; }
    if (k === null || m === n) return null;
    var nn = new Array(m), pl = new Uint8Array((n + 7) >> 3); for (i = 0, m = 0; i < n; i++) { if (v[i] === null) pl[i >> 3] |= 1 << (i & 7); else nn[m++] = v[i]; }
    var inner = settle(zs, level, encodeColumn0(nn, zs, level, tmode, undefined, key));
    if (inner.t === 'j') return null;
    var pz = zs.compress(pl, level), pzz = pz.length < pl.length ? [pl.length, pz, 1] : [pl.length, pl, 0];
    var size = pzz[1].length; for (i = 0; i < inner.z.length; i++) size += inner.z[i][1].length;
    if (NULL_MODE === 'both') { var j = settle(zs, level, encodeColumn0(v, zs, level, tmode, undefined, key)); if (j.size <= size) return j; }
    NMARK++; return { t: 'N', p: { t: inner.t, p: inner.p, m: m }, n: n, z: [pzz].concat(inner.z), size: size, nn: nn, r0: inner.r0, dl: inner.dl };
  }
  // the V and B candidates of a number column held as scaled whole numbers (base), by the general writer's rules: the delta form only when its varints are not clearly longer (5%), the bit-packed form when the range is under 2^24
  function numGeneral(cand, bestOf, base, n, scale) {
    if (n >= NK_MIN) { var R = nkRun(base, n, 0, NKD.want && !NKD.res ? scale : 0, true), a = R.a, dd = R.d, bb = R.b, mn0 = R.mn, w0 = R.w;
      if (a) cand('V', { mono: R.mono, scale: scale }, [a]);
      if (dd) cand('V', { mono: false, scale: scale, delta: true }, [dd]);
      if (bb) cand('B', { mn: mn0, w: w0, scale: scale }, [bb]);
      nkKeep(bestOf(), (a || dd || bb || {}).buffer); return; }
    numStats(base, n, NST); var mono = NST[0] === 1, mn = NST[1], mx = NST[2], d = numFirst(base, n, mono), dz2 = null, sa = 0, sb = 0;
    if (!mono && n > 1) { dz2 = numDeltaZz(base, n); sa = vlenSum(d, n); sb = vlenSum(dz2, n); }
    if (!dz2 || sa <= sb * 1.05) cand('V', { mono: mono, scale: scale }, [varintsT(d, n)]);
    if (dz2 && sb <= sa * 1.05) cand('V', { mono: false, scale: scale, delta: true }, [varintsT(dz2, n)]);
    if (mx - mn < 16777216) { var w = Math.max(1, 32 - Math.clz32(mx - mn)); cand('B', { mn: mn, w: w, scale: scale }, [bitpack(numOff(base, n, mn), w)]); }
  }
  function encodeColumn0(v, zs, level, tmode, sj, key, pre) {   // tmode: 0 off, 1 auto (read-time checked), 2 size only; sj (fast flat writer): an ASCII string column of more than n / 2 distinct values, its values joined by 0 bytes; key: the column's key, for the once-per-call template read check
    var n = v.length, i, x, best = null;
    function stored(frames) { var t = 0, z = []; for (var q = 0; q < frames.length; q++) { var c = zs.compress(frames[q], level); if (c.length < frames[q].length) z.push([frames[q].length, c, 1]); else z.push([frames[q].length, frames[q], 0]); t += z[q][1].length; } return { z: z, size: t }; }
    function cand(t, p, frames, st) { best = addCand(zs, level, best, t, p, frames, n, st); }
    if (pre || allOf(v, function (x) { return typeof x === 'number'; })) {
      var noNegZero = pre ? !pre.nz : allOf(v, function (x) { return !(x === 0 && 1 / x < 0); });
      var allInt = noNegZero && (pre ? !!pre.ai : allOf(v, function (x) { return Number.isInteger(x) && Math.abs(x) < 9007199254740992 / 8; })), scale = 1, base = null;
      if (!noNegZero) base = null; else if (allInt) base = v; else { scale = decimalScaleW(v); base = scale ? DS_INTS : null; DS_INTS = null; if (!base) { scale = 1; base = null; } }
      if (base && n > 0) {   // scaled whole numbers: the typed-array passes the fast writer uses (same candidates, same rules, same bytes)
        numGeneral(cand, function () { return best; }, base instanceof Float64Array ? base : new Float64Array(base), n, scale);
        if (n >= NK_MIN) { NKZ.v = v; NKZ.mn = NKR.mn / scale; NKZ.mx = NKR.mx / scale; }
      } else if (base) {
        var mono = base.length === 0 || base[0] >= 0, mn = Infinity, mx = -Infinity;
        for (i = 0; i < n; i++) { if (i && base[i] < base[i - 1]) mono = false; if (base[i] < mn) mn = base[i]; if (base[i] > mx) mx = base[i]; }
        var d = base.slice(); if (mono) for (i = n - 1; i > 0; i--) d[i] -= d[i - 1]; else for (i = 0; i < n; i++) d[i] = zz(d[i]);
        var dl2 = null, sa = 0, sb = 0;
        if (!mono && n > 1) { dl2 = new Array(n); dl2[0] = zz(base[0]); for (i = 1; i < n; i++) dl2[i] = zz(base[i] - base[i - 1]); for (i = 0; i < n; i++) { sa += vlen(d[i]); sb += vlen(dl2[i]); } }
        if (B18_ALLV || !dl2 || sa <= sb * 1.05) cand('V', { mono: mono, scale: scale }, [varints(d)]);   // only the variant whose varints are not clearly longer is compressed
        if (dl2 && (B18_ALLV || sb <= sa * 1.05)) cand('V', { mono: false, scale: scale, delta: true }, [varints(dl2)]);   // differences between neighbors: slowly changing values (sensors, prices, coordinates) cost far less than their absolute values
        if (mx - mn < 16777216) { var w = Math.max(1, 32 - Math.clz32(mx - mn)), off = new Array(n); for (i = 0; i < n; i++) off[i] = base[i] - mn; cand('B', { mn: mn, w: w, scale: scale }, [bitpack(off, w)]); }
      }
      if (mWant(n, best)) tryMCand(cand, v instanceof Float64Array ? v : Float64Array.from(v), n);   // zstd still takes 0.5% off some V3 frames (SBA), so the frame goes through the usual try
      if (!best || best.size > n * 4) { var f = new Float64Array(v); cand('F', {}, [new Uint8Array(f.buffer)]); }   // raw doubles are only tried when the scaled whole numbers did not already get under half of their size
      return best;
    }
    if (n && allOf(v, function (x) { return typeof x === 'boolean'; })) { var bb = new Array(n); for (i = 0; i < n; i++) bb[i] = v[i] ? 1 : 0; cand('T', {}, [bitpack(bb, 1)]); return best; }
    if (n && allOf(v, function (x) { return typeof x === 'string'; })) {
      var L = v[0].length, raw, p = 0, j;
      if (L >= 16 && L % 2 === 0 && (raw = hexRaw(v, n, L))) { cand('H', { L: L }, [raw]); return best; }   // B45: one pass checks and packs (was a regex pass, then a packing pass)
      if (L === 36 && (raw = uuidRaw(v, n))) { cand('U', {}, [raw]); return best; }   // 0.26.15: one pass checks (as RX_UUID) and packs (was a regex pass, then a packing pass)
      if ((raw = ipRaw(v, n))) {   // B45: one character pass checks (as RX_IP with parts under 256) and packs
        cand('I', {}, [raw]); return best;
      }
      var map, labels = [], codes, c, tp = n >= 16 && tmode && !(tmode === 1 && tmplSlow), cap = tp ? 2 : 4, jn = null, nD, labB = null, r59 = null, sd = 0;   // B45: when the template layout cannot be tried, the count can stop at n / 4 (all the dictionary test needs)
      if (FAST_ON && FLT !== null) level = FLT;   // fast: text frames at a faster zstd level
      if (!sj && FAST_ON && FSK && n >= 4096 && manyDistinct(v)) sj = STR_ASCII ? strAscii(v, n) : null, sj = sj || (function () { var j = strJoinOk(v, n); return j === null ? null : te.encode(j); })(), sj = sj || undefined;   // fast: a column whose first 1,024 values are nearly all different skips the dictionary count (the plain layout, as the fast flat writer does)
      if (sj) nD = (n >> 1) + 1;   // where the loop below would stop
      else if (B59 && B62 && n >= 4096 && (sd = someDistinct(v)) > 128 && sd < B62 && (codes = new Array(n), (nD = hxBig(v, n, cap, labels, codes)) >= 0)) { }   // B62 (Firefox): many, but not nearly all, distinct values: a JS table hashed on every char of a short value
      else if (B59 && n >= 4096 && (sd || (sd = someDistinct(v))) > 128 && (r59 = sdzCol(v, n, cap))) { nD = r59.D; codes = r59.codes; labB = r59.lab; jn = r59.all; }   // B59 (Firefox): the count, codes and bytes from wasm (a Map of strings costs about 5x Chromium's there)
      else if (B59 && sd > 0 && sd <= 128 && (codes = hxCodes(n), (nD = hxCount(v, n, cap, labels, codes)) >= 0)) { }   // B60
      else { labels.length = 0; map = new Map(); codes = new Array(n); for (i = 0; i < n; i++) { c = map.get(v[i]); if (c === undefined) { if (labels.length * cap > n) break; c = labels.length; map.set(v[i], c); labels.push(v[i]); } codes[i] = c; } nD = labels.length; }   // past n / 2 distinct values the column is neither a dictionary nor sharing templates cheaply, and the full count is not needed
      // B45: the check (no 0 char, well formed) runs once on one join: of every value when the plain layout is next, or of the distinct values only when the loop above saw them all (a dictionary), which is the same test
      var sOk = !!sj || !!r59; if (!sOk) { if (nD * 4 > n || nD >= 65536) { jn = STR_ASCII ? strAscii(v, n) : null; if (jn === null) { jn = strJoinOk(v, n); if (jn !== null) jn = te.encode(jn); } sOk = jn !== null; } else sOk = strJoinOk(labels, nD) !== null; }
      if (sOk) {   // sj: ASCII without 0 bytes, so well formed
        if (nD * 4 > n || nD >= 65536) cand('s', {}, dlOf([sj || jn], nD));   // a dictionary this small is the smaller layout; skip compressing the plain one as well
        // once the read check has failed (auto mode) the template layout can no longer win, so it is not built
        if (n >= 16 && nD * 2 > n && tmode && !(tmode === 1 && tmplSlow) && (tmode === 2 || templatesPlausible(v))) { var tf = tplBytes(sj || jn, n); if (tf === undefined) tf = templateFrames(v); if (tf) { var sv = stored(tf.frames); if (B57B && sv.size < best.size * 0.8 && (tmode === 2 || templatesReadOk(v, key))) best = { t: 'L', p: {}, z: sv.z, size: sv.size, n: n }; else { best = settle(zs, level, best); var before = best.size; if (sv.size < before * 0.95 && (tmode === 2 || templatesReadOk(v, key))) best = { t: 'L', p: {}, z: sv.z, size: sv.size, n: n }; } } }   // B57b: templates under 0.8 of the plain layout's sampled size win without compressing the plain layout in full
        if (nD * 4 <= n && nD < 65536) {
          var wd = Math.max(1, 32 - Math.clz32(nD - 1)), cb = nD > 256 ? new Uint8Array(new Uint16Array(codes).buffer) : new Uint8Array(codes);
          if (!labB) labB = te.encode(labels.join('\0'));
          cand('D', { w: 0, wide: nD > 256 }, [labB, cb], { distinct: nD });
          cand('D', { w: wd, wide: false }, [labB, bitpack(codes, wd)], { distinct: nD });
        }
        return best;
      }
    }
    if (n && allOf(v, isIdList)) {   // link lists: each value is an array of whole numbers 0..2^32-1; lengths, then deltas (zigzag when some list is not ascending)
      var ln = new Array(n), tot = 0, asc = true, a, q;
      for (i = 0; i < n; i++) { a = v[i]; ln[i] = a.length; tot += a.length; for (q = 1; q < a.length; q++) if (a[q] < a[q - 1]) asc = false; }
      var dl = new Array(tot), w = 0, pv;
      for (i = 0; i < n; i++) { a = v[i]; pv = 0; for (q = 0; q < a.length; q++) { dl[w++] = asc ? a[q] - pv : zz(a[q] - pv); pv = a[q]; } }
      cand('A', { m: tot, asc: asc }, [varints(ln), varints(dl)]);
    }
    if (best && best.t === 'A') return best;   // lists of whole numbers: the list encoding wins over JSON text in every case measured, so the text candidate is not built
    var nulls = 0; for (i = 0; i < n; i++) if (v[i] === null) nulls++;
    if (nulls === n && n) { var nb5 = new Uint8Array(n * 5 - 1); for (i = 0; i < nb5.length; i += 5) { nb5[i] = 110; nb5[i + 1] = 117; nb5[i + 2] = 108; nb5[i + 3] = 108; if (i + 4 < nb5.length) nb5[i + 4] = 10; } cand('j', {}, [nb5], { nulls: nulls }); return best; }   // B21b: all null, "null" lines filled as bytes
    cand('j', {}, [te.encode(v.map(jsonText).join('\n'))], nulls ? { nulls: nulls } : undefined);
    return best;
  }
  // whole numbers that fit 32 bits are handed out as Int32Array: reading one gives a small integer (no heap number), which makes the row objects lighter and the garbage collector's job smaller
  function narrow(u) {
    var n = u.length, o = new Int32Array(n), i, x;
    for (i = 0; i < n; i++) { x = u[i]; if (x > 2147483647 || x < -2147483648) return u; o[i] = x; }
    return o;
  }
  // which engine runs the list builders above; the output is the same either way, only the speed differs
  var V8 = (typeof process === 'object' && process !== null && !!process.versions && !!process.versions.v8) || (typeof navigator === 'object' && navigator !== null && /Chrome\//.test(navigator.userAgent));
  // Firefox (Gecko) only: joining four short pieces makes one flat string there (no rope), and that beats writing the digits and cutting them out of one decoded text (cloud Firefox 158, 300,000 log rows: unpack 0.87 of the time). Chromium keeps ipColV8; WebKitGTK, whose joins make ropes, keeps ipCol
  var GECKO = !V8 && typeof navigator === 'object' && navigator !== null && /Firefox\//.test(navigator.userAgent);
  // ascending id lists for Firefox and WebKitGTK: array literals for 1 to 4 items (packed arrays, no growth), a push loop beyond. Kept out of decodeColumn on purpose: adding it inline slowed the plain fill that V8 uses
  function ascLit(o, al, av, n) {
    var i, an, aa, ac, aj, a3, ap = 0;
    for (i = 0; i < n; i++) {
      an = al[i];
      if (an === 1) o[i] = [av[ap++]];
      else if (an === 2) { ac = av[ap++]; o[i] = [ac, ac += av[ap++]]; }
      else if (an === 3) { ac = av[ap++]; aj = ac + av[ap++]; o[i] = [ac, aj, aj + av[ap++]]; }
      else if (an === 4) { ac = av[ap++]; aj = ac + av[ap++]; a3 = aj + av[ap++]; o[i] = [ac, aj, a3, a3 + av[ap++]]; }
      else { aa = []; ac = 0; for (aj = 0; aj < an; aj++) { ac += av[ap++]; aa.push(ac); } o[i] = aa; }
    }
    return o;
  }
  // the same for lists that are not ascending (zigzag deltas)
  function zzLit(o, al, av, n) {
    var i, an, aa, ac, aj, a3, ap = 0;
    for (i = 0; i < n; i++) {
      an = al[i];
      if (an === 1) o[i] = [unzz(av[ap++])];
      else if (an === 2) { ac = unzz(av[ap++]); o[i] = [ac, ac += unzz(av[ap++])]; }
      else if (an === 3) { ac = unzz(av[ap++]); aj = ac + unzz(av[ap++]); o[i] = [ac, aj, aj + unzz(av[ap++])]; }
      else if (an === 4) { ac = unzz(av[ap++]); aj = ac + unzz(av[ap++]); a3 = aj + unzz(av[ap++]); o[i] = [ac, aj, a3, a3 + unzz(av[ap++])]; }
      else { aa = []; ac = 0; for (aj = 0; aj < an; aj++) { ac += unzz(av[ap++]); aa.push(ac); } o[i] = aa; }
    }
    return o;
  }
  // each column kind is read by its own small function (keep it that way): with all the loops inside decodeColumn, every hot loop made Chromium rebuild fast code for the whole big function on the first open of a page (a hex id column took 88 ms on that open, 7 ms later; 100,000 log rows opened in 0.66 of the time once split). The hex column also writes two letters per step through HEX2.
  function hexCol(r, n, L) { var bl = L / 2, L2 = L, i, o, hb = new Uint16Array(n * bl), big; for (i = 0; i < n * bl; i++) hb[i] = HEX2[r[i]]; big = tlat.decode(hb); o = new Array(n); for (i = 0; i < n; i++) o[i] = big.substring(i * L2, i * L2 + L2); return o; }
  function uuidCol(frames0, n) { var i, o, ur = frames0, ub = new Uint8Array(n * 36), up = 0, uq, uv, ui = 0; for (i = 0; i < n; i++) {   // 0.26.17: the 5 groups as fixed loops, no per-byte dash test
      for (uq = 0; uq < 4; uq++) { uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; } ub[up++] = 45;
      uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; ub[up++] = 45;
      uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; ub[up++] = 45;
      uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; ub[up++] = 45;
      for (uq = 0; uq < 6; uq++) { uv = ur[ui++]; ub[up++] = HEXA[uv >> 4]; ub[up++] = HEXA[uv & 15]; } } var ubig = tlat.decode(ub); o = new Array(n); for (i = 0; i < n; i++) o[i] = ubig.substring(i * 36, i * 36 + 36); return o; }
  // Chromium (V8) only: each byte's digits come from a 256-entry table, three bytes copied and the length added (cloud Chromium 155, 300,000 log rows: with the column-at-a-time dense read below, unpack took 0.93 of the time; Firefox was no faster, so it keeps the digit math)
  var IPD = new Uint8Array(1024); (function () { for (var v = 0; v < 256; v++) { var s = String(v); IPD[v * 4] = s.length; for (var k = 0; k < s.length; k++) IPD[v * 4 + 1 + k] = s.charCodeAt(k); } })();
  function ipColV8(frames0, n) { var i, o, ir = frames0, ib = new Uint8Array(n * 16), ip = 0, io = new Uint32Array(n + 1), iq, iv; for (i = 0; i < n; i++) { io[i] = ip; for (iq = 0; iq < 4; iq++) { iv = ir[4 * i + iq] << 2; ib[ip] = IPD[iv + 1]; ib[ip + 1] = IPD[iv + 2]; ib[ip + 2] = IPD[iv + 3]; ip += IPD[iv]; ib[ip++] = 46; } ip--; } io[n] = ip; var ibig = tlat.decode(ib.subarray(0, ip)); o = new Array(n); for (i = 0; i < n; i++) o[i] = ibig.substring(io[i], io[i + 1]); return o; }
  function ipCol(frames0, n) { var i, o, ir = frames0, ib = new Uint8Array(n * 15), ip = 0, io = new Uint32Array(n + 1), iq, iv; for (i = 0; i < n; i++) { io[i] = ip; for (iq = 0; iq < 4; iq++) { iv = ir[4 * i + iq]; if (iv >= 100) { ib[ip++] = 48 + ((iv / 100) | 0); ib[ip++] = 48 + (((iv / 10) | 0) % 10); ib[ip++] = 48 + iv % 10; } else if (iv >= 10) { ib[ip++] = 48 + ((iv / 10) | 0); ib[ip++] = 48 + iv % 10; } else ib[ip++] = 48 + iv; if (iq < 3) ib[ip++] = 46; } } io[n] = ip; var ibig = tlat.decode(ib.subarray(0, ip)); o = new Array(n); for (i = 0; i < n; i++) o[i] = ibig.substring(io[i], io[i + 1]); return o; }
  function colZZ(b, n, sc) { var out = new Float64Array(n), p = 0, i, c, u, m;
    for (i = 0; i < n; i++) { c = b[p++];
      if (c < 128) { out[i] = ((c >>> 1) ^ -(c & 1)) / sc; continue; }
      u = c & 127; c = b[p++]; if (c < 128) { u += c << 7; out[i] = ((u >>> 1) ^ -(u & 1)) / sc; continue; }
      u += (c & 127) << 7; c = b[p++]; if (c < 128) { u += c << 14; out[i] = ((u >>> 1) ^ -(u & 1)) / sc; continue; }
      u += (c & 127) << 14; m = 2097152; do { c = b[p++]; u += (c & 127) * m; m *= 128; } while (c & 128); out[i] = unzz(u) / sc; }
    return out; }
  // since 0.26.9: a long varint column decoded in bdec.wasm (decV: the same doubles, about 4x quicker than the JS loop); damaged bytes fall back to the JS path below, which reports them
  function colVw(b, n, p) { var X = n >= 4096 ? bdx() : null; if (!X || !X.decV) return null; var w = p.scale === 1, L = bdLay(w ? [b.length, n * 8, n * 4] : [b.length, n * 8]), buf = bdMem(L.end); bdPut(new Uint8Array(buf), L.at[0], b);
    var r = X.decV(L.at[0], b.length, n, p.mono ? 1 : p.delta ? 2 : 0, p.scale, L.at[1], w ? L.at[2] : 0);   // 2: whole numbers that fit 32 bits, also written as int32 (what narrow gives), so no JS pass over them
    if (r === 2) return new Int32Array(X.memory.buffer, L.at[2], n).slice(); if (r) return null; return new Float64Array(X.memory.buffer, L.at[1], n).slice(); }
  function colV(frames, n, p) { var i, u, o; if ((u = colVw(frames[0], n, p))) return u; if (!p.mono && !p.delta && n >= 16384) { u = colZZ(frames[0], n, p.scale); return p.scale !== 1 ? u : narrow(u); } u = unvarints(frames[0], n); if (p.mono) { var s = 0; for (i = 0; i < n; i++) { s += u[i]; u[i] = s; } if (s > 9007199254740992) throw new Error('damaged block: number column out of range'); } else if (p.delta) { var s2 = 0; for (i = 0; i < n; i++) { s2 += unzz(u[i]); if (s2 > 9007199254740992 || s2 < -9007199254740992) throw new Error('damaged block: number column out of range'); u[i] = s2; } } else for (i = 0; i < n; i++) u[i] = unzz(u[i]); if (p.scale !== 1) { for (i = 0; i < n; i++) u[i] /= p.scale; return u; } return narrow(u); }
  // B51: an all-ASCII string column without 0 chars written straight to its bytes (values joined by 0 bytes), with no joined string and no TextEncoder pass; null at the first other char (the join path then decides). The same bytes as te.encode(v.join('\0')).
  // Chromium and WebKitGTK only: there TextEncoder on the joined text is the slow part (Chromium 156 about 4 ms per MB); Firefox encodes fast and keeps the join path
  var STR_ASCII = !GECKO;
  function strAscii(v, n) { var L = n ? n - 1 : 0, i, k, x, c, p = 0; for (i = 0; i < n; i++) L += v[i].length;
    var u = new Uint8Array(L); for (i = 0; i < n; i++) { x = v[i]; if (i) u[p++] = 0; for (k = 0; k < x.length; k++) { c = x.charCodeAt(k); if (c > 127 || c === 0) return null; u[p++] = c; } } return u; }
  // B45: the values of an all-string column joined by 0 chars, or null when some value holds a 0 char or is not well formed (the same test as checking each value: joining with 0 chars cannot pair surrogates)
  function strJoinOk(v, n) { var j = v.join('\0'), z = 0, k = j.indexOf('\0'); while (k >= 0) { z++; k = j.indexOf('\0', k + 1); } if (z !== (n ? n - 1 : 0)) return null; return (NATIVE_WF ? j.isWellFormed() : !RX_LONE.test(j)) ? j : null; }
  // B57: one wasm instance of flatscan for the template builder (its own memory, so the flat writer's layout is untouched)
  var SDW = null;
  function sdw() { if (SDW) return SDW; fsw(); var fk = hasSimd() ? 'FSB64' : 'FSP64', x = new WebAssembly.Instance(MODS[fk], {}).exports; return (SDW = { x: x, heap: (x.__heap_base.value + 7) & ~7 }); }
  // B57: the template layout's frames built in wasm (tplbuild in flatscan.c, its own instance) from the column's bytes (values joined by 0 bytes, as the plain layout holds them):
  // the same frames as templateFrames, without a JS string per template or slot. -> { frames, nT }, null (no template layout, as templateFrames), or undefined (not built here: the JS path runs)
  var B57B = (typeof globalThis !== 'undefined' && globalThis.__B57B !== undefined) ? globalThis.__B57B : 1;
  var B57 = (typeof globalThis !== 'undefined' && globalThis.__B57 !== undefined) ? globalThis.__B57 : 1;
  function tplBytes(u, n) {
    if (!B57 || !u || !n) return undefined;
    var K = sdw(), x = K.x, mem = x.memory, len = u.length, S = len + 16, GC = Math.min(S, 65536 * 64) + 16, T = 16; while (T < 2 * Math.min(n, 65536) + 2) T *= 2;
    var o = K.heap, P = {}; function lay(k, b) { P[k] = o; o = (o + b + 15) & ~15; }
    lay('in', len + 8); lay('tl', len + n + 16); lay('ids', 4 * n); lay('sg', 4 * S); lay('ss', 4 * S); lay('sl', 4 * S); lay('gb', 4 * 65537); lay('gc', 4 * GC); lay('ht', 16 * T); lay('txt', len + n + 16); lay('num', 10 * S); lay('kinds', GC); lay('ord', 4 * S); lay('res', 32);
    if (o > 1610612736) return undefined;
    if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536));
    new Uint8Array(mem.buffer, P['in'], len).set(u);
    if (x.tplbuild(P['in'], len, n, P.tl, P.ids, P.sg, P.ss, P.sl, S, P.gb, P.gc, GC, P.ht, T, P.txt, P.num, P.kinds, P.ord, P.res)) return null;
    var r = new Uint32Array(mem.buffer, P.res, 6), ids = new Uint32Array(mem.buffer, P.ids, n), ib = new Uint8Array(n * 2), i;
    for (i = 0; i < n; i++) { ib[i] = ids[i] & 255; ib[n + i] = ids[i] >> 8; }
    return { frames: [new Uint8Array(mem.buffer, P.tl, r[0]).slice(), ib, new Uint8Array(mem.buffer, P.txt, r[2]).slice(), new Uint8Array(mem.buffer, P.num, r[3]).slice(), new Uint8Array(mem.buffer, P.kinds, r[1]).slice()], nT: r[4] };
  }
  // B59 (Firefox only): a text column whose first 1,024 values hold more than 128 distinct values is counted in wasm from its bytes (sdz, B53's kernel): the same count, codes and bytes
  var B59 = (typeof globalThis !== 'undefined' && globalThis.__B59 !== undefined) ? globalThis.__B59 : (GECKO ? 1 : 0);
  function someDistinct(v) { var s = new Set(), i; for (i = 0; i < 1024; i++) s.add(v[i]); return s.size; }
  // B60 (Firefox only): first-seen dictionary codes of a column with few distinct values from a small open-addressing table hashed on a value's length and four chars (=== compares the content), instead of a Map of strings; -> the distinct count, or -1 past 2,048 distinct values (the Map path runs). The same labels and codes.
  var HXK = null, HXV = null;
  // B70 (Firefox): the codes go into one reused Uint16Array view (the Uint8/Uint16 copy and bitpack read it; both copy)
  var HXC = null;
  function hxCodes(n) { if (!HXC || HXC.byteLength < 2 * n) HXC = new ArrayBuffer(2 * n); return new Uint16Array(HXC, 0, n); }
  function hxCount(v, n, cap, labels, codes) {
    var M = 4095, x, L, h, k, c, i; if (!HXK) { HXK = new Array(4096); HXV = new Int32Array(4096); } HXK.fill(undefined);
    for (i = 0; i < n; i++) { x = v[i]; L = x.length; h = L; if (L) { h = (h * 31 + x.charCodeAt(0)) | 0; h = (h * 31 + x.charCodeAt(L - 1)) | 0; h = (h * 31 + x.charCodeAt(L >> 1)) | 0; if (L > 2) h = (h * 31 + x.charCodeAt(L - 2)) | 0; } h = (h ^ (h >>> 7)) & M;
      for (;;) { k = HXK[h]; if (k === undefined) { if (labels.length * cap > n) return labels.length; if (labels.length >= 2048) return -1; c = labels.length; HXK[h] = x; HXV[h] = c; labels.push(x); break; } if (k === x) { c = HXV[h]; break; } h = (h + 1) & M; }
      codes[i] = c; }
    return labels.length; }
  // B62 (Firefox, with B59): first-seen codes from an open-addressing table sized for every label up to the stop (labels * cap > n); values up to 16 chars hash every char (multiplicative mix); same labels and codes as the Map count
  var B62 = (typeof globalThis !== 'undefined' && globalThis.__B62 !== undefined) ? globalThis.__B62 : 0;   // B67: off (on the Workbench-style score column the wasm count after one join was faster: 51-55 against 62-72 ms)
  var HBK = null, HBV = null;
  function hxBig(v, n, cap, labels, codes) {
    var T = 4096, M, x, L, h, k, c, i, q, lim = Math.floor(n / cap) + 2;
    while (T < 2 * lim) T *= 2; M = T - 1; var SH = 32 - (31 - Math.clz32(T));
    if (!HBK || HBK.length < T) { HBK = new Array(T); HBV = new Int32Array(T); } HBK.fill(undefined, 0, T);
    for (i = 0; i < n; i++) { x = v[i]; L = x.length; h = L;
      if (L <= 16) { for (q = 0; q < L; q++) h = (h * 31 + x.charCodeAt(q)) | 0; }
      else { h = (h * 31 + x.charCodeAt(0)) | 0; h = (h * 31 + x.charCodeAt(L - 1)) | 0; h = (h * 31 + x.charCodeAt(L >> 1)) | 0; h = (h * 31 + x.charCodeAt(L - 2)) | 0; h = (h * 31 + x.charCodeAt(L >> 2)) | 0; }
      h = Math.imul(h, -1640531535) >>> SH;
      for (;;) { k = HBK[h]; if (k === undefined) { if (labels.length * cap > n) return labels.length; c = labels.length; HBK[h] = x; HBV[h] = c; labels.push(x); break; } if (k === x) { c = HBV[h]; break; } h = (h + 1) & M; }
      codes[i] = c; }
    return labels.length; }
  // B63 (Firefox, with B59): a column whose values average more than 8 chars reaches wasm as one join plus TextEncoder.encodeInto (native), not a charCodeAt loop; sdz checks the 0 bytes (chk) and isWellFormed the text: the same bytes
  var B63 = (typeof globalThis !== 'undefined' && globalThis.__B63 !== undefined) ? globalThis.__B63 : 0.001;   // B67: every B59 column goes through one join plus encodeInto (was: values averaging more than 8 chars)
  function sdzCol(v, n, cap) {   // -> { D, codes, lab, all } or null (a value holds a 0 char or is not well formed: the Map path decides, as before)
    var K = sdw(), x = K.x, mem = x.memory, i, k, q, c, L = n - 1, j = null, len = -1, chk = 0, T = 16, dm = Math.floor(n / cap) + 2, u, p = 0;
    for (i = 0; i < n; i++) L += v[i].length;
    while (T < 2 * dm) T *= 2;
    function lay(inCap) { var o = K.heap, P = { inP: o }; o = (o + inCap + 15) & ~15; P.ht = o; o += 16 * T; P.codes = o; o += 4 * (n + dm + 1); P.out = o; o = (o + inCap + 31) & ~15; P.res = o; o += 16; if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536)); return P; }
    var P = null;
    if (STR_ASCII && !(B59 && B63 && L > B63 * n)) { P = lay(L); u = new Uint8Array(mem.buffer, P.inP, L);
      outer: for (i = 0; i < n; i++) { q = v[i]; if (i) u[p++] = 0; for (k = 0; k < q.length; k++) { c = q.charCodeAt(k); if (c > 127 || c === 0) { p = -1; break outer; } u[p++] = c; } }
      if (p >= 0) len = L; }
    if (len < 0) { j = v.join('\0'); if (!(NATIVE_WF ? j.isWellFormed() : !RX_LONE.test(j))) return null; P = lay(3 * j.length); len = te.encodeInto(j, new Uint8Array(mem.buffer, P.inP, 3 * j.length)).written; chk = 1; }
    var D = x.sdz(P.inP, len, n, cap, chk, T, P.ht, P.codes, P.out, P.res);
    if (D === 0xFFFFFFFF || D < 0) return null;
    var dict = D * 4 <= n && D < 65536, r = new Uint32Array(mem.buffer, P.res, 2);
    return { D: D, codes: dict ? new Uint32Array(mem.buffer, P.codes, n).slice() : null, lab: dict ? new Uint8Array(mem.buffer, P.out, r[0]).slice() : null, all: dict ? null : new Uint8Array(mem.buffer, P.inP, len).slice() };
  }
  // fast: true (owner name 11.14): opt-in quicker saves of text-heavy rows, a little larger
  var FAST_DEFAULT = !(typeof globalThis !== 'undefined' && globalThis.__FAST_DEFAULT === 0);   // B72 (owner 11.15): fast is on unless opts.fast === false
  var FAST_ON = false, FLT = 1, FSK = 1;   // FLT: the zstd level of text columns under fast; FSK: skip the dictionary count of nearly-distinct columns
  function manyDistinct(v) { var s = new Set(), i; for (i = 0; i < 1024; i++) s.add(v[i]); return s.size > 900; }
  var MDB_T = null;
  function manyDistinctBC(B, S, E, a) { var T = MDB_T || (MDB_T = new Int32Array(2048)), nd = 0, i, j, h, x, y, L, q, eq; T.fill(-1);   // distinct byte strings, counted exactly (bytes compared, not only hashes); no text is made
    for (i = 0; i < 1024; i++) { x = S[a + i]; L = E[a + i] - x; h = L; for (q = 0; q < L; q++) h = Math.imul(h ^ B[x + q], 16777619); h = (h >>> 21) & 2047;
      for (;;) { j = T[h]; if (j < 0) { T[h] = i; nd++; break; } y = S[a + j]; if (E[a + j] - y === L) { eq = true; for (q = 0; q < L; q++) if (B[x + q] !== B[y + q]) { eq = false; break; } if (eq) break; } h = (h + 1) & 2047; } }
    return nd > 900; }   // the same test on a byte column: fast skips the dictionary count of a column whose first 1,024 values are nearly all different. Valid UTF-8 has exactly as many distinct strings as distinct byte strings, and a column that is not valid throws in utf8Check on either path (since 0.26.10; from the Workbench thread: Wikimedia import 6-7% quicker)
  var MDC_T = null;
  function manyDistinctDC(dc, a) { var T = MDC_T || (MDC_T = new Int32Array(2048)), nd = 0, i, c, h, ids = dc.ids; T.fill(-1);   // distinct codes first (no text made): never fewer than distinct texts, so 900 or fewer answers without decoding
    for (i = 0; i < 1024; i++) { c = ids[a + i] | 0; h = Math.imul(c, -1640531535) >>> 21; for (;;) { var j = T[h]; if (j < 0) { T[h] = i; nd++; break; } if ((ids[a + j] | 0) === c) break; h = (h + 1) & 2047; } }
    if (nd <= 900) return false;
    var s = new Set(), i, D = dc.labels; for (i = 0; i < 1024; i++) { var c = dc.ids[a + i]; s.add(c >= 0 && c < D.start.length ? td.decode(D.bytes.subarray(D.start[c], D.end[c])) : c); } return s.size > 900; }
  // B45: hex and IPv4 string columns checked and packed in one pass, no regex, no slices; the same acceptance as RX_HEX (lowercase) and RX_IP with parts under 256, the same bytes
  var HEXN = (function () { var t = new Int8Array(128), c; t.fill(-1); for (c = 48; c < 58; c++) t[c] = c - 48; for (c = 97; c < 103; c++) t[c] = c - 87; return t; })();
  function hexRaw(v, n, L) {
    var raw = new Uint8Array(n * L / 2), p = 0, i, j, x, a, b;
    for (i = 0; i < n; i++) { x = v[i]; if (x.length !== L) return null;
      for (j = 0; j < L; j += 2) { a = x.charCodeAt(j); b = x.charCodeAt(j + 1); if (a > 127 || b > 127) return null; a = HEXN[a]; b = HEXN[b]; if ((a | b) < 0) return null; raw[p++] = (a << 4) | b; } }
    return raw;
  }
  function uuidRaw(v, n) {   // lowercase 8-4-4-4-12 UUIDs to 16 bytes each, or null at the first value that is not one
    var raw = new Uint8Array(n * 16), p = 0, i, j, x, a, b;
    for (i = 0; i < n; i++) { x = v[i]; if (x.length !== 36 || x.charCodeAt(8) !== 45 || x.charCodeAt(13) !== 45 || x.charCodeAt(18) !== 45 || x.charCodeAt(23) !== 45) return null;
      for (j = 0; j < 36; j += 2) { if (j === 8 || j === 13 || j === 18 || j === 23) j++; a = x.charCodeAt(j); b = x.charCodeAt(j + 1); if (a > 127 || b > 127) return null; a = HEXN[a]; b = HEXN[b]; if ((a | b) < 0) return null; raw[p++] = (a << 4) | b; } }
    return raw;
  }
  function ipRaw(v, n) {
    var raw = new Uint8Array(n * 4), p = 0, i, x, k, L, part, c, d, q;
    for (i = 0; i < n; i++) { x = v[i]; L = x.length; k = 0;
      for (part = 0; part < 4; part++) {
        if (part) { if (k >= L || x.charCodeAt(k) !== 46) return null; k++; }
        c = k < L ? x.charCodeAt(k) - 48 : -1; if (c < 0 || c > 9) return null; k++; q = c;
        if (c !== 0) for (d = 0; d < 2 && k < L; d++) { c = x.charCodeAt(k) - 48; if (c < 0 || c > 9) break; q = q * 10 + c; k++; }
        if (q > 255) return null; raw[p++] = q; }
      if (k !== L) return null; }
    return raw;
  }
  // B40/B41 (research): bdec.wasm, kernels for bit-packed number columns. One small instance with its own memory (grown as needed, dropped by trim()).
  // B41: colB unpacks in wasm in Chrome/Edge and Firefox (1M taxi rows, whole-table unpackRows 0.92 Chromium 156, 0.78 Firefox 158; one column 0.84 / 0.78); WebKitGTK 2.52.6 was 1.19x slower in wasm, so Safari-family engines keep the JS loop
  var BDX = null, BDB64 = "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", BD_DEC = V8 || GECKO;
  function bdx() { if (BDX === null) { try { if (!MODS['BDB64']) MODS['BDB64'] = new WebAssembly.Module(fromB64(BDB64)); BDX = new WebAssembly.Instance(MODS['BDB64'], {}).exports; } catch (e) { BDX = false; } } return BDX; }
  function bdMem(need) { var m = BDX.memory, have = m.buffer.byteLength; if (need > have) m.grow(Math.ceil((need - have) / 65536)); return m.buffer; }
  function bdLay(parts) { var p = (BDX.__heap_base.value + 7) & ~7, at = [], q; for (q = 0; q < parts.length; q++) { at.push(p); p = (p + parts[q] + 8 + 7) & ~7; } return { at: at, end: p }; }   // each part gets 8 zero-filled bytes after it (the kernels read 8 bytes at a time)
  // B49: 1 bits in len bytes of u8 from at; long runs are counted in bdec.wasm (popc, 8 bytes at a time): the plain loop runs cold on the first read of a page (about 1 ms per 1M-row column in Chromium)
  function popcBytes(u8, at, len) { var X = len >= 4096 ? bdx() : null, c = 0, b;
    if (X && X.popc) { var L = bdLay([len]), m = new Uint8Array(bdMem(L.end)); bdPut(m, L.at[0], u8.subarray(at, at + len)); return X.popc(L.at[0], len) >>> 0; }
    for (b = 0; b < len; b++) c += popc8[u8[at + b]]; return c; }
  // B50: a few hundred tiny calls of each bdec kernel in warm(), so the engines compile them to their optimizing tier before the first real call (one long first call otherwise runs in the baseline tier the whole way); -> ms spent
  function bdWarm(reps) { var X = bdx(), t0 = Date.now(), i; if (!X) return 0;
    var L = bdLay([256, 32, 256, 2048, 1024, 16]), u = new Uint8Array(bdMem(L.end)); u.fill(0, L.at[0], L.end); for (i = 0; i < 256; i++) { u[L.at[0] + i] = i * 37; u[L.at[2] + i] = i * 11; } u[L.at[1]] = 85;
    for (i = 0; i < reps; i++) { X.sumI(L.at[0], 0, 256, 7, L.at[5]); X.sumI(L.at[0], L.at[1], 200, 7, L.at[5]); X.grpI(L.at[0], 0, 256, 7, L.at[2], 8, L.at[3], L.at[4]); X.grpI(L.at[0], L.at[1], 200, 7, L.at[2], 8, L.at[3], L.at[4]); X.popc(L.at[0], 256); }
    return Date.now() - t0; }
  function bdPut(u8, at, b) { u8.set(b, at); u8.fill(0, at + b.length, at + b.length + 8); }
  // CP2-1 (research): a null-plane number column read with nulls: 'NaN' expands straight from the wasm output, skipping one full-size copy
  var CP2_1 = true;
  function bdIntOk(p) { return p.scale === 1 && p.w <= 24 && p.mn === (p.mn | 0) && p.mn + (Math.pow(2, p.w) - 1) <= 2147483647; }   // every value of a scale-1 'B' column fits 32 bits (mn .. mn + 2^w - 1)
  function colBw(b, n, p, view) { var X = bdx(); if (!X || p.w > 24) return null; var L = bdLay([b.length, n * 8]), buf = bdMem(L.end); bdPut(new Uint8Array(buf), L.at[0], b);
    if (!view && bdIntOk(p) && X.decBi) { X.decBi(L.at[0], n, p.w, p.mn, L.at[1]); return new Int32Array(X.memory.buffer, L.at[1], n).slice(); }   // since 0.26.12: every value fits 32 bits, so the int32 narrow would give, written in wasm
    X.decB(L.at[0], n, p.w, p.mn, p.scale, L.at[1]); var f = new Float64Array(X.memory.buffer, L.at[1], n); return view ? f : f.slice(); }   // view: a live view of wasm memory, valid only until the next bdec call (CP2-1)
  // B42 nulls: 'NaN' (name picked by the owner 11.14): a block's columns entry where every number column has one value per row: a number column (typed, or a list of only numbers and nulls) becomes a Float64Array (typed columns of one kind keep their kind when no row is empty), with NaN for null and for rows that lack the key; other columns are left as they are
  function intoSlot(a, k, off, n) { if (!(a instanceof Float64Array)) throw new Error('LfcPack: into.' + k + ' must be a Float64Array'); if (off + n > a.length) throw new Error('LfcPack: into.' + k + ' holds ' + a.length + ' values but the file needs ' + (off + n)); return a.subarray(off, off + n); }
  function nanCols(e) {
    var n = e.n, k, v, pr, o, i, z, y, ok;
    for (k in e.cols) { v = e.cols[k]; pr = e.present[k];
      if (!Array.isArray(v)) { if (!pr) continue; o = new Float64Array(n); for (i = 0, z = 0; i < n; i++) o[i] = (pr[i >> 3] >> (i & 7)) & 1 ? v[z++] : NaN; e.cols[k] = o; e.present[k] = null; continue; }
      ok = true; for (i = 0; i < v.length; i++) { y = v[i]; if (y !== null && typeof y !== 'number') { ok = false; break; } } if (!ok) continue;
      o = new Float64Array(n); if (!pr) { for (i = 0; i < n; i++) o[i] = v[i] === null ? NaN : v[i]; } else for (i = 0, z = 0; i < n; i++) { if ((pr[i >> 3] >> (i & 7)) & 1) { y = v[z++]; o[i] = y === null ? NaN : y; } else o[i] = NaN; }
      e.cols[k] = o; e.present[k] = null; }
    return e;
  }
  // B44 (research): files carry per-column XXH64 checks by default (as { check: 'xxh64' } did), so a read of a few columns checks only those; { check: 'crc32' } keeps the old whole-block-only table
  var B44_DEFAULT = true; function chkX(o) { return o && o.check ? o.check === 'xxh64' : B44_DEFAULT; }
  function colB(frames, n, p, tgt) { if ((BD_DEC || (!tgt && bdIntOk(p))) && n >= 256 && p.w <= 24) { var ow = colBw(frames[0], n, p, tgt ? 1 : 0); if (ow) { if (tgt) { tgt.set(ow); return tgt; } return p.scale === 1 && !(ow instanceof Int32Array) ? narrow(ow) : ow; } } var i, u, o; var bu = bitunpack(frames[0], n, p.w); o = new Float64Array(n); for (i = 0; i < n; i++) o[i] = (bu[i] + p.mn) / p.scale; return p.scale === 1 ? narrow(o) : o; }
  function colT(frames, n, p) { var i, u, o; var tb = bitunpack(frames[0], n, 1); o = new Array(n); for (i = 0; i < n; i++) o[i] = tb[i] === 1; return o; }
  // 0.26.14: bit-packed dictionary codes read straight into the label lookup, one pass and no code array (e-commerce text read 12-18% faster in Chromium and Firefox)
  function colDw(b, n, w, lab) {
    var o = new Array(n), mask = (1 << w) - 1, bp = 0, by, i, safe = b.length >= 4 ? Math.min(n, Math.floor(((b.length - 4) * 8) / w) + 1) : 0;   // same windows as bitunpack: no reads past b in the hot loop
    for (i = 0; i < safe; i++) { by = bp >> 3; o[i] = lab[((b[by] | (b[by + 1] << 8) | (b[by + 2] << 16) | (b[by + 3] << 24)) >>> (bp & 7)) & mask]; bp += w; }
    for (; i < n; i++) { by = bp >> 3; o[i] = lab[(((b[by] | 0) | ((b[by + 1] | 0) << 8) | ((b[by + 2] | 0) << 16) | ((b[by + 3] | 0) << 24)) >>> (bp & 7)) & mask]; bp += w; }
    return o;
  }
  function colD(frames, n, p) { var i, u, o; var lab = p.sh ? labsOf(p.sh) : tdr.decode(frames[0]).split('\0'); if (p.w && p.w < 25) return colDw(frames[1], n, p.w, lab); var cd = p.w ? bitunpack(frames[1], n, p.w) : p.wide ? new Uint16Array(frames[1].buffer.slice(frames[1].byteOffset, frames[1].byteOffset + n * 2)) : frames[1]; o = new Array(n); for (i = 0; i < n; i++) o[i] = lab[cd[i]]; return o; }

  // B19b: values of column c at value positions vi[0..m) (ascending), or null when this kind is decoded whole
  var B19B = 'on', P14 = 'on', P14B = 'on', NX_B = 'on', NX_C = 'on';
  // NX: segments of big (separated by the char code sep) that equal needle -> their positions; character loop, any text
  function sepFind(big, needle, sep) {
    var out = [], L = needle.length, x = big.indexOf(needle), k = 0, a = 0, BL = big.length;
    for (; x >= 0; x = big.indexOf(needle, x + 1)) {
      if ((x > 0 && big.charCodeAt(x - 1) !== sep) || (x + L < BL && big.charCodeAt(x + L) !== sep)) continue;
      for (; a < x; a++) if (big.charCodeAt(a) === sep) k++;
      out.push(k);
    }
    return out;
  }
  function AnyOf(list) { this.list = list; this.set = new Set(list); }   // NX C: equals.anyOf
  // P14: rows (into sel) whose value in column cm === val, matched in the stored bytes; -1 = read it the usual way
  function p14Sel(cm, cfr, val, pl, base, n, sel, kv) {
    var ii, mm;
    var isN = cm.t === 'N';
    if (val instanceof AnyOf) {   // NX C: the union of each value's rows; kv gets each kept row's value
      if (NX_C !== 'on' || !kv) return -1;
      var vl = Array.from(val.set), mk = new Int32Array(n).fill(-1), tt = new Int32Array(n), z, mz, hits = 0;
      for (z = 0; z < vl.length; z++) { mz = p14Sel(cm, cfr, vl[z], pl, base, n, tt, null); if (mz < 0) return -1; for (ii = 0; ii < mz; ii++) mk[tt[ii]] = z; hits += mz; }
      if (!hits) return 0;
      for (ii = 0, mm = 0; ii < n; ii++) if (mk[ii] >= 0) { kv[mm] = vl[mk[ii]]; sel[mm++] = ii; } return mm;
    }
    var vq = isN ? eqAt({ t: cm.p.t, p: cm.p.p, n: cm.p.m }, cfr.slice(1), val) : eqAt(cm, cfr, val), m = 0, i, c, qq;
    if (!vq) return -1;
    var nq = vq.length, vi2 = 0, ni = 0, np2 = isN ? cfr[0] : null, pos = np2 ? new Int32Array(nq) : vq;
    if (np2) for (qq = 0; qq < nq; qq++) { for (; ; vi2++) { if (!((np2[vi2 >> 3] >> (vi2 & 7)) & 1)) { if (ni === vq[qq]) break; ni++; } } pos[qq] = vi2++; ni++; }   // inner positions skip the nulls
    if (cm.n === n) { for (qq = 0; qq < nq; qq++) sel[m++] = pos[qq]; return m; }
    for (i = 0, c = 0, qq = 0; i < n && qq < nq; i++) if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (c++ === pos[qq]) { sel[m++] = i; qq++; } }
    return m;
  }
  // P14: value positions (ascending) of column c whose value === val, matched in the column's own bytes with no string per row; null = read it the usual way
  function eqAt(c, frames, val) {
    var t = c.t, p = c.p, n = c.n, f = frames[0], out = [], i, j, w, nd, b0;
    if (P14 !== 'on') return null;
    if (t === 'j' && NX_B === 'on') {   // NX B: mixed cells are JSON text, one per line, each written by jsonText: the same text means the same value
      if (val === null || typeof val === 'boolean' || typeof val === 'string' || (typeof val === 'number' && val !== 0 && val === val)) { var jt = tdr.decode(f), nd2 = jsonText(val); return jt.indexOf(nd2) < 0 ? out : sepFind(jt, nd2, 10); }
      return typeof val === 'object' || typeof val === 'function' ? out : null;
    }
    if (typeof val !== 'string') return null;
    if (t === 's') {
      if (val === '') return null;
      if (val.indexOf('\0') >= 0) return out;
      var big = tdr.decode(f), L = val.length, x = big.indexOf(val), k = 0, a = 0, e;
      if (x < 0) return out;
      if (big.length !== f.length) return null;   // not all ASCII: character and byte offsets differ
      for (; x >= 0; x = big.indexOf(val, x + 1)) {
        if ((x > 0 && f[x - 1] !== 0) || (x + L < f.length && f[x + L] !== 0)) continue;
        for (e = x; a < e; a++) if (f[a] === 0) k++;
        out.push(k);
      }
      return out;
    }
    if (t === 'U' || t === 'H' || t === 'I') {
      w = t === 'U' ? 16 : t === 'I' ? 4 : p.L / 2; if (f.length < n * w) return null; nd = new Uint8Array(w);
      if (t === 'I') { var mi = RX_IP.exec(val); if (!mi) return out; for (j = 0; j < 4; j++) { if (+mi[j + 1] > 255) return out; nd[j] = +mi[j + 1]; } }
      else { if (val.length !== (t === 'U' ? 36 : w * 2)) return out; var hc = 0, hh, hv, hn = 0; for (j = 0; j < val.length; j++) { hh = val.charCodeAt(j); if (t === 'U' && (j === 8 || j === 13 || j === 18 || j === 23)) { if (hh !== 45) return out; continue; } hv = hh >= 48 && hh <= 57 ? hh - 48 : hh >= 97 && hh <= 102 ? hh - 87 : -1; if (hv < 0) return out; if (hn & 1) nd[hn >> 1] = hc * 16 + hv; else hc = hv; hn++; } }
      if ((t === 'U' ? uuidCol(nd, 1) : t === 'H' ? hexCol(nd, 1, p.L) : ipCol(nd, 1))[0] !== val) return out;   // the column only holds what its decoder writes
      b0 = nd[0];
      outer: for (i = 0; i < n; i++) { var o = i * w; if (f[o] !== b0) continue; for (j = 1; j < w; j++) if (f[o + j] !== nd[j]) continue outer; out.push(i); }
      return out;
    }
    return null;
  }
  function bitAt(b, i, w) { var bp = i * w, by = bp >> 3; return ((((b[by] | 0) | ((b[by + 1] | 0) << 8) | ((b[by + 2] | 0) << 16) | ((b[by + 3] | 0) << 24)) >>> (bp & 7)) & ((1 << w) - 1)) >>> 0; }
  function decodeAt(c, frames, vi, m) {
    var t = c.t, p = c.p, n = c.n, o = new Array(m), i, f, k, q, a, cd;
    if (B19B === 'off' || m * 8 > n) return null;   // more than 1 in 8 rows: the whole-column decoders are quicker
    if (t === 's') { f = frames[0]; var big = tdr.decode(f), x; k = 0; q = 0; a = 0;
      if (big.length === f.length) { while (q < m) { x = big.indexOf('\0', a); if (x < 0) x = big.length; if (k === vi[q]) o[q++] = big.substring(a, x); else if (x === big.length) return null; k++; a = x + 1; } return o; }   // all ASCII: one character per byte
      var sp = big.split('\0'); if (sp.length < n) return null; for (q = 0; q < m; q++) o[q] = sp[vi[q]]; return o; }
    if (t === 'D') { var lab = p.sh ? labsOf(p.sh) : tdr.decode(frames[0]).split('\0'); cd = frames[1];
      for (i = 0; i < m; i++) o[i] = lab[p.w ? bitAt(cd, vi[i], p.w) : p.wide ? (cd[vi[i] * 2] | (cd[vi[i] * 2 + 1] << 8)) : cd[vi[i]]]; return o; }
    if (t === 'T') { f = frames[0]; for (i = 0; i < m; i++) o[i] = bitAt(f, vi[i], 1) === 1; return o; }
    if (P14B === 'on' && (t === 'U' || t === 'H' || t === 'I')) { var w = t === 'U' ? 16 : t === 'I' ? 4 : p.L / 2; f = frames[0]; if (f.length < n * w) return null; var g = new Uint8Array(m * w); for (q = 0; q < m; q++) g.set(f.subarray(vi[q] * w, vi[q] * w + w), q * w); return t === 'U' ? uuidCol(g, m) : t === 'H' ? hexCol(g, m, p.L) : V8 ? ipColV8(g, m) : ipCol(g, m); }   // P14: only the asked values
    if (P14B === 'on' && t === 'V') { f = frames[0]; var vs = 0, vx, vc, vm, vp = 0; q = 0;
      for (k = 0; q < m && vp < f.length; k++) { vx = 0; vm = 1; do { vc = f[vp++]; vx += (vc & 127) * vm; vm *= 128; } while (vc & 128);
        if (p.mono) vs += vx; else if (p.delta) vs += unzz(vx);
        if (k === vi[q]) { o[q] = p.mono || p.delta ? vs : unzz(vx); if (p.scale !== 1) o[q] /= p.scale; q++; } }
      return q === m ? o : null; }
    if (t === 'B' && p.w <= 24) { f = frames[0]; for (i = 0; i < m; i++) o[i] = (bitAt(f, vi[i], p.w) + p.mn) / p.scale; return o; }
    if (t === 'N') {   // null plane: frame 0 marks the nulls; the other values are the inner column, in order
      var np = frames[0], ii = new Int32Array(m), im = 0, nn = 0, at = 0, wi = [];
      for (q = 0; q < m; q++) { for (; at < vi[q]; at++) if ((np[at >> 3] >> (at & 7)) & 1) nn++; if ((np[at >> 3] >> (at & 7)) & 1) o[q] = null; else { ii[im++] = vi[q] - nn; wi.push(q); } }
      if (!im) return o;
      var iv = decodeAt({ t: p.t, p: p.p, n: p.m }, frames.slice(1), ii, im); if (!iv) return null;
      for (q = 0; q < im; q++) o[wi[q]] = iv[q]; return o; }
    return null;
  }
  function decodeColumn(c, zs, frames, nan, tgt) {   // -> array-like of n values (nan: B42, a null-plane number column comes back as a Float64Array with NaN for null)
    var n = c.n, i, u, o, t = c.t, p = c.p;
    if (t === 'N') { var iv = CP2_1 && nan && p.t === 'B' && BD_DEC && p.m >= 256 && p.p.w <= 24 ? colBw(frames[1], p.m, p.p, 1) : null; if (!iv) { var tbN = TEXT_BYTES; TEXT_BYTES = false; try { iv = decodeColumn({ t: p.t, p: p.p, n: p.m }, zs, frames.slice(1)); } finally { TEXT_BYTES = tbN; } } var pn = frames[0], q = 0; if (nan && !Array.isArray(iv)) { if (pn.length < (n + 7) >> 3) throw new Error('damaged block: N plane cut off'); o = tgt || new Float64Array(n); for (i = 0; i < n; i++) o[i] = (pn[i >> 3] >> (i & 7)) & 1 ? NaN : iv[q++]; if (q !== p.m) throw new Error('damaged block: N count'); return o; } o = new Array(n); if (pn.length < (n + 7) >> 3) throw new Error('damaged block: N plane cut off'); for (i = 0; i < n; i++) o[i] = (pn[i >> 3] >> (i & 7)) & 1 ? null : iv[q++]; if (q !== p.m) throw new Error('damaged block: N count'); return o; }
    if (t === 'V') return colV(frames, n, p);
    if (t === 'B') return colB(frames, n, p, tgt);
    if (t === 'M') return colM(frames[0], n);
    if (t === 'F') { return new Float64Array(frames[0].buffer.slice(frames[0].byteOffset, frames[0].byteOffset + n * 8)); }
    if (t === 'T') return colT(frames, n, p);
    // hex, UUID and address columns: the ASCII text of the whole column is written into one buffer and decoded once, then every value is cut out of it (decode once per column, slice)
    if ((t === 'H' && frames[0].length < n * (p.L / 2)) || (t === 'U' && frames[0].length < n * 16) || (t === 'I' && frames[0].length < n * 4)) throw new Error('damaged block: ' + t + ' column cut off');   // fixed-width columns: the frame must hold n values
    if (t === 'H') return hexCol(frames[0], n, p.L);
    if (t === 'U') return uuidCol(frames[0], n);
    if (t === 'I') return V8 ? ipColV8(frames[0], n) : ipCol(frames[0], n);   // Firefox too (since 0.5.8): it used to join four pieces per address, and the two throwaway pieces per address kept Firefox copying every new value out of its young memory for the first reads of a page (cloud Firefox 158, 100k log rows: young-memory cleanup per read 29 and 27 ms -> 10 and 1 ms; reads 1-2 80, 79 -> 74, 63 ms; warm reads 47 -> 43 ms)
    if (t === 'A') {
      var al = unvarints32(frames[0], n) || unvarints(frames[0], n), av = unvarints32(frames[1], p.m) || unvarints(frames[1], p.m), ap = 0, aa, aj, ac, an, ar = p.asc;
      o = new Array(n);
      if (!V8) return (ar ? ascLit : zzLit)(o, al, av, n);   // Firefox and WebKitGTK: see ascLit and zzLit
      for (i = 0; i < n; i++) { an = al[i]; aa = new Array(an); ac = 0; for (aj = 0; aj < an; aj++) { ac += ar ? av[ap++] : unzz(av[ap++]); aa[aj] = ac; } o[i] = aa; }
      return o;
    }
    if (t === 'W') {
      if (DATES_LOG) {   // dates: 'numbers' (since 0.13.6): the epoch values, in milliseconds (microseconds for the six-digit forms), not their text
        var dv = decodeColumn({ t: p.t, p: p.p, n: n }, zs, frames), dsc = p.f & 8 ? (p.f & 4 ? 1e6 : 1000) : 1, dout = new Float64Array(n), dk; for (dk = 0; dk < n; dk++) dout[dk] = dv[dk] * dsc;
        DATES_LOG.push({ a: dout, f: p.f & 7 }); return dout;
      }
      if (TEXT_BYTES) {   // text: 'bytes': the formatted dates as { bytes, start, end } (fixed width), no strings
        if (!n) return { bytes: new Uint8Array(0), start: new Int32Array(0), end: new Int32Array(0) };
        var dr = dateCol(decodeColumn({ t: p.t, p: p.p, n: n }, zs, frames), n, p.f, true), dst = new Int32Array(n), den = new Int32Array(n), dq; for (dq = 0; dq < n; dq++) { dst[dq] = dq * dr.w; den[dq] = dq * dr.w + dr.w - 1; }
        return { bytes: dr.b, start: dst, end: den };
      }
      return dateCol(decodeColumn({ t: p.t, p: p.p, n: n }, zs, frames), n, p.f);
    }
    if (t === 'L') return untemplate(n, frames);
    if (t === 's') return n ? (TEXT_BYTES ? cutNul(frames[0], n) : tdr.decode(frames[0]).split('\0')) : [];
    if (t === 'D') return TEXT_BYTES ? dictBytes(frames, n, p) : colD(frames, n, p);
    if (t !== 'j') throw new Error('LfcPack: column type "' + t + '" comes from a newer lfc-pack; open this file with a newer lfc-pack.js');   // 0.27.0: a later column type is refused by name (readers before 0.27.0 read it as JSON text and fail less clearly)
    if (n && jnulls(frames[0], n)) { o = new Array(n); for (i = 0; i < n; i++) o[i] = null; return o; } var js = n ? tdr.decode(frames[0]).split('\n') : []; o = new Array(n); if (V8 || GECKO) { for (i = 0; i < n; i++) o[i] = jcell(js[i]); return o; } for (i = 0; i < n; i++) o[i] = JSON.parse(js[i]); return o;
  }
  // 'j' cells: most are null, true, false or whole numbers; JSON.parse per cell costs about 80 ns, so read those by hand (whole numbers of up to 15 characters, digits only, no leading zero, are exact in a double); anything else goes to JSON.parse. Chromium and Firefox only: in WebKitGTK the per-cell reader was slower than JSON.parse (cloud WebKitGTK 2.52.6, 100,000 orders: unpackColumns 1.08 to 1.20 of the time), so it keeps JSON.parse there; the all-null check runs in every engine
  function jnulls(f, n) { if (f.length !== n * 5 - 1) return false; for (var i = 0; i < f.length; i += 5) if (f[i] !== 110 || f[i + 1] !== 117 || f[i + 2] !== 108 || f[i + 3] !== 108 || (i + 4 < f.length && f[i + 4] !== 10)) return false; return true; }
  function jcell(s) { var c0 = s.charCodeAt(0), L = s.length, i, v, d; if (c0 === 110 && s === 'null') return null; if (c0 === 116 && s === 'true') return true; if (c0 === 102 && s === 'false') return false; if (L <= 15) { i = c0 === 45 ? 1 : 0; if (i < L && (s.charCodeAt(i) !== 48 || L === i + 1)) { v = 0; for (; i < L; i++) { d = s.charCodeAt(i) - 48; if (d < 0 || d > 9) break; v = v * 10 + d; } if (i === L) return c0 === 45 ? -v : v; } } return JSON.parse(s); }
  // returns null when the input is not flat rows (some line is not a JSON object)
  // B26 (research): packRows skips its flatScalars pass; the row scatter checks each row and value the same way and throws B26_BAIL on the first one that is not a flat scalar (packRows then takes the text path, as before)
  var B26_BAIL = { b26: 1 }, OP26 = Object.prototype;
  // B61: the B21a row loop with two changes, same columns and planes: (1) a row that holds every key seen so far, in the order of the row before, sets no presence bit per cell (one bit in a
  // whole-row plane, folded into each key's plane at the end, or before a new key appears); (2) outside Firefox, text and other generic columns are filled by index into an array made n long, not by push
  var B61 = (typeof globalThis !== 'undefined' && globalThis.__B61 !== undefined) ? globalThis.__B61 : 1;
  var B61I = true;   // indexed fill: Chromium 156 0.96, WebKitGTK 0.97; Firefox 158 keeps push (indexed fill made the later column passes slower there: Workbench-style 0.98, logs 1.02, against 0.92 / 0.985 with push)
  function b61Fold(full, pls, pb) { for (var j = 0; j < pls.length; j++) { var pl = pls[j]; for (var b = 0; b < pb; b++) pl[b] |= full[b]; } full.fill(0); }
  function b61Gen(c, n) { var a = new Array(n), i, k = 0; for (i = 0; i < c.c; i++) a[i] = c.np !== null && (c.np[i >> 3] >> (i & 7)) & 1 ? null : c.nb[k++]; return a; }
  function b61Loop(rows, n, pb, keys, seen, cols, cs21, pls, chk) {
    var full = new Uint8Array(pb), any = 0, pk = [], pc = [], px = [], i, r, k, q, jx, dev, x21, c21, t, nk;
    for (i = 0; i < n; i++) {
      r = rows[i]; q = 0; dev = false; nk = keys.length;
      if (chk && (r === null || typeof r !== 'object' || Array.isArray(r) || ((t = Object.getPrototypeOf(r)) !== OP26 && t !== null))) throw B26_BAIL;   // B65: b26Rows' check, in the same pass
      for (k in r) {
        if (pk[q] === k) c21 = pc[q];   // B64: the column state is cached per key position too
        else { dev = true; jx = seen.get(k); if (jx === undefined) { if (any) { b61Fold(full, pls, pb); any = 0; } jx = keys.length; seen.set(k, jx); keys.push(k); cols.push(null); cs21.push({ a: null, nb: new Float64Array(n), np: null, m: 0, c: 0 }); pls.push(new Uint8Array(pb)); } pk[q] = k; px[q] = jx; pc[q] = c21 = cs21[jx]; }
        q++; x21 = r[k];
        if (c21.a !== null) { if (B61I) c21.a[c21.c++] = x21; else c21.a.push(x21); } else if (typeof x21 === 'number') { c21.nb[c21.m++] = x21; c21.c++; } else if (x21 === null) { if (c21.np === null) c21.np = new Uint8Array(pb); c21.np[c21.c >> 3] |= 1 << (c21.c & 7); c21.c++; } else { c21.a = B61I ? b61Gen(c21, n) : b21Generic(c21); c21.nb = null; if (B61I) c21.a[c21.c++] = x21; else c21.a.push(x21); }
      }
      if (!dev && q === nk && q === keys.length) { full[i >> 3] |= 1 << (i & 7); any = 1; }
      else for (t = 0; t < q; t++) pls[px[t]][i >> 3] |= 1 << (i & 7);
    }
    if (any) b61Fold(full, pls, pb);
    if (B61I) for (t = 0; t < cs21.length; t++) { c21 = cs21[t]; if (c21.a !== null) c21.a.length = c21.c; }
  }
  function b26Rows(rows, n) { for (var i = 0, r, t; i < n; i++) { r = rows[i]; if (r === null || typeof r !== 'object' || Array.isArray(r) || ((t = Object.getPrototypeOf(r)) !== OP26 && t !== null)) throw B26_BAIL; } }
  function b26Vals(a) { for (var i = 0, x, t; i < a.length; i++) { x = a[i]; t = typeof x; if (t === 'number') { if (x - x !== 0 || (x === 0 && 1 / x < 0)) throw B26_BAIL; } else if (t !== 'string' && t !== 'boolean' && x !== null) throw B26_BAIL; } }
  function writeFlatBlock(ctx, input, opts) { B18_ALLV = !!(input && (input.rowsIn || input.colsIn)); var shw0 = SHW, sc0 = SUMCAP; SHW = ctx && ctx.shw || null; SUMCAP = input && (input.colsIn ? input.colsIn.sumCap : input.sumCap) || null; if (SUMCAP) SUMA = input.colsIn ? input.colsIn.a : input.sumA; try { return writeFlatBlock0(ctx, input, opts); } finally { B18_ALLV = false; SHW = shw0; SUMCAP = sc0; } }
  function b21Generic(c) { var a = new Array(c.c), i, k = 0; for (i = 0; i < c.c; i++) a[i] = c.np !== null && (c.np[i >> 3] >> (i & 7)) & 1 ? null : c.nb[k++]; return a; }   // B21c: back to a generic array (values in order)
  function b21Flags(a, m) { if (m >= NK_MIN) return nkFlags(a, m); return b21FlagsJ(a, m); }
  function b21FlagsJ(a, m) { var nz = 0, ai = 1, nf = 0, i, x; for (i = 0; i < m; i++) { x = a[i]; if (ai && !(x % 1 === 0 && x < 1125899906842624 && x > -1125899906842624)) ai = 0; if (x === 0 && 1 / x < 0) nz = 1; if (x - x !== 0) nf = 1; } return { nz: nz, ai: ai, nf: nf }; }

  // NX A: per flat block, a Bloom filter of each text column's stored values (UTF-8 text and labels), so an equality read skips blocks that cannot hold the value.
  // Built in the writer from the column's uncompressed bytes (labels for a dictionary: their count is the distinct count, no fold)
  var NX_A = 8, NX_A_BUDGET = 0.02, NX_A_MAXB = 1048576;
  function eqHash(b, s0, e0) {   // FNV-1a of the bytes (long values: first, middle and last 8 bytes), then the length
    var h = 2166136261, i, mid, L = e0 - s0;
    if (L <= 24) for (i = s0; i < e0; i++) h = Math.imul(h ^ b[i], 16777619);
    else { mid = (s0 + e0 - 8) >> 1; for (i = s0; i < s0 + 8; i++) h = Math.imul(h ^ b[i], 16777619); for (i = mid; i < mid + 8; i++) h = Math.imul(h ^ b[i], 16777619); for (i = e0 - 8; i < e0; i++) h = Math.imul(h ^ b[i], 16777619); }
    return Math.imul(h ^ L, 16777619) >>> 0;
  }
  function eqH2(h) { h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) | 1) >>> 0; }
  function b64e(u) { var s = '', i; for (i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function b64d(s) { var t = atob(s), u = new Uint8Array(t.length), i; for (i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }
  function eqWant(opts) { return NX_A && !opts._noeq && (opts.blockBytes || BLOCK_BYTES) <= NX_A_MAXB; }
  function eqBloomCols(keys, es, blen) {   // es[j]: the chosen encoding of column j (with r0 for text columns); -> {key: [b64 bits, k, inner type, has null]} within the byte budget
    var j, cs = [], res = {}, tot = 0, cap = NX_A_BUDGET * blen, k = Math.max(1, Math.round(NX_A * 0.5)), any = false;
    var ord = [], lb = 0;
    for (j = 0; j < keys.length; j++) {   // smallest possible filter of each text column (dictionary: exact; text: from a lower bound on its distinct count), so columns that cannot fit are not hashed
      var e = es[j], it = e.t === 'N' ? e.p.t : e.t, mm = 64, dd;
      if ((it !== 's' && it !== 'D') || !e.r0) continue;
      dd = it === 'D' ? dictCount(e) : (e.dl || 1); while (mm < NX_A * dd && mm < 1048576) mm <<= 1;
      ord.push([mm >> 3, j, dd, e.r0.length / (e.t === 'N' ? e.p.m : e.n)]);
    }
    ord.sort(function (a, b) { return a[0] - b[0] || a[3] - b[3]; });   // ties: shorter values first (more often few distinct values, and cheaper to hash)
    for (var oi = 0; oi < ord.length; oi++) {
      if (lb + ord[oi][0] > cap) break; lb += ord[oi][0]; j = ord[oi][1];
      var e = es[j], it = e.t === 'N' ? e.p.t : e.t, f = e.r0, m = 64, bits, i, a, h1, h2, q, x, cnt, ones = 0, fl;
      if (it === 'D') cnt = ord[oi][2]; else cnt = e.t === 'N' ? e.p.m : e.n;
      while (m < NX_A * cnt && m < 1048576) m <<= 1;
      if (it === 'D' && m >> 3 > cap) continue;   // a dictionary filter is final size: too big for the budget
      bits = new Uint8Array(m >> 3);
      for (a = 0, fl = f.length; a <= fl; a = i + 1) {   // each value's end found natively, then its hash
        i = f.indexOf(0, a); if (i < 0) i = fl;
        h1 = eqHash(f, a, i); h2 = eqH2(h1);
        for (q = 0; q < k; q++) { x = (h1 + Math.imul(q, h2)) & (m - 1); bits[x >> 3] |= 1 << (x & 7); } }
      if (it === 's') { for (i = 0; i < bits.length; i++) ones += popc8[bits[i]];
        var dist = ones >= m ? cnt : -m * Math.log(1 - ones / m) / k, want = 64; while (want < NX_A * dist && want < m) want <<= 1;
        while (m > want) { m >>= 1; var lo = bits.subarray(0, m >> 3), hi = bits.subarray(m >> 3, m >> 2); for (i = 0; i < lo.length; i++) lo[i] |= hi[i]; bits = lo; } }
      lb += bits.length - ord[oi][0];   // the real size once known
      cs.push([keys[j], bits, it, e.t === 'N' && e.p.m < e.n ? 1 : 0]);
    }
    cs.sort(function (a, b) { return a[1].length - b[1].length; });
    for (j = 0; j < cs.length; j++) { if (tot + cs[j][1].length > cap) break; tot += cs[j][1].length; res[cs[j][0]] = [cs[j][1].slice(), k, cs[j][2], cs[j][3]]; any = true; }
    return any ? res : 0;
  }
  function eqRegion(eqf) {   // the filters of all blocks, stored after the blocks (not in the footer, which every open reads): u32 index length, index JSON, filter bits
    var idx = [], parts = [], at = 0, i, k, e, o;
    for (i = 0; i < eqf.length; i++) { if (!eqf[i]) { idx.push(0); continue; } o = {}; for (k in eqf[i]) { e = eqf[i][k]; o[k] = [at, e[0].length, e[1], e[2], e[3]]; parts.push(e[0]); at += e[0].length; } idx.push(o); }
    var ij = te.encode(JSON.stringify(idx)); return concat([u32le(ij.length), ij].concat(parts));
  }
  function eqRegionRead(r) {   // -> per block {key: [bits, k, type, has null]}
    var il = rd32(r, 0), idx = JSON.parse(tdr.decode(r.subarray(4, 4 + il))), b0 = 4 + il, i, k, e;
    for (i = 0; i < idx.length; i++) if (idx[i]) for (k in idx[i]) { e = idx[i][k]; idx[i][k] = [r.subarray(b0 + e[0], b0 + e[0] + e[1]), e[2], e[3], e[4]]; }
    return idx;
  }
  function eqOf(blk) { var q = blk.eqf; return q ? eqBloomCols(q[0], q[1], q[2]) : 0; }
  function dlOf(fr, dl) { fr.dl = dl; return fr; }
  function dictCount(e) { var f = e.r0, i, c = 1; for (i = 0; i < f.length; i++) if (f[i] === 0) c++; return c; }
  function eqNeedles(ev) {   // once per query: each value's two hashes (null: matches only a column with nulls; not text: no text column holds it)
    var vs = ev instanceof AnyOf ? ev.list : [ev], out = [], i, v, nd, h1;
    for (i = 0; i < vs.length; i++) { v = vs[i]; if (v === null) out.push(null); else if (typeof v === 'string') { nd = te.encode(v); h1 = eqHash(nd, 0, nd.length); out.push([h1, eqH2(h1)]); } }
    return out;
  }
  function eqSkipBlock(z, key, nds) {   // true when block filter z proves no row has key equal to any needle's value
    if (!z) return false; var e = Object.prototype.hasOwnProperty.call(z, key) ? z[key] : null, i, q, x, h, bits, m;
    if (!e) return false;
    bits = e[0]; m = bits.length << 3;
    for (i = 0; i < nds.length; i++) { h = nds[i]; if (h === null) { if (e[3] === 1) return false; continue; }
      for (q = 0; q < e[1]; q++) { x = (h[0] + Math.imul(q, h[1])) & (m - 1); if (!((bits[x >> 3] >> (x & 7)) & 1)) break; }
      if (q === e[1]) return false; }
    return true;
  }
  function writeFlatBlock0(ctx, input, opts) {
    FAST_ON = opts.fast === undefined ? FAST_DEFAULT : !!opts.fast;
    var zs = ctx.zs, level = opts.level == null ? LV_FLAT : opts.level, colsIn = input && input.colsIn || null, rowsIn = input && (input.rowsIn || (colsIn ? [] : null)), text = rowsIn ? '' : td.decode(input), lines, rows = rowsIn || [], i, j, r, nl = 0, at = -1;
    if (!rowsIn) {   // B18b: row objects given, no text to parse
    // fast path: one JSON.parse of the whole block as an array (same row count as lines, or fall back to line by line)
    while ((at = text.indexOf('\n', at + 1)) >= 0) nl++;
    if (text.charCodeAt(text.length - 1) !== 10) nl++;
    for (j = text.length; j > 0 && text.charCodeAt(j - 1) === 10; j--);     // trailing newlines off by hand: /\n+$/ retried every run of newlines (slow, and quadratic on a long run of blank lines)
    try { r = JSON.parse('[' + (j < text.length ? text.slice(0, j) : text).replace(/\n/g, ',') + ']'); if (r.length === nl) rows = r; } catch (e) { rows = []; }
    if (rows.length) { for (i = 0; i < rows.length; i++) { r = rows[i]; if (r === null || typeof r !== 'object' || Array.isArray(r)) { rows = []; break; } } }
    lines = rows.length ? [] : text.split('\n');
    for (i = 0; i < lines.length; i++) { var l = lines[i]; if (l.charCodeAt(l.length - 1) === 13) l = l.slice(0, -1); if (!l.trim()) continue; try { r = JSON.parse(l); } catch (e) { return null; } if (r === null || typeof r !== 'object' || Array.isArray(r)) return null; rows.push(r); }
    }
    var n = colsIn ? colsIn.b - colsIn.a : rows.length, keys = [], seen = new Map(), cols = [], k, v, jx;
    var chk26 = !!(rowsIn && opts._b26), t26, pb = (n + 7) >> 3, ord = opts.exact ? { map: new Map(), list: [], ids: new Array(n) } : null, sq, pk = [], px = [], q, pls = [], cs21 = [], c21, x21, pre21 = [];
    if (chk26 && !colsIn && !(B61 && !ord)) b26Rows(rows, n);   // B65: b61Loop checks each row as it reads it
    if (colsIn) b34Fill(colsIn, n, pb, keys, seen, cols, cs21, pls);
    else if (B61 && !ord) b61Loop(rows, n, pb, keys, seen, cols, cs21, pls, chk26);
    else for (i = 0; i < n; i++) {   // B21a: one pass; a key at the same position as in the previous row is matched by a string compare, not a Map lookup
      r = rows[i]; sq = ord ? [] : null; q = 0;
      for (k in r) { if (pk[q] === k) jx = px[q]; else { jx = seen.get(k); if (jx === undefined) { jx = keys.length; seen.set(k, jx); keys.push(k); cols.push(null); cs21.push({ a: null, nb: new Float64Array(n), np: null, m: 0, c: 0 }); pls.push(new Uint8Array(pb)); } pk[q] = k; px[q] = jx; }
        q++; pls[jx][i >> 3] |= 1 << (i & 7); x21 = r[k]; c21 = cs21[jx];
        if (c21.a !== null) c21.a.push(x21); else if (typeof x21 === 'number') { c21.nb[c21.m++] = x21; c21.c++; } else if (x21 === null) { if (c21.np === null) c21.np = new Uint8Array(pb); c21.np[c21.c >> 3] |= 1 << (c21.c & 7); c21.c++; } else { c21.a = b21Generic(c21); c21.a.push(x21); c21.nb = null; }
        if (sq) sq.push(jx); }
      if (ord) { var sk = sq.join(','), oid = ord.map.get(sk); if (oid === undefined) { oid = ord.list.length; ord.map.set(sk, oid); ord.list.push(sq); } ord.ids[i] = oid; }
    }
    var fl21 = []; var planes = new Uint8Array(pb * keys.length); for (j = 0; j < pls.length; j++) planes.set(pls[j], j * pb);
    for (j = 0; j < cs21.length; j++) { c21 = cs21[j]; pre21.push(null); if (c21.bc) { cols[j] = c21; pre21[j] = 3; continue; } if (c21.a !== null) { cols[j] = c21.a; if (chk26) b26Vals(c21.a); continue; }   // B21c: number columns, typed
      if (c21.m === c21.c && c21.c > 0) { cols[j] = c21.nb.subarray(0, c21.c); pre21[j] = 1; fl21[j] = c21.fl || null; }   // B25d: flags are taken just before the column is encoded, so the kernel reads the column once
      else if (c21.m > 0 && c21.c > 1 && NULL_MODE === 'plane') { cols[j] = c21; pre21[j] = 2; }
      else { cols[j] = b21Generic(c21); if (chk26) b26Vals(cols[j]); } }
    var enc = [], frames = [], meta = { keys: keys, cols: [] }, zone = [];
    var tm21 = opts.templates === false ? 0 : opts.templates === true ? 2 : 1, es = new Array(cols.length), wait = null, rc = opts._rcol, capB = SUMCAP, sqB = capB ? { a0: SUMA, R: capB.R } : null;   // capB: where this block's summary parts go (the block may finish after SUMCAP is reset)
    for (j = 0; j < cols.length; j++) {
      if (rc && pre21[j] && pre21[j] !== 3 && (pre21[j] === 1 ? cols[j].length : cols[j].c) >= B28_MIN) {   // B28: a big typed number column is encoded in a helper (its Float64Array moves there)
        (wait || (wait = [])).push(rc(j, pre21[j], cols[j], keys[j], level, tm21, chk26, sqB && (pre21[j] === 1 ? cols[j].length : cols[j].c) === n ? sqB : null).then(function (j2) { return function (r) { if (r.bail) throw B26_BAIL; if (r.e.t === 'N') NMARK++; if (r.e.t === 'W') WMARK++; if (r.sb && capB) capPut(capB, keys[j2], r.sb); es[j2] = r; }; }(j)));
        cols[j] = []; continue; }
      es[j] = b28Col(pre21[j], cols[j], keys[j], zs, level, tm21, chk26, fl21[j], sqB && (pre21[j] === 1 || pre21[j] === 2) && (pre21[j] === 1 ? cols[j].length : cols[j].c) === n ? sqB : null); if (es[j].sb && capB) capPut(capB, keys[j], es[j].sb);
    }
    function finish() {
      for (j = 0; j < cols.length; j++) {
        var e = es[j].e;
        if (e.t === 'M' || (e.p && e.p.t === 'M')) MMARK++;
        meta.cols.push({ t: e.t, p: e.p, n: e.n, f: e.z.map(function (z) { return [z[0], z[1].length, z[2]]; }), st: e.st, _z: e.z });
        for (i = 0; i < e.z.length; i++) frames.push(e.z[i][1]);
        if (es[j].zn) zone.push([fnvStr('.' + keys[j]), es[j].zn[0], es[j].zn[1], es[j].zn[2]]);
      }
    if (ord) { var oB = te.encode(JSON.stringify(ord.list)), oz = zs.compress(oB, level), od = typedColumn(ord.ids), odz = zs.compress(od[2], level); meta.ord = [oB.length, oz.length, od[0], od[2].length, odz.length]; frames.unshift(oz, odz); }
    var mB = te.encode(JSON.stringify(withColumnInfo(meta, opts, zs))), zm = zs.compress(mB, level), zp = zs.compress(planes, level);
    var hdr = te.encode(JSON.stringify({ k: 'f', n: n, m: [mB.length, zm.length], pl: [planes.length, zp.length] }));
    var out = concat([u32le(hdr.length), hdr, zm, zp].concat(frames)); return { bytes: out, rows: n, zone: zone, kind: 'f', prefix: out.length - colBytes(meta), eqf: !ord && eqWant(opts) && out.length <= NX_A_MAXB ? [keys, es.map(function (x) { return x.e; }), out.length] : 0 };   // built only for the block that is kept (eqOf)
    }
    if (wait) return { wait: Promise.all(wait).then(finish) };
    return finish();
  }
  // Text columns given as bytes ({ bytes: Uint8Array of UTF-8, start, end: one offset pair per value, value i = bytes[start[i] .. end[i]) }), as Arrow keeps text: the plain ('s') and
  // dictionary ('D') layouts are built straight from the bytes, by the same rules and with the same frames the string path builds from the same values (labels in first-seen order,
  // the count stopping where the string path stops), so the file is the same bytes and no JS string is made. Values that could take another layout (hex, UUID, IPv4: tested on the
  // first value), a 0 byte inside a value, or templates: true go through the string path instead (same file, slower).
  function isByteHolder(x) { return !!x && !ArrayBuffer.isView(x) && x.bytes instanceof Uint8Array && x.start instanceof Int32Array && x.end instanceof Int32Array; }   // since 0.15.0: the arrays a text:'bytes' read fills (unpackColumns { into: { key: { bytes, start, end } } })
  function isByteCol(x) { return !!x && !Array.isArray(x) && !ArrayBuffer.isView(x) && x.bytes instanceof Uint8Array && x.start != null && x.end != null && typeof x.start.length === 'number' && x.start.length === x.end.length; }
  function byteColStrings(bc, a, n) { var out = new Array(n), B = bc.bytes, S = bc.start, E = bc.end, i; for (i = 0; i < n; i++) out[i] = td.decode(B.subarray(S[a + i], E[a + i])); return out; }
  // byteCol kernel (from the text-columns research; source in wasm/flatscan.c: bcscan, bcdict, bcjoin): the checks, the distinct-value hash and the joins of a text column given as bytes, in WebAssembly (the template builder's instance)
  var BK = (typeof globalThis !== 'undefined' && globalThis.__BK !== undefined) ? globalThis.__BK : 1;
  function bkLoad() { if (!BK) return null; try { var K = sdw(); return K.x.bcscanw ? K : null; } catch (e) { return null; } }
  function bkPrep(K, B, S, E, a, n, HB) {
    var X = K.x, blen = B.length, p = K.heap, L = {};
    function take(z) { var r = p; p = (p + z + 15) & ~15; return r; }
    L.B = take(blen + 16); L.S = take(n * 4); L.E = take(n * 4); L.codes = take(n * 4); L.lab = take(n * 4); L.lh = take(n * 4); L.tab = take(HB * 4); L.idx = take(n * 4); L.out = take(blen + n + 16);
    if (p > 1610612736) return null;
    if (p > X.memory.buffer.byteLength) X.memory.grow(Math.ceil((p - X.memory.buffer.byteLength) / 65536));
    var buf = X.memory.buffer; new Uint8Array(buf, L.B, blen).set(B); new Int32Array(buf, L.S, n).set(S.subarray(a, a + n)); new Int32Array(buf, L.E, n).set(E.subarray(a, a + n));
    return L;
  }
  function bkJoin(K, L, rows, cnt) {
    var X = K.x, ip = 0; if (rows) { new Int32Array(X.memory.buffer, L.idx, cnt).set(rows); ip = L.idx; }
    var len = (L.w ? X.bcjoinw : X.bcjoin)(L.B, L.S, L.E, ip, cnt, L.out); return new Uint8Array(X.memory.buffer, L.out, len).slice();
  }
  function bcUniqueFixed(B, S, E, a, n) { var m = n < 8 ? n : 8, i, j, k, l = E[a] - S[a], s0, s1; for (i = 1; i < m; i++) if (E[a + i] - S[a + i] !== l) return false; for (i = 1; i < m; i++) for (j = 0; j < i; j++) { s0 = S[a + i]; s1 = S[a + j]; for (k = 0; k < l && B[s0 + k] === B[s1 + k]; k++); if (k === l) return false; } return true; }   // the first 8 values are one length and pairwise different (unique hex ids, UUIDs): only then do the 16+ even and 36 length tests keep the string path; rule from the text-columns research
  var BC_UTF8 = null;
  // dictionary column input { kind: 'dict', labels: { bytes, start, end }, ids: Uint8Array|Uint16Array|Int32Array (one label number per row) }; the block's labels are renumbered in first-seen order so the bytes equal packing the same text. Idea and first version: the parse-research thread
  function isDictCol(x) { return !!x && !Array.isArray(x) && !ArrayBuffer.isView(x) && x.kind === 'dict' && isByteCol(x.labels) && x.ids && ArrayBuffer.isView(x.ids) && typeof x.ids.length === 'number'; }
  // Typed timestamp columns (since 0.13.4): { kind: 'ts', unit: 's' | 'ms' | 'us', values: Float64Array (NaN = empty), fmt?: 'YYYY-MM-DD[T ]HH:MM:SS[.fff|.ffffff]' } is the same column as the text it stands for (the date column W, or the
  // text path's own answer when W does not apply), with no text built or parsed. Without fmt the form is T and no fraction for 's', T.fff for 'ms', T.ffffff for 'us'.
  function isTsCol(x) { return !!x && !Array.isArray(x) && !ArrayBuffer.isView(x) && x.kind === 'ts' && (x.unit === 's' || x.unit === 'ms' || x.unit === 'us') && x.values instanceof Float64Array; }
  function tsForm(x) {
    var m, f;
    if (x.fmt === undefined) return x.unit === 's' ? 1 : x.unit === 'ms' ? 0 : 4;
    m = /^YYYY-MM-DD([T ])HH:MM:SS(?:\.(f{3}|f{6}))?$/.exec(String(x.fmt)); if (!m) throw new Error('LfcPack: timestamp column fmt must be YYYY-MM-DD[T or space]HH:MM:SS with no fraction, .fff or .ffffff');
    f = !m[2] ? 1 : m[2].length === 3 ? 0 : 4; return m[1] === ' ' ? f | 2 : f;
  }
  function tsStore(x, a0, n, f) {   // the values a0..a0+n as stored numbers (ms, or us for the six-digit forms); null when one is NaN; throws when a value does not fit its form
    var v = x.values, out = new Float64Array(n), mul = x.unit === 's' ? (f & 4 ? 1e6 : 1000) : x.unit === 'ms' ? (f & 4 ? 1000 : 1) : (f & 4 ? 1 : 0.001), i, t, nan = false, lim = f & 4 ? 9007199254740991 : 253402300799999, cut = f & 1 ? (f & 4 ? 1e6 : 1000) : 1;
    for (i = 0; i < n; i++) { t = v[a0 + i]; if (t !== t) { nan = true; continue; } t *= mul;
      if (!(t >= 0 && t <= lim && t % cut === 0)) throw new Error('LfcPack: timestamp column value ' + (a0 + i) + ' is outside the years 1970 to 9999 or has more precision than its fmt'); out[i] = t; }
    return nan ? null : out;
  }
  function tsText(x, a0, n, f) {   // the text of the values (null for NaN): what a caller would have handed over as strings
    var v = x.values, mul = x.unit === 's' ? (f & 4 ? 1e6 : 1000) : x.unit === 'ms' ? (f & 4 ? 1000 : 1) : (f & 4 ? 1 : 0.001), keep = [], nums = [], i, t, out = new Array(n), txt, q = 0, lim = f & 4 ? 9007199254740991 : 253402300799999, cut = f & 1 ? (f & 4 ? 1e6 : 1000) : 1;
    for (i = 0; i < n; i++) { t = v[a0 + i]; if (t !== t) { out[i] = null; continue; } t *= mul;
      if (!(t >= 0 && t <= lim && t % cut === 0)) throw new Error('LfcPack: timestamp column value ' + (a0 + i) + ' is outside the years 1970 to 9999 or has more precision than its fmt'); keep.push(i); nums.push(t); }
    txt = nums.length ? dateCol(Float64Array.from(nums), nums.length, f) : []; for (i = 0; i < keep.length; i++) out[keep[i]] = txt[q++]; return out;
  }
  function tsCol(x, a0, n, zs, level, tmode, key) {
    var f = tsForm(x), a = tsStore(x, a0, n, f), w;
    if (a && n >= 2 && DATE_MODE && dateMany(a, n)) { w = dateWrap({ f: f, a: a }, zs, level, key); if (w) return w; }
    return encodeColumn(tsText(x, a0, n, f), zs, level, tmode, undefined, key);   // empty cells, few different values or a short column: the text path decides, so the bytes are the text's
  }
  function dictStrings(dc, a, n) { var D = dc.labels, B = D.bytes, out = new Array(n), cache = new Array(D.start.length), i, c; for (i = 0; i < n; i++) { c = dc.ids[a + i]; out[i] = cache[c] !== undefined ? cache[c] : (cache[c] = td.decode(B.subarray(D.start[c], D.end[c]))); } return out; }
  function dcUniqueFixed(D, ids, a, n) { var m = n < 8 ? n : 8, i, j, k, l = D.end[ids[a]] - D.start[ids[a]], s0, s1, B = D.bytes; for (i = 1; i < m; i++) if (D.end[ids[a + i]] - D.start[ids[a + i]] !== l) return false; for (i = 1; i < m; i++) for (j = 0; j < i; j++) { s0 = D.start[ids[a + i]]; s1 = D.start[ids[a + j]]; for (k = 0; k < l && B[s0 + k] === B[s1 + k]; k++); if (k === l) return false; } return true; }   // bcUniqueFixed on a dictionary column's first values
  // Shared label tables (since 0.13.0): a dictionary column that a caller hands over whole (packBlock, { kind: 'dict', labels, ids }) and that is cut into several blocks writes its labels once, in a footer table (section 19)
  // named by the XXH64 of the labels joined by 0; each block's 'D' layout then carries p.sh (the name) and only the piece-wide codes. SHW is the table list of the piece being written (set around the block calls).
  var SHW = null;
  function setSHW(x) { var o = SHW; SHW = x; return o; }
  function DL(p, f) { return p.sh ? labsOf(p.sh) : tdr.decode(f).split('\0'); }
  function shJoin(dc, hi) {   // the labels joined by 0 and their name, or null when this column cannot be shared
    var D = dc.labels, B = D.bytes, S = D.start, E = D.end, NL = S.length, len = 0, i, p = 0, o, j, id;
    if (!(S3_OK && NL > 1)) return null;
    for (i = 0; i < NL; i++) len += E[i] - S[i];
    o = new Uint8Array(len + NL - 1); for (i = 0; i < NL; i++) { if (i) o[p++] = 0; o.set(B.subarray(S[i], E[i]), p); p += E[i] - S[i]; }
    if ((hi & 128) && !utf8Valid(o)) return null;
    try { id = hash(o, 'xxh64'); } catch (e2) { return null; }
    return { j: o, id: id, n: NL };
  }
  var S3_OK = true;
  function byteColDict(dc, a, n, zs, level, tmode, key) {
    var D = dc.labels, B = D.bytes, S = D.start, E = D.end, NL = S.length, codes = dc.ids, i, k, s, e, hi = 0, best = null;
    var fb = function () { return encodeColumn(dictStrings(dc, a, n), zs, level, tmode, undefined, key); };
    if (!n || tmode === 2) return fb();
    for (i = 0; i < NL; i++) { s = S[i]; e = E[i]; if (!(s >= 0 && e >= s && e <= B.length)) throw new Error('LfcPack: text column "' + key + '": label ' + i + ' has offsets outside its bytes'); for (k = s; k < e; k++) { if (B[k] === 0) return fb(); hi |= B[k]; } }
    var c0 = codes[a]; if (!(c0 >= 0 && c0 < NL)) throw new Error('LfcPack: text column "' + key + '": code out of range');
    s = S[c0]; e = E[c0]; var L0 = e - s, ip = L0 >= 7 && L0 <= 15, dots = 0;
    for (k = s; k < e && ip; k++) { if (B[k] === 46) dots++; else if (B[k] < 48 || B[k] > 57) ip = false; }
    if ((((L0 >= 16 && (L0 & 1) === 0) || L0 === 36) && dcUniqueFixed(D, codes, a, n)) || (ip && dots === 3)) { var asc0 = true; for (k = s; k < e; k++) if (B[k] > 127) asc0 = false; if (asc0) return fb(); }
    var cap = tmode && n >= 16 && !(tmode === 1 && tmplSlow) ? 2 : 4;
    if (cap === 2) return fb();
    if (FAST_ON && FLT !== null) level = FLT;   // fast: text frames at the faster zstd level, as the string path does
    if (FAST_ON && FSK && n >= 4096 && manyDistinctDC(dc, a)) return fb();
    if (SHW && n < codes.length && NL * 4 <= codes.length && NL < 65536) {   // a block of a bigger piece: the labels go once into the piece's table, the codes stay the piece's own
      var sj = dc.__shj; if (sj === undefined) { sj = dc.__shj = shJoin(dc, hi); }
      if (sj && NL > 256) {   // wider piece-wide codes than the block needs: share only when the labels saved pay for the extra code bits (taxi fares)
        var sn = new Uint8Array(NL), nd = 0, lbb = 0, ex;
        for (i = 0; i < n; i++) { ex = codes[a + i]; if (ex >= 0 && ex < NL && !sn[ex]) { sn[ex] = 1; nd++; lbb += E[ex] - S[ex] + 1; } }
        if (((32 - Math.clz32(NL - 1)) - Math.max(1, 32 - Math.clz32(nd - 1))) * n / 8 > lbb * 0.25) sj = null;
      }
      if (sj) {
        if (!SHW.tabs[sj.id]) { SHW.tabs[sj.id] = sj; SHW.n++; }
        var cg = new Array(n), cx, wg = Math.max(1, 32 - Math.clz32(NL - 1)), cbg, bestg = null;
        for (i = 0; i < n; i++) { cx = codes[a + i]; if (!(cx >= 0 && cx < NL)) throw new Error('LfcPack: text column "' + key + '": code out of range'); cg[i] = cx; }
        if (NL > 256) { var u16g = new Uint16Array(n); for (i = 0; i < n; i++) u16g[i] = cg[i]; cbg = new Uint8Array(u16g.buffer); } else { cbg = new Uint8Array(n); for (i = 0; i < n; i++) cbg[i] = cg[i]; }
        bestg = addCand(zs, level, bestg, 'D', { w: 0, wide: NL > 256, sh: sj.id }, [new Uint8Array(0), cbg], n, { distinct: NL });
        bestg = addCand(zs, level, bestg, 'D', { w: wg, wide: false, sh: sj.id }, [new Uint8Array(0), bitpack(cg, wg)], n, { distinct: NL });
        return settle(zs, level, bestg);
      }
    }
    var map = new Int32Array(NL).fill(-1), lab = [], cc = new Int32Array(n), c;
    for (i = 0; i < n; i++) { c = codes[a + i]; if (!(c >= 0 && c < NL)) throw new Error('LfcPack: text column "' + key + '": code out of range'); if (map[c] < 0) { if (lab.length * 4 > n) return fb(); map[c] = lab.length; lab.push(c); } cc[i] = map[c]; }
    var nl = lab.length; if (nl * 4 > n || nl >= 65536) return fb();
    if (hi & 128) { if (!BC_UTF8) BC_UTF8 = new TextDecoder('utf-8', { fatal: true }); for (i = 0; i < nl; i++) try { BC_UTF8.decode(B.subarray(S[lab[i]], E[lab[i]])); } catch (er) { throw new Error('LfcPack: text column "' + key + '" is not valid UTF-8'); } }
    var len = 0, j, p = 0, o; for (j = 0; j < nl; j++) len += E[lab[j]] - S[lab[j]]; o = new Uint8Array(len + (nl ? nl - 1 : 0)); for (j = 0; j < nl; j++) { if (j) o[p++] = 0; o.set(B.subarray(S[lab[j]], E[lab[j]]), p); p += E[lab[j]] - S[lab[j]]; }
    var lb = o, wd = Math.max(1, 32 - Math.clz32(nl - 1)), cb, ca = new Array(n);
    for (i = 0; i < n; i++) ca[i] = cc[i];
    if (nl > 256) { var u16 = new Uint16Array(n); for (i = 0; i < n; i++) u16[i] = cc[i]; cb = new Uint8Array(u16.buffer); } else { cb = new Uint8Array(n); for (i = 0; i < n; i++) cb[i] = cc[i]; }
    function cand(t, p2, frames, st) { best = addCand(zs, level, best, t, p2, frames, n, st); }
    cand('D', { w: 0, wide: nl > 256 }, [lb, cb], { distinct: nl });
    cand('D', { w: wd, wide: false }, [lb, bitpack(ca, wd)], { distinct: nl });
    return settle(zs, level, best);
  }
  function byteCol(bc, a, n, zs, level, tmode, key) {
    var B = bc.bytes, S = bc.start, E = bc.end, BL = B.length, i, k, s, e, tot = 0, hi = 0, best = null;
    var bk = n >= 16 ? bkLoad() : null, KL = null, wide = false, fl = 0, HB = 1 << Math.max(10, Math.min(20, 32 - Math.clz32(n * 2)));
    if (bk) { for (i = 0, k = n < 64 ? n : 64, s = 0; i < k; i++) s += E[a + i] - S[a + i]; wide = s >= k * 16;   // values of 16 bytes or more on average (first 64 sampled): the 16-byte-at-a-time scan, 8-byte hash and memory.copy join; short values keep the byte loops, which are faster for them
      KL = bkPrep(bk, B, S, E, a, n, HB); if (KL) { KL.w = wide; fl = (wide ? bk.x.bcscanw : bk.x.bcscan)(KL.B, BL, KL.S, KL.E, n); if (fl & 3) KL = null; else { hi = fl & 4 ? 128 : 0; tot = bk.x.bctot(); } } }
    if (!KL) { for (i = 0; i < n; i++) { s = S[a + i]; e = E[a + i]; if (!(s >= 0 && e >= s && e <= BL)) throw new Error('LfcPack: text column "' + key + '": value ' + (a + i) + ' has offsets outside its bytes'); for (k = s; k < e; k++) { if (B[k] === 0) return encodeColumn(byteColStrings(bc, a, n), zs, level, tmode, undefined, key); hi |= B[k]; } tot += e - s; } }
    if (n >= 2 && DATE_MODE) { var dnC = dateNumsBC(B, S, E, a, n), wC = dnC && dateWrap(dnC, zs, level, key); if (wC) return wC; }
    if (!n || tmode === 2) return encodeColumn(byteColStrings(bc, a, n), zs, level, tmode, undefined, key);
    s = S[a]; e = E[a]; var L0 = e - s, ip = L0 >= 7 && L0 <= 15, dots = 0;
    for (k = s; k < e && ip; k++) { if (B[k] === 46) dots++; else if (B[k] < 48 || B[k] > 57) ip = false; }
    if ((((L0 >= 16 && (L0 & 1) === 0) || L0 === 36) && bcUniqueFixed(B, S, E, a, n)) || (ip && dots === 3)) { var asc0 = true; for (k = s; k < e; k++) if (B[k] > 127) asc0 = false; if (asc0) return encodeColumn(byteColStrings(bc, a, n), zs, level, tmode, undefined, key); }
    var cap = tmode && n >= 16 && !(tmode === 1 && tmplSlow) ? 2 : 4;
    if (cap === 2) return encodeColumn(byteColStrings(bc, a, n), zs, level, tmode, undefined, key);   // the template layout can be tried: the string path decides
    if (FAST_ON && FLT !== null) level = FLT;   // fast: text frames at the faster zstd level, as the string path does
    // distinct values, first-seen order, stopping where the string path's Map count stops (labels * 4 > n at a new value)
    var head = new Int32Array(KL ? 1 : HB).fill(-1), nxt = [], lab = [], codes = new Int32Array(n), stop = FAST_ON && FSK && n >= 4096 && manyDistinctBC(B, S, E, a), h, c, q, ls, le, m;   // fast: a column whose first 1,024 values are nearly all different skips the dictionary count (the string path decides the same way)
    if (stop) { }
    else if (KL) { var X = bk.x; new Uint32Array(X.memory.buffer, KL.tab, HB).fill(0); var r0 = (KL.w ? X.bcdictw : X.bcdict)(KL.B, KL.S, KL.E, n, KL.codes, KL.lab, KL.lh, KL.tab, HB) >>> 0; if (r0 === 0xFFFFFFFF) stop = true; else { var bf = X.memory.buffer; lab = Array.from(new Int32Array(bf, KL.lab, r0)); codes = new Int32Array(bf, KL.codes, n).slice(); } }
    else for (i = 0; i < n; i++) {
      s = S[a + i]; e = E[a + i]; h = 2166136261; for (k = s; k < e; k++) h = Math.imul(h ^ B[k], 16777619); h = (h ^ (e - s)) >>> 0;
      c = head[h & (HB - 1)];
      while (c >= 0) { ls = S[a + lab[c]]; le = E[a + lab[c]]; if (le - ls === e - s) { for (m = 0; m < e - s && B[ls + m] === B[s + m]; m++); if (m === e - s) break; } c = nxt[c]; }
      if (c < 0) { if (lab.length * 4 > n) { stop = true; break; } c = lab.length; lab.push(i); nxt.push(head[h & (HB - 1)]); head[h & (HB - 1)] = c; }
      codes[i] = c;
    }
    function joinOf(idx, cnt) { var len = 0, j, p = 0, o; for (j = 0; j < cnt; j++) len += E[a + idx(j)] - S[a + idx(j)]; o = new Uint8Array(len + (cnt ? cnt - 1 : 0)); for (j = 0; j < cnt; j++) { if (j) o[p++] = 0; var x = S[a + idx(j)], y = E[a + idx(j)]; if (y - x > 16) { o.set(B.subarray(x, y), p); p += y - x; } else while (x < y) o[p++] = B[x++]; } return o; }
    function utf8Check(u) { if ((hi & 128) && !utf8Valid(u)) throw new Error('LfcPack: text column "' + key + '" is not valid UTF-8'); }
    function cand(t, p, frames, st) { best = addCand(zs, level, best, t, p, frames, n, st); }
    var nl = lab.length;
    if (stop || nl * 4 > n || nl >= 65536) { var all = KL ? bkJoin(bk, KL, null, n) : joinOf(function (j) { return j; }, n); utf8Check(all); cand('s', {}, dlOf([all], nl)); return settle(zs, level, best); }
    var lb = KL ? bkJoin(bk, KL, lab, nl) : joinOf(function (j) { return lab[j]; }, nl); utf8Check(lb);   // B73: every value is one of the labels, so checking the distinct values checks them all
    var wd = Math.max(1, 32 - Math.clz32(nl - 1)), cb, ca = new Array(n);
    for (i = 0; i < n; i++) ca[i] = codes[i];
    if (nl > 256) { var u16 = new Uint16Array(n); for (i = 0; i < n; i++) u16[i] = codes[i]; cb = new Uint8Array(u16.buffer); } else { cb = new Uint8Array(n); for (i = 0; i < n; i++) cb[i] = codes[i]; }
    cand('D', { w: 0, wide: nl > 256 }, [lb, cb], { distinct: nl });
    cand('D', { w: wd, wide: false }, [lb, bitpack(ca, wd)], { distinct: nl });
    return settle(zs, level, best);
  }
  // Well-formed UTF-8 (the same bytes TextDecoder fatal accepts: no overlongs, no surrogates, nothing past U+10FFFF), checked in place: no string is made (since 0.26.7; from the Workbench thread: Wikimedia H4 import 9% quicker in Chromium). ASCII runs go 4 bytes at a time.
  function utf8Valid(u) {
    var n = u.length, i = 0, w = null, wb = 0, off = u.byteOffset, c, c1, c2, c3, k, m;
    if (n >= 64) { wb = off & ~3; w = new Uint32Array(u.buffer, wb, (off + n - wb) >> 2); }   // whole words of the buffer: an ASCII run is read 4 bytes at a time whatever the view's offset
    while (i < n) {
      c = u[i];
      if (c < 128) {
        if (w !== null && ((off + i) & 3) === 0) { k = (off + i - wb) >> 2; m = w.length; while (k < m && (w[k] & 0x80808080) === 0) k++; i = (k << 2) + wb - off; if (i >= n) break; c = u[i]; if (c < 128) { i++; continue; } }
        else { i++; continue; }
      }
      if (c < 0xC2) return false;
      if (c < 0xE0) { if (i + 1 >= n || (u[i + 1] & 0xC0) !== 0x80) return false; i += 2; continue; }
      if (c < 0xF0) { if (i + 2 >= n) return false; c1 = u[i + 1]; c2 = u[i + 2]; if ((c1 & 0xC0) !== 0x80 || (c2 & 0xC0) !== 0x80 || (c === 0xE0 && c1 < 0xA0) || (c === 0xED && c1 > 0x9F)) return false; i += 3; continue; }
      if (c < 0xF5) { if (i + 3 >= n) return false; c1 = u[i + 1]; c2 = u[i + 2]; c3 = u[i + 3]; if ((c1 & 0xC0) !== 0x80 || (c2 & 0xC0) !== 0x80 || (c3 & 0xC0) !== 0x80 || (c === 0xF0 && c1 < 0x90) || (c === 0xF4 && c1 > 0x8F)) return false; i += 4; continue; }
      return false;
    }
    return true;
  }
  var B28_MIN = 2048;   // 0.27.2: was 8192. Wide tables get blocks of a few thousand rows (SBA awards, 116 columns: about 4,200 rows a block), so no column reached 8,192 and every helper sat idle during the save; same bytes
  // B74p6: a Float64Array column with NaN (an empty cell) becomes the numbers-and-nulls state the row loop builds ({ nb: the numbers, np: null plane, m, c }), in one pass: the same bytes as a plain array with nulls, without the generic path (7-9x slower in Chromium and Firefox)
  var NANFL = null;   // the flags the kernel computed for the column nanSplit just found free of NaN (so b28Col does not read the column again)
  function nanSplit(v, n, pb) { var i, m = 0, np = null, o; NANFL = null; if (n >= NK_MIN && v instanceof Float64Array) { var f0 = nkFlags(v, n); if (!f0.nf) { NANFL = f0; return null; } } for (i = 0; i < n; i++) if (v[i] !== v[i]) break; if (i === n) return null; o = new Float64Array(n); np = new Uint8Array(pb); for (i = 0; i < n; i++) { if (v[i] !== v[i]) np[i >> 3] |= 1 << (i & 7); else o[m++] = v[i]; } return { a: null, nb: o, np: np, m: m, c: n }; }
  // B34 (research): a block given as columns ({ keys, A: one array per key, a, b }) fills the same column state the B21a row loop builds, with no row objects. Every row holds every key.
  function b34Fill(ci, n, pb, keys, seen, cols, cs21, pls) {
    var full = new Uint8Array(pb), j, i, x, c21, arr, a = ci.a; full.fill(255); if (n & 7) full[pb - 1] = (1 << (n & 7)) - 1;
    for (j = 0; j < ci.keys.length; j++) { keys.push(ci.keys[j]); seen.set(ci.keys[j], j); cols.push(null); pls.push(full); arr = ci.A[j];
      if (isDictCol(arr)) { cs21.push({ a: null, nb: null, np: null, m: 0, c: n, bc: arr, a0: a, dc: true }); continue; }
      if (isTsCol(arr)) { cs21.push({ a: null, nb: null, np: null, m: 0, c: n, bc: arr, a0: a, ts: true }); continue; }
      if (isByteCol(arr)) { cs21.push({ a: null, nb: null, np: null, m: 0, c: n, bc: arr, a0: a }); continue; }   // a text column as UTF-8 bytes plus value offsets: encoded from the bytes (byteCol), no strings
      if (!Array.isArray(arr)) { if (ci.view && arr instanceof Float64Array) { var vw = arr.subarray(a, a + n); c21 = nanSplit(vw, n, pb); cs21.push(c21 || { a: null, nb: vw, np: null, m: n, c: n, fl: NANFL }); continue; } c21 = { a: null, nb: new Float64Array(n), np: null, m: n, c: n }; c21.nb.set(arr.subarray(a, a + n)); c21 = nanSplit(c21.nb, n, pb) || c21; cs21.push(c21); continue; }   // ci.view (packBlock(columns), no helpers): a Float64Array is read in place, not copied   // a typed number column: one copy, no per-value work
      c21 = { a: null, nb: new Float64Array(n), np: null, m: 0, c: 0 }; cs21.push(c21);
      for (i = 0; i < n; i++) { x = arr[a + i];
        if (c21.a !== null) c21.a.push(x); else if (typeof x === 'number') { c21.nb[c21.m++] = x; c21.c++; } else if (x === null) { if (c21.np === null) c21.np = new Uint8Array(pb); c21.np[c21.c >> 3] |= 1 << (c21.c & 7); c21.c++; } else { c21.a = b21Generic(c21); c21.a.push(x); c21.nb = null; } } }
  }
  // one column of the general flat writer, as writeFlatBlock0 encodes it: pre 1 = a typed number column, 2 = numbers and nulls ({ nb, np, m, c }), else a generic array; -> { e, zn: zone entry [min, max, count] or null }
  function nz0(pre, a) { var v = pre === 2 ? a.nb.slice(0, a.m) : new a.constructor(a), i; for (i = 0; i < v.length; i++) if (v[i] === 0) v[i] = 0; return pre === 2 ? { a: a.a, nb: v, np: a.np, m: a.m, c: a.c } : v; }   // a copy with every -0 made 0 (the caller's arrays are never changed)
  function b28Col(pre, a, key, zs, level, tm21, chk26, pf, sq) {   // sq (since 0.15.0): { a0, R } when the save wants this block's part of the column summary (blockStats), read before the column is encoded
    var e, fl = null, zn = null, i, mn, mx, c21, sb = null, rr, k;
    if (sq && pre === 1) sb = blockStats(a, a.length, sq.a0, sq.R);
    else if (sq && pre === 2) { rr = new Float64Array(a.c); for (i = 0, k = 0; i < a.c; i++) rr[i] = a.np && (a.np[i >> 3] >> (i & 7) & 1) ? NaN : a.nb[k++]; sb = blockStats(rr, a.c, sq.a0, sq.R); }
    NKD.want = !!sb && sb.dtw === sb.dtw && sb.dtw !== false; NKD.lo = NKD.want ? sb.dtw : 0; NKD.res = null;
    if (pre === 1) fl = pf || b21Flags(a, a.length); else if (pre === 2) fl = b21Flags(a.nb, a.m);
    if (chk26 && fl && fl.nz && !fl.nf && (pre === 1 || pre === 2)) return b28Col(pre, nz0(pre, a), key, zs, level, tm21, chk26, undefined, sq);   // since 0.26.13: -0 is stored as 0, as the text path (JSON) always did, instead of sending the whole block down the text path
    if (chk26 && fl && (fl.nz || fl.nf)) throw B26_BAIL;
    if (pre === 2) { c21 = a; NN_FLAGS[0] = fl.nz; NN_FLAGS[1] = fl.ai; e = nullNumBest({ nn: c21.nb.subarray(0, c21.m), pl: c21.np, m: c21.m, nz: fl.nz, ai: fl.ai }, null, c21.c, zs, level, tm21, key); if (!e) e = encodeColumn(b21Generic(c21), zs, level, tm21, undefined, key); a = []; }
    else if (pre === 3) e = a.ts ? tsCol(a.bc, a.a0, a.c, zs, level, tm21, key) : a.dc ? byteColDict(a.bc, a.a0, a.c, zs, level, tm21, key) : byteCol(a.bc, a.a0, a.c, zs, level, tm21, key);
    else if (pre === 1) e = settle(zs, level, encodeColumn0(a, zs, level, tm21, undefined, key, fl));
    else e = encodeColumn(a, zs, level, tm21, undefined, key);
    NK_BUF = null; if (NKD.res && sb) sb.dt = NKD.res; NKD.want = false; NKD.res = null;
    if (e.t === 'N' && (e.p.t === 'V' || e.p.t === 'B' || e.p.t === 'F' || e.p.t === 'M') && e.nn.length) { mn = Infinity; mx = -Infinity; if (NKZ.v === e.nn) { mn = NKZ.mn; mx = NKZ.mx; i = e.nn.length; } else i = 0; for (; i < e.nn.length; i++) { if (e.nn[i] < mn) mn = e.nn[i]; if (e.nn[i] > mx) mx = e.nn[i]; } zn = [mn, mx, e.n]; }
    if ((e.t === 'V' || e.t === 'B' || e.t === 'F' || e.t === 'M') && a.length) { mn = Infinity; mx = -Infinity; if (NKZ.v === a) { mn = NKZ.mn; mx = NKZ.mx; i = a.length; } else i = 0; for (; i < a.length; i++) { if (a[i] < mn) mn = a[i]; if (a[i] > mx) mx = a[i]; } zn = [mn, mx, a.length]; }
    return { e: e, zn: zn, sb: sb };
  }
  function b28Job(m) {   // in a helper: one column -> { msg, transfer }
    try {
      var a = m.pre === 2 ? { nb: m.nb, np: m.np, m: m.m, c: m.c } : m.nb, r; B18_ALLV = true;
      try { r = b28Col(m.pre, a, m.key, S.zfull, m.level, m.tm, m.chk, undefined, m.sq); } finally { B18_ALLV = false; }
      var e = r.e; return { msg: { id: m.id, e: { t: e.t, p: e.p, n: e.n, z: e.z, st: e.st }, zn: r.zn, sb: r.sb }, transfer: sbMoves(r.sb) };
    } catch (er) { if (er === B26_BAIL) return { msg: { id: m.id, bail: 1 }, transfer: [] }; return { msg: { id: m.id, error: String(er && er.message || er) }, transfer: [] }; }
  }
  // ---- flat writer, fast path (flatscan.c): rows whose values are all numbers or arrays of whole numbers are read straight from the text bytes in wasm, no JSON.parse; anything else returns null and the JSON.parse path runs
  function dropSmallWasm() { BDX = null; TPLW = null; FSW = null; NKW = null; NK_SRC = null; NK_N = -1; NK_BUF = null; NKZ.v = null; }   // trim(): the template and flat-scan helpers start again small when next needed
  var FSW = null, FSB64 = "AGFzbQEAAAABnQEPYBN/f39/f39/f39/f39/f39/f39/AX9gBX9/f39/AX9gA39/fwF/YAp/f39/f39/f39/AX9gBn9/f39/fwBgAn9/AX9gBn9/f39/fwF/YAx/f39/f39/f39/f38Bf2AIf39/f39/f38Bf2AHf39/f39/fwF/YAl/f39/f39/f38Bf2ADf39/AGAEf39/fwF/YAR/f3x/AX9gAAF/Ax0cAAECAgMEAwUGBwYICQEKCwwNAwABDgEKBgEKBgQFAXABAQEFBgEBEICAAgYPAn8BQaC3AQt/AEGgtwELB/8BGwZtZW1vcnkCAARzY2FuAAAFY291bnQAAwdoZXhjb2xzAAQFa2V5aXgABQdzdHJkaWN0AAYHcmF3am9pbgAIBmdhdGhlcgAJBWlwY29sAAoGbGl0bnVtAAsHbGl0am9pbgAMBm51bWNvbAANB251bWNvbGMADghudW1mbGFncwAPBm1heGRlYwAQCXNjYWxlaW50cwARA3NkegASCHRwbGJ1aWxkABMGbnVscG9zABQFYmN0b3QAFQZiY3NjYW4AFgZiY2RpY3QAFwZiY2pvaW4AGAdiY3NjYW53ABkHYmNkaWN0dwAaB2Jjam9pbncAGwtfX2hlYXBfYmFzZQMBCtySAhyYQgUBfwF7G38DfgF8I4CAgIAAQRBrIhMkgICAgAACQAJAIBFFDQBBAEEANgLwjICAAEGAcCERA0AgEUHwnYCAAGr9DAAAAAAAAAAAAAAAAAAAAAAiFP0LBAAgEUHgnYCAAGogFP0LBAAgEUHQnYCAAGogFP0LBAAgEUHAnYCAAGogFP0LBAAgEUGwnYCAAGogFP0LBAAgEUGgnYCAAGogFP0LBAAgEUGQnYCAAGogFP0LBAAgEUGAnYCAAGogFP0LBAAgEUGAAWoiEQ0AC0EAIRVBAP0M/////////////////////yIU/QsEgKGAgABBACAU/QsEgJ2AgABBACAU/QsEkJ2AgABBACAU/QsEkKGAgABBACAU/QsEoJ2AgABBACAU/QsEoKGAgABBACAU/QsEsJ2AgABBACAU/QsEsKGAgABBACAU/QsEwJ2AgABBACAU/QsEwKGAgABBACAU/QsE0J2AgABBACAU/QsE0KGAgABBACAU/QsE4J2AgABBACAU/QsE4KGAgABBACAU/QsE8J2AgABBACAU/QsE8KGAgABBACAU/QsEgJ6AgABBACAU/QsEgKKAgABBACAU/QsEkJ6AgABBACAU/QsEoJ6AgABBACAU/QsEkKKAgABBACAU/QsEoKKAgABBACAU/QsEsJ6AgABBACAU/QsEsKKAgABBACAU/QsEwJ6AgABBACAU/QsEwKKAgABBACAU/QsE0J6AgABBACAU/QsE0KKAgABBACAU/QsE4J6AgABBACAU/QsE4KKAgABBACAU/QsE8J6AgABBACAU/QsE8KKAgABBACAU/QsEgJ+AgABBACAU/QsEgKOAgABBACAU/QsEkJ+AgABBACAU/QsEkKOAgABBACAU/QsEoJ+AgABBACAU/QsEoKOAgABBACAU/QsEsKOAgABBACAU/QsEsJ+AgABBACAU/QsEwJ+AgABBACAU/QsEwKOAgABBACAU/QsE0J+AgABBACAU/QsE0KOAgABBACAU/QsE4J+AgABBACAU/QsE4KOAgABBACAU/QsE8J+AgABBACAU/QsE8KOAgABBACAU/QsEgKCAgABBACAU/QsEgKSAgABBACAU/QsEkKCAgABBACAU/QsEkKSAgABBACAU/QsEoKCAgABBACAU/QsEoKSAgABBACAU/QsEsKCAgABBACAU/QsEsKSAgABBACAU/QsEwKCAgABBACAU/QsEwKSAgABBACAU/QsE0KCAgABBACAU/QsE0KSAgABBACAU/QsE4KCAgABBACAU/QsE4KSAgABBACAU/QsE8KCAgABBACAU/QsE8KSAgABBACEWQQAhF0EAIRhBACEZQQAhGkEAIREMAQsgCSgCGCEVIAkoAhQhESAJKAIQIRogCSgCDCEWIAkoAgghFyAJKAIEIRggCSgCACEZCwJAAkAgESABTw0AIBogAiAaIAJLGyEbIABBAWohHEEBIAFrIR0gAEEEaiEeIABBA2ohH0EAKALwjICAACEgA0ACQCARIBJJDQAgCSAVNgIYIAkgETYCFCAJIBo2AhAgCSAWNgIMIAkgFzYCCCAJIBg2AgQgCSAZNgIAQeQAIREMAwsCQCAaIBtHDQAgCSAVNgIYIAkgETYCFCAJIBs2AhAgCSAWNgIMIAkgFzYCCCAJIBg2AgQgCSAZNgIAQQEhEQwDCwJAAkACQAJAAkACQAJAAkAgACARai0AAEH7AEcNAAJAIBFBAWoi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", FSP64 = "/*FP:BEGIN*//*FP:END*/";
  function fsw() {
    if (FSW) return FSW;
    var fk = hasSimd() ? 'FSB64' : 'FSP64';   // flatscan.wasm counts with SIMD; flatscan-plain.wasm is the same code without it (same results)
    if (!MODS[fk]) MODS[fk] = new WebAssembly.Module(fromB64(fk === 'FSB64' ? FSB64 : FSP64));
    var x = new WebAssembly.Instance(MODS[fk], {}).exports;
    return (FSW = { x: x, heap: x.__heap_base.value });
  }
  // B25 (research): number-column kernel (numcol in flatscan.c) on its own instance of the flat-scan module, so it never meets the fast writer's memory
  var NKW = null, NK_MIN = (typeof globalThis !== 'undefined' && globalThis.__NKMIN !== undefined) ? globalThis.__NKMIN : 64, NKR = { mono: false, mn: 0, mx: 0, a: null, d: null, b: null, w: 0 };
  function nkw() {
    if (NKW) return NKW;
    fsw(); var fk = hasSimd() ? 'FSB64' : 'FSP64', x = new WebAssembly.Instance(MODS[fk], {}).exports;
    return (NKW = { x: x, heap: (x.__heap_base.value + 7) & ~7, f: null, r: null });
  }
  var NK_SRC = null, NK_N = -1, NK_BUF = null, NK_OFF = -1, NKZ = { v: null, mn: 0, mx: 0 };   // the array (and length) now in the kernel's input, and the last kernel column's min and max in its own units (for the zone maps)
  function nkLoad(a, n) {
    var K = nkw(), mem = K.x.memory, need = K.heap + n * 35 + 256 + 229536, have = mem.buffer.byteLength;   // + room for numcolc's value table (keys 64 KB, counts 32 KB, plus numcolc's window 128 KB) so it never grows memory under a live view
    if (need > have) mem.grow(Math.ceil((need - have) / 65536));
    if (a !== NK_SRC || n !== NK_N) {   // B25d: the same typed array memory (a view of it) is not copied again; the cache is cleared after each column
      if (a.buffer !== undefined && a.buffer === NK_BUF && a.byteOffset === NK_OFF && n === NK_N) NK_SRC = a;
      else { new Float64Array(mem.buffer, K.heap, n).set(n === a.length ? a : a.subarray(0, n)); NK_SRC = a; NK_N = n; NK_BUF = a.buffer !== undefined ? a.buffer : null; NK_OFF = a.byteOffset; } }
    return K;
  }
  var NKD = { want: false, lo: 0, res: null };   // since 0.26.6: one column's value counts for the summary's exact table, counted by the kernel in its encoding pass (numcolc); lo: a low value of the block's sorted sample (the start of the direct-count window)
  function nkKeep(c, buf) {   // the candidates kept (best and the chain behind it): frames still in the kernel's memory (nkRun views) copied out, with their compression memo, before the kernel runs again
    var q, f, g, m, z; if (!buf) return;
    for (; c; c = c.next) {   // every candidate still referenced (best, then each one it replaced)
      for (q = 0; q < c.fr.length; q++) { f = c.fr[q]; if (f.buffer !== buf) continue; g = f.slice(); m = Z_MEMO && Z_MEMO.get(f); if (m) Z_MEMO.set(g, m); c.fr[q] = g;
        if (c.z) for (z = 0; z < c.z.length; z++) if (c.z[z][1] === f) c.z[z][1] = g; } }
  }
  function nkFlags(a, m) { var K = nkLoad(a, m), resP = K.heap + m * 8; K.x.numflags(K.heap, m, resP); var r = new Float64Array(K.x.memory.buffer, resP, 3); return { nz: r[0], ai: r[1], nf: r[2] }; }
  function nkRun(base, n, mode, csc, vw) {   // vw (since 0.26.8): the frames as views of the kernel's memory, for numGeneral, which copies only the ones it keeps (nkKeep)
     // -> NKR filled: the stats and the candidate frames (copies); csc (since 0.26.6): the column's scale when the summary wants every value's count (NKD.res)
    var K = nkw(), x = K.x, mem = x.memory, inP, resP, outP, tot, cP, kP, nP, dP, j, h, d;
    if (base.buffer === mem.buffer && base.byteOffset >= K.heap + n * 35 + 256 && base.byteOffset + n * 8 + 229536 <= mem.buffer.byteLength) inP = base.byteOffset;   // since 0.26.6: whole numbers decimalScaleW left in the kernel's memory are read where they are (no copy to the heap)
    else { K = nkLoad(base, n); inP = K.heap; }
    resP = K.heap + n * 8; outP = resP + 128;
    if (csc && x.numcolc) { cP = (Math.max(K.heap + n * 35 + 256, inP + n * 8) + 7) & ~7; kP = cP + 32; nP = kP + 8 * 8192; dP = nP + 4 * 8192;   // nkLoad keeps this room
      j = new Uint32Array(mem.buffer, cP, 3); j[0] = 8192; j[1] = 32768; j[2] = SUM_QE; new Float64Array(mem.buffer, cP + 16, 1)[0] = Math.round(NKD.lo * csc) - 256 || 0;
      tot = x.numcolc(inP, n, outP, resP, mode, cP, kP, nP, dP); d = new Float64Array(mem.buffer, resP, 12)[11];
      if (d > 0) { var ks = new Float64Array(mem.buffer, kP, 8192), cs = new Uint32Array(mem.buffer, nP, 8192), ov = new Float64Array(d), oc = new Int32Array(d);
        for (h = 0, j = 0; h < 8192; h++) if (cs[h]) { ov[j] = ks[h] / csc; oc[j++] = cs[h]; }
        NKD.res = { v: ov, n: oc }; } }
    else tot = x.numcol(inP, n, outP, resP, mode);
    var r = new Float64Array(mem.buffer, resP, 11), u = new Uint8Array(mem.buffer, outP, tot), A = r[3], B = r[4], oa = r[8], od = r[9], ob = r[10];
    NKR.mono = r[0] === 1; NKR.mn = r[1]; NKR.mx = r[2]; NKR.w = r[5];
    NKR.a = A >= 0 ? (vw ? u.subarray(oa, oa + A) : u.slice(oa, oa + A)) : null;
    NKR.d = B >= 0 ? (vw ? u.subarray(od, od + B) : u.slice(od, od + B)) : null;
    NKR.b = NKR.w ? (vw ? u.subarray(ob, tot) : u.slice(ob, tot)) : null;
    NK_SRC = null; NK_BUF = null;   // the input is only reused between a column's flags and its kernel call
    return NKR;
  }
  // FD: a number column's scale is 10 to its largest fraction digit count, at least 100 for 1 or 2 digits (as before: same files), up to 9 digits like the JSON.parse path
  var P10 = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9], FD = [0, 2, 2, 3, 4, 5, 6, 7, 8, 9], FSTD = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  function varintsT(a, m) {   // a: typed array of non-negative whole numbers (first m entries) -> varint bytes
    var n = 0, i, u, o, p = 0;
    for (i = 0; i < m; i++) { u = a[i]; n++; if (u >= 128) { n++; if (u >= 16384) { n++; if (u >= 2097152) { n++; if (u >= 268435456) { var w = Math.floor(u / 268435456); n++; while (w >= 128) { n++; w = Math.floor(w / 128); } } } } } }
    o = new Uint8Array(n);
    for (i = 0; i < m; i++) { u = a[i]; if (u < 2147483648) { while (u >= 128) { o[p++] = (u & 127) | 128; u >>>= 7; } o[p++] = u; } else { while (u >= 128) { o[p++] = (u % 128) | 128; u = Math.floor(u / 128); } o[p++] = u; } }
    return o;
  }
  function repeats(a, c) {   // do at most half as many distinct values as entries appear (counts a sample of up to 65,536 entries)
    var m = Math.min(c, 65536), seen = new Set(), i;
    for (i = 0; i < m; i++) seen.add(a[i]);
    return seen.size * 2 <= m;
  }
  // the fast writer's per-value passes over number and list columns, as small functions: inside the very large writer function SpiderMonkey ran these loops 4 to 8 times slower than Chromium
  var NST = new Float64Array(3);
  function numStats(b, c, r) { var mono = c > 0 && b[0] >= 0, mn = Infinity, mx = -Infinity, i, v; for (i = 0; i < c; i++) { v = b[i]; if (i && v < b[i - 1]) mono = false; if (v < mn) mn = v; if (v > mx) mx = v; } r[0] = mono ? 1 : 0; r[1] = mn; r[2] = mx; }
  function numFirst(b, c, mono) { var d = new Float64Array(c), i; if (mono) { d[0] = b[0]; for (i = 1; i < c; i++) d[i] = b[i] - b[i - 1]; } else for (i = 0; i < c; i++) d[i] = b[i] >= 0 ? b[i] * 2 : -b[i] * 2 - 1; return d; }
  function numDeltaZz(b, c) { var dz = new Float64Array(c), i, q; dz[0] = b[0] >= 0 ? b[0] * 2 : -b[0] * 2 - 1; for (i = 1; i < c; i++) { q = b[i] - b[i - 1]; dz[i] = q >= 0 ? q * 2 : -q * 2 - 1; } return dz; }
  function vlenSum(a, c) { var s = 0, i; for (i = 0; i < c; i++) s += vlen(a[i]); return s; }
  function numOff(b, c, mn) { var off = new Uint32Array(c), i; for (i = 0; i < c; i++) off[i] = b[i] - mn; return off; }
  function numDiv(b, c, scale) { var f = new Float64Array(c), i; for (i = 0; i < c; i++) f[i] = b[i] / scale; return f; }
  function listAsc(ln, dl, c) { var asc = true, ai = 0, i, q, v, pv; for (i = 0; i < c; i++) { pv = 0; for (q = 0; q < ln[i]; q++) { v = dl[ai + q]; if (v < pv) asc = false; pv = v; } ai += ln[i]; } return asc; }
  function listDeltas(ln, dl, c, asc) { var dd = new Float64Array(dl.length), ai = 0, i, q, v, pv; for (i = 0; i < c; i++) { pv = 0; for (q = 0; q < ln[i]; q++) { v = dl[ai + q]; dd[ai + q] = asc ? v - pv : (v - pv >= 0 ? (v - pv) * 2 : -(v - pv) * 2 - 1); pv = v; } ai += ln[i]; } return dd; }
  var B18_ALLV = false;   // B18b: set while the row-object path encodes a block
  function writeFlatBlockFast(ctx, input, opts) {
    if (opts.exact || typeof WebAssembly !== 'object' || input.length < 64) return null;
    if (!opts.pre && input.length > 262144) {   // cheap bail: try the first 64 KB (up to a line end) before copying a whole block into wasm
      var cut = input.subarray(0, 65536).lastIndexOf(10);
      if (cut > 0 && !writeFlatBlockFast(ctx, input.subarray(0, cut + 1), Object.assign({}, opts, { pre: true }))) return null;
    }
    FAST_ON = opts.fast === undefined ? FAST_DEFAULT : !!opts.fast; var clv = 0;
    var zs = ctx.zs, level = opts.level == null ? LV_FLAT : opts.level, W = fsw(), len = input.length, o = (W.heap + 15) & ~15, P = {}, q, i, j, c, nrows;
    function lay(name, bytes) { P[name] = o; o = (o + bytes + 15) & ~15; }
    lay('in', len + 8); lay('cnt', 16);
    var mem = W.x.memory; if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536));
    var m8 = new Uint8Array(mem.buffer); m8.set(input, P['in']);
    var cn = new Uint32Array(mem.buffer, P.cnt, 4), nl = 0, colons = 0, commas = 0, allowStr = 2, asciiIn = true, ca;
    for (ca = 0; ca < len; ca += 262144) { W.x.count(P['in'] + ca, Math.min(262144, len - ca), P.cnt); nl += cn[0]; colons += cn[1]; commas += cn[2]; if (cn[3]) asciiIn = false; }   // 256 KB a call, like scan
    nrows = nl + (input[len - 1] === 10 ? 0 : 1);
    var pb = (nrows + 7) >> 3, NK = 128, cells = colons + 1, lvals = commas + colons + 16;
    lay('planes', NK * pb); lay('keyoff', 4 * NK); lay('keylen', 4 * NK); lay('ktype', NK); lay('kfd', NK); lay('st', 32); lay('ckey', cells); lay('cval', 8 * cells); lay('cfd', cells); lay('llen', 4 * cells); lay('lval', 4 * lvals); lay('clen', 4 * cells); lay('gcnt', 4 * NK); lay('gtot', 4 * NK); lay('goff', 4 * NK); lay('gout', 8 * cells);
    if (o > 1610612736) return null;
    if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536));
    m8 = new Uint8Array(mem.buffer); m8.fill(0, P.planes, P.planes + NK * pb);
    var rc = 100, sp = 0; while (rc === 100) { sp += 262144; rc = W.x.scan(P['in'], len, nrows, P.planes, pb, P.keyoff, P.keylen, P.ktype, P.kfd, P.st, P.ckey, P.cval, P.cfd, P.llen, P.lval, P.clen, allowStr, sp === 262144 ? 1 : 0, sp); }   // 256 KB a call (see scan in flatscan.c)
    if (rc !== 0) return null;
    var st = new Uint32Array(mem.buffer, P.st, 8), nk = st[0], nc = st[1], nlist = st[2], nlv = st[3];
    if (opts.noLists && nlist) return null;
    // scratch for text columns (hex ids, dictionaries, joined values), laid out only when the block has a text column: number-only blocks keep their wasm memory smaller
    var hasStr = 0, kt0 = new Uint8Array(mem.buffer, P.ktype, nk); for (j = 0; j < nk; j++) if (kt0[j] === 3) hasStr = 1;
    var has7 = 0; for (j = 0; j < nk; j++) if (kt0[j] === 7) has7 = 1;   // B3b: mixed-kind keys need the cell lists and the join buffer even without a text column
    if (has7 && NULL_MODE === 'plane') { lay('lnum', 10 * cells + 16); lay('lst', 16); }   // B13 typed nullable numbers
    if (has7 && !(asciiIn && hasStr)) { lay('kix', 4 * cells); lay('kixo', 4 * NK); lay('sout', len + cells + 16); if (o > 1610612736) return null; if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536)); m8 = new Uint8Array(mem.buffer); }
    if (asciiIn && hasStr) { lay('hexL', 4 * NK); lay('hoff', 4 * NK); lay('hex', (len >> 1) + 16); var T2 = 16; while (T2 < nrows + 2) T2 *= 2; lay('sht', 16 * T2); lay('kix', 4 * cells); lay('kixo', 4 * NK); lay('scodes', 4 * nrows + 16); lay('slab', 4 * nrows + 16);   /* a key has at most one value a row (scan rejects repeated keys), so the dictionary scratch is sized by rows */ lay('sout', len + cells + 16); lay('sres', 16); }
    if (asciiIn && hasStr) { if (o > 1610612736) return null; if (o > mem.buffer.byteLength) mem.grow(Math.ceil((o - mem.buffer.byteLength) / 65536)); m8 = new Uint8Array(mem.buffer); }
    var keys = [], ktype = new Uint8Array(mem.buffer, P.ktype, NK), kfd = new Uint8Array(mem.buffer, P.kfd, NK);
    var ckey = new Uint8Array(mem.buffer, P.ckey, nc), cval = new Float64Array(mem.buffer, P.cval, nc), cfd = new Uint8Array(mem.buffer, P.cfd, nc), llen = new Uint32Array(mem.buffer, P.llen, nlist), lval = new Uint32Array(mem.buffer, P.lval, nlv), clen = new Uint32Array(mem.buffer, P.clen, nc), text = null;
    var koff = new Uint32Array(mem.buffer, P.keyoff, nk), klen = new Uint32Array(mem.buffer, P.keylen, nk);
    for (j = 0; j < nk; j++) keys.push(td.decode(input.subarray(koff[j], koff[j] + klen[j])));
    if (W.x.gather(nc, P.ckey, P.cval, P.cfd, P.ktype, P.kfd, nk, P.llen, P.gcnt, P.gtot, P.goff, P.gout)) return null;   // counts, list totals and the number columns, in wasm
    var count = new Uint32Array(mem.buffer, P.gcnt, nk).slice(), tot = new Uint32Array(mem.buffer, P.gtot, nk).slice(), goff = new Uint32Array(mem.buffer, P.goff, nk).slice(), pos = new Uint32Array(nk), colv = new Array(nk), coll = new Array(nk), vpos = new Uint32Array(nk);
    // hex id columns (every value the same even length of 16 or more, lowercase hex: encodeColumn's 'H'): with ASCII input the offsets are byte offsets, so their bytes are read straight from the input, no strings
    var hexL = new Int32Array(nk), hoff = null;
    if (asciiIn && hasStr && W.x.hexcols(P['in'], nc, P.ckey, P.cval, P.clen, P.ktype, nk, P.hexL, P.hoff, P.hex)) { hexL.set(new Int32Array(mem.buffer, P.hexL, nk)); hoff = new Uint32Array(mem.buffer, P.hoff, nk); }
    // other string columns of few distinct values: the dictionary (or the joined values) straight from the bytes, so no text is decoded and no strings are made
    var kixo = null, byB = new Uint8Array(nk), ipK = new Uint8Array(nk), sOnly = new Uint8Array(nk), sdD = new Uint32Array(nk), sdOut = new Array(nk), sdCodes = new Array(nk), sdMany = new Array(nk), D2, sr, ipOk, tm = opts.templates === false ? 0 : opts.templates === true ? 2 : 1;
    for (j = 0; j < nk; j++) {
      if (hexL[j] > 0) { byB[j] = 1; continue; }
      if (!asciiIn || ktype[j] !== 3 || kfd[j]) continue;   // kfd 1 on a string key: some value has escapes, so its bytes are not its text
      if (!kixo) { W.x.keyix(nc, P.ckey, nk, P.gcnt, P.kix, P.kixo); kixo = new Uint32Array(mem.buffer, P.kixo, nk); }
      // IPv4 first: such a column is only digits and dots, so strdict would give it no dictionary and the result would be this 'I' column anyway; ipcol stops at the first value that is not one
      if (W.x.ipcol(P['in'], P.cval, P.clen, P.kix + 4 * kixo[j], count[j], P.sout)) { byB[j] = 1; sdOut[j] = new Uint8Array(mem.buffer, P.sout, count[j] * 4).slice(); ipK[j] = 1; continue; }
      D2 = W.x.strdict(P['in'], P.cval, P.clen, P.kix + 4 * kixo[j], count[j], P.sht, P.scodes, P.slab, P.sout, P.sres);
      if (!D2) {
        sr = new Uint32Array(mem.buffer, P.sres, 4);
        if (sr[2]) sdMany[j] = new Uint8Array(mem.buffer, P.sout, sr[0]).slice();   // more than n / 2 distinct values, joined by 0 bytes
        // many values, not hex, UUID or IPv4, and no template layout possible (templates off, or the read check already failed): encodeColumn would write the joined values, so the strings are never made
        if (sr[2] && !sr[3] && (tm === 0 || (tm === 1 && tmplSlow))) { byB[j] = 1; sOnly[j] = 1; }
        continue;
      }
      byB[j] = 1; sdD[j] = D2; sdOut[j] = new Uint8Array(mem.buffer, P.sout, new Uint32Array(mem.buffer, P.sres, 1)[0]).slice();
      sdCodes[j] = D2 * 4 > count[j] || D2 >= 65536 ? null : new Uint32Array(mem.buffer, P.scodes, count[j]).slice();
    }
    for (j = 0; j < nk; j++) { if (ktype[j] === 1) colv[j] = new Float64Array(mem.buffer, P.gout + 8 * goff[j], count[j]).slice(); else if (ktype[j] === 2) { colv[j] = new Uint32Array(count[j]); coll[j] = new Uint32Array(tot[j]); } else if (hexL[j] > 0) colv[j] = new Uint8Array(mem.buffer, P.hex + hoff[j], count[j] * (hexL[j] === 3600 ? 16 : hexL[j] / 2)).slice(); else if (byB[j]) colv[j] = null; else if (ktype[j] === 3 && asciiIn) {   // the column's literals as one JSON array (written over the dictionary scratch, already copied out), parsed at once: no whole-input text and no per-value slices (escapes decoded by JSON.parse as before)
        if (!kixo) { W.x.keyix(nc, P.ckey, nk, P.gcnt, P.kix, P.kixo); kixo = new Uint32Array(mem.buffer, P.kixo, nk); }
        colv[j] = JSON.parse(FSTD.decode(new Uint8Array(mem.buffer, P.sout, W.x.rawjoin(P['in'], P.cval, P.clen, P.kix + 4 * kixo[j], count[j], P.sout)))); byB[j] = 2; }
      else { colv[j] = new Array(count[j]); if ((ktype[j] === 3 || ((ktype[j] === 6 || ktype[j] === 7) && asciiIn) || (ktype[j] === 7 && kfd[j] === 3)) && !text) { try { text = FSTD.decode(input); } catch (e) { return null; } } } }
    // B13: a mixed key that is numbers and nulls (a nullable number column): the numbers go straight to scaled whole numbers and the nulls to a bit plane, in wasm, with no JS array of mixed values
    var elig = null, nnv = null, npl = null, nmc = null, lst = null;
    if (NULL_MODE === 'plane' && asciiIn && W.x.litnum) {
      for (j = 0; j < nk; j++) {
        if (ktype[j] !== 7 || kfd[j] === 3 || kfd[j] === 4 || kfd[j] === 5 || count[j] < 2) continue;
        if (!kixo) { W.x.keyix(nc, P.ckey, nk, P.gcnt, P.kix, P.kixo); kixo = new Uint32Array(mem.buffer, P.kixo, nk); }
        var cn = count[j], rm = W.x.litnum(P['in'], P.cval, P.clen, P.cfd, P.kix + 4 * kixo[j], cn, P.lnum, P.lst);
        if (rm < 0 || rm === 0 || rm === cn) continue;
        if (!elig) { elig = new Int8Array(nk).fill(-1); nnv = new Array(nk); npl = new Array(nk); nmc = new Uint32Array(nk); }
        elig[j] = new Uint32Array(mem.buffer, P.lst, 1)[0]; nmc[j] = rm; nnv[j] = new Float64Array(mem.buffer, P.lnum, rm).slice(); npl[j] = new Uint8Array(mem.buffer, P.lnum + 9 * cn, (cn + 7) >> 3).slice();
      }
    }
    var lp = 0, sc, m, v, pre7 = null, k7;
    var rest = 0; for (j = 0; j < nk; j++) if (ktype[j] !== 1 && !byB[j]) rest = 1;   // cells the wasm passes did not already gather
    if (rest) for (i = 0; i < nc; i++) {
      j = ckey[i];
      if (ktype[j] === 1) continue;
      else if (ktype[j] === 3) { if (byB[j] === 0) colv[j][pos[j]++] = cfd[i] ? JSON.parse(text.slice(cval[i] - 1, cval[i] + clen[i] + 1)) : text.slice(cval[i], cval[i] + clen[i]); }
      else if (ktype[j] === 4) colv[j][pos[j]++] = cfd[i] === 2 ? null : cval[i] === 1;
      else if (ktype[j] === 5) colv[j][pos[j]++] = null;
      else if (ktype[j] === 7) {   // B3b: a key with mixed JSON kinds; cells before the switch keep the first type's form, the literal cells after it (cfd 255) are parsed together below
        if (elig && elig[j] >= 0) { pos[j]++; continue; }
        if (cfd[i] === 255) { pos[j]++; if (!pre7) pre7 = new Int32Array(nk).fill(-1); if (pre7[j] < 0) pre7[j] = pos[j] - 1; }
        else { k7 = kfd[j]; colv[j][pos[j]++] = k7 === 3 ? (cfd[i] ? JSON.parse(text.slice(cval[i] - 1, cval[i] + clen[i] + 1)) : text.slice(cval[i], cval[i] + clen[i])) : k7 === 4 || k7 === 5 ? (cfd[i] === 2 ? null : cval[i] === 1) : clen[i] ? (asciiIn ? +text.slice(cval[i], cval[i] + clen[i]) : +String.fromCharCode.apply(null, input.subarray(cval[i], cval[i] + clen[i]))) : cval[i] / P10[cfd[i]]; }
      }
      else if (ktype[j] === 6) colv[j][pos[j]++] = clen[i] ? (asciiIn ? +text.slice(cval[i], cval[i] + clen[i]) : +String.fromCharCode.apply(null, input.subarray(cval[i], cval[i] + clen[i]))) : cval[i] / P10[cfd[i]];   // B3: a number the scanner kept as text (long, exponent, -0); earlier plain cells of the key are mantissa / 10^digits, the value JSON.parse gives
      else { m = llen[cval[i]]; colv[j][pos[j]++] = m; if (m) { coll[j].set(lval.subarray(lp, lp + m), vpos[j]); vpos[j] += m; lp += m; } }
    }
    if (pre7) for (j = 0; j < nk; j++) if (ktype[j] === 7 && pre7[j] >= 0 && !(elig && elig[j] >= 0)) {   // one JSON.parse per mixed key over its literals, joined in wasm
      if (!kixo) { W.x.keyix(nc, P.ckey, nk, P.gcnt, P.kix, P.kixo); kixo = new Uint32Array(mem.buffer, P.kixo, nk); }
      var pv7 = JSON.parse(FSTD.decode(new Uint8Array(mem.buffer, P.sout, W.x.litjoin(P['in'], P.cval, P.clen, P.cfd, P.kix + 4 * kixo[j], count[j], P.sout)))), b7 = pre7[j], q7;
      if (b7 === 0) colv[j] = pv7; else for (q7 = 0; q7 < pv7.length; q7++) colv[j][b7 + q7] = pv7[q7];
    }
    var frames = [], meta = { keys: keys, cols: [] }, zone = [], best, cd, z, k2, t, dnB, wB;
    var ENCS = [];
    function cand(tn, p, fr, n) { best = addCand(zs, clv ? FLT : level, best, tn, p, fr, n); }   // fast: text columns at the fast level
    function numCands(base, c, scale, key, zc) {   // the candidates of a number column held as scaled whole numbers (mantissas), as the general writer would try them
        if (c >= NK_MIN) { var R = nkRun(base, c, scale > 100 ? 0 : 1), a = R.a, dd = R.d, bb = R.b, mnk = R.mn, mxk = R.mx, wk = R.w, monok = R.mono;
          if (a) cand('V', { mono: monok, scale: scale }, [a], c);
          if (dd) cand('V', { mono: false, scale: scale, delta: true }, [dd], c);
          if (bb) cand('B', { mn: mnk, w: wk, scale: scale }, [bb], c);
          if (mWant(c, best)) tryMCand(cand, numDiv(base, c, scale), c);   // before F: a small V3 column makes the raw-doubles try (zstd over 8 bytes a value) unneeded
          if (scale > 100) { if (!best || best.size > c * 4) cand('F', {}, [new Uint8Array(numDiv(base, c, scale).buffer)], c); }
          else if (c > 1 && !monok && best.size > c * 0.25 && repeats(base, c)) cand('F', {}, [new Uint8Array(numDiv(base, c, scale).buffer)], c);
          zone.push([fnvStr('.' + key), mnk / scale, mxk / scale, zc === undefined ? c : zc]);
          return; }
        numStats(base, c, NST); var mono = NST[0] === 1, mn = NST[1], mx = NST[2];
        var d = numFirst(base, c, mono);
        if (scale > 100) {   // 3 to 9 fraction digits (columns the JSON.parse path used to write): the same candidates as encodeColumn there, so the same bytes and no extra compressions
          var dz2 = null, sa = 0, sb = 0;
          if (!mono && c > 1) { dz2 = numDeltaZz(base, c); sa = vlenSum(d, c); sb = vlenSum(dz2, c); }
          if (!dz2 || sa <= sb * 1.05) cand('V', { mono: mono, scale: scale }, [varintsT(d, c)], c);
          if (dz2 && sb <= sa * 1.05) cand('V', { mono: false, scale: scale, delta: true }, [varintsT(dz2, c)], c);
          if (mx - mn < 16777216) { var w3 = Math.max(1, 32 - Math.clz32(mx - mn)); cand('B', { mn: mn, w: w3, scale: scale }, [bitpack(numOff(base, c, mn), w3)], c); }
          if (mWant(c, best)) tryMCand(cand, numDiv(base, c, scale), c);
          if (!best || best.size > c * 4) cand('F', {}, [new Uint8Array(numDiv(base, c, scale).buffer)], c);
          if (c) zone.push([fnvStr('.' + key), mn / scale, mx / scale, zc === undefined ? c : zc]);
        } else {
        cand('V', { mono: mono, scale: scale }, [varintsT(d, c)], c);
        if (!mono && c > 1) cand('V', { mono: false, scale: scale, delta: true }, [varintsT(numDeltaZz(base, c), c)], c);
        if (mx - mn < 16777216) { var w = Math.max(1, 32 - Math.clz32(mx - mn)); cand('B', { mn: mn, w: w, scale: scale }, [bitpack(numOff(base, c, mn), w)], c); }
        if (mWant(c, best)) tryMCand(cand, numDiv(base, c, scale), c);
        if (c > 1 && !mono && best.size > c * 0.25 && repeats(base, c)) cand('F', {}, [new Uint8Array(numDiv(base, c, scale).buffer)], c);   /* raw doubles win when the values repeat a long pattern (zstd finds the repeat), as in the general writer; tried only when the other forms leave more than 2 bits a value and values do repeat */
        if (c) zone.push([fnvStr('.' + key), mn / scale, mx / scale, zc === undefined ? c : zc]);
        }
    }
    for (j = 0; j < nk; j++) {
      best = null; c = count[j]; clv = FAST_ON && FLT !== null && ktype[j] === 3 && !hexL[j] && !ipK[j] ? 1 : 0;
      if (hexL[j] === 3600) cand('U', {}, [colv[j]], c);   // as encodeColumn writes a UUID column
      else if (hexL[j] > 0) cand('H', { L: hexL[j] }, [colv[j]], c);   // as encodeColumn writes a hex column
      else if (ipK[j]) cand('I', {}, [sdOut[j]], c);   // as encodeColumn writes an IPv4 column
      else if (sOnly[j] && DATE_MODE && (dnB = dateNumsB(sdMany[j], c)) && (wB = dateWrap(dnB, zs, level, keys[j]))) best = wB;   // a date column read from its bytes: no strings, stored as epoch milliseconds
      else if (sOnly[j]) cand('s', {}, dlOf([sdMany[j]], (c >> 1) + 1), c);   // as encodeColumn writes a many-value string column without templates
      else if (sdD[j]) {   // as encodeColumn writes a string column of at most n / 2 distinct values
        var D3 = sdD[j], cds = sdCodes[j];
        if (!cds) cand('s', {}, dlOf([sdOut[j]], sdMany[j] ? (c >> 1) + 1 : D3 || (c >> 2)), c);
        else { var wd3 = Math.max(1, 32 - Math.clz32(D3 - 1)); cand('D', { w: 0, wide: D3 > 256 }, [sdOut[j], D3 > 256 ? new Uint8Array(new Uint16Array(cds).buffer) : new Uint8Array(cds)], c); cand('D', { w: wd3, wide: false }, [sdOut[j], bitpack(cds, wd3)], c); if (best.t === 'D') best.st = { distinct: D3 }; }
      }
      else if (elig && elig[j] >= 0) {   // the typed nullable-number path
        var m8n = nmc[j], plb = npl[j], scn = P10[elig[j]]; best = null;
        numCands(nnv[j], m8n, scn, keys[j], c); var inn = settle(zs, level, best); best = null;
        var pzn = zs.compress(plb, level), pzzn = pzn.length < plb.length ? [plb.length, pzn, 1] : [plb.length, plb, 0], szn = pzzn[1].length;
        for (i = 0; i < inn.z.length; i++) szn += inn.z[i][1].length;
        NMARK++; best = { t: 'N', p: { t: inn.t, p: inn.p, m: m8n }, n: c, z: [pzzn].concat(inn.z), size: szn };
      }
      else if (ktype[j] >= 3) { best = encodeColumn(colv[j], zs, level, opts.templates === false ? 0 : opts.templates === true ? 2 : 1, sdMany[j], keys[j]); if (best.t === 'N' && (best.p.t === 'V' || best.p.t === 'B' || best.p.t === 'F' || best.p.t === 'M') && best.nn.length) { var mnN = Infinity, mxN = -Infinity; for (i = 0; i < best.nn.length; i++) { if (best.nn[i] < mnN) mnN = best.nn[i]; if (best.nn[i] > mxN) mxN = best.nn[i]; } zone.push([fnvStr('.' + keys[j]), mnN, mxN, c]); } if ((ktype[j] === 6 || ktype[j] === 7) && (best.t === 'V' || best.t === 'B' || best.t === 'F') && c) { var mn6 = Infinity, mx6 = -Infinity, a6 = colv[j]; for (i = 0; i < a6.length; i++) { if (a6[i] < mn6) mn6 = a6[i]; if (a6[i] > mx6) mx6 = a6[i]; } zone.push([fnvStr('.' + keys[j]), mn6, mx6, a6.length]); } }
      else if (ktype[j] === 1) numCands(colv[j], c, P10[FD[kfd[j]]], keys[j]);
      else {
        var ln = colv[j], dl = coll[j], t2 = dl.length, asc = listAsc(ln, dl, c);
        cand('A', { m: t2, asc: asc }, [varintsT(ln, c), varintsT(listDeltas(ln, dl, c, asc), t2)], c);
      }
      best = settle(zs, level, best); if (best.t === 'M' || (best.p && best.p.t === 'M')) MMARK++; ENCS.push(best); meta.cols.push({ t: best.t, p: best.p, n: best.n, f: best.z.map(function (zz3) { return [zz3[0], zz3[1].length, zz3[2]]; }), st: best.st, _z: best.z });
      for (i = 0; i < best.z.length; i++) frames.push(best.z[i][1]);
    }
    var planes = m8.slice(P.planes, P.planes + nk * pb), mB = te.encode(JSON.stringify(withColumnInfo(meta, opts, zs))), zm = zs.compress(mB, level), zp = zs.compress(planes, level);
    var hdr = te.encode(JSON.stringify({ k: 'f', n: nrows, m: [mB.length, zm.length], pl: [planes.length, zp.length] }));
    var out = concat([u32le(hdr.length), hdr, zm, zp].concat(frames)), k67 = false; for (j = 0; j < nk; j++) if (ktype[j] >= 6) k67 = true; return { bytes: out, rows: nrows, zone: zone, kind: 'f', prefix: out.length - colBytes(meta), k67: k67, eqf: eqWant(opts) && out.length <= NX_A_MAXB ? [meta.keys, ENCS, out.length] : 0 };   // k67: some key needed the per-column fallback (long numbers, mixed kinds); see api.js
  }
  // with { check: 'xxh64' }: each column gets `o` (where its first frame starts, counted from the first column frame) and `x` (the XXH64 of its frames, 16 hex digits), so a reader that wants a few columns goes straight to them and checks only their bytes
  function colBytes(meta) { var t = 0, j, i; for (j = 0; j < meta.cols.length; j++) for (i = 0; i < meta.cols[j].f.length; i++) t += meta.cols[j].f[i][1]; return t; }
  function xhex(zs, b) { var h = zs.xxh64(b); return (h[1] + 4294967296).toString(16).slice(1) + (h[0] + 4294967296).toString(16).slice(1); }
  function withColumnInfo(meta, opts, zs) {
    var o = 0, j, c, check = chkX(opts) && !!(zs && zs.xxh64);
    for (j = 0; j < meta.cols.length; j++) {
      c = meta.cols[j];
      if (check) { c.o = o; c.x = xhex(zs, concat(c._z.map(function (z) { return z[1]; }))); o += c.f.reduce(function (a, f) { return a + f[1]; }, 0); }
      delete c._z;
    }
    return meta;
  }
  // the byte work of reading a flat block: zstd for every wanted column, and (predecode, in helper workers) the number columns turned into Float64Arrays
  // verify: the block's header part was checked by the caller (block table item 8) and the block as a whole was not, so every wanted column must carry `o` and `x` and is checked here; columns that are not wanted are not read at all
  function flatFrames(zs, bytes, want, predecode, verify, lazy) {
    var ph = parseBlockHeader(bytes), h = ph.h, p = ph.p, i, j, base;
    function take(n) { var x = bytes.subarray(p, p + n); p += n; return x; }
    var meta = JSON.parse(tdr.decode(zs.decompressView(take(h.m[1]), h.m[0]))), pl = zs.decompress(take(h.pl[1]), h.pl[0]), n = h.n, K = meta.keys.length, cols = new Array(K), ordList = null, ordIds = null;
    if (meta.ord) { var om = meta.ord; ordList = JSON.parse(tdr.decode(zs.decompressView(take(om[1]), om[0]))); var odr = zs.decompress(take(om[4]), om[3]); ordIds = new KIND[om[2]](odr.buffer, odr.byteOffset, n); }
    base = p;
    for (j = 0; j < K; j++) {
      var c = meta.cols[j], fr = [], wanted = !want || Object.prototype.hasOwnProperty.call(want, meta.keys[j]);
      if (verify) {
        if (typeof c.o !== 'number' || typeof c.x !== 'string') throw new Error('damaged block: column offsets missing');
        if (!wanted) { cols[j] = null; continue; }
        var tl = 0, st0 = base + c.o; for (i = 0; i < c.f.length; i++) tl += c.f[i][1];
        if (st0 < base || st0 + tl > bytes.length || xhex(zs, bytes.subarray(st0, st0 + tl)) !== c.x) throw new Error('block checksum mismatch (column ' + meta.keys[j] + ')');
        p = st0;
      }
      if (lazy && wanted) { var zf = []; for (i = 0; i < c.f.length; i++) zf.push([c.f[i], take(c.f[i][1])]); cols[j] = { fr: null, zf: zf, zs: zs }; continue; }   // B19: compressed frames kept, decompressed on first use
      for (i = 0; i < c.f.length; i++) { var f = c.f[i], sb = take(f[1]); if (wanted) fr.push(f[2] ? zs.decompress(sb, f[0]) : sb.slice()); }
      cols[j] = !wanted ? null : (predecode && (c.t === 'V' || c.t === 'B' || c.t === 'F' || c.t === 'M')) ? { pre: decodeColumn(c, zs, fr) } : { fr: fr };
    }
    if (!ordList) {   // the presence bits of a key must be as many as its column has values (a dense column is read without looking at its bits, so a damaged bit plane would otherwise go unnoticed there)
      var pb = (n + 7) >> 3, cnt, b;
      if (pl.length < K * pb) throw new Error('damaged block: presence bits cut off');
      for (j = 0; j < K; j++) {
        if (!cols[j]) continue;
        base = j * pb; cnt = 0;
        cnt = popcBytes(pl, base, n >> 3);
        for (i = n & ~7; i < n; i++) cnt += (pl[base + (i >> 3)] >> (i & 7)) & 1;
        if (cnt !== meta.cols[j].n) throw new Error('damaged block: presence bits do not match the column');
      }
    }
    return { t: 'f', n: n, meta: meta, pl: pl, ordList: ordList, ordIds: ordIds, cols: cols };
  }
  flatFrames = guard(flatFrames);
  // B19 helpers: frame k of a lazily read column, all its frames, every column of a lazily read block
  function frOne(c, k) { if (c.fr) return c.fr[k]; if (!c.one) c.one = []; if (!c.one[k]) { var f = c.zf[k][0], sb = c.zf[k][1]; c.one[k] = f[2] ? (c.keep ? c.zs.decompress(sb, f[0]).slice() : c.zs.decompress(sb, f[0])) : sb.slice(); } return c.one[k]; }
  function frAll(c) { if (!c.fr) { var o = [], k; for (k = 0; k < c.zf.length; k++) o.push(frOne(c, k)); c.fr = o; } return c.fr; }
  function frBlock(F) { for (var j = 0; j < F.cols.length; j++) if (F.cols[j] && !F.cols[j].pre) frAll(F.cols[j]); }
  // the footer-sized view of a flat block: keys, column types, counts and the optional statistics, from the meta frame only
  function flatMeta(zs, bytes) {
    var ph = parseBlockHeader(bytes), h = ph.h, m = JSON.parse(tdr.decode(zs.decompressView(bytes.subarray(ph.p, ph.p + h.m[1]), h.m[0])));
    return m.keys.map(function (k, j) { var c = m.cols[j], o = { key: k, type: c.t, n: c.n }; if ((c.t === 'N' || c.t === 'W') && c.p && c.p.t) o.inner = c.p.t; /* 0.27.0: inner type of N and W */ if (c.st) for (var q in c.st) o[q] = c.st[q]; return o; });
  }
  flatMeta = guard(flatMeta);
  function flatTransfer(F) {
    var t = [F.pl.buffer], i, c, q; if (F.ordIds) t.push(F.ordIds.buffer);
    for (i = 0; i < F.cols.length; i++) { c = F.cols[i]; if (!c) continue; if (c.pre) t.push(c.pre.buffer); else for (q = 0; q < c.fr.length; q++) t.push(c.fr[q].buffer); }
    return t;
  }
  // dense rows: cloning one object that already has every key lays each row out once; that wins from about 16 keys in Chromium, Firefox and WebKitGTK, and under that the plain way (objects first, then one key at a time down its column) is as fast. A fixed rule: the timing probe it replaced cost 30 to 90 ms on the first big read of each key count (a fresh page with 5 key counts read 0.30 to 0.50 of the time without it), and its pick flipped between runs below 16 keys
  var CLONE_KEYS = 16;
  // opt-in generated row builders ({ rows: 'generated' }): one function per key set that fills a row with plain assignments. Needs 'unsafe-eval' in the page's security policy; if the engine refuses, the normal ways are used. Never used unless asked for.
  var genCache = {}, genRefused = false;
  function rowBuilder(keys) {
    var id = keys.join('\u0000') + '\u0001' + keys.length, f = genCache[id], j, src;
    if (f !== undefined) return f;
    if (genRefused) return null;
    try { src = 'var o={};'; for (j = 0; j < keys.length; j++) src += 'o[' + JSON.stringify(keys[j]) + ']=c[' + j + '][i];'; f = genCache[id] = new Function('c', 'i', src + 'return o;'); }
    catch (e) { genRefused = true; return null; }
    return f;
  }
  var popc8 = new Uint8Array(256); (function () { for (var i = 1; i < 256; i++) popc8[i] = (i & 1) + popc8[i >> 1]; })();

  /* rows: 'lazy' and 'lazycols' (opt-in, no generated code). A row is a small object holding only its index (under a symbol, so it never clashes with a key and
     Object.keys(row) is empty); each key is a getter on one class per block. JSON.stringify gives the same text through toJSON and for..in lists the keys,
     but Object.keys, spread, hasOwnProperty, structuredClone and postMessage do not carry the values. 'lazycols' also decodes a column the first time any
     row reads its key, so a damaged column throws on that first read instead of at unpack. */
  var ROWI = typeof Symbol === 'function' ? Symbol('row') : '\u0001row';
  function lazyRows(keys, vals, n) {
    var K = keys.length, j;
    function R(i) { this[ROWI] = i; }
    for (j = 0; j < K; j++) (function (arr, key) { Object.defineProperty(R.prototype, key, { get: function () { return arr[this[ROWI]]; }, enumerable: true, configurable: true }); })(vals[j], keys[j]);
    Object.defineProperty(R.prototype, 'toJSON', { value: function () { var o = {}, k; for (k = 0; k < K; k++) o[keys[k]] = vals[k][this[ROWI]]; return o; }, enumerable: false });
    var out = new Array(n), i; for (i = 0; i < n; i++) out[i] = new R(i);
    return out;
  }
  function lazyRows2(keys, K, n, decodeAt) {
    var cols = new Array(K), j;
    function R(i) { this[ROWI] = i; }
    for (j = 0; j < K; j++) (function (j, key) { Object.defineProperty(R.prototype, key, { get: function () { var a = cols[j]; if (a === undefined) a = cols[j] = decodeAt(j); return a[this[ROWI]]; }, enumerable: true, configurable: true }); })(j, keys[j]);
    Object.defineProperty(R.prototype, 'toJSON', { value: function () { var o = {}, k; for (k = 0; k < K; k++) o[keys[k]] = this[keys[k]]; return o; }, enumerable: false });
    var out = new Array(n), i; for (i = 0; i < n; i++) out[i] = new R(i);
    return out;
  }
  // P13d gate (0.10.6, shared with P13e): row-at-a-time runs from 24 wanted keys, or when at least 1 row in 8 of the first 1,024 has every key; with 16 to 23 keys and almost no complete rows the clone never applies and plain objects were up to 1.4x slower in Chromium
  function rowWise(vals, K, n, pl, pb, sel, m) { var nb = 0, sj = [], ns = 0, j, i, r, all, t = m < 1024 ? m : 1024, c = 0; for (j = 0; j < K; j++) if (vals[j]) { nb++; if (vals[j].length !== n) sj[ns++] = j * pb; } if (nb >= 24) return true; for (i = 0; i < t; i++) { r = sel ? sel[i] : i; all = true; for (j = 0; j < ns && all; j++) all = ((pl[sj[j] + (r >> 3)] >> (r & 7)) & 1) === 1; if (all) c++; } return c * 8 >= t; }
  function makeFlatReader(zs) {
    // assemble rows from the decompressed frames of flatFrames; want: null, or an object whose own keys are the only keys to decode
    var gen = false, lazyOn = false;
    function assemble(F, want) {
      var meta = F.meta, n = F.n, K = meta.keys.length, vals = new Array(K), pl = F.pl, ordList = F.ordList, ordIds = F.ordIds, i, j;
      var pb = (n + 7) >> 3, ptr = new Int32Array(K), out = new Array(n), keys = meta.keys, o, hasProto = keys.indexOf('__proto__') >= 0;
      // Chromium (V8) only, a dense block (plain rows, or clones from CLONE_KEYS keys; no generated code): each column is decoded, assigned down and dropped, so fewer column arrays are alive at the next young-generation collection. Same objects, same key order
      var lazyOk = lazyOn && !hasProto && keys.indexOf('toJSON') < 0;   // a key named toJSON or __proto__ keeps plain rows
      if (lazyOk && lazyOn === 2 && !ordList && K > 0 && K <= 250 && n >= 1) {
        var dl = true; for (j = 0; j < K && dl; j++) dl = F.cols[j] !== null && (F.cols[j].pre ? F.cols[j].pre.length === n : meta.cols[j].n === n);
        if (dl) { for (j = 0; j < K; j++) if (F.cols[j].fr) F.cols[j].fr = F.cols[j].fr.map(function (x) { return x.slice(); }); }   // the frames may be views of memory the next block reuses: keep copies
        if (dl) return lazyRows2(keys, K, n, function (c) { return F.cols[c].pre ? F.cols[c].pre : decodeColumn(meta.cols[c], zs, F.cols[c].fr); });
      }
      if (V8 && !ordList && !gen && !lazyOn && !hasProto && K > 0 && K <= 250 && n >= 2000) {
        var allDense = true, nk = 0; for (j = 0; j < K && allDense; j++) if (F.cols[j] !== null) { nk++; allDense = F.cols[j].pre ? F.cols[j].pre.length === n : meta.cols[j].n === n; } if (!nk) allDense = false;
        if (allDense) {
          if (nk >= CLONE_KEYS) { var ts0 = '{', f0 = 1; for (j = 0; j < K; j++) if (F.cols[j] !== null) { ts0 += (f0 ? '' : ',') + JSON.stringify(keys[j]) + ':null'; f0 = 0; } var tpl0 = JSON.parse(ts0 + '}'); for (i = 0; i < n; i++) out[i] = { ...tpl0 }; } else for (i = 0; i < n; i++) out[i] = {};
          for (j = 0; j < K; j++) { if (F.cols[j] === null) continue; var vv = F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, F.cols[j].fr), kj = keys[j]; for (i = 0; i < n; i++) out[i][kj] = vv[i]; }
          return out;
        }
      }
      for (j = 0; j < K; j++) vals[j] = F.cols[j] === null ? null : F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, F.cols[j].fr);
      if (ordList) { for (i = 0; i < n; i++) { var sq2 = ordList[ordIds[i]], m2 = sq2.length; o = {}; for (j = 0; j < m2; j++) { var kk = sq2[j]; if (!vals[kk]) continue; if (hasProto) setKey(o, keys[kk], vals[kk][ptr[kk]++]); else o[keys[kk]] = vals[kk][ptr[kk]++]; } out[i] = o; } return out; }
      // column by column (the row-object rule): every row object is made first, then each key is assigned down its column, so the objects share one shape history
      // dense block (every key in every row): cloning one object that already has all the keys lays each row out once. Whether that is faster depends on the engine, so it is timed once against the plain way on the first dense block and the answer is kept per number of keys
      var dense = !hasProto && K > 0 && K <= 250, tpl, ts;
      var allK = true, nk2 = 0; for (j = 0; j < K && dense; j++) { if (!vals[j]) { allK = false; continue; } nk2++; if (vals[j].length !== n) dense = false; } if (!nk2) dense = false;
      if (dense) { var f1 = 1; for (j = 0, ts = '{'; j < K; j++) if (vals[j]) { ts += (f1 ? '' : ',') + JSON.stringify(keys[j]) + ':null'; f1 = 0; } tpl = JSON.parse(ts + '}'); }
      var useClone = dense && nk2 >= CLONE_KEYS && (allK || V8);
      if (dense && allK && lazyOk && n >= 1) return lazyRows(keys, vals, n);
      if (dense && allK && gen && n >= 1) { var mk = rowBuilder(keys); if (mk) { for (i = 0; i < n; i++) out[i] = mk(vals, i); return out; } }
      // V8 only, a block whose rows lack some keys (from 8 keys): one key at a time down every column gives each row a long chain of shape changes. Here each row is made at once, its keys in file order: rows with every key start as a clone of one template, the others are plain objects, which from 24 keys start in V8's hash-table form (one key added and removed) instead of walking up to 24+ shapes. Same objects, same key order. Firefox and WebKitGTK were slower this way, so they keep the column-at-a-time path
      if (V8 && !dense && !hasProto && K >= 8) {
        var RB = [], RV = [], RK = [], nb = 0, ns = 0, sj = [], ts2 = '{';
        for (j = 0; j < K; j++) if (vals[j]) { RB[nb] = j * pb; RV[nb] = vals[j]; RK[nb] = keys[j]; ts2 += (nb ? ',' : '') + JSON.stringify(keys[j]) + ':null'; nb++; }
        var full = new Uint8Array(nb), pt = new Int32Array(nb), tp2 = JSON.parse(ts2 + '}'), toHash = nb >= 24;
        for (j = 0; j < nb; j++) { full[j] = RV[j].length === n ? 1 : 0; if (!full[j]) sj[ns++] = RB[j]; }
        if (rowWise(vals, K, n, pl, pb, null, n)) {   // P13d gate (0.10.6)
        for (i = 0; i < n; i++) { var by = i >> 3, bt = i & 7, all = true;
          for (j = 0; j < ns && all; j++) all = ((pl[sj[j] + by] >> bt) & 1) === 1;
          if (all) { o = { ...tp2 }; for (j = 0; j < nb; j++) o[RK[j]] = full[j] ? RV[j][i] : RV[j][pt[j]++]; out[i] = o; continue; }
          o = {}; if (toHash) { o.__h = 0; delete o.__h; }
          for (j = 0; j < nb; j++) { if (full[j]) o[RK[j]] = RV[j][i]; else if ((pl[RB[j] + by] >> bt) & 1) o[RK[j]] = RV[j][pt[j]++]; }
          out[i] = o; }
        return out;
        }
      }
      if (useClone) { for (i = 0; i < n; i++) out[i] = { ...tpl }; }
      else for (i = 0; i < n; i++) out[i] = {};
      for (j = 0; j < K; j++) {
        var v = vals[j]; if (!v) continue;
        var key = keys[j], base = j * pb, c = 0, bits;
        if (key === '__proto__') { for (i = 0; i < n; i++) if ((pl[base + (i >> 3)] >> (i & 7)) & 1) setKey(out[i], key, v[c++]); }
        else if (v.length === n) { for (i = 0; i < n; i++) out[i][key] = v[i]; }
        else { for (i = 0; i < n; i++) { if (i % 8 === 0) { bits = pl[base + (i >> 3)]; if (bits === 0) { i += 7; continue; } } if ((bits >> (i & 7)) & 1) out[i][key] = v[c++]; } }
      }
      return out;
    }
    assemble = guard(assemble);
    function readBlock(bytes, want, verify) { return assemble(flatFrames(zs, bytes, want, false, verify), want); }
    // rows lo..hi-1 of a block only: the columns are decoded whole, but row objects are made for the range alone (making them is most of a whole read). Same objects, same key order, as readBlock(...).slice(lo, hi)
    function readRange(bytes, lo, hi, verify) {
      var F = flatFrames(zs, bytes, null, false, verify), meta = F.meta, n = F.n, K = meta.keys.length, vals = new Array(K), pl = F.pl, keys = meta.keys, i, j, o, m, hasProto = keys.indexOf('__proto__') >= 0;
      lo = Math.max(0, Math.min(lo, n)); hi = Math.max(lo, Math.min(hi, n)); m = hi - lo;
      for (j = 0; j < K; j++) vals[j] = F.cols[j] === null ? null : F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, F.cols[j].fr);
      var out = new Array(m), ptr = new Int32Array(K), pb = (n + 7) >> 3;
      if (F.ordList) {
        var ordList = F.ordList, ordIds = F.ordIds, sq, kk;
        for (i = 0; i < lo; i++) { sq = ordList[ordIds[i]]; for (j = 0; j < sq.length; j++) ptr[sq[j]]++; }
        for (i = lo; i < hi; i++) { sq = ordList[ordIds[i]]; o = {}; for (j = 0; j < sq.length; j++) { kk = sq[j]; if (!vals[kk]) continue; if (hasProto) setKey(o, keys[kk], vals[kk][ptr[kk]++]); else o[keys[kk]] = vals[kk][ptr[kk]++]; } out[i - lo] = o; }
        return out;
      }
      if (!hasProto && m) { var sr = new Int32Array(m); for (i = 0; i < m; i++) sr[i] = lo + i; if (sparseV8(F, K, n, sr, m)) return selRows(F, vals, sr, m); }
      if (!V8 && !hasProto && !F.ordList && b36Dense(vals, K, n)) return b36Rows(out, m, F, keys, K, n, vals, lo, hi);
      lateInit(out, m, F, keys, K, n);
      for (j = 0; j < K; j++) {
        var v = vals[j]; if (!v) continue;
        var key = keys[j], base = j * pb, c = 0, b;
        if (v.length === n && key !== '__proto__') { for (i = lo; i < hi; i++) out[i - lo][key] = v[i]; continue; }
        for (b = 0; b < (lo >> 3); b++) c += popc8[pl[base + b]];
        for (i = lo & ~7; i < lo; i++) if ((pl[base + (i >> 3)] >> (i & 7)) & 1) c++;
        for (i = lo; i < hi; i++) if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (key === '__proto__') setKey(out[i - lo], key, v[c++]); else out[i - lo][key] = v[c++]; }
      }
      return out;
    }
    readRange = guard(readRange);
    // rows of a block whose number under key rk is in [min, max]: the range column is tested first and row objects are made for the matching rows alone. Same objects, same key order, as keepRows(readBlock(...)). null when the block needs the full path
    function readSel(bytes, want, verify, rk, min, max) {
      if (gen || lazyOn) return null;
      var F = flatFrames(zs, bytes, want, false, verify), meta = F.meta, n = F.n, K = meta.keys.length, pl = F.pl, keys = meta.keys, i, j, c, s, m, jr = keys.indexOf(rk);
      if (F.ordList || keys.indexOf('__proto__') >= 0) return assembleKeep(F, want, rk, min, max);
      if (jr < 0 || F.cols[jr] === null) return [];
      var vals = new Array(K), pb = (n + 7) >> 3, rv = F.cols[jr].pre ? F.cols[jr].pre : decodeColumn(meta.cols[jr], zs, F.cols[jr].fr), sel = new Int32Array(n), v, x;
      vals[jr] = rv; m = 0;
      if (rv.length === n) { for (i = 0; i < n; i++) { x = rv[i]; if (typeof x === 'number' && x >= min && x <= max) sel[m++] = i; } }
      else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { x = rv[c++]; if (typeof x === 'number' && x >= min && x <= max) sel[m++] = i; } }
      if (m * 2 > n) { F.cols[jr].pre = rv; return assembleKeep(F, want, rk, min, max); }   // more than half the rows match: the whole-block path (with its engine fast paths) is quicker; the range column is not decoded twice
      var out = new Array(m); if (!m) return out;
      for (j = 0; j < K; j++) if (j !== jr) vals[j] = F.cols[j] === null ? null : F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, F.cols[j].fr);
      if (sparseV8(F, K, n, sel, m)) return selRows(F, vals, sel, m);
      lateInit(out, m, F, keys, K, n);
      for (j = 0; j < K; j++) {
        v = vals[j]; if (!v) continue;
        var key = keys[j], base = j * pb, q;
        if (v.length === n) { for (i = 0; i < m; i++) out[i][key] = v[sel[i]]; continue; }
        for (i = 0, c = 0, q = 0; q < m; i++) { if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (i === sel[q]) out[q][key] = v[c]; c++; } if (i === sel[q]) q++; }
      }
      return out;
    }
    function assembleKeep(F, want, rk, min, max) { var r = assemble(F, want), out = [], i, x; for (i = 0; i < r.length; i++) { x = r[i][rk]; if (typeof x === 'number' && x >= min && x <= max) out.push(r[i]); } return out; }
    readSel = guard(readSel);
    // W1: positions: the block-local numbers of the rows readSel / readEq would return, as an Int32Array, with no row objects made; null means the row path is needed (same rules as readSel / readEq)
    function readPos(bytes, rk, val, mode, min, max) {
      if (gen || lazyOn) return null;
      var want = null;
      var rg = mode === 'range', codes = mode === 'codes', F = flatFrames(zs, bytes, want, false, false, codes), meta = F.meta, n = F.n, pl = F.pl, keys = meta.keys, jr = keys.indexOf(rk), i, c, s, m = 0, x, rv;
      if (F.ordList || keys.indexOf('__proto__') >= 0) return null;
      if (jr < 0 || F.cols[jr] === null) return new Int32Array(0);
      var cm = meta.cols[jr], col = F.cols[jr], pb = (n + 7) >> 3, sel = new Int32Array(n), dense = cm.n === n, isN = cm.t === 'N';
      if (rg) {
        rv = col.pre ? col.pre : decodeColumn(cm, zs, col.fr);
        if (rv.length === n) { for (i = 0; i < n; i++) { x = rv[i]; if (typeof x === 'number' && x >= min && x <= max) sel[m++] = i; } }
        else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { x = rv[c++]; if (typeof x === 'number' && x >= min && x <= max) sel[m++] = i; } }
      } else if (codes && (cm.t === 'D' || (isN && cm.p.t === 'D'))) {
        var dp = isN ? cm.p.p : cm.p, cnt = isN ? cm.p.m : cm.n, o = isN ? 1 : 0, c0 = -1, anyv = val instanceof AnyOf, amk = null, anull = anyv && val.set.has(null);
        if (anyv) { var alb = DL(dp, frOne(col, o)), az; amk = new Uint8Array(alb.length + 1); for (az = 0; az < alb.length; az++) if (val.set.has(alb[az])) { amk[az] = 1; c0 = 0; } if (c0 < 0 && !(isN && anull)) return new Int32Array(0); }
        else if (typeof val === 'string') c0 = DL(dp, frOne(col, o)).indexOf(val);
        if (c0 < 0 && !(isN && val === null) && !anyv) return new Int32Array(0);
        var cf = frOne(col, o + 1), cd = dp.w ? bitunpack(cf, cnt, dp.w) : dp.wide ? new Uint16Array(cf.buffer.slice(cf.byteOffset, cf.byteOffset + cnt * 2)) : cf, np = isN ? frOne(col, 0) : null, k = 0, at = 0;
        for (i = 0, s = jr * pb; i < n; i++) { if (!dense && !((pl[s + (i >> 3)] >> (i & 7)) & 1)) continue;
          if (np && (np[at >> 3] >> (at & 7)) & 1) { at++; if (val === null || anull) sel[m++] = i; continue; } at++;
          if (anyv ? amk[cd[k++]] : (cd[k++] === c0 && c0 >= 0)) sel[m++] = i; }
      } else {
        var kvA = val instanceof AnyOf ? new Array(n) : null, cfr = codes ? frAll(col) : col.fr; m = p14Sel(cm, cfr, val, pl, jr * pb, n, sel, kvA);
        if (m < 0) { m = 0; rv = decodeColumn(cm, zs, cfr);
          if (kvA) { var vs = val.set; if (rv.length === n) { for (i = 0; i < n; i++) if (vs.has(rv[i])) sel[m++] = i; } else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { if (vs.has(rv[c++])) sel[m++] = i; } } }
          else if (rv.length === n) { for (i = 0; i < n; i++) if (rv[i] === val) sel[m++] = i; }
          else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { if (rv[c++] === val) sel[m++] = i; } } }
      }
      return sel.subarray(0, m);
    }
    readPos = guard(readPos);
    // chosen rows of a block (open().block(i, { rows }), since 0.10.26): rows at the block-local positions pos, in the order asked (a repeated position gives the same object twice).
    // Each column gives only the asked values where it can (selAt / decodeAt, as equality reads do); the other row objects are never made. Same objects, same key order, as readBlock(...)[p]
    function readRows(bytes, pos, want, verify) {
      var F = flatFrames(zs, bytes, want, false, verify), meta = F.meta, n = F.n, K = meta.keys.length, pl = F.pl, pb = (n + 7) >> 3, L = pos.length, i, j, p, m = 0;
      var srt = new Int32Array(L), out = new Array(L), at, rows;
      for (i = 0; i < L; i++) { p = pos[i]; if (typeof p !== 'number' || p !== Math.floor(p) || p < 0 || p >= n) throw new RangeError('LfcPack: block(i, { rows }): row ' + p + ' is not in this block (0 to ' + (n - 1) + ')'); srt[i] = p; }
      if (!L) return out;
      srt.sort();
      var sel = new Int32Array(L); for (i = 0; i < L; i++) if (!m || srt[i] !== sel[m - 1]) sel[m++] = srt[i];
      sel = sel.subarray(0, m);
      if (gen || lazyOn || F.ordList || meta.keys.indexOf('__proto__') >= 0 || m * 2 > n) { rows = assemble(F, want); for (i = 0; i < L; i++) out[i] = rows[pos[i]]; return out; }   // half the block or more, or a layout the column path does not build: the whole-block read
      var vals = new Array(K), sv;
      for (j = 0; j < K; j++) {
        if (F.cols[j] === null) { vals[j] = null; continue; }
        if (F.cols[j].pre) { vals[j] = F.cols[j].pre; continue; }
        sv = selAt(meta.cols[j], F.cols[j].fr, pl, j * pb, n, sel, m);
        if (sv) { sv[1].m = 1; sv[1].sp = meta.cols[j].n !== n; vals[j] = sv[1]; } else vals[j] = decodeColumn(meta.cols[j], zs, F.cols[j].fr);
      }
      rows = selRows(F, vals, sel, m);
      for (i = 0; i < L; i++) { p = pos[i]; var lo = 0, hi = m - 1; while (lo < hi) { at = (lo + hi) >> 1; if (sel[at] < p) lo = at + 1; else hi = at; } out[i] = rows[lo]; }
      return out;
    }
    readRows = guard(readRows);
    // B19: rows of a block whose value under key rk === val. mode 'plain' or 'codes' (see the patch notes). Same objects and key order as filtering readBlock(...)
    function readEq(bytes, want, verify, rk, val, mode, bc) {
      if (gen || lazyOn) return null;
      if (bc) return readEqCached(bytes, want, verify, rk, val, bc);
      var codes = mode === 'codes', F = flatFrames(zs, bytes, want, false, verify, codes), meta = F.meta, n = F.n, K = meta.keys.length, pl = F.pl, keys = meta.keys, i, j, c, s, m = 0, jr = keys.indexOf(rk), q, x;
      if (F.ordList || keys.indexOf('__proto__') >= 0) { if (codes) frBlock(F); return eqKeep(F, want, rk, val); }
      if (jr < 0 || F.cols[jr] === null) return [];
      var cm = meta.cols[jr], col = F.cols[jr], pb = (n + 7) >> 3, sel = new Int32Array(n), dense = cm.n === n, rv = null, isN = cm.t === 'N';
      if (codes && (cm.t === 'D' || (isN && cm.p.t === 'D'))) {
        var dp = isN ? cm.p.p : cm.p, cnt = isN ? cm.p.m : cm.n, o = isN ? 1 : 0, c0 = -1;
        var anyv = val instanceof AnyOf, amk = null, anull = anyv && val.set.has(null);
        if (anyv) { var alb = DL(dp, frOne(col, o)), az; amk = new Uint8Array(alb.length + 1); for (az = 0; az < alb.length; az++) if (val.set.has(alb[az])) { amk[az] = 1; c0 = 0; } if (c0 < 0 && !(isN && anull)) return []; }
        else if (typeof val === 'string') c0 = DL(dp, frOne(col, o)).indexOf(val);
        if (c0 < 0 && !(isN && val === null) && !anyv) return [];   // the value is not in this block's labels: no other frame is decompressed
        var cf = frOne(col, o + 1), cd = dp.w ? bitunpack(cf, cnt, dp.w) : dp.wide ? new Uint16Array(cf.buffer.slice(cf.byteOffset, cf.byteOffset + cnt * 2)) : cf, np = isN ? frOne(col, 0) : null, k = 0, at = 0;
        for (i = 0, s = jr * pb; i < n; i++) { if (!dense && !((pl[s + (i >> 3)] >> (i & 7)) & 1)) continue;
          if (np && (np[at >> 3] >> (at & 7)) & 1) { at++; if (val === null || anull) sel[m++] = i; continue; } at++;
          if (anyv ? amk[cd[k++]] : (cd[k++] === c0 && c0 >= 0)) sel[m++] = i; }
        if (m * 2 > n) { var labs = typeof val === 'string' || anyv ? DL(dp, frOne(col, o)) : (cnt ? DL(dp, frOne(col, o)) : []), pre = new Array(cm.n), kk = 0; at = 0;
          if (np) { for (i = 0; i < cm.n; i++) pre[i] = (np[i >> 3] >> (i & 7)) & 1 ? null : labs[cd[kk++]]; } else for (i = 0; i < cnt; i++) pre[i] = labs[cd[i]];
          col.pre = pre; frBlock(F); var allr = assemble(F, want), pk = new Array(m); for (i = 0; i < m; i++) pk[i] = allr[sel[i]]; return pk; }
      } else {
        var kvA = val instanceof AnyOf ? new Array(n) : null, cfr = codes ? frAll(col) : col.fr; m = p14Sel(cm, cfr, val, pl, jr * pb, n, sel, kvA);
        if (m >= 0) rv = false;
        else { m = 0;
        rv = decodeColumn(cm, zs, cfr);
        if (kvA) { var vs = val.set; if (rv.length === n) { for (i = 0; i < n; i++) if (vs.has(rv[i])) sel[m++] = i; } else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { if (vs.has(rv[c++])) sel[m++] = i; } } }
        else if (rv.length === n) { for (i = 0; i < n; i++) if (rv[i] === val) sel[m++] = i; }
        else { for (i = 0, c = 0, s = jr * pb; i < n; i++) if ((pl[s + (i >> 3)] >> (i & 7)) & 1) { if (rv[c++] === val) sel[m++] = i; } }
        }
      }
      if (m * 2 > n) { if (codes) frBlock(F); if (rv) col.pre = rv; return eqKeep(F, want, rk, val); }
      if (rv === false && !m) return [];
      var out = new Array(m), vals = new Array(K), v; if (!m) return out;
      if (sparseV8(F, K, n, sel, m)) {
        for (j = 0; j < K; j++) {
          if (F.cols[j] === null) { vals[j] = null; continue; }
          if (j === jr && rv === false) { var gv = new Array(m); for (i = 0; i < m; i++) gv[i] = val; gv.m = 1; gv.sp = 0; vals[j] = gv; continue; }
          if (codes && !F.cols[j].pre && !(j === jr && rv)) { var sv0 = selAt(meta.cols[j], frAll(F.cols[j]), pl, j * pb, n, sel, m); if (sv0) { sv0[1].m = 1; sv0[1].sp = meta.cols[j].n !== n; vals[j] = sv0[1]; continue; } }
          vals[j] = F.cols[j].pre ? F.cols[j].pre : (j === jr && rv) ? rv : decodeColumn(meta.cols[j], zs, codes ? frAll(F.cols[j]) : F.cols[j].fr);
        }
        return selRows(F, vals, sel, m);
      }
      lateInit(out, m, F, keys, K, n);
      for (j = 0; j < K; j++) {
        if (F.cols[j] === null) continue;
        var key = keys[j], base = j * pb;
        if (j === jr && rv === false) { if (kvA) { for (i = 0; i < m; i++) out[i][key] = kvA[i]; } else for (i = 0; i < m; i++) out[i][key] = val; continue; }   // P14: every kept row holds val here
        if (codes && !F.cols[j].pre && !(j === jr && rv)) { var sv = selAt(meta.cols[j], frAll(F.cols[j]), pl, base, n, sel, m); if (sv) { for (i = 0; i < m; i++) if (sv[0][i] >= 0) out[i][key] = sv[1][i]; continue; } }   // B19b
        v = F.cols[j].pre ? F.cols[j].pre : (j === jr && rv) ? rv : decodeColumn(meta.cols[j], zs, codes ? frAll(F.cols[j]) : F.cols[j].fr);
        if (v.length === n) { for (i = 0; i < m; i++) out[i][key] = v[sel[i]]; continue; }
        for (i = 0, c = 0, q = 0; q < m; i++) { if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (i === sel[q]) out[q][key] = v[c]; c++; } if (i === sel[q]) q++; }
      }
      return out;
    }
    // B19 cache: bc is this block's cache object ({} the first time). Same rows as readEq
    function readEqCached(bytes, want, verify, rk, val, bc) {
      var F = bc.F, j, i, c, m = 0, q, x;
      if (!F) { F = bc.F = flatFrames(zs, bytes, want, false, verify, true); F.pl = F.pl.slice(); bc.vals = []; for (j = 0; j < F.cols.length; j++) if (F.cols[j]) F.cols[j].keep = 1; }
      var meta = F.meta, n = F.n, K = meta.keys.length, pl = F.pl, keys = meta.keys, jr = keys.indexOf(rk), pb = (n + 7) >> 3;
      if (F.ordList || keys.indexOf('__proto__') >= 0) { frBlock(F); return eqKeep(F, want, rk, val); }
      if (jr < 0 || F.cols[jr] === null) return [];
      var rc = bc['k' + jr], sel = new Int32Array(n), pk = -1, colOf = function (j) { var v = bc.vals[j]; if (v === undefined) v = bc.vals[j] = F.cols[j] === null ? null : F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, frAll(F.cols[j])); return v; };
      var tk = meta.cols[jr].t === 'N' ? meta.cols[jr].p.t : meta.cols[jr].t;
      if (!rc && bc.vals[jr] === undefined && !F.cols[jr].pre && (tk === 'U' || tk === 'H' || tk === 'I')) { pk = p14Sel(meta.cols[jr], frAll(F.cols[jr]), val, pl, jr * pb, n, sel); m = pk < 0 ? 0 : pk; }   // P14: ID and address keys match in their kept bytes, no per-row strings kept (plain text keeps its strings: repeated searches of the whole text were slower)
      if (pk >= 0) {} else if (!rc) {   // per row: the label index (D) or the value itself; -1 / undefined for rows without the key, -2 for null
        var cm = meta.cols[jr], col = F.cols[jr], isN = cm.t === 'N', dense = cm.n === n;
        if (cm.t === 'D' || (isN && cm.p.t === 'D')) {
          var dp = isN ? cm.p.p : cm.p, cnt = isN ? cm.p.m : cm.n, o = isN ? 1 : 0, lab = DL(dp, frOne(col, o)), cf = frOne(col, o + 1), cd = dp.w ? bitunpack(cf, cnt, dp.w) : dp.wide ? new Uint16Array(cf.buffer.slice(cf.byteOffset, cf.byteOffset + cnt * 2)) : cf, np = isN ? frOne(col, 0) : null, k = 0, at = 0, codeRow = new Int32Array(n).fill(-1);
          for (i = 0; i < n; i++) { if (!dense && !((pl[jr * pb + (i >> 3)] >> (i & 7)) & 1)) continue; if (np && (np[at >> 3] >> (at & 7)) & 1) { at++; codeRow[i] = -2; continue; } at++; codeRow[i] = cd[k++]; }
          var lm = new Map(); for (i = 0; i < lab.length; i++) lm.set(lab[i], i);
          rc = bc['k' + jr] = { d: true, row: codeRow, lm: lm };
        } else {
          var rv = colOf(jr), byRow = new Array(n);
          if (rv.length === n) for (i = 0; i < n; i++) byRow[i] = rv[i]; else for (i = 0, c = 0; i < n; i++) if ((pl[jr * pb + (i >> 3)] >> (i & 7)) & 1) byRow[i] = rv[c++];
          rc = bc['k' + jr] = { d: false, row: byRow };
        }
      }
      if (pk >= 0) {} else if (rc.d) { var c0 = val === null ? -2 : typeof val === 'string' && rc.lm.has(val) ? rc.lm.get(val) : -3; if (c0 === -3) return []; var R = rc.row; for (i = 0; i < n; i++) if (R[i] === c0) sel[m++] = i; }
      else { var R2 = rc.row; for (i = 0; i < n; i++) if (R2[i] === val && (val !== undefined)) sel[m++] = i; }
      var out = new Array(m), v; if (!m) return out;
      if (m * 2 > n) { frBlock(F); for (j = 0; j < K; j++) if (F.cols[j] !== null && !F.cols[j].pre) F.cols[j].pre = colOf(j); var all = assemble(F, want), oo = new Array(m); for (i = 0; i < m; i++) oo[i] = all[sel[i]]; return oo; }
      if (sparseV8(F, K, n, sel, m)) {
        var cv = new Array(K);
        for (j = 0; j < K; j++) {
          if (F.cols[j] === null) { cv[j] = null; continue; }
          if (j === jr && pk >= 0) { var gw = new Array(m); for (i = 0; i < m; i++) gw[i] = val; gw.m = 1; gw.sp = 0; cv[j] = gw; continue; }
          if (bc.vals[j] === undefined && !F.cols[j].pre) { bc.hits = bc.hits || []; if (!bc.hits[j]) { bc.hits[j] = 1; var sw = selAt(meta.cols[j], frAll(F.cols[j]), pl, j * pb, n, sel, m); if (sw) { sw[1].m = 1; sw[1].sp = meta.cols[j].n !== n; cv[j] = sw[1]; continue; } } }
          cv[j] = colOf(j);
        }
        return selRows(F, cv, sel, m);
      }
      lateInit(out, m, F, keys, K, n);
      for (j = 0; j < K; j++) {
        if (F.cols[j] === null) continue;
        var key = keys[j], base = j * pb;
        if (j === jr && pk >= 0) { for (i = 0; i < m; i++) out[i][key] = val; continue; }
        if (bc.vals[j] === undefined && !F.cols[j].pre) { bc.hits = bc.hits || []; if (!bc.hits[j]) { bc.hits[j] = 1; var sv = selAt(meta.cols[j], frAll(F.cols[j]), pl, base, n, sel, m); if (sv) { for (i = 0; i < m; i++) if (sv[0][i] >= 0) out[i][key] = sv[1][i]; continue; } } }   // B19b: the first use decodes only the matching positions
        v = colOf(j); if (!v) continue;
        if (v.length === n) { for (i = 0; i < m; i++) out[i][key] = v[sel[i]]; continue; }
        for (i = 0, c = 0, q = 0; q < m; i++) { if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (i === sel[q]) out[q][key] = v[c]; c++; } if (i === sel[q]) q++; }
      }
      return out;
    }
    // B19b: [value position per selected row (-1 = the row lacks the key), values] for column cm, or null to decode whole
    // P13k: in V8 a typed array of more than 64 bytes gets its own backing store, about a microsecond each; with 256 KB blocks this ran once per wanted column per block (3 per call), which made selAt 8 times slower than with 13 MB blocks. V8 reuses one scratch list for the asked positions (decodeAt reads it during the call only) and keeps the positions of the rows in a plain list; the other engines keep typed arrays (no gain in Firefox 158 or WebKitGTK 2.52.6)
    var SA_VI = new Int32Array(1024);
    function selAt(cm, frames, pl, base, n, sel, m) {
      if (V8 && SA_VI.length < m) SA_VI = new Int32Array(Math.max(m, SA_VI.length * 2));
      var dense = cm.n === n, vi = V8 ? SA_VI : new Int32Array(m), mi = V8 ? new Array(m) : new Int32Array(m), i, c, q, k = 0;
      if (dense) { for (q = 0; q < m; q++) { vi[q] = sel[q]; mi[q] = q; } k = m; }
      else { for (i = 0, c = 0, q = 0; q < m; i++) { var has = (pl[base + (i >> 3)] >> (i & 7)) & 1; if (i === sel[q]) { if (has) { vi[k] = c; mi[q] = k++; } else mi[q] = -1; q++; } if (has) c++; } }
      var got = decodeAt(cm, frames, vi, k); if (!got) return null;
      var out = new Array(m); for (q = 0; q < m; q++) out[q] = mi[q] >= 0 ? got[mi[q]] : undefined; return [mi, out];   // mi is the position list (it used to be copied)
    }
    // P13e, V8 only: the selected rows of a block whose rows lack some keys (from 20 wanted keys, gated as P13d: with 16 keys row windows were 1.10-1.15 warm) are made one row at a time from per-row value lists, as P13d does for whole blocks (assigning one key at a time down the selected rows gave each row a long chain of shape changes, so a 40% match read took longer than reading every row). Same objects, same key order
    function sparseV8(F, K, n, sel, m) { if (!V8 || K < 20 || K > 250 || F.ordList) return false; var j, nk = 0, sp = false, pv = new Array(K); for (j = 0; j < K; j++) if (F.cols[j] !== null) { nk++; pv[j] = { length: F.cols[j].pre ? F.cols[j].pre.length : F.meta.cols[j].n }; if (pv[j].length !== n) sp = true; } return sp && nk >= 20 && rowWise(pv, K, n, F.pl, (n + 7) >> 3, sel, m); }
    function gatherCol(v, pl, base, n, sel, m) { var G = new Array(m), i, c, q; if (v.length === n) { for (q = 0; q < m; q++) G[q] = v[sel[q]]; return G; } for (q = 0; q < m; q++) G[q] = undefined; for (i = 0, c = 0, q = 0; q < m; i++) { if ((pl[base + (i >> 3)] >> (i & 7)) & 1) { if (i === sel[q]) G[q] = v[c]; c++; } if (i === sel[q]) q++; } return G; }
    function rowsFromCols(m, keys, K, Gs) {
      var RK = [], RG = [], SG = [], nb = 0, ns = 0, ts = '{', i, j, o, x, all, out = new Array(m);
      for (j = 0; j < K; j++) if (Gs[j]) { RK[nb] = keys[j]; RG[nb] = Gs[j]; if (Gs[j].sp) SG[ns++] = Gs[j]; ts += (nb ? ',' : '') + JSON.stringify(keys[j]) + ':null'; nb++; }
      var tp = JSON.parse(ts + '}'), toHash = nb >= 24;
      for (i = 0; i < m; i++) { all = true; for (j = 0; j < ns && all; j++) all = SG[j][i] !== undefined;
        if (all) { o = { ...tp }; for (j = 0; j < nb; j++) o[RK[j]] = RG[j][i]; out[i] = o; continue; }
        o = {}; if (toHash) { o.__h = 0; delete o.__h; }
        for (j = 0; j < nb; j++) { x = RG[j][i]; if (x !== undefined) o[RK[j]] = x; }
        out[i] = o; }
      return out;
    }
    function selRows(F, vals, sel, m) {   // vals[j]: the decoded column (block-wide, dense or packed), an m-long list (.m set: values of the selected rows), or null
      var keys = F.meta.keys, K = keys.length, n = F.n, pb = (n + 7) >> 3, Gs = new Array(K), j, v, g;
      for (j = 0; j < K; j++) { v = vals[j]; if (!v) { Gs[j] = null; continue; } if (v.m) { g = v; g.sp = v.sp; } else { g = gatherCol(v, F.pl, j * pb, n, sel, m); g.sp = v.length !== n; } Gs[j] = g; }
      return rowsFromCols(m, keys, K, Gs);
    }
    // matching rows of a wide dense block start as clones of one template, as whole-block reads do (from 16 keys), so building only the matches never costs more than building every row
    // B36: outside V8, a dense block (every present key in every row) is built 1,024 rows at a time: the rows of a chunk are made, then each column is assigned down the chunk.
    // Same objects and key order as lateInit plus the column loop below; the rows are filled while they are still young, and the chunk's slice of each column stays in cache.
    function b36Dense(vals, K, n) { var j, nk = 0; for (j = 0; j < K; j++) if (vals[j]) { nk++; if (vals[j].length !== n) return false; } return nk > 0; }
    function b36Rows(out, m, F, keys, K, n, vals, lo, hi) {
      var i, j, i0, i1, nk = 0, ts = '{', tpl = null, v, key;
      for (j = 0; j < K; j++) if (vals[j]) { ts += (nk ? ',' : '') + JSON.stringify(keys[j]) + ':null'; nk++; }
      if (K <= 250 && nk >= CLONE_KEYS && (nk === K || V8)) tpl = JSON.parse(ts + '}');
      for (i0 = lo; i0 < hi; i0 = i1) { i1 = i0 + 1024 < hi ? i0 + 1024 : hi;
        if (tpl) for (i = i0; i < i1; i++) out[i - lo] = { ...tpl }; else for (i = i0; i < i1; i++) out[i - lo] = {};
        for (j = 0; j < K; j++) { v = vals[j]; if (!v) continue; key = keys[j]; for (i = i0; i < i1; i++) out[i - lo][key] = v[i]; } }
      return out;
    }
    function lateInit(out, m, F, keys, K, n) {
      var i, j, ok = K <= 250 && !F.ordList && keys.indexOf('__proto__') < 0, ts, tpl, nk = 0, f = 1;
      for (j = 0; j < K && ok; j++) if (F.cols[j] !== null) { nk++; ok = F.cols[j].pre ? F.cols[j].pre.length === n : F.meta.cols[j].n === n; }
      if (nk < CLONE_KEYS || (nk < K && !V8)) ok = false;
      if (!ok) { for (i = 0; i < m; i++) out[i] = {}; return; }
      for (j = 0, ts = '{'; j < K; j++) if (F.cols[j] !== null) { ts += (f ? '' : ',') + JSON.stringify(keys[j]) + ':null'; f = 0; } tpl = JSON.parse(ts + '}');
      for (i = 0; i < m; i++) out[i] = { ...tpl };
    }
    function eqKeep(F, want, rk, val) { var r = assemble(F, want), out = [], i; if (val instanceof AnyOf) { for (i = 0; i < r.length; i++) if (Object.prototype.hasOwnProperty.call(r[i], rk) && val.set.has(r[i][rk])) out.push(r[i]); return out; } for (i = 0; i < r.length; i++) if (r[i][rk] === val) out.push(r[i]); return out; }
    readEq = guard(readEq);
    // typed-columns read (no row objects): { n, keys, cols: { key: values }, present: { key: Uint8Array bit plane or null when every row has it } }; a key missing from some rows has values only for the rows that carry it, in row order
    function columns(F, want, nan, into, off) {
      var meta = F.meta, n = F.n, K = meta.keys.length, pl = F.pl, pb = (n + 7) >> 3, cols = {}, present = {}, j, v;
      if (F.ordList) throw new Error('LfcPack: columns read needs a block without key-order lists');
      for (j = 0; j < K; j++) {
        if (want && !want[meta.keys[j]]) continue;
        var tg = into && into[meta.keys[j]] && meta.cols[j].n === n && !isByteHolder(into[meta.keys[j]]) ? intoSlot(into[meta.keys[j]], meta.keys[j], off, n) : null;   // 0.10.33 into: the caller's Float64Array, the n values of this block
        v = F.cols[j] === null ? null : F.cols[j].pre ? F.cols[j].pre : decodeColumn(meta.cols[j], zs, F.cols[j].fr, nan, tg);
        if (tg && v && v !== tg && v.length === n && (v instanceof Float64Array || v instanceof Int32Array)) { tg.set(v); v = tg; }
        if (!v) continue;
        cols[meta.keys[j]] = v; present[meta.keys[j]] = v.length === n ? null : pl.subarray(j * pb, (j + 1) * pb);
      }
      var out = { n: n, keys: Object.keys(cols), cols: cols, present: present };
      return nan ? nanCols(out) : out;
    }
    return { generated: function (on) { gen = !!on; }, lazy: function (on) { lazyOn = on; }, readBlock: readBlock, readRange: readRange, readSel: readSel, readPos: readPos, readRows: readRows, readEq: readEq, assemble: assemble, columns: columns, columnsOf: function (bytes, want, verify, nan, into, off) { return columns(flatFrames(zs, bytes, want, false, verify), want, nan, into, off); } };
  }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ container: blocks, then footer v1 (sections), then the 16-byte trailer
  var MAJOR = 1, MINOR = 0, MAGIC = [76, 70, 67, 49];   // "LFC1"
  var SEC_HEADER = 1, SEC_BLOCKS = 2, SEC_ZONE = 5, SEC_META = 6, SEC_FLAGS = 12, SEC_RAW = 9, SEC_SPELL = 15, SEC_SHARED = 16, SEC_DELTA = 17, SEC_EQF = 18, SEC_LABELS = 19, SHREG = {};   // 19: label tables of flat blocks (required, since 0.13.0)
  var KNOWN = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 9: 1, 10: 1, 11: 1, 12: 1, 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 1, 22: 1, 23: 1, 24: 1 };   // 18: NX A equality filters (optional)   // 15 is the number-spelling section, 16 the shared tables of nested blocks   // 8 and 13 are reserved
  function writeFooter(zs, sections, compress, minor) {   // minor: 1 when a null-plane (N) column was written, else the file stays minor 0 and 0.8.x readers open it
    var parts = [], i, s, h;
    for (i = 0; i < sections.length; i++) { s = sections[i]; h = new Uint8Array(8); h[0] = s.id; h[1] = s.id >> 8; h[2] = s.flags; h[3] = s.flags >> 8; h.set(u32le(s.payload.length), 4); parts.push(h, s.payload); }
    var body = concat(parts), f = compress ? concat([new Uint8Array([1]), zs.compress(body, 3)]) : concat([new Uint8Array([0]), body]);
    var t = new Uint8Array(16); t.set(u32le(f.length), 0); t.set(u32le(crcJS(f, 0)), 4); t[8] = MAJOR; t[10] = minor > MINOR ? minor : MINOR; t.set(MAGIC, 12);
    return concat([f, t]);
  }
  function readFooter(zs, file) {
    var n = file.length; if (n < 17) throw new Error('not an LFC-pack file: too short');
    if (file[n - 4] !== 76 || file[n - 3] !== 70 || file[n - 2] !== 67 || file[n - 1] !== 49) throw new Error('not an LFC-pack file');
    var flen = rd32(file, n - 16), fcrc = rd32(file, n - 12), major = rd16(file, n - 8);
    if (major > MAJOR) throw new Error('unsupported format major ' + major);
    if (flen > n - 16) throw new Error('footer length out of range');
    var f = file.subarray(n - 16 - flen, n - 16); if (crcJS(f, 0) !== fcrc) throw new Error('footer checksum mismatch');
    var body = f[0] === 1 ? zs.decompress(f.subarray(1)) : f.subarray(1), sec = {}, p = 0, id, fl, len;
    while (p < body.length) { id = rd16(body, p); fl = rd16(body, p + 2); len = rd32(body, p + 4);
      if (KNOWN[id]) sec[id] = body.subarray(p + 8, p + 8 + len); else if (fl & 1) throw new Error('required section ' + id + ' not supported by this reader');
      p += 8 + len; }
    if (sec[SEC_LABELS]) regLabels(sec[SEC_LABELS]);
    return { major: major, minor: rd16(file, n - 6), bodyEnd: n - 16 - flen, sec: sec };
  }
  // section 19: u32 hl, hl bytes of JSON { name: [offset, length, count] }, then the joined labels (0-separated, UTF-8) of every table; a table is read by the name its blocks carry (p.sh), from any file that holds it
  function regLabels(b) {
    var hl = rd32(b, 0), t = JSON.parse(tdr.decode(b.subarray(4, 4 + hl))), id, e, base = 4 + hl;
    for (id in t) { e = t[id]; if (!Array.isArray(e) || !(e[0] >= 0 && e[1] >= 0 && base + e[0] + e[1] <= b.length) || !(e[2] >= 1)) throw new Error('damaged file: label tables'); if (!SHREG[id]) SHREG[id] = { j: b.subarray(base + e[0], base + e[0] + e[1]), n: e[2], labs: null }; }
  }
  function labsOf(id) {
    var r = SHREG[id]; if (!r) throw new Error('damaged file: label table ' + id + ' is missing');
    if (!r.labs) { r.labs = r.n === 1 && !r.j.length ? [''] : tdr.decode(r.j).split('\0'); if (r.labs.length !== r.n) { r.labs = null; throw new Error('damaged file: label table count'); } }
    return r.labs;
  }
  function labBytesOf(id) {   // a shared table as { bytes, start, end }, made once and shared by every block that names it (read-only)
    var r = SHREG[id]; if (!r) throw new Error('damaged file: label table ' + id + ' is missing');
    if (!r.lb) { r.lb = cutNul(r.j, r.n); }
    return r.lb;
  }
  function parseLabels(b, into) {   // a section's tables merged into { name: { j, n } }
    var hl = rd32(b, 0), t = JSON.parse(tdr.decode(b.subarray(4, 4 + hl))), id, e, base = 4 + hl, c = 0;
    for (id in t) { e = t[id]; if (!into[id]) { into[id] = { j: b.slice(base + e[0], base + e[0] + e[1]), n: e[2] }; c++; } }
    return c;
  }
  function labelSection(w) {   // the footer section for a piece's (or stream's) tables: { name: joined } -> payload
    var ids = Object.keys(w), t = {}, off = 0, i, parts = [], hb;
    for (i = 0; i < ids.length; i++) { t[ids[i]] = [off, w[ids[i]].j.length, w[ids[i]].n]; off += w[ids[i]].j.length; parts.push(w[ids[i]].j); }
    hb = te.encode(JSON.stringify(t)); return { id: SEC_LABELS, flags: 1, payload: concat([u32le(hb.length), hb].concat(parts)) };
  }
  function jsonSec(b) { return b ? JSON.parse(tdr.decode(b)) : undefined; }
  // optional metadata (footer section 6, see PROPOSAL-metadata-section.md): opts.meta is a plain object the app wants to travel with the file; stored as { v: 1, ...meta }, under 64 KB, optional for readers
  function metaSecs(opts) {
    var m = opts && opts.meta; if (m === undefined || m === null) return [];
    if (typeof m !== 'object' || Array.isArray(m)) throw new TypeError('LfcPack: meta must be a plain object');
    var o = { v: 1 }, k; for (k in m) if (k !== 'v') setKey(o, k, m[k]);
    var p = te.encode(JSON.stringify(o)); if (p.length > 65536) throw new RangeError('LfcPack: meta is over 64 KB');
    return [{ id: SEC_META, flags: 0, payload: p }];
  }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ column summaries (footer section 20) and line-chart pyramids (section 21), both optional and advisory; SPEC.md 2.3a
  // 20: { v: 1, rows, cols: [{ key, type: 'num' | 'date' | 'text' | 'other', n, nulls, min, max, sorted, q, qExact, qn, qSample, hist, distinct, len, top, sample }], colsCut }, one entry per key over the whole file
  // 21: per number and date column, the min, max and count of every run of `bin` rows (see pyrPayload)
  // Number and date columns are summed inside the writer's own pass over each block (blockStats, on the helper that encodes the block when there is one), then merged here; a column the writer did not
  // read that way (a row or text save, a column with missing keys) gets the same passes on this thread over the whole column.
  var SEC_SUMMARY = 20, SEC_PYRAMID = 21, SUM_KEYS = 1000, SUM_HIST = 64, SUM_TOP = 16, SUM_DISTINCT_CAP = 64, SUM_TEXT_ROWS = 65536;   // text columns are counted over their first SUM_TEXT_ROWS rows only (`sample` says so)
  var SUM_DATE = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?Z?$/;
  // quantile grid (replaces hist unless quantiles: false): SUM_Q values at p = i / 256, linear between ranks. Exact when the column is ordered with no missing values, is whole numbers within SUM_CNT of each
  // other in every block (counted), or has at most SUM_QS values; otherwise read from SUM_QS values at fixed positions (`qSample` says how many). At most SUM_Q different values: those values and their counts (`qExact`, `qn`).
  var SUM_QE = 4096; function qeOk(d, tot) { return d <= SUM_Q || (d <= SUM_QE && d * 16 <= tot); }   // up to 257 values always (as before 0.26.6); more only while the values repeat 16 times on average, so the table stays a small part of the column   // since 0.26.6 a column with at most this many different values (and a sampled or counted grid) is written as its exact table: every value with its count (qExact)
  var SUM_Q = 257, SUM_QS = 65536, SUM_CNT = 4096, SUM_KEEP = 1025, PYR_BINS = 4096;   // 4,096 bins (since 0.16.0; 2,048 in 0.15.0): netflow-plot draws from bins while there are 2 or more per pixel, so charts up to 2,048 px wide
  function sposAt(j, N) { return Math.min(N - 1, Math.floor((j + (Math.imul(j ^ 0x9E3779B9, 0x85EBCA6B) >>> 0) / 4294967296) * N / SUM_QS)); }   // sample position j of SUM_QS over N > SUM_QS rows: one fixed place in each equal slice, rising with j
  function sumPos(n) { var p = new Int32Array(SUM_QS), j; for (j = 0; j < SUM_QS; j++) p[j] = sposAt(j, n); return p; }
  // since 0.24.0 the grid also has tail points (qt): the values at shares 2^(-j/2) and 1 - 2^(-j/2) for j = 13 .. 32 (from 1/91 to 1/65,536 from each end), where the 257 even steps are too coarse
  // (the last step is 1/256 of the values, so a 99.9th percentile read between it and the maximum was 80% to 300% off on skewed columns; with the tail points under 3%)
  // since 0.26.4 also 20 points at the shares people ask for most between the even steps (qx): 1 - p for p95, 96, 97, 97.5, 98, 98.5, 99, 99.25, 99.5, 99.75 and the same from the low end, so those
  // percentiles read straight from a point (on the real taxi fares p99 read 0.9% low between two tail points; the four inside 1/90.5 of an end are exact like the tail points)
  var SUM_QX = 10, QXS = [0.0025, 0.005, 0.0075, 0.01, 0.015, 0.02, 0.025, 0.03, 0.04, 0.05];
  var SUM_QT = 20, QP = (function () { var a = [], k, j; for (k = 0; k < SUM_Q; k++) a.push([k / (SUM_Q - 1), 0, k]); for (j = 0; j < SUM_QT; j++) { a.push([Math.pow(2, -(32 - j) / 2), 1, j]); a.push([1 - Math.pow(2, -(13 + j) / 2), 1, SUM_QT + j]); }
    for (j = 0; j < SUM_QX; j++) { a.push([QXS[j], 2, j]); a.push([1 - QXS[SUM_QX - 1 - j], 2, SUM_QX + j]); }
    a.sort(function (x, y) { return x[0] - y[0]; }); return a; })();   // every grid share, rising: [p, 0 even step | 1 tail, index]
  function qOf(get, m) {   // the grid from a value-at-rank function over m ranks (asked for in rising order): q (the 257 even steps) with q.qt (2 x SUM_QT tail values: the low tail rising, then the high tail rising)
    var q = new Array(SUM_Q), qt = new Array(2 * SUM_QT), qx = new Array(2 * SUM_QX), k, pos, lo, fr, v, e;
    for (k = 0; k < QP.length; k++) { e = QP[k]; pos = e[0] * (m - 1); lo = Math.floor(pos); fr = pos - lo; v = get(lo); v = fr > 0 && lo + 1 < m ? v + fr * (get(lo + 1) - v) : v; if (e[1] === 1) qt[e[2]] = v; else if (e[1]) qx[e[2]] = v; else q[e[2]] = v; }
    q.qt = qt; q.qx = qx; return q;
  }
  function qMap(q, f) { var o = q.map(f), i; if (q.qt) o.qt = q.qt.map(f); if (q.qx) o.qx = q.qx.map(f); if (q.qv) { o.qv = q.qv.slice(); for (i = 0; i < o.qv.length; i += 3) o.qv[i] = f(o.qv[i]); } return o; }
  // since 0.26.2, tied values (qv): a value that many rows share has no single rank, and reading counts linearly between grid points put it at one end of its run
  // (count above a shared price or fare 7 to 21% off on real columns). qv lists [value, values below it, values at or below it] for every value that holds 1/2,048
  // of the sample or more, estimated from the sample (exact where the tails were read from every value); countAbove / countBelow read those runs. Old readers ignore it.
  var SUM_TIE = 2048;
  function qTies(pts, wt, w1, m) {   // [value, weight below, weight at or below] for each run of 2 or more equal kept values holding m / SUM_TIE or more (weights in sample values; wt null: each kept value weighs w1)
    var o = [], i = 0, j, n = pts.length, run = 0, c, v, lim = m / SUM_TIE;
    while (i < n) { v = pts[i]; c = wt ? wt[i] : w1; j = i + 1; while (j < n && pts[j] === v) { c += wt ? wt[j] : w1; j++; }
      if (j - i >= 2 && c >= lim) o.push(v, run, run + c); run += c; i = j; }
    return o;
  }
  function qTiesTo(q, m, tot) { var t = q.qv, i; if (!t) return; for (i = 0; i < t.length; i += 3) { t[i + 1] = Math.round(t[i + 1] / m * tot); t[i + 2] = Math.round(t[i + 2] / m * tot); } }   // weights -> counts of the column's values
  function qSortedArr(s, m) { return qOf(function (r) { return s[r]; }, m); }
  function sumGridIdx(n) { var g = [], k, pos, lo; for (k = 0; k < QP.length; k++) { pos = QP[k][0] * (n - 1); lo = Math.floor(pos); g.push(lo, n - 1 - lo); if (lo + 1 < n) g.push(lo + 1, n - 2 - lo); } g.sort(function (x, y) { return x - y; }); return g.filter(function (x, i) { return x >= 0 && x < n && (i === 0 || x !== g[i - 1]); }); }   // the ranks the grid reads, and their mirror images (a falling column reads them from the end)   // the ranks the grid reads (rising)
  function qCounts(cnt, base, tot) {   // whole numbers counted over [base, base + cnt.length): exact distinct values, or the exact grid
    var d = 0, i, vals = [], ns = [], at, run;
    for (i = 0; i < cnt.length; i++) if (cnt[i]) { d++; if (d <= SUM_QE) { vals.push(base + i); ns.push(cnt[i]); } }
    if (qeOk(d, tot)) return { q: vals, qn: ns, exact: true };
    at = 0; run = 0;   // value at rank r: walk the counts forward (ranks are asked for in rising order)
    return { q: qOf(function (r) { while (run + cnt[at] <= r) { run += cnt[at]; at++; } return base + at; }, tot), exact: false };
  }
  function sumReq(n, Q, pyr) {   // what every block reports: { n rows in all, q (quantile grid wanted), G (grid ranks), bin (rows per pyramid bin, 0 for none) }
    var bins = pyr === false ? 0 : pyr && pyr.bins > 0 ? Math.floor(pyr.bins) : PYR_BINS, bin = bins ? Math.max(1, Math.ceil(n / bins)) : 0;
    if (bin && bin < 4) bin = 0;   // under 4 rows a bin the column itself is as quick to draw, and the bins would outweigh it
    return { n: n, q: !!Q, G: Q ? sumGridIdx(n) : null, bin: bin };
  }
  // one block's part (rows a0 .. a0 + c - 1 of the column): r holds the row values (NaN and +-Infinity are missing); one pass for the range, order and pyramid bins, then the few sampled values
  function blockStats(r, c, a0, R) {
    var dt = null, dtw = false, z, N = R.n, bin = R.bin, tl = null, i, x, s, e, lmn, lmx, lc, mn = Infinity, mx = -Infinity, asc = true, desc = true, prev = 0, first = NaN, last = NaN, have = false, nul = 0, t, j, p, G, sv = null, svn = 0, gv = null, cnt = null;
    var b0 = bin ? Math.floor(a0 / bin) : 0, nb = bin && c ? Math.floor((a0 + c - 1) / bin) - b0 + 1 : 1, bmn = null, bmx = null, bct = null;
    if (bin) { bmn = new Float64Array(nb); bmx = new Float64Array(nb); bct = new Uint32Array(nb); }
    var ct = R.q && N > SUM_QS ? blockCuts(r, c, a0, N) : null, pre = !!(ct && ct.pre);   // since 0.26.0 a long column's sample is read first (blockCuts)
    if (ct) sv = ct.sv;
    // since 0.26.3 the tail values are taken in the same pass as the range once the order is settled (one read of the block instead of two: 27% to 39% quicker on blocks not in cache in all three browsers); the stretch before that is scanned after
    var tc = ct && ct.cap && ct.tlo < ct.th ? ct : null, th = 0, tlo = 0, tcap = 0, TB = null, nh = 0, nl = 0, eh = 0, el = 0, tf = -1;
    if (tc) { th = tc.th; tlo = tc.tlo; tcap = tc.cap; if (!TAILBUF || TAILBUF.length < 2 * tcap) TAILBUF = new Float64Array(2 * tcap); TB = TAILBUF; }
    for (t = 0; t < nb; t++) {
      s = bin ? Math.max(0, (b0 + t) * bin - a0) : 0; e = bin ? Math.min(c, (b0 + t + 1) * bin - a0) : c; lmn = Infinity; lmx = -Infinity; lc = 0; i = s;
      if (asc || desc) for (; i < e && (asc || desc); i++) { x = r[i]; if (x - x !== 0) continue; lc++; if (x < lmn) lmn = x; if (x > lmx) lmx = x; if (have) { if (x < prev) asc = false; else if (x > prev) desc = false; } else { have = true; first = x; } prev = x; }
      if (i < e) {   // once the order is settled as neither: range and count alone. NaN fails both compares, so the range needs no test per value; an infinity (missing too) shows as the range's end and sends the stretch to the careful loop (since 0.26.3; 25% to 40% quicker in all three browsers)
        var m1 = Infinity, m2 = -Infinity, nn = 0, i0 = i;
        if (tf < 0) tf = i0;
        if (tc) for (; i < e; i++) { x = r[i]; if (x !== x) nn++; if (x < m1) m1 = x; if (x > m2) m2 = x; if (x >= th) { if (x === th) eh++; else { if (nh < tcap) TB[nh] = x; nh++; } } else if (x <= tlo) { if (x === tlo) el++; else { if (nl < tcap) TB[tcap + nl] = x; nl++; } } }
        else for (; i < e; i++) { x = r[i]; if (x !== x) nn++; if (x < m1) m1 = x; if (x > m2) m2 = x; }
        if (m1 === -Infinity || m2 === Infinity) { m1 = Infinity; m2 = -Infinity; nn = 0; for (i = i0; i < e; i++) { x = r[i]; if (x - x !== 0) { nn++; continue; } if (x < m1) m1 = x; if (x > m2) m2 = x; } }
        lc += e - i0 - nn; if (m1 < lmn) lmn = m1; if (m2 > lmx) lmx = m2;
      }
      if (lc) { if (lmn < mn) mn = lmn; if (lmx > mx) mx = lmx; }
      nul += e - s - lc;
      if (bin) { bmn[t] = lc ? lmn : NaN; bmx[t] = lc ? lmx : NaN; bct[t] = lc; }
    }
    for (i = c - 1; i >= 0; i--) { x = r[i]; if (x - x === 0) { last = x; break; } }
    if (R.q && have) {
      if (N <= SUM_QS) { sv = new Float64Array(c - nul); for (i = 0, j = 0; i < c; i++) { x = r[i]; if (x - x === 0) sv[j++] = x; } }
      if (mx - mn <= SUM_CNT && mn === Math.floor(mn)) { cnt = new Int32Array(mx - mn + 1); for (i = 0; i < c; i++) { x = r[i]; if (x - x !== 0) continue; if (x !== Math.floor(x)) { cnt = null; break; } cnt[x - mn]++; } }   // whole numbers close together: counted
      // the sample sorted (since 0.24.0 without the radix sort when it is already in order, rising or falling, or when the block's values were counted: a counting sort over that small range)
      if (asc) { /* in order */ } else if (desc) { if (!pre) sv.reverse(); } else if (pre) { /* sorted before the pass */ } else if (cnt) { var sc = new Int32Array(cnt.length), q2; for (i = 0; i < sv.length; i++) sc[sv[i] - mn]++; for (q2 = 0, i = 0; q2 < sc.length; q2++) for (t = sc[q2]; t > 0; t--) sv[i++] = mn + q2; } else sortF64(sv, mn, mx);
      svn = sv.length;
      if (N > SUM_QS && !cnt && !asc && !desc && pre) { var f1 = 0, f2 = 0, rl; for (z = 0, j = 0; z < svn; z += rl) { for (rl = 1; z + rl < svn && sv[z + rl] === sv[z]; rl++); j++; if (rl === 1) f1++; else if (rl === 2) f2++; } if (j + f1 * f1 / (2 * (f2 || 1)) <= SUM_QE * 0.75) dtw = sv[svn >> 9]; }   // few different values in the block by the sorted sample (Chao1: different values seen plus singletons^2 / (2 doubletons), at most 3/4 of SUM_QE): the encoder counts every value (numcolc in the number kernel, since 0.26.6)
      if (N > SUM_QS && svn > SUM_KEEP && c < N) { var kp = new Float64Array(SUM_KEEP), z; for (z = 0; z < SUM_KEEP; z++) kp[z] = sv[Math.floor((z + 0.5) * svn / SUM_KEEP)]; sv = kp; }   // a long block keeps SUM_KEEP order statistics of its sample, each the middle one of the svn / SUM_KEEP values it stands for (since 0.24.1; taking the sample's two ends too gave them the weight of a whole slice and read the tails high: p99 1.9% and the 99.9th 12% over on a skewed column, now 0.5% and 2.7%)
      G = R.G; gv = []; for (j = 0; j < G.length; j++) if (G[j] >= a0 && G[j] < a0 + c) gv.push(G[j], r[G[j] - a0]);
      if (ct && ct.cap && !asc && !desc && !cnt) {
        if (tc && tf >= 0) { for (i = 0; i < tf; i++) { x = r[i]; if (x >= th) { if (x === th) eh++; else { if (nh < tcap) TB[nh] = x; nh++; } } else if (x <= tlo) { if (x === tlo) el++; else { if (nl < tcap) TB[tcap + nl] = x; nl++; } } }
          tl = tailsFin(TB, tcap, th, tlo, nh, nl, eh, el); }
        else tl = blockTails(r, c, ct.th, ct.tlo, ct.cap);
      }   // (a counted block needs none: a column counted in every block has an exact grid)
    }
    return { dt: dt, dtw: dtw, a: a0, n: c, nulls: nul, have: have, mn: mn, mx: mx, asc: have && asc, desc: have && desc, first: first, last: last, sv: sv, svn: svn, gv: gv, cnt: cnt, b0: b0, bmn: bmn, bmx: bmx, bct: bct, tl: tl };
  }
  // since 0.26.0: every value in each end of the block, so the grid points in the outer 1/91 of the column (the tail points, and the last two even steps at each end) are read from all values, not the
  // sample (on skewed columns the sample put "count above" 10% to 70% off there). The cuts come from the block's own sorted sample, a little past 1/90.5 of the block, so a block a little heavier
  // in a tail still gives all it holds; one more pass (blockTails) takes every value at or past them into TAILBUF (high side from 0, low side from cap).
  var TAILBUF = null;
  // the block's sample (at the fixed positions sposAt gives), read before the pass; unless it is in order or looks counted (whole numbers within SUM_CNT), also sorted, with the tail cuts:
  // 15% past 1/90.5 of the block from each end, plus three standard errors of the sample. Kept apart from blockStats' pass (a pass with the cuts inside it ran slower in Firefox and WebKitGTK).
  function blockCuts(r, c, a0, N) {
    var j = Math.max(0, Math.floor(a0 * SUM_QS / N) - 1), t = 0, i, p, x, sv, sa = true, sd = true, lo = Infinity, hi = -Infinity, d;
    while (j < SUM_QS && sposAt(j, N) < a0) j++;
    sv = new Float64Array(Math.min(SUM_QS - j, Math.ceil(c * SUM_QS / N) + 2));   // positions rise by at least one slice each, so the block holds at most this many
    for (; j < SUM_QS && (p = sposAt(j, N)) < a0 + c; j++) { x = r[p - a0]; if (x - x === 0) sv[t++] = x; } sv = sv.subarray(0, t);
    for (i = 1; i < t && (sa || sd); i++) { if (sv[i] < sv[i - 1]) sa = false; else if (sv[i] > sv[i - 1]) sd = false; }
    if (!t || sa || sd) return { sv: sv, pre: false };
    for (i = 0; i < t; i++) { x = sv[i]; if (x !== Math.floor(x)) break; if (x < lo) lo = x; if (x > hi) hi = x; }
    if (i === t && hi - lo <= SUM_CNT) return { sv: sv, pre: false };   // whole numbers close together: the block will most likely be counted (exact without tails)
    sortF64(sv); d = Math.ceil((1.15 / 90.5 + 3 * Math.sqrt(t / 90.5) / t) * t) + 1;
    return d >= t ? { sv: sv, pre: true, th: -Infinity, tlo: Infinity, cap: c } : { sv: sv, pre: true, th: sv[t - 1 - d], tlo: sv[d], cap: Math.max(512, c >> 3) };
  }
  function blockTails(r, c, th, tlo, cap) {   // -> { th, hs, hv, tlo, ls, lv }: hv every value >= th (> th when hs), rising; lv every value <= tlo (< tlo when ls); a side whose cut value is shared by too many values takes the strict side of it
    var B, i, x, nh = 0, nl = 0, eh = 0, el = 0;
    if (tlo >= th) return blockTails0(r, c, th, tlo, cap);   // overlapping cuts (only on a tiny sample): the two-pass form
    if (!TAILBUF || TAILBUF.length < 2 * cap) TAILBUF = new Float64Array(2 * cap); B = TAILBUF;
    for (i = 0; i < c; i++) { x = r[i]; if (x >= th) { if (x === th) eh++; else { if (nh < cap) B[nh] = x; nh++; } } else if (x <= tlo) { if (x === tlo) el++; else { if (nl < cap) B[cap + nl] = x; nl++; } } }   // NaN fails both; values at a cut only counted (since 0.26.3: one pass, where a cut shared by many values, as a tip of 0, took a second)
    return tailsFin(B, cap, th, tlo, nh, nl, eh, el);
  }
  function tailsFin(B, cap, th, tlo, nh, nl, eh, el) {   // nh, nl values past the cuts in B (high from 0, low from cap), eh, el values at them: past the cut when they all fit, else the strict side
    var hs = false, ls = false;
    if (nh > cap || nl > cap) return null;
    if (nh + eh > cap) { if (th > -Infinity) hs = true; else return null; } else for (; eh > 0; eh--) B[nh++] = th;
    if (nl + el > cap) { if (tlo < Infinity) ls = true; else return null; } else for (; el > 0; el--) B[cap + nl++] = tlo;
    return { th: th, hs: hs, hv: tailVals(B.subarray(0, nh)), tlo: tlo, ls: ls, lv: tailVals(B.subarray(cap, cap + nl)) };
  }
  function blockTails0(r, c, th, tlo, cap) {
    var B, i, x, nh = 0, nl = 0, hs = false, ls = false;
    if (!TAILBUF || TAILBUF.length < 2 * cap) TAILBUF = new Float64Array(2 * cap); B = TAILBUF;
    for (i = 0; i < c; i++) { x = r[i]; if (x >= th) { if (nh < cap) B[nh] = x; nh++; } else if (x <= tlo) { if (nl < cap) B[cap + nl] = x; nl++; } }   // NaN fails both
    if (th > -Infinity && nh > cap) { hs = true; nh = 0; for (i = 0; i < c; i++) { x = r[i]; if (x > th) { if (nh === cap) return null; B[nh++] = x; } } }
    if (tlo < Infinity && nl > cap) { ls = true; nl = 0; for (i = 0; i < c; i++) { x = r[i]; if (x < tlo) { if (nl === cap) return null; B[cap + nl++] = x; } } }
    if (nh > cap || nl > cap) return null;
    return { th: th, hs: hs, hv: tailVals(B.subarray(0, nh)), tlo: tlo, ls: ls, lv: tailVals(B.subarray(cap, cap + nl)) };
  }
  function tailVals(a) { var o = new Float64Array(a.length), n = 0, i, x; for (i = 0; i < a.length; i++) { x = a[i]; if (x - x === 0) o[n++] = x; } return sortF64(n < o.length ? o.slice(0, n) : o); }   // finite values only (an infinity can pass a cut), rising
  // ascending sort of finite doubles in place (since 0.26.0): an LSD radix sort over the top 32 bits only (sign, exponent and 20 bits of the fraction: three 11-bit digits, digits every value shares
  // skipped), then one insertion pass puts values that share those bits right by the rest. 30% to 50% quicker than the full 64-bit sort below (and than sort()) from 1,500 values in all three browsers.
  // Columns whose values crowd few top words (dates in milliseconds share one per 17 minutes) take the full sort: when the top words span fewer than 4 per value, when 256 spread values show crowding,
  // or when the insertion pass moves too much.
  var KF = new Float64Array(1), KU = new Uint32Array(KF.buffer);
  function topKey(x) { KF[0] = x; var y = KU[1]; return y & 0x80000000 ? ~y >>> 0 : (y | 0x80000000) >>> 0; }   // the order-preserving key of x's top 32 bits (little-endian, as typed arrays are on every browser)
  function sortF64(a, lo, hi) {   // lo, hi: the smallest and largest value when the caller knows them
    var n = a.length, u, k, k2, v, v2, i, d, sh, cnt, y, t, pos, kk, mv = 0, x;
    if (n < 1500) { a.sort(); return a; }
    if (lo === undefined) { lo = Infinity; hi = -Infinity; for (i = 0; i < n; i++) { x = a[i]; if (x < lo) lo = x; if (x > hi) hi = x; } }
    if (sortWhole(a, n, lo, hi, 100) || sortWhole(a, n, lo, hi, 1)) return a;
    if (topKey(hi) - topKey(lo) < 4 * n || crowded(a, n)) return sortF64full(a);
    u = new Uint32Array(a.buffer, a.byteOffset, n * 2); k = new Uint32Array(n);
    for (i = 0; i < n; i++) { y = u[2 * i + 1]; k[i] = y & 0x80000000 ? ~y >>> 0 : (y | 0x80000000) >>> 0; }   // order-preserving keys
    k2 = new Uint32Array(n); v = new Float64Array(a); v2 = new Float64Array(n); cnt = new Int32Array(2048);
    for (d = 0; d < 3; d++) {
      sh = d * 11; cnt.fill(0);
      for (i = 0; i < n; i++) cnt[(k[i] >>> sh) & 2047]++;
      if (cnt[(k[0] >>> sh) & 2047] === n) continue;
      for (i = 0, pos = 0; i < 2048; i++) { t = cnt[i]; cnt[i] = pos; pos += t; }
      for (i = 0; i < n; i++) { t = cnt[(k[i] >>> sh) & 2047]++; k2[t] = k[i]; v2[t] = v[i]; }
      kk = k; k = k2; k2 = kk; kk = v; v = v2; v2 = kk;
    }
    for (i = 1; i < n; i++) { x = v[i]; if (x < v[i - 1]) { t = i; do { v[t] = v[t - 1]; t--; } while (t > 0 && v[t - 1] > x); v[t] = x; mv += i - t; if (mv > 2 * n) { a.set(v); return sortF64full(a); } } }
    a.set(v); return a;
  }
  // values that are all whole hundredths (or whole numbers) within 2^22 of them of each other, as prices, amounts and counts usually are: sorted as those whole numbers, two 11-bit passes, then
  // written back as m / sc, which is the same double the value was (checked for every value; the first that is not ends it). Since 0.26.0; about twice as quick as the top-word sort on such columns.
  var SWK = null, SWK2 = null;
  function sortWhole(a, n, lo, hi, sc) {
    var base = Math.round(lo * sc), span = Math.round(hi * sc) - base, k, k2, i, x, m, d, sh, cnt, t, pos, kk;
    if (!(span >= 0 && span < 4194304)) return false;
    if (!SWK || SWK.length < n) { SWK = new Int32Array(n); SWK2 = new Int32Array(n); } k = SWK; k2 = SWK2;
    for (i = 0; i < n; i++) { x = a[i]; m = Math.round(x * sc); if (m / sc !== x) return false; k[i] = m - base; }
    cnt = new Int32Array(2048);
    for (d = 0; d < 2; d++) {
      sh = d * 11; if (d && span < 2048) break; cnt.fill(0);
      for (i = 0; i < n; i++) cnt[(k[i] >> sh) & 2047]++;
      for (i = 0, pos = 0; i < 2048; i++) { t = cnt[i]; cnt[i] = pos; pos += t; }
      for (i = 0; i < n; i++) { t = cnt[(k[i] >> sh) & 2047]++; k2[t] = k[i]; }
      kk = k; k = k2; k2 = kk;
    }
    for (i = 0; i < n; i++) a[i] = (k[i] + base) / sc;
    return true;
  }
  var CRK = new Uint32Array(512), CRV = new Float64Array(512), CRU = new Uint8Array(512);
  function crowded(a, n) {   // 256 values spread over the array: do more than 4 share a top word with another value that is not equal to them (each such group costs the insertion pass its size squared)
    var st = Math.floor(n / 256), j, i, h, d = 0, y; CRU.fill(0);
    for (j = 0; j < 256; j++) { i = j * st; y = topKey(a[i]); h = Math.imul(y, 0x9E3779B1) >>> 23;
      while (CRU[h] && CRK[h] !== y) h = (h + 1) & 511;
      if (!CRU[h]) { CRU[h] = 1; CRK[h] = y; CRV[h] = a[i]; } else if (CRV[h] !== a[i] && ++d > 4) return true; }
    return false;
  }
  function sortF64full(a) {   // the same over all 64 bits (11-bit digits, digits every value shares are skipped)
    var n = a.length, u, lo, hi, l2, h2, i, d, sh, cnt = new Int32Array(2048), x, y, t, pos, w, srcLo, srcHi, dstLo, dstHi;
    if (n < 512) { a.sort(); return a; }
    u = new Uint32Array(a.buffer, a.byteOffset, n * 2); lo = new Uint32Array(n); hi = new Uint32Array(n); l2 = new Uint32Array(n); h2 = new Uint32Array(n);
    for (i = 0; i < n; i++) { x = u[2 * i]; y = u[2 * i + 1]; if (y & 0x80000000) { lo[i] = ~x >>> 0; hi[i] = ~y >>> 0; } else { lo[i] = x; hi[i] = (y | 0x80000000) >>> 0; } }   // order-preserving keys: negatives flipped, positives get the sign bit
    srcLo = lo; srcHi = hi; dstLo = l2; dstHi = h2;
    for (d = 0; d < 6; d++) {
      sh = d < 3 ? d * 11 : (d - 3) * 11; w = d < 3 ? srcLo : srcHi; cnt.fill(0);
      for (i = 0; i < n; i++) cnt[(w[i] >>> sh) & 2047]++;
      if (cnt[(w[0] >>> sh) & 2047] === n) continue;   // every value has this digit: nothing to move
      for (i = 0, pos = 0; i < 2048; i++) { t = cnt[i]; cnt[i] = pos; pos += t; }
      for (i = 0; i < n; i++) { t = cnt[(w[i] >>> sh) & 2047]++; dstLo[t] = srcLo[i]; dstHi[t] = srcHi[i]; }
      t = srcLo; srcLo = dstLo; dstLo = t; t = srcHi; srcHi = dstHi; dstHi = t;
    }
    for (i = 0; i < n; i++) { y = srcHi[i]; x = srcLo[i]; if (y & 0x80000000) { u[2 * i] = x; u[2 * i + 1] = (y & 0x7FFFFFFF) >>> 0; } else { u[2 * i] = ~x >>> 0; u[2 * i + 1] = ~y >>> 0; } }
    return a;
  }
  function sbMoves(sb) {   // a block's summary part's own buffers, moved (not copied) when a helper sends it back (since 0.26.0; the sample alone is 512 KB on a long block)
    var o = [], l, i, b; if (!sb) return o; l = [sb.sv, sb.cnt, sb.bmn, sb.bmx, sb.bct, sb.tl && sb.tl.hv, sb.tl && sb.tl.lv, sb.dt && sb.dt.v, sb.dt && sb.dt.n];
    for (i = 0; i < l.length; i++) { b = l[i] && l[i].buffer; if (b && !(TAILBUF && b === TAILBUF.buffer) && o.indexOf(b) < 0) o.push(b); }
    return o;
  }
  function capPut(cap, key, sb) { var c = cap.cols[key] || (cap.cols[key] = {}); c[sb.a] = sb; }
  // since 0.26.6: every value of a block counted in a small hash table (keys and counts), or null once it holds more than cap different values; -0 counts as 0
  var DTK = null, DTC = null;
  function dtTable() { var T = 1; while (T < 2 * SUM_QE) T <<= 1; if (!DTK || DTK.length !== T) { DTK = new Float64Array(T); DTC = new Int32Array(T); } DTC.fill(0); DTK.fill(NaN); }
  function dtOut(K, C) { var T = K.length, h, j, k, ov, oc; for (h = 0, j = 0; h < T; h++) { k = K[h]; if (k - k === 0) j++; } ov = new Float64Array(j); oc = new Int32Array(j); for (h = 0, j = 0; h < T; h++) { k = K[h]; if (k - k === 0) { ov[j] = k + 0; oc[j++] = C[h]; } } return { v: ov, n: oc }; }   // finite keys (an infinity got a key) with their counts
  function blockDistinct(r, c, cap) {   // empty slots hold NaN (no value equals it), so a hit costs one compare; NaN rows are skipped and infinities get keys, left out at the end
    var M, h, i, x, k, d = 0, K, C; dtTable(); K = DTK; C = DTC; M = K.length - 1;
    for (i = 0; i < c; i++) { x = r[i]; if (x !== x) continue; h = (Math.imul((x * 1048576) | 0, 0x9E3779B1) >>> 16) & M; k = K[h];
      while (k !== x) { if (k !== k) { if (++d > cap) return null; K[h] = x; break; } h = (h + 1) & M; k = K[h]; }
      C[h]++; }
    return dtOut(K, C);
  }
  function allTable(runs) {   // every value was read (each block kept its whole sample): the exact table from the blocks' sorted values, or null
    var i, n = 0, a, o, t; for (i = 0; i < runs.length; i++) { if (runs[i].sv.length !== runs[i].svn) return null; n += runs[i].svn; }
    if (runs.length === 1) t = sortedTable(runs[0].sv);
    else { a = new Float64Array(n); for (i = 0, o = 0; i < runs.length; i++) { a.set(runs[i].sv, o); o += runs[i].svn; } t = sortedTable(sortF64(a)); }
    return t && qeOk(t.q.length, n) ? t : null;
  }
  function dtMerge(bl, tot) {   // every block's table merged (in one typed hash table as the blocks count): { q: values rising, qn: counts } when every block with values has one and they hold few enough values in all, else null
    var T = 1, M, K, C, i, j, b, t, s = 0, d = 0, h, x, k, ord, q, qn; while (T < 2 * SUM_QE) T <<= 1; M = T - 1; K = new Float64Array(T).fill(NaN); C = new Float64Array(T);
    for (i = 0; i < bl.length; i++) { b = bl[i]; if (!b.have) continue; t = b.dt; if (!t) return null;
      for (j = 0; j < t.v.length; j++) { x = t.v[j]; h = (Math.imul((x * 1048576) | 0, 0x9E3779B1) >>> 16) & M; k = K[h];
        while (k !== x) { if (k !== k) { if (++d > SUM_QE) return null; K[h] = x; break; } h = (h + 1) & M; k = K[h]; }
        C[h] += t.n[j]; s += t.n[j]; } }
    if (s !== tot || !d || !qeOk(d, tot)) return null;
    ord = new Float64Array(d); for (h = 0, j = 0; h < T; h++) if (K[h] === K[h]) ord[j++] = K[h]; sortF64(ord);
    q = new Array(d); qn = new Array(d); for (j = 0; j < d; j++) { x = ord[j]; h = (Math.imul((x * 1048576) | 0, 0x9E3779B1) >>> 16) & M; while (K[h] !== x) h = (h + 1) & M; q[j] = x; qn[j] = C[h]; }
    return { q: q, qn: qn };
  }
  function sortedTable(a) { var q = [], qn = [], i, n = a.length; for (i = 0; i < n; i++) { if (i && a[i] === a[i - 1]) qn[qn.length - 1]++; else { if (q.length === SUM_QE) return null; q.push(a[i] + 0); qn.push(1); } } return q.length ? { q: q, qn: qn } : null; }   // the exact table of sorted values
  function qWeighted(parts, m) {   // the grid over m sampled values, from each block's sorted kept values (sv, each standing for svn / sv.length values): exact when every block kept all of its sample
    var runs = [], i, j, b, w, a, c, v, wv, x, y, z, k = 0, cum, tot = 0, pts, wt, t;
    if (parts.length === 1 && parts[0].sv.length === parts[0].svn) { t = qSortedArr(parts[0].sv, m); t.qv = qTies(parts[0].sv, null, 1, m); return t; }   // one block that kept its whole sample: the grid straight from it (since 0.26.0)
    for (i = 0; i < parts.length; i++) { b = parts[i]; wv = new Float64Array(b.sv.length).fill(b.svn / b.sv.length); runs.push([b.sv, wv]); }
    while (runs.length > 1) { t = []; for (i = 0; i + 1 < runs.length; i += 2) { a = runs[i]; c = runs[i + 1]; v = new Float64Array(a[0].length + c[0].length); w = new Float64Array(v.length); x = 0; y = 0; z = 0;   // pairwise merges of sorted runs
        while (x < a[0].length && y < c[0].length) { if (a[0][x] <= c[0][y]) { v[z] = a[0][x]; w[z++] = a[1][x++]; } else { v[z] = c[0][y]; w[z++] = c[1][y++]; } }
        while (x < a[0].length) { v[z] = a[0][x]; w[z++] = a[1][x++]; } while (y < c[0].length) { v[z] = c[0][y]; w[z++] = c[1][y++]; } t.push([v, w]); }
      if (i < runs.length) t.push(runs[i]); runs = t; }
    pts = runs[0][0]; wt = runs[0][1]; cum = new Float64Array(pts.length);
    for (i = 0; i < pts.length; i++) { cum[i] = tot + (wt[i] - 1) / 2; tot += wt[i]; }   // the (fractional) rank each kept value stands at (its own rank when it stands for one value)
    t = qOf(function (r) { while (k + 1 < pts.length && cum[k + 1] <= r) k++; if (k + 1 >= pts.length || r <= cum[k]) return pts[k]; var f = (r - cum[k]) / (cum[k + 1] - cum[k]); return pts[k] + f * (pts[k + 1] - pts[k]); }, m);
    t.qv = qTies(pts, wt, 0, tot); return t;
  }
  // the blocks' parts merged (null unless they cover rows 0 .. n - 1 exactly once); sc scales values (to epoch milliseconds for dates), fl takes whole milliseconds for min and max
  function sumMerge(cp, n, R, sc, fl) {
    if (!cp) return null;
    var ex, ks = Object.keys(cp), bl = [], i, j, b, at = 0, p = null, g = { nulls: 0, have: false, mn: Infinity, mx: -Infinity, asc: true, desc: true, first: NaN, last: NaN, q: null }, m = 0, runs = [], cntOk = true, gm, sm, tot;
    for (i = 0; i < ks.length; i++) bl.push(cp[ks[i]]);
    bl.sort(function (x, y) { return x.a - y.a; });
    for (i = 0; i < bl.length; i++) { b = bl[i]; if (b.a !== at || b.u !== bl[0].u) return null; at += b.n; g.nulls += b.nulls; if (!b.have) continue;
      if (!g.have) { g.have = true; g.first = b.first; }
      if (b.mn < g.mn) g.mn = b.mn; if (b.mx > g.mx) g.mx = b.mx; g.last = b.last;
      if (!b.asc || (p !== null && b.first < p)) g.asc = false; if (!b.desc || (p !== null && b.first > p)) g.desc = false; p = b.last;
      if (R.q) { runs.push(b); m += b.svn; if (!b.cnt) cntOk = false; } }
    if (at !== n) return null;
    var f = function (v) { return v * sc; }, fm = function (v) { return fl ? Math.floor(v * sc) : v * sc; };
    if (g.have) { g.min = fm(g.mn); g.max = fm(g.mx); g.firstS = f(g.first); g.lastS = f(g.last); }
    if (R.q && g.have) {
      tot = n - g.nulls;
      if (!g.nulls && (g.asc || g.desc)) { gm = new Map(); for (i = 0; i < bl.length; i++) for (j = 0; j < bl[i].gv.length; j += 2) gm.set(bl[i].gv[j], bl[i].gv[j + 1]);   // ordered: the grid values were kept at their exact ranks
        g.q = qOf(g.asc ? function (x) { return f(gm.get(x)); } : function (x) { return f(gm.get(n - 1 - x)); }, n); }
      else if (cntOk && g.mx - g.mn <= 65536) { var cnt = new Int32Array(g.mx - g.mn + 1), qc; for (i = 0; i < bl.length; i++) { b = bl[i]; if (b.cnt) for (j = 0; j < b.cnt.length; j++) cnt[b.mn - g.mn + j] += b.cnt[j]; }
        qc = qCounts(cnt, g.mn, tot); g.q = sc === 1 ? qc.q : qMap(qc.q, f); if (qc.exact) { g.qExact = true; g.qn = qc.qn; } }
      else if ((ex = m === tot ? allTable(runs) : dtMerge(bl, tot))) { g.q = sc === 1 ? ex.q : ex.q.map(f); g.qExact = true; g.qn = ex.qn; }   // few different values: the exact table (since 0.26.6)
      else { g.q = qWeighted(runs, m); qTiesTo(g.q, m, tot); if (n > SUM_QS) { g.qSample = m; tailExact(g.q, bl, tot); } if (sc !== 1) g.q = qMap(g.q, f); }
    }
    if (R.bin) {   // pyramid bins of the whole column
      var nb = Math.ceil(n / R.bin), pmn = new Float64Array(nb).fill(NaN), pmx = new Float64Array(nb).fill(NaN), pct = new Uint32Array(nb), t, gb, v;
      for (i = 0; i < bl.length; i++) { b = bl[i]; if (!b.bct) continue; for (t = 0; t < b.bct.length; t++) { if (!b.bct[t]) continue; gb = b.b0 + t; v = b.bmn[t] * sc; if (!(pmn[gb] <= v)) pmn[gb] = v; v = b.bmx[t] * sc; if (!(pmx[gb] >= v)) pmx[gb] = v; pct[gb] += b.bct[t]; } }
      g.pyr = { n: n, bin: R.bin, min: pmn, max: pmx, count: pct, first: g.have ? f(g.first) : NaN, last: g.have ? f(g.last) : NaN };
    }
    return g;
  }
  // the grid points whose ranks lie inside what every block gave from its ends (blockTails), read again from those values: a value at k from the top is exact while it is at or past every block's cut
  function tailExact(q, bl, tot) {
    var hs = [], ls = [], th = -Infinity, ths = -Infinity, tlo = Infinity, tlos = Infinity, i, b, t, k, e, pos, lo, fr, v, w, need = [], hr = [], lr = [], hv, lv, hn = 0, ln = 0;
    for (i = 0; i < bl.length; i++) { b = bl[i]; if (!b.have) continue; t = b.tl; if (!t) return; hs.push(t.hv); ls.push(t.lv); hn += t.hv.length; ln += t.lv.length;
      if (t.hs) { if (t.th > ths) ths = t.th; } else if (t.th > th) th = t.th; if (t.ls) { if (t.tlo < tlos) tlos = t.tlo; } else if (t.tlo < tlo) tlo = t.tlo; }
    for (k = 0; k < QP.length; k++) { pos = QP[k][0] * (tot - 1); lo = Math.floor(pos); need.push(lo); if (pos > lo && lo + 1 < tot) need.push(lo + 1); }   // the ranks the grid reads
    hn = heldPast(hs, th, ths, 1); ln = heldPast(ls, tlo, tlos, -1);   // only values past every block's cut count (all of the column's values there are held)
    for (k = 0; k < need.length; k++) { t = tot - 1 - need[k]; if (t < hn) hr.push(t); else if (need[k] < ln) lr.push(need[k]); }
    hv = walkRanks(hs, hr, -1); lv = walkRanks(ls, lr, 1);
    function at(r) { var t = tot - 1 - r, x; if (t < hn) { x = hv.get(t); if (x !== undefined) return x; } if (r < ln) { x = lv.get(r); if (x !== undefined) return x; } return NaN; }   // the value at rank r of the column, or NaN when it is not held
    var tq = q.qv, tv;   // tied values out where every value was kept: their counts exact (values above them all held, or values below them all held)
    if (tq) for (k = 0; k < tq.length; k += 3) { tv = tq[k];
      if (tv >= th && tv >= ths) { tq[k + 2] = tot - cntPast(hs, tv, 1, false); if (tv > ths) tq[k + 1] = tot - cntPast(hs, tv, 1, true); }
      else if (tv <= tlo && tv <= tlos) { tq[k + 1] = cntPast(ls, tv, -1, false); if (tv < tlos) tq[k + 2] = cntPast(ls, tv, -1, true); } }
    for (k = 0; k < QP.length; k++) { e = QP[k]; pos = e[0] * (tot - 1); lo = Math.floor(pos); fr = pos - lo;
      v = at(lo); if (v !== v) continue; if (fr > 0 && lo + 1 < tot) { w = at(lo + 1); if (w !== w) continue; v = v + fr * (w - v); }
      if (e[1] === 1) q.qt[e[2]] = v; else if (e[1]) { if (q.qx) q.qx[e[2]] = v; } else q[e[2]] = v; }
  }
  function cntPast(runs, v, dir, eq) {   // how many values of the rising runs are > v (dir 1; >= v with eq) or < v (dir -1; <= v with eq)
    var n = 0, i, a, lo, hi, md, x;
    for (i = 0; i < runs.length; i++) { a = runs[i]; lo = 0; hi = a.length;
      if (dir > 0) { while (lo < hi) { md = (lo + hi) >> 1; x = a[md]; if (eq ? x >= v : x > v) hi = md; else lo = md + 1; } n += a.length - lo; }
      else { while (lo < hi) { md = (lo + hi) >> 1; x = a[md]; if (eq ? x <= v : x < v) lo = md + 1; else hi = md; } n += lo; } }
    return n;
  }
  function heldPast(runs, t, ts, dir) {   // how many values of the rising runs are >= t and > ts (dir 1), or <= t and < ts (dir -1): binary searches
    var n = 0, i, a, lo, hi, md, x;
    for (i = 0; i < runs.length; i++) { a = runs[i]; lo = 0; hi = a.length;
      if (dir > 0) { while (lo < hi) { md = (lo + hi) >> 1; x = a[md]; if (x >= t && x > ts) hi = md; else lo = md + 1; } n += a.length - lo; }
      else { while (lo < hi) { md = (lo + hi) >> 1; x = a[md]; if (x <= t && x < ts) lo = md + 1; else hi = md; } n += lo; } }
    return n;
  }
  function walkRanks(runs, ranks, dir) {   // rising runs, walked together from the low end (dir 1) or the high end (dir -1) without merging them: Map of rank (counted from that end) -> value, for the ranks asked
    var m = new Map(), R = runs.length, p = new Int32Array(R), h = new Float64Array(R), i, j = 0, c, best, bv, top, run, sg = dir > 0 ? 1 : -1, end = dir > 0 ? Infinity : -Infinity;
    if (!ranks.length) return m;
    ranks.sort(function (x, y) { return x - y; }); top = ranks[ranks.length - 1];
    for (i = 0; i < R; i++) { p[i] = dir > 0 ? 0 : runs[i].length - 1; h[i] = runs[i].length ? sg * runs[i][p[i]] : Infinity; }   // heads, negated for the high end so the walk always takes the smallest
    for (c = 0; c <= top; c++) {
      best = 0; bv = h[0]; for (i = 1; i < R; i++) if (h[i] < bv) { bv = h[i]; best = i; }
      if (bv === Infinity) break;
      run = runs[best]; p[best] += dir; h[best] = p[best] >= 0 && p[best] < run.length ? sg * run[p[best]] : Infinity;
      while (j < ranks.length && ranks[j] === c) { m.set(c, sg * bv); j++; }
    }
    return m;
  }
  function sumWhole(r, n, R, sc, fl) { return sumMerge({ 0: blockStats(r, n, 0, R) }, n, R, sc, fl); }   // the same, with the whole column as one block (on this thread)
  function rowsF64(a, n) {   // a plain array of numbers, null and undefined -> Float64Array with NaN for the missing values; null when it holds anything else
    var r = new Float64Array(n), i, x; for (i = 0; i < n; i++) { x = a[i]; if (typeof x === 'number') r[i] = x; else if (x === null || x === undefined) r[i] = NaN; else return null; } return r;
  }
  function putMerged(c, g, type) {   // a merged result into the summary entry; the pyramid rides along (taken off before the entry is written)
    c.type = type; c.nulls = g.nulls; c.min = g.have ? g.min : null; c.max = g.have ? g.max : null; c.sorted = g.have ? (g.asc ? 'asc' : g.desc ? 'desc' : null) : null;
    if (g.q) { c.q = g.q; if (g.q.qt && !g.qExact) c.qt = g.q.qt; if (g.q.qx && !g.qExact) c.qx = g.q.qx; if (g.q.qv && g.q.qv.length && !g.qExact) c.qv = g.q.qv; if (g.qExact) { c.qExact = true; c.qn = g.qn; } if (g.qSample) c.qSample = g.qSample; }
    if (g.pyr) c._pyr = g.pyr;
    return c;
  }
  // the 64-bucket hist path (quantiles: false), one copy of the pass per kind of array (integer typed arrays, float typed arrays, plain arrays) so each stays monomorphic
  function makeSumNums(kind) {   // kind 0: integer typed array (no missing values), 1: float typed array, 2: plain array (numbers, null, undefined)
    return function (a, n) {   // -> { nulls, min, max, asc, desc, hist }, or null when a plain array holds something that is not a number, null or undefined
      var mn = Infinity, mx = -Infinity, nul = 0, asc = true, desc = true, prev = 0, have = false, i, x, hist = null, w, b;
      if (kind === 0) {
        if (n > 0) { mn = mx = prev = a[0]; have = true; }
        for (i = 1; i < n && (asc || desc); i++) { x = a[i]; if (x < prev) asc = false; else if (x > prev) desc = false; if (x < mn) mn = x; else if (x > mx) mx = x; prev = x; }
        for (; i < n; i++) { x = a[i]; if (x < mn) mn = x; else if (x > mx) mx = x; }
      } else {
        for (i = 0; i < n && (asc || desc); i++) {
          x = a[i];
          if (kind === 2 && typeof x !== 'number') { if (x === null || x === undefined) { nul++; continue; } return null; }
          if (!(x - x === 0)) { nul++; continue; }   // NaN and +-Infinity count as missing: JSON cannot hold them
          if (!have) { mn = mx = prev = x; have = true; continue; }
          if (x < prev) asc = false; else if (x > prev) desc = false; if (x < mn) mn = x; else if (x > mx) mx = x; prev = x;
        }
        for (; i < n; i++) {
          x = a[i];
          if (kind === 2 && typeof x !== 'number') { if (x === null || x === undefined) { nul++; continue; } return null; }
          if (!(x - x === 0)) { nul++; continue; }
          if (x < mn) mn = x; else if (x > mx) mx = x;
        }
      }
      if (have && mx > mn) {
        hist = new Array(SUM_HIST); for (b = 0; b < SUM_HIST; b++) hist[b] = 0;
        w = SUM_HIST / (mx - mn);
        if (kind === 0) for (i = 0; i < n; i++) { b = ((a[i] - mn) * w) | 0; hist[b >= SUM_HIST ? SUM_HIST - 1 : b]++; }
        else for (i = 0; i < n; i++) { x = a[i]; if (typeof x === 'number' && x - x === 0) { b = ((x - mn) * w) | 0; hist[b >= SUM_HIST ? SUM_HIST - 1 : b]++; } }
      }
      return { nulls: nul, min: have ? mn : null, max: have ? mx : null, asc: have && asc, desc: have && desc, hist: hist };
    };
  }
  var sumI = makeSumNums(0), sumF = makeSumNums(1), sumP = makeSumNums(2);
  function sumNums(a, n, plain) { return plain ? sumP(a, n) : (a instanceof Float64Array || a instanceof Float32Array) ? sumF(a, n) : sumI(a, n); }
  function sumSorted(r) { return r.asc ? 'asc' : r.desc ? 'desc' : null; }
  function sumPut(c, r, k) { c.nulls = r.nulls; c.min = r.min === null ? null : r.min * k; c.max = r.max === null ? null : r.max * k; c.sorted = sumSorted(r); if (r.hist) c.hist = r.hist; }
  function sumDateMs(s) { var t = Date.parse((s.charCodeAt(10) === 32 ? s.slice(0, 10) + 'T' + s.slice(11) : s) + (s.charCodeAt(s.length - 1) === 90 ? '' : 'Z')); return t === t ? t : null; }   // read as UTC, as the date columns are
  function sumDateQ(c, a, n, nl, sa, sd) {   // the grid of a date column read from its strings (when the writer left no date numbers): ordered columns at exact ranks, others from up to SUM_QS / 4 parsed values
    var P, sm, j, m, x, t, step;
    if (!nl && (sa || sd)) { c.q = qOf(sa ? function (r) { return sumDateMs(a[r]); } : function (r) { return sumDateMs(a[n - 1 - r]); }, n); for (j = 0; j < c.q.length; j++) if (c.q[j] === null) { delete c.q; return; } for (j = 0; j < c.q.qt.length; j++) if (c.q.qt[j] === null) { delete c.q; return; } for (j = 0; j < c.q.qx.length; j++) if (c.q.qx[j] === null) { delete c.q; return; } c.qt = c.q.qt; c.qx = c.q.qx; return; }
    if (n <= SUM_QS / 4) { P = null; m = n; } else { P = sumPos(n); m = SUM_QS / 4; }
    sm = new Float64Array(m); step = P ? 4 : 1;
    for (j = 0, x = 0; j < m; j++) { t = a[P ? P[j * step] : j]; if (typeof t === 'string' && (t = sumDateMs(t)) !== null) sm[x++] = t; }
    if (!x) return; sm = sm.subarray(0, x); sm.sort(); c.q = qSortedArr(sm, x); c.qt = c.q.qt; if (c.q.qx) c.qx = c.q.qx; if (P) c.qSample = x;
  }
  function sumMergeU(cp, n, R) { var k0 = Object.keys(cp)[0], u = k0 !== undefined && cp[k0].u; return sumMerge(cp, n, R, u ? 0.001 : 1, !!u); }   // date numbers the writer left: microseconds for six-digit forms
  function sumColumn(key, a, n, cp, R) {   // R: the request (sumReq), or a boolean (quantile grid or not, no pyramid) for tests; cp: the blocks' parts the writer left for this key, if any
    if (typeof R !== 'object' || R === null) R = sumReq(n, R !== false, false);
    var c = { key: key, type: 'other', n: n }, Q = R.q, r, g, i, v, k, mn, mx, nul, map, cnt, lab, top, ent, dc;
    if (isTsCol(a)) {   // timestamp column: values since 1970 in a.unit; min and max are given in epoch milliseconds
      k = a.unit === 's' ? 1000 : a.unit === 'ms' ? 1 : 0.001;
      if (!Q) { r = sumNums(a.values, n, false); c.type = 'date'; sumPut(c, r, k); return c; }
      g = cp && sumMergeU(cp, n, R) || sumWhole(a.values, n, R, k, a.unit === 'us');   // the writer's date numbers (ms or us), else the column's own
      return putMerged(c, g, 'date');
    }
    if (isDictCol(a)) {   // labels and one code per row: exact distinct count and counts per label
      lab = a.labels; cnt = new Int32Array(lab.start.length); for (i = 0; i < n; i++) cnt[a.ids[i]]++;
      ent = []; for (i = 0; i < cnt.length; i++) if (cnt[i]) ent.push([i, cnt[i]]);
      c.type = 'text'; c.nulls = 0; c.distinct = ent.length;
      mn = Infinity; mx = 0; for (i = 0; i < ent.length; i++) { v = lab.end[ent[i][0]] - lab.start[ent[i][0]]; if (v < mn) mn = v; if (v > mx) mx = v; }
      c.len = ent.length ? [mn, mx] : [0, 0];
      if (ent.length <= SUM_DISTINCT_CAP) { ent.sort(function (p, q) { return q[1] - p[1] || p[0] - q[0]; }); c.top = ent.slice(0, SUM_TOP).map(function (e) { return [tdr.decode(lab.bytes.subarray(lab.start[e[0]], lab.end[e[0]])), e[1]]; }); }
      return c;
    }
    if (isByteCol(a)) {   // text held as bytes: length range in bytes; a column the writer stored as dates (every block left date numbers) is summed as dates (since 0.16.0)
      if (cp) { var kb = Object.keys(cp), du = kb.length > 0; for (i = 0; i < kb.length; i++) if (cp[kb[i]].u === undefined) du = false; if (du && (g = sumMergeU(cp, n, R)) && !g.nulls) return putMerged(c, g, 'date'); }
      if (n >= 1) { var bf = dateForm(a.end[0] - a.start[0], a.bytes[a.start[0] + 10]), bw = bf < 0 ? -1 : dateW(bf), bd = null, bt;   // date text the writer kept as text (few distinct values): parsed here
        if (bw > 0) { bd = new Float64Array(n); for (i = 0; i < n; i++) { if (a.end[i] - a.start[i] !== bw || !((bt = dateAt(a.bytes, a.start[i], bf)) >= 0)) { bd = null; break; } bd[i] = bt; } }
        if (bd) return putMerged(c, sumWhole(bd, n, R, bf & 4 ? 0.001 : 1, !!(bf & 4)), 'date'); }
      mn = Infinity; mx = 0; for (i = 0; i < n; i++) { v = a.end[i] - a.start[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      c.type = 'text'; c.nulls = 0; c.len = n ? [mn, mx] : [0, 0]; c.distinct = null;
      return c;
    }
    if (ArrayBuffer.isView(a)) {   // number typed array
      if (!Q) { r = sumNums(a, n, false); c.type = 'num'; sumPut(c, r, 1); return c; }
      g = cp && sumMerge(cp, n, R, 1, false) || sumWhole(a, n, R, 1, false);
      return putMerged(c, g, 'num');
    }
    if (!Array.isArray(a)) return c;
    for (i = 0; i < n && (a[i] === null || a[i] === undefined); i++);   // the first value that is there decides the kind
    if (i === n) { c.type = 'other'; c.nulls = n; return c; }
    if (typeof a[i] === 'number') {
      if (!Q) { r = sumNums(a, n, true); if (r) { c.type = 'num'; sumPut(c, r, 1); } return c; }
      g = cp && sumMerge(cp, n, R, 1, false); if (!g) { r = rowsF64(a, n); if (!r) return c; g = sumWhole(r, n, R, 1, false); }
      return putMerged(c, g, 'num');
    }
    if (typeof a[i] !== 'string') return c;
    // strings: date-like columns give their range (compared as text, which orders canonical dates), the others a length range, and the distinct count and top labels while there are few
    v = a[i]; k = SUM_DATE.test(v) && v.length >= 19 && SUM_DATE.test(a[n >> 1] || '') && SUM_DATE.test(a[n - 1] || '');
    if (k && cp && (g = sumMergeU(cp, n, R)) && !g.nulls) return putMerged(c, g, 'date');   // the writer already read every value as a date
    if (k) {   // date-like strings: an ordered column is settled by one pass of single compares (first and last are the range); otherwise a second pass finds min, max and whether it is descending
      var pv = null, nl = 0, sa = true, sd = true; mn = mx = null;
      for (i = 0; i < n; i++) { x = a[i]; if (typeof x !== 'string') { if (x === null || x === undefined) { nl++; continue; } return c; } if (pv !== null && x < pv) { sa = false; break; } if (mn === null) mn = x; pv = x; }
      if (sa) mx = pv;
      else { mn = mx = null; pv = null; nl = 0; sd = true;
        for (i = 0; i < n; i++) { x = a[i]; if (typeof x !== 'string') { if (x === null || x === undefined) { nl++; continue; } return c; } if (mn === null) { mn = mx = x; } else { if (x < mn) mn = x; else if (x > mx) mx = x; if (sd && x > pv) sd = false; } pv = x; } }
      var tmn = mn === null ? null : sumDateMs(mn), tmx = mx === null ? null : sumDateMs(mx);
      if (tmn !== null && tmx !== null) { c.type = 'date'; c.nulls = nl; c.min = tmn; c.max = tmx; c.sorted = sa ? 'asc' : sd ? 'desc' : null; if (Q) sumDateQ(c, a, n, nl, sa, sd); return c; }   // (no pyramid on this path)
    }
    nul = 0; mn = null; mx = null; map = k ? null : new Map(); var sl = [], sc = new Int32Array(SUM_DISTINCT_CAP), lo = Infinity, hi = 0, ok = true, x, pv = null, sa = true, sd = true, ns = k || n <= SUM_TEXT_ROWS ? n : SUM_TEXT_ROWS;
    for (i = 0; i < ns; i++) {
      x = a[i];
      if (typeof x !== 'string') { if (x === null || x === undefined) { nul++; continue; } ok = false; break; }
      if (k) { if (mn === null || x < mn) mn = x; if (mx === null || x > mx) mx = x; if (pv !== null) { if (x < pv) sa = false; if (x > pv) sd = false; } pv = x; continue; }
      if (x.length < lo) lo = x.length; if (x.length > hi) hi = x.length;
      if (map) { dc = map.get(x); if (dc === undefined) { if (map.size >= SUM_DISTINCT_CAP) map = null; else { map.set(x, sl.length); sl.push(x); sc[sl.length - 1] = 1; } } else sc[dc]++; }   // 0.26.16: one Map lookup per repeated value (the count lives in sc), was a get and a set
    }
    if (!ok) return c;
    c.nulls = nul;
    if (k) { var tmn = mn === null ? null : sumDateMs(mn), tmx = mx === null ? null : sumDateMs(mx); if (tmn !== null && tmx !== null) { c.type = 'date'; c.min = tmn; c.max = tmx; c.sorted = sa ? 'asc' : sd ? 'desc' : null; return c; } }
    c.type = 'text'; c.len = ns > nul ? [lo, hi] : [0, 0]; c.distinct = map ? map.size : null; if (ns < n) c.sample = ns;   // len, distinct and top then describe the first `sample` rows
    if (map) { ent = sl.map(function (l, j) { return [l, sc[j]]; }); ent.sort(function (p, q) { return q[1] - p[1]; }); c.top = ent.slice(0, SUM_TOP); }
    return c;
  }
  // the summary as one job per column, so a parallel save runs them on this thread when it would wait anyway (since 0.15.0): next(early) runs one column and says whether one ran; done() -> Promise of
  // { sum: section 20 payload or null, pyr: section 21 payload or null }; cap is where the writer leaves each block's part (SUMCAP)
  function sumJobs(obj, n, opts) {
    opts = opts || {};
    var so = opts._sort || null, keys = Object.keys(obj).filter(function (k) { return !(so && so.keep && k === SORT_ROW) && !(so && so.hide && so.hide.indexOf(k) >= 0); }), cut = keys.length > SUM_KEYS, m = cut ? SUM_KEYS : keys.length, cols = new Array(m), bad = false, R = sumReq(n, opts.quantiles !== false, opts.pyramids), cap = { cols: {}, R: R }, st = new Uint8Array(m);
    function one(k) { st[k] = 1; try { cols[k] = sumColumn(keys[k], obj[keys[k]], n, cap.cols[keys[k]], R); } catch (e) { bad = true; } }
    function next(early) {   // early (blocks still being written): only columns that are not plain arrays or typed numbers, since those wait for the parts every block leaves
      for (var k = 0; k < m; k++) if (!st[k] && !(early && waits(obj[keys[k]]))) { one(k); return true; }
      return false; }
    function waits(a) {   // typed numbers, timestamps and plain arrays wait for the blocks' parts, except a plain array of text that is not date-like (no block leaves a part for it; since 0.26.0 it runs early)
      if (ArrayBuffer.isView(a) || isTsCol(a)) return true; if (!Array.isArray(a)) return false;
      for (var i = 0; i < a.length && (a[i] === null || a[i] === undefined); i++);
      return !(i < a.length && typeof a[i] === 'string' && !SUM_DATE.test(a[i]));
    }
    function result() {
      if (bad) return { sum: null, pyr: null };
      var py = [], k, o; for (k = 0; k < m; k++) if (cols[k]._pyr) { py.push([keys[k], cols[k]._pyr]); delete cols[k]._pyr; }
      o = { v: 1, rows: n }; if (so) { if (so.key === null) o.scrambled = { seed: so.scr }; else o.sortedBy = so.key; if (so.hide) o.hidden = so.hide; if (so.keep) o.rowIndex = SORT_ROW; if (so.key !== null) for (k = 0; k < m; k++) if (keys[k] === so.key) cols[k].sorted = so.desc ? 'desc' : 'asc'; }   // since 0.16.0: the sortBy column, and the column keepOrder added (not summed itself)
      o.cols = cols; if (cut) { o.colsCut = true; if (so && (so.keep || so.hide)) o.keys = keys; }
      return { sum: te.encode(JSON.stringify(o)), pyr: py.length ? pyrPayload(py, n, R.bin) : null };
    }
    return { cap: cap, next: next, done: function () { while (next(false)); return Promise.resolve(result()); }, payload: function () { while (next(false)); return result(); } };
  }
  function columnSummary(obj, n, opts) { return sumJobs(obj, n, opts).payload().sum; }   // the section 20 payload for the column table obj ({ key: column }) of n rows
  // section 21: u32 header length, the JSON header { v: 1, n, bin, bins, cols: [[key, first, last]] } padded to 8 bytes, then per column min (Float64 x bins), max (Float64 x bins), count (Uint32 x bins, padded to 8)
  function pyrPayload(py, n, bin) {
    var bins = Math.ceil(n / bin), hd = te.encode(JSON.stringify({ v: 1, n: n, bin: bin, bins: bins, cols: py.map(function (x) { return [x[0], x[1].first === x[1].first ? x[1].first : null, x[1].last === x[1].last ? x[1].last : null]; }) })),
      h0 = (4 + hd.length + 7) & ~7, cb = (bins * 4 + 7) & ~7, per = bins * 16 + cb, out = new Uint8Array(h0 + per * py.length), i, o;
    out.set(u32le(hd.length), 0); out.set(hd, 4);
    for (i = 0; i < py.length; i++) { o = h0 + per * i; out.set(new Uint8Array(py[i][1].min.buffer, 0, bins * 8), o); out.set(new Uint8Array(py[i][1].max.buffer, 0, bins * 8), o + bins * 8); out.set(new Uint8Array(py[i][1].count.buffer, 0, bins * 4), o + bins * 16); }
    return out;
  }
  function pyramids(bytes, key, opts) {   // { key: { n, bin, min, max, count, first, last } } from footer section 21, one entry with key, or null; nothing is decoded
    if (key !== null && typeof key === 'object') { opts = key; key = undefined; }
    var p = pyrRead(readFooter(S.zdec, bytes).sec[SEC_PYRAMID], key), k;
    if (!p || !(opts && opts.full)) return p;
    if (key !== undefined) { pyrFull(bytes, key, p); return p; }
    for (k in p) pyrFull(bytes, k, p[k]);
    return p;
  }
  // { full: true } (since 0.16.0): each entry also gets full(), which reads that one column the first time it is called and returns all its values as a Float64Array (NaN for a missing value,
  // dates in epoch milliseconds, as the bins are), so a chart that is wider than the bins can draw every point without the app wiring up the read (netflow-plot calls it only then)
  function pyrFull(bytes, k, p) {
    var got = null;
    p.full = function () {
      if (got) return got;
      var bl = unpackColumns(bytes, { keys: [k], nulls: 'NaN', dates: 'numbers' }), n = 0, i, j, c, sc, o = 0;
      for (i = 0; i < bl.length; i++) n += bl[i].n;
      got = new Float64Array(n);
      for (i = 0; i < bl.length; i++) { c = bl[i].cols[k]; sc = bl[i].dates && bl[i].dates[k] && bl[i].dates[k].unit === 'us' ? 0.001 : 1;
        if (!c) { got.fill(NaN, o, o + bl[i].n); o += bl[i].n; continue; }
        for (j = 0; j < bl[i].n; j++) { var v = c[j]; got[o + j] = typeof v === 'number' ? v * sc : NaN; } o += bl[i].n; }
      return got;
    };
  }
  function pyrRead(s, key) {   // typed arrays over one aligned copy of the section
    var hl, hd, buf, bins, h0, cb, per, out = {}, i, o, c;
    if (!s) return null;
    buf = new Uint8Array(s.length); buf.set(s); buf = buf.buffer; hl = rd32(s, 0); hd = JSON.parse(tdr.decode(s.subarray(4, 4 + hl))); bins = hd.bins; h0 = (4 + hl + 7) & ~7; cb = (bins * 4 + 7) & ~7; per = bins * 16 + cb;
    for (i = 0; i < hd.cols.length; i++) { c = hd.cols[i]; o = h0 + per * i;
      out[c[0]] = { n: hd.n, bin: hd.bin, min: new Float64Array(buf, o, bins), max: new Float64Array(buf, o + bins * 8, bins), count: new Uint32Array(buf, o + bins * 16, bins), first: c[1] === null ? NaN : c[1], last: c[2] === null ? NaN : c[2] }; }
    return key === undefined ? out : out[key] || null;
  }
  function addSection(file, id, payload) { return addSections(file, [[id, payload]]); }
  function addSections(file, list) {   // the same file with more optional footer sections ([[id, payload]]; no other byte of the blocks changes); an id the file already has is left as it is
    var n = file.length, flen = rd32(file, n - 16), f = file.subarray(n - 16 - flen, n - 16), body = f[0] === 1 ? S.zfull.decompress(f.subarray(1)) : f.subarray(1), p, h, t = new Uint8Array(16), nf, parts = [body], i, id, have = {};
    for (p = 0; p < body.length; p += 8 + rd32(body, p + 4)) have[rd16(body, p)] = 1;
    for (i = 0; i < list.length; i++) { id = list[i][0]; if (have[id] || !list[i][1]) continue; h = new Uint8Array(8); h[0] = id; h[1] = id >> 8; h.set(u32le(list[i][1].length), 4); parts.push(h, list[i][1]); have[id] = 1; }
    if (parts.length === 1) return file;
    nf = concat([new Uint8Array([1]), S.zfull.compress(concat(parts), 1)]);   // level 1 (since 0.26.0; 3 before): 0.5 to 1 ms less per save, the footer under 0.1% of the file bigger
    t.set(u32le(nf.length), 0); t.set(u32le(crcJS(nf, 0)), 4); t.set(file.subarray(n - 8, n - 4), 8); t.set(MAGIC, 12);
    return concat([file.subarray(0, n - 16 - flen), nf, t]);
  }
  // since 0.18.0: answers from the quantile grid with nothing decoded. quantile(key, p) -> the value at share p (0..1) of the column's non-missing values, linear between ranks (as the grid is built);
  // countAbove(key, x) / countBelow(key, x) -> how many non-missing values are > x / < x. Exact when the entry is exact (qExact: the distinct values and their counts; or a grid read from every value
  // at ranks that hit each value), otherwise an estimate within the grid's rank error (one grid step is 1/256 of the values). null when the column has no grid. Dates: x and the answer in epoch ms (a Date is taken too).
  function sumEntry(s, key) { var cs = s.cols, i; for (i = 0; i < cs.length; i++) if (cs[i].key === key) return cs[i].q && cs[i].q.length ? cs[i] : null; return null; }
  function sumGrid(c) { var q = c.q; if (c.qExact || q[0] === c.min && q[q.length - 1] === c.max || typeof c.min !== 'number') return q; q = q.slice(); q[0] = c.min; q[q.length - 1] = c.max; return q; }   // a sampled grid's ends are the sample's: the true ends are min and max
  function sumX(x) { return x instanceof Date ? x.getTime() : +x; }
  // with tail points (since 0.24.0): the shares and values of every grid point, ends at min and max, read linearly between neighbours (as the even steps are)
  function sumPts(c) { var q = sumGrid(c), P = [], V = [], k, e, x = c.qx && c.qx.length === 2 * SUM_QX ? c.qx : null; for (k = 0; k < QP.length; k++) { e = QP[k]; if (e[1] === 2 && !x) continue; P.push(e[0]); V.push(e[1] === 1 ? c.qt[e[2]] : e[1] ? x[e[2]] : q[e[2]]); } return { P: P, V: V }; }   // (qx points only when the file has them)
  function sumQuantile(key, p) {
    var c = sumEntry(this, key), q, m, r, lo, k, run, v, w; if (!c) return null; p = +p; if (!(p >= 0 && p <= 1)) throw new Error('LfcPack: quantile p must be from 0 to 1');
    q = sumGrid(c); m = q.length;
    if (c.qExact) { for (k = 0, run = 0; k < m; k++) run += c.qn[k]; r = p * (run - 1); lo = Math.floor(r);
      for (k = 0, run = 0; k < m && run + c.qn[k] <= lo; k++) run += c.qn[k]; v = q[k]; if (r === lo || run + c.qn[k] > lo + 1) return v; w = q[k + 1]; return v + (r - lo) * (w - v); }
    if (c.qt && c.qt.length === 2 * SUM_QT) { var G = sumPts(c), P = G.P, V = G.V; for (k = 0; k + 2 < P.length && P[k + 1] <= p; k++); if (p <= P[k]) return V[k]; if (p >= P[k + 1]) return V[k + 1]; return V[k] + (p - P[k]) / (P[k + 1] - P[k]) * (V[k + 1] - V[k]); }
    r = p * (m - 1); lo = Math.floor(r); return r === lo ? q[lo] : q[lo] + (r - lo) * (q[lo + 1] - q[lo]);
  }
  function sumCount(key, x, above) {   // non-missing values > x (above) or < x
    var c = sumEntry(this, key), q, m, N, k, cnt, lo, hi, a, b, f; if (!c) return null; x = sumX(x); if (x !== x) return null; q = sumGrid(c); m = q.length; N = c.n - c.nulls;
    if (c.qExact) { for (k = 0, cnt = 0; k < m; k++) if (above ? q[k] > x : q[k] < x) cnt += c.qn[k]; return cnt; }
    if (above ? x < q[0] : x > q[m - 1]) return N; if (above ? x >= q[m - 1] : x <= q[0]) return 0;
    if (c.qv && c.qv.length) return sumCountTies(c, q, N, x, above);
    // the fractional rank r where the grid reaches x: values at ranks 0..floor(r) are <= x (for above), ranks 0..ceil(r)-1 are < x (for below)
    var s = (N - 1) / (m - 1), r;
    if (c.qt && c.qt.length === 2 * SUM_QT) { var G = sumPts(c), P = G.P, V = G.V, M = P.length;   // the same steps over the grid with tail points: the share where the grid reaches x, as a rank
      if (above) { lo = 0; hi = M - 2; while (lo < hi) { k = (lo + hi + 1) >> 1; if (V[k] <= x) lo = k; else hi = k - 1; } r = (P[lo] + (x - V[lo]) / (V[lo + 1] - V[lo]) * (P[lo + 1] - P[lo])) * (N - 1); r = Math.round(r * 1e9) / 1e9; return N - Math.min(N, Math.floor(r) + 1); }
      lo = 1; hi = M - 1; while (lo < hi) { k = (lo + hi) >> 1; if (V[k] >= x) hi = k; else lo = k + 1; } r = (P[lo - 1] + (x - V[lo - 1]) / (V[lo] - V[lo - 1]) * (P[lo] - P[lo - 1])) * (N - 1); r = Math.round(r * 1e9) / 1e9; return Math.min(N, Math.ceil(r)); }
    if (above) { lo = 0; hi = m - 2; while (lo < hi) { k = (lo + hi + 1) >> 1; if (q[k] <= x) lo = k; else hi = k - 1; } r = (lo + (x - q[lo]) / (q[lo + 1] - q[lo])) * s; r = Math.round(r * 1e9) / 1e9; return N - Math.min(N, Math.floor(r) + 1); }
    lo = 1; hi = m - 1; while (lo < hi) { k = (lo + hi) >> 1; if (q[k] >= x) hi = k; else lo = k + 1; } r = (lo - 1 + (x - q[lo - 1]) / (q[lo] - q[lo - 1])) * s; r = Math.round(r * 1e9) / 1e9; return Math.min(N, Math.ceil(r));
  }
  function sumCountTies(c, q, N, x, above) {   // since 0.26.2: the grid as knots [value, first rank, last rank]; a tied value spans its run (from qv), counts read linearly between knots
    var K = [], t = c.qv, P, V, k, i, j, v, a, b, le, lt, A, B, f;
    if (c.qt && c.qt.length === 2 * SUM_QT) { var G = sumPts(c); P = G.P; V = G.V; } else { P = []; V = q; for (k = 0; k < q.length; k++) P.push(k / (q.length - 1)); }
    for (k = 0, i = 0; k < V.length || i < t.length;) {   // merge grid points and tied values by value; grid points inside a tied run fold into it
      if (i < t.length && (k >= V.length || t[i] <= V[k])) { v = t[i]; K.push([v, t[i + 1], t[i + 2] - 1]); while (k < V.length && V[k] === v) k++; i += 3; }
      else { v = V[k]; a = P[k] * (N - 1); b = a; while (k + 1 < V.length && V[k + 1] === v) { k++; b = P[k] * (N - 1); } K.push([v, a, b]); k++; } }
    for (j = 1; j < K.length; j++) { if (K[j][1] < K[j - 1][2]) K[j][1] = K[j - 1][2]; if (K[j][2] < K[j][1]) K[j][2] = K[j][1]; }   // keep ranks rising where an estimate and an exact count meet
    for (j = 0; j < K.length && K[j][0] < x; j++);
    if (j < K.length && K[j][0] === x) { lt = K[j][1]; le = K[j][2] + 1; }
    else if (j === 0) { lt = le = 0; } else if (j === K.length) { lt = le = N; }
    else { A = K[j - 1]; B = K[j]; f = (x - A[0]) / (B[0] - A[0]); lt = le = A[2] + 1 + f * (B[1] - A[2] - 1); }
    le = Math.round(le); lt = Math.round(lt); if (le > N) le = N; if (lt < 0) lt = 0;
    return above ? N - le : lt;
  }
  // since 0.26.5: estimate(key) says whether that key's answers are estimates (true: a grid) or exact (false: every distinct value with its count);
  // exact(key) decodes that one column (nothing else) and answers from all of its values: { n, quantile(p), countAbove(x), countBelow(x) }, the same definitions as the grid's, exact. From summary(bytes)
  // it is the answer object; from open().summary() a Promise of it. Kept per key, so the column is decoded once. null for a key with no number or date entry.
  function sumIsEst(key) { var c = sumEntry(this, key); return c ? !c.qExact : null; }   // (since 0.26.6 only an exact table is exact: a grid read from every value still reads between its points)
  function sumExactOf(parts) {
    var n = 0, i, j, a, x, v, sv;
    for (i = 0; i < parts.length; i++) n += parts[i] ? parts[i].length : 0;
    sv = new Float64Array(n); n = 0;
    for (i = 0; i < parts.length; i++) { a = parts[i]; if (!a) continue; for (j = 0; j < a.length; j++) { x = a[j]; v = typeof x === 'number' ? x : typeof x === 'string' ? sumDateMs(x) : x instanceof Date ? x.getTime() : NaN; if (v !== null && v - v === 0) sv[n++] = v; } }
    sv = sv.subarray(0, n); sortF64(sv); var N = n;
    function past(x, eq) { var lo = 0, hi = N, m; while (lo < hi) { m = (lo + hi) >> 1; if (eq ? sv[m] <= x : sv[m] < x) lo = m + 1; else hi = m; } return lo; }   // values < x (<= x with eq)
    return { n: N,
      quantile: function (p) { p = +p; if (!(p >= 0 && p <= 1)) throw new Error('LfcPack: quantile p must be from 0 to 1'); if (!N) return null; var r = p * (N - 1), lo = Math.floor(r); return r === lo || lo + 1 >= N ? sv[lo] : sv[lo] + (r - lo) * (sv[lo + 1] - sv[lo]); },
      countAbove: function (x) { x = sumX(x); return x !== x ? null : N - past(x, true); },
      countBelow: function (x) { x = sumX(x); return x !== x ? null : past(x, false); } };
  }
  function sumAttach(s, colOf) {   // colOf(key): the column's values as a list of arrays (or a Promise of one), for exact()
    if (s && Array.isArray(s.cols)) { var d = function (k, fn) { Object.defineProperty(s, k, { value: fn, enumerable: false, configurable: true, writable: true }); }, ex = {};
      d('quantile', sumQuantile); d('countAbove', function (key, x) { return sumCount.call(this, key, x, true); }); d('countBelow', function (key, x) { return sumCount.call(this, key, x, false); });
      d('estimate', sumIsEst);
      d('exact', function (key) { var c = sumEntry(this, key), p; if (!c || !colOf) return null; if (ex[key]) return ex[key];
        p = colOf(key); return (ex[key] = p && typeof p.then === 'function' ? p.then(function (l) { return (ex[key] = sumExactOf(l)); }) : sumExactOf(p)); }); }
    return s;
  }
  function sumColsOf(bytes) { return function (k) { return unpackColumns(bytes, { keys: [k], nulls: 'NaN' }).map(function (e) { return e.cols[k]; }); }; }
  function summary(bytes) { var s = readFooter(S.zdec, bytes).sec[SEC_SUMMARY]; return s ? sumAttach(JSON.parse(tdr.decode(s)), sumColsOf(bytes)) : null; }   // the column summary the file carries (footer section 20), or null; nothing is decoded
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ sortBy and keepOrder (writer settings, since 0.16.0; SPEC.md 2.3b)
  // sortBy: 'key' or ['key', 'asc' | 'desc']: the rows are stably sorted by that column before blocks are cut, so the zone maps of that column do not overlap and a range read skips most blocks.
  // Order: missing values (null, undefined, NaN, an empty timestamp) always last; numbers, dates and timestamps by value; text by UTF-8 bytes (text given as bytes or as a dictionary) or by UTF-16 code
  // units (JavaScript strings; the two differ only between U+E000..U+FFFF and characters past U+FFFF); in a column of mixed kinds, false < true < numbers < text < anything else (as its String()).
  // keepOrder: true adds the number column '$row' (each row's 0-based position before the sort); section 20 then says rowIndex: '$row', readers hide that column unless asked for it by name,
  // and unpack / unpackRows with { original: true } give the rows back in the order they were saved in.
  var SORT_ROW = '$row';
  // since 0.18.0: scramble (true or a seed): rows saved in a seeded random order instead, so every block is a uniform sample of the table and a reader can stop early with good estimates
  // (open().progressive). No row-position column is stored: the order comes back from the seed and the row count, so { original: true } gives the input order back. Section 20 says scrambled: { seed }.
  var SCRAMBLE_SEED = 0x2545F491;
  function sortOpt(opts) {   // -> null, or { key, desc, keep } (key null and scr the seed for scramble)
    var s = opts && opts.sortBy, k, d = 'asc', sc = opts && opts.scramble, seed;
    if (sc !== undefined && sc !== null && sc !== false) {
      if (s !== undefined && s !== null && s !== false) throw new Error('LfcPack: scramble cannot be used with sortBy (pick one)');
      seed = sc === true ? SCRAMBLE_SEED : sc;
      if (typeof seed !== 'number' || seed !== Math.floor(seed) || seed < 0 || seed > 4294967295) throw new Error('LfcPack: scramble must be true or a seed (a whole number from 0 to 4294967295)');
      if (opts.exact) throw new Error('LfcPack: scramble cannot be used with exact (an exact file keeps the input as it was)');
      if (opts.base) throw new Error('LfcPack: scramble cannot be used with a delta save (base)');
      if (opts.keepOrder) throw new Error('LfcPack: scramble keeps the order by itself (its seed); leave keepOrder out');
      return { key: null, desc: false, keep: false, scr: seed >>> 0 };
    }
    if (s === undefined || s === null || s === false) { if (opts && opts.keepOrder) throw new Error('LfcPack: keepOrder needs sortBy'); return null; }
    if (Array.isArray(s)) { k = s[0]; if (s.length > 1) d = s[1]; } else k = s;
    if (typeof k !== 'string' || !k) throw new Error("LfcPack: sortBy must be a column name or [name, 'asc' | 'desc']");
    if (d !== 'asc' && d !== 'desc') throw new Error("LfcPack: sortBy direction must be 'asc' or 'desc'");
    if (opts.exact) throw new Error('LfcPack: sortBy cannot be used with exact (an exact file keeps the input as it was)');
    if (opts.base) throw new Error('LfcPack: sortBy cannot be used with a delta save (base)');
    if (opts.keepOrder && k === SORT_ROW) throw new Error('LfcPack: sortBy cannot be ' + SORT_ROW + ' with keepOrder');
    var so = { key: k, desc: d === 'desc', keep: !!opts.keepOrder }; if (opts._hide) so.hide = opts._hide; return so;
  }
  // the seeded shuffle (Fisher-Yates over mulberry32): the same seed and row count always give the same order
  function scramblePerm(n, seed) {
    var P = new Uint32Array(n), i, j, x, a = seed | 0, t;
    for (i = 0; i < n; i++) P[i] = i;
    for (i = n - 1; i > 0; i--) { a = a + 0x6D2B79F5 | 0; t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; j = Math.floor(((t ^ t >>> 14) >>> 0) / 4294967296 * (i + 1)); x = P[i]; P[i] = P[j]; P[j] = x; }
    return P;
  }
  // stable LSD radix sort of positions 0..m-1 by 32-bit keys (H high, L low or null), 16-bit digits, passes whose digit is the same for every key skipped -> Uint32Array of positions
  function radixPerm(H, L, m) {
    var p = new Uint32Array(m), q = new Uint32Array(m), cnt = new Uint32Array(65536), i, d, t, pass, K, sh, sum, c;
    for (i = 0; i < m; i++) p[i] = i;
    for (pass = 0; pass < 4; pass++) {
      K = pass < 2 ? L : H; if (!K) continue; sh = pass & 1 ? 16 : 0;
      cnt.fill(0); for (i = 0; i < m; i++) cnt[(K[i] >>> sh) & 65535]++;
      if (cnt[(K[0] >>> sh) & 65535] === m) continue;
      for (sum = 0, d = 0; d < 65536; d++) { c = cnt[d]; cnt[d] = sum; sum += c; }
      for (i = 0; i < m; i++) { t = p[i]; q[cnt[(K[t] >>> sh) & 65535]++] = t; }
      t = p; p = q; q = t;
    }
    return p;
  }
  // numbers (any array-like; null, undefined and NaN missing) -> Uint32Array of row positions in sorted order
  function sortPermNum(v, n, desc) {
    var f = new Float64Array(1), u = new Uint32Array(f.buffer), H = new Uint32Array(n), L = new Uint32Array(n), idx = new Uint32Array(n), m = 0, miss = [], i, x, h, l;
    for (i = 0; i < n; i++) {
      x = v[i]; if (x === null || x === undefined || x !== x) { miss.push(i); continue; }
      f[0] = x === 0 ? 0 : x; h = u[1]; l = u[0];
      if (h >= 0x80000000) { h = ~h >>> 0; l = ~l >>> 0; } else h = (h | 0x80000000) >>> 0;
      if (desc) { h = ~h >>> 0; l = ~l >>> 0; }
      H[m] = h; L[m] = l; idx[m++] = i;
    }
    var p = radixPerm(H, L, m), out = new Uint32Array(n);
    for (i = 0; i < m; i++) out[i] = idx[p[i]];
    for (i = 0; i < miss.length; i++) out[m + i] = miss[i];
    return out;
  }
  // radix by a 32-bit prefix, then each run of equal prefixes sorted by cmp (stable) when some value in it is longer than the prefix (long(i) true)
  function prefixPerm(idx, P, m, long, cmp) {
    var p = radixPerm(P, null, m), out = new Uint32Array(m), i, j, k, run, any;
    for (i = 0; i < m; i++) out[i] = idx[p[i]];
    for (i = 0; i < m; i = j) {
      j = i + 1; any = long(out[i]);
      while (j < m && P[p[j]] === P[p[i]]) { if (!any && long(out[j])) any = true; j++; }
      if (j - i > 1 && any) { run = Array.prototype.slice.call(out, i, j); run.sort(cmp); for (k = 0; k < run.length; k++) out[i + k] = run[k]; }
    }
    return out;
  }
  function bytesCmp(B, s1, e1, s2, e2) { var a = e1 - s1, b = e2 - s2, n = a < b ? a : b, i, d; for (i = 0; i < n; i++) { d = B[s1 + i] - B[s2 + i]; if (d) return d; } return a - b; }
  function sortPermBytes(bc, n, desc) {   // { bytes, start, end }: by UTF-8 bytes, shorter first on a shared start
    var B = bc.bytes, S = bc.start, E = bc.end, P = new Uint32Array(n), idx = new Uint32Array(n), i, s, l, k;
    for (i = 0; i < n; i++) { s = S[i]; l = E[i] - s; k = (l > 0 ? B[s] << 24 : 0) | (l > 1 ? B[s + 1] << 16 : 0) | (l > 2 ? B[s + 2] << 8 : 0) | (l > 3 ? B[s + 3] : 0); P[i] = desc ? ~k >>> 0 : k >>> 0; idx[i] = i; }
    return prefixPerm(idx, P, n, function (r) { return E[r] - S[r] > 3; }, function (a, b) { var c = bytesCmp(B, S[a], E[a], S[b], E[b]); return desc ? -c : c; });
  }
  function sortPermDict(dc, n, desc) {   // dictionary column: the labels ranked once, then a counting sort of the rows by rank
    var lb = dc.labels, NL = lb.start.length, ord = [], rank = new Uint32Array(NL), cnt, ids = dc.ids, out = new Uint32Array(n), i, r, sum, c;
    for (i = 0; i < NL; i++) ord.push(i);
    ord.sort(function (a, b) { var c2 = bytesCmp(lb.bytes, lb.start[a], lb.end[a], lb.start[b], lb.end[b]); return desc ? -c2 : c2; });
    for (i = 0, r = 0; i < NL; i++) { if (i && bytesCmp(lb.bytes, lb.start[ord[i - 1]], lb.end[ord[i - 1]], lb.start[ord[i]], lb.end[ord[i]]) !== 0) r++; rank[ord[i]] = r; }
    cnt = new Uint32Array(r + 2);
    for (i = 0; i < n; i++) cnt[rank[ids[i]] + 1]++;
    for (i = 0, sum = 0; i < cnt.length; i++) { c = cnt[i]; cnt[i] = sum; sum += c; }
    for (i = 0; i < n; i++) out[cnt[rank[ids[i]] + 1]++] = i;
    return out;
  }
  function sortRank(x) { var t = typeof x; return t === 'boolean' ? 0 : t === 'number' ? 1 : t === 'string' ? 2 : 3; }
  function sortPermAny(v, n, desc) {   // plain array (or a getter v(i)): numbers only -> radix; strings only -> radix by the first two code units, then the ties; else a stable compare sort
    var get = typeof v === 'function' ? v : null, i, x, nums = true, strs = true, miss = [], idx = [], m;
    for (i = 0; i < n; i++) { x = get ? get(i) : v[i]; if (x === null || x === undefined || x !== x) continue; if (typeof x !== 'number') nums = false; if (typeof x !== 'string') strs = false; if (!nums && !strs) break; }
    if (nums && !get) return sortPermNum(v, n, desc);
    if (nums) { var tmp = new Float64Array(n); for (i = 0; i < n; i++) { x = get(i); tmp[i] = x === null || x === undefined ? NaN : x; } return sortPermNum(tmp, n, desc); }
    var vals = get ? new Array(n) : v; if (get) for (i = 0; i < n; i++) vals[i] = get(i);
    for (i = 0; i < n; i++) { x = vals[i]; if (x === null || x === undefined || x !== x) miss.push(i); else idx.push(i); }
    m = idx.length;
    var sorted;
    if (strs) {
      var P = new Uint32Array(m), I = new Uint32Array(m), s, k;
      for (i = 0; i < m; i++) { s = vals[idx[i]]; k = ((s.length > 0 ? s.charCodeAt(0) : 0) << 16 | (s.length > 1 ? s.charCodeAt(1) : 0)) >>> 0; P[i] = desc ? ~k >>> 0 : k; I[i] = idx[i]; }
      sorted = prefixPerm(I, P, m, function (r) { return vals[r].length > 2; }, function (a, b) { var p2 = vals[a], q2 = vals[b], c = p2 < q2 ? -1 : p2 > q2 ? 1 : 0; return desc ? -c : c; });
    } else {
      idx.sort(function (a, b) { var p2 = vals[a], q2 = vals[b], ta = sortRank(p2), tb = sortRank(q2), c; if (ta !== tb) c = ta - tb; else { if (ta === 3) { p2 = String(p2); q2 = String(q2); } c = p2 < q2 ? -1 : p2 > q2 ? 1 : 0; } return desc ? -c : c; });
      sorted = idx;
    }
    var out = new Uint32Array(n); for (i = 0; i < m; i++) out[i] = sorted[i]; for (i = 0; i < miss.length; i++) out[m + i] = miss[i];
    return out;
  }
  function sortPermCol(a, n, desc) {
    if (isTsCol(a)) return sortPermNum(a.values, n, desc);
    if (isDictCol(a)) return sortPermDict(a, n, desc);
    if (isByteCol(a)) return sortPermBytes(a, n, desc);
    if (ArrayBuffer.isView(a)) return sortPermNum(a, n, desc);
    return sortPermAny(a, n, desc);
  }
  // one loop per common array type (since 0.23.0): a single loop shared by every type reads elements the slow generic way; these are 1.9 to 2.8 times faster on 1,000,000 rows
  function gatherF64(a, P) { var n = P.length, o = new Float64Array(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o; }
  function gatherI32(a, P) { var n = P.length, o = new Int32Array(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o; }
  function gatherU32(a, P) { var n = P.length, o = new Uint32Array(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o; }
  function gatherF32(a, P) { var n = P.length, o = new Float32Array(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o; }
  function gatherU8(a, P) { var n = P.length, o = new Uint8Array(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o; }
  function gatherTyped(a, P) {
    if (a instanceof Float64Array) return gatherF64(a, P); if (a instanceof Int32Array) return gatherI32(a, P); if (a instanceof Uint32Array) return gatherU32(a, P);
    if (a instanceof Float32Array) return gatherF32(a, P); if (a instanceof Uint8Array) return gatherU8(a, P);
    var n = P.length, o = new a.constructor(n), i; for (i = 0; i < n; i++) o[i] = a[P[i]]; return o;
  }
  function permCol(a, P) {
    var n = P.length, i, o;
    if (isTsCol(a)) { o = Object.assign({}, a); o.values = gatherTyped(a.values, P); return o; }
    if (isDictCol(a)) { o = Object.assign({}, a); o.ids = gatherTyped(a.ids, P); return o; }
    if (isByteCol(a)) {   // text bytes copied in the new order, so each block's text is one run of memory again
      var S = a.start, E = a.end, B = a.bytes, tot = 0, s, e, d = 0, j, nb, ns = new Int32Array(n), ne = new Int32Array(n);
      for (i = 0; i < n; i++) tot += E[P[i]] - S[P[i]];
      nb = new Uint8Array(tot);
      for (i = 0; i < n; i++) { s = S[P[i]]; e = E[P[i]]; ns[i] = d; if (e - s < 24) { for (j = s; j < e; j++) nb[d++] = B[j]; } else { nb.set(B.subarray(s, e), d); d += e - s; } ne[i] = d; }
      o = Object.assign({}, a); o.bytes = nb; o.start = ns; o.end = ne; return o;
    }
    if (ArrayBuffer.isView(a)) return gatherTyped(a, P);
    o = new Array(n); for (i = 0; i < n; i++) o[i] = a[P[i]]; return o;
  }
  // (plain string arrays stay arrays: turning them into text bytes here tied in Chromium 156 and was 1.2x slower in Firefox 158 on 1,000,000 rows)
  function colLen(a) { return isTsCol(a) ? a.values.length : isDictCol(a) ? a.ids.length : isByteCol(a) ? a.start.length : a.length; }
  // the column table obj sorted (a new object; the caller's columns are not changed) -> { obj, P }; with keep, obj ends with SORT_ROW
  function sortTable(obj, so) {
    if (so.key !== null && !Object.prototype.hasOwnProperty.call(obj, so.key)) throw new Error('LfcPack: sortBy column "' + so.key + '" is not in the table');
    if (so.keep && Object.prototype.hasOwnProperty.call(obj, SORT_ROW)) throw new Error('LfcPack: keepOrder adds the column ' + SORT_ROW + ', which the table already has');
    var k0 = so.key !== null ? so.key : Object.keys(obj)[0], c = obj[k0], n = c === undefined ? 0 : colLen(c), P = so.key === null ? scramblePerm(n, so.scr) : sortPermCol(c, n, so.desc), out = {}, k, i, r;
    for (k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = permCol(obj[k], P);
    if (so.keep) { r = n < 2147483648 ? new Int32Array(n) : new Float64Array(n); for (i = 0; i < n; i++) r[i] = P[i]; out[SORT_ROW] = r; }
    return { obj: out, P: P };
  }
  // a row array sorted -> { rows, keys }: a new array of the same row objects; with keep, each row is a copy that ends with SORT_ROW, and keys lists every other key the rows carry
  function sortRowArray(rows, so) {
    var n = rows.length, P = so.key === null ? scramblePerm(n, so.scr) : sortPermAny(function (i) { var r = rows[i]; return r !== null && typeof r === 'object' ? r[so.key] : undefined; }, n, so.desc), out = new Array(n), i, r, o, k, seen = so.keep ? new Set() : null;
    for (i = 0; i < n; i++) {
      r = rows[P[i]];
      if (so.keep) { if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new Error('LfcPack: keepOrder needs every row to be an object (row ' + P[i] + ')');
        if (Object.prototype.hasOwnProperty.call(r, SORT_ROW)) throw new Error('LfcPack: keepOrder adds the key ' + SORT_ROW + ', which row ' + P[i] + ' already has');
        o = {}; for (k in r) { o[k] = r[k]; if (!seen.has(k)) seen.add(k); } o[SORT_ROW] = P[i]; r = o; }
      out[i] = r;
    }
    return { rows: out, keys: seen ? Array.from(seen) : null };
  }
  // section 20 when the save sorted but wrote no summary (summary: false): which column, and the keys (so a reader can leave out SORT_ROW without reading a block)
  function sortSection(so, n, keys) { var o = { v: 1, rows: n }; if (so.key === null) o.scrambled = { seed: so.scr }; else o.sortedBy = so.key; if (so.hide) o.hidden = so.hide; if (so.keep) o.rowIndex = SORT_ROW; if (keys) o.keys = keys; o.cols = []; return te.encode(JSON.stringify(o)); }
  // readers: { key, keys } when the file was saved with keepOrder (keys: the other keys, or null when the footer cannot say), else null. Only the start of section 20 is read unless it names rowIndex.
  // readers: { seed, rows } when the file was saved with scramble, else null (only the start of section 20 is read)
  function scrambleOf(file) {
    var s = file.footer && file.footer.sec && file.footer.sec[SEC_SUMMARY], h, m, r;
    if (!s) return null;
    h = tdr.decode(s.subarray(0, Math.min(s.length, 512))); m = /"scrambled":\{"seed":(\d+)\}/.exec(h); r = /^\{"v":1,"rows":(\d+)/.exec(h);
    return m && r ? { seed: +m[1], rows: +r[1] } : null;
  }
  // the rows of a scrambled file in the order they were given: saved row i was input row P[i]
  function unscramble(rows, sc) {
    var n = rows.length, P, out, i;
    if (n !== sc.rows) throw new Error('LfcPack: original: true needs every row of the scrambled file (' + sc.rows + '), got ' + n);
    P = scramblePerm(n, sc.seed); out = new Array(n); for (i = 0; i < n; i++) out[P[i]] = rows[i];
    return out;
  }
  function rowIndexOf(file) {   // since 0.19.0 also for columns section 20 lists as hidden (geo's $hilbert): key is then null unless keepOrder named one
    var s = file.footer && file.footer.sec && file.footer.sec[SEC_SUMMARY], j, ks, i, h, hid;
    if (!s) return null;
    h = tdr.decode(s.subarray(0, Math.min(s.length, 512))); if (h.indexOf('"rowIndex"') < 0 && h.indexOf('"hidden"') < 0) return null;
    try { j = JSON.parse(tdr.decode(s)); } catch (e) { return null; }
    hid = Array.isArray(j.hidden) ? j.hidden : [];
    if (typeof j.rowIndex !== 'string' && !hid.length) return null;
    ks = Array.isArray(j.keys) ? j.keys.slice() : (!j.colsCut && Array.isArray(j.cols) && j.cols.length ? j.cols.map(function (c) { return c.key; }) : null);
    if (ks) ks = ks.filter(function (k) { return k !== j.rowIndex && hid.indexOf(k) < 0; });
    return { key: typeof j.rowIndex === 'string' ? j.rowIndex : null, keys: ks, hidden: hid };
  }

// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ graph section (footer section 23, optional; since 0.17.0; SPEC.md 2.3c)
  // A graph kept ready to use: CSR (compressed sparse rows) arrays stored raw in a region after the blocks, so a reader gets typed views onto the file bytes with no parse and no build.
  // Section 23 is JSON { v: 1, nodes, edges, pairs, directed, weights: 'f32' | null, reverse, labels, nodeIds, at: [offset, length, crc32], parts: { name: [offset in region, count] } }.
  // Parts, each starting on an 8-byte boundary of the region (which starts on an 8-byte boundary of the file): offsets (Uint32, nodes + 1), targets (Uint32, edges), weights (Float32, edges, when weighted),
  // then with reverse: rOffsets, rTargets, rWeights (the incoming edges). Undirected graphs store every link both ways (a link from a node to itself once); `pairs` is the number of links given.
  var SEC_GRAPH = 23;
  function graphCol(v, name, obj) {   // a column of the table by key, or an array given directly
    var a = typeof v === 'string' ? (obj && Object.prototype.hasOwnProperty.call(obj, v) ? obj[v] : undefined) : v;
    if (a === undefined || a === null || typeof a.length !== 'number') throw new Error('LfcPack: graph.' + name + ' must be a column name of the table or an array');
    return a;
  }
  // -> { header, region } for graph options g ({ from, to, weight?, directed?, reverse?, nodes?, labels?, nodeIds? }); obj is the table when names are given
  function graphBuild(g, obj) {
    if (!g || typeof g !== 'object') throw new Error('LfcPack: graph must be an object { from, to, weight?, directed?, reverse?, nodes? }');
    var F = graphCol(g.from, 'from', obj), T = graphCol(g.to, 'to', obj), W = g.weight != null ? graphCol(g.weight, 'weight', obj) : null, m = F.length, i, a, b, N = 0, dir = g.directed !== false, rev = !!g.reverse && dir;
    if (T.length !== m || (W && W.length !== m)) throw new Error('LfcPack: graph.from, graph.to and graph.weight must have the same length');
    for (i = 0; i < m; i++) { a = F[i]; b = T[i]; if (!(a >= 0 && a === Math.floor(a) && a < 4294967295) || !(b >= 0 && b === Math.floor(b) && b < 4294967295)) throw new Error('LfcPack: graph link ' + i + ' needs whole node numbers from 0'); if (a >= N) N = a + 1; if (b >= N) N = b + 1; }
    if (g.nodes != null) { if (!(g.nodes >= N && g.nodes === Math.floor(g.nodes) && g.nodes < 4294967295)) throw new Error('LfcPack: graph.nodes must be a whole number at least the highest node number + 1 (' + N + ')'); N = g.nodes; }
    var E = 0; for (i = 0; i < m; i++) E += dir || F[i] === T[i] ? 1 : 2;
    function csr(src, dst, both) {   // counting sort by source; links keep their given order inside a node
      var off = new Uint32Array(N + 1), tg = new Uint32Array(E), wt = W ? new Float32Array(E) : null, fill, j, u, v, p;
      for (j = 0; j < m; j++) { off[src[j] + 1]++; if (both && src[j] !== dst[j]) off[dst[j] + 1]++; }
      for (j = 0; j < N; j++) off[j + 1] += off[j];
      fill = off.slice(0, N);
      for (j = 0; j < m; j++) { u = src[j]; v = dst[j]; p = fill[u]++; tg[p] = v; if (wt) wt[p] = W[j]; if (both && u !== v) { p = fill[v]++; tg[p] = u; if (wt) wt[p] = W[j]; } }
      return [off, tg, wt];
    }
    var out = csr(F, T, !dir), parts = [['offsets', out[0]], ['targets', out[1]]];
    if (g.pack) return graphPacked(g, N, E, m, dir, W, rev, out, rev ? csr(T, F, false) : null);
    if (W) parts.push(['weights', out[2]]);
    if (rev) { var r = csr(T, F, false); parts.push(['rOffsets', r[0]], ['rTargets', r[1]]); if (W) parts.push(['rWeights', r[2]]); }
    var size = 0, k, at = {}; for (k = 0; k < parts.length; k++) { at[parts[k][0]] = [size, parts[k][1].length]; size += (parts[k][1].byteLength + 7) & ~7; }
    var region = new Uint8Array(size); for (k = 0; k < parts.length; k++) region.set(new Uint8Array(parts[k][1].buffer, 0, parts[k][1].byteLength), at[parts[k][0]][0]);
    var hd = { v: 1, nodes: N, edges: E, pairs: m, directed: dir, weights: W ? 'f32' : null, reverse: rev, labels: typeof g.labels === 'string' ? g.labels : null, nodeIds: typeof g.nodeIds === 'string' ? g.nodeIds : null, parts: at };
    return { header: hd, region: region };
  }

  // since 0.21.0: graph.pack: the region holds zstd frames instead of raw arrays (2.5 to 3 times smaller on 1,000,000 links; a read decodes them, 23 to 34 ms instead of 9).
  // Each node's links are sorted by target (weights follow), so targets are stored as gaps inside the row; offsets as node degrees; weights as 16-bit ids into one Float32 table when there are at most
  // 65,536 different values, else raw Float32; every array is split into byte planes (all first bytes, then all second bytes, ...) before zstd, which roughly halves what zstd leaves.
  // Header adds pack: 1 and parts: { name: [offset in region, compressed length, kind] } with kind 'deg' (Uint32 degrees), 'gap' (Uint32 gaps), 'f32', 'id' (Uint16 ids), 'tab' (the Float32 table).
  function gPlanes(u8, w) { var n = u8.length / w, o = new Uint8Array(u8.length), i, b; for (b = 0; b < w; b++) for (i = 0; i < n; i++) o[b * n + i] = u8[i * w + b]; return o; }
  function gSortRows(off, tg, wt, N) {   // each row by target, weights alongside (insertion sort for short rows)
    var u, s, e, i, j, x, y, idx, a, b2;
    for (u = 0; u < N; u++) { s = off[u]; e = off[u + 1]; if (e - s < 2) continue;
      if (e - s <= 32) { for (i = s + 1; i < e; i++) { x = tg[i]; y = wt ? wt[i] : 0; j = i - 1; while (j >= s && tg[j] > x) { tg[j + 1] = tg[j]; if (wt) wt[j + 1] = wt[j]; j--; } tg[j + 1] = x; if (wt) wt[j + 1] = y; } continue; }
      idx = new Array(e - s); for (i = 0; i < idx.length; i++) idx[i] = s + i; idx.sort(function (p, q) { return tg[p] - tg[q] || p - q; });
      a = new Uint32Array(idx.length); b2 = wt ? new Float32Array(idx.length) : null; for (i = 0; i < idx.length; i++) { a[i] = tg[idx[i]]; if (wt) b2[i] = wt[idx[i]]; }
      tg.set(a, s); if (wt) wt.set(b2, s); }
  }
  function graphPacked(g, N, E, m, dir, W, rev, out, rout) {
    var parts = [], tab = null, idsOf = [], i, k;
    gSortRows(out[0], out[1], out[2], N); if (rout) gSortRows(rout[0], rout[1], rout[2], N);   // rows sorted first, so the weight ids below follow them
    if (W) {   // at most 65,536 different Float32 bit patterns -> 16-bit ids (an open-addressing table on the bits: exact, -0 and NaN kept as they are)
      var HK = new Uint32Array(131072), HV = new Int32Array(131072).fill(-1), tl = new Uint32Array(65536), cnt = 0, ok = true, all = [out[2]].concat(rout ? [rout[2]] : []), bits, id, h, x, q;
      for (k = 0; k < all.length && ok; k++) { bits = new Uint32Array(all[k].buffer, all[k].byteOffset, all[k].length); id = new Uint16Array(bits.length);
        for (i = 0; i < bits.length; i++) { x = bits[i]; h = Math.imul(x, 0x9E3779B1) >>> 15;
          while ((q = HV[h]) >= 0 && HK[h] !== x) h = (h + 1) & 131071;
          if (q < 0) { if (cnt === 65536) { ok = false; break; } HK[h] = x; HV[h] = q = cnt; tl[cnt++] = x; }
          id[i] = q; }
        idsOf.push(id); }
      if (ok) tab = new Float32Array(tl.buffer.slice(0, cnt * 4)); else idsOf = [];
    }
    function add(name, kind, arr) { var u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), w = arr.BYTES_PER_ELEMENT; parts.push([name, kind, S.zfull.compress(w > 1 ? gPlanes(u8, w) : u8, 3)]); }
    function side(pre, o3, ids) {
      var off = o3[0], tg = o3[1], wt = o3[2], deg = new Uint32Array(N), gap = new Uint32Array(E), u, p, prev;
      for (u = 0; u < N; u++) { deg[u] = off[u + 1] - off[u]; prev = 0; for (p = off[u]; p < off[u + 1]; p++) { gap[p] = tg[p] - prev; prev = tg[p]; } }
      add(pre ? 'rOffsets' : 'offsets', 'deg', deg); add(pre ? 'rTargets' : 'targets', 'gap', gap);
      if (wt) { if (tab) add(pre ? 'rWeights' : 'weights', 'id', ids); else add(pre ? 'rWeights' : 'weights', 'f32', wt); }
    }
    side(false, out, idsOf[0]); if (rout) side(true, rout, idsOf[1]); if (tab) add('wTable', 'tab', tab);
    var size = 0, at = {}; for (k = 0; k < parts.length; k++) { at[parts[k][0]] = [size, parts[k][2].length, parts[k][1]]; size += (parts[k][2].length + 7) & ~7; }
    var region = new Uint8Array(size); for (k = 0; k < parts.length; k++) region.set(parts[k][2], at[parts[k][0]][0]);
    var hd = { v: 1, pack: 1, nodes: N, edges: E, pairs: m, directed: dir, weights: W ? 'f32' : null, reverse: rev, sorted: true, labels: typeof g.labels === 'string' ? g.labels : null, nodeIds: typeof g.nodeIds === 'string' ? g.nodeIds : null, parts: at }; if (tab) hd.wCount = tab.length;
    return { header: hd, region: region };
  }
  function graphUnpack(hd, rg) {   // the packed region decoded into new arrays (offsets, targets, weights and the reverse ones)
    var P = hd.parts, N = hd.nodes, E = hd.edges, o = { nodes: N, edges: E, pairs: hd.pairs, directed: hd.directed, labels: hd.labels, nodeIds: hd.nodeIds, offsets: null, targets: null, weights: null, rOffsets: null, rTargets: null, rWeights: null }, tab = null;
    function raw(name, len) { var q = P[name]; if (q[0] + q[1] > rg.length) throw new Error('LfcPack: graph section part ' + name + ' out of range'); return S.zdec.decompress(rg.subarray(q[0], q[0] + q[1]), len); }
    function side(pre) {
      var d = raw(pre ? 'rOffsets' : 'offsets', N * 4), off = new Uint32Array(N + 1), u, n4 = N, s = 0, p, e, v, gp, E4 = E, tg = new Uint32Array(E), wq, wt = null, id;
      for (u = 0; u < N; u++) { s += d[u] | d[n4 + u] << 8 | d[2 * n4 + u] << 16 | d[3 * n4 + u] << 24; off[u + 1] = s; }
      if (s !== E) throw new Error('LfcPack: graph section offsets damaged');
      gp = raw(pre ? 'rTargets' : 'targets', E * 4);
      for (u = 0; u < N; u++) { v = 0; for (p = off[u], e = off[u + 1]; p < e; p++) { v = (v + (gp[p] | gp[E4 + p] << 8 | gp[2 * E4 + p] << 16 | gp[3 * E4 + p] << 24)) >>> 0; tg[p] = v; } }
      wq = P[pre ? 'rWeights' : 'weights'];
      if (wq) { wt = new Float32Array(E);
        if (wq[2] === 'id') { id = raw(pre ? 'rWeights' : 'weights', E * 2); for (p = 0; p < E; p++) wt[p] = tab[id[p] | id[E4 + p] << 8]; }
        else { id = raw(pre ? 'rWeights' : 'weights', E * 4); var w8 = new Uint8Array(wt.buffer); for (p = 0; p < E; p++) { w8[4 * p] = id[p]; w8[4 * p + 1] = id[E4 + p]; w8[4 * p + 2] = id[2 * E4 + p]; w8[4 * p + 3] = id[3 * E4 + p]; } } }
      if (pre) { o.rOffsets = off; o.rTargets = tg; o.rWeights = wt; } else { o.offsets = off; o.targets = tg; o.weights = wt; }
    }
    if (P.wTable) { var tl = hd.wCount, tz = raw('wTable', tl * 4), t8 = new Uint8Array(tl * 4), i; for (i = 0; i < tl; i++) { t8[4 * i] = tz[i]; t8[4 * i + 1] = tz[tl + i]; t8[4 * i + 2] = tz[2 * tl + i]; t8[4 * i + 3] = tz[3 * tl + i]; } tab = new Float32Array(t8.buffer); }
    side(false); if (P.rOffsets) side(true);
    return o;
  }
  // the same file with the graph region placed after the blocks (8-byte aligned) and section 23 in the footer; no byte of the blocks changes
  function addGraph(file, gb) {   // gb: graphBuild's result
    var n = file.length, flen = rd32(file, n - 16), bodyEnd = n - 16 - flen, f = file.subarray(bodyEnd, n - 16), body = f[0] === 1 ? S.zfull.decompress(f.subarray(1)) : f.subarray(1), p, have = {};
    for (p = 0; p < body.length; p += 8 + rd32(body, p + 4)) have[rd16(body, p)] = 1;
    if (have[SEC_GRAPH]) throw new Error('LfcPack: the file already has a graph section');
    var off = (bodyEnd + 7) & ~7; gb.header.at = [off, gb.region.length, crcOf(gb.region)];
    var js = te.encode(JSON.stringify(gb.header)), h = new Uint8Array(8); h[0] = SEC_GRAPH; h[1] = SEC_GRAPH >> 8; h.set(u32le(js.length), 4);
    var nf = concat([new Uint8Array([1]), S.zfull.compress(concat([body, h, js]), 3)]), t = new Uint8Array(16);
    t.set(u32le(nf.length), 0); t.set(u32le(crcJS(nf, 0)), 4); t.set(file.subarray(n - 8, n - 4), 8); t.set(MAGIC, 12);
    return concat([file.subarray(0, bodyEnd), new Uint8Array(off - bodyEnd), gb.region, nf, t]);
  }
  // typed views onto the region (no copy when the file's bytes sit on a 4-byte boundary; otherwise one copy of the region)
  function graphViews(hd, rg) {
    if (hd.pack) return graphUnpack(hd, rg);
    if (rg.byteOffset & 3) rg = rg.slice();
    var o = { nodes: hd.nodes, edges: hd.edges, pairs: hd.pairs, directed: hd.directed, labels: hd.labels, nodeIds: hd.nodeIds }, P = hd.parts, k, q;
    var kinds = { offsets: Uint32Array, targets: Uint32Array, weights: Float32Array, rOffsets: Uint32Array, rTargets: Uint32Array, rWeights: Float32Array };
    for (k in kinds) { q = P[k]; if (!q) { if (k === 'weights' || k === 'rWeights' || k.charAt(0) === 'r') o[k] = null; continue; }
      if (q[0] + q[1] * kinds[k].BYTES_PER_ELEMENT > rg.length) throw new Error('LfcPack: graph section part ' + k + ' out of range');
      o[k] = new kinds[k](rg.buffer, rg.byteOffset + q[0], q[1]); }
    if (o.offsets.length !== o.nodes + 1 || o.offsets[o.nodes] !== o.edges) throw new Error('LfcPack: graph section offsets damaged');
    return o;
  }
  function graphHeader(f) { var s = f.sec[SEC_GRAPH]; if (!s) return null; var hd = JSON.parse(tdr.decode(s)); if (!hd || hd.v !== 1 || !Array.isArray(hd.at)) throw new Error('LfcPack: graph section header damaged'); return hd; }
  // graph(bytes, { verify }) -> { nodes, edges, pairs, directed, labels, nodeIds, offsets, targets, weights, rOffsets, rTargets, rWeights } or null; verify: false skips the region checksum
  function graph(bytes, opts) {
    bytes = bytesOf(bytes); var f = readFooter(S.zdec, bytes), hd = graphHeader(f), rg;
    if (!hd) return null;
    if (hd.at[0] + hd.at[1] > f.bodyEnd) throw new Error('LfcPack: graph region out of range');
    rg = bytes.subarray(hd.at[0], hd.at[0] + hd.at[1]);
    if (!(opts && opts.verify === false) && crcOf(rg) !== hd.at[2]) throw new Error('LfcPack: graph region checksum mismatch');
    return graphViews(hd, rg);
  }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ geo preset (footer section 24, optional; since 0.20.0)
  // packColumnsParallel(cols, { geo: { x, y, bounds? } }): each row gets a 32-bit Hilbert key from its two coordinates quantized to 16 bits inside the bounds (given, or the data's own); the rows are
  // sorted by it (missing coordinates last); blocks default to 1 MB (blockBytes changes it). Section 24 is JSON { v: 2, x, y, key: null, bounds: [x0, y0, x1, y1], bits: 16, cells: 256,
  // heat: [cell, count, ...], zones: [[min, max] | null, ...] } with heat the row count of every non-empty cell of a 256 x 256 grid (cell = cy * 256 + cx) and zones each block's key range.
  // Files from 0.20.0 to 0.22.0 are v: 1 with key: '$hilbert', a hidden number column holding the key (its block zone maps give the ranges); readers take both.
  // A box read turns the box into the key runs of the quads it covers (a quad's keys are one run: the top bits of a key are its quad's Hilbert index), so only blocks whose key range meets a run are read.
  var SEC_GEO = 24, GEO_KEY = '$hilbert', GEO_BLOCK_BYTES = 1048576;   // about 10,000 rows of a 5-column table per block: box reads 2.8 to 6.7 times faster than a scan, against about 2 with the usual block size
  function hilbertXY(x, y, n) {   // Hilbert index of cell (x, y) in an n x n grid (n a power of 2), one level at a time; exact in doubles up to n = 65536
    var d = 0, s, rx, ry, t, m = n - 1;
    for (s = n >>> 1; s > 0; s >>>= 1) { rx = (x & s) ? 1 : 0; ry = (y & s) ? 1 : 0; d += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { x ^= m; y ^= m; } t = x; x = y; y = t; } }
    return d;
  }
  // the same index for n = 65536 four levels at a time from a 1,024-entry table (state: swapped, flipped; 6.5 times faster than the loop above on 1,000,000 points, same answers)
  var HIL4 = (function () {
    var T1 = new Uint8Array(16), T2 = new Uint8Array(64), T4 = new Uint16Array(1024), st, a, b, xb, yb, sw, cp, tx, ty, q, x2, y2, x4, y4;
    for (st = 0; st < 4; st++) for (xb = 0; xb < 2; xb++) for (yb = 0; yb < 2; yb++) { sw = st >> 1; cp = st & 1; tx = xb ^ cp; ty = yb ^ cp; if (sw) { q = tx; tx = ty; ty = q; } q = (3 * tx) ^ ty; if (!ty) { if (tx) cp ^= 1; sw ^= 1; } T1[st * 4 + (xb << 1 | yb)] = q | ((sw * 2 + cp) << 2); }
    for (st = 0; st < 4; st++) for (x2 = 0; x2 < 4; x2++) for (y2 = 0; y2 < 4; y2++) { a = T1[st * 4 + ((x2 >> 1) << 1 | (y2 >> 1))]; b = T1[(a >> 2) * 4 + ((x2 & 1) << 1 | (y2 & 1))]; T2[st * 16 + (x2 << 2 | y2)] = ((a & 3) << 2 | (b & 3)) | ((b >> 2) << 4); }
    for (st = 0; st < 4; st++) for (x4 = 0; x4 < 16; x4++) for (y4 = 0; y4 < 16; y4++) { a = T2[st * 16 + ((x4 >> 2) << 2 | (y4 >> 2))]; b = T2[(a >> 4) * 16 + ((x4 & 3) << 2 | (y4 & 3))]; T4[(st << 8) | (x4 << 4) | y4] = ((a & 15) << 4 | (b & 15)) | ((b >> 4) << 8); }
    return T4;
  })();
  function hilbert16(x, y) { var d = 0, st = 0, e, sh; for (sh = 12; sh >= 0; sh -= 4) { e = HIL4[(st << 8) | (((x >>> sh) & 15) << 4) | ((y >>> sh) & 15)]; d = (d << 8) | (e & 255); st = e >> 8; } return d >>> 0; }
  function geoCol(obj, name) { if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(obj, name)) throw new Error('LfcPack: geo.x and geo.y must be column names of the table'); var a = obj[name]; if (isTsCol(a) || isDictCol(a) || isByteCol(a)) throw new Error('LfcPack: geo column ' + name + ' must hold numbers'); return a; }
  function geoNum(v) { return typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity ? v : NaN; }
  function geoPrep(obj, opts) {   // -> { obj (sorted), hd (section 24 without zones), ks (sorted keys), nk (rows with a key), opts for the save }
    var g = opts.geo, X, Y, n, i, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, a, b, heat, sx, sy, qx, qy, cells = [], hd;
    if (!g || typeof g !== 'object') throw new Error('LfcPack: geo must be { x, y, bounds? } (column names)');
    if (opts.sortBy != null && opts.sortBy !== false) throw new Error('LfcPack: geo sorts by its own key; leave sortBy out');
    if (opts.scramble) throw new Error('LfcPack: geo cannot be used with scramble');
    if (opts.exact || opts.base) throw new Error('LfcPack: geo cannot be used with exact or a delta save');
    if (Object.prototype.hasOwnProperty.call(obj, GEO_KEY)) throw new Error('LfcPack: geo adds the column ' + GEO_KEY + ', which the table already has');
    X = geoCol(obj, g.x); Y = geoCol(obj, g.y); n = X.length; if (Y.length !== n) throw new Error('LfcPack: geo.x and geo.y must have the same length');
    if (g.bounds != null) { if (!Array.isArray(g.bounds) || g.bounds.length !== 4 || !g.bounds.every(function (v) { return typeof v === 'number' && isFinite(v); }) || !(g.bounds[2] >= g.bounds[0] && g.bounds[3] >= g.bounds[1])) throw new Error('LfcPack: geo.bounds must be [x0, y0, x1, y1] with x1 >= x0 and y1 >= y0'); x0 = g.bounds[0]; y0 = g.bounds[1]; x1 = g.bounds[2]; y1 = g.bounds[3]; }
    else for (i = 0; i < n; i++) { a = geoNum(X[i]); b = geoNum(Y[i]); if (a !== a || b !== b) continue; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
    if (!(x1 >= x0)) { x0 = y0 = 0; x1 = y1 = 1; }
    sx = x1 > x0 ? 65536 / (x1 - x0) : 0; sy = y1 > y0 ? 65536 / (y1 - y0) : 0; var K = new Uint32Array(n), miss = null; heat = new Uint32Array(65536);
    for (i = 0; i < n; i++) { a = X[i]; b = Y[i]; if (typeof a !== 'number' || typeof b !== 'number' || a !== a || b !== b || a === Infinity || a === -Infinity || b === Infinity || b === -Infinity) { if (!miss) miss = new Uint32Array(n); miss[i] = 1; continue; }
      qx = Math.floor((a - x0) * sx); qy = Math.floor((b - y0) * sy); if (qx < 0) qx = 0; else if (qx > 65535) qx = 65535; if (qy < 0) qy = 0; else if (qy > 65535) qy = 65535;
      K[i] = hilbert16(qx, qy); heat[(qy >>> 8) << 8 | (qx >>> 8)]++; }
    for (i = 0; i < 65536; i++) if (heat[i]) cells.push(i, heat[i]);
    hd = { v: 1, x: g.x, y: g.y, key: GEO_KEY, bounds: [x0, y0, x1, y1], bits: 16, cells: 256, heat: cells };
    // sorted here (a stable radix sort on the 32-bit keys, missing coordinates last: two or three passes instead of the four a Float64 column takes), then saved as presorted (section 20 still names $hilbert as the sort key, hidden)
    // since 0.23.0 the key is not stored as a column: section 24 keeps each block's key range instead (zones), which is all a box read needs (file 9% smaller, save faster)
    var P = radixPerm(miss, K, n), o2 = {}, k, so = { key: GEO_KEY, desc: false, keep: !!opts.keepOrder, hide: [GEO_KEY] }, ks = new Uint32Array(n), nk = n;
    if (so.keep && Object.prototype.hasOwnProperty.call(obj, SORT_ROW)) throw new Error('LfcPack: keepOrder adds the column ' + SORT_ROW + ', which the table already has');
    for (k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) o2[k] = permCol(obj[k], P);
    for (i = 0; i < n; i++) { k = P[i]; if (miss && miss[k]) { nk = i; break; } ks[i] = K[k]; }
    if (so.keep) { var rw = n < 2147483648 ? new Int32Array(n) : new Float64Array(n); for (i = 0; i < n; i++) rw[i] = P[i]; o2[SORT_ROW] = rw; }
    return { obj: o2, hd: hd, ks: ks, nk: nk, opts: Object.assign({}, opts, { geo: null, sortBy: null, keepOrder: false, _presort: so, blockBytes: opts.blockBytes || GEO_BLOCK_BYTES }) };
  }
  // section 24 for a finished save: the key range [min, max] of every block's rows (rows sorted by key, missing coordinates last: null for a block with none)
  function geoSection(gp, bytes) {
    var f = openFile(bytes), z = [], r = 0, i, c, a, b; gp.hd.v = 2; gp.hd.key = null;
    for (i = 0; i < f.blocks.length; i++) { c = f.blocks[i][3]; a = r; b = Math.min(r + c, gp.nk) - 1; z.push(b >= a ? [gp.ks[a], gp.ks[b]] : null); r += c; }
    gp.hd.zones = z; return te.encode(JSON.stringify(gp.hd));
  }
  function geoHeader(f) { var s = f.sec[SEC_GEO]; if (!s) return null; var hd = JSON.parse(tdr.decode(s)); if (!hd || (hd.v !== 1 && !(hd.v === 2 && Array.isArray(hd.zones))) || !Array.isArray(hd.bounds)) throw new Error('LfcPack: geo section damaged'); return hd; }
  // geo(bytes) -> { x, y, key, bounds, cells, heat: Uint32Array(cells * cells) } or null; nothing is decoded
  function geoInfo(hd) { var h = new Uint32Array(hd.cells * hd.cells), i; for (i = 0; i + 1 < hd.heat.length; i += 2) h[hd.heat[i]] = hd.heat[i + 1]; return { x: hd.x, y: hd.y, key: hd.key, bounds: hd.bounds.slice(), cells: hd.cells, heat: h, zones: hd.zones ? hd.zones.map(function (z) { return z && z.slice(); }) : null }; }
  function geo(bytes) { var hd = geoHeader(readFooter(S.zdec, bytesOf(bytes))); return hd ? geoInfo(hd) : null; }
  // the key runs [lo, hi] a box touches (merged, rising): quads of the 65,536 x 65,536 grid split level by level, a quad inside the box giving its whole key run (the keys of one quad at level L
  // are one run of 4^(16 - L)), until level 16 or more than GEO_EDGE quads lie on the box's edge, which then give their whole runs (a few rows outside the box are read and filtered out)
  var GEO_EDGE = 1024;
  function geoRuns(hd, bx0, by0, bx1, by1) {
    var b = hd.bounds, sx = b[2] > b[0] ? 65536 / (b[2] - b[0]) : 0, sy = b[3] > b[1] ? 65536 / (b[3] - b[1]) : 0, q = function (v, lo, s) { var r = Math.floor((v - lo) * s); return r < 0 ? 0 : r > 65535 ? 65535 : r; };
    if (!(bx1 >= bx0 && by1 >= by0)) return [];
    var X0 = q(bx0, b[0], sx), X1 = q(bx1, b[0], sx), Y0 = q(by0, b[1], sy), Y1 = q(by1, b[1], sy), runs = [], edge = [[0, 0]], L = 0, i, j, nx, s, x0, y0, span, next, d;
    for (;;) {
      s = 65536 / Math.pow(2, L); span = Math.pow(4, 16 - L); next = [];
      for (i = 0; i < edge.length; i++) { x0 = edge[i][0] * s; y0 = edge[i][1] * s;
        if (x0 > X1 || x0 + s - 1 < X0 || y0 > Y1 || y0 + s - 1 < Y0) continue;
        if ((x0 >= X0 && x0 + s - 1 <= X1 && y0 >= Y0 && y0 + s - 1 <= Y1) || L === 16) { d = hilbertXY(edge[i][0], edge[i][1], s === 1 ? 65536 : 65536 / s); runs.push([d * span, d * span + span - 1]); continue; }
        next.push(edge[i]); }
      if (!next.length) break;
      if (next.length > GEO_EDGE) { for (i = 0; i < next.length; i++) { d = hilbertXY(next[i][0], next[i][1], 65536 / s); runs.push([d * span, d * span + span - 1]); } break; }
      edge = []; for (i = 0; i < next.length; i++) for (j = 0; j < 4; j++) { nx = next[i]; edge.push([nx[0] * 2 + (j & 1), nx[1] * 2 + (j >> 1)]); }
      L++;
    }
    runs.sort(function (p, r) { return p[0] - r[0]; });
    var out = []; for (i = 0; i < runs.length; i++) { if (out.length && out[out.length - 1][1] + 1 >= runs[i][0]) { if (runs[i][1] > out[out.length - 1][1]) out[out.length - 1][1] = runs[i][1]; } else out.push(runs[i].slice()); }
    return out;
  }
  function geoMeets(runs, mn, mx) { var lo = 0, hi = runs.length; while (lo < hi) { var m = (lo + hi) >> 1; if (runs[m][1] < mn) lo = m + 1; else hi = m; } return lo < runs.length && runs[lo][0] <= mx; }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ two-way views (footer section 22, optional; since 0.22.0)
  // packColumnsParallel(cols, { views: true | [[keyA, keyB], ...] }): for pairs of label columns (at most VIEW_LABELS different values each, at most VIEW_CELLS label pairs), the row count of every pair of
  // labels and, for each number column, the count, sum, min and max of its non-missing values there; so a two-way group-by is answered from the footer with nothing decoded.
  // Section 22 is JSON { v: 1, rows, dims: { key: [label, ...] }, measures: [key, ...], views: [{ a, b, cells: [ia * nb + ib, ...], count: [...], m: { key: { n?, sum, min, max } } }] }; n only when that
  // number column has missing values. true picks up to VIEW_DIMS label columns and VIEW_PAIRS pairs; a list names the pairs.
  var SEC_VIEWS = 22, VIEW_LABELS = 64, VIEW_CELLS = 4096, VIEW_DIMS = 8, VIEW_PAIRS = 16, VIEW_MEASURES = 8, VIEW_FULL = 65536;
  function viewLabels(a, n) {   // -> { labels, ids: Uint8Array } for a column with at most VIEW_LABELS different values (strings, numbers, booleans, null), else null
    var ids = new Uint8Array(n), labels = [], map = new Map(), i, v, k;
    if (isDictCol(a)) { var L = a.labels, dl = []; for (i = 0; i < L.start.length; i++) dl.push(tdr.decode(L.bytes.subarray(L.start[i], L.end[i])));
      var ut = new Int16Array(dl.length + 1).fill(-1), DI = a.ids; for (i = 0; i < n; i++) { v = DI[i]; if (!(v >= 0 && v < dl.length)) v = dl.length; k = ut[v]; if (k < 0) { if (labels.length === VIEW_LABELS) return null; k = ut[v] = labels.length; labels.push(v < dl.length ? dl[v] : null); } ids[i] = k; }
      return { labels: labels, ids: ids }; }
    if (isTsCol(a) || isByteCol(a)) return null;
    if (ArrayBuffer.isView(a) && (a instanceof Float64Array || a instanceof Float32Array)) { for (i = 0; i < n; i++) { v = a[i]; if (v === v && v !== Math.floor(v)) return null; } }
    if (!ArrayBuffer.isView(a) && !Array.isArray(a)) return null;
    if (ArrayBuffer.isView(a) && !(a instanceof Float64Array || a instanceof Float32Array)) {   // whole numbers: a lookup table over their range instead of a Map
      var lo = Infinity, hi = -Infinity; for (i = 0; i < n; i++) { v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (n && hi - lo < 65536) { var tb = new Int16Array(hi - lo + 1).fill(-1); for (i = 0; i < n; i++) { v = a[i] - lo; k = tb[v]; if (k < 0) { if (labels.length === VIEW_LABELS) return null; k = tb[v] = labels.length; labels.push(a[i]); } ids[i] = k; } return { labels: labels, ids: ids }; }
    }
    // strings first try a small table keyed by length and three characters (a hit is confirmed by ===), then the Map (since 0.23.0: 1.2 times faster in Chromium 156, 2.2 in Firefox 158)
    var tb = new Int16Array(4096).fill(-1), h, L;
    for (i = 0; i < n; i++) { v = a[i]; if (typeof v === 'string' && (L = v.length) > 0) { h = (L * 977 + v.charCodeAt(0) * 31 + v.charCodeAt(L - 1) * 7 + v.charCodeAt(L >> 1)) & 4095; k = tb[h]; if (k >= 0 && labels[k] === v) { ids[i] = k; continue; } } else h = -1;
      if (v === undefined || (typeof v === 'number' && v !== v)) v = null; else if (typeof v === 'object' && v !== null) return null;
      k = map.get(v); if (k === undefined) { if (labels.length === VIEW_LABELS) return null; k = labels.length; map.set(v, k); labels.push(v); } if (h >= 0 && tb[h] < 0) tb[h] = k; ids[i] = k; }
    return { labels: labels, ids: ids };
  }
  function viewMeasure(a) { return ArrayBuffer.isView(a) && !(a instanceof BigInt64Array || a instanceof BigUint64Array) && !(a instanceof DataView); }
  function viewSpec(spec) { if (spec === true) return; if (!Array.isArray(spec) || !spec.length) throw new Error('LfcPack: views must be true or a list of [keyA, keyB] pairs'); for (var i = 0; i < spec.length; i++) if (!Array.isArray(spec[i]) || spec[i].length !== 2 || typeof spec[i][0] !== 'string' || typeof spec[i][1] !== 'string' || spec[i][0] === spec[i][1]) throw new Error('LfcPack: views must be true or a list of [keyA, keyB] pairs of two different columns'); }
  function viewsBuild(obj, spec, ex) {
    var keys = Object.keys(obj).filter(function (k) { return !ex || ex.indexOf(k) < 0; }), n = -1, k, a, dims = {}, D = {}, pairs = [], i, j, p, meas = [], out = { v: 1, rows: 0, dims: dims, measures: meas, views: [] };
    for (k = 0; k < keys.length; k++) { a = obj[keys[k]]; n = isTsCol(a) ? a.values.length : isDictCol(a) ? a.ids.length : isByteCol(a) ? a.start.length : a.length; break; }
    if (n < 0) return null; out.rows = n;
    var want = null; if (Array.isArray(spec)) { want = {}; for (i = 0; i < spec.length; i++) { if (!Array.isArray(spec[i]) || spec[i].length !== 2 || typeof spec[i][0] !== 'string' || typeof spec[i][1] !== 'string' || spec[i][0] === spec[i][1]) throw new Error('LfcPack: views must be true or a list of [keyA, keyB] pairs of two different columns'); want[spec[i][0]] = 1; want[spec[i][1]] = 1; } }
    else if (spec !== true) throw new Error('LfcPack: views must be true or a list of [keyA, keyB] pairs');
    for (k = 0; k < keys.length; k++) { if (want ? !want[keys[k]] : Object.keys(D).length >= VIEW_DIMS) continue; if (!want && viewMeasure(obj[keys[k]]) && !(obj[keys[k]] instanceof Int8Array || obj[keys[k]] instanceof Uint8Array || obj[keys[k]] instanceof Int16Array || obj[keys[k]] instanceof Uint16Array || obj[keys[k]] instanceof Int32Array)) continue;
      a = viewLabels(obj[keys[k]], n); if (a) D[keys[k]] = a; else if (want) throw new Error('LfcPack: views column ' + keys[k] + ' has more than ' + VIEW_LABELS + ' different values (or is not a label column)'); }
    if (want) { for (i = 0; i < spec.length; i++) { if (!Object.prototype.hasOwnProperty.call(obj, spec[i][0]) || !Object.prototype.hasOwnProperty.call(obj, spec[i][1])) throw new Error('LfcPack: views names a column the table does not have'); pairs.push(spec[i]); } }
    else { var dk = Object.keys(D); for (i = 0; i < dk.length && pairs.length < VIEW_PAIRS; i++) for (j = i + 1; j < dk.length && pairs.length < VIEW_PAIRS; j++) if (D[dk[i]].labels.length * D[dk[j]].labels.length <= VIEW_CELLS) pairs.push([dk[i], dk[j]]); }
    for (k = 0; k < keys.length && meas.length < VIEW_MEASURES; k++) if (!D[keys[k]] && viewMeasure(obj[keys[k]])) meas.push(keys[k]);
    var used = {}, X = [], q, c, i2, v2, x;
    for (q = 0; q < meas.length; q++) { x = obj[meas[q]]; X.push(x instanceof Float64Array ? x : Float64Array.from(x)); }   // one array kind, so the loops below stay monomorphic
    // one pass over the rows: per cell of the pair, or (when all the pairs' columns together have at most VIEW_FULL label combinations) per combination of all of them, then each pair summed from it
    var dl = []; for (p = 0; p < pairs.length; p++) { if (dl.indexOf(pairs[p][0]) < 0) dl.push(pairs[p][0]); if (dl.indexOf(pairs[p][1]) < 0) dl.push(pairs[p][1]); }
    var full = 1; for (i = 0; i < dl.length; i++) full *= D[dl[i]].labels.length;
    function cellsOf(ks) {   // each row's cell over the label columns ks (row-major), built one column at a time in plain loops (since 0.23.0; a per-row callback was 2 to 3 times slower)
      var cell = new Int32Array(n), d, ids, nl;
      for (d = 0; d < ks.length; d++) { ids = D[ks[d]].ids; nl = D[ks[d]].labels.length; if (d === 0) cell.set(ids); else for (i2 = 0; i2 < n; i2++) cell[i2] = cell[i2] * nl + ids[i2]; }
      return cell;
    }
    function agg(cell, C) {   // -> { cnt, s: [], mn: [], mx: [], nn: [], miss: [] } over C cells
      var cnt = new Float64Array(C), R = { cnt: cnt, s: [], mn: [], mx: [], nn: [], miss: [] }, s, mn, mx, nn, xs, ms, cc;
      for (i2 = 0; i2 < n; i2++) cnt[cell[i2]]++;
      for (q = 0; q < X.length; q++) { xs = X[q]; s = new Float64Array(C); mn = new Float64Array(C).fill(Infinity); mx = new Float64Array(C).fill(-Infinity); nn = new Float64Array(C); ms = false;
        for (i2 = 0; i2 < n; i2++) { v2 = xs[i2]; if (v2 !== v2) { ms = true; continue; } cc = cell[i2]; s[cc] += v2; nn[cc]++; if (v2 < mn[cc]) mn[cc] = v2; if (v2 > mx[cc]) mx[cc] = v2; }
        R.s.push(s); R.mn.push(mn); R.mx.push(mx); R.nn.push(nn); R.miss.push(ms); }
      return R;
    }
    function emit(pa, R, C) {   // a pair's cells from its own aggregates
      var cells = [], cc = [], mo = {}, m;
      for (c = 0; c < C; c++) if (R.cnt[c]) { cells.push(c); cc.push(R.cnt[c]); }
      for (q = 0; q < meas.length; q++) { m = { sum: [], min: [], max: [] }; if (R.miss[q]) m.n = [];
        for (i = 0; i < cells.length; i++) { c = cells[i]; m.sum.push(R.s[q][c]); m.min.push(R.nn[q][c] ? R.mn[q][c] : null); m.max.push(R.nn[q][c] ? R.mx[q][c] : null); if (R.miss[q]) m.n.push(R.nn[q][c]); }
        mo[meas[q]] = m; }
      used[pa[0]] = used[pa[1]] = 1; out.views.push({ a: pa[0], b: pa[1], cells: cells, count: cc, m: mo });
    }
    for (p = 0; p < pairs.length; p++) { var CP = D[pairs[p][0]].labels.length * D[pairs[p][1]].labels.length; if (CP > VIEW_CELLS) throw new Error('LfcPack: views pair ' + pairs[p].join(' x ') + ' has ' + CP + ' label pairs (at most ' + VIEW_CELLS + ')'); }
    if (pairs.length > 1 && full <= VIEW_FULL) {
      var NL = dl.map(function (k2) { return D[k2].labels.length; }), nd = dl.length, F = agg(cellsOf(dl), full), strides = [];
      for (i = 0; i < nd; i++) { strides[i] = 1; for (var e2 = i + 1; e2 < nd; e2++) strides[i] *= NL[e2]; }
      for (p = 0; p < pairs.length; p++) {
        var ia2 = dl.indexOf(pairs[p][0]), ib2 = dl.indexOf(pairs[p][1]), nb2 = NL[ib2], C2 = NL[ia2] * nb2, R2 = { cnt: new Float64Array(C2), s: [], mn: [], mx: [], nn: [], miss: F.miss }, map = new Int32Array(full), f2;
        for (f2 = 0; f2 < full; f2++) map[f2] = (Math.floor(f2 / strides[ia2]) % NL[ia2]) * nb2 + (Math.floor(f2 / strides[ib2]) % nb2);
        for (q = 0; q < X.length; q++) { R2.s.push(new Float64Array(C2)); R2.mn.push(new Float64Array(C2).fill(Infinity)); R2.mx.push(new Float64Array(C2).fill(-Infinity)); R2.nn.push(new Float64Array(C2)); }
        for (f2 = 0; f2 < full; f2++) { if (!F.cnt[f2]) continue; c = map[f2]; R2.cnt[c] += F.cnt[f2];
          for (q = 0; q < X.length; q++) { R2.s[q][c] += F.s[q][f2]; R2.nn[q][c] += F.nn[q][f2]; if (F.mn[q][f2] < R2.mn[q][c]) R2.mn[q][c] = F.mn[q][f2]; if (F.mx[q][f2] > R2.mx[q][c]) R2.mx[q][c] = F.mx[q][f2]; } }
        emit(pairs[p], R2, C2);
      }
    } else for (p = 0; p < pairs.length; p++) { var nb3 = D[pairs[p][1]].labels.length; emit(pairs[p], agg(cellsOf(pairs[p]), D[pairs[p][0]].labels.length * nb3), D[pairs[p][0]].labels.length * nb3); }
    for (k in used) dims[k] = D[k].labels;
    return out.views.length ? te.encode(JSON.stringify(out)) : null;
  }
  // readers: views(bytes) -> [[keyA, keyB], ...] the file can answer (or []); view(bytes, keyA, keyB) -> { a, b, labelsA, labelsB, cells: [{ a, b, count, cols: { key: { n, sum, min, max, mean } } }] } or null
  function viewSec(f) { var s = f.sec[SEC_VIEWS]; if (!s) return null; var j = JSON.parse(tdr.decode(s)); if (!j || j.v !== 1 || !Array.isArray(j.views)) throw new Error('LfcPack: views section damaged'); return j; }
  function viewList(j) { return j ? j.views.map(function (w) { return [w.a, w.b]; }) : []; }
  function viewOf(j, ka, kb) {
    if (!j) return null; var w = null, flip = false, i, q, o, A, B, nb, c, x, cell, mq;
    for (i = 0; i < j.views.length; i++) { if (j.views[i].a === ka && j.views[i].b === kb) { w = j.views[i]; break; } if (j.views[i].a === kb && j.views[i].b === ka) { w = j.views[i]; flip = true; break; } }
    if (!w) return null;
    A = j.dims[w.a]; B = j.dims[w.b]; nb = B.length; o = { a: ka, b: kb, labelsA: flip ? B.slice() : A.slice(), labelsB: flip ? A.slice() : B.slice(), cells: [] };
    for (i = 0; i < w.cells.length; i++) { c = w.cells[i]; cell = { a: flip ? B[c % nb] : A[Math.floor(c / nb)], b: flip ? A[Math.floor(c / nb)] : B[c % nb], count: w.count[i], cols: {} };
      for (q in w.m) { mq = w.m[q]; x = mq.n ? mq.n[i] : w.count[i]; cell.cols[q] = { n: x, sum: mq.sum[i], min: mq.min[i], max: mq.max[i], mean: x ? mq.sum[i] / x : null }; }
      o.cells.push(cell); }
    return o;
  }
  function view(bytes, ka, kb) { return viewOf(viewSec(readFooter(S.zdec, bytesOf(bytes))), ka, kb); }
  function views(bytes) { return viewList(viewSec(readFooter(S.zdec, bytesOf(bytes)))); }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ public API
  var BLOCK_BYTES = 13 << 20;
  // B22 (0.10.2): a save of more than HEAD_MIN bytes of row text (with big blocks) cuts its FIRST block at the first line end at or after HEAD_BYTES, so a viewer shows rows at once; the rest use the normal block size. Writer only: same rows, same format.
  var HEAD_MIN = 4 << 20, HEAD_BYTES = 65536;
  function headOn(total, bb) { return total > HEAD_MIN && bb > HEAD_MIN; }
  function flatSkeletons(list) {
    for (var i = 0; i < list.length; i++) { var t = list[i]; if (t.charCodeAt(0) !== 123 || t.indexOf('{', 1) >= 0 || t.indexOf('[') >= 0) return false; }
    return list.length > 0;
  }
  function looksFlat(chunk) {   // the first 40 lines are objects whose values are scalars
    var s0 = td.decode(chunk.subarray(0, Math.min(chunk.length, 16384))).split('\n'), i, l, c = 0;
    for (i = 0; i < s0.length - 1 && c < 40; i++) { l = s0[i]; if (!l) return false; if (l.charCodeAt(0) !== 123 || l.indexOf('{', 1) >= 0 || l.indexOf('[') >= 0) return false; c++; }
    return c > 0;
  }
  function init(opts) {   // -> Promise; loads the wasm modules once. { readOnly: true } skips the zstd encoder.
    var ro = !!(opts && opts.readOnly) || !WASM['zstd-full'];   // the decoder-only build has no encoder inside
    if (S.ready && (ro || S.zfull)) return S.ready;
    var names = [ro ? 'zstd-dec' : 'zstd-full'].concat(ro ? [] : [coreName()]);
    S.ready = loadAsync(names).then(function (r) {
      if (ro) S.zdec = makeZstd(r[0]); else { S.zfull = makeZstd(r[0]); S.core = r[1]; S.sh = makeShredder(r[1]); S.zdec = S.zfull; }
      return api;
    });
    return S.ready;
  }
  // trim(): gives back the WebAssembly memory that earlier jobs grew (memory only grows; a new instance of each compiled module starts small and the old memory goes with the old instance). Call it between jobs, never during one.
  function trim() {
    dropDeltaBase();
    if (S.zfull) { S.zfull = makeZstd(loadSync('zstd-full')); S.zdec = S.zfull; } else if (S.zdec) S.zdec = makeZstd(loadSync('zstd-dec'));
    trimPacker(); arenaDrop(); WA.est = WA.want = 0;   // the fresh decoder sizes its frame buffer from the next block, not from older big ones
  }
  // the packer's memory only (the tokenizer and string dictionary, which holds most of what a pack grows): the zstd memory stays, so the next job does not grow it again.
  // Pack helpers can do this when they go idle (pool.js, _helperTrimMs); by default they keep it until they close 3 s after the last call, since growing it again cost every call 7 to 25%.
  function trimPacker() {
    if (S.idle) { clearTimeout(S.idle); S.idle = null; }
    if (S.core) { S.core = loadSync(coreName()); S.sh.rebind(S.core); }
    RS = null;   // rowscan uses the tokenizer's memory: let the old memory go with it
    dropSmallWasm();
  }
  function need(w) { if (w && !S.sh) throw new Error('LfcPack: call init() first'); if (!S.zdec) throw new Error('LfcPack: call init({readOnly:true}) or init() first'); }
  function pack(input, opts) { return packMany([{ name: null, bytes: bytesOf(input) }], packOpts(opts)); }
  // ---- row objects in, bytes out (no NDJSON text needed); packTables keeps several named tables and plain values in one file
  function rowsText(rows) { var o = new Array(rows.length), i; for (i = 0; i < rows.length; i++) o[i] = JSON.stringify(rows[i]); return o.length ? o.join('\n') + '\n' : ''; }
  // rowsBytes: the same bytes as te.encode(rowsText(rows)), from one JSON.stringify of the whole array; rowscan.wasm turns its top-level commas into line ends.
  // The text is encoded straight into the tokenizer's input buffer (memory the pack touches next anyway), so no extra memory is held.
  // Rows that JSON.stringify writes differently inside an array (undefined, functions, symbols, a toJSON that reads its key) keep the per-row path.
  var RSB64 = "AGFzbQEAAAABBgFgAn9/AAIPAQNlbnYGbWVtb3J5AgACAwIBAAQFAXABAQEGCAF/AUGAiAQLBwgBBHNjYW4AAArEAQHBAQEEfwJAIAFBf2oiAkECSQ0AQQAhA0EBIQEDQAJAAkAgACABaiIELQAAIgVBIkcNAANAAkAgACABQQFqIgVqLQAAIgRB3ABGDQAgBSEBIARBIkcNASAFIQEMAwsgAUECaiEBDAALCwJAAkACQCAFQd8BcUGlf2oOAwACAQILIANBAWohAwwCCyADQX9qIQMMAQsgBUEsRw0AIAMNACAEQQo6AABBACEDCyABQQFqIgEgAkkNAAsLIAAgAmpBCjoAAAs=", RS = null;
  function rowsBytes(rows) {
    var n = rows.length, i, r, t;
    if (!n) return new Uint8Array(0);
    for (i = 0; i < n; i++) { r = rows[i]; t = typeof r; if (t === 'undefined' || t === 'function' || t === 'symbol' || (r !== null && t === 'object' && typeof r.toJSON === 'function')) return te.encode(rowsText(rows)); }
    // the buffer may grow only as far as one block would grow it (or already is), so a big table does not leave the tokenizer holding more memory
    var j = JSON.stringify(rows), X = S.sh && S.sh.x, ip = X ? X.in_reserve(16) : 0, mem = ip ? S.sh.mem : null, room = ip ? Math.max(mem.buffer.byteLength - ip - 16, BLOCK_BYTES + (BLOCK_BYTES >> 2)) : 0, w;
    if (j.length > room || !X.in_reserve(j.length + 16)) return rowsScanJs(te.encode(j));
    w = te.encodeInto(j, new Uint8Array(mem.buffer, ip, j.length + 16));
    if (w.read < j.length) {   // not all ASCII: room for the longest UTF-8 form
      if (j.length * 3 > room || !X.in_reserve(j.length * 3 + 16)) return rowsScanJs(te.encode(j));
      w = te.encodeInto(j, new Uint8Array(mem.buffer, ip, j.length * 3 + 16));
    }
    if (!MODS['RSB64']) MODS['RSB64'] = new WebAssembly.Module(fromB64(RSB64));
    if (!RS || RS.m !== mem) RS = { m: mem, x: new WebAssembly.Instance(MODS['RSB64'], { env: { memory: mem } }).exports };
    RS.x.scan(ip, w.written);
    return new Uint8Array(mem.buffer, ip + 1, w.written - 1).slice();
  }
  function rowsScanJs(b) {   // the same scan in JavaScript (an input too big for the tokenizer buffer)
    var e = b.length - 1, d = 0, c, i;
    for (i = 1; i < e; i++) {
      c = b[i];
      if (c === 34) { for (i++; (c = b[i]) !== 34; i++) if (c === 92) i++; }
      else if (c === 123 || c === 91) d++;
      else if (c === 125 || c === 93) d--;
      else if (c === 44 && d === 0) b[i] = 10;
    }
    b[e] = 10; return b.subarray(1);
  }
  var B26 = !(typeof globalThis !== 'undefined' && globalThis.__B26 === 0);
  function packRows(rows, opts) { var po = packOpts(opts), pay, so = sortOpt(opts);
    if (so) { var sr = sortRowArray(rows, so); return addSections(packRows(sr.rows, Object.assign({}, opts, { sortBy: null, keepOrder: false, scramble: null })), [[SEC_SUMMARY, sortSection(so, rows.length, sr.keys)]]); }   // since 0.16.0: sortBy on a row array
    if (B26 && !po.exact && !po.block && !po.share && rows.length > 4096 && flatScalars(rows.length > 2048 ? rows.slice(0, 1024).concat(rows.slice(-1024)) : rows) && (pay = b18Pays(rows))) {   // B26: the row scatter checks the rest
      try { return packManyNow([{ name: null, rowsArr: rows, bytes: new Uint8Array(0) }], Object.assign({}, po, { _b26: 1, _hb: pay === 2 })); } catch (e) { if (e !== B26_BAIL) throw e; return pack(rowsBytes(rows), opts); } }
    if (!B26 && !po.exact && !po.block && !po.share && rows.length > 4096 && flatScalars(rows) && (pay = b18Pays(rows))) return packManyNow([{ name: null, rowsArr: rows, bytes: new Uint8Array(0) }], Object.assign({}, po, { _hb: pay === 2 })); return pack(rowsBytes(rows), opts); }
  // B18b gate (Chromium 156 sweep on 0.9.3, 15 files): the row path wins when the rows would make more than 16 MB of text (the text path then leaves the wasm scanner), or when fewer than 40% of the cells are strings; string-heavy tables under 16 MB pack faster through the wasm text scanner (1.1 to 1.5 times slower otherwise)
  function b18Pays(rows) { var n = rows.length, k = Math.min(1024, n), est = JSON.stringify(rows.slice(0, k)).length / k * n, i, r, c = 0, st = 0;
    if (est > 16 * 1048576) return true;
    var seen = {}, v, sk, all = 0;   // P13i: what slows the row path is many different strings (the wasm text scanner makes those faster; logs with long unique strings were 1.29-1.38x on laptop Chrome 157 and Firefox 160); repeated labels are quicker on the row path in all three engines, so the share counted is of strings seen for the first time under their key
    for (i = 0; i < Math.min(256, n); i++) { r = rows[i]; for (var q in r) { c++; v = r[q]; if (typeof v === 'string') { all++; sk = seen[q] || (seen[q] = new Map()); if (!sk.has(v)) { sk.set(v, 1); st++; } } } }
    return all >= c * 0.4 ? 2 : true; }   // B71 (part 6): the row path (with the B22 head block when the strings are mostly new) for every table that passes flatScalars; the text-path pick predates the row-loop speedups (B59-B68)
  // B18b: true when every row is a plain object whose values are strings, booleans, null or finite numbers other than -0 (so JSON.stringify would write each value as is and keep every key)
  function flatScalars(rows) { var i, r, k, v, t, P = Object.prototype; for (i = 0; i < rows.length; i++) { r = rows[i]; if (r === null || typeof r !== 'object' || Array.isArray(r)) return false; t = Object.getPrototypeOf(r); if (t !== P && t !== null) return false;
    for (k in r) { v = r[k]; t = typeof v; if (t === 'number') { if (v !== v || v === Infinity || v === -Infinity || (v === 0 && 1 / v < 0)) return false; } else if (t !== 'string' && t !== 'boolean' && v !== null) return false; } } return true; }
  function packTables(obj, opts) {
    var names = Object.keys(obj), inputs = [], i, v;
    for (i = 0; i < names.length; i++) {
      v = obj[names[i]];
      if (Array.isArray(v)) inputs.push({ name: names[i], kind: 'rows', bytes: rowsBytes(v) });
      else inputs.push({ name: names[i], kind: 'value', bytes: te.encode(JSON.stringify({ v: v === undefined ? null : v }) + '\n') });
    }
    return packMany(inputs, packOpts(opts));
  }
  // idle auto-trim: 30 s after the last pack, the packer's memory goes back (trimPacker: about 38 MB after a 66.6 MB pack, up to about 250 MB with big blocks).
  // The zstd memory stays, so reads stay fast, and trimPacker keeps the warmed-up shredder (rebind), so the next pack is not slower in Chromium or Firefox.
  var AUTO_TRIM_MS = 30000;
  function packMany(inputs, opts) {
    if (S.idle) { clearTimeout(S.idle); S.idle = null; }
    try { return packManyNow(inputs, opts); }
    finally { armTrim(); }
  }
  function armTrim() {
    if (!(AUTO_TRIM_MS > 0) || typeof setTimeout !== 'function') return;
    S.idle = setTimeout(function () { S.idle = null; trimPacker(); }, AUTO_TRIM_MS);
    if (S.idle && S.idle.unref) S.idle.unref(); // never keeps Node running
  }
  // paths: 'auto' pick from a sample: the first PATHS_SAMPLE bytes of the input packed with per-path strings everywhere and with none; the smaller wins.
  // pack() and packParallel() both pick this way before any block is made, so they write the same bytes with no second try
  var PATHS_RULE = true, PATHS_SAMPLE = 0;   // off: a 128 KB sample picked wrong on some data (see PATHS-PICK.md); the trial decides
  function samplePick(b, opts) {
    var e = b.length > PATHS_SAMPLE ? b.indexOf(10, PATHS_SAMPLE) : -1, sb = e < 0 ? b : b.subarray(0, e + 1), o = {}, k;
    for (k in opts) if (k !== 'share' && k !== '_st' && k !== 'timing' && k !== 'workers') o[k] = opts[k];
    o._pick = 1; o.paths = 'only'; var a1 = packManyNow([{ name: null, bytes: sb }], o).length;
    o.paths = false; var a0 = packManyNow([{ name: null, bytes: sb }], o).length;
    return a1 <= a0 ? 1 : 0;
  }
  function packManyNow(inputs, opts) {
    opts = opts || {}; need(true);
    var ti, b, bb = opts.blockBytes || BLOCK_BYTES, p, blocks = [], parts = [], zone = [], eqf = [], eqAny = false, off = 0, rows = 0, tail = true, nm0 = NMARK, wm0 = WMARK, w30 = W3MARK, mm0 = MMARK;
    var exact = !!opts.exact, st = opts.share && !exact ? (opts._st || sharedState()) : null, ctx = { zs: S.zfull, sh: S.sh, st: st, paths: opts.paths === 'only' ? 'only' : opts.paths !== false, pick: opts._pick }, exc = {}, spl = {}, fatal = new TextDecoder('utf-8', { fatal: true });
    var retry = [], s0, e, chunk, kind, blk, ex, fb, r0, mid;
    // paths: 'auto' (opt-in): an input of PATHS_TRY blocks or more picks the string layout of its big nested blocks from a 128 KB sample (samplePick)
    // (real FHIR records: 13% smaller and about 22% faster without per-path strings); a shorter input keeps per-path strings.
    // With PATHS_SAMPLE = 0 the first big nested block is built both ways instead (the trial, kept for comparison)
    if (ctx.pick == null && opts.paths !== 'auto' && !PATHS_RULE) ctx.pick = 1;   // without the rule the pick is opt-in: paths: 'auto'
    if (ctx.pick == null && opts.paths !== false && opts.paths !== 'only' && PATHS_RULE) ctx.pick = 2;   // since 0.4.6 by default: each big block judges by itself (dupShare), no trial
    if (ctx.pick == null && !opts._tryFirst) { for (ti = 0, mid = 0; ti < inputs.length; ti++) mid += inputs[ti].bytes.length; ctx.pick = mid < PATHS_TRY * bb ? 1 : (typeof PATHS_SAMPLE !== 'undefined' && PATHS_SAMPLE > 0 ? samplePick(inputs[0].bytes, opts) : null); mid = undefined; }
    for (ti = 0; ti < inputs.length; ti++) {
    if (inputs[ti].rowsArr) {   // B18b: row objects, in slices of about one block of text
      var RA = inputs[ti].rowsArr, est = JSON.stringify(RA.slice(0, 1024)).length / Math.min(1024, RA.length) + 1, stp = Math.max(1024, Math.floor(bb / est)), ra, sl, cnt;
      var hb0 = opts._hb && headOn(est * RA.length, bb) ? Math.max(1, Math.ceil(HEAD_BYTES / est)) : 0;   // P13i: the B22 head block for tables that took the text path before
      for (ra = 0, cnt = hb0 || stp;   /* B22 is for the text path: a head block on row saves made the first saves 1.2x slower (10 MB table, Chromium) */ ra < RA.length; ra += cnt, cnt = stp) { sl = RA.slice(ra, ra + cnt); blk = writeFlatBlock(ctx, { rowsIn: sl, sumCap: inputs.length === 1 && opts._side ? opts._side.cap : null, sumA: ra }, opts); if (!blk) return packManyNow([{ name: inputs[ti].name, bytes: rowsBytes(RA) }], opts); if (blk.rows <= B39_ROWS && ra === 0 && sl.length === RA.length && inputs.length === 1) { blk = b39Small(ctx, blk, sl, opts, st); if (blk.kind === 'r') { NMARK = nm0; WMARK = wm0; W3MARK = w30; MMARK = mm0; } }
        blocks.push(blockEntry(opts, off, blk.bytes, blk.rows, blk.kind || 'n', ti, blk.kind === 'f' ? blk.prefix : undefined)); zone.push(blk.zone);   // B55: row saves record the prefix size too, so their files get per-column checks as text saves do (B44)
 var eqb = blk.kind === 'f' ? eqOf(blk) : 0; eqf.push(eqb); if (eqb) eqAny = true; parts.push(blk.bytes); off += blk.bytes.length; rows += blk.rows; }
      tail = true; continue;
    }
    b = inputs[ti].bytes; p = 0; var hd = !opts._nohead && headOn(b.length, bb); tail = b.length === 0 || b[b.length - 1] === 10; retry.length = 0;
    while (retry.length || p < b.length) {
      if (retry.length) { r0 = retry.pop(); s0 = r0[0]; e = r0[1]; }
      else { s0 = p; e = Math.min(b.length, p + (hd ? HEAD_BYTES : bb)); hd = false; if (e < b.length) { var nl = b.indexOf(10, e); e = nl < 0 ? b.length : nl + 1; } p = e; }
      chunk = b.subarray(s0, e); kind = opts.block; blk = null; if (st) st.j = null;
      if (exact && !exactSafe(chunk, fatal)) { blk = writeRawBlock(ctx.zs, chunk, opts); blocks.push(blockEntry(opts, off, blk.bytes, blk.rows, 'r', ti)); zone.push([]); eqf.push(0); parts.push(blk.bytes); off += blk.bytes.length; rows += blk.rows; continue; }
      try {
        // auto: big blocks whose first rows are all flat objects go straight to the flat layout (it won on every flat-object set measured, and skipping the nested pass saves about 30% of pack time)
        if ((!kind || kind === 'flat') && !exact) { blk = writeFlatBlockFast(ctx, chunk, kind ? opts : Object.assign({}, opts, { noLists: true })); if (blk && blk.k67 && !kind && !(chunk.length > 262144 && looksFlat(chunk))) blk = null; if (blk) kind = 'flat'; }   // a block the fast writer kept only through the per-column fallback goes the old way when auto would have compared it with the nested layout, so the same layout wins   // auto leaves rows with list columns to the nested layout (lists read faster there); { block: 'flat' } takes them
        if (kind !== 'flat' && !kind && chunk.length > 262144 && looksFlat(chunk)) { blk = writeFlatBlock(ctx, chunk, opts); if (blk) { kind = 'flat'; } }
        else if (kind === 'flat' && !blk) blk = writeFlatBlock(ctx, chunk, opts);
        if (kind !== 'flat' || !blk) {
          blk = writeNestedBlock(ctx, chunk, opts);
          // auto: the flat layout is also tried when every row is a flat object, or when shapes are nearly all different (it then keeps nested values as JSON text, which packs far smaller)
          if (!kind && (flatSkeletons(blk.skelList) || blk.skelList.length * 4 > blk.rows)) { fb = writeFlatBlock(ctx, chunk, opts); if (fb && fb.bytes.length < blk.bytes.length + (blk.gnew || 0) / 2) { if (st) sharedUndo(st); blk = fb; } }   // with shared tables, the nested block also pays for about half the raw size of the strings it moved to the shared tables
        }
      } catch (err) {   // a block over the wasm limits (rows, numbers, strings, bytes) is cut in two at a line end and both halves are tried again
        if (st) sharedUndo(st);
        mid = /capacity|too large/.test(String(err && err.message)) ? b.indexOf(10, s0 + ((e - s0) >> 1)) : -1;
        if (mid < 0 || mid + 1 >= e) throw err;
        retry.push([mid + 1, e], [s0, mid + 1]); continue;
      }
      if (!exact && s0 === 0 && e === b.length && inputs.length === 1 && !retry.length) { blk = b39Small(ctx, blk, chunk, opts, st); if (blk.kind === 'r') { NMARK = nm0; WMARK = wm0; W3MARK = w30; MMARK = mm0; } }
      if (exact) { ex = exceptionsOf(blk, chunk, blk.kind || 'n'); if (ex) { if (ex.raw.length) exc[blocks.length] = ex.raw; if (ex.spell.length) spl[blocks.length] = ex.spell; } }
      blocks.push(blockEntry(opts, off, blk.bytes, blk.rows, blk.kind || 'n', ti, blk.kind === 'f' ? blk.prefix : undefined)); zone.push(blk.zone); var eqb = blk.kind === 'f' ? eqOf(blk) : 0; eqf.push(eqb); if (eqb) eqAny = true; parts.push(blk.bytes);
      off += blk.bytes.length; rows += blk.rows;
    }
    }
    if (opts._eqout) for (var eqi = 0; eqi < eqf.length; eqi++) opts._eqout.push(eqf[eqi]);   // a helper's run: the caller joins the filters
    var eqs = null; if (eqAny && blocks.length > 1) { var eqr = eqRegion(eqf), eqz = S.zfull.compress(eqr, 3), eqn = 0; if (eqz.length < eqr.length) { eqn = eqr.length; eqr = eqz; } parts.push(eqr); eqs = { id: SEC_EQF, flags: 0, payload: te.encode(JSON.stringify([off, eqr.length, crcJS(eqr, 0), eqn])) }; }   // NX A
    var secs = [
      { id: SEC_HEADER, flags: 1, payload: te.encode(JSON.stringify(inputs[0].name === null ? { rows: rows, blocks: blocks.length, writer: 'lfc-pack 0.1.5' } : { rows: rows, blocks: blocks.length, writer: 'lfc-pack 0.1.1', tables: inputs.map(function (x) { return [x.name, x.kind]; }) })) },
      { id: SEC_BLOCKS, flags: 1, payload: te.encode(JSON.stringify(blocks)) },
      { id: SEC_ZONE, flags: 0, payload: te.encode(JSON.stringify(zone)) },
      { id: SEC_FLAGS, flags: 1, payload: te.encode(JSON.stringify({ exact: exact, tail: tail })) }
    ];
    if (blocks.length === 1 && rows < 100 && !opts._piece) secs.splice(2, 1);   // B39: a one-block table under 100 rows skips the zone maps (60-200 bytes; with one block they never skip anything)
    if (eqs) secs.push(eqs);
    secs = secs.concat(metaSecs(opts));
    if (st && !opts._st && st.used) secs.push(sharedSection(st));
    if (exact && Object.keys(exc).length) secs.push(excSection(exc));
    if (exact && Object.keys(spl).length) secs.push(spellSection(spl));
    parts.push(writeFooter(S.zfull, secs, true, MMARK > mm0 ? 5 : W3MARK > w30 ? 3 : WMARK > wm0 ? 2 : NMARK > nm0 ? 1 : 0));
    if (opts._tryFirst) opts._picked = ctx.pick;
    return concat(parts);
  }
  function sharedSection(st) { return { id: SEC_SHARED, flags: 1, payload: te.encode(JSON.stringify({ v: 1, s: st.s, k: st.k })) }; }
  // ---- byte-exact switch: rows whose canonical text differs from the input line keep their original bytes (section 9, the raw-line store)
  function exactSafe(chunk, fatal) {   // blank lines, carriage returns and invalid UTF-8 cannot be told apart from rows: those blocks are kept whole
    if (chunk.indexOf(13) >= 0) return false;
    var i = 0, n = chunk.length; if (n && chunk[0] === 10) return false;
    for (; (i = chunk.indexOf(10, i)) >= 0; i++) if (chunk[i + 1] === 10) return false;
    try { fatal.decode(chunk); } catch (e) { return false; }
    return true;
  }
  function lineSpans(chunk) {
    var out = [], p = 0, e; while (p < chunk.length) { e = chunk.indexOf(10, p); if (e < 0) e = chunk.length; out.push([p, e]); p = e + 1; } return out;
  }
  function exceptionsOf(blk, chunk, kind) {   // read the block back and compare each row's canonical text with its input line
    var rows = (kind === 'f' ? makeFlatReader(S.zdec) : makeNestedReader(S.zdec, null)).readBlock(blk.bytes), sp = lineSpans(chunk), list = [], i, line;
    if (rows.length !== sp.length) throw new Error('row count mismatch while checking exactness');
    var spells = [];
    for (i = 0; i < rows.length; i++) {
      line = chunk.subarray(sp[i][0], sp[i][1]); var txt = null; try { txt = JSON.stringify(rows[i]); } catch (e) { txt = null; }
      if (txt === null) { list.push([i, line]); continue; }
      var lt = td.decode(line); if (lt === txt) continue;
      var sw = spellDiff(txt, lt); if (sw) spells.push([i, sw]); else list.push([i, line]);
    }
    return list.length || spells.length ? { raw: list, spell: spells } : null;
  }
  // the line differs from the canonical text only in how some numbers are written: -> [[tokenIndex, spelledText], ...], else null
  function spellDiff(canon, line) {
    var a = numTokens(canon), b = numTokens(line), k, p = 0, q = 0, out = [];
    if (a.length !== b.length) return null;
    for (k = 0; k < a.length; k++) {
      if (canon.slice(p, a[k][0]) !== line.slice(q, b[k][0])) return null;
      var ct = canon.slice(a[k][0], a[k][1]), lt2 = line.slice(b[k][0], b[k][1]);
      if (ct !== lt2) out.push([k, lt2]);
      p = a[k][1]; q = b[k][1];
    }
    if (canon.slice(p) !== line.slice(q) || !out.length) return null;
    return respell(canon, out) === line ? out : null;
  }
  function spellSection(sp) {
    return { id: SEC_SPELL, flags: 1, payload: te.encode(JSON.stringify(sp)) };
  }
  function excSection(exc) {
    var idx = {}, parts = [], k;
    for (k in exc) { idx[k] = exc[k].map(function (x) { parts.push(x[1]); return [x[0], x[1].length]; }); }
    var hb = te.encode(JSON.stringify(idx));
    return { id: SEC_RAW, flags: 1, payload: concat([u32le(hb.length), hb].concat(parts)) };
  }
  // ---- number spellings (section 15): a row whose text differs from the canonical text only in how some numbers are written (0.0, 1E5, 1.50)
  var RX_NUMTOK = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  function numTokens(text) {   // -> [[start, end], ...] of the number tokens outside strings, left to right
    var out = [], i = 0, n = text.length, c, m;
    while (i < n) {
      c = text.charCodeAt(i);
      if (c === 34) { i++; while (i < n && text.charCodeAt(i) !== 34) i += text.charCodeAt(i) === 92 ? 2 : 1; i++; }
      else if (c === 45 || (c >= 48 && c <= 57)) { RX_NUMTOK.lastIndex = i; m = RX_NUMTOK.exec(text); if (!m) { i++; continue; } out.push([i, i + m[0].length]); i += m[0].length; }
      else i++;
    }
    return out;
  }
  function respell(canon, spells) {   // spells: [[tokenIndex, text], ...]
    var toks = numTokens(canon), rep = {}, out = '', p = 0, k;
    for (k = 0; k < spells.length; k++) rep[spells[k][0]] = spells[k][1];
    for (k = 0; k < toks.length; k++) { out += canon.slice(p, toks[k][0]) + (rep[k] !== undefined ? rep[k] : canon.slice(toks[k][0], toks[k][1])); p = toks[k][1]; }
    return out + canon.slice(p);
  }
  function readSpell(b) {   // -> { blockIndex: { row: spells } }
    if (!b) return {};
    var raw = JSON.parse(tdr.decode(b)), out = {}, k, i;
    for (k in raw) { out[k] = {}; for (i = 0; i < raw[k].length; i++) out[k][raw[k][i][0]] = raw[k][i][1]; }
    return out;
  }
  function readExc(b) {
    if (!b) return {};
    var hl = rd32(b, 0), idx = JSON.parse(tdr.decode(b.subarray(4, 4 + hl))), p = 4 + hl, out = {}, k, i;
    for (k in idx) { out[k] = {}; for (i = 0; i < idx[k].length; i++) { out[k][idx[k][i][0]] = b.subarray(p, p + idx[k][i][1]); p += idx[k][i][1]; } }
    return out;
  }
  // raw block (kind 'r'): the block text as one zstd frame; used by the byte-exact switch for text that is not plain rows
  function writeRawBlock(zs, chunk, opts) {
    var z = zs.compress(chunk, opts.level == null ? 3 : opts.level), n = 0, i = 0;
    for (; (i = chunk.indexOf(10, i)) >= 0; i++) n++;
    if (chunk.length && chunk[chunk.length - 1] !== 10) n++;
    return { bytes: concat([u32le(chunk.length), z]), rows: n };
  }
  // B39 (research): the only block of a table of at most B39_ROWS rows (flat or nested) is stored as a raw block (the row text in one zstd frame) when that is smaller: under about 20-50 rows the per-column description and frames cost more than they save
  var B39_ROWS = 32, B39_LEVEL = 3;
  function b39Small(ctx, blk, text, opts, st) {
    if (opts._piece || opts.block || st || !blk || ((blk.kind || 'n') !== 'f' && (blk.kind || 'n') !== 'n') || blk.rows > B39_ROWS) return blk;
    // the raw text keeps every row's keys in the block's key order (first seen), so rows read back exactly as the flat block gives them (key order included);
    // a row already in that order keeps its own text (or JSON.stringify for row input), only rows in another order are written again (text rows with an integer-like key too: JavaScript lists those first, and the text must read back in that order)
    var isText = typeof text === 'string' || ArrayBuffer.isView(text), src = isText ? tdr.decode(text).split('\n').filter(function (l) { return l.trim(); }) : null, rows = isText ? src.map(function (l) { return JSON.parse(l); }) : text, K = [], seen = Object.create(null), i, k, j, q, lines = new Array(rows.length);
    var bad = [], v, p;   // one pass: the key order (first seen, positions in seen), and the rows whose text must be written again (another key order; for row input also -0, Infinity, NaN or an object value, which JSON.stringify would not keep)
    for (i = 0; i < rows.length; i++) { var r = rows[i], last = -1, ok = true; if (!r || typeof r !== 'object' || Array.isArray(r)) return blk;
      for (k in r) { if (k === '__proto__') return blk; if (isText && ok && k.charCodeAt(0) < 58 && /^(0|[1-9][0-9]*)$/.test(k)) ok = false; p = seen[k]; if (p === undefined) { p = seen[k] = K.length; K.push(k); } if (p < last) ok = false; last = p;
        if (!isText) { v = r[k]; if (typeof v === 'number' ? (v === 0 && 1 / v < 0) || v !== v || v === Infinity || v === -Infinity : v !== null && typeof v === 'object') ok = false; } }
      if (ok) lines[i] = isText ? src[i] : JSON.stringify(r); else bad.push(i); }
    for (q = 0; q < bad.length; q++) { i = bad[q]; var r = rows[i];
      var parts = []; for (j = 0; j < K.length; j++) if (Object.prototype.hasOwnProperty.call(r, K[j]) && r[K[j]] !== undefined) { var jv = b39Json(r[K[j]]); if (jv === null) return blk; parts.push(JSON.stringify(K[j]) + ':' + jv); }
      lines[i] = '{' + parts.join(',') + '}'; }
    var raw = writeRawBlock(ctx.zs, te.encode(lines.join('\n') + '\n'), opts.level == null ? Object.assign({}, opts, { level: B39_LEVEL }) : opts);   // level 3: level 19 made tiny saves 4 to 17 times slower in browsers
    return raw.rows === blk.rows && raw.bytes.length < blk.bytes.length ? { bytes: raw.bytes, rows: raw.rows, kind: 'r', zone: [] } : blk;
  }
  function b39Json(v) {   // JSON text that parses back to the same value, -0 included; null (skip the raw block) for a number JSON cannot hold
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : isFinite(v) ? JSON.stringify(v) : null;
    if (v && typeof v === 'object') { var p = [], q, x;
      if (Array.isArray(v)) { for (q = 0; q < v.length; q++) { x = b39Json(v[q]); if (x === null) return null; p.push(x); } return '[' + p.join(',') + ']'; }
      for (q in v) if (Object.prototype.hasOwnProperty.call(v, q) && v[q] !== undefined) { x = b39Json(v[q]); if (x === null) return null; p.push(JSON.stringify(q) + ':' + x); } return '{' + p.join(',') + '}'; }
    return v === undefined ? null : JSON.stringify(v);
  }
  // B39: unpackColumns on a raw block builds the same column form a flat block gives: Int32Array or Float64Array for number-only keys, a plain array otherwise, and a presence bitmap when some rows lack the key
  function b39Cols(rows, want) {
    var keys = [], seen = {}, i, k, j, n = rows.length, cols = {}, present = {};
    for (i = 0; i < n; i++) for (k in rows[i]) if (!seen[k] && (!want || want[k])) { seen[k] = 1; keys.push(k); }
    for (j = 0; j < keys.length; j++) { k = keys[j]; var v = [], pr = new Uint8Array((n + 7) >> 3), all = true, num = true, int = true, x;
      for (i = 0; i < n; i++) { if (Object.prototype.hasOwnProperty.call(rows[i], k)) { x = rows[i][k]; pr[i >> 3] |= 1 << (i & 7); v.push(x); if (typeof x !== 'number') num = false; else if (!(x === (x | 0)) || Object.is(x, -0)) int = false; } else all = false; }
      cols[k] = num && v.length ? (int ? Int32Array.from(v) : Float64Array.from(v)) : v; if (!all) present[k] = pr; }
    return { n: n, keys: keys, cols: cols, present: present };
  }
  function nestedRowsOf(file, i, want) { if (!file._nr) file._nr = makeNestedReader(S.zdec, sharedOf(file)); return file._nr.readBlock(blockBytes(file, i), want); }   // a nested block's rows, for the column reads (their own reader: no arena)
  function readRawBlock(zs, bytes) { return zs.decompress(bytes.subarray(4), rd32(bytes, 0)); }
  function unpackText(bytes) {   // -> Uint8Array: the NDJSON text. Byte-for-byte the input when the file was packed with { exact: true }; canonical JSON text per row otherwise
    var file = openFile(bytes), rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))), rf = arenaReader(makeFlatReader(arenaZs(S.zdec))), flags = jsonSec(file.footer.sec[SEC_FLAGS]) || {}, exc = readExc(file.footer.sec[SEC_RAW]), spell = readSpell(file.footer.sec[SEC_SPELL]), sp, parts = [], i, j, rows, ex, last, nl = new Uint8Array([10]);
    for (i = 0; i < file.blocks.length; i++) {
      var kind = file.blocks[i][4], bb = blockBytes(file, i);
      if (kind === 'r') { parts.push(readRawBlock(S.zdec, bb)); continue; }
      rows = (kind === 'f' ? rf : rn).readBlock(bb); ex = exc[i] || {}; sp = spell[i] || {}; last = 0;
      var buf = []; for (j = 0; j < rows.length; j++) { if (ex[j]) { if (buf.length) { parts.push(te.encode(buf.join('\n') + '\n')); buf = []; } parts.push(ex[j], nl); } else { buf.push(sp[j] ? respell(JSON.stringify(rows[j]), sp[j]) : JSON.stringify(rows[j])); if (buf.length >= 1024) { parts.push(te.encode(buf.join('\n') + '\n')); buf = []; } } } if (buf.length) parts.push(te.encode(buf.join('\n') + '\n'));   // text for 1,024 rows is encoded in one call (was one encode and two parts per row: 1,043 ms to 475 ms for 200,000 log rows in Chromium)
    }
    var out = concat(parts); if (flags.tail === false && out.length && file.blocks[file.blocks.length - 1][4] !== 'r') out = out.subarray(0, out.length - 1);
    return out;
  }
  function openFile(bytes) {
    need(false); bytes = bytesOf(bytes);
    var f = readFooter(S.zdec, bytes), blocks = jsonSec(f.sec[SEC_BLOCKS]);
    if (!blocks) throw new Error('damaged file: block table missing');
    return { bytes: bytes, footer: f, blocks: blocks, header: jsonSec(f.sec[SEC_HEADER]), zone: jsonSec(f.sec[SEC_ZONE]), meta: jsonSec(f.sec[SEC_META]) };
  }
  // the shared tables of nested blocks (section 16, written with { share: true }), parsed once per opened file; null when the file has none
  function sharedOf(file) {
    if (file.shared !== undefined) return file.shared;
    var t = jsonSec(file.footer.sec[SEC_SHARED]) || null, i;
    if (t) {
      if (!Array.isArray(t.s) || !Array.isArray(t.k)) throw new Error('damaged file: shared tables');
      for (i = 0; i < t.s.length; i++) if (typeof t.s[i] !== 'string') throw new Error('damaged file: shared tables');
      for (i = 0; i < t.k.length; i++) if (typeof t.k[i] !== 'string') throw new Error('damaged file: shared tables');
    }
    return (file.shared = t);
  }
  // pack options: { access: 'random' } is the read-friendly preset (256 KB blocks of input and shared tables, so that reading a few rows decodes little; per-path strings are on by default anyway); options given next to it win
  function packOpts(opts) {
    opts = opts || {};
    if (opts.access === undefined || opts.access === 'whole') return opts;
    if (opts.access !== 'random') throw new Error('LfcPack: access must be \'random\' or \'whole\'');
    var o = {}, k; for (k in opts) o[k] = opts[k];
    if (o.blockBytes === undefined) o.blockBytes = 262144;
    if (o.share === undefined) o.share = true;
    return o;
  }
  // block checksum: the CRC-32 loop inside the zstd WebAssembly module when it is loaded (slicing by 8; both the full and the read-only build have it); the plain JavaScript loop otherwise or for small blocks
  function crcOf(x) { return S.zdec && S.zdec.crc32 && x.length >= 4096 ? S.zdec.crc32(x) : crcJS(x, 0); }
  var RX_X64 = /^[0-9a-f]{16}$/;
  // block table entry: [offset, length, crc32, rows, kind, table] and, with { check: 'xxh64' } (needs init()), a seventh item: the XXH64 of the block as 16 hex digits, and for flat blocks an eighth: [length of the part before the column frames, its XXH64]
  function blockEntry(opts, off, bytes, rows, kind, ti, prefix) {
    var e = [off, bytes.length, crcOf(bytes), rows, kind, ti];
    if (chkX(opts) && (S.zdec && S.zdec.xxh64 || (opts && opts.check === 'xxh64'))) { if (!S.zdec || !S.zdec.xxh64) throw new Error('LfcPack: check xxh64 needs init() first'); e.push(hash(bytes, 'xxh64')); if (typeof prefix === 'number') e.push([prefix, hash(bytes.subarray(0, prefix), 'xxh64')]); }
    return e;
  }
  // flat block read for some columns only: when the block table has item 8 and the prefix checks out, the block is not checked as a whole (flatFrames checks the wanted columns); null otherwise
  function partialBytes(file, i) {
    var b = file.blocks[i], q = b[7], x = file.bytes.subarray(b[0], b[0] + b[1]);
    if (b[4] !== 'f' || !Array.isArray(q) || typeof q[0] !== 'number' || typeof q[1] !== 'string' || !RX_X64.test(q[1]) || !S.zdec || !S.zdec.xxh64 || q[0] < 0 || q[0] > b[1] || b[0] + b[1] > file.footer.bodyEnd) return null;
    if (hash(x.subarray(0, q[0]), 'xxh64') !== q[1]) throw new Error('block ' + i + ' checksum mismatch');
    return x;
  }
  function blockBytes(file, i) {
    var b = file.blocks[i], x = file.bytes.subarray(b[0], b[0] + b[1]);
    if (b[0] + b[1] > file.footer.bodyEnd) throw new Error('block ' + i + ' out of range');
    if (typeof b[6] === 'string' && RX_X64.test(b[6]) && S.zdec && S.zdec.xxh64 ? hash(x, 'xxh64') !== b[6] : crcOf(x) !== b[2]) throw new Error('block ' + i + ' checksum mismatch');
    return x;
  }
  function rawRows0(x) { return x.split('\n').filter(function (l) { return l.trim(); }).map(function (l) { return JSON.parse(l); }); }
  // NX B: a raw block whose text has no backslash writes every string as itself, so a string value whose JSON text is absent is in no row
  function rawMiss(tx, eq) { if (tx.indexOf('\\') >= 0) return false; var vs = eq.anyOf || [eq.value], i, t; for (i = 0; i < vs.length; i++) { if (typeof vs[i] !== 'string') return false; t = JSON.stringify(vs[i]); if (t.indexOf('\\') >= 0 || tx.indexOf(t) >= 0) return false; } return true; }
  function rawRows(t) { return tdr.decode(t).split('\n').filter(function (l) { return l.trim(); }).map(function (l) { return JSON.parse(l); }); }
  // zone maps: a block is skipped when the number column for opts.range.key has no value inside [min, max]
  function blockMayMatch(file, i, range) {
    if (!range || !file.zone || !file.zone[i]) return true;
    var h = fnvStr('.' + range.key), z = file.zone[i], q;
    for (q = 0; q < z.length; q++) if (z[q][0] === h) return !(z[q][2] < range.min || z[q][1] > range.max);
    return true;
  }
  function blockInside(file, i, range) {   // every number under range.key in block i is inside [min, max] (zone map), so no row-by-row test is worth making before the rows
    if (!file.zone || !file.zone[i]) return false;
    var h = fnvStr('.' + range.key), z = file.zone[i], q;
    for (q = 0; q < z.length; q++) if (z[q][0] === h) return z[q][1] >= range.min && z[q][2] <= range.max;
    return false;
  }
  function keepRows(rows, range) {
    if (!range) return rows;
    var out = [], i, v; for (i = 0; i < rows.length; i++) { v = rows[i][range.key]; if (typeof v === 'number' && v >= range.min && v <= range.max) out.push(rows[i]); }
    return out;
  }
  function projectRows(rows, want) {
    var out = new Array(rows.length), i, k, o; for (i = 0; i < rows.length; i++) { o = {}; for (k in want) if (Object.prototype.hasOwnProperty.call(rows[i], k)) setKey(o, k, rows[i][k]); out[i] = o; }
    return out;
  }
  // ---- frame arena (main-thread reads): a block's decompressed frames go into one kept buffer, used again by the next block and the next call, instead of a fresh copy per frame.
  // Fresh memory costs a first write (about 0.7 ms per MB) and garbage; the rows never point into frames, so the next block may overwrite them. Helpers and unpackColumns keep owned copies.
  // When a block needs more than the buffer holds, the rest of it gets plain copies and the next block gets a bigger buffer. Dropped 4 s after the last read, and by trim().
  var ARENA = { buf: null, at: 0, want: 0, drop: null }, ARENA_ON = true, ARENA_MS = 4000;
  function arenaDrop() { if (ARENA.drop) { clearTimeout(ARENA.drop); ARENA.drop = null; } ARENA.buf = null; ARENA.at = ARENA.want = 0; }
  function arenaReset() {
    if (ARENA.want > (ARENA.buf ? ARENA.buf.byteLength : 0)) ARENA.buf = new ArrayBuffer(Math.ceil(ARENA.want * 1.25 / 65536) * 65536);
    ARENA.at = 0; ARENA.want = 0;
    if (ARENA.drop) clearTimeout(ARENA.drop);
    if (typeof setTimeout === 'function') { ARENA.drop = setTimeout(arenaDrop, ARENA_MS); if (ARENA.drop && ARENA.drop.unref) ARENA.drop.unref(); }
  }
  // W-arena (research): frames decompress straight into the decoder's own output buffer, one after another, so the JavaScript arena and its copy go away.
  // A block reserves the input buffer at the block's compressed length (no frame can be longer) and the output buffer at the largest block seen (x1.25).
  // If a frame would not fit, or the wasm memory moved (a view over the old memory would be stale), the block starts again after a bigger reserve.
  var WA = { at: 0, want: 0, est: 0, buf: null, restarts: 0, moved: 0, over: 0 }, WA_ON = !(typeof process !== 'undefined' && !!process.env && process.env.LFC_WA === '0'), WA_RESTART = { wa: 1 };
  function waZs(zs) {
    var z = Object.create(zs);
    z.decompress = z.decompressView = function (src, outLen) {
      if (outLen == null) outLen = zs.contentSize(src); if (outLen < 0) throw new Error('zstd: unknown content size');
      var at = (WA.at + 7) & ~7; WA.at = at + outLen; if (WA.at > WA.want) WA.want = WA.at;
      if (WA.at > zs.outCap()) { WA.over = 1; throw WA_RESTART; }
      var v = zs.decompressAt(src, outLen, at);
      if (zs.memBuf() !== WA.buf) { WA.moved++; throw WA_RESTART; }
      return v;
    };
    return z;
  }
  function waRun(zs, bytes, fn) {
    var t; for (t = 0; t < 8; t++) {
      var need = Math.max(WA.est, Math.ceil(WA.want * 1.25)); zs.reserve(bytes ? bytes.length : 0, need);
      WA.buf = zs.memBuf(); WA.at = 0; WA.want = 0; WA.over = 0;
      try { return fn(); } catch (e) { if (e !== WA_RESTART) throw e; WA.restarts++; if (WA.over) WA.est = Math.max(need * 2, Math.ceil(WA.want * 1.25), bytes ? Math.ceil(bytes.length * 1.5) : 0); }
    }
    throw new Error('LfcPack: block too big for the frame buffer');
  }
  function arenaZs(zs, small) {
    if (WA_ON && small) return waZs(zs);
    if (!ARENA_ON) return zs;
    var z = Object.create(zs);
    z.decompress = function (src, outLen) {
      var v = zs.decompressView(src, outLen), n = v.length, at = (ARENA.at + 7) & ~7;   // 8-byte steps: frames are read as 16-, 32- and 64-bit arrays in place
      ARENA.want = at + n;
      if (!ARENA.buf || at + n > ARENA.buf.byteLength) { ARENA.at = at + n; return v.slice(); }
      var out = new Uint8Array(ARENA.buf, at, n); out.set(v); ARENA.at = at + n; return out;
    };
    return z;
  }
  function keepKeys(r, want) { if (!r || typeof r !== 'object') return r; var o = {}, k; for (k in r) if (Object.prototype.hasOwnProperty.call(r, k) && Object.prototype.hasOwnProperty.call(want, k)) o[k] = r[k]; return o; }   // block(i, { rows, keys }) on raw and nested blocks
  function arenaReader(rd, small) {   // each block starts at the front of the buffer again
    if (WA_ON && small) {
      var w = Object.create(rd), zs = S.zdec;
      w.readBlock = function (a, b, c) { return waRun(zs, a, function () { return rd.readBlock(a, b, c); }); };
      if (rd.readRange) w.readRange = function (a, b, c) { return waRun(zs, a, function () { return rd.readRange(a, b, c); }); };
      if (rd.readSel) w.readSel = function (a, b, c, d, e, f) { return waRun(zs, a, function () { return rd.readSel(a, b, c, d, e, f); }); };
      if (rd.readPos) w.readPos = function (a, b, c, d, e, f) { return waRun(zs, a, function () { return rd.readPos(a, b, c, d, e, f); }); };
      if (rd.readRows) w.readRows = function (a, b, c, d) { return waRun(zs, a, function () { return rd.readRows(a, b, c, d); }); };
      if (rd.readEq) w.readEq = function (a, b, c, d, e, f, g) { return waRun(zs, a, function () { return rd.readEq(a, b, c, d, e, f, g); }); };
      return w;
    }
    if (!ARENA_ON) return rd;
    var r = Object.create(rd);
    r.readBlock = function (a, b, c) { arenaReset(); return rd.readBlock(a, b, c); };
    if (rd.readRange) r.readRange = function (a, b, c) { arenaReset(); return rd.readRange(a, b, c); };
    if (rd.readSel) r.readSel = function (a, b, c, d, e, f) { arenaReset(); return rd.readSel(a, b, c, d, e, f); };
    if (rd.readPos) r.readPos = function (a, b, c, d, e, f) { arenaReset(); return rd.readPos(a, b, c, d, e, f); };
    if (rd.readRows) r.readRows = function (a, b, c, d) { arenaReset(); return rd.readRows(a, b, c, d); };
    if (rd.readEq) r.readEq = function (a, b, c, d, e, f, g) { arenaReset(); return rd.readEq(a, b, c, d, e, f, g); };
    return r;
  }
  // unpack(bytes, { keys: ['ts', 'ms'], range: { key: 'ts', min: 10, max: 20 } }): only those keys, only rows whose number is in range; blocks outside the range are never decoded
  function unpack(bytes, opts) {   // -> array of row objects
    var f0 = openFile(bytes);
    if (f0.footer.sec[SEC_DELTA]) { if (opts && (opts.equals || opts.range || opts.keys || opts.lazy)) throw new Error('LfcPack: a delta file reads whole (no equals, range, keys or lazy): rebuild the rows with unpackTables(file, { base }) first'); var dt = unpackDelta(bytes, opts), dn, dr = []; for (dn in dt) if (Array.isArray(dt[dn])) for (var di = 0; di < dt[dn].length; di++) dr.push(dt[dn][di]); return dr; }   // a delta: the rows of its tables, with { base }
    if (opts && opts.original) { var sc0 = scrambleOf(f0); if (sc0) { if (opts.range || opts.equals || opts.positions || opts.table) throw new Error('LfcPack: original: true reads the whole table (no range, equals, positions or table)'); return unscramble(unpack(bytes, Object.assign({}, opts, { original: null, from: null, count: null })), sc0); } }   // since 0.18.0
    var ri = rowIndexOf(f0), want = null;   // since 0.16.0: a keepOrder file hides its row-position column unless asked for it by name; { original: true } gives the rows in the order they were saved in
    if (ri) { if (opts && opts.original && ri.key) return originalRows(bytes, ri, opts); if (opts && opts.original) opts = Object.assign({}, opts, { original: null }); if (ri.keys && !(opts && opts.keys)) { if (opts) opts = Object.assign({}, opts, { keys: ri.keys }); else { want = {}; for (var wi = 0; wi < ri.keys.length; wi++) want[ri.keys[wi]] = 1; } } }
    else if (opts && opts.original) opts = Object.assign({}, opts, { original: null });
    if (opts) return unpackSome(bytes, opts);
    var file = f0, rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))), rf = arenaReader(makeFlatReader(arenaZs(S.zdec))), out = [], i, r, j, kd;
    for (i = 0; i < file.blocks.length; i++) { kd = file.blocks[i][4]; r = kd === 'r' ? rawRows(readRawBlock(S.zdec, blockBytes(file, i))) : (kd === 'f' ? rf : rn).readBlock(blockBytes(file, i), want); for (j = 0; j < r.length; j++) out.push(r[j]); }
    return out;
  }
  // { original: true } on a keepOrder file: the rows (keys as asked, without the row-position column), each put back at the position its row-position value names
  function originalRows(bytes, ri, opts) {
    if (opts.range || opts.equals || opts.positions || opts.table) throw new Error('LfcPack: original: true reads the whole table (no range, equals, positions or table)');
    var o = Object.assign({}, opts, { original: null, from: null, count: null }), rows = unpack(bytes, o.keys || o.rows ? o : (ri.keys ? { keys: ri.keys } : undefined)), bl = unpackColumns(bytes, { keys: [ri.key] }), out = new Array(rows.length), q = 0, b, c, i, p;
    if (!(o.keys && o.keys.indexOf(ri.key) >= 0) && rows.length && Object.prototype.hasOwnProperty.call(rows[0], ri.key)) for (i = 0; i < rows.length; i++) delete rows[i][ri.key];
    for (b = 0; b < bl.length; b++) { c = bl[b].cols[ri.key]; for (i = 0; i < bl[b].n; i++) { p = c[i]; if (!(p >= 0 && p < out.length) || out[p] !== undefined) throw new Error('LfcPack: the row-position column ' + ri.key + ' is damaged (row ' + q + ')'); out[p] = rows[q++]; } }
    if (q !== rows.length) throw new Error('LfcPack: the row-position column ' + ri.key + ' does not cover every row');
    return out;
  }
  // equality reads: unpack(file, { equals: { key, value }, keys?, cache? }) -> the rows whose value under key is === value (a missing key never matches null), with the same rows and key order as unpack(file).filter(...)
  // cache: true keeps, between queries on the same file bytes, each touched block's parsed frames, decoded columns and one code per row for the asked key; kept bytes are counted and the least recently used blocks go first once they pass EQ_LIMIT (clearCache() drops all)
  var EQ_CACHE = new WeakMap(), EQ_LRU = new Map(), EQ_LIMIT = 67108864, EQ_TOTAL = 0, EQ_ID = 0;
  function eqSize(bc) {   // an estimate of the bytes one block's cache holds
    var t = 0, j, k, v, F = bc.F;
    if (!F) return 0;
    if (F.pl) t += F.pl.length;
    for (j = 0; j < F.cols.length; j++) { var c = F.cols[j]; if (c && c.one) for (k in c.one) if (c.one[k] && c.one[k].length) t += c.one[k].length; }
    for (j = 0; j < bc.vals.length; j++) { v = bc.vals[j]; if (v) t += v.byteLength !== undefined ? v.byteLength : v.length * 8; }
    for (k in bc) if (k.charAt(0) === 'k' && bc[k] && bc[k].row) { v = bc[k].row; t += v.byteLength !== undefined ? v.byteLength : v.length * 8; if (bc[k].lm) t += bc[k].lm.size * 48; }
    return t;
  }
  function eqTouch(ent, bc) {   // count this block's cache, mark it most recently used, evict the oldest while over the limit (a block bigger than the limit is not kept)
    var sz = eqSize(bc), old = ent.size, k, e;
    EQ_TOTAL += sz - old; ent.size = sz; EQ_LRU.delete(ent.id); EQ_LRU.set(ent.id, ent);
    for (k of EQ_LRU.keys()) {
      if (EQ_TOTAL <= EQ_LIMIT) break;
      e = EQ_LRU.get(k); EQ_LRU.delete(k); EQ_TOTAL -= e.size; delete e.EC[e.ck];
    }
  }
  function clearCache() { EQ_LRU.forEach(function (e) { delete e.EC[e.ck]; }); EQ_LRU.clear(); EQ_TOTAL = 0; }
  function cacheLimit(n) { if (n !== undefined) { EQ_LIMIT = Math.max(0, +n || 0); eqTouchAll(); } return EQ_LIMIT; }
  function eqTouchAll() { var k, e; for (k of EQ_LRU.keys()) { if (EQ_TOTAL <= EQ_LIMIT) break; e = EQ_LRU.get(k); EQ_LRU.delete(k); EQ_TOTAL -= e.size; delete e.EC[e.ck]; } }
  function cacheBytes() { return EQ_TOTAL; }
  var EQF_CACHE = new WeakMap();
  function eqfOf(arg, file) {   // NX A: the block filters (section 18), parsed once per file bytes
    var k = arg !== null && typeof arg === 'object' ? arg : null, v = k ? EQF_CACHE.get(k) : undefined;
    if (v === undefined) { var q = file.footer.sec[SEC_EQF] ? jsonSec(file.footer.sec[SEC_EQF]) : null, rg; v = null;
      if (Array.isArray(q) && q[0] >= 0 && q[0] + q[1] <= file.footer.bodyEnd) { rg = file.bytes.subarray(q[0], q[0] + q[1]); if (crcJS(rg, 0) === q[2]) { try { v = eqRegionRead(q[3] ? S.zdec.decompress(rg, q[3]).slice() : rg); } catch (e) { v = null; } } }   // damaged filters: read without them
      if (k) EQF_CACHE.set(k, v); }
    return v;
  }
  function unpackEq(bytes, opts) {
    var file = openFile(bytes), rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))), rf = arenaReader(makeFlatReader(arenaZs(S.zdec))), out = [], i, j, r, kd, want = null, eq = opts.equals, evOk = !eq.anyOf || NX_C === 'on', ev = eq.anyOf && NX_C === 'on' ? new AnyOf(eq.anyOf) : eq.value, mode = opts._eq || 'codes', useCache = !eq.anyOf && !!opts.cache && mode === 'codes' && bytes !== null && typeof bytes === 'object';
    if (opts.keys) { want = {}; for (i = 0; i < opts.keys.length; i++) want[opts.keys[i]] = 1; want[eq.key] = 1; }
    var EQF = evOk && file.blocks.length > 1 ? eqfOf(bytes, file) : null; var EQN = EQF ? eqNeedles(ev) : null;
    for (i = 0; i < file.blocks.length; i++) {
      if (opts.table != null && (file.blocks[i][5] || 0) !== opts.table) continue;
      kd = file.blocks[i][4]; r = null;
      if (kd === 'f' && EQF && EQF[i] && eqSkipBlock(EQF[i], eq.key, EQN)) continue;   // NX A
      if (kd === 'f' && mode !== 'off') {
        var pbk = want ? partialBytes(file, i) : null, bc = null, ent = null;
        if (useCache) {
          var EC = EQ_CACHE.get(bytes); if (!EC) { EC = {}; EQ_CACHE.set(bytes, EC); }
          var ck = i + (want ? ':' + Object.keys(want).sort().join(',') : ''); bc = EC[ck];
          if (!bc) { bc = EC[ck] = {}; bc._ent = { id: ++EQ_ID, EC: EC, ck: ck, size: 0 }; }
          ent = bc._ent;
        }
        r = !evOk ? null : rf.readEq(pbk || blockBytes(file, i), want, !!pbk, eq.key, ev, mode, bc);
        if (ent) eqTouch(ent, bc);
      }
      if (!r && kd === 'n' && mode !== 'off' && !eq.anyOf) r = rn.readEq(blockBytes(file, i), want, eq.key, eq.value);   // nested blocks: matching rows are found first, and only they are built
      if (!r && kd === 'r' && NX_B === 'on') { var rtx = tdr.decode(readRawBlock(S.zdec, blockBytes(file, i))); if (rawMiss(rtx, eq)) continue; r = rawRows0(rtx); if (want) r = projectRows(r, want); var kq = [], eS = eq.anyOf ? new Set(eq.anyOf) : null; for (j = 0; j < r.length; j++) if (eS ? Object.prototype.hasOwnProperty.call(r[j], eq.key) && eS.has(r[j][eq.key]) : r[j][eq.key] === eq.value) kq.push(r[j]); r = kq; }
      if (!r) { r = kd === 'r' ? rawRows(readRawBlock(S.zdec, blockBytes(file, i))) : (kd === 'f' ? rf.readBlock(blockBytes(file, i), want) : rn.readBlock(blockBytes(file, i), want)); if (want && kd === 'r') r = projectRows(r, want); var kp = [], es = eq.anyOf ? new Set(eq.anyOf) : null; for (j = 0; j < r.length; j++) if (es ? Object.prototype.hasOwnProperty.call(r[j], eq.key) && es.has(r[j][eq.key]) : r[j][eq.key] === eq.value) kp.push(r[j]); r = kp; }
      if (opts.keys && opts.keys.indexOf(eq.key) < 0) r = projectRows(r, (function () { var w = {}; opts.keys.forEach(function (k) { w[k] = 1; }); return w; })());
      for (j = 0; j < r.length; j++) out.push(r[j]);
    }
    return out;
  }
  // W1: unpack(file, { equals | range, positions: true }) -> a Uint32Array of the row numbers (in the order unpack(file) returns the rows; with `table`, in that table's rows) of the rows the same query would return, and no row objects; keys, rows and cache have no effect
  function unpackPositions(bytes, opts) {
    var eq = opts.equals, range = opts.range || null;
    if (!eq && !range) throw new Error('LfcPack: positions needs equals or range');
    var file = openFile(bytes), rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))), rf = arenaReader(makeFlatReader(arenaZs(S.zdec))), i, j, r, kd, base = 0, got = new Uint32Array(1024), m = 0, tb;
    var evOk = !eq || !eq.anyOf || NX_C === 'on', ev = eq ? (eq.anyOf && NX_C === 'on' ? new AnyOf(eq.anyOf) : eq.value) : null, md = eq ? (opts._eq || 'codes') : 'range';
    var EQF = eq && evOk && file.blocks.length > 1 ? eqfOf(bytes, file) : null, EQN = EQF ? eqNeedles(ev) : null, es = eq && eq.anyOf ? new Set(eq.anyOf) : null;
    for (i = 0; i < file.blocks.length; i++) {
      tb = file.blocks[i][5] || 0;
      if (opts.table != null && tb !== opts.table) continue;
      var nb = file.blocks[i][3], b0 = base; base += nb; kd = file.blocks[i][4]; r = null;
      if (range && !blockMayMatch(file, i, range)) continue;
      if (eq && kd === 'f' && EQF && EQF[i] && eqSkipBlock(EQF[i], eq.key, EQN)) continue;
      if (kd === 'f' && md !== 'off' && evOk) r = rf.readPos(blockBytes(file, i), eq ? eq.key : range.key, ev, md, range ? range.min : 0, range ? range.max : 0);
      if (!r) {   // other blocks, and flat blocks the fast path declines: the rows are read and tested as the row queries test them
        var rows = kd === 'r' ? rawRows(readRawBlock(S.zdec, blockBytes(file, i))) : (kd === 'f' ? rf.readBlock(blockBytes(file, i), null) : rn.readBlock(blockBytes(file, i), null)), q = [], v;
        for (j = 0; j < rows.length; j++) {
          if (range) { v = rows[j][range.key]; if (typeof v === 'number' && v >= range.min && v <= range.max) q.push(j); }
          else if (es ? Object.prototype.hasOwnProperty.call(rows[j], eq.key) && es.has(rows[j][eq.key]) : rows[j][eq.key] === eq.value) q.push(j);
        }
        r = q;
      }
      if (m + r.length > got.length) { var g2 = new Uint32Array(Math.max(got.length * 2, m + r.length)); g2.set(got.subarray(0, m)); got = g2; }
      for (j = 0; j < r.length; j++) got[m++] = b0 + r[j];
    }
    return got.slice(0, m);
  }
  function unpackSome(bytes, opts) {
    if (opts.positions) return unpackPositions(bytes, opts);
    if (opts.equals) return unpackEq(bytes, opts);
    var file = openFile(bytes), rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))), rf = arenaReader(makeFlatReader(arenaZs(S.zdec))), out = [], i, j, r, kd, want = null, range = opts.range || null;
    rf.generated(opts.rows === 'generated'); rf.lazy(opts.rows === 'lazy' ? 1 : opts.rows === 'lazycols' ? 2 : false);
    if (opts.keys) { want = {}; for (i = 0; i < opts.keys.length; i++) want[opts.keys[i]] = 1; if (range) want[range.key] = 1; }
    for (i = 0; i < file.blocks.length; i++) {
      if (opts.table != null && (file.blocks[i][5] || 0) !== opts.table) continue;
      if (!blockMayMatch(file, i, range)) continue;
      kd = file.blocks[i][4];
      if (kd === 'r') r = rawRows(readRawBlock(S.zdec, blockBytes(file, i))); else if (kd === 'f') { var pbk = want ? partialBytes(file, i) : null; r = range && !blockInside(file, i, range) ? rf.readSel(pbk || blockBytes(file, i), want, !!pbk, range.key, range.min, range.max) : null; if (r) kd = 'fs'; else r = rf.readBlock(pbk || blockBytes(file, i), want, !!pbk); } else if (kd === 'n' && range && !blockInside(file, i, range)) { r = rn.readSel(blockBytes(file, i), want, false, range.key, range.min, range.max); kd = 'fs'; } else r = rn.readBlock(blockBytes(file, i), want);   // P13f: nested blocks test the range key before making rows
      if (want && kd === 'r') r = projectRows(r, want);
      if (kd !== 'fs') r = keepRows(r, range);
      if (opts.keys && range && opts.keys.indexOf(range.key) < 0) r = projectRows(r, (function () { var w = {}; opts.keys.forEach(function (k) { w[k] = 1; }); return w; })());
      for (j = 0; j < r.length; j++) out.push(r[j]);
    }
    return out;
  }
  // B40 aggregate(bytes, { key, by }) (research, name picked by the owner 11.14): sum, count and average of one number column, optionally per group of another column, without building either column.
  // -> { sum, count, avg } or, with by, { keys, sum, count, avg } (arrays, groups in first-seen order). Values that are not numbers (null, text, missing) are skipped; avg of no values is NaN.
  // Bit-packed number columns are summed as exact whole-number codes in bdec.wasm and divided once per scale: the result is the decimal sum as written, rounded once (a plain loop can differ in the last digits).
  // Group keys: whole-number columns of up to 16 bits and text dictionary columns go through the wasm kernel; any other column kind (and any value column that is not bit-packed) takes a plain loop with the same results.
  // Repeat calls on the same bytes object reuse the checked block headers and frames of that block (AGC), so a block is checked once per bytes object.
  var AGC = typeof WeakMap === 'function' ? new WeakMap() : null;
  function aggFrames(file, i, want, wkey) {
    var c = AGC ? AGC.get(file.bytes) : null; if (AGC && !c) { c = {}; AGC.set(file.bytes, c); }
    var ck = i + '|' + wkey; if (c && c[ck]) return c[ck];
    // B43: a block whose whole-block check passed once is not checked again for another key of the same bytes object
    var ok = c ? (c.ok || (c.ok = new Uint8Array(file.blocks.length))) : null, b = file.blocks[i], pbc = ok && ok[i] ? null : partialBytes(file, i), x;
    if (pbc) x = pbc; else if (ok && ok[i]) x = file.bytes.subarray(b[0], b[0] + b[1]); else { x = blockBytes(file, i); if (ok) ok[i] = 1; }
    var F = flatFrames(S.zdec, x, want, false, !!pbc, true);
    if (c) c[ck] = F; return F;
  }
  function aggFr(col) { if (col.fr) return col.fr; var o = [], q; for (q = 0; q < col.zf.length; q++) o.push(col.zf[q][0][2] ? col.zs.decompress(col.zf[q][1], col.zf[q][0][0]) : col.zf[q][1]); return o; }
  // 0.27.0: an M column's sum as whole numbers (or whole multiples of 10^-d, d <= 9), as the B kernel sums them, so a column of cents sums exactly; -> the count of values, or -1 when they are not such numbers (the plain loop then runs)
  function aggMExact(v, isum) {
    var n = 0, i, y, f, t = 0, a = 0, sc = 1, ints;
    for (i = 0; i < v.length; i++) if (typeof v[i] === 'number') n++;
    f = new Float64Array(n); n = 0; for (i = 0; i < v.length; i++) { y = v[i]; if (typeof y === 'number') f[n++] = y; }
    for (i = 0; i < n; i++) if (!Number.isInteger(f[i])) break;
    if (i < n) { sc = decimalScale(f); ints = DS_INTS; DS_INTS = null; if (!sc || !ints) return -1; f = ints; }
    for (i = 0; i < n; i++) { t += f[i]; a += Math.abs(f[i]); }
    if (!(a < 4e15)) return -1;
    isum[sc] = (isum[sc] || 0) + t; return n;
  }
  function aggregate(bytes, o) {
    o = o || {}; if (typeof o.key !== 'string') throw new Error('LfcPack: aggregate needs { key }');
    var file = openFile(bytes), key = o.key, by = o.by == null ? null : String(o.by), want = {}, i, X = bdx(), G = by !== null ? new Map() : null, isum = {}, loose = 0, cnt = 0, wkey = key + '\0' + (by === null ? '' : by);
    want[key] = 1; if (by !== null) want[by] = 1;
    function gget(k) { var g = G.get(k); if (!g) { g = { s: {}, l: 0, c: 0 }; G.set(k, g); } return g; }
    for (i = 0; i < file.blocks.length; i++) {
      if (file.blocks[i][4] === 'r' || file.blocks[i][4] === 'n') {   // B39k small raw block (32 rows or fewer), or a nested block: plain loop over its rows
        var rr = file.blocks[i][4] === 'n' ? nestedRowsOf(file, i, null) : rawRows(readRawBlock(S.zdec, blockBytes(file, i))), ri, rv, rg;
        for (ri = 0; ri < rr.length; ri++) { rv = rr[ri] !== null && typeof rr[ri] === 'object' ? rr[ri][key] : undefined; if (typeof rv !== 'number') continue; if (by === null) { loose += rv; cnt++; } else { rg = gget(Object.prototype.hasOwnProperty.call(rr[ri], by) ? rr[ri][by] : undefined); rg.l += rv; rg.c++; } }
        continue; }
      if (file.blocks[i][4] !== 'f') throw new Error('LfcPack: aggregate needs flat-row blocks');
      var F = aggFrames(file, i, want, wkey), n = F.n, ks = F.meta.keys, jv = ks.indexOf(key), jb = by !== null ? ks.indexOf(by) : -1;
      if (F.ordList) throw new Error('LfcPack: aggregate needs a block without key-order lists');
      if (jv < 0 || !F.cols[jv]) continue;
      var cm = F.meta.cols[jv], fr = aggFr(F.cols[jv]), vin = null, np = null, vp = null, m = cm.n;
      if (cm.t === 'B' && cm.p.w <= 24) { vin = fr[0]; vp = cm.p; } else if (cm.t === 'N' && cm.p.t === 'B' && cm.p.p.w <= 24) { vin = fr[1]; np = fr[0]; vp = cm.p.p; }
      var exact = X && vin && m * (Math.pow(2, vp.w) + Math.abs(vp.mn)) < 4e15;   // whole-number sums stay exact in a double
      if (by === null) {
        if (exact) { var L1 = bdLay([vin.length, np ? np.length : 0, 16]), u8 = new Uint8Array(bdMem(L1.end)); bdPut(u8, L1.at[0], vin); if (np) bdPut(u8, L1.at[1], np); var a8 = new Float64Array(X.memory.buffer, L1.at[2], 2); a8[0] = 0; a8[1] = 0; X.sumI(L1.at[0], np ? L1.at[1] : 0, m, vp.w, L1.at[2]); a8 = new Float64Array(X.memory.buffer, L1.at[2], 2); isum[vp.scale] = (isum[vp.scale] || 0) + a8[0] + a8[1] * vp.mn; cnt += a8[1]; }
        else { var v = decodeColumn(cm, S.zdec, fr), q, y, mv = (cm.t === 'M' || (cm.t === 'N' && cm.p.t === 'M')) ? aggMExact(v, isum) : -1; if (mv >= 0) cnt += mv; else for (q = 0; q < v.length; q++) { y = v[q]; if (typeof y === 'number') { loose += y; cnt++; } } }
        continue;
      }
      var cb = jb >= 0 && F.cols[jb] ? F.meta.cols[jb] : null, fb = cb ? aggFr(F.cols[jb]) : null, kin = null, kw = 0, lab = null;
      if (cb && cb.n === n && cb.t === 'B' && cb.p.w <= 16) { kin = fb[0]; kw = cb.p.w; lab = (function (p) { return function (k) { return (k + p.mn) / p.scale; }; })(cb.p); }
      else if (cb && cb.n === n && cb.t === 'D' && !(cb.p.w === 0 && cb.p.wide)) { var labs = cb.p.sh ? labsOf(cb.p.sh) : tdr.decode(fb[0]).split('\0'); kin = fb[1]; kw = cb.p.w || 8; lab = function (k) { return labs[k]; }; }
      if (exact && kin && m === n && kw > 0 && kw <= 16) {
        var nk = 1 << kw, L2 = bdLay([vin.length, np ? np.length : 0, kin.length, nk * 8, nk * 4]), u = new Uint8Array(bdMem(L2.end)), k, g, c2;
        bdPut(u, L2.at[0], vin); if (np) bdPut(u, L2.at[1], np); bdPut(u, L2.at[2], kin); u.fill(0, L2.at[3], L2.at[4] + nk * 4);
        X.grpI(L2.at[0], np ? L2.at[1] : 0, n, vp.w, L2.at[2], kw, L2.at[3], L2.at[4]);
        var su = new BigUint64Array(X.memory.buffer, L2.at[3], nk), cn = new Uint32Array(X.memory.buffer, L2.at[4], nk);
        for (k = 0; k < nk; k++) if ((c2 = cn[k])) { g = gget(lab(k)); g.s[vp.scale] = (g.s[vp.scale] || 0) + Number(su[k]) + c2 * vp.mn; g.c += c2; }
        continue;
      }
      // any other kinds: build both columns of this block and loop (rows without the group key group under undefined)
      var V = decodeColumn(cm, S.zdec, fr), K2 = cb ? decodeColumn(cb, S.zdec, fb) : null, pr = F.pl, pb = (n + 7) >> 3, r, vi = 0, ki = 0, hv, hk, kk, yy, gg;
      for (r = 0; r < n; r++) { hv = m === n || ((pr[jv * pb + (r >> 3)] >> (r & 7)) & 1); hk = cb && (cb.n === n || ((pr[jb * pb + (r >> 3)] >> (r & 7)) & 1)); yy = hv ? V[vi++] : undefined; kk = hk ? K2[ki++] : undefined; if (typeof yy !== 'number') continue; gg = gget(kk); gg.l += yy; gg.c++; }
    }
    function fin(sm, l) { var t = l, s2; for (s2 in sm) t += sm[s2] / +s2; return t; }
    if (by === null) { var tt = fin(isum, loose); return { sum: tt, count: cnt, avg: cnt ? tt / cnt : NaN }; }
    var out = { keys: [], sum: [], count: [], avg: [] }; G.forEach(function (g2, k2) { var t2 = fin(g2.s, g2.l); out.keys.push(k2); out.sum.push(t2); out.count.push(g2.c); out.avg.push(t2 / g2.c); }); return out;
  }
  // unpackColumns(bytes, { keys }): flat-row blocks come back as typed columns, no row objects (experimental): [{ n, keys, cols, present }] one entry per block; other block kinds throw
  function nullsOpt(o) { var v = o && o.nulls; if (v === undefined || v === null) return false; if (v === 'NaN') return true; throw new Error("LfcPack: nulls must be 'NaN'"); }
  function datesOpt(o) { var v = o && o.dates; if (v === undefined || v === null) return false; if (v === 'numbers') return true; throw new Error("LfcPack: dates must be 'numbers'"); }
  function datesOf(block, log) { var d = {}, k, j, any = false; for (j = 0; j < log.length; j++) for (k in block.cols) if (block.cols[k] === log[j].a) { d[k] = { unit: log[j].f & 4 ? 'us' : 'ms', fmt: dateFmt(log[j].f) }; any = true; } log.length = 0; block.dates = d; return any; }
  function textOpt(o) { var v = o && o.text; if (v === undefined || v === null) return false; if (v === 'bytes') return true; throw new Error("LfcPack: text must be 'bytes'"); }
  function unpackColumns(bytes, opts) {
    if (!textOpt(opts)) return unpackColumnsI(bytes, opts);
    var tprev = setTextBytes(true); try { return unpackColumnsI(bytes, opts); } finally { setTextBytes(tprev); }
  }
  function unpackColumnsI(bytes, opts) {
    var file = openFile(bytes), ri0 = rowIndexOf(file); if (ri0 && ri0.keys && !(opts && opts.keys)) opts = Object.assign({}, opts, { keys: ri0.keys });   // since 0.16.0: a keepOrder file's row-position column only when asked for by name
    var rf = makeFlatReader(S.zdec), out = [], i, want = null, k, nan = nullsOpt(opts), off = 0, dt = datesOpt(opts), dl = null;
    if (dt) { dl = []; var dprev = setDatesLog(dl); try { return unpackColumns0(file, rf, out, want, nan, off, opts, dl); } finally { setDatesLog(dprev); } }
    return unpackColumns0(file, rf, out, want, nan, off, opts, null);
  }
  // since 0.15.0: text read as bytes (text: 'bytes') can fill arrays the caller keeps: into: { key: { bytes: Uint8Array, start: Int32Array, end: Int32Array } }. Block after block, the text of this block is copied after the last one's and its starts and ends (offsets into holder.bytes) are written at the block's first row; the entry's column is then { bytes: holder.bytes, start, end } with start and end views of the holder's arrays
  function intoBytes(blk, into, off, bo) {
    var k, c, h, n = blk.n, i, lo, hi, d, s, e;
    for (k in into) {
      h = into[k]; if (!isByteHolder(h)) continue;
      c = blk.cols[k]; if (!c || !isByteCol(c) || c.start.length !== n) continue;
      if (!bo) bo = {}; d = bo[k] || 0;
      if (off + n > h.start.length || off + n > h.end.length) throw new Error('LfcPack: into.' + k + ' holds ' + Math.min(h.start.length, h.end.length) + ' values but the file needs ' + (off + n));
      lo = Infinity; hi = 0; for (i = 0; i < n; i++) { s = c.start[i]; e = c.end[i]; if (e > s) { if (s < lo) lo = s; if (e > hi) hi = e; } }
      if (lo === Infinity) lo = hi = 0;
      if (d + hi - lo > h.bytes.length) throw new Error('LfcPack: into.' + k + ' holds ' + h.bytes.length + ' bytes but the file needs ' + (d + hi - lo) + ' or more');
      h.bytes.set(c.bytes.subarray(lo, hi), d);
      for (i = 0; i < n; i++) { s = c.start[i]; e = c.end[i]; h.start[off + i] = e > s ? s - lo + d : d; h.end[off + i] = e > s ? e - lo + d : d; }
      blk.cols[k] = { bytes: h.bytes, start: h.start.subarray(off, off + n), end: h.end.subarray(off, off + n) };
      bo[k] = d + hi - lo;
    }
    return bo;
  }
  function unpackColumns0(file, rf, out, want, nan, off, opts, dl) {
    var i, k, bo = null;
    opts = opts || {}; if (opts.keys) { want = {}; for (k = 0; k < opts.keys.length; k++) want[opts.keys[k]] = 1; }
    for (i = 0; i < file.blocks.length; i++) { if (i) off += out[i - 1].n; if (file.blocks[i][4] === 'r') { { var rb = b39Cols(rawRows(readRawBlock(S.zdec, blockBytes(file, i))), want); out.push(nan ? nanCols(rb) : rb); } continue; } if (file.blocks[i][4] === 'n') { var nbk = b39Cols(nestedRowsOf(file, i, want), want); out.push(nan ? nanCols(nbk) : nbk); continue; } /* a nested block (auto mode can write one, often a small first block) is read as rows, then turned into columns, so the file keeps its column path */ { var pbc = want ? partialBytes(file, i) : null; out.push(rf.columnsOf(pbc || blockBytes(file, i), want, !!pbc, nan, opts.into, off)); if (dl) datesOf(out[out.length - 1], dl); if (opts.into) bo = intoBytes(out[out.length - 1], opts.into, off, bo); } }
    return out;
  }
  // the object packTables was given: arrays come back as arrays of rows, other values as they were
  function unpackTables(bytes, opts) {
    var f0 = openFile(bytes);
    if (f0.footer.sec[SEC_DELTA]) return unpackDelta(bytes, opts);
    return unpackTablesPlain(bytes, opts);
  }
  function unpackTablesPlain(bytes, opts) {
    var file = openFile(bytes), t = (file.header && file.header.tables) || [['', 'rows']], out = {}, i, r;
    for (i = 0; i < t.length; i++) { r = unpackSome(file.bytes, Object.assign({}, opts || {}, { table: i })); out[t[i][0]] = t[i][1] === 'value' ? (r.length ? r[0].v : null) : r; }
    return out;
  }
  function metadata(bytes) { var m = openFile(bytes).meta; return m === undefined ? null : m; }   // the metadata object the file was packed with (opts.meta), or null; reads the footer only
  // unpackRows(bytes, { from, count, table }): the rows from..from+count-1 (of the table, default the first) without decoding blocks outside that range. Files with raw blocks (their block row count includes blank lines) are read whole and cut.
  function unpackRows(bytes, opts) {
    opts = opts || {}; var from = opts.from || 0, count = opts.count == null ? Infinity : opts.count, file = openFile(bytes), tb = opts.table || 0, i, kd, start = 0, out = [], r, b, lo, hi, rn, rf, ri = rowIndexOf(file), want = null;
    if (ri && ri.key && opts.original) { r = originalRows(bytes, ri, { table: opts.table }); return r.slice(from, count === Infinity ? undefined : from + count); }
    if (opts.original && scrambleOf(file)) { r = unpack(bytes, opts.keys ? { keys: opts.keys, original: true } : { original: true }); return r.slice(from, count === Infinity ? undefined : from + count); }   // since 0.18.0: a scrambled file   // since 0.16.0: rows in the order they were saved in, then cut
    if (ri && ri.keys) { want = {}; for (i = 0; i < ri.keys.length; i++) want[ri.keys[i]] = 1; }   // and without the row-position column
    for (i = 0; i < file.blocks.length; i++) if (file.blocks[i][4] === 'r') return unpackSome(bytes, { table: tb }).slice(from, count === Infinity ? undefined : from + count);
    rn = arenaReader(makeNestedReader(arenaZs(S.zdec), sharedOf(file))); rf = arenaReader(makeFlatReader(arenaZs(S.zdec)));
    for (i = 0; i < file.blocks.length && out.length < count; i++) {
      b = file.blocks[i]; if ((b[5] || 0) !== tb) continue;
      if (start + b[3] > from) { kd = b[4]; lo = Math.max(0, from - start); hi = Math.min(b[3], lo + (count - out.length)); if (kd === 'f') { r = want ? rf.readBlock(blockBytes(file, i), want) : rf.readRange(blockBytes(file, i), lo, hi); if (want) { r = lo || hi < r.length ? r.slice(lo, hi) : r; } for (lo = 0; lo < r.length; lo++) out.push(r[lo]); } else { hi = Math.min(b[3], hi); r = rn.readRange(blockBytes(file, i), lo, hi); for (lo = 0; lo < r.length; lo++) out.push(r[lo]); } }   // P13f: nested blocks make only the rows in the window
      start += b[3];
    }
    return out;
  }
  // stats(bytes): what the footer and the block headers say, without decoding any column: [{ kind, rows, table, keys: [{ key, type, n, distinct?, nulls? }] }] (keys only for flat blocks)
  function stats(bytes) {
    var file = openFile(bytes), rf = makeFlatReader(S.zdec), out = [], i, b, o;
    for (i = 0; i < file.blocks.length; i++) { b = file.blocks[i]; o = { kind: b[4], rows: b[3], table: b[5] || 0 }; if (b[4] === 'f') o.keys = flatMeta(S.zdec, blockBytes(file, i)); out.push(o); }
    return out;
  }
  function info(bytes) { var f = openFile(bytes); return { rows: f.header.rows, blocks: f.blocks.length, size: f.bytes.length, major: f.footer.major, minor: f.footer.minor }; }
  // ---- streaming pack: packStream({ blockBytes }) -> { push(bytes) -> [Uint8Array blocks ready to write], finish() -> [last blocks + footer] }. The output parts joined are the same bytes pack() gives for the same text and blockBytes; only one block of text is held at a time. Value-exact mode only.
  function packStream(opts) {
    opts = packOpts(opts); need(true);
    if (opts.exact) throw new Error('LfcPack: packStream does not support exact mode yet');
    var st = opts.share ? sharedState() : null, mopts = Object.assign({}, opts, st ? { _st: st } : {}, { _nohead: true, _piece: true });   // each chunk is one block: the head rule is applied here, not inside packMany
    var bb = opts.blockBytes || BLOCK_BYTES, blocks = [], zone = [], off = 0, rows = 0, tail = true, done = false, fmin = 0; var labTabs = {}, nLab = 0;
    var b39Last = null; function cut(chunk) { b39Last = chunk; return add(packMany([{ name: null, bytes: chunk }], mopts)); }   // one chunk of whole lines -> its block bytes
    function add(mini) {   // a one-chunk file -> its block bytes, with the table entries moved to this file's offsets
      var f = openFile(mini), out = [], i, b, e; if (f.footer.minor > fmin) fmin = f.footer.minor;
      for (i = 0; i < f.blocks.length; i++) {
        b = f.blocks[i]; e = mini.subarray(b[0], b[0] + b[1]);
        blocks.push([off].concat(b.slice(1, 5), 0, b.slice(6))); zone.push(f.zone[i] || []); off += b[1]; rows += b[3]; out.push(e);
      }
      return out;
    }
    /* the text not yet packed is kept as a list of pushed pieces (parts, plen bytes in all) and joined only when a block is cut, so many small pushes
       do not copy the waiting text again on every push (since 0.6.2); scan says how far the search for a line end past the block size has already gone */
    var parts = [], plen = 0, scan = 0;
    function joined() { if (parts.length === 1) return parts[0]; var u = new Uint8Array(plen), p = 0, i; for (i = 0; i < parts.length; i++) { u.set(parts[i], p); p += parts[i].length; } parts = [u]; return u; }
    var head = true;   // B22: until the first block is cut
    function take(final) {
      var out = [], e, nl, u;
      while (plen) {
        if (head && bb > HEAD_MIN) {   /* hold the first cut until more than HEAD_MIN bytes wait (or finish), then cut it at the first line end at or after HEAD_BYTES */
          if (plen <= HEAD_MIN) { if (!final) break; head = false; continue; }
          head = false; nl = -1; for (var hi = 0, hp = 0; hi < parts.length && nl < 0; hi++) { var ha = parts[hi]; if (hp + ha.length > HEAD_BYTES) { var hk = ha.indexOf(10, Math.max(0, HEAD_BYTES - hp)); if (hk >= 0) nl = hp + hk; } hp += ha.length; }
          e = nl < 0 ? plen : nl + 1; u = joined(); out = out.concat(cut(u.subarray(0, e))); u = u.subarray(e); parts = u.length ? [u] : []; plen = u.length; scan = 0; continue;
        }
        if (plen > bb) {
          /* find the first line end at or after bb without joining: walk the pieces from where the last search stopped */
          nl = -1; var p0 = 0, i, a, from;
          for (i = 0; i < parts.length && nl < 0; i++) { a = parts[i]; if (p0 + a.length > Math.max(bb, scan)) { from = Math.max(0, Math.max(bb, scan) - p0); var k = a.indexOf(10, from); if (k >= 0) nl = p0 + k; } p0 += a.length; }
          if (nl < 0) { scan = plen; if (!final) break; e = plen; } else e = nl + 1;
        } else if (final) e = plen; else break;
        u = joined(); out = out.concat(cut(u.subarray(0, e))); u = u.subarray(e); parts = u.length ? [u] : []; plen = u.length; scan = 0;
      }
      return out;
    }
    return {
      push: function (bytes) {
        if (done) throw new Error('LfcPack: packStream is finished');
        bytes = bytesOf(bytes); if (!bytes.length) return [];
        parts.push(bytes); plen += bytes.length; tail = bytes[bytes.length - 1] === 10;
        var out = take(false), i;
        for (i = 0; i < parts.length; i++) if (parts[i].buffer === bytes.buffer) parts[i] = parts[i].slice();   /* only what waits is copied: the caller may reuse its buffer after push */
        return out;
      },
      /* pushPacked(bytes): append a chunk that packBlock() packed (in a worker, say), in text order, instead of pushing its text. Chunks must be cut where
         push would cut them: at the first line end at or after blockBytes (the last chunk may be shorter). Then the file is the same bytes as push gives (since 0.7.0) */
      pushPacked: function (mini) {
        if (done) throw new Error('LfcPack: packStream is finished');
        if (st) throw new Error('LfcPack: pushPacked does not support share (each worker would build its own tables); pass share: false');
        if (plen) throw new Error('LfcPack: pushPacked cannot follow text that push has not packed yet; push whole blocks or use one of the two');
        var f = openFile(bytesOf(mini)), fl = jsonSec(f.footer.sec[SEC_FLAGS]) || {};
        if (fl.exact || f.footer.sec[SEC_SHARED]) throw new Error('LfcPack: pushPacked needs a file from packBlock');
        if (f.footer.sec[SEC_LABELS]) nLab += parseLabels(f.footer.sec[SEC_LABELS], labTabs);   // the piece's label tables: kept by name, written once behind the last block
        if (!f.blocks.length) return [];
        tail = fl.tail !== false; return add(f.bytes);
      },
      finish: function () {
        if (done) throw new Error('LfcPack: packStream is finished');
        done = true; var nb0 = blocks.length, out = take(true);
        if (nb0 === 0 && blocks.length === 1 && rows <= B39_ROWS && !st && b39Last) return [packMany([{ name: null, bytes: b39Last }], opts)];   // B39: a one-block stream is written as pack would write it (small-table layout)
        out.push(writeFooter(S.zfull, [
          { id: SEC_HEADER, flags: 1, payload: te.encode(JSON.stringify({ rows: rows, blocks: blocks.length, writer: 'lfc-pack 0.1.5' })) },
          { id: SEC_BLOCKS, flags: 1, payload: te.encode(JSON.stringify(blocks)) },
          { id: SEC_ZONE, flags: 0, payload: te.encode(JSON.stringify(zone)) },
          { id: SEC_FLAGS, flags: 1, payload: te.encode(JSON.stringify({ exact: false, tail: tail })) }].concat(metaSecs(opts), st && st.used ? [sharedSection(st)] : [], nLab ? [labelSection(labTabs)] : []), true, nLab && fmin < 4 ? 4 : fmin));
        return out;
      }
    };
  }
  /* packBlock(chunk, opts): pack one chunk of whole lines on its own, for packStream().pushPacked() to append; the work can run in any worker, since the result
     is plain bytes (a small file of the chunk's blocks). Use the options the stream uses; share and exact are not supported (since 0.7.0) */
  // packBlock(columns, opts) (since 0.10.27): the same for a block given as columns, { key: column } with every column the same length (arrays, number typed arrays, or text as
  // { bytes, start, end }: UTF-8 bytes and one offset pair per value, so the caller never makes JS strings). Returns a Promise of the piece for pushPacked. Rows come back as
  // { key: value } objects in key order; the bytes can differ from packing the same rows as text (column layouts are picked per block the same way)
  function packBlock(chunk, opts) {
    opts = packOpts(opts); need(true);
    if (opts.exact) throw new Error('LfcPack: packBlock does not support exact mode');
    if (opts.share) throw new Error('LfcPack: packBlock does not support share (each worker would build its own tables); pass share: false');
    var o = { _piece: true }, k; for (k in opts) if (k !== 'meta') o[k] = opts[k];
    if (chunk && typeof chunk === 'object' && !ArrayBuffer.isView(chunk) && !(chunk instanceof ArrayBuffer) && !Array.isArray(chunk)) return packBlockColumns(chunk, o);
    return packMany([{ name: null, bytes: bytesOf(chunk) }], o);
  }
  function packBlockColumns(obj, o) {
    if (!o._nolabels && obj && typeof obj === 'object') obj = dictifyColumns(obj, o.blockBytes || BLOCK_BYTES);
    var t = colTable(obj, 'packBlock'), fb = function () { return packMany([{ name: null, bytes: rowsBytes(t.rowsOf(0, t.n)) }], o); };
    if (t instanceof Error) return Promise.reject(t);
    if (t.empty) return Promise.resolve().then(fb);
    return Promise.resolve().then(function () {
      var out; try { out = packRowsBlocks(t.CT, Object.assign({}, o, { _b26: 1 })); } catch (e) { if (e === B26_BAIL) return fb(); throw e; }
      if (out === null) return fb();
      return out.then(function (b) { return b === null ? fb() : b; }, function (e) { if (e === B26_BAIL) return fb(); throw e; });
    });
  }
  // hash(bytes, kind): 'crc32' (default; the number the file's checksums use) or 'xxh64' (16 lowercase hex digits); WebAssembly when init() has run, plain JavaScript for crc32 otherwise
  function hash(bytes, kind) {
    kind = kind || 'crc32'; if (!(bytes instanceof Uint8Array)) throw new Error('LfcPack: hash needs a Uint8Array');
    if (kind === 'crc32') return S.zdec && S.zdec.crc32 ? S.zdec.crc32(bytes) : crcJS(bytes, 0);
    if (kind !== 'xxh64') throw new Error('LfcPack: unknown hash ' + kind);
    if (!S.zdec || !S.zdec.xxh64) throw new Error('LfcPack: xxh64 needs init() first');
    var h = S.zdec.xxh64(bytes); return (h[1] + 4294967296).toString(16).slice(1) + (h[0] + 4294967296).toString(16).slice(1);
  }
  // ---- open(src): read a file a block at a time, without holding all of it. src is a Blob or File, a function read(offset, length) -> Uint8Array (or a promise of one), or bytes.
  // Reads the 16-byte trailer and the footer first; rows({ from, count, table }) and block(i) then fetch only the byte ranges of the blocks they need. Rows are the same as unpackRows gives.
  // Memory is bounded by the footer and one block. Files with raw blocks (exact mode) are read whole on the first rows() or block() call.
  function open(src) {
    return init({ readOnly: true }).then(function () {
      var size, read, whole = null;
      if (src && typeof src.slice === 'function' && typeof src.size === 'number' && typeof src.arrayBuffer === 'function') { size = src.size; read = function (o, n) { return src.slice(o, o + n).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }; }
      else if (typeof src === 'function') { if (typeof src.size !== 'number') throw new Error('LfcPack.open: a read function needs its file size as read.size'); size = src.size; read = function (o, n) { return Promise.resolve(src(o, n)).then(bytesOf); }; }
      else { whole = bytesOf(src); size = whole.length; read = function (o, n) { return Promise.resolve(whole.subarray(o, o + n)); }; }
      if (size < 17) throw new Error('not an LFC-pack file: too short');
      return read(size - 16, 16).then(function (t) {
        if (t.length !== 16 || t[12] !== 76 || t[13] !== 70 || t[14] !== 67 || t[15] !== 49) throw new Error('not an LFC-pack file');
        var flen = rd32(t, 0); if (flen > size - 16) throw new Error('footer length out of range');
        return read(size - 16 - flen, flen + 16);
      }).then(function (tail) {
        var f = readFooter(S.zdec, tail), blocks = jsonSec(f.sec[SEC_BLOCKS]), i, raw = false, starts = {}, at = {};
        if (!blocks) throw new Error('damaged file: block table missing');
        f.bodyEnd = size - tail.length;
        var file = { bytes: null, footer: f, blocks: blocks, header: jsonSec(f.sec[SEC_HEADER]), zone: jsonSec(f.sec[SEC_ZONE]), meta: jsonSec(f.sec[SEC_META]) };
        for (i = 0; i < blocks.length; i++) { if (blocks[i][4] === 'r') raw = true; var tb = blocks[i][5] || 0; at[i] = starts[tb] || 0; starts[tb] = at[i] + blocks[i][3]; }
        var full = null, getAll = function () { return full || (full = (whole ? Promise.resolve(whole) : read(0, size)).then(function (b) { return b; })); };
        var fetch = function (i) {   /* one block's bytes, checked like blockBytes() */
          var b = blocks[i]; if (!b) return Promise.reject(new Error('block ' + i + ' out of range'));
          if (b[0] + b[1] > f.bodyEnd) return Promise.reject(new Error('block ' + i + ' out of range'));
          return read(b[0], b[1]).then(function (x) {
            if (x.length !== b[1]) throw new Error('block ' + i + ' short read');
            if (typeof b[6] === 'string' && RX_X64.test(b[6]) && S.zdec && S.zdec.xxh64 ? hash(x, 'xxh64') !== b[6] : crcOf(x) !== b[2]) throw new Error('block ' + i + ' checksum mismatch');
            return x;
          });
        };
        var rn = null, rf = null, cf = null, readers = function () { if (!rf) { rn = arenaReader(makeNestedReader(arenaZs(S.zdec, true), sharedOf(file)), true); rf = arenaReader(makeFlatReader(arenaZs(S.zdec, true)), true); } };   // W-arena: open() block reads only (small reads); whole-file and equality reads keep the arena
        var seen = {}, tail = Promise.resolve(), ahead = Promise.resolve();
        var decode = function (i, x, lo, hi) { seen[i] = 1; readers(); var b = blocks[i], r; if (b[4] === 'f') return rf.readRange(x, lo, hi); if (lo > 0 || hi < b[3]) return rn.readRange(x, lo, Math.min(hi, b[3])); return rn.readBlock(x); };   // P13f: a part of a nested block makes only those rows
        var R = {
          size: size, blocks: blocks.map(function (b, k) { return { offset: b[0], length: b[1], rows: b[3], kind: b[4], table: b[5] || 0, first: at[k] }; }),
          info: { rows: file.header.rows, blocks: blocks.length, size: size, major: f.major, minor: f.minor }, meta: file.meta === undefined ? null : file.meta,
          summary: function () { var sm = f.sec[SEC_SUMMARY]; return sm ? sumAttach(JSON.parse(tdr.decode(sm)), function (k) { var l = [], z; for (z = 0; z < blocks.length; z++) l.push(R.columns(z, { keys: [k], nulls: 'NaN' }).then(function (r) { return r && r.cols ? r.cols[k] : r && r[k]; })); return Promise.all(l); }) : null; }, pyramids: function (key) { return pyrRead(f.sec[SEC_PYRAMID], key); },
          graph: function (o) { var hd = graphHeader(f); if (!hd) return Promise.resolve(null); if (hd.at[0] + hd.at[1] > f.bodyEnd) return Promise.reject(new Error('LfcPack: graph region out of range')); return read(hd.at[0], hd.at[1]).then(function (rg) { if (!(o && o.verify === false) && crcOf(rg) !== hd.at[2]) throw new Error('LfcPack: graph region checksum mismatch'); return graphViews(hd, rg); }); },   // since 0.17.0: the graph section as typed views (one read of its region)   // since 0.15.0: the column summary of the file (footer section 20), or null; nothing is read or decoded
          // block(i, { rows, keys }) (rows since 0.10.26): only the rows at those block-local positions (0 = the block's first row), in the order given, so a sorted page decodes a few rows of
          // each block instead of the whole block; keys (optional, with rows) names the keys to read. Same objects as block(i) would hold at those positions. Raw and nested blocks are read whole, then picked
          block: function (i, o) {
            var pos = o && o.rows != null ? o.rows : null, want = null, q;
            if (pos !== null && (typeof pos.length !== 'number' || typeof pos === 'string')) return Promise.reject(new TypeError('LfcPack: block(i, { rows }): rows must be a list of row positions'));
            if (pos !== null && o.keys) { want = {}; for (q = 0; q < o.keys.length; q++) want[o.keys[q]] = 1; }
            var pick = function (r) { if (pos === null) return r; var out = new Array(pos.length), k, p; for (k = 0; k < pos.length; k++) { p = pos[k]; if (typeof p !== 'number' || p !== Math.floor(p) || p < 0 || p >= r.length) throw new RangeError('LfcPack: block(i, { rows }): row ' + p + ' is not in this block (0 to ' + (r.length - 1) + ')'); out[k] = want ? keepKeys(r[p], want) : r[p]; } return out; };
            if (raw) return getAll().then(function (all) { var b = blocks[i]; if (!b) throw new Error('block ' + i + ' out of range'); return pick(unpackRows(all, { table: b[5] || 0, from: at[i], count: b[3] })); });
            if (!blocks[i]) return Promise.reject(new Error('block ' + i + ' out of range'));
            return fetch(i).then(function (x) {
              if (pos !== null && blocks[i][4] === 'f') { seen[i] = 1; readers(); return rf.readRows(x, pos, want, false); }
              return pick(decode(i, x, 0, blocks[i][3]));
            });
          },
          // columns(i, { keys }) (since 0.5.9): block i as typed columns, the same entry unpackColumns gives for that block, fetching only that block. Flat-row blocks only (others throw)
          columns: function (i, o) {
            var b = blocks[i]; if (!b) return Promise.reject(new Error('block ' + i + ' out of range'));
            if (b[4] === 'n') { var wn = null, qn; if (o && o.keys) { wn = {}; for (qn = 0; qn < o.keys.length; qn++) wn[o.keys[qn]] = 1; } var nanN = nullsOpt(o); return fetch(i).then(function (x) { if (!file._nr) file._nr = makeNestedReader(S.zdec, sharedOf(file)); var c = b39Cols(file._nr.readBlock(x, wn), wn); return nanN ? nanCols(c) : c; }); }   // a nested block: rows, then columns
            if (b[4] !== 'f') return Promise.reject(new Error('LfcPack: columns() needs a flat-row block; block ' + i + ' is ' + (b[4] === 'r' ? 'raw (exact mode)' : 'nested') + ': read it with block(i)'));
            var want = null, q; if (o && o.keys) { want = {}; for (q = 0; q < o.keys.length; q++) want[o.keys[q]] = 1; }
            var nan2 = nullsOpt(o), dt2 = datesOpt(o), tb2 = textOpt(o); return fetch(i).then(function (x) { if (!cf) cf = makeFlatReader(S.zdec); if (tb2) { var tp2 = setTextBytes(true); try { if (!dt2) return cf.columnsOf(x, want, false, nan2); var l3 = [], p3 = setDatesLog(l3); try { var r3 = cf.columnsOf(x, want, false, nan2); datesOf(r3, l3); return r3; } finally { setDatesLog(p3); } } finally { setTextBytes(tp2); } } if (!dt2) return cf.columnsOf(x, want, false, nan2); var l2 = [], p2 = setDatesLog(l2); try { var r2 = cf.columnsOf(x, want, false, nan2); datesOf(r2, l2); return r2; } finally { setDatesLog(p2); } });   /* its own reader, not the shared arena: the arrays stay valid after the next block */
          },
          // zone(i, key) (since 0.5.9): { min, max, count } of the number column key in block i, from the footer (nothing is decoded), or null when the block has none for that key. A filter such as id >= 7000000 can skip block i when max < 7000000
          zone: function (i, key) {
            var z = file.zone && file.zone[i], h = fnvStr('.' + key), q; if (!z) return null;
            for (q = 0; q < z.length; q++) if (z[q][0] === h) return { min: z[q][1], max: z[q][2], count: z[q][3] };
            return null;
          },
          // bbox(x0, y0, x1, y1, { keys }) (since 0.20.0): on a file saved with geo, the rows whose x and y lie inside the box (edges included), reading only the blocks whose Hilbert key range meets
          // a cell the box touches, in file order. Resolves with the rows (keys as asked; the hidden key column left out); rows.blocksRead says how many blocks were read. geo() gives the header.
          geo: function () { var hd = geoHeader(f); return hd ? geoInfo(hd) : null; },
          view: function (a, b) { return viewOf(viewSec(f), a, b); }, views: function () { return viewList(viewSec(f)); },   // since 0.22.0: two-way views from the footer
          bbox: function (x0, y0, x1, y1, bo) {
            var hd = geoHeader(f), me = this; if (!hd) return Promise.reject(new Error('LfcPack: bbox needs a file saved with geo'));
            var runs = geoRuns(hd, x0, y0, x1, y1), list = [], i, z, ks = bo && bo.keys ? bo.keys.slice() : null, want, out = [];
            for (i = 0; i < blocks.length; i++) { z = hd.zones ? (hd.zones[i] ? { min: hd.zones[i][0], max: hd.zones[i][1] } : null) : this.zone(i, hd.key); if (z && geoMeets(runs, z.min, z.max)) list.push(i); }
            want = ks ? ks.concat([hd.x, hd.y].filter(function (k) { return ks.indexOf(k) < 0; })) : null;
            var k = 0, step = function () {
              if (k >= list.length) { out.blocksRead = list.length; return out; }
              var bi = list[k++];
              return me.columns(bi, { keys: want || undefined, nulls: 'NaN' }).then(function (b) {
                var X = b.cols[hd.x], Y = b.cols[hd.y], names = ks || Object.keys(b.cols).filter(function (q) { return q !== hd.key; }), j, q, r, xv, yv;
                for (j = 0; j < b.n; j++) { xv = X[j]; yv = Y[j]; if (!(xv >= x0 && xv <= x1 && yv >= y0 && yv <= y1)) continue; r = {}; for (q = 0; q < names.length; q++) { var c = b.cols[names[q]]; r[names[q]] = c ? (c[j] !== c[j] && typeof c[j] === 'number' ? null : c[j]) : undefined; } out.push(r); }
                return step();
              });
            };
            return Promise.resolve().then(step);
          },
          // progressive(keys, onStep, { by }) (since 0.18.0): reads the blocks in file order and after each one calls onStep({ block, blocks, rows, total, share, cols, groups }) with running numbers:
          // cols[key] = { n, sum, mean, min, max, estSum } over the non-missing values read so far (estSum scales sum by total / rows); with by (a column key), groups is a Map from each label to
          // { rows, estRows, cols } for that label. In a file saved with scramble every block is a uniform sample, so these are fair estimates from the first block on and exact after the last;
          // in any other file they are only the totals of the rows read so far. onStep returning false stops early. Resolves with the last step. Flat-row blocks only (as columns()).
          progressive: function (keys, onStep, po) {
            if (typeof keys === 'string') keys = [keys];
            if (!Array.isArray(keys) || !keys.length) return Promise.reject(new TypeError('LfcPack: progressive(keys, onStep): keys must be a column key or a list of them'));
            var by = po && po.by != null ? String(po.by) : null, want = by && keys.indexOf(by) < 0 ? keys.concat([by]) : keys, me = this, total = file.header.rows, done = 0, k = 0, last = null;
            var mk = function () { var c = {}, q; for (q = 0; q < keys.length; q++) c[keys[q]] = { n: 0, sum: 0, mean: NaN, min: Infinity, max: -Infinity, estSum: 0 }; return c; };
            var cols = mk(), groups = by ? new Map() : null;
            var add = function (c, v) { if (typeof v === 'number' && v === v) { c.n++; c.sum += v; if (v < c.min) c.min = v; if (v > c.max) c.max = v; } };
            var step = function () {
              if (k >= blocks.length) return last;
              var i = k++;
              return me.columns(i, { keys: want, nulls: 'NaN' }).then(function (b) {
                var n = b.n, q, j, a, g, lab, gb = by ? b.cols[by] : null, sc;
                for (q = 0; q < keys.length; q++) { a = b.cols[keys[q]]; if (!a) continue; for (j = 0; j < n; j++) add(cols[keys[q]], a[j]); }
                if (gb) for (j = 0; j < n; j++) { lab = gb[j]; g = groups.get(lab); if (!g) { g = { rows: 0, estRows: 0, cols: mk() }; groups.set(lab, g); } g.rows++; for (q = 0; q < keys.length; q++) { a = b.cols[keys[q]]; if (a) add(g.cols[keys[q]], a[j]); } }
                done += n; sc = done ? total / done : 0;
                var fin = function (cs) { for (var key in cs) { var c = cs[key]; c.mean = c.n ? c.sum / c.n : NaN; c.estSum = c.sum * sc; } };
                fin(cols); if (groups) groups.forEach(function (gg) { gg.estRows = gg.rows * sc; fin(gg.cols); });
                last = { block: i, blocks: blocks.length, rows: done, total: total, share: total ? done / total : 1, cols: cols, groups: groups };
                if (typeof onStep === 'function' && onStep(last) === false) return last;
                return step();
              });
            };
            return Promise.resolve().then(step);
          },
          rows: function (o) {
            o = o || {}; var from = o.from || 0, count = o.count == null ? Infinity : o.count, tb = o.table || 0, out = [], k = 0;
            if (raw) return getAll().then(function (all) { return unpackRows(all, o); });
            var step = function () {   /* one block at a time, in order: memory holds one block */
              while (k < blocks.length && ((blocks[k][5] || 0) !== tb || at[k] + blocks[k][3] <= from)) k++;
              if (k >= blocks.length || out.length >= count) return out;
              var i = k++, lo = Math.max(0, from - at[i]), hi = Math.min(blocks[i][3], lo + (count - out.length));
              return fetch(i).then(function (x) { var r = decode(i, x, lo, hi); for (var q = 0; q < r.length; q++) out.push(r[q]); return step(); });
            };
            return Promise.resolve().then(step);
          }
        };
        // readAhead() (since 0.10.2, opt-in): when the page is idle, read and decode the first block not read yet (block 1 after a first screen), so the next big read does not
        // pay the browser's warm-up. One block per call, one at a time, after any read in progress. true when a block was read, false for a raw or fully read file or on an error (it is only a hint).
        ['rows', 'block'].forEach(function (nm) { var f0 = R[nm]; R[nm] = function () { var p = f0.apply(R, arguments); tail = p.then(function () {}, function () {}); return p; }; });
        R.readAhead = function () {
          var job = function () {
            return new Promise(function (res) { if (typeof requestIdleCallback === 'function') requestIdleCallback(function () { res(); }, { timeout: 1000 }); else setTimeout(res, 0); }).then(function () { return tail; }).then(function () {
              var i = 0; if (raw) return false; while (i < blocks.length && seen[i]) i++;
              if (i >= blocks.length) return false;
              return R.block(i).then(function () { return true; });
            }).catch(function () { return false; });
          };
          return (ahead = ahead.then(job, job));
        };
        return R;
      });
    });
  }
  // ---- one call without init() (since 0.5.1): before init() has finished, pack and the readers load the WebAssembly themselves and give a promise of the usual result,
  // so `await LfcPack.pack(text)` and `await LfcPack.unpack(bytes)` work as the only line. Once loaded they answer at once, as before (await works on both).
  function auto(fn, write) {
    return function () {
      var a = arguments;
      if (write ? S.sh : S.zdec) return fn.apply(null, a);
      if (write && !WASM['zstd-full']) return fn.apply(null, a);   /* the read-only build: the usual message */
      return init(write ? undefined : { readOnly: true }).then(function () { return fn.apply(null, a); });
    };
  }
  // warm(): opt-in, call once when the page is idle (since 0.6.1). Starts the WebAssembly, then packs and opens one made-up 400-row table set, each step in a task of
  // its own, so the first real save and open skip most of the compile and warm-up cost. Returns the same promise every time: true, or false if it could not run.
  var warmP = null;
  // B43: a 485-byte flat file of 300 rows { a: i % 50, b: i / 4, c: i % 3 ? null : i } (packRows, check crc32), so warm() needs no save to reach the read paths
  var WARM_FLAT = 'LQAAAHsiayI6ImYiLCJuIjozMDAsIm0iOlsyNjgsMTQwXSwicGwiOlsxMTQsMjRdfSi1L/1gDAAVBADChxgcYGvTAbY4J5XpM3EScX1gJgkwCRKhMR9QEERxAQ01hLAD7B2eEpLbDAW8a0MIKwCckyP3LpAvbluOBpMnhq3ExXyxpJa7FpaQXFkoyU3OuB/OmRumqItWd8Q9ffLlsRQ3AQsAVwwCC4WiMAC8FzhMBMUnQGBlARSegxY7ojXxKLUv/SByfQAAIP//D/8DAJIqQUBiJMACKLUv/WAsAIUAACAAAmECAwDFqigQiHARwAIotS/9YCwATQAAEAAZAQAnKsACKLUv/SAmVQAAILZt2w0BADpuCCi1L/0gZEUAABAAAwEAPwEsASi1L/0g0y0FAOKKIx9QS+vEYWy+OIgq6FbmO+tM3ObYCtGEQScMr7pmHJICC7iQLEvjwS26UIkOWbo8xwAH0qRAa7/HVfI/UnrDf3n7SOgk9N5sm/LldX5WjY43Q8jMgNZ4FVlPiPvPwfe6OsuMZSZBmgRYaDLa4ALEcwoGD4m6NIHLIVHo9lIF8RIxQZcZLVUUiUQbMrPTpAkHADMjpnOXxPbkWQyIlfScOtpwBq8AAACNMeAQAQABAExGQzE=';
  // B76 (owner card 11.15, both browsers): warm({ rows }) also packs the first 3,000 of the caller's own rows three times, each pack in a task of its own, so the first real packRows has run the same row paths; the bytes of later saves do not change. Returns the same promise for the same call shape; without rows it is the plain warm() below.
  var warmRowsP = null;
  function warm(o) {
    var base = warmBase();
    if (!o || !o.rows || !o.rows.length) return base;
    if (warmRowsP) return warmRowsP;
    var sample = o.rows.length > 3000 ? o.rows.slice(0, 3000) : o.rows, k = 0, step = function (ok) {
      if (!ok || k === 3) return ok === true;
      k++;
      return new Promise(function (res) { setTimeout(function () { try { packRows(sample); res(true); } catch (e) { res(false); } }, 0); }).then(step);
    };
    warmRowsP = base.then(step, function () { return false; });
    return warmRowsP;
  }
  function warmBase() {
    if (warmP) return warmP;
    var later = function (f) { return new Promise(function (res) { setTimeout(function () { try { res(f()); } catch (e) { res(false); } }, 0); }); };
    var file = null;
    warmP = init().then(function () { return later(function () {
      var nodes = [], links = [], i;
      for (i = 0; i < 400; i++) nodes.push({ id: 'n' + i, label: 'Item ' + (i % 97), group: 'g' + (i % 7), x: i * 1.25, y: (i * 7919) % 1000 / 10, size: i % 13, on: i % 3 === 0, tags: i % 5 ? ['a', 'b' + (i % 4)] : [], attrs: { kind: 'k' + (i % 3), score: i / 7 } });
      for (i = 0; i < 1200; i++) links.push({ source: 'n' + (i % 400), target: 'n' + ((i * 31 + 7) % 400), value: (i % 17) + 0.5, label: i % 9 ? '' : 'link ' + i });
      file = packTables({ meta: { name: 'warm', created: 1700000000000 }, nodes: nodes, links: links }); return true;
    }); }).then(function (ok) { return ok && later(function () { unpackTables(file); file = null; return true; }); })
      // B43: one tiny flat table through aggregate and typed column reads, so the first real call on the page does not pay the warm-up of those paths; one small task per step (each well under 8 ms)
      // B50: a few hundred tiny calls of each bdec kernel in their own idle task (about 1-4 ms), so the first real aggregate runs them in the optimizing tier; init() stays as it was (owner card, option C)
      .then(function (ok) { return ok && later(function () { S.bdw = bdWarm(300); return true; }); })
      .then(function (ok) { return ok && later(function () { file = fromB64(WARM_FLAT); aggregate(file, { key: 'b' }); return true; }); })
      .then(function (ok) { return ok && later(function () { aggregate(file, { key: 'c', by: 'a' }); return true; }); })
      .then(function (ok) { return ok && later(function () { unpackColumns(file, { nulls: 'NaN' }); file = null; return true; }); })
      .then(function (ok) { return ok === true; }, function () { return false; });
    return warmP;
  }
  var api = { _waStats: function () { var z = S.zdec; return { restarts: WA.restarts, moved: WA.moved, want: WA.want, outCap: z && z.outCap ? z.outCap() : 0, inCap: z && z.inCap ? z.inCap() : 0, mem: z ? z.memBuf().byteLength : 0, arena: ARENA.buf ? ARENA.buf.byteLength : 0 }; }, _wa: function (on, est) { WA_ON = !!on; if (est != null) WA.est = est; arenaDrop(); return { restarts: WA.restarts, moved: WA.moved, want: WA.want, outCap: S.zdec && S.zdec.outCap ? S.zdec.outCap() : 0, inCap: S.zdec && S.zdec.inCap ? S.zdec.inCap() : 0, mem: S.zdec ? S.zdec.memBuf().byteLength : 0 }; }, _arena: function (on, ms) { ARENA_ON = !!on; if (ms != null) ARENA_MS = ms; arenaDrop(); return ARENA_ON; }, _arenaBytes: function () { return ARENA.buf ? ARENA.buf.byteLength : 0; }, trim: trim, clearCache: clearCache, cacheLimit: cacheLimit, cacheBytes: cacheBytes, _trimPacker: trimPacker, _helperTrimMs: function (ms) { HELPER_TRIM_MS = ms; }, _autoTrimMs: function (ms) { AUTO_TRIM_MS = ms; if (S.idle) { clearTimeout(S.idle); S.idle = null; } }, hash: hash, aggregate: auto(aggregate, false), unpackColumns: auto(unpackColumns, false), summary: auto(summary, false), pyramids: auto(pyramids, false), graph: auto(graph, false), geo: auto(geo, false), view: auto(view, false), views: auto(views, false), addGraph: auto(function (file, g, table) { return addGraph(bytesOf(file), graphBuild(g, table)); }, true), _addSection: function (b, id, p) { need(true); return addSection(b, id, p); }, _sumCol: function (k, col, n, q) { return sumColumn(k, col, n, undefined, q !== null && typeof q === "object" ? sumReq(n, q.q !== false, q.pyramids) : q !== false); }, packRows: auto(packRows, true), packTables: auto(function (x, o) { return o && o.base ? packDelta(x, o) : packTables(x, o); }, true), unpackTables: auto(unpackTables, false), pool: function (o) { return init({ readOnly: true }).then(function () { return makePool(o); }); }, _job: function (m) { return runJob(m); }, init: init, pack: auto(pack, true), packRowsParallel: packRowsParallel, packColumnsParallel: packColumnsParallel, unpackColumnsParallel: unpackColumnsParallel, unpackRowsParallel: unpackRowsParallel, packParallel: packParallel, packParallelStream: packParallelStream, warmPack: warmPack, warm: warm, packStream: packStream, packBlock: packBlock, unpack: auto(unpack, false), info: auto(info, false), metadata: auto(metadata, false), unpackRows: auto(unpackRows, false), open: open, stats: auto(stats, false), unpackText: auto(unpackText, false), version: '0.27.2', apiVersion: 0 };
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // ================================================================ delta saves v2 (prototype, off by default): packTables(x, { base }) / unpackTables(file, { base })
  // A delta file is a normal file (written by packTables) holding a patch: for every table of x, the base rows to drop and the new rows to put in their place, in order, so any row shape (flat,
  // nested, optional keys) works and an edit costs about its own rows. The rows are found by comparing each row's JSON text with the base's, so no zstd or layout knowledge is involved.
  // Footer section 17 (required) = { v: 2, base: XXH64 of the base file's bytes }: a reader without the base, or with another one, refuses. The base must be a full file, not a delta.
  // The base's row texts are kept for the next save (one base only, until clearCache()), so the second delta save against the same base is a compare and a small pack.
  var DELTA_VERSION = 2, DELTA_BASE = null;
  var DELTA_CHUNK = 64;   // rows compared as one text first: a chunk that did not change costs one JSON.stringify instead of one per row
  function baseChunk(B, name, g) {   // the text JSON.stringify gives for rows g*64.. of the base (kept, built from the row texts)
    var cs = B.cs[name] || (B.cs[name] = []), c = cs[g];
    if (c === undefined) cs[g] = c = '[' + B.strs[name].slice(g * DELTA_CHUNK, (g + 1) * DELTA_CHUNK).join(',') + ']';
    return c;
  }
  // rows of one table: a chunk-wise first pass finds the chunks that changed, and only their rows are compared one by one; many changed chunks (rows inserted or removed shift all that follows): the whole table row by row
  function diffTable(B, name, v) {
    var a = B.strs[name], na = a.length, nv = v.length, G = DELTA_CHUNK, nc = Math.ceil(Math.max(na, nv) / G), g, dirty = 0, runs = [], run = null, i, j, texts, d, ops = [], ins = [], x, b;
    for (g = 0; g < nc; g++) {
      if (g * G < nv && g * G < na && JSON.stringify(v.slice(g * G, (g + 1) * G)) === baseChunk(B, name, g)) { run = null; continue; }
      dirty++; if (dirty > 8 && dirty * 5 > g + 1) return fullDiff(a, v);
      if (run && run[1] === g) run[1] = g + 1; else { run = [g, g + 1]; runs.push(run); }
    }
    for (i = 0; i < runs.length; i++) {
      b = runs[i][0] * G; x = Math.min(nv, runs[i][1] * G); texts = new Array(Math.max(0, x - b));
      for (j = b; j < x; j++) texts[j - b] = rowText(v[j]) || 'null';
      d = diffRows(a.slice(b, Math.min(na, runs[i][1] * G)), texts);
      for (j = 0; j < d.ops.length; j += 3) ops.push(d.ops[j] + b, d.ops[j + 1], d.ops[j + 2]);
      for (j = 0; j < d.ins.length; j++) ins.push(d.ins[j] + b);
    }
    return { ops: ops, ins: ins };
  }
  // opts.dirty = { table: [row numbers that may have changed] }: when the table has as many rows as the base, only those rows are compared (the others are taken as unchanged, so the caller must list every edit)
  function dirtyDiff(a, v, rows) {
    var idx = Array.from(new Set(rows)).filter(function (q) { return q >= 0 && q < v.length; }).sort(function (p, q) { return p - q; }), ops = [], ins = [], i, q, last = -2;
    for (i = 0; i < idx.length; i++) {
      q = idx[i];
      if ((rowText(v[q]) || 'null') === a[q]) continue;
      if (q === last + 1 && ops.length) { ops[ops.length - 2]++; ops[ops.length - 1]++; } else ops.push(q, 1, 1);
      ins.push(q); last = q;
    }
    return { ops: ops, ins: ins };
  }
  function fullDiff(a, v) { var t = new Array(v.length), j; for (j = 0; j < v.length; j++) t[j] = rowText(v[j]) || 'null'; return diffRows(a, t); }
  function rowText(r) { var t = JSON.stringify(r); return t === undefined ? null : t; }
  function deltaBaseInfo(base) {
    var bytes = bytesOf(base), h, f, t, names, strs = {}, i, j, a, s;
    if (DELTA_BASE && (DELTA_BASE.bytes === bytes || (DELTA_BASE.bytes.length === bytes.length && DELTA_BASE.hash === hash(bytes, 'xxh64')))) return DELTA_BASE;
    f = openFile(bytes);
    if (f.footer.sec[SEC_DELTA]) throw new Error('LfcPack: base must be a full save, not a delta');
    h = hash(bytes, 'xxh64'); t = unpackTables(bytes); names = Object.keys(t);
    for (i = 0; i < names.length; i++) { a = t[names[i]]; if (Array.isArray(a)) { s = new Array(a.length); for (j = 0; j < a.length; j++) s[j] = rowText(a[j]) || 'null'; strs[names[i]] = s; } else strs[names[i]] = rowText(a); }
    return (DELTA_BASE = { bytes: bytes, hash: h, strs: strs, cs: {} });
  }
  // rows of a (base texts) to rows of b (new texts) -> { ops: [at, del, count, ...], ins: indices of the new rows that are put in }; the common start and end are not listed
  function diffRows(a, b) {
    var na = a.length, nb = b.length, i = 0, j = 0, ea = na, eb = nb, ops = [], ins = [], at = -1, del = 0, cnt = 0, W = 48, k, kd, ki;
    while (i < na && j < nb && a[i] === b[j]) { i++; j++; }
    while (ea > i && eb > j && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    while (i < ea || j < eb) {
      if (i < ea && j < eb && a[i] === b[j]) { if (at >= 0) { ops.push(at, del, cnt); at = -1; del = 0; cnt = 0; } i++; j++; continue; }
      if (at < 0) at = i;
      if (i >= ea) { ins.push(j++); cnt++; continue; }
      if (j >= eb) { del++; i++; continue; }
      if (i + 1 < ea && j + 1 < eb && a[i + 1] === b[j + 1]) { del++; i++; ins.push(j++); cnt++; continue; }
      kd = 0; ki = 0;
      for (k = 1; k <= W && (!kd || !ki); k++) { if (!kd && i + k < ea && a[i + k] === b[j]) kd = k; if (!ki && j + k < eb && b[j + k] === a[i]) ki = k; }
      if (kd && (!ki || kd <= ki)) { del += kd; i += kd; }
      else if (ki) { for (k = 0; k < ki; k++) { ins.push(j++); cnt++; } }
      else { del++; i++; ins.push(j++); cnt++; }
    }
    if (at >= 0) ops.push(at, del, cnt);
    return { ops: ops, ins: ins };
  }
  function footerParts(zs, file) {   // the footer's sections with their flags, in file order
    var n = file.length, flen = rd32(file, n - 16), f = file.subarray(n - 16 - flen, n - 16), body = f[0] === 1 ? zs.decompress(f.subarray(1)) : f.subarray(1), out = [], p = 0;
    while (p < body.length) { var len = rd32(body, p + 4); out.push({ id: rd16(body, p), flags: rd16(body, p + 2), payload: body.slice(p + 8, p + 8 + len) }); p += 8 + len; }
    return { secs: out, bodyEnd: n - 16 - flen };
  }
  function packDelta(obj, opts) {
    var B = deltaBaseInfo(opts.base), names = Object.keys(obj), meta = [], P = {}, vals = {}, nv = 0, i, j, v, d, rows, texts, popts = {}, k, any = 0, out, fp, zs;
    for (k in opts) if (k !== 'base' && k !== 'meta' && k !== 'dirty') popts[k] = opts[k];
    for (i = 0; i < names.length; i++) {
      v = obj[names[i]];
      if (Array.isArray(v)) {
        d = !Array.isArray(B.strs[names[i]]) ? fullDiff([], v) : (opts.dirty && Array.isArray(opts.dirty[names[i]]) && v.length === B.strs[names[i]].length) ? dirtyDiff(B.strs[names[i]], v, opts.dirty[names[i]]) : diffTable(B, names[i], v);
        rows = new Array(d.ins.length); for (j = 0; j < d.ins.length; j++) rows[j] = v[d.ins[j]];
        meta.push({ n: names[i], k: 'r', len: v.length, ops: d.ops }); P['t' + i] = rows;
      } else {
        texts = rowText(v === undefined ? null : v);
        if (texts === B.strs[names[i]] && !Array.isArray(B.strs[names[i]])) meta.push({ n: names[i], k: 'v', same: 1 });
        else { meta.push({ n: names[i], k: 'v' }); vals[names[i]] = v === undefined ? null : v; nv++; }
      }
    }
    P.meta = { d: meta }; P.vals = vals;
    out = packTables(P, popts); zs = S.zfull;
    fp = footerParts(S.zdec, out);
    fp.secs.push({ id: SEC_DELTA, flags: 1, payload: te.encode(JSON.stringify({ v: DELTA_VERSION, base: B.hash })) });
    return concat([out.subarray(0, fp.bodyEnd), writeFooter(zs, fp.secs, true, rd16(out, out.length - 8))]);
  }
  function deltaInfo(file) { var s = file.footer.sec[SEC_DELTA]; return s ? JSON.parse(tdr.decode(s)) : null; }
  // the tables a delta stands for: the base's rows with the patch applied
  function unpackDelta(bytes, opts) {
    var file = openFile(bytes), info = deltaInfo(file), P, base, bt, out = {}, i, j, m, a, ins, res, ai, ii, o;
    if (!opts || !opts.base) throw new Error('LfcPack: this file is a delta: pass { base } (the full save it was made against)');
    base = bytesOf(opts.base);
    if (info.v !== DELTA_VERSION) throw new Error('LfcPack: unknown delta version ' + info.v);
    if (info.base !== hash(base, 'xxh64')) throw new Error('LfcPack: this delta belongs to a different base save');
    if (deltaInfo(openFile(base))) throw new Error('LfcPack: base must be a full save, not a delta');
    P = unpackTablesPlain(bytes, {}); bt = opts.baseTables || unpackTables(base); // opts.baseTables: the tables the base was saved from or read into (unmodified); their rows are shared with the result, not copied
    for (i = 0; i < P.meta.d.length; i++) {
      m = P.meta.d[i];
      if (m.k === 'v') { out[m.n] = m.same ? bt[m.n] : P.vals[m.n]; continue; }
      a = Array.isArray(bt[m.n]) ? bt[m.n] : []; ins = P['t' + i] || []; res = []; ai = 0; ii = 0;
      for (j = 0; j < m.ops.length; j += 3) {
        for (; ai < m.ops[j]; ai++) res.push(a[ai]);
        ai += m.ops[j + 1];
        for (o = 0; o < m.ops[j + 2]; o++) res.push(ins[ii++]);
      }
      for (; ai < a.length; ai++) res.push(a[ai]);
      if (res.length !== m.len) throw new Error('LfcPack: the delta does not fit its base (table ' + m.n + ')');
      out[m.n] = res;
    }
    return out;
  }
  function dropDeltaBase() { DELTA_BASE = null; }
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  // How many helpers by default: the core-plan rule (modules/core-plan 1.0): real cores (threads / 2 from 8 threads up) minus keep, at most half of
  // the memory at 256 MB a helper (memory unknown: 4 GB), at most 8, at least 1. Node: its own thread count by the same rule. opts.workers still wins.
  function planHelpers(keep) {
    var nav = typeof navigator !== 'undefined' && navigator || {}, t = Math.floor(+nav.hardwareConcurrency) || (typeof require === 'function' && typeof process === 'object' && require('os').cpus().length) || 4;
    var c = t >= 8 ? Math.ceil(t / 2) : t, m = +nav.deviceMemory || 4;
    return Math.max(1, Math.min(c - (keep || 0), Math.floor(m * 2), 8));
  }

  // ================================================================ helper workers: only byte work moves (CRC, zstd, number columns); strings and rows are built on the calling thread
  function workerSource(full) {
    return 'var JF = (' + jfFactory.toString() + ')(), ready = JF.init(' + (full ? '{}' : '{ readOnly: true }') + '), send, onMsg;\n' +
      'if (typeof self === "undefined" && typeof require === "function") { var wt = require("worker_threads"); send = function (m, t) { wt.parentPort.postMessage(m, t); }; wt.parentPort.on("message", function (m) { onMsg(m); }); }\n' +
      'else { send = function (m, t) { self.postMessage(m, t); }; self.onmessage = function (e) { onMsg(e.data); }; }\n' +
      'onMsg = function (m) { ready.then(function () { if (m.kind === "t") { JF._trimPacker(); return; } if (m.kind === "p") send({ id: m.id, started: true }, []); var go = function () { var r = JF._job(m); send(r.msg, r.transfer); }; if (m.blob) m.blob.slice(m.a, m.e).arrayBuffer().then(function (x) { m.buf = new Uint8Array(x); m.blob = null; go(); }, function (er) { send({ id: m.id, error: "blob read failed: " + (er && er.message || er) }, []); }); else go(); }); };\n';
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
    } catch (e) { return { msg: { id: m.id, error: String(e && e.message || e) }, transfer: [] }; }
  }
  function tmNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function makePool(opts) {   // -> Promise of { unpack(bytes, opts), size, close() }
    opts = opts || {};
    var hc = planHelpers(0);
    var size = opts.workers || Math.min(2, planHelpers(1)), src = workerSource(), ws = [], i, url = null, W, inflight = [], pending = new Map(), nextJob = 0;
    function spawn() {
      var w;
      if (typeof Worker === 'function') { url = url || URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(url); w.onmessage = function (e) { done(w, e.data); }; w.onerror = function (e) { failAll(new Error('helper worker failed: ' + (e && e.message))); }; w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); }; }
      else { W = W || require('worker_threads').Worker; w = new W(src, { eval: true }); w.on('message', function (m) { done(w, m); }); w.on('error', failAll); w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); }; }
      w.busy = 0; return w;
    }
    // Byte accounting (since 0.9.0). Every job carries the byte size of the block it sends. "queued" = waiting for a helper; "in flight" = posted,
    // answer not yet back. A job's bytes are released when its answer arrives, when its call is cancelled, or when the pool fails; never when it
    // merely starts. Worker count limits jobs, not bytes: maxInflightBytes (opt) is the byte limit for posted jobs. A single block larger than
    // the limit still runs, alone, so a call never waits forever.
    var maxInflight = opts.maxInflightBytes > 0 ? opts.maxInflightBytes : Infinity;
    var st = { queuedJobs: 0, queuedBytes: 0, queuedCopyBytes: 0, inflightJobs: 0, inflightBytes: 0, peakInflightBytes: 0, peakHeldCopyBytes: 0, copiedBytes: 0, cancelledJobs: 0 };
    function held() { return st.queuedCopyBytes + st.inflightBytes; }
    function note() { if (st.inflightBytes > st.peakInflightBytes) st.peakInflightBytes = st.inflightBytes; if (held() > st.peakHeldCopyBytes) st.peakHeldCopyBytes = held(); }
    var jobs = [], active = 0, wake = null;
    function failAll(e) { pending.forEach(function (p) { p.reject(e); }); pending.clear(); jobs.length = 0; st.queuedJobs = st.queuedBytes = st.queuedCopyBytes = st.inflightJobs = st.inflightBytes = 0; }
    function done(w, m) {
      w.busy--; var p = pending.get(m.id); pending.delete(m.id);
      if (p) { st.inflightJobs--; st.inflightBytes -= p.bytes; }
      if (m.error) { if (p) p.reject(new Error(m.error)); } else if (p) p.resolve(m.F);
      pump();
    }
    function pump() {
      while (jobs.length) {
        var w = null, q; for (q = 0; q < ws.length; q++) if (ws[q].busy < 2 && (!w || ws[q].busy < w.busy)) w = ws[q];
        if (!w) return;
        var j = jobs[0];
        if (st.inflightJobs > 0 && st.inflightBytes + j.bytes > maxInflight) return;   // over the byte limit: wait for an answer (a job alone always runs)
        jobs.shift(); st.queuedJobs--; st.queuedBytes -= j.bytes;
        if (j.m.buf) st.queuedCopyBytes -= j.bytes; else { j.m.buf = j.make(); j.make = null; st.copiedBytes += j.bytes; }   // stable input: the private copy is made only now
        var p = pending.get(j.m.id); p.bytes = j.bytes; st.inflightJobs++; st.inflightBytes += j.bytes; note();
        w.busy++; w.post(j.m, [j.m.buf.buffer]);
      }
    }
    // make: returns the private copy; called at once (default) or at dispatch (stable input). call: the unpack call's record, for cancelling.
    function submit(m, bytes, make, lazy, call) {
      return new Promise(function (resolve, reject) {
        m.id = nextJob++; pending.set(m.id, { resolve: resolve, reject: reject, bytes: 0, call: call });
        var j = { m: m, bytes: bytes, make: make, call: call };
        if (!lazy) { m.buf = make(); j.make = null; st.copiedBytes += bytes; st.queuedCopyBytes += bytes; }
        jobs.push(j); st.queuedJobs++; st.queuedBytes += bytes; note(); pump();
      });
    }
    function cancel(call, err) {   // drop this call's queued jobs now; its posted jobs finish in their helper and their answers are dropped
      for (var q = jobs.length - 1; q >= 0; q--) {
        var j = jobs[q]; if (j.call !== call) continue;
        jobs.splice(q, 1); st.queuedJobs--; st.queuedBytes -= j.bytes; if (j.m.buf) st.queuedCopyBytes -= j.bytes; j.m.buf = null; st.cancelledJobs++;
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
      if (o.keys) { want = {}; for (k = 0; k < o.keys.length; k++) want[o.keys[k]] = 1; if (range) want[range.key] = 1; }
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
      results.forEach(function (r) { r.catch(function () {}); });   // a cancelled call rejects once, below; its other block promises must not report unhandled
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
    function wantOf(keys) { var w = {}; keys.forEach(function (k) { w[k] = 1; }); return w; }
    function abortError(sg) { var r = sg && sg.reason; if (r instanceof Error) return r; var e = new Error('LfcPack: pool read cancelled'); e.name = 'AbortError'; return e; }
    function stats() { var o2 = {}, k2; for (k2 in st) o2[k2] = st[k2]; o2.heldCopyBytes = held(); o2.maxInflightBytes = maxInflight === Infinity ? 0 : maxInflight; return o2; }
    return Promise.resolve({ size: size, unpack: unpackPool, stats: stats, close: function () { ws.forEach(function (w) { w.kill(); }); if (url) URL.revokeObjectURL(url); } });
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
          idleHelpers = idleHelpers.concat(ws); ws = []; armIdle(3000);   // also after a failed run: helpers other calls left idle still get their closing time
        }
        function fail(err) { if (failed) return; failed = true; release(false); reject(err instanceof Error ? err : new Error(String(err && err.message || err))); }
        function onMsg(i, m, next, w2) {
          if (m.started) { if (tm) tm.groups[i].started = Date.now() - T0; if (next) { var n2 = next; next = null; n2(); } return; }
          if (m.error) { fail(new Error(m.error)); return; }
          if (tm) tm.groups[i].done = Date.now() - T0;
          if (sentWith[i] === 't') picked[i] = m.picked;
          if (pickWait && i === 0) {
            pickWait = false; curPick = m.picked === 0 ? 0 : 1;
            for (var j = 1; j < results.length; j++) if (results[j] && sentWith[j] === 't' && picked[j] != null && picked[j] !== curPick) { results[j] = undefined; left++; redo.push(j); }
            while (redo.length && parked.length) give(parked.pop(), null);
            if (redo.length) { var w3 = takeHelper(); ws.push(w3); give(w3, null); }
          } else if (!pickWait && i !== 0 && ((sentWith[i] === 't' && picked[i] != null && picked[i] !== curPick) || (sentWith[i] !== 't' && sentWith[i] !== undefined && sentWith[i] !== curPick))) { redo.push(i); if (w2) give(w2, null); return; }
          results[i] = m; if (w2 && (dyn || redo.length)) give(w2, null); if (--left === 0 && !failed) { release(true); try { var ts = Date.now(); var out = stitch(results, b.length, jopts); if (tm) { tm.stitchMs = Date.now() - ts; tm.total = Date.now() - T0; } resolve(out); } catch (er) { reject(er); } }
        }
        var nextGroup = 0, helpersStarted = 0;
        function give(w2, nx) {   // hand this helper the next job, or keep it for later calls when none is left
          if (failed) return;
          if (nextGroup >= groups.length && !redo.length) { if (w2) parked.push(w2); if (nx) nx(); return; }
          var i = redo.length ? redo.shift() : nextGroup++, t1 = Date.now(), slice = blob ? null : Uint8Array.prototype.slice.call(b, groups[i][0], groups[i][1]);
          if (tm) tm.groups[i] = { takeMs: 0, copyMs: Date.now() - t1, posted: Date.now() - T0, bytes: groups[i][1] - groups[i][0] };
          w2.listen(function (m) { onMsg(i, m, nx, w2); }, fail);
          var jo = jopts; if (pickWait) { jo = Object.assign({}, jopts, { _tryFirst: true }); sentWith[i] = 't'; } else if (jopts._pick == null && jopts.paths === 'auto' && !PATHS_RULE) { jo = Object.assign({}, jopts, { _pick: curPick }); sentWith[i] = curPick; }
          if (blob) w2.post({ id: i, kind: 'p', buf: null, blob: blob, a: groups[i][0], e: groups[i][1], opts: jo }, []);
          else w2.post({ id: i, kind: 'p', buf: slice, opts: jo }, [slice.buffer]);
        }
        function start() {   // helpers start one at a time: the next one starts when this one has its slice and has begun packing
          if (helpersStarted >= w || nextGroup >= groups.length || failed) return;
          helpersStarted++; var w2 = takeHelper(); ws.push(w2); give(w2, start);
        }
        start();
      });
    });
  }
  var idleHelpers = [], idleTimer = null, trimTimer = null, HELPER_TRIM_MS = -1, packUrl = null;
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
  function b35Num(blocks, k) { for (var i = 0; i < blocks.length; i++) { var v = blocks[i].cols[k]; if (v && (Array.isArray(v) || blocks[i].present[k])) return false; } return true; }
  function b35Target(into, k, n, T) {   // since 0.15.0: the caller's Float64Array for key k (unpackColumnsParallel { into }), checked as unpackColumns checks it; the joined column is written there instead of into a new array
    var t = into && into[k]; if (!t) return new T(n);
    if (!(t instanceof Float64Array)) throw new Error('LfcPack: into.' + k + ' must be a Float64Array');
    if (t.length < n) throw new Error('LfcPack: into.' + k + ' holds ' + t.length + ' values but the file needs ' + n);
    return t.length === n ? t : t.subarray(0, n);
  }
  function b35Join(blocks, n, nan, into) {
    var keys = [], seen = {}, i, j, k, out = {}, b, v, T, off, a;
    for (i = 0; i < blocks.length; i++) for (j = 0; j < blocks[i].keys.length; j++) { k = blocks[i].keys[j]; if (!seen[k]) { seen[k] = 1; keys.push(k); } }
    for (j = 0; j < keys.length; j++) { k = keys[j]; T = undefined;
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; v = b.cols[k]; if (!v || b.present[k] || Array.isArray(v)) { T = Array; break; } var C = Array.isArray(v) ? Array : v.constructor; if (T === undefined) T = C; else if (T !== C) T = (T === Array || C === Array) ? Array : Float64Array; }
      if (T !== Array) { a = b35Target(into, k, n, T); off = 0; for (i = 0; i < blocks.length; i++) { v = blocks[i].cols[k]; a.set(v, off); off += v.length; } out[k] = a; continue; }
      if (nan && b35Num(blocks, k)) { a = b35Target(into, k, n, Float64Array); off = 0; for (i = 0; i < blocks.length; i++) { v = blocks[i].cols[k]; if (v) a.set(v, off); else a.fill(NaN, off, off + blocks[i].n); off += blocks[i].n; } out[k] = a; continue; }
      a = new Array(n); off = 0;
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; v = b.cols[k]; var pr = b.present[k], m = b.n, q, z = 0;
        if (!v) { for (q = 0; q < m; q++) a[off + q] = undefined; }
        else if (!pr) { for (q = 0; q < m; q++) a[off + q] = v[q]; }
        else for (q = 0; q < m; q++) a[off + q] = (pr[q >> 3] >> (q & 7)) & 1 ? v[z++] : undefined;
        off += m; }
      out[k] = a; }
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
      for (i = 0; i < blocks.length; i++) { n += blocks[i].n; for (k in blocks[i].dates) info[k] = blocks[i].dates[k]; }
      res = b35Join(blocks, n, opts.nulls === 'NaN', opts.into); Object.defineProperty(res, 'dates', { value: info }); return res;
    });
    return init({ readOnly: true }).then(function () {
      var file = openFile(bytes), nb = file.blocks.length, n = 0, i, nest = false, hc = planHelpers(0), w = Math.min(opts.workers || planHelpers(1), 4);
      for (i = 0; i < nb; i++) { if (file.blocks[i][4] === 'n') nest = true; n += file.blocks[i][3]; }
      if (nest) return here(bytes, n);   // a nested block (helpers read flat blocks only): this thread
      if (nb < 2 || w < 1) return here(bytes, n);
      if (!B35_POOL && !(globalThis.__B35AUTO === 0)) {   // B35b auto start: the first read joins on this thread (no helper start-up to wait for), then helpers start for the next read
        var out0 = here(bytes, n);
        setTimeout(function () { if (!B35_POOL) { B35_W = w; B35_POOL = makePool({ workers: w }); clearTimeout(B35_TIMER); B35_TIMER = setTimeout(function () { var q = B35_POOL; B35_POOL = null; if (q) q.then(function (p) { p.close(); }); }, 10000); if (B35_TIMER.unref) B35_TIMER.unref(); } }, 0);
        return out0; }
      clearTimeout(B35_TIMER);
      var pp = B35_POOL && B35_W === w ? B35_POOL : (B35_POOL ? B35_POOL.then(function (p) { p.close(); }) : Promise.resolve()).then(function () { B35_W = w; return (B35_POOL = makePool({ workers: w })); });
      return Promise.resolve(pp).then(function (pool) { return pool.unpack(bytes, { _columns: true, _nan: opts.nulls === 'NaN', stable: true, keys: opts.keys, _onBlock: onBlock || null }); }).then(function (blocks) {
        B35_TIMER = setTimeout(function () { var q = B35_POOL; B35_POOL = null; if (q) q.then(function (p) { p.close(); }); }, 10000); if (B35_TIMER.unref) B35_TIMER.unref();
        return b35Join(blocks, n, opts.nulls === 'NaN', opts.into); });
    });
  }
  // B38 (research): unpackRowsParallel(bytes, { workers }) -> Promise of the rows unpackRows returns, for whole-table reads of flat-row files.
  // Helpers decode the blocks; the calling thread builds each block's rows in block order, with a yield between blocks (as B31 does for saves), so no single pause holds the page for the whole table.
  // Auto start like B35b: the first call reads on this thread and then starts helpers for the next call; they close after 10 s idle. Any other option, a one-block file or a non-flat block goes to unpackRows.
  var B38_POOL = null, B38_TIMER = null, B38_W = 0;
  function b38Arm() { clearTimeout(B38_TIMER); B38_TIMER = setTimeout(function () { var q = B38_POOL; B38_POOL = null; if (q) q.then(function (p) { p.close(); }); }, 10000); if (B38_TIMER.unref) B38_TIMER.unref(); }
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
      var pp = B38_POOL && B38_W === w ? B38_POOL : (B38_POOL ? B38_POOL.then(function (p) { p.close(); }) : Promise.resolve()).then(function () { B38_W = w; return (B38_POOL = makePool({ workers: w })); });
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
  function colTable(obj, who) {
    var keys = Object.keys(obj || {}), A = [], G = [], n = -1, j, a;
    for (j = 0; j < keys.length; j++) { a = obj[keys[j]];
      if (isDictCol(a)) { for (var i8 = 0, NL8 = a.labels.start.length, BL8 = a.labels.bytes.length, s8, e8; i8 < NL8; i8++) { s8 = a.labels.start[i8]; e8 = a.labels.end[i8]; if (!(s8 >= 0 && e8 >= s8 && e8 <= BL8)) return new Error('LfcPack: text column "' + keys[j] + '": label ' + i8 + ' has offsets outside its bytes'); }
        for (i8 = 0; i8 < a.ids.length; i8++) if (!(a.ids[i8] >= 0 && a.ids[i8] < NL8)) return new Error('LfcPack: text column "' + keys[j] + '": id out of range at row ' + i8); }
      if (isTsCol(a)) { var tf; try { tf = tsForm(a); } catch (e7) { return e7; } for (var i7 = 0, v7; i7 < a.values.length; i7++) { v7 = a.values[i7]; if (v7 === v7 && !(v7 >= 0)) return new Error('LfcPack: timestamp column "' + keys[j] + '": value ' + i7 + ' is not a time since 1970'); } G.push(function (tc, ff) { var ch = -1, tx = null, nn = tc.values.length; return function (i) { var c = i >> 8; if (c !== ch) { tx = tsText(tc, c << 8, Math.min(256, nn - (c << 8)), ff); ch = c; } return tx[i & 255]; }; }(a, tf)); }   // the text of a value comes from a chunk of 256 formatted at once (the same strings as formatting one at a time; the row previews every packBlock call takes read 1,024 rows in order)
      else if (isDictCol(a)) { G.push(function (dc) { var cache = []; return function (i) { var c = dc.ids[i]; return cache[c] !== undefined ? cache[c] : (cache[c] = td.decode(dc.labels.bytes.subarray(dc.labels.start[c], dc.labels.end[c]))); }; }(a)); }
      else if (isByteCol(a)) { for (var i9 = 0, BL9 = a.bytes.length, s9, e9; i9 < a.start.length; i9++) { s9 = a.start[i9]; e9 = a.end[i9]; if (!(s9 >= 0 && e9 >= s9 && e9 <= BL9)) return new Error('LfcPack: text column "' + keys[j] + '": value ' + i9 + ' has offsets outside its bytes'); } G.push(function (bc) { return function (i) { return td.decode(bc.bytes.subarray(bc.start[i], bc.end[i])); }; }(a)); }
      else if (!Array.isArray(a) && !(ArrayBuffer.isView(a) && !(a instanceof DataView) && !(typeof BigInt64Array !== 'undefined' && (a instanceof BigInt64Array || a instanceof BigUint64Array)))) return new Error('LfcPack: ' + who + ' needs an array, a number typed array or { bytes, start, end } for "' + keys[j] + '"');
      else G.push(null);
      var len = isTsCol(a) ? a.values.length : isDictCol(a) ? a.ids.length : isByteCol(a) ? a.start.length : a.length;
      if (n < 0) n = len; else if (len !== n) return new Error('LfcPack: ' + who + ' columns must all have the same length'); A.push(a); }
    if (n < 0) n = 0;
    function rowsOf(i0, i1) { var out = new Array(Math.max(0, i1 - i0)), i, r, q; for (i = i0; i < i1; i++) { r = {}; for (q = 0; q < keys.length; q++) r[keys[q]] = G[q] ? G[q](i) : A[q][i]; out[i - i0] = r; } return out; }
    var CT = { __ct: { keys: keys, A: A }, length: n, slice: function (s0, s1) { if (s0 < 0) s0 = Math.max(0, n + s0); if (s1 == null || s1 > n) s1 = n; return rowsOf(s0, s1); } }, z;
    var anyTs = false; for (z = 0; z < A.length; z++) if (isTsCol(A[z])) anyTs = true;
    if (anyTs) { try { for (z = 0; z < Math.min(256, n); z++) CT[z] = rowsOf(z, z + 1)[0]; } catch (e8) { return e8 instanceof Error ? e8 : new Error(String(e8)); } }   // a timestamp column value that does not fit its fmt is refused here
    else for (z = 0; z < Math.min(256, n); z++) (function (zz) { var memo; Object.defineProperty(CT, zz, { enumerable: true, configurable: true, get: function () { return memo || (memo = rowsOf(zz, zz + 1)[0]); } }); })(z);   // since 0.14.10: the 256 preview rows are made when read (a timestamp column keeps the eager check above)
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
      if (!out) { out = {}; for (k in obj) out[k] = obj[k]; }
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
      if (B28_AUTO && !idleHelpers.length) { var out0 = b34Plain(rows, opts); if (!b28Starting) { b28Starting = true; setTimeout(function () { b28Starting = false; if (idleHelpers.length) return; clearTimeout(idleTimer); for (var h0 = 0, hw; h0 < w; h0++) { hw = newHelper(); hw.listen(function () {}, function () {}); hw.post({ id: -1, kind: 'w' }, []); idleHelpers.push(hw); } armIdle(10000); }, 0); } return out0; }   // no helpers yet: save this call on this thread first, then start them (laptop Firefox: starting them before the save made it 1.06x)   // no helpers yet: start them (they load while this call runs) and save this one on this thread; a cold helper start made first calls up to 1.39x slower
      var hs = [], k, nextId = 0;
      function helperQ(h) {   // answers come back in the order the jobs were posted; a helper goes back to the idle list only once its last answer is in
        var x = { h: h, q: [], drain: false, dead: false };
        h.listen(function (m) { if (m.warm) return; var f = x.q.shift(); if (f) { if (m.error) f[1](new Error(m.error)); else f[0](m); } if (x.drain && !x.q.length) { x.drain = false; idleHelpers.push(h); armIdle(3000); } },
          function (er) { x.dead = true; while (x.q.length) x.q.shift()[1](er); });
        return x; }
      function rcol(j, pre, col, key, level, tm, chk, sq) {
        var best = hs[0], i; for (i = 1; i < hs.length; i++) if (hs[i].q.length < best.q.length) best = hs[i];
        if (!best || best.q.length >= 2) { if (hs.length < w) { best = helperQ(takeHelper()); hs.push(best); } }
        var nb = pre === 2 ? col.nb : col, msg = { id: nextId++, kind: 'c', pre: pre, nb: nb, np: pre === 2 ? col.np : null, m: pre === 2 ? col.m : 0, c: pre === 2 ? col.c : nb.length, key: key, level: level, tm: tm, chk: chk, sq: sq || null }, tr = [nb.buffer];
        if (pre === 2 && col.np) tr.push(col.np.buffer);
        return new Promise(function (res, rej) { best.q.push([res, rej]); best.h.post(msg, tr); });
      }
      function release(ok) { hs.forEach(function (x) { if (!ok || x.dead) { x.h.kill(); while (x.q.length) x.q.shift()[1](new Error('LfcPack: helper closed')); } else if (x.q.length) x.drain = true; else idleHelpers.push(x.h); }); hs = []; armIdle(3000); }
      var jo = Object.assign({}, po, { _b26: 1, _rcol: rcol, _hb: pay === 2, _side: opts && opts._side, _busy: function () { if (hs.length < w) return false; for (var z = 0; z < hs.length; z++) if (hs[z].q.length < 2) return false; return true; } }), out;
      try { out = packRowsBlocks(rows, jo); } catch (e) { release(true); if (e === B26_BAIL) return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); throw e; }
      if (out === null) { release(true); return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); }
      return out.then(function (b) { release(true); return b === null ? pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts) : b; }, function (e) { release(e === B26_BAIL); if (e === B26_BAIL) return pack(rowsBytes(rows.__ct ? rows.slice(0, rows.length) : rows), opts); throw e; });
    });
  }
  // The block-size estimate of packRowsBlocks for a column table, worked out from the bytes (since 0.14.5): the same number as JSON.stringify of the first rows divided by the row count plus 1
  // (so blocks are cut where they were), without making a string and an object per cell. Only for text given as bytes, dictionary columns and Float64Array columns; 0 otherwise (the caller then takes the old way).
  function jsonStrLen(B, a, b) { var n = 2, i, c; for (i = a; i < b; i++) { c = B[i]; if (c < 128) { n += c === 34 || c === 92 || c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : c < 32 ? 6 : 1; } else if (c >= 192) n += c >= 240 ? 2 : 1; } return n; }
  function estCols(ct, rows) {
    var A = ct.A, keys = ct.keys, fixed = 2 + rows - 1 + 1, per = 0, perRow = 0, q, a, i, j, c, tot, lc, nd, v, av, dl, pw;
    if (!rows) return 0;
    for (q = 0; q < A.length; q++) { a = A[q]; if (!isByteCol(a) && !isDictCol(a) && !(a instanceof Float64Array)) return 0; if (a instanceof Float64Array && a.length < rows) return 0; }
    for (q = 0; q < A.length; q++) { a = A[q]; perRow += q ? 1 : 0; }   // 0.26.18: the values and their commas only, as the JSON sample of the values (column names are not stored per row)
    perRow += 2;   // the braces
    tot = perRow * rows;
    for (q = 0; q < A.length; q++) { a = A[q];
      if (a instanceof Float64Array) { for (i = 0; i < rows; i++) { v = a[i]; if (v !== v || v === Infinity || v === -Infinity) tot += 4; else if (v === Math.floor(v) && v > -1e15 && v < 1e15) { av = v < 0 ? -v : v; dl = v < 0 ? 2 : 1; pw = 10; while (av >= pw) { dl++; pw *= 10; } tot += dl; } else tot += String(v).length; } }   // since 0.14.10: a whole number under 1e15 is counted by powers of ten, not by making its text (-0 prints as 0 and counts 1)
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
    var est = (!opts._hb && RA.length <= 1024) ? 0 : (RA.__ct && estCols(RA.__ct, Math.min(1024, RA.length))) || JSON.stringify(RA.__ct ? RA.slice(0, 1024).map(function (r) { return Object.values(r); }) : RA.slice(0, 1024)).length / Math.min(1024, RA.length) + 1, stp = est ? Math.max(1024, Math.floor(bb / est)) : 1024;   // since 0.14.10: up to 1,024 rows and no head block make one block whatever the size estimate says, so it is not made
    // B31 (research): yield to the event loop between blocks (a MessageChannel task, which browsers do not clamp like nested setTimeout), so the calling thread is never busy for more than one block
    var hb0 = opts._hb && headOn(est * RA.length, bb) ? Math.max(1, Math.ceil(HEAD_BYTES / est)) : 0, cnt = hb0 || stp;   // P13i: the B22 head block, as packRows cuts it
    var y31 = !(globalThis.__B31 === 0) && typeof MessageChannel === 'function' && RA.length > stp;
    if (!y31) { for (ra = 0; ra < RA.length; ra += cnt, cnt = stp) { blk = writeFlatBlock(ctx, RA.__ct ? { colsIn: { keys: RA.__ct.keys, A: RA.__ct.A, a: ra, b: Math.min(ra + cnt, RA.length), view: !opts._rcol, sumCap: opts._side ? opts._side.cap : null } } : { rowsIn: RA.slice(ra, ra + cnt) }, opts); if (!blk) return null; waits.push(blk.wait ? blk.wait : Promise.resolve(blk)); } return b31Join(waits); }
    ra = 0;
    return new Promise(function (res, rej) {
      function one() { try { blk = writeFlatBlock(ctx, RA.__ct ? { colsIn: { keys: RA.__ct.keys, A: RA.__ct.A, a: ra, b: Math.min(ra + cnt, RA.length), view: !opts._rcol, sumCap: opts._side ? opts._side.cap : null } } : { rowsIn: RA.slice(ra, ra + cnt) }, opts); if (!blk) { b31Quiet(waits); res(null); return; } waits.push(blk.wait ? blk.wait : Promise.resolve(blk)); ra += cnt; cnt = stp; if (opts._side && opts._busy && opts._busy()) opts._side.next(true); if (ra < RA.length) b31Yield(one); else res(b31Join(waits)); } catch (e) { b31Quiet(waits); rej(e); } }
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
      else { free.forEach(function (x) { idleHelpers.push(x); }); free = []; helpers = []; armIdle(3000); }
    }
    function fail(err) {
      if (failed) return; failed = err instanceof Error ? err : new Error(String(err && err.message || err)); release(false); queue = [];
      if (rejectFn) rejectFn(failed);
    }
    function give(w, i, chunk) {
      w.listen(function (m) {
        if (m.started) return;
        if (m.error) { fail(new Error(m.error)); return; }
        results[i] = m; left--;
        if (failed) return;
        if (queue.length) { var q = queue.shift(); give(w, q[0], q[1]); } else free.push(w);
        if (done && left === 0 && resolveFn) finishUp();
      }, fail);
      w.post({ id: i, kind: 'p', buf: chunk, opts: jopts }, [chunk.buffer]);   // chunk: a view of a buffer nothing else uses
    }
    function send(chunk) {
      var i = jobs++; left++; total += chunk.length;
      if (free.length) give(free.pop(), i, chunk);
      else if (helpers.length < maxW) { var w = takeHelper(); helpers.push(w); give(w, i, chunk); }
      else queue.push([i, chunk]);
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
      var pending = made.map(function (w2, j) { return new Promise(function (res, rej) { w2.listen(function (m) { if (m.error) rej(new Error(m.error)); else res(); }, rej); w2.post({ id: -1 - j, kind: 'w' }, []); }); });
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
    clearTimeout(idleTimer); idleTimer = null; clearTimeout(trimTimer); if (idleHelpers.length) return idleHelpers.pop();   // the call's release starts the closing clock again
    return newHelper();
  }
  function newHelper() {
    var src = workerSource(true), w;
    if (typeof Worker === 'function') {
      packUrl = packUrl || URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(packUrl);
      w.listen = function (onm, one) { w.onmessage = function (ev) { onm(ev.data); }; w.onerror = function (ev) { one(new Error('helper worker failed: ' + (ev && ev.message))); }; };
      w.post = function (m, t) { w.postMessage(m, t); }; w.kill = function () { w.terminate(); };
    } else {
      w = new (require('worker_threads').Worker)(src, { eval: true });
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
// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py).

  return api;
});
