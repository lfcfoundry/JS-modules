// Copyright (c) 2026 LFC Foundry. MIT License. Part of memory-compression.js; build.py joins the pieces in src/ (this line is left out of the built file).
  // ================================================================ the number picker
  // Every block of 8,192 numbers picks its own way: whole numbers (one repeated value, offset + bit packing, differences, runs, a small dictionary, a few big outliers kept aside,
  // a common factor, or a byte-coded bucket table), decimals (ALP: 12.34 as the whole number 1234; float noise such as 1.8630000000000002 is kept as a tiny distance from the decimal
  // guess), and other doubles (their front bits, a dictionary of doubles, or byte planes: each of the 8 bytes of every double coded on its own). Anything that fits none is stored
  // as plain doubles, so every input comes back bit for bit (NaN, infinities, -0 and 5e-324 included). Plain JavaScript; used for number columns in the balanced and small modes.
  // swapFast() state lives here, next to the picker that reads it, so every build that carries the picker also carries it (lfc-pack's format 2 copy has the picker but wraps v3.js in a closure of its own)
  var SWAP_BUDGET = 0.5;      // swapFast(): a fast page is kept when at most 1.5 times its compact page (measured: files +11%, reads 21-39% faster on the 11 test and held-out columns)
  var SWAPV3 = null;      // while swapFast() runs: { take: true while reading (every V3 column read is kept in list), list: those columns' bytes }
  var PK = (function () {
    var LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;        // the bit tricks below assume the usual little-endian memory layout
    function pfail(m) { throw new Error('MemoryCompressionJSO: ' + m); }

    // ---------------------------------------------------------------- bytes in and out
    var NOBYTES = new Uint8Array(0);
    function Wr() { this.b = NOBYTES; this.n = 0; this.dv = null; }              // nothing is allocated until the first byte is written
    Wr.prototype.need = function (k) {
      var nb;
      if (this.n + k > this.b.length) { nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k, 64)); nb.set(this.b.subarray(0, this.n)); this.b = nb; this.dv = null; }
    };
    Wr.prototype.u8 = function (v) { this.need(1); this.b[this.n++] = v; };
    Wr.prototype.vi = function (x) { this.need(10); while (x >= 128) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); } this.b[this.n++] = x; };
    Wr.prototype.zi = function (x) { this.vi(x < 0 ? -2 * x - 1 : 2 * x); };
    Wr.prototype.bytes = function (u8) { this.need(u8.length); this.b.set(u8, this.n); this.n += u8.length; };
    Wr.prototype.f64 = function (v) {
      this.need(8); if (!this.dv) this.dv = new DataView(this.b.buffer);
      this.dv.setFloat64(this.n, v, true); this.n += 8;
    };
    Wr.prototype.out = function () { return this.b.subarray(0, this.n); };
    function Rd(u8) { this.b = u8; this.p = 0; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.length); }
    Rd.prototype.u8 = function () { if (this.p >= this.b.length) pfail('the data is cut off'); return this.b[this.p++]; };
    Rd.prototype.vi = function () {
      var x = 0, m = 1, c, k = 0;
      do { if (this.p >= this.b.length || k++ >= 8) pfail('the data is cut off or damaged'); c = this.b[this.p++]; x += (c & 127) * m; m *= 128; } while (c & 128);
      return x;
    };
    Rd.prototype.zi = function () { var z = this.vi(); return z % 2 ? -(z + 1) / 2 : z / 2; };
    Rd.prototype.f64 = function () { if (this.p + 8 > this.b.length) pfail('the data is cut off'); var v = this.dv.getFloat64(this.p, true); this.p += 8; return v; };
    Rd.prototype.bytes = function (k) {
      if (!(k >= 0) || this.p + k > this.b.length) pfail('the data is cut off or damaged');
      var o = this.b.subarray(this.p, this.p + k); this.p += k; return o;
    };

    // ---------------------------------------------------------------- bit packing (values below 2^32)
    var KWC = null;                                                               // the wasm helper while pack() or unpack() runs with it allowed (a block of 1,024 numbers or more uses it)
    function kal(x) { return (x + 15) & ~15; }
    function bwOf(maxv) { return maxv <= 0 ? 0 : 32 - Math.clz32(maxv >>> 0) + (maxv > 4294967295 ? 99 : 0); }
    function bpWrite(w, a, n, bw) {
      var words, o, pos = 0, i, v, idx, off;
      if (!bw) return;
      words = Math.ceil(n * bw / 32) + 1; o = new Uint32Array(words);
      for (i = 0; i < n; i++) {
        v = a[i] >>> 0; idx = pos >>> 5; off = pos & 31;
        o[idx] |= v << off; if (off + bw > 32) o[idx + 1] |= v >>> (32 - off);
        pos += bw;
      }
      w.bytes(new Uint8Array(o.buffer, 0, Math.ceil(n * bw / 8)));
    }
    function bpWriteF(w, a, base, n, bw) {       // a: Float64Array of whole numbers; writes a[i] - base in bw bits each (the wasm helper when it is on)
      var kw = KWC, aP, oP, bytes;
      if (kw && n >= 1024 && bw > 0 && bw <= 32) {
        aP = kw.base; oP = kal(aP + n * 8); bytes = Math.ceil(n * bw / 8);
        if (kwRoom(oP + (Math.ceil(n * bw / 32) + 1) * 4 - kw.base + 64)) {
          new Float64Array(kw.mem.buffer, aP, n).set(a);
          kw.x.bp_pack(aP, n, base, bw, oP);
          w.bytes(new Uint8Array(kw.mem.buffer, oP, bytes)); return;
        }
      }
      var res = new Uint32Array(n), i; for (i = 0; i < n; i++) res[i] = a[i] - base;
      bpWrite(w, res, n, bw);
    }
    function bpReadF(r, n, bw, base, into) {      // n values of bw bits, each plus base, as doubles (into: a zeroed Float64Array of n to fill instead of making one)
      var kw = KWC, out, res, i, bytes, sP, oP, src;
      if (bw > 32) pfail('bad bit width');
      if (!bw) { out = into || new Float64Array(n); if (base) out.fill(base); return out; }
      if (kw && n >= 1024) {
        bytes = Math.ceil(n * bw / 8); sP = kw.base; oP = kal(sP + bytes + 16);
        if (kwRoom(oP + n * 8 - kw.base + 64)) {
          src = r.bytes(bytes);
          new Uint8Array(kw.mem.buffer, sP, bytes + 8).fill(0, bytes).set(src);
          kw.x.bp_unpack(sP, n, bw, base, oP);
          out = into || new Float64Array(n); out.set(new Float64Array(kw.mem.buffer, oP, n)); return out;
        }
      }
      res = bpRead(r, n, bw); out = into || new Float64Array(n); for (i = 0; i < n; i++) out[i] = res[i] + base; return out;
    }
    function bpRead(r, n, bw) {
      var out = new Uint32Array(n), bytes, src, tmp, mask, pos = 0, i, idx, off, v;
      if (!bw) return out;
      if (bw > 32) pfail('bad bit width');
      bytes = Math.ceil(n * bw / 8); src = r.bytes(bytes); tmp = new Uint32Array(Math.ceil(bytes / 4) + 1);
      new Uint8Array(tmp.buffer).set(src); mask = bw === 32 ? 0xFFFFFFFF : (1 << bw) - 1;
      for (i = 0; i < n; i++) {
        idx = pos >>> 5; off = pos & 31; v = tmp[idx] >>> off;
        if (off + bw > 32) v |= tmp[idx + 1] << (32 - off);
        out[i] = (v & mask) >>> 0; pos += bw;
      }
      return out;
    }

    // ---------------------------------------------------------------- rANS entropy coding of bytes (static table, 12-bit frequencies)
    var SB = 12, M = 1 << SB, RL = 1 << 23, RI_MIN = 2048, R2_MIN = 256;      // R2_MIN (2.25.0): streams of R2_MIN to RI_MIN - 1 symbols use 2 states (4 bytes more, short streams decode about 1.8x faster)
    function ransEncode(syms, freq, cum) {                     // the bytes (a view; use them before the next call); wasm helper for 1,024 symbols and up
      var kw = KWC, n = syms.length, sP, fP, oP, cap, len;
      if (kw && n >= 1024) {
        cap = n * 2 + 64; sP = kw.base; fP = kal(sP + n); oP = kal(fP + 512);
        if (kwRoom(oP + cap + 16 - kw.base + 64)) {
          new Uint8Array(kw.mem.buffer, sP, n).set(syms); new Uint16Array(kw.mem.buffer, fP, 256).set(freq);
          len = kw.x.rans_enc(sP, n, fP, oP, cap);
          return new Uint8Array(kw.mem.buffer, oP + cap - len, len);
        }
      }
      return ransEncodeJS(syms, freq, cum);
    }
    function ransEncodeJS(syms, freq, cum) {
      var out = new Uint8Array(syms.length * 2 + 64), p = out.length, x = RL, i, s, f, xm, q, k, xmax = new Float64Array(256), inv = new Float64Array(256);
      for (s = 0; s < 256; s++) if (freq[s]) { xmax[s] = ((RL >>> SB) << 8) * freq[s]; inv[s] = 1 / freq[s]; }
      if (syms.length >= RI_MIN) return ransEncodeJS4(syms, freq, cum, out, xmax, inv, 4);      // since 2.22.0: 4 states for long streams (its own function, so this one stays small for the JIT)
      if (syms.length >= R2_MIN) return ransEncodeJS4(syms, freq, cum, out, xmax, inv, 2);      // since 2.25.0: 2 states for shorter ones
      for (i = syms.length - 1; i >= 0; i--) {
        s = syms[i]; f = freq[s]; xm = xmax[s];
        while (x >= xm) { out[--p] = x & 255; x = x >>> 8; }
        q = (x * inv[s]) | 0; k = x - q * f;                                   // x / f by multiplying with 1 / f, then corrected by one step
        if (k >= f) { q++; k -= f; } else if (k < 0) { q--; k += f; }
        x = (q << SB) + k + cum[s];
      }
      for (k = 3; k >= 0; k--) out[--p] = (x >>> (8 * k)) & 255;
      return out.subarray(p);
    }
    function ransEncodeJS4(syms, freq, cum, out, xmax, inv, ns) {      // ns (4 or 2) states taking turns, the same bytes as the wasm helper's rans_enc
      var p = out.length, x, i, s, f, xm, q, k, sm = ns - 1;
      var xs = [RL, RL, RL, RL], j;
      for (i = syms.length - 1; i >= 0; i--) {
        j = i & sm; x = xs[j]; s = syms[i]; f = freq[s]; xm = xmax[s];
        while (x >= xm) { out[--p] = x & 255; x = x >>> 8; }
        q = (x * inv[s]) | 0; k = x - q * f;
        if (k >= f) { q++; k -= f; } else if (k < 0) { q--; k += f; }
        xs[j] = (q << SB) + k + cum[s];
      }
      for (j = sm; j >= 0; j--) { x = j || ns === 2 ? xs[j] : (xs[0] | 0x80000000) >>> 0; for (k = 3; k >= 0; k--) out[--p] = (x >>> (8 * k)) & 255; }      // only 4 states carry the mark
      return out.subarray(p);
    }
    function ransDecode(bytes, n, tb) {
      var freq = tb.freq;
      var kw = KWC, len = bytes.length, sP, fP, oP, out;
      if (kw && n >= 1024 && len >= 4 && len <= n * 2 + 64) {
        sP = kw.base; fP = kal(sP + len + 16); oP = kal(fP + 512);
        if (kwRoom(oP + n + 16 - kw.base + 64)) {
          new Uint8Array(kw.mem.buffer, sP, len).set(bytes); new Uint16Array(kw.mem.buffer, fP, 256).set(freq);
          if (kw.x.set_tbl) kw.x.set_tbl(TBL2 ? 1 : 0);      // the 2-state streams of 2.25.0 are told by the file's header
          if (kw.x.rans_dec(sP, len, n, fP, oP, 0) < 0) pfail('bad entropy data');
          out = new Uint8Array(n); out.set(new Uint8Array(kw.mem.buffer, oP, n)); return out;
        }
      }
      fillTable(tb); return ransDecodeJS(bytes, n, freq, tb.cum, tb.slot);
    }
    function ransDecodeJS(bytes, n, freq, cum, slot) {
      var out = new Uint8Array(n), len = bytes.length, p = 4, x, i, m, s;
      if (len < 4) pfail('bad entropy data');
      if (TBL2 && n >= R2_MIN && n < RI_MIN) return ransDecodeJS2(bytes, n, freq, cum, slot, out);      // 2 states (2.25.0, known from n)
      if (bytes[3] & 128) return ransDecodeJS4(bytes, n, freq, cum, slot, out);      // 4 states taking turns; a 1-state stream never sets this bit
      x = (bytes[0] | bytes[1] << 8 | bytes[2] << 16 | bytes[3] << 24) >>> 0;
      for (i = 0; i < n; i++) {
        m = x & (M - 1); s = slot[m]; out[i] = s; x = freq[s] * (x >>> SB) + m - cum[s];
        while (x < RL) { if (p >= len) pfail('bad entropy data'); x = ((x << 8) | bytes[p++]) >>> 0; }
      }
      return out;
    }
    function normFreq(cnt, n) {
      var f = new Uint16Array(256), tot = 0, big = 0, i;
      for (i = 0; i < 256; i++) if (cnt[i]) { f[i] = Math.max(1, Math.floor(cnt[i] * M / n)); tot += f[i]; if (cnt[i] > cnt[big]) big = i; }
      f[big] += M - tot;
      if (f[big] < 1) pfail('bad frequencies');
      return f;
    }
    // since 2.24.0 a table starts with k, the number of symbols: 1 to 255, then the first symbol and the gaps to the next ones (minus one), or 0, then the 32-byte bitmap
    // (the shorter one is written); then the frequencies minus one. Older files (no mark in their header, see TBL2) have the bitmap only.
    function vlen(x) { return x < 128 ? 1 : x < 16384 ? 2 : 3; }
    function writeTable(w, freq) {
      var bm, i, k = 0, prev = -1, cl = 2;
      for (i = 0; i < 256; i++) if (freq[i]) { if (k) cl += vlen(i - prev - 1); prev = i; k++; }
      if (k < 256 && cl < 33) { w.u8(k); prev = -1; for (i = 0; i < 256; i++) if (freq[i]) { if (prev < 0) w.u8(i); else w.vi(i - prev - 1); prev = i; } }
      else { bm = new Uint8Array(32); for (i = 0; i < 256; i++) if (freq[i]) bm[i >> 3] |= 1 << (i & 7); w.u8(0); w.bytes(bm); }
      for (i = 0; i < 256; i++) if (freq[i]) w.vi(freq[i] - 1);
    }
    function ransDecodeJS2(bytes, n, freq, cum, slot, out) {      // value i uses state i % 2
      var len = bytes.length, p = 8, x, i, m, s, xs = new Uint32Array(2), j;
      if (len < 8) pfail('bad entropy data');
      for (j = 0; j < 2; j++) xs[j] = (bytes[4 * j] | bytes[4 * j + 1] << 8 | bytes[4 * j + 2] << 16 | bytes[4 * j + 3] << 24) >>> 0;
      if (xs[0] < RL || xs[1] < RL) pfail('bad entropy data');
      for (i = 0; i < n; i++) {
        j = i & 1; x = xs[j]; m = x & (M - 1); s = slot[m]; out[i] = s; x = freq[s] * (x >>> SB) + m - cum[s];
        while (x < RL) { if (p >= len) pfail('bad entropy data'); x = ((x << 8) | bytes[p++]) >>> 0; }
        xs[j] = x;
      }
      return out;
    }
    function ransDecodeJS4(bytes, n, freq, cum, slot, out) {      // value i uses state i % 4
      var len = bytes.length, p, x, i, m, s;
      if (len < 16) pfail('bad entropy data');
      var xs = new Uint32Array(4), j;
      for (j = 0; j < 4; j++) xs[j] = (bytes[4 * j] | bytes[4 * j + 1] << 8 | bytes[4 * j + 2] << 16 | bytes[4 * j + 3] << 24) >>> 0;
      xs[0] &= 0x7FFFFFFF; p = 16;
      for (i = 0; i < n; i++) {
        j = i & 3; x = xs[j]; m = x & (M - 1); s = slot[m]; out[i] = s; x = freq[s] * (x >>> SB) + m - cum[s];
        while (x < RL) { if (p >= len) pfail('bad entropy data'); x = ((x << 8) | bytes[p++]) >>> 0; }
        xs[j] = x;
      }
      return out;
    }
    var TBL2 = true;                     // the column being read has the tables of 2.24.0 (its header says so)
    function readTable(r) {              // the frequency table, checked: it must add up to exactly 4096
      var k = TBL2 ? r.u8() : 0, bm, freq = new Uint16Array(256), i, tot = 0, v, sl, s0;
      if (k) {                         // the symbols, then their frequencies: k steps, not 256
        sl = new Uint8Array(k); s0 = sl[0] = r.u8(); for (i = 1; i < k; i++) { s0 += r.vi() + 1; if (s0 > 255) pfail('bad frequencies'); sl[i] = s0; }
        for (i = 0; i < k; i++) { v = r.vi() + 1; tot += v; if (tot > M) pfail('bad frequencies'); freq[sl[i]] = v; }
      } else { bm = r.bytes(32); for (i = 0; i < 256; i++) if ((bm[i >> 3] >> (i & 7)) & 1) { v = r.vi() + 1; tot += v; if (tot > M) pfail('bad frequencies'); freq[i] = v; } }
      if (tot !== M) pfail('bad frequencies');
      return { freq: freq, cum: null, slot: null };      // since 2.22.0 the cum and slot tables are made only when the plain JavaScript decoder needs them (the wasm helper makes its own)
    }
    function fillTable(tb) {
      if (tb.slot) return tb;
      var freq = tb.freq, cum = new Uint16Array(257), slot = new Uint8Array(M), i;
      for (i = 0; i < 256; i++) { cum[i + 1] = cum[i] + freq[i]; slot.fill(i, cum[i], cum[i + 1]); }
      tb.cum = cum; tb.slot = slot; return tb;
    }
    function ransInto(kw, bytes, n, tb, dP, scP) {     // decodes straight into the helper's memory at dP (scP: scratch room for the stream and the table); false when it does not fit
      var len = bytes.length, fP = kal(scP + len + 16);
      if (len < 4 || len > n * 2 + 64 || !kwRoom(fP + 512 - kw.base + 64)) return false;
      new Uint8Array(kw.mem.buffer, scP, len).set(bytes); new Uint16Array(kw.mem.buffer, fP, 256).set(tb.freq);
      if (kw.x.set_tbl) kw.x.set_tbl(TBL2 ? 1 : 0);      // the 2-state streams of 2.25.0 are told by the file's header
      if (kw.x.rans_dec(scP, len, n, fP, dP, 0) < 0) pfail('bad entropy data');
      return true;
    }

    // ---------------------------------------------------------------- whole numbers (a Float64Array of whole numbers, each below 2^52 in size)
    var IS = { RAW: 0, CONST: 1, FOR: 2, DELTA: 3, RLE: 4, DICT: 5, PFOR: 6, DIV: 7, ENT: 8, EG: 9, DEC: 10, DELTA2: 11, LB: 12 }, MAX_DEPTH = 4;
    var STAT = null;                                                              // the smallest, the largest and "all whole numbers" of the block isIntegral just looked at (same array object)
    function statsOf(kw, a) {                                                     // one pass in the wasm helper for a block of 1,024 numbers or more; null when it cannot
      var n = a.length, aP = kw.base, mP = kal(aP + n * 8), ok, mm;
      if (!kwRoom(mP + 16 - kw.base + 64)) return null;
      new Float64Array(kw.mem.buffer, aP, n).set(a); ok = kw.x.block_stats(aP, n, mP); mm = new Float64Array(kw.mem.buffer, mP, 2);
      return (STAT = { a: a, mn: mm[0], mx: mm[1], ok: ok === 1 });
    }
    function range(a) { var mn = Infinity, mx = -Infinity, i, v; if (STAT && STAT.a === a) return [STAT.mn, STAT.mx]; for (i = 0; i < a.length; i++) { v = a[i]; if (v < mn) mn = v; if (v > mx) mx = v; } return [mn, mx]; }
    function distinctFew(a, k) {      // true when the first 256 values hold more than k different ones
      var m = new Set(), i, n = Math.min(a.length, 256);
      for (i = 0; i < n; i++) { m.add(a[i]); if (m.size > k) return true; }
      return false;
    }
    function gapsOf(pos) { var g = new Float64Array(pos.length), prev = -1, k; for (k = 0; k < pos.length; k++) { g[k] = pos[k] - prev - 1; prev = pos[k]; } return g; }
    function deltaOf(a, n, d) {        // d[i - 1] = zigzag(a[i] - a[i - 1]); returns the largest
      var kw = KWC, aP, dP, i, x, y = 0;
      if (kw && n >= 1024) {
        aP = kw.base; dP = kal(aP + n * 8);
        if (kwRoom(dP + n * 8 - kw.base + 64)) {
          new Float64Array(kw.mem.buffer, aP, n).set(a); y = kw.x.delta_enc(aP, n, dP);
          d.set(new Float64Array(kw.mem.buffer, dP, n - 1)); return y;
        }
      }
      for (i = 1; i < n; i++) { x = a[i] - a[i - 1]; x = x < 0 ? -2 * x - 1 : 2 * x; d[i - 1] = x; if (x > y) y = x; }
      return y;
    }
    function undeltaOf(d, n, c0, into) {    // out[0] = c0; out[i] = out[i - 1] + unzigzag(d[i - 1])  (into: a zeroed Float64Array of n to fill)
      var kw = KWC, dP, oP, out = into || new Float64Array(n), i, c = c0, z;
      if (kw && n >= 1024) {
        dP = kw.base; oP = kal(dP + n * 8);
        if (kwRoom(oP + n * 8 - kw.base + 64)) {
          new Float64Array(kw.mem.buffer, dP, n - 1).set(d); kw.x.delta_dec(dP, n - 1, c0, oP);
          out.set(new Float64Array(kw.mem.buffer, oP, n)); return out;
        }
      }
      out[0] = c0;
      for (i = 1; i < n; i++) { z = d[i - 1]; c += z % 2 ? -(z + 1) / 2 : z / 2; out[i] = c; }
      return out;
    }
    // EG (since 2.19.0): every whole number as its size class (the number of bits of its zigzag form, 0 to 53) in rANS plus its bits below the leading one, packed.
    // Wide ranges of sizes (money, counts, populations) cost about what their sizes say, which a fixed offset or top byte cannot do. DEC: v = m * 10^k with k the zeros at the end
    // (a count of 4,835,000,000 is 4835 and 6); the k stream and the m stream are each coded by the other ways.
    var P32 = 4294967296, POW2 = (function () { var t = new Float64Array(54), i; for (i = 0; i < 54; i++) t[i] = Math.pow(2, i); return t; })();
    function bl53(u) { return u < P32 ? 32 - Math.clz32(u) : 64 - Math.clz32(Math.floor(u / P32)); }
    function egEncode(a, n) {
      var kw = KWC, aP, sP, cP, oP, bitsK, syms0, cnt0, o0, w0, f0, cum0, rb0, i0;
      if (kw && n >= 1024) {                                      // the same classes and bits from the WebAssembly helper
        aP = kw.base; sP = kal(aP + n * 8); cP = kal(sP + n); oP = kal(cP + 1024);
        if (kwRoom(oP + (n * 2 + 2) * 4 - kw.base + 64)) {
          new Float64Array(kw.mem.buffer, aP, n).set(a);
          bitsK = kw.x.eg_enc(aP, n, sP, cP, oP) >>> 0;
          syms0 = new Uint8Array(kw.mem.buffer, sP, n).slice(); cnt0 = new Uint32Array(kw.mem.buffer, cP, 256).slice();
          o0 = new Uint8Array(kw.mem.buffer, oP, Math.ceil(bitsK / 8)).slice();
          f0 = normFreq(cnt0, n); cum0 = new Uint16Array(257); for (i0 = 0; i0 < 256; i0++) cum0[i0 + 1] = cum0[i0] + f0[i0];
          w0 = new Wr(); writeTable(w0, f0); rb0 = ransEncode(syms0, f0, cum0); w0.vi(rb0.length); w0.bytes(rb0); w0.bytes(o0);
          return w0.out();
        }
      }
      var syms = new Uint8Array(n), cnt = new Uint32Array(256), uu = new Float64Array(n), nbs = new Uint8Array(n), bits = 0, i, x, u, c, o, pos, idx, off, nb, low, lo, hi, freq, cum, rb, w, uns = true, k = 0, base = 0, bt;
      for (i = 0; i < n; i++) if (a[i] < 0) { uns = false; break; }
      if (uns) base = 54;          // since 2.24.0: all 0 or more, so no sign bit (symbols 54 to 107), as eg_enc in the helper
      if (uns) { for (i = 0; i < n && a[i] % 2 === 0; i++); if (i === n) base = 108; }      // since 2.26.0: all even too (DELTA's zigzag of a column that never goes down): halved, symbols 108 to 161
      for (i = 0; i < n; i++) {
        x = a[i]; u = base === 108 ? x / 2 : uns ? x : x >= 0 ? 2 * x : -2 * x - 1; c = u < 1 ? 0 : bl53(u);
        if (k && c > 1) { bt = Math.floor(u / POW2[c - 2]) % 2; syms[i] = base + c * 2 + bt; nb = c - 2; uu[i] = u - POW2[c - 1] - bt * POW2[c - 2]; }
        else { syms[i] = base + (k ? c * 2 : c); nb = c > 1 ? c - 1 : 0; uu[i] = c > 1 ? u - POW2[c - 1] : 0; }
        nbs[i] = nb; cnt[syms[i]]++; bits += nb;
      }
      o = new Uint32Array(Math.ceil(bits / 32) + 2); pos = 0;
      for (i = 0; i < n; i++) {
        nb = nbs[i]; if (!nb) continue;
        low = uu[i];
        lo = low % P32; idx = pos >>> 5; off = pos & 31;
        if (nb <= 32) { o[idx] |= lo << off; if (off + nb > 32) o[idx + 1] |= lo >>> (32 - off); pos += nb; }
        else { o[idx] |= lo << off; if (off) o[idx + 1] |= lo >>> (32 - off); pos += 32; hi = Math.floor(low / P32); idx = pos >>> 5; off = pos & 31; nb -= 32; o[idx] |= hi << off; if (off + nb > 32) o[idx + 1] |= hi >>> (32 - off); pos += nb; }
      }
      freq = normFreq(cnt, n); cum = new Uint16Array(257); for (i = 0; i < 256; i++) cum[i + 1] = cum[i] + freq[i];
      w = new Wr(); writeTable(w, freq); rb = ransEncode(syms, freq, cum); w.vi(rb.length); w.bytes(rb); w.bytes(new Uint8Array(o.buffer, 0, Math.ceil(bits / 8)));
      return w.out();
    }
    function egDecode(r, n, out) {
      var t = readTable(r), rl = r.vi(), rb = r.bytes(rl), syms = null, bits = 0, i, c, nb, pos = 0, idx, off, lo, hi, u, tmp, src, bytes, kw = KWC, sP, bP, oP;
      if (kw && n >= 1024) {                                                         // since 2.20.2: the bit reading in the WebAssembly helper; since 2.22.0 the size classes are decoded straight into its memory
        sP = kw.base; bP = kal(sP + n);
        if (kwRoom(bP + n * 8 + 64 - kw.base + 64) && ransInto(kw, rb, n, t, sP, kal(sP + n * 24 + 4096))) {
          bits = kw.x.eg_bits(sP, n);
          if (bits < 0) pfail('bad size class');
          bytes = Math.ceil(bits / 8); if (!kwRoom(kal(bP + bytes + 16) + n * 8 - kw.base + 64)) bits = -2;
          else {
            src = r.bytes(bytes); oP = kal(bP + bytes + 16);
            new Uint8Array(kw.mem.buffer, bP, bytes + 8).fill(0, bytes).set(src); kw.x.eg_dec(sP, n, bP, oP);
            out.set(new Float64Array(kw.mem.buffer, oP, n)); return out;
          }
        }
        bits = 0;
      }
      syms = ransDecode(rb, n, t);
      var md = n ? (syms[0] >= 162 ? 3 : syms[0] >= 108 ? 2 : syms[0] >= 54 ? 1 : 0) : 0, base = 54 * md, v, s0;      // since 2.24.0 the kinds of symbols of eg_bits in the helper (2.26.0: 108 to 161 halves)
      for (i = 0; i < n; i++) {
        s0 = syms[i]; c = s0 - base; if (md > 2 || c < 0 || c > 53) pfail('bad size class');      // 162 and up are kept for later (see eg_bits)
        if (c > 1) bits += c - 1;
      }
      bytes = Math.ceil(bits / 8); src = r.bytes(bytes); tmp = new Uint32Array(Math.ceil(bytes / 4) + 2); new Uint8Array(tmp.buffer).set(src);
      for (i = 0; i < n; i++) {
        c = syms[i] - base;
        if (c < 2) u = c;
        else {
          nb = c - 1; idx = pos >>> 5; off = pos & 31; lo = 0; hi = 0;
          if (nb <= 32) { if (nb) { lo = tmp[idx] >>> off; if (off + nb > 32) lo |= tmp[idx + 1] << (32 - off); if (nb < 32) lo &= (1 << nb) - 1; lo >>>= 0; } pos += nb; }
          else {
            lo = tmp[idx] >>> off; if (off) lo |= tmp[idx + 1] << (32 - off); lo >>>= 0; pos += 32; nb -= 32; idx = pos >>> 5; off = pos & 31;
            hi = tmp[idx] >>> off; if (off + nb > 32) hi |= tmp[idx + 1] << (32 - off); hi = (hi & ((1 << nb) - 1)) >>> 0; pos += nb;
          }
          u = POW2[c - 1] + hi * P32 + lo;
        }
        out[i] = md === 2 ? 2 * u : md ? u : u % 2 === 0 ? u / 2 : -(u + 1) / 2;
      }
      return out;
    }
    function decPick(opt, which, a, depth) {   // one stream of DEC: blocks that only try the ways that won before (opt.prefer) also keep the inner way that won last time, unless it fails
      var e = null, mm = range(a), pk = opt.prefer && opt.decWon ? opt.decWon[which] : -1, o2;
      if (pk >= 0 && !REC && !RPL) e = tryInt(pk, a, depth, opt, mm, 0);
      if (!e) { o2 = Object.assign({}, opt); o2.dictGate = true; o2.order = which ? [IS.FOR, IS.PFOR, IS.DICT, IS.ENT, IS.EG] : [IS.CONST, IS.FOR, IS.ENT, IS.RLE, IS.DICT]; e = encInts(a, depth, o2); }   // the zeros are a few kinds, the rest is a list of smaller numbers: no need to try differences or common factors
      (opt.decWon || (opt.decWon = [-1, -1]))[which] = e[0];
      return e;
    }
    function egWithTag(a, n, w) { w.bytes(egEncode(a, n)); return w.out(); }
    function encIntWith(sch, a, depth, opt, mm, bound) {      // bytes, or null when this way does not apply (mm: the smallest and largest value, when the caller already has them)
      var n = a.length, w = new Wr(), mn, mx, rng, bw, res, i, mm, d, g, e1, e2, x, y, t, vals, runs, j, m, keys, codes, q, lim, pos, hi, low, sh, div, syms, cnt, freq, cum, rb, hist, seen, o2, wide;
      w.u8(sch);
      if (sch === IS.RAW) { w.need(n * 8 + 1); for (i = 0; i < n; i++) w.f64(a[i]); return w.out(); }
      if (!mm) mm = range(a);
      mn = mm[0]; mx = mm[1];
      if (sch === IS.CONST) { if (mn !== mx) return null; w.zi(mn); return w.out(); }
      if (sch === IS.FOR) {
        rng = mx - mn; if (rng > 4294967295) return null;
        bw = bwOf(rng);
        w.zi(mn); w.u8(bw); bpWriteF(w, a, mn, n, bw); return w.out();
      }
      if (sch === IS.ENT) {
        rng = mx - mn; if (rng >= 549755813888 || n < 64) return null;
        bw = rng < 1 ? 0 : Math.floor(Math.log2(rng)) + 1; sh = Math.max(0, bw - 8); div = Math.pow(2, sh);
        if (bound && n * sh / 8 > bound) return null;                      // the low bits alone are already bigger than the best so far: it cannot win
        syms = new Uint8Array(n); low = new Uint32Array(n); cnt = new Uint32Array(256);
        if (sh < 32 && KWC && n >= 1024 && (q = KWC.base, kwRoom(kal(kal(kal(q + n * 8) + n) + n * 4) + 1024 - KWC.base + 64))) {   // since 2.19.0: the split in the WebAssembly helper
          i = kal(q + n * 8); y = kal(i + n); x = kal(y + n * 4);
          new Float64Array(KWC.mem.buffer, q, n).set(a); KWC.x.ent_split(q, n, mn, sh, i, y, x);
          syms.set(new Uint8Array(KWC.mem.buffer, i, n)); low.set(new Uint32Array(KWC.mem.buffer, y, n)); cnt.set(new Uint32Array(KWC.mem.buffer, x, 256));
        } else for (i = 0; i < n; i++) { x = a[i] - mn; y = Math.floor(x / div); syms[i] = y; low[i] = x - y * div; cnt[y]++; }
        if (bound) {                                                         // a quick estimate first: if the entropy coder cannot get under the best size so far, it is not run
          x = 0; y = 0; for (i = 0; i < 256; i++) if (cnt[i]) { y++; x -= cnt[i] * lg2d(cnt[i] / n); }
          if (x / 8 + y * 0.5 + n * sh / 8 > bound) return null;
        }
        freq = normFreq(cnt, n); cum = new Uint16Array(257); for (i = 0; i < 256; i++) cum[i + 1] = cum[i] + freq[i];
        w.zi(mn); w.u8(sh); writeTable(w, freq);
        rb = ransEncode(syms, freq, cum); w.vi(rb.length); w.bytes(rb); bpWrite(w, low, n, sh); return w.out();
      }
      if (sch === IS.EG) {
        if (n < 64 || !(Math.max(-mn, mx) < 2251799813685248)) return null;
        return egWithTag(a, n, w);
      }
      if (depth <= 0) return null;
      if (sch === IS.DEC) {
        if (n < 16 || !(Math.max(-mn, mx) < 2251799813685248)) return null;
        for (i = 0, j = 0, m = Math.min(n, 256); i < m; i++) { x = a[i]; if (x !== 0 && Math.floor(x / 10) * 10 === x) j++; }   // a quick look first: under 1 in 16 ends in a zero, so the split cannot pay
        if (j * 16 < m) return null;
        d = new Float64Array(n); g = new Float64Array(n); j = 0;
        if (KWC && n >= 1024 && (q = KWC.base, kwRoom(kal(kal(q + n * 8) + n * 8) + n * 8 - KWC.base + 64))) {   // the split in the WebAssembly helper
          i = kal(q + n * 8); y = kal(i + n * 8);
          new Float64Array(KWC.mem.buffer, q, n).set(a); j = KWC.x.dec_split(q, n, i, y) >>> 0;
          d.set(new Float64Array(KWC.mem.buffer, i, n)); g.set(new Float64Array(KWC.mem.buffer, y, n));
        } else for (i = 0; i < n; i++) { x = a[i]; y = 0; if (x !== 0) { q = Math.floor(x / 10); while (q * 10 === x) { x = q; y++; q = Math.floor(x / 10); } if (y) j++; } d[i] = x; g[i] = y; }
        if (j * 8 < n) return null;
        e1 = decPick(opt, 0, g, depth - 1); e2 = decPick(opt, 1, d, depth - 1);
        w.need(e1.length + e2.length + 2); w.bytes(e1); w.bytes(e2); return w.out();
      }
      if (sch === IS.LB) {      // since 2.21.0: a value seen before is stored as its place in the list of different values by latest use (newest first, 1 up; 0: a new value, taken from the list of new values); times and ids that come back soon cost a small place, not a dictionary code
        if (n < 256 || mx - mn < 65536) return null;                       // small ranges are cheap already
        for (m = Math.min(n, 1024), cum = new Float64Array(2048), hi = new Int32Array(2048).fill(-1), syms = new Float64Array(1), low = new Uint32Array(syms.buffer), i = 0, j = 0; i < m; i++) {      // a small table of what was seen (open addressing)
          x = a[i]; syms[0] = x; q = (Math.imul(low[0], 0x9E3779B1) ^ Math.imul(low[1] + 0x7F4A7C15, 0x85EBCA6B)) >>> 21;
          while (hi[q] >= 0 && cum[q] !== x) q = (q + 1) & 2047;
          if (hi[q] >= 0) { if (x !== a[i - 1]) j++; } else { hi[q] = 1; cum[q] = x; }
        }
        wide = mx - mn >= 16777216;                                        // since 2.23.0: on values over 24 bits wide (times, ids) a short place saves many bits, so this way is tried with 5% coming back instead of a third
        if (j * (wide ? 20 : 3) < m) return null;                          // under a third of the first values come back after other values (a run of the same value is for RLE): not this way
        d = new Float64Array(n); vals = []; seen = new Int32Array(n + 1);      // seen: a tree of counts that has a 1 at the latest place of every different value so far
        for (sh = 32 - Math.clz32(n * 2 - 1), cum = new Float64Array(1 << sh), hi = new Int32Array(1 << sh).fill(-1), freq = new Uint32Array(cum.buffer, 0, 0), syms = new Float64Array(1), low = new Uint32Array(syms.buffer), div = (1 << sh) - 1, i = 0; i < n; i++) {
          x = a[i]; syms[0] = x; q = (Math.imul(low[0], 0x9E3779B1) ^ Math.imul(low[1] + 0x7F4A7C15, 0x85EBCA6B)) >>> (32 - sh) & div;      // a table of the last place of each value (open addressing)
          while ((y = hi[q]) >= 0 && cum[q] !== x) q = (q + 1) & div;
          if (y < 0) { vals.push(x); cum[q] = x; }
          else { for (t = y + 1, j = 0, lim = i; t !== lim;) { if (lim > t) { j += seen[lim]; lim -= lim & -lim; } else { j -= seen[t]; t -= t & -t; } } d[i] = j + 1; for (t = y + 1; t <= n; t += t & -t) seen[t]--; }   // the place: the different values used since this one was last used, plus one
          for (t = i + 1; t <= n; t += t & -t) seen[t]++;
          hi[q] = i;
        }
        if (wide) { for (i = 0, j = 0; i < n; i++) if (d[i] > 1) j++; if (j * 20 < n) return null; }      // wide: 5% of the whole block
        else if (vals.length * 5 > n * 3) return null;
        o2 = opt.order ? opt : Object.assign({}, opt, { order: LB_ORDER }); w.vi(vals.length); w.bytes(encInts(d, depth - 1, o2)); w.bytes(encInts(Float64Array.from(vals), depth - 1, o2)); return w.out();
      }
      if (sch === IS.DELTA2) {      // since 2.20.3: the second difference (the change of the change, signed); smooth counts (running totals) shrink about a bit a value more than with one difference
        if (n < 16 || !(Math.max(-mn, mx) < 1125899906842624)) return null;
        t = a[1] - a[0]; d = new Float64Array(n - 2);
        if (KWC && n >= 1024 && KWC.x.delta2_enc && (q = KWC.base, kwRoom(kal(q + n * 8) + n * 8 - KWC.base + 64))) {      // the second differences and the smoothness check in the WebAssembly helper
          y = kal(q + n * 8); new Float64Array(KWC.mem.buffer, q, n).set(a); x = KWC.x.delta2_enc(q, n, y);
          if (x + (n - 2) * 0.35 > 0) return null;
          d.set(new Float64Array(KWC.mem.buffer, y, n - 2));
        } else {
          x = t; hi = 0; low = 0;
          for (i = 2; i < n; i++) { y = a[i] - a[i - 1]; j = y - x; x = y; hi += bl53(j < 0 ? -j : j); low += bl53(x < 0 ? -x : x); d[i - 2] = j; }
          if (hi + n * 0.35 > low) return null;                              // not smoother than one difference by about a third of a bit a value: skip
        }
        w.zi(a[0]); w.zi(t); w.bytes(encInts(d, depth - 1, opt.order ? opt : Object.assign({}, opt, { order: D2_ORDER }))); return w.out();
      }
      if (sch === IS.DELTA) {
        if (n < 4) return null;
        d = new Float64Array(n - 1); y = deltaOf(a, n, d);
        if (depth < 2 && bwOf(y) > bwOf(mx - mn) && distinctFew(d, 64)) return null;       // wider than the values themselves and never repeating: differences cannot help
        w.zi(a[0]); w.bytes(encInts(d, depth - 1, opt)); return w.out();
      }
      if (sch === IS.DIV) {
        g = 0;
        for (i = 1; i < n && g !== 1; i++) { x = Math.abs(a[i] - a[0]); y = g; while (y) { t = x % y; x = y; y = t; } g = x; }
        if (g < 2) return null;
        d = new Float64Array(n); for (i = 0; i < n; i++) d[i] = (a[i] - a[0]) / g;
        w.zi(a[0]); w.vi(g); w.bytes(encInts(d, depth - 1, opt)); return w.out();
      }
      if (sch === IS.RLE) {
        for (i = 1, j = 1; i < n; i++) if (a[i] !== a[i - 1] && ++j * 2 > n) return null;   // count the runs first: too many runs and this way cannot apply
        if (n && j * 2 > n) return null;
        vals = []; runs = []; i = 0;
        while (i < n) { j = i + 1; while (j < n && a[j] === a[i]) j++; vals.push(a[i]); runs.push(j - i - 1); i = j; if (vals.length * 2 > n) return null; }
        w.vi(vals.length); w.bytes(encInts(Float64Array.from(vals), depth - 1, opt)); w.bytes(encInts(Float64Array.from(runs), depth - 1, opt)); return w.out();
      }
      if (sch === IS.DICT) {
        lim = Math.min(n / 2, 65536);
        if (opt.dictGate && n > 512) { m = new Set(); for (i = 0; i < 256; i++) { m.add(a[i]); if (m.size > 160) return null; } }   // the zero and mantissa streams of DEC: a table needs a few different values, which the first 256 already show
        if (mx - mn < Math.max(65536, n * 16)) {                                                      // values in a narrow range: a table indexed by value is much faster than a Map
          seen = new Int32Array(mx - mn + 1); m = 0;
          for (i = 0; i < n; i++) { x = a[i] - mn; if (!seen[x]) { seen[x] = 1; if (++m > lim) return null; } }
          keys = new Float64Array(m); q = 0; for (i = 0; i < seen.length; i++) if (seen[i]) { keys[q] = i + mn; seen[i] = ++q; }
          codes = new Float64Array(n); for (i = 0; i < n; i++) codes[i] = seen[a[i] - mn] - 1;
          w.vi(m); w.bytes(encInts(keys, depth - 1, opt)); w.bytes(encInts(codes, depth - 1, opt)); return w.out();
        }
        m = new Map();
        for (i = 0; i < n; i++) { m.set(a[i], 0); if (m.size > lim) return null; }
        keys = Array.from(m.keys()).sort(function (p, q2) { return p - q2; }); keys.forEach(function (k, ix) { m.set(k, ix); });
        codes = new Float64Array(n); for (i = 0; i < n; i++) codes[i] = m.get(a[i]);
        w.vi(keys.length); w.bytes(encInts(Float64Array.from(keys), depth - 1, opt)); w.bytes(encInts(codes, depth - 1, opt)); return w.out();
      }
      if (sch === IS.PFOR) {
        if (n < 16) return null;
        hist = new Uint32Array(34);                                                // how many values need 0, 1, 2 ... 32 bits (33: more than 32)
        for (i = 0; i < n; i++) { x = a[i] - mn; hist[x > 4294967295 ? 33 : x <= 0 ? 0 : 32 - Math.clz32(x)]++; }
        q = Math.floor(n * 0.92) + 1; x = 0; for (bw = 0; bw < 33; bw++) { x += hist[bw]; if (x >= q) break; }   // the narrowest width that holds at least 92% of the values
        if (bound && Math.ceil(n * bw / 8) >= bound) return null;                  // the packed low parts alone are not smaller than the best so far: it cannot win
        if (bw >= 32) return null;
        x = 0; for (i = bw + 1; i < 34; i++) x += hist[i];
        if (!x) return null;                                                       // every value fits the narrow width: no outliers, so this way is plain offset packing
        lim = Math.pow(2, bw) - 1; pos = []; hi = []; low = new Uint32Array(n);
        for (i = 0; i < n; i++) {
          x = a[i] - mn;
          if (x > lim) { pos.push(i); hi.push(Math.floor(x / (lim + 1))); low[i] = x % (lim + 1); } else low[i] = x;
        }
        w.zi(mn); w.u8(bw); w.vi(pos.length); bpWrite(w, low, n, bw); w.bytes(encInts(gapsOf(pos), depth - 1, opt)); w.bytes(encInts(Float64Array.from(hi), depth - 1, opt)); return w.out();
      }
      return null;
    }
    function sampleOf(a) {                 // a quarter of the values as 4 contiguous slices spread over the array (10% as 10 slices chose badly for decimals: 12% bigger files)
      var n = a.length, k = 4, len = Math.max(64, Math.floor(n * 0.25 / k)), out, s, from;
      if (len * k >= n) return a;
      out = new Float64Array(len * k);
      for (s = 0; s < k; s++) { from = Math.floor((n - len) * s / (k - 1)); out.set(a.subarray(from, from + len), s * len); }
      return out;
    }
    var D2_STOP = 0.8;
    var LB_ORDER = [IS.CONST, IS.FOR, IS.DELTA, IS.DIV, IS.ENT, IS.EG];       // the places and the new values of a column with repeats: only these are tried on them
    var D2_ORDER = [IS.EG];       // the second differences of a smooth series are small and spread out: only the size-class coder is tried on them
    var INT_ORDER = [IS.CONST, IS.FOR, IS.DELTA2, IS.DELTA, IS.RLE, IS.DICT, IS.LB, IS.PFOR, IS.DIV, IS.ENT, IS.EG, IS.DEC, IS.RAW];
    // Since 2.19.2 the ways that won for a block are written down as a tree (REC) and the next blocks of the column replay that tree (RPL): each level tries only the way that won there, with no sample trials,
    // and a level whose way does not apply falls back to the full search. Every block still comes out as ordinary bytes any decoder reads; every 32nd block records a new tree.
    var REC = null, RPL = null, TGEN = 0;
    // Since 2.23.0 a replayed level whose way does not apply searches again and keeps what it found next to the old way (ALT: the old tree first, then the new one), so the next blocks replay
    // the new way without a search, and still use the old one whenever it applies. Inside the first tree of an ALT nothing searches (STRICT): it applies at every level or the second tree is used,
    // the same rule the WebAssembly helper follows, so both give the same bytes.
    var ALT = 13, STRICT = 0, NOFIT = {};
    function replayOne(a, nd, depth, opt, sv) {
      var e = null;
      if (nd.sch === ALT) {
        STRICT++; try { e = replayOne(a, nd.kids[0], depth, opt, sv); } catch (x) { if (x !== NOFIT) throw x; e = null; } finally { STRICT--; }
        return e || replayOne(a, nd.kids[1], depth, opt, sv);
      }
      RPL = { node: nd, k: 0 };
      try { e = encIntWith(nd.sch, a, depth, opt, range(a), 0); } catch (x) { if (x === NOFIT) throw x; e = null; } finally { RPL = sv; }
      if (!e && STRICT) throw NOFIT;
      return e;
    }
    function encInts(a, depth, opt) {      // since 2.27.0 a whole block (depth 2: the parts inside the WebAssembly search are not seen here, so both paths stay byte for byte the same) that came out under 24 bytes is checked for one repeated value: a replayed way (such as RLE) can cost twice what CONST does
      var e = encInts1(a, depth, opt), mm;
      if (depth >= 2 && e && e.length > 2 && e.length < 24 && e[0] !== IS.CONST && (mm = range(a))[0] === mm[1]) return encIntWith(IS.CONST, a, depth, opt, mm, 0) || e;
      return e;
    }
    function encInts1(a, depth, opt) {
      var nd, sv, e = null, got, svR, at;
      if (RPL) {
        at = RPL.k; nd = RPL.node.kids && RPL.node.kids[RPL.k++]; sv = RPL;
        if (nd) {
          if (KWC && a.length >= 64 && (e = encTreeWasm(a, nd, depth, opt.dictGate))) return e;        // the whole tree in one WebAssembly call, when every way in it is one the helper knows
          e = replayOne(a, nd, depth, opt, sv);
          if (e) return e;
        }
        if (STRICT) throw NOFIT;
        if (!sv.node.kids || sv.node.root) { RPL = null; try { return encIntsFull(a, depth, opt); } finally { RPL = sv; } }
        svR = REC; got = []; RPL = null; REC = got;
        try { e = encIntsFull(a, depth, opt); } finally { RPL = sv; REC = svR; }
        if (got[0] && at < sv.node.kids.length) { sv.node.kids[at] = nd ? { sch: ALT, kids: [nd.sch === ALT ? nd.kids[0] : nd, got[0]] } : got[0]; TGEN++; }
        return e;
      }
      return encIntsFull(a, depth, opt);
    }
    function treeBytes(nd) {      // the tree as bytes for enc_tree (way, number of parts, parts), or null when a way in it is not one the helper knows
      var out = [];
      function put(x) { if (x.sch < 1 || x.sch > ALT) throw 0; out.push(x.sch, x.kids.length); for (var i = 0; i < x.kids.length; i++) put(x.kids[i]); }
      if (nd.tb === undefined || nd.tg !== TGEN) { nd.tg = TGEN; try { put(nd); nd.tb = Uint8Array.from(out); } catch (e) { nd.tb = null; } }      // TGEN: a tree that learned a new way is written again
      return nd.tb;
    }
    function encTreeWasm(a, nd, depth, gate) {
      var kw = KWC, tb = treeBytes(nd), n = a.length, aP, oP, cap, tP, sP, scap, len;
      if (!tb || !kw.x.enc_tree) return null;
      aP = kw.base; oP = kal(aP + n * 8); cap = n * 10 + 4096; tP = kal(oP + cap); sP = kal(tP + tb.length + 16); scap = n * 64 + 1114112;
      if (!kwRoom(sP + scap - kw.base + 64)) return null;
      new Float64Array(kw.mem.buffer, aP, n).set(a); new Uint8Array(kw.mem.buffer, tP, tb.length).set(tb);
      len = kw.x.enc_tree(aP, n, tP, oP, cap, sP, scap, depth | (gate ? 256 : 0)) >>> 0;
      return len ? new Uint8Array(kw.mem.buffer, oP, len).slice() : null;
    }
    // Since 2.23.0 the search below runs in the WebAssembly helper (enc_search) with the same bytes and tree of ways, except where it chooses on a sample or uses the ways that won before.
    var SE_BAIL = 4294967295, SE_MIN = 16, BAIL = {};
    function lg2d(v) {                     // log2 from the exponent bits and + - * / only, the same double as lg2d in the helper (used by the quick size estimate of ENT)
      var e, s, s2, hi;
      f64a[0] = v; hi = u32a[HI]; e = ((hi >>> 20) & 2047) - 1023; u32a[HI] = (hi & 0x800FFFFF) | 0x3FF00000; v = f64a[0];      // v = m * 2^e with m in [1, 2) (v > 0 and normal here)
      if (v >= 1.4142135623730951) { v /= 2; e += 1; }
      s = (v - 1) / (v + 1); s2 = s * s;
      return e + s * (2 + s2 * (0.6666666666666666 + s2 * (0.4 + s2 * (0.2857142857142857 + s2 * (0.2222222222222222 + s2 * (0.18181818181818182 + s2 * 0.15384615384615385)))))) * 1.4426950408889634;
    }
    function treeOf(t, p) {                // the tree the helper wrote (way, number of parts, parts) as nodes
      var nd = { sch: t[p.i], kids: [] }, k = t[p.i + 1], j; p.i += 2;
      for (j = 0; j < k; j++) nd.kids.push(treeOf(t, p));
      return nd;
    }
    function searchWasm(a, depth, opt, way, bound) {      // { e: bytes, node: tree }, null when the way does not apply, or BAIL when JavaScript has to do it
      var kw = KWC, n = a.length, ord = opt.order || INT_ORDER, aP, oP, cap, tP, rP, dP, sP, scap, len, dw, d;
      aP = kw.base; cap = n * 8 + 64; oP = kal(aP + n * 8); tP = kal(oP + cap); rP = kal(tP + 128); dP = kal(rP + 16); sP = kal(dP + 16); scap = n * 160 + 2097152;
      if (!kwRoom(sP + scap - kw.base + 64)) return BAIL;
      new Float64Array(kw.mem.buffer, aP, n).set(a); new Uint8Array(kw.mem.buffer, rP, ord.length).set(ord);
      dw = new Int32Array(kw.mem.buffer, dP, 4); dw[0] = opt.decWon ? opt.decWon[0] : -1; dw[1] = opt.decWon ? opt.decWon[1] : -1;
      len = kw.x.enc_search(aP, n, depth, rP, ord.length, (opt.order ? 1 : 0) | (opt.dictGate ? 2 : 0) | (opt.noEntropy ? 4 : 0) | (opt.sample ? 8 : 0) | (opt.prefer ? 16 : 0) | (REC !== null ? 32 : 0), way, bound, oP, cap, tP, sP, scap, dP) >>> 0;
      if (len === SE_BAIL) return BAIL;
      dw = new Int32Array(kw.mem.buffer, dP, 4);
      if (dw[3]) { d = opt.decWon || (opt.decWon = [-1, -1]); if (dw[3] & 1) d[0] = dw[0]; if (dw[3] & 2) d[1] = dw[1]; }      // what decPick writes down
      if (!len) return null;
      return { e: new Uint8Array(kw.mem.buffer, oP, len).slice(), node: treeOf(new Uint8Array(kw.mem.buffer, tP, dw[2]).slice(), { i: 0 }) };
    }
    function eff(e) { return e.length * (e[0] === IS.LB ? 103 : 100); }      // since 2.24.0: LB decodes about ten times slower than the other ways, so it must be 3% smaller to win (as LB_EFF in the helper; 3% keeps every FHIR training gain of LB)
    function effB(e) { return eff(e) / 100; }
    function runWay(way, a, depth, opt, mm, bound, rec) {     // tryInt, with the ways it uses for its parts written down when rec is on
      var sv = REC, kids = null, e, r;
      if (KWC && KWC.x.enc_search && a.length >= SE_MIN && (REC = rec ? [] : null, r = searchWasm(a, depth, opt, way, bound), REC = sv, r) !== BAIL) { runWay.kids = rec ? (r ? r.node.kids : null) : null; return r ? r.e : null; }
      if (rec) REC = kids = []; else REC = null;
      try { e = tryInt(way, a, depth, opt, mm, bound); } finally { REC = sv; }
      runWay.kids = kids; return e;
    }
    function encIntsFull(a, depth, opt) {
      var n = a.length, d2, fs, k, order = opt.order || INT_ORDER, pick = -1, s, bs = 1e18, e, best = null, bestKids = null, i, sub, mm = range(a), rec = REC !== null, par = REC;
      if (opt.noEntropy) order = order.filter(function (x) { return x !== IS.ENT; });
      if (KWC && KWC.x.enc_search && n >= SE_MIN && !(opt.prefer && depth === opt.top) && !(opt.sample && n > 4096 && order.length > 1 && depth === opt.top) && (e = searchWasm(a, depth, opt, 255, 0)) !== BAIL) { if (e && rec) par.push(e.node); return e ? e.e : null; }      // since 2.23.0: the whole search below in one call
      if (opt.prefer && depth === opt.top) {          // most blocks of a column pick the way that won the blocks before; only that way is tried (every 8th block tries all)
        for (i = 0, k = opt.leadInt >= 0 && opt.prefer.indexOf(opt.leadInt) >= 0 ? [opt.leadInt] : opt.prefer; i < k.length; i++) { e = runWay(k[i], a, depth, opt, mm, best ? effB(best) : 0, rec); if (e && (!best || eff(e) < eff(best))) { best = e; bestKids = runWay.kids; } }
        if (best) { if (rec) par.push({ sch: best[0], kids: bestKids }); return best; }
      }
      if (opt.sample && n > 4096 && order.length > 1) {        // choose the top way on a sample, then encode only with it
        s = sampleOf(a); sub = { noEntropy: opt.noEntropy, sample: false }; e = range(s);
        for (i = 0, d2 = false; i < order.length; i++) { if (order[i] === IS.RAW || (order[i] === IS.DELTA && d2) || ((order[i] === IS.DICT || order[i] === IS.DIV || order[i] === IS.LB || order[i] === IS.DELTA2) && depth < 2 && !opt.order)) continue; e = runWay(order[i], s, depth, sub, null, bs < 1e18 ? bs / 100 : 0, false); if (e && order[i] === IS.DELTA2) d2 = true; if (e && eff(e) < bs) { bs = eff(e); pick = order[i]; } if (d2 && order[i] === IS.DELTA2 && bs < fs * D2_STOP) break; if (order[i] === IS.FOR && e) fs = eff(e); }
        if (pick >= 0) {
          e = runWay(pick, a, depth, opt, mm, 0, rec);
          if (e) {
            bestKids = runWay.kids;
            if (depth === opt.top) opt.leadInt = -1;
            if (pick !== IS.LB && order.indexOf(IS.LB) >= 0 && (best = runWay(IS.LB, a, depth, opt, mm, e.length * 2, rec))) {
              if (eff(best) < eff(e)) { if (depth === opt.top && e.length >= best.length * 1.02) opt.leadInt = IS.LB; e = best; bestKids = runWay.kids; }
              else if (depth === opt.top && best.length >= e.length * 1.02) opt.leadInt = pick;      // since 2.21.0: the one that wins by 2% or more is the only one the replaying blocks try
            }      // since 2.21.0: a sample sees too many new values to judge this way, so it is tried on the whole block too
            if (rec) par.push({ sch: e[0], kids: bestKids });
            return e;
          }
        }
      }
      for (i = 0, d2 = false; i < order.length; i++) { if (order[i] === IS.RAW || (order[i] === IS.DELTA && d2) || ((order[i] === IS.DICT || order[i] === IS.DIV || order[i] === IS.LB || order[i] === IS.DELTA2) && depth < 2 && !opt.order)) continue; e = runWay(order[i], a, depth, opt, mm, best ? effB(best) : 0, rec); if (e && order[i] === IS.DELTA2) d2 = true; if (e && (!best || eff(e) < eff(best))) { best = e; bestKids = runWay.kids; } }
      if (!best || best.length > n * 8) { e = runWay(IS.RAW, a, depth, opt, mm, 0, rec); if (e && (!best || eff(e) < eff(best))) { best = e; bestKids = runWay.kids; } }      // plain doubles only when nothing else is smaller
      if (rec && best) par.push({ sch: best[0], kids: bestKids });
      return best;
    }
    function tryInt(sch, a, depth, opt, mm, bound) { try { return encIntWith(sch, a, depth, opt, mm, bound); } catch (e) { return null; } }
    function decInts(r, n, depth, into) {
      var sch = r.u8(), out = into || new Float64Array(n), rb, i, mn, bw, res, d, c, z, g, b, m, vals, runs, o, k, keys, codes, ne, low, gaps, hi, lim1, p, sh, t, syms, rl, div, q, y, bytes, src, seen, x;
      if (depth > MAX_DEPTH) pfail('data nested too deep');
      if (sch === IS.RAW) { for (i = 0; i < n; i++) out[i] = r.f64(); return out; }
      if (sch === IS.CONST) { out.fill(r.zi()); return out; }
      if (sch === IS.FOR) { mn = r.zi(); bw = r.u8(); return bpReadF(r, n, bw, mn, into); }
      if (sch === IS.ENT) {
        mn = r.zi(); sh = r.u8(); if (sh > 40) pfail('bad shift'); t = readTable(r); rl = r.vi(); rb = r.bytes(rl);
        if (KWC && n >= 1024 && sh <= 32) {                                         // since 2.20.2: the low bits and the sum in the WebAssembly helper; since 2.22.0 the symbols are decoded straight into its memory
          bytes = Math.ceil(n * sh / 8); q = KWC.base; i = kal(q + n); y = kal(i + bytes + 16);
          if (kwRoom(y + n * 8 + 64 - KWC.base + 64) && ransInto(KWC, rb, n, t, q, kal(y + n * 8 + 64))) {
            src = sh ? r.bytes(bytes) : null;
            new Uint8Array(KWC.mem.buffer, i, bytes + 8).fill(0).set(src || new Uint8Array(0)); KWC.x.ent_dec(q, n, sh, mn, i, y);
            out.set(new Float64Array(KWC.mem.buffer, y, n)); return out;
          }
        }
        syms = ransDecode(rb, n, t); low = bpRead(r, n, sh); div = Math.pow(2, sh);
        for (i = 0; i < n; i++) out[i] = syms[i] * div + low[i] + mn;
        return out;
      }
      if (sch === IS.EG) { if (n < 1) pfail('bad column'); return egDecode(r, n, out); }
      if (sch === IS.DEC) {
        g = decInts(r, n, depth + 1); d = decInts(r, n, depth + 1);
        if (KWC && n >= 1024 && (q = KWC.base, i = kal(q + n * 8), y = kal(i + n * 8), kwRoom(kal(y + n * 8) + 64 - KWC.base + 64))) {      // since 2.20.2: the sum in the WebAssembly helper
          new Float64Array(KWC.mem.buffer, q, n).set(d); new Float64Array(KWC.mem.buffer, i, n).set(g); z = KWC.x.dec_join(q, i, n, y);
          if (z === 1) pfail('bad power of ten');
          if (z === 0) { out.set(new Float64Array(KWC.mem.buffer, y, n)); return out; }
        }
        for (i = 0; i < n; i++) { k = g[i]; if (!(k >= 0 && k <= 22)) pfail('bad power of ten'); out[i] = d[i] * (F10[k] === undefined ? Math.pow(10, k) : F10[k]); }      // since 2.20.2 the table, not Math.pow: the same numbers, much faster
        return out;
      }
      if (sch === IS.LB) {
        m = r.vi(); if (!(m >= 1 && m <= n)) pfail('bad lookback column');
        d = decInts(r, n, depth + 1); vals = decInts(r, m, depth + 1); o = 0;
        seen = new Int32Array(n + 1); k = 0; lim1 = 1; while (lim1 * 2 <= n) lim1 *= 2;      // k: how many different values so far
        for (i = 0; i < n; i++) {
          z = d[i];
          if (z === 0) { if (o >= m) pfail('bad lookback column'); x = vals[o++]; k++; }
          else {
            if (!(z >= 1 && z <= k)) pfail('bad lookback place');
            for (t = 0, p = 0, q = k - z + 1, y = lim1; y > 0; y >>= 1) if (p + y <= n && seen[p + y] < q) { p += y; q -= seen[p]; }      // the (k - z + 1)th latest place from the left
            x = out[p]; for (t = p + 1; t <= n; t += t & -t) seen[t]--;
          }
          for (t = i + 1; t <= n; t += t & -t) seen[t]++;
          out[i] = x;
        }
        if (o !== m) pfail('bad lookback column');
        return out;
      }
      if (sch === IS.DELTA2) {
        if (n < 3) pfail('bad column');
        c = r.zi(); b = r.zi(); d = decInts(r, n - 2, depth + 1); out[0] = c; c += b; out[1] = c;
        for (i = 2; i < n; i++) { b += d[i - 2]; c += b; out[i] = c; }
        return out;
      }
      if (sch === IS.DELTA) {
        if (n < 1) pfail('bad column');
        c = r.zi(); d = decInts(r, n - 1, depth + 1);
        return undeltaOf(d, n, c, into);
      }
      if (sch === IS.DIV) { b = r.zi(); g = r.vi(); d = decInts(r, n, depth + 1); for (i = 0; i < n; i++) out[i] = d[i] * g + b; return out; }
      if (sch === IS.RLE) {
        m = r.vi(); if (m > n) pfail('bad run count');
        vals = decInts(r, m, depth + 1); runs = decInts(r, m, depth + 1); o = 0;
        if (KWC && n >= 1024 && m >= 64 && (q = KWC.base, i = kal(q + m * 8), y = kal(i + m * 8), kwRoom(kal(y + n * 8) + 64 - KWC.base + 64))) {      // since 2.20.2: the runs in the WebAssembly helper
          new Float64Array(KWC.mem.buffer, q, m).set(vals); new Float64Array(KWC.mem.buffer, i, m).set(runs);
          if (KWC.x.rle_dec(q, i, m, n, y) !== 0) pfail('bad run lengths');
          out.set(new Float64Array(KWC.mem.buffer, y, n)); return out;
        }
        for (k = 0; k < m; k++) { c = runs[k] + 1; if (!(c >= 1) || o + c > n) pfail('bad run lengths'); if (c < 12) { z = vals[k]; for (i = o, b = o + c; i < b; i++) out[i] = z; } else out.fill(vals[k], o, o + c); o += c; }      // since 2.20.2: short runs by hand, fill() has a call cost
        if (o !== n) pfail('bad run lengths');
        return out;
      }
      if (sch === IS.DICT) {
        m = r.vi(); if (m > n || m > 65536) pfail('bad dictionary');
        keys = decInts(r, m, depth + 1); codes = decInts(r, n, depth + 1);
        for (i = 0; i < n; i++) { c = codes[i]; if (!(c >= 0 && c < m)) pfail('bad dictionary code'); out[i] = keys[c]; }
        return out;
      }
      if (sch === IS.PFOR) {
        mn = r.zi(); bw = r.u8(); ne = r.vi(); if (ne > n || bw > 31) pfail('bad outliers');
        out = bpReadF(r, n, bw, mn, into); gaps = decInts(r, ne, depth + 1); hi = decInts(r, ne, depth + 1); lim1 = Math.pow(2, bw);
        p = -1; for (k = 0; k < ne; k++) { p += gaps[k] + 1; if (!(p >= 0 && p < n)) pfail('bad outlier position'); out[p] += hi[k] * lim1; }
        return out;
      }
      pfail('unknown way ' + sch);
    }

    // ---------------------------------------------------------------- doubles: ALP with near misses, ALP-RD, dictionary of doubles, byte planes
    var F10 = [], MAXI = 2251799813685248, f64a = new Float64Array(2), u32a = new Uint32Array(f64a.buffer), HI = LE ? 1 : 0, LO = LE ? 0 : 1, i0;
    for (i0 = 0; i0 <= 22; i0++) F10.push(Number('1e' + i0));
    function alpTry(x, e, f) { var d = Math.round(x * F10[e] / F10[f]); if (Math.abs(d) > MAXI) return null; return d * F10[f] / F10[e] === x && !(x === 0 && 1 / x < 0) ? d : null; }
    var ALPLAST = null;                    // the (e, f) the last block chose: the next block tries it first and keeps it when all 32 looked-at values are exact in it
    function alpParams(a) {                // look at 32 values, rank (e, f) by estimated bits
      var n = a.length, step = Math.max(1, Math.floor(n / 32)), s = [], i, e, f, ex, mn, d, c, bc = 1e18, best = [0, 0], k;
      for (i = 0; i < n && s.length < 32; i += step) s.push(a[i]);
      if (ALPLAST) {                     // kept when all 32 are exact in it, unless every one is a multiple of 10 with some not 0: a smaller scale then fits too (since 2.27.0: sorted FHIR values 19% smaller)
        for (k = 0, c = 0; k < s.length && (d = alpTry(s[k], ALPLAST[0], ALPLAST[1])) !== null; k++) if (d % 10) c = -1; else if (d && !c) c = 1;
        if (k === s.length && (c !== 1 || ALPLAST[0] === ALPLAST[1])) return ALPLAST;
      }
      for (e = 0; e <= 18; e++) for (f = 0; f <= e; f++) {
        ex = 0; mn = 0; c = 0;           // since 2.27.0 each exact value costs the bits of its step from the one before (a run of zeros is nearly free), not the bits of the whole range: sparse FHIR decimals 13-18% smaller
        for (k = 0; k < s.length; k++) { d = alpTry(s[k], e, f); if (d === null) ex++; else { c += bl53(Math.abs(d - mn)); mn = d; } }
        c += ex * 80;
        if (c < bc) { bc = c; best = [e, f]; }
      }
      return (ALPLAST = best);
    }
    // The distance, in last-place steps, between the bit patterns of two doubles with the same sign: an exact small whole number, or null when it is more than 2^20 away.
    function bitDistance(v, pred) {
      var hv, lv, hp, lp, r;
      f64a[0] = v; hv = u32a[HI]; lv = u32a[LO]; f64a[0] = pred; hp = u32a[HI]; lp = u32a[LO];
      if ((hv >>> 31) !== (hp >>> 31)) return null;
      r = (hv - hp) * 4294967296 + (lv - lp);
      return r >= -1048576 && r <= 1048576 ? r : null;
    }
    function addDistance(pred, r) {        // the double whose bit pattern is r steps from pred's
      var h, l;
      f64a[0] = pred; h = u32a[HI]; l = u32a[LO] + r;
      if (l >= 4294967296) { l -= 4294967296; h = (h + 1) >>> 0; } else if (l < 0) { l += 4294967296; h = (h - 1) >>> 0; }
      u32a[HI] = h; u32a[LO] = l; return f64a[0];
    }
    function encALP(a, depth, opt) {       // decimals as whole numbers; a value that is NOT exactly a decimal is stored as its distance in last-place steps from the decimal guess
      var n = a.length, ef = alpParams(a), e = ef[0], f = ef[1], ints = new Float64Array(n), pos = [], near = [], raw = [], last = 0, i, v, d, code, d0, r, w, kw = KWC, ex = null, xi = 0, aP, iP, pP, ix;
      if (kw && n >= 1024) {                                                  // the exact decimals in the wasm helper; only the rows that are not exact are looked at here
        aP = kw.base; iP = kal(aP + n * 8); pP = kal(iP + n * 8);
        if (kwRoom(pP + n * 4 - kw.base + 64)) {
          new Float64Array(kw.mem.buffer, aP, n).set(a);
          xi = kw.x.alp_enc(aP, n, F10[e], F10[f], iP, pP);
          if (xi * 2 > n) return null;
          ints.set(new Float64Array(kw.mem.buffer, iP, n)); ex = new Uint32Array(kw.mem.buffer, pP, xi).slice(); xi = 0;
        }
      }
      for (var ii = 0, cntx = ex ? ex.length : n; ii < cntx; ii++) {
        i = ex ? ex[ii] : ii;
        v = a[i]; d = ex ? null : alpTry(v, e, f);
        if (ex) last = i > 0 ? ints[i - 1] : 0;
        if (d !== null) { ints[i] = d; last = d; continue; }
        pos.push(i); code = 0; d0 = Math.round(v * F10[e] / F10[f]) + 0;              // + 0 turns -0 into +0 so the encoder and the decoder guess the same value
        if (isFinite(d0) && Math.abs(d0) <= MAXI) {
          r = bitDistance(v, d0 * F10[f] / F10[e]);
          if (r !== null) code = (r >= 0 ? 2 * r : -2 * r - 1) + 1;
          if (code) { ints[i] = d0; last = d0; } else ints[i] = last;
        } else ints[i] = last;
        near.push(code); if (!code) raw.push(v);
        if (pos.length * 2 > n) return null;                  // more than half the values are not decimals: stop now
      }
      if (pos.length * 2 > n) return null;
      w = new Wr(); ix = encInts(ints, depth, opt); w.need(ix.length + 16); w.u8(e); w.u8(f); w.vi(pos.length); w.bytes(ix);
      if (pos.length) {
        w.bytes(encInts(gapsOf(pos), depth - 1, opt)); w.bytes(encInts(Float64Array.from(near), depth - 1, opt));
        for (i = 0; i < raw.length; i++) w.f64(raw[i]);
      }
      return w.out();
    }
    function decALP(r, n, depth, into) {
      var e = r.u8(), f = r.u8(), ne = r.vi(), ints, out = into || new Float64Array(n), i, gaps, near, at, p, k, c, q, z;
      if (e > 22 || f > e || ne > n) pfail('bad decimal column');
      ints = decInts(r, n, depth + 1);
      for (i = 0; i < n; i++) out[i] = ints[i] * F10[f] / F10[e];
      if (ne) {
        gaps = decInts(r, ne, depth + 1); near = decInts(r, ne, depth + 1); at = new Uint32Array(ne); p = -1;
        for (k = 0; k < ne; k++) { p += gaps[k] + 1; if (!(p >= 0 && p < n)) pfail('bad exception position'); at[k] = p; }
        for (k = 0; k < ne; k++) {
          c = near[k]; q = at[k];
          if (c === 0) out[q] = r.f64();
          else { if (!(c >= 1 && c <= 2097153)) pfail('bad near miss'); z = c - 1; out[q] = addDistance(out[q], z % 2 ? -(z + 1) / 2 : z / 2); }
        }
      }
      return out;
    }
    function splitHiLo(a, n) {
      var hiA = new Uint32Array(n), loA = new Uint32Array(n), i;
      for (i = 0; i < n; i++) { f64a[0] = a[i]; hiA[i] = u32a[HI]; loA[i] = u32a[LO]; }
      return [hiA, loA];
    }
    function encRD(a, depth, opt) {        // front p bits (a dictionary of up to 8 values, the rest as exceptions) and the back bits packed
      var n = a.length, hl = splitHiLo(a, n), hiA = hl[0], loA = hl[1], bestP = 16, bc = 1e18, p, cnt, i, k, vals, top, tot, c, dict, idx, codes = new Uint32Array(n), pos = [], raw = [], w, lowBits, mask, hiLow = new Uint32Array(n), step = Math.max(1, n >> 8);
      for (p = 4; p <= 16; p++) {
        cnt = new Map(); for (i = 0; i < n; i += step) { k = hiA[i] >>> (32 - p); cnt.set(k, (cnt.get(k) || 0) + 1); }
        vals = Array.from(cnt.values()); top = vals.slice().sort(function (x, y) { return y - x; }).slice(0, 8).reduce(function (s, v) { return s + v; }, 0); tot = vals.reduce(function (s, v) { return s + v; }, 0);
        c = (64 - p) + 3 + (tot - top) / tot * (p + 16); if (c < bc) { bc = c; bestP = p; }
      }
      p = bestP; cnt = new Map(); for (i = 0; i < n; i++) { k = hiA[i] >>> (32 - p); cnt.set(k, (cnt.get(k) || 0) + 1); }
      dict = Array.from(cnt.entries()).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 8).map(function (q) { return q[0]; });
      idx = new Map(); dict.forEach(function (k2, ix) { idx.set(k2, ix); });
      for (i = 0; i < n; i++) { k = hiA[i] >>> (32 - p); if (idx.has(k)) codes[i] = idx.get(k); else { codes[i] = 0; pos.push(i); raw.push(k); } }
      lowBits = 32 - p; mask = lowBits >= 32 ? 0xFFFFFFFF : (1 << lowBits) - 1; for (i = 0; i < n; i++) hiLow[i] = (hiA[i] & mask) >>> 0;
      w = new Wr(); w.u8(p); w.u8(dict.length); dict.forEach(function (k2) { w.vi(k2); }); w.vi(pos.length);
      bpWrite(w, codes, n, dict.length > 1 ? bwOf(dict.length - 1) : 0); bpWrite(w, hiLow, n, lowBits); bpWrite(w, loA, n, 32);
      if (pos.length) { w.bytes(encInts(gapsOf(pos), depth - 1, opt)); raw.forEach(function (k2) { w.vi(k2); }); }
      return w.out();
    }
    function decRD(r, n, depth) {
      var p = r.u8(), nd = r.u8(), dict = [], i, ne, lowBits, codes, hiLow, lo, out = new Float64Array(n), front = new Uint32Array(n), gaps, q, k;
      if (p < 4 || p > 16 || nd > 8) pfail('bad column');
      for (i = 0; i < nd; i++) dict.push(r.vi());
      ne = r.vi(); if (ne > n) pfail('bad exception count');
      lowBits = 32 - p; codes = bpRead(r, n, nd > 1 ? bwOf(nd - 1) : 0); hiLow = bpRead(r, n, lowBits); lo = bpRead(r, n, 32);
      for (i = 0; i < n; i++) front[i] = dict[codes[i]] || 0;
      if (ne) { gaps = decInts(r, ne, depth + 1); q = -1; for (k = 0; k < ne; k++) { q += gaps[k] + 1; if (!(q >= 0 && q < n)) pfail('bad exception position'); front[q] = r.vi(); } }
      for (i = 0; i < n; i++) { u32a[HI] = ((front[i] << lowBits) | hiLow[i]) >>> 0; u32a[LO] = lo[i]; out[i] = f64a[0]; }
      return out;
    }
    function fdWhole(a, n) {                  // {mn, idx}: the block's values are all whole numbers (no -0) in a range of at most 4,194,304, with an array to number the distinct ones in; null otherwise
      var i, v, mn = Infinity, mx = -Infinity;
      for (i = 0; i < n; i++) { v = a[i]; if (!(Math.abs(v) < MAXI) || Math.floor(v) !== v || (v === 0 && 1 / v < 0)) return null; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn >= 4194304) return null;
      return { mn: mn, idx: new Uint32Array(mx - mn + 1) };
    }
    function fdictWasm(a, n, step) {       // { keys, codes } from fdict_map, false when encFDict gives up, null when JavaScript has to do it (a NaN, or no memory)
      var kw = KWC, size = 1 << (32 - Math.clz32(n * 2 - 1)), aP = kw.base, kP = kal(aP + n * 8), cP = kal(kP + n * 8), tP = kal(cP + n * 8), m;
      if (!kwRoom(tP + size * 12 - kw.base + 64)) return null;
      new Float64Array(kw.mem.buffer, aP, n).set(a);
      m = kw.x.fdict_map(aP, n, step, Math.min(n / 2, 65536), kP, cP, tP, size);
      if (m === -2) return false;
      if (m < 0) return null;
      return { keys: new Float64Array(kw.mem.buffer, kP, m).slice(), codes: new Float64Array(kw.mem.buffer, cP, n).slice() };
    }
    function encFDict(a, depth, opt, bound) {
      var n = a.length, m = new Map(), i, k, keys, codes, w, sm, st, lim, idx, mn, x, c, step = n > 2048 ? Math.floor(n / 1024) : 0;
      if (KWC && n >= 1024 && KWC.x.fdict_map && (x = fdictWasm(a, n, step)) !== null) { if (x === false) return null; keys = x.keys; codes = x.codes; }      // since 2.23.0: the same keys and codes from the helper
      else {
      if (step) { sm = new Set(); for (i = 0; i < n; i += step) sm.add(a[i]); if (sm.size > 0.95 * Math.ceil(n / step)) return null; }       // nearly every sampled value is different: no dictionary will help
      if (n >= 256 && (st = fdWhole(a, n))) {                                   // since 2.19.3: whole numbers in a small range look their dictionary position up in an array, not a Map; same keys in first-seen order, same codes
        lim = Math.min(n / 2, 65536); idx = st.idx; mn = st.mn; keys = []; codes = new Float64Array(n);
        for (i = 0; i < n; i++) { x = a[i] - mn; c = idx[x]; if (c === 0) { if (keys.length + 1 > lim) return null; keys.push(a[i]); c = keys.length; idx[x] = c; } codes[i] = c - 1; }
      } else {
      for (i = 0; i < n; i++) { k = a[i] === 0 && 1 / a[i] < 0 ? '-0' : a[i]; if (!m.has(k)) m.set(k, m.size); if (m.size > n / 2 || m.size > 65536) return null; }
      keys = Array.from(m.keys()); codes = new Float64Array(n);
      for (i = 0; i < n; i++) codes[i] = m.get(a[i] === 0 && 1 / a[i] < 0 ? '-0' : a[i]);
      }
      }
      if (bound && keys.length * 8 >= bound) return null;      // since 2.21.0: the table alone is no smaller than the best way so far
      w = new Wr(); w.vi(keys.length); for (i = 0; i < keys.length; i++) w.f64(keys[i] === '-0' ? -0 : keys[i]);
      w.bytes(encInts(codes, depth, opt)); return w.out();
    }
    function decFDict(r, n, depth) {
      var m = r.vi(), keys = [], i, codes, out = new Float64Array(n), c;
      if (m > n || m > 65536) pfail('bad dictionary');
      for (i = 0; i < m; i++) keys.push(r.f64());
      codes = decInts(r, n, depth + 1);
      for (i = 0; i < n; i++) { c = codes[i]; if (!(c >= 0 && c < m)) pfail('bad dictionary code'); out[i] = keys[c]; }
      return out;
    }
    function entropyOf(c, n) {             // a quick estimate of what rANS would write for bytes with these counts: the order-0 entropy plus the table
      var i, bits = 0, used = 0, v;
      for (i = 0; i < 256; i++) { v = c[i]; if (v) { used++; bits -= v * Math.log2(v / n); } }
      return bits / 8 + used * 1.5 + 36;
    }
    function planeMode(p, n) {             // 1 constant, 0 stored, 2 rANS, 3 rANS of byte differences: by estimate, so only one coder runs per plane
      var cnt = new Uint32Array(256), cd = new Uint32Array(256), i, used = 0, d, e2, e3, prev, v;
      for (i = 0; i < n; i++) cnt[p[i]]++;
      for (i = 0; i < 256; i++) if (cnt[i]) used++;
      if (used === 1) return { mode: 1, est: 2 };
      e2 = entropyOf(cnt, n);
      d = new Uint8Array(n); prev = p[0]; d[0] = prev; cd[prev]++;
      for (i = 1; i < n; i++) { v = p[i]; prev = (v - prev) & 255; d[i] = prev; cd[prev]++; prev = v; }
      e3 = entropyOf(cd, n);
      if (Math.min(e2, e3) >= n) return { mode: 0, est: n + 1 };
      return e3 < e2 ? { mode: 3, est: e3 + 1, d: d, c: cd } : { mode: 2, est: e2 + 1, c: cnt };
    }
    function planeBytes(p, n, pm) {        // one byte plane, written the way planeMode chose
      var w = new Wr(), q = pm.mode === 3 ? pm.d : p, c, freq, cum, i, rb, body;
      if (pm.mode === 1) { w.u8(1); w.u8(p[0]); return w.out(); }
      if (pm.mode === 0) { w.u8(0); w.bytes(p); return w.out(); }
      c = pm.c; if (!c) { c = new Uint32Array(256); for (i = 0; i < n; i++) c[q[i]]++; }                // the counts planeMode already made
      freq = normFreq(c, n); cum = new Uint16Array(257); for (i = 0; i < 256; i++) cum[i + 1] = cum[i] + freq[i];
      writeTable(w, freq); rb = ransEncode(q, freq, cum); w.vi(rb.length); w.bytes(rb);
      if (w.n + 1 >= n) { w = new Wr(); w.u8(0); w.bytes(p); return w.out(); }          // the estimate was too hopeful: store the plane
      body = w.out(); w = new Wr(); w.u8(pm.mode); w.bytes(body); return w.out();
    }
    function splitPlanes(a, n, variant) {  // the 8 byte planes of the doubles; variant 1 first XORs every value with the one before it
      var planes = [], b, i, lo, hi, l2, h2, pl = 0, ph = 0, p0, p1, p2, p3, p4, p5, p6, p7;
      for (b = 0; b < 8; b++) planes.push(new Uint8Array(n));
      p0 = planes[0]; p1 = planes[1]; p2 = planes[2]; p3 = planes[3]; p4 = planes[4]; p5 = planes[5]; p6 = planes[6]; p7 = planes[7];
      for (i = 0; i < n; i++) {
        f64a[0] = a[i]; lo = u32a[LO]; hi = u32a[HI];
        if (variant) { l2 = lo; h2 = hi; lo = (lo ^ pl) >>> 0; hi = (hi ^ ph) >>> 0; pl = l2; ph = h2; }
        p0[i] = lo & 255; p1[i] = (lo >>> 8) & 255; p2[i] = (lo >>> 16) & 255; p3[i] = lo >>> 24;
        p4[i] = hi & 255; p5[i] = (hi >>> 8) & 255; p6[i] = (hi >>> 16) & 255; p7[i] = hi >>> 24;
      }
      return planes;
    }
    function planeModes(planes, n) { var pms = [], b; for (b = 0; b < 8; b++) pms.push(planeMode(planes[b], n)); return pms; }
    function estOf(pms) { var e = 0, b; for (b = 0; b < 8; b++) e += pms[b].est; return e; }
    function planeModeK(kw, pP, n, cP, dP) {      // planeMode with the counting in the wasm helper (counts at cP and cP + 1024, differences at dP)
      var cnt, cd, i, used = 0, e2, e3;
      kw.x.plane_stats(pP, n, cP, cP + 1024, dP);
      cnt = new Uint32Array(kw.mem.buffer, cP, 256); cd = new Uint32Array(kw.mem.buffer, cP + 1024, 256);
      for (i = 0; i < 256; i++) if (cnt[i]) used++;
      if (used === 1) return { mode: 1, est: 2 };
      e2 = entropyOf(cnt, n); e3 = entropyOf(cd, n);
      if (Math.min(e2, e3) >= n) return { mode: 0, est: n + 1 };
      return e3 < e2 ? { mode: 3, est: e3 + 1, c: cd.slice() } : { mode: 2, est: e2 + 1, c: cnt.slice() };
    }
    function encPlanesK(a, kw, bound) {           // the same as encPlanes, with the splitting, counting and entropy coding in the wasm helper; null when its memory cannot be had
      var n = a.length, sub = n > 4096 ? sampleOf(a) : a, m = sub.length, mx = Math.max(n, m), cap = n * 2 + 64, subP = kw.base, aP, plP, dP, cP, fP, oP, end, variant, v0 = [], v1 = [], spm, pms = [], b, i, w, v, pm, c, freq, p, len, body, u8, fq;
      aP = sub === a ? subP : kal(subP + m * 8); plP = kal(aP + (sub === a ? 0 : n * 8) + (sub === a ? m * 8 : 0)); dP = kal(plP + 8 * mx); cP = kal(dP + mx + 16); fP = kal(cP + 2048); oP = kal(fP + 512); end = oP + cap + 16;
      if (!kwRoom(end - kw.base + 64)) return null;
      new Float64Array(kw.mem.buffer, subP, m).set(sub);
      if (sub !== a) new Float64Array(kw.mem.buffer, aP, n).set(a);
      kw.x.planes_split(subP, m, 0, plP); for (b = 0; b < 8; b++) v0.push(planeModeK(kw, plP + b * m, m, cP, dP));
      kw.x.planes_split(subP, m, 1, plP); for (b = 0; b < 8; b++) v1.push(planeModeK(kw, plP + b * m, m, cP, dP));
      variant = estOf(v1) < estOf(v0) ? 1 : 0; spm = variant ? v1 : v0;
      kw.x.planes_split(aP, n, variant, plP);
      u8 = new Uint8Array(kw.mem.buffer);
      for (b = 0; b < 8; b++) {
        if (sub === a) pms.push(spm[b]);
        else if (spm[b].mode === 1) { v = u8[plP + b * n]; for (i = 1; i < n && u8[plP + b * n + i] === v; i++); pms.push(i < n ? planeModeK(kw, plP + b * n, n, cP, dP) : spm[b]); }
        else pms.push(planeModeK(kw, plP + b * n, n, cP, dP));
      }
      if (bound) {                         // since 2.23.0: the least these planes can take (an entropy-coded plane is at least its entropy plus the 32-byte table bitmap; the estimate adds at most 132 more) is not under the best so far: skip the coding
        for (v = 1, b = 0; b < 8; b++) v += pms[b].mode >= 2 ? pms[b].est - 132 : pms[b].est;
        if (v >= bound * 1.02) return v;      // not within 2% of the best either, so the lead rule in encChunk sees the same answer (it gets this least size)
      }
      fq = new Uint16Array(kw.mem.buffer, fP, 256);
      w = new Wr(); w.u8(variant);
      for (b = 0; b < 8; b++) {
        pm = pms[b]; p = plP + b * n; c = new Wr();
        if (pm.mode === 1) { c.u8(1); c.u8(u8[p]); w.bytes(c.out()); continue; }
        if (pm.mode === 0) { c.u8(0); c.bytes(u8.subarray(p, p + n)); w.bytes(c.out()); continue; }
        freq = normFreq(pm.c, n); fq.set(freq);
        if (pm.mode === 3) kw.x.plane_stats(p, n, cP, cP + 1024, dP);                         // the differences again, into dP
        writeTable(c, freq);
        len = kw.x.rans_enc(pm.mode === 3 ? dP : p, n, fP, oP, cap); c.vi(len); c.bytes(new Uint8Array(kw.mem.buffer, oP + cap - len, len));
        if (c.n + 1 >= n) { c = new Wr(); c.u8(0); c.bytes(u8.subarray(p, p + n)); w.bytes(c.out()); continue; }
        body = c.out(); c = new Wr(); c.u8(pm.mode); c.bytes(body); w.bytes(c.out());
      }
      return w.out();
    }
    function encPlanes(a, bound) {
      var kw = KWC, got;
      if (kw && a.length >= 1024) { got = encPlanesK(a, kw, bound); if (got) return got; }
      return encPlanesJS(a);
    }
    function encPlanesJS(a) {                // byte planes of the doubles (like OpenZL's transpose_split); the variant is chosen on a quarter of the block, then each plane's way by estimate
      var n = a.length, sub = n > 4096 ? sampleOf(a) : a, m = sub.length, v0, v1, variant, spm, planes, pms = [], b, w, i, v;
      v0 = planeModes(splitPlanes(sub, m, 0), m); v1 = planeModes(splitPlanes(sub, m, 1), m);
      variant = estOf(v1) < estOf(v0) ? 1 : 0; spm = variant ? v1 : v0;
      planes = splitPlanes(a, n, variant);
      for (b = 0; b < 8; b++) {
        if (sub === a) pms.push(spm[b]);                                             // the sample was the whole block
        else if (spm[b].mode === 1) { v = planes[b][0]; for (i = 1; i < n && planes[b][i] === v; i++); pms.push(i < n ? planeMode(planes[b], n) : spm[b]); }   // constant in the sample: check it is constant everywhere
        else pms.push(planeMode(planes[b], n));
      }
      w = new Wr(); w.u8(variant); for (b = 0; b < 8; b++) w.bytes(planeBytes(planes[b], n, pms[b]));
      return w.out();
    }
    function decPlanesK(r, n, kw) {        // the same as decPlanes, with the entropy decoding and the joining of the planes in the wasm helper; null when its memory cannot be had
      var planesP = kw.base, outP = kal(planesP + 8 * n), freqP = kal(outP + 8 * n), srcP = kal(freqP + 512), cap = n * 2 + 64, variant, b, mode, u8, fq, bm, i, tot, v, rl, sub, out, dst, t;
      if (!kwRoom(srcP + cap + 16 - kw.base + 64)) return null;
      variant = r.u8(); if (variant > 1) pfail('bad column');
      u8 = new Uint8Array(kw.mem.buffer); fq = new Uint16Array(kw.mem.buffer, freqP, 256);
      for (b = 0; b < 8; b++) {
        mode = r.u8(); dst = planesP + b * n;
        if (mode === 1) { u8.fill(r.u8(), dst, dst + n); continue; }
        if (mode === 0) { u8.set(r.bytes(n), dst); continue; }
        if (mode !== 2 && mode !== 3) pfail('bad column');
        fq.set(readTable(r).freq);                                                          // the frequency table, checked (readTable; both forms since 2.24.0)
        rl = r.vi(); sub = r.bytes(rl);
        if (rl > cap) {                                                                     // longer than any packer here writes: the plain way
          t = tablesOf(fq); v = ransDecode(sub, n, t);
          if (mode === 3) for (i = 1; i < n; i++) v[i] = (v[i - 1] + v[i]) & 255;
          u8.set(v, dst); continue;
        }
        u8.set(sub, srcP);
        if (kw.x.set_tbl) kw.x.set_tbl(TBL2 ? 1 : 0);      // the 2-state streams of 2.25.0 are told by the file's header
        if (kw.x.rans_dec(srcP, rl, n, freqP, dst, mode === 3 ? 1 : 0) < 0) pfail('bad entropy data');
      }
      kw.x.planes_join(planesP, n, variant, outP);
      out = new Float64Array(n); out.set(new Float64Array(kw.mem.buffer, outP, n));
      return out;
    }
    function tablesOf(freq) {           // cum and slot tables for a frequency table that adds up to 4096
      var cum = new Uint16Array(257), slot = new Uint8Array(M), i;
      for (i = 0; i < 256; i++) { cum[i + 1] = cum[i] + freq[i]; slot.fill(i, cum[i], cum[i + 1]); }
      return { freq: Uint16Array.from(freq), cum: cum, slot: slot };
    }
    function decPlanes(r, n) {
      var kw = KWC, p0 = r.p, got;
      if (kw && n >= 1024) { got = decPlanesK(r, n, kw); if (got) return got; r.p = p0; }
      return decPlanesJS(r, n);
    }
    function decPlanesJS(r, n) {
      var variant = r.u8(), planes = [], b, mode, t, p, rl, i, lo, hi, pl = 0, ph = 0, out = new Float64Array(n), o32, p0, p1, p2, p3, p4, p5, p6, p7;
      if (variant > 1) pfail('bad column');
      for (b = 0; b < 8; b++) {
        mode = r.u8();
        if (mode === 1) { planes.push(new Uint8Array(n).fill(r.u8())); continue; }
        if (mode === 0) { planes.push(r.bytes(n).slice()); continue; }
        if (mode !== 2 && mode !== 3) pfail('bad column');
        t = readTable(r); rl = r.vi(); p = ransDecode(r.bytes(rl), n, t);
        if (mode === 3) for (i = 1; i < n; i++) p[i] = (p[i - 1] + p[i]) & 255;
        planes.push(p);
      }
      o32 = new Uint32Array(out.buffer); p0 = planes[0]; p1 = planes[1]; p2 = planes[2]; p3 = planes[3]; p4 = planes[4]; p5 = planes[5]; p6 = planes[6]; p7 = planes[7];
      for (i = 0; i < n; i++) {
        lo = (p0[i] | (p1[i] << 8) | (p2[i] << 16) | (p3[i] << 24)) >>> 0; hi = (p4[i] | (p5[i] << 8) | (p6[i] << 16) | (p7[i] << 24)) >>> 0;
        if (variant) { lo = (lo ^ pl) >>> 0; hi = (hi ^ ph) >>> 0; pl = lo; ph = hi; }
        o32[2 * i + LO] = lo; o32[2 * i + HI] = hi;
      }
      return out;
    }

    // ---------------------------------------------------------------- one block of numbers, and a whole column
    var CS = { INTS: 0, ALP: 1, RD: 2, RAWF: 3, FDICT: 4, PLANES: 5 }, CHUNK = 8192, TBL_MARK = 2097152, NAMES = ['INTS', 'ALP', 'RD', 'RAWF', 'FDICT', 'PLANES'];
    function isIntegral(a) { var i, v, st; for (i = 0; i < 8 && i < a.length; i++) { v = a[i]; if (Math.floor(v) !== v) return false; }      // since 2.23.0: a decimal among the first values answers at once
      if (KWC && a.length >= 1024 && (st = statsOf(KWC, a))) return st.ok; for (i = 0; i < a.length; i++) { v = a[i]; if (!(Math.abs(v) < MAXI) || Math.floor(v) !== v || (v === 0 && 1 / v < 0)) return false; } return true; }
    function rawDoubles(a) { var w = new Wr(), i; w.need(a.length * 8); for (i = 0; i < a.length; i++) w.f64(a[i]); return w.out(); }
    function encChunk(a, depth, opt, only) {      // only: the ways that won earlier blocks of this column; given on most blocks so the others are not tried
      var cands = [], best = null, bs = -1, k, e, w, tn, bt = null, szs = {}, sec;
      if (isIntegral(a)) cands.push([CS.INTS, function () { return encInts(a, depth, opt); }]);
      else {
        cands.push([CS.ALP, function () { return encALP(a, depth, opt); }]); cands.push([CS.FDICT, function () { return encFDict(a, depth, opt, best ? best.length : 0); }]);
        if (!opt.noEntropy) cands.push([CS.PLANES, function () { return encPlanes(a, best ? best.length : 0); }]);
        cands.push([CS.RD, function () { return encRD(a, depth, opt); }]);                                  // last: it cannot be under 6 bytes a value, so it is skipped when anything before it is smaller
        cands.push([CS.RAWF, function () { return rawDoubles(a); }]);
      }
      for (k = 0; k < cands.length; k++) {
        if (cands[k][0] === CS.RAWF) continue;                                    // plain doubles are written last, only when nothing else is smaller
        if (only && cands[k][0] !== CS.INTS && only.indexOf(cands[k][0]) < 0) continue;
        if (only && opt.lead >= 0 && cands[k][0] !== opt.lead && cands[k][0] !== CS.INTS) continue;      // since 2.21.0: the kind that beat the others by 2% or more on the last block is the only one tried on a block that replays
        if (cands[k][0] === CS.RD && best && best.length < a.length * 6) continue;      // this way cannot be under 6 bytes a value (4 for the back bits, at least 2 for the front)
        REC = opt.recTpl ? [] : null; RPL = opt.tplNode && opt.tplCS === cands[k][0] ? { node: { kids: opt.tplNode, root: true }, k: 0 } : null;
        try { e = cands[k][1](); } catch (err) { e = null; }
        tn = REC; REC = null; RPL = null;
        if (typeof e === 'number') { szs[cands[k][0]] = e; e = null; }      // a way that only says how small it could be at best (PLANES since 2.23.0)
        if (e) szs[cands[k][0]] = e.length;
        if (e && (!best || e.length < best.length)) { best = e; bs = cands[k][0]; bt = tn; }
      }
      if (!only && best) { opt.lead = -1; sec = 1e18; for (k in szs) if (+k !== bs && szs[k] < sec) sec = szs[k]; if (sec < 1e18 && sec >= best.length * 1.02) opt.lead = bs; }
      if (only && !best) return encChunk(a, depth, opt, null);                          // none of the ways that won before applies to this block: try them all
      if (!best || best.length >= a.length * 8) { best = rawDoubles(a); bs = CS.RAWF; }
      opt.outCS = bs; opt.outTpl = bt;
      w = new Wr(); w.need(best.length + 1); w.u8(bs); w.bytes(best); return w.out();
    }
    function into1(out, at, n, got) { if (got.buffer !== out.buffer || got.byteOffset !== out.byteOffset + at * 8) out.set(got, at); }      // a block that was not decoded in place is copied in
    function decBlockWasm(r, n, into) {      // since 2.22.0: the whole block in one WebAssembly call (dec_block); null when the helper does not handle it (the JavaScript below then does)
      var kw = KWC, len = r.b.length - r.p, sP, oP, scP, scap, m, out;
      if (!kw || !kw.x.dec_block || n < 1024) return null;
      sP = kw.base; oP = kal(sP + len + 32); scP = kal(oP + n * 8); scap = n * 96 + 65536;
      if (!kwRoom(scP + scap - kw.base + 64)) return null;
      m = new Uint8Array(kw.mem.buffer, sP, len + 16); m.set(r.b.subarray(r.p)); m.fill(0, len);
      kw.x.set_tbl && kw.x.set_tbl(TBL2 ? 1 : 0);
      if (!kw.x.dec_block(sP, len, n, oP, scP, scap)) return null;
      out = into || new Float64Array(n); out.set(new Float64Array(kw.mem.buffer, oP, n)); return out;
    }
    function decChunk(r, n, into) {
      var fast = decBlockWasm(r, n, into); if (fast) return fast;
      var id = r.u8(), out, i;
      if (id === CS.INTS) return decInts(r, n, 0, into);
      if (id === CS.ALP) return decALP(r, n, 0, into);
      if (id === CS.RD) return decRD(r, n, 0);
      if (id === CS.FDICT) return decFDict(r, n, 0);
      if (id === CS.PLANES) return decPlanes(r, n);
      if (id !== CS.RAWF) pfail('unknown way ' + id);
      out = new Float64Array(n); for (i = 0; i < n; i++) out[i] = r.f64(); return out;
    }
    function describe(part) {              // the name of the top way of one block, e.g. "ALP>DELTA", "INTS:RLE", "PLANES"
      var r = new Rd(part), id = r.u8(), names = ['RAW', 'CONST', 'FOR', 'DELTA', 'RLE', 'DICT', 'PFOR', 'DIV', 'ENT', 'EG', 'DEC'];
      if (id === CS.INTS) return 'INTS:' + names[r.u8()];
      if (id === CS.ALP) { r.u8(); r.u8(); r.vi(); return 'ALP>' + names[r.u8()]; }
      return NAMES[id];
    }
    // pack(values, opts): values is a Float64Array (or any array of numbers). opts.sample (default true): choose each block's top way on a quarter of it, which is much faster;
    // opts.noEntropy: leave out the byte-coded ways (used to give a general compressor something it can still shrink); opts.labels: an array that receives one label per block.
    // Since 3.0.0 pack() writes the V3 format (src/v3.js): pages of 65,536 numbers, packed smaller than Pcodec and faster on the columns we measure. opts.noEntropy and opts.format === 2 write the 2.x blocks below.
    // V3 stores a value that is not a decimal as the whole double; the 2.x blocks have byte planes for such values and store a near miss of a decimal (a few last-place steps off) in a few bits.
    // So a look at 256 evenly spread values first: mostly not decimals -> the 2.x blocks only; many near misses -> both, the smaller kept; and a V3 column over 6 bytes a number is also tried the 2.x way
    // (training dr.issued: V3 4.1 bytes a number and smaller than 2.x, so 4 would have packed it twice).
    // (Made-up near misses: V3 alone 29,346 bytes, 2.x 11,599; noisy measurements: V3 alone 8 bytes a number, 2.x 3.85. No real column we measure is smaller the 2.x way.)
    function notDecimals(a) {              // 0: decimals (or whole numbers), 1: many near misses, 2: mostly not decimals
      var n = a.length, st = Math.max(1, Math.floor(n / 256)), s = [], i, ef, e, f, d0, r, near = 0, ex = 0, v;
      for (i = 0; i < n && s.length < 256; i += st) s.push(a[i]);
      ALPLAST = null; ef = alpParams(s); e = ef[0]; f = ef[1];
      for (i = 0; i < s.length; i++) {
        v = s[i]; if (alpTry(v, e, f) !== null || v !== v || (v === 0 && 1 / v < 0)) continue;
        ex++; d0 = Math.round(v * F10[e] / F10[f]) + 0;
        if (isFinite(d0) && Math.abs(d0) <= MAXI && (r = bitDistance(v, d0 * F10[f] / F10[e])) !== null && Math.abs(r) <= 64) near++;
      }
      return ex * 2 > s.length ? 2 : near * 10 >= s.length ? 1 : 0;      // near misses on 10% or more of the values (training dr.issued has 1%: V3 alone is smaller there)
    }
    function pack(values, opts) {
      var a, l3, l2, v3, v2, k, nd;
      if (v3For(opts)) {
        a = values instanceof Float64Array ? values : Float64Array.from(values); nd = a.length >= 64 ? notDecimals(a) : 0;
        if (nd === 2) return pack2(a, opts, opts && opts.labels);
        l3 = opts && opts.labels ? [] : null; v3 = V3.pack(a, opts ? opts.wasm : undefined, l3, SWAPV3 && !SWAPV3.take ? SWAP_BUDGET : !!(opts && opts.fastRead), SWAPV3 && !SWAPV3.take ? SWAPV3.list : null);      // swapFast(): fast pages within the size budget
        if (!(opts && opts.fastRead) && nd === 1 || (v3.length > a.length * 6 && a.length >= 64)) { l2 = l3 ? [] : null; v2 = pack2(a, opts, l2); if (v2.length < v3.length) { v3 = v2; l3 = l2; } }
        if (l3) for (k = 0; k < l3.length; k++) opts.labels.push(l3[k]);
        return v3;
      }
      return pack2(values, opts, opts && opts.labels);
    }
    function pack2(values, opts, labels) {
      if (opts && labels !== opts.labels) { opts = Object.assign({}, opts); opts.labels = labels; }
      KWC = opts && opts.wasm === false ? null : kwGet(); STAT = null; ALPLAST = null; TBL2 = true;      // packing writes the 2.25.0 forms
      if (KWC && KWC.x.set_tbl) KWC.x.set_tbl(1);
      try { return packRun(values, opts); } finally { KWC = null; STAT = null; ALPLAST = null; }
    }
    // packSteps(values, opts): pack() as a function(stop) that works until stop() says true between two pages or blocks (then null: call it again) and gives the same bytes at the end; other packs may run in between
    function packSteps(values, opts) {
      var a = values instanceof Float64Array ? values : Float64Array.from(values), nd = 0, v3 = null, cur, two = false, S = null;
      function second() {
        two = true; var run = null;
        return function (stop) {
          var r;
          KWC = opts && opts.wasm === false ? null : kwGet(); STAT = null; ALPLAST = S; TBL2 = true;
          if (KWC && KWC.x.set_tbl) KWC.x.set_tbl(1);
          try { if (!run) run = packRun(a, opts, true); r = run(stop); S = ALPLAST; return r; } finally { KWC = null; STAT = null; ALPLAST = null; }
        };
      }
      if (!v3For(opts)) cur = second();
      else { if (a.length >= 64) nd = notDecimals(a); cur = nd === 2 ? second() : V3.pack(a, opts ? opts.wasm : undefined, null, !!(opts && opts.fastRead), null, true); }
      return function (stop) {
        var r = cur(stop);
        if (!r) return null;
        if (two) return v3 && v3.length <= r.length ? v3 : r;
        if (!(!(opts && opts.fastRead) && nd === 1 || (r.length > a.length * 6 && a.length >= 64))) return r;
        v3 = r; cur = second(); return null;
      };
    }
    function alpInner(part) { try { var r = new Rd(part.subarray(1)); r.u8(); r.u8(); r.vi(); return r.u8(); } catch (e) { return -1; } }
    var AUTO_MAX = 100000;
    function packRun(values, opts, steps) {      // steps: gives back a function(stop) as V3.pack does
      var a = values instanceof Float64Array ? values : Float64Array.from(values), n = a.length, o = { sample: !(opts && opts.sample === false), noEntropy: !!(opts && opts.noEntropy), quick: !!(opts && opts.quick) }, w = new Wr(), i, part, k = 0, won = [], wonInts = [], full, H = opts && opts.hint;
      var autoQ = !!(opts && opts.auto), stable = false, stableD = false, prevBpn = 0, blk, qk, tplNode = null, tplCS = -1, tplMiss = 0, tplOff = false, tplK = 0, tplUseless = false, again = false;      // tplUseless (2.24.0): a search again that saved under 1% is not done again for this column   // opts.auto (2.8.0, on by default from the JSO layer): a whole-number column of up to AUTO_MAX values tries every way on its first block only
      if (H) { k = H.k || 0; won = H.won || (H.won = []); wonInts = H.wonInts || (H.wonInts = []); }       // opts.hint: what won for this column in earlier packs; a pack then counts on as if its blocks came after those
      if (autoQ && opts.tplIn && opts.tplIn.node) { tplNode = opts.tplIn.node; tplCS = opts.tplIn.cs; won = opts.tplIn.won.slice(); wonInts = opts.tplIn.wonInts.slice(); k = 1; stable = opts.tplIn.stable; stableD = opts.tplIn.stableD; }      // since 2.19.2: the ways a first pack on this column's first 8,192 numbers found, so the first block is not searched again
      w.vi(n); w.vi(CHUNK + TBL_MARK);      // since 2.24.0 the block size carries the mark of the new tables (older versions refuse it: the data does not match the column)
      function run(stop) {
      for (; i < n; i += CHUNK) {
        k++; blk = a.subarray(i, Math.min(n, i + CHUNK)); again = false;
        qk = o.quick || (autoQ && stable && n <= AUTO_MAX);
        full = !(k > (qk || (autoQ && tplNode) ? 1 : 2) && k % (autoQ && tplNode ? 128 : autoQ && (stable || stableD) ? 32 : 8) !== 0 && won.length);
        o.prefer = full || !wonInts.length ? null : wonInts; o.top = 2;
        o.recTpl = autoQ && !tplOff && (full || !tplNode); o.tplNode = autoQ && !tplOff && !full ? tplNode : null; o.tplCS = tplCS;      // since 2.19.2: a full block writes down the way that won at each level, the others replay it
        part = encChunk(blk, 2, o, full ? null : won);
        if (autoQ && !tplOff && (full || !tplNode) && o.outTpl) { tplNode = o.outTpl; tplCS = o.outCS; tplK = k; }
        else if (autoQ && !full && tplNode && !tplUseless && tplK !== k - 1 && prevBpn > 0 && part.length / blk.length > prevBpn * 1.6) { o = Object.assign({}, o, { prefer: null, recTpl: true, tplNode: null }); again = true; qk = part.length; part = encChunk(blk, 2, o, null); if (part.length * 100 >= qk * 99) tplUseless = true; if (o.outTpl && ++tplMiss < 3) { tplNode = o.outTpl; tplCS = o.outCS; tplK = k; } else { tplNode = null; tplOff = true; } }      // a replayed block 25% bigger than the one before: try every way again   // a block tries every way for the first blocks and every 8th (every 32nd for a whole-number column under opts.auto); the rest try only the ways that have won before
        if (autoQ && !full && stable && prevBpn > 0 && part.length / blk.length > prevBpn * 99) { if (!again) part = encChunk(blk, 2, o = Object.assign({}, o, { prefer: null }), null); stable = false; }
        else if (autoQ && !full && stableD && prevBpn > 0 && part.length / blk.length > prevBpn * 1.5) { if (!again) part = encChunk(blk, 2, o = Object.assign({}, o, { prefer: null }), null); stableD = false; }   // since 2.27.0 not when the block was just searched again above (the same search twice)   // since 2.19.0: a decimal column trusts the first blocks too (every 32nd block tries all), until a block comes out 1.5 times bigger   // a block far worse than the one before: try every way again and stop skipping
        prevBpn = part.length / blk.length;
        if (autoQ && k === 1) stable = part[0] === CS.INTS;
        if (autoQ && k === 1 && !stable) stableD = part[0] === CS.ALP;
        if (won.indexOf(part[0]) < 0 && part[0] !== CS.RAWF) won.push(part[0]);
        if (part[0] === CS.INTS && wonInts.indexOf(part[1]) < 0 && part[1] !== IS.RAW) wonInts.push(part[1]);
        else if (part[0] === CS.ALP) { qk = alpInner(part); if (qk >= 0 && qk !== IS.RAW && wonInts.indexOf(qk) < 0) wonInts.push(qk); }     // since 2.19.0: the way that packed the whole numbers of a decimal block is also the only one the next blocks try (every 8th block tries all)
        if (i === 0 && n > CHUNK) w.need(Math.ceil(part.length * (n / CHUNK) * 1.25) + 64);      // one buffer for the whole column, sized from the first block
        w.need(part.length + 10); w.vi(part.length); w.bytes(part);
        if (opts && opts.labels) opts.labels.push(describe(part));
        if (stop && i + CHUNK < n && stop()) { i += CHUNK; return null; }
      }
      if (H) H.k = k;
      if (autoQ && opts.tplOut && tplNode) { opts.tplOut.node = tplNode; opts.tplOut.cs = tplCS; opts.tplOut.won = won; opts.tplOut.wonInts = wonInts; opts.tplOut.stable = stable; opts.tplOut.stableD = stableD; }
      return w.out();
      }
      i = 0;
      return steps ? run : run(null);
    }
    // unpack(bytes, count): the Float64Array, exactly as it was packed. count is checked against the data. Damaged or cut data throws an Error whose message starts with MemoryCompressionJSO:.
    function unpack(bytes, count, wasm, into) {      // into: a Float64Array of the right length that a V3 column is read straight into (no fresh memory); otherwise a new array
      var r;
      KWC = wasm === false ? null : kwGet();
      try { r = unpackRun(bytes, count, into); } finally { KWC = null; }
      if (SWAPV3 && SWAPV3.take && SWAPV3.list.length < 4096) SWAPV3.list.push({ b: bytes, out: r });      // swapFast(): the earlier columns and the arrays read from them, for pages that stay as they are
      return r;
    }
    // eachPage(bytes, count, fn, wasm) (4.1.0): a V3 column page by page to fn(values, start) (values good only until fn returns); any other column whole, once
    function eachPage(bytes, count, fn, wasm) {
      var r = new Rd(bytes), n = r.vi(), c = r.vi(), P;
      if (c === V3.MARK) { P = v3Open(r, n, count); try { V3.each(bytes, P, fn, wasm); } catch (e) { if (e && (e.pageFn || /^MemoryCompression/.test(e.message))) throw e; pfail('damaged V3 page (' + e.message + ')'); } return; }
      fn(unpack(bytes, count, wasm), 0);
    }
    function v3Open(r, n, count) {        // the pages of a V3 column (its mark already read)
      if (n !== count) pfail('the data does not match the column');
      try { return V3.open(r.b, r.p, n); } catch (e) { pfail('damaged V3 column (' + e.message + ')'); }
    }
    function v3Page(bytes, P, k, out, wasm) { try { V3.page(bytes, P, k, out, wasm); } catch (e) { pfail('damaged V3 page (' + e.message + ')'); } }
    // Spare (as pcodec-js 1.6.2): the first write to a freshly made big array costs about 0.7 ms per MB (the system hands over untouched memory).
    // After a big V3 read the page, when idle, makes and touches one array of the same length; the next read of that length fills it instead
    // of a new one (columns of one table share their length). Dropped after 4 s unused.
    var SPARE = null, SPT = null;
    function spareTake(n) { var a = SPARE; if (!a || a.length !== n) return null; SPARE = null; if (SPT && SPT !== -1) { clearTimeout(SPT); SPT = null; } return a; }
    function spareLater(n) {
      if (SPARE || SPT || typeof setTimeout !== 'function') return;
      var go = function () { var a = new Float64Array(n), i; SPT = null; for (i = 0; i < n; i += 512) a[i] = 0; SPARE = a; SPT = setTimeout(function () { SPT = null; SPARE = null; }, 4000); if (SPT && typeof SPT.unref === 'function') SPT.unref(); };
      if (typeof requestIdleCallback === 'function') { SPT = -1; requestIdleCallback(function () { SPT = null; go(); }, { timeout: 1000 }); }
      else { SPT = setTimeout(go, 0); if (SPT && typeof SPT.unref === 'function') SPT.unref(); }
    }
    function unpackRun(bytes, count, into) {
      var r = new Rd(bytes), n = r.vi(), c = r.vi(), out, i, len, c2, t2 = c > TBL_MARK, P;
      if (c === V3.MARK) { P = v3Open(r, n, count); out = into instanceof Float64Array && into.length === n && into.buffer !== bytes.buffer ? into : null;
        if (!out && n >= 131072 && n <= 1048576) { out = spareTake(n); spareLater(n); }      // a big new result (1 to 8 MB): a ready array of this length when there is one; never more than 8 MB kept
        if (!out && KWC && V3.one && n >= 131072 && (out = V3.all(bytes, P))) return out;      // a new result of 1 MB or more: the pages are read in one place and copied out once (no zeroed array to fill: WebKitGTK reads 4 to 11% faster; under 1 MB Firefox makes a fresh array faster than a copy)
        if (!out) out = new Float64Array(n);      // since 3.0.7 into is written page by page: 30-54% faster repeated reads in Chromium and Firefox, 10-17% in WebKitGTK (a new array pays for touching fresh memory)
      for (i = 0; i < P.ms.length; i++) v3Page(bytes, P, i, out, KWC ? undefined : false); return out; }
      if (t2) c -= TBL_MARK;
      if (n !== count || c < 1 || c > 1048576) pfail('the data does not match the column');
      out = new Float64Array(n); TBL2 = t2;
      for (i = 0; i < n; i += c) { len = r.vi(); c2 = Math.min(c, n - i); into1(out, i, c2, decChunk(new Rd(r.bytes(len)), c2, out.subarray(i, i + c2))); }
      return out;
    }
    function available() { return LE; }
    // unpackStart / unpackStep: the same answer as unpack(), a few blocks of 8,192 numbers at a time (each block stands alone), so a long column can be opened in short slices.
    // st.out is the Float64Array when unpackStep has returned true (all blocks done).
    function unpackStart(bytes, count, wasm) {
      var r = new Rd(bytes), n = r.vi(), c = r.vi(), t2 = c > TBL_MARK;
      if (c === V3.MARK) return { v3: v3Open(r, n, count), u: bytes, k: 0, n: n, c: V3.PAGE, i: 0, out: new Float64Array(n), wasm: wasm };      // a step is one page (a long-runs page counts as its share of 65,536)
      if (t2) c -= TBL_MARK;
      if (n !== count || c < 1 || c > 1048576) pfail('the data does not match the column');
      return { r: r, n: n, c: c, i: 0, out: new Float64Array(n), wasm: wasm, t2: t2 };
    }
    function unpackStep(st, blocks) {
      var k, len, c2, P = st.v3;
      if (P) { for (k = 0; k < blocks && st.k < P.ms.length; st.k++) { v3Page(st.u, P, st.k, st.out, st.wasm); k += P.ms[st.k] / V3.PAGE; } st.i = st.k < P.ms.length ? P.at[st.k] : st.n; return st.i >= st.n; }      // blocks counts 65,536 numbers; a page counts its share
      KWC = st.wasm === false ? null : kwGet(); TBL2 = st.t2;
      try {
        for (k = 0; k < blocks && st.i < st.n; k++) { len = st.r.vi(); c2 = Math.min(st.c, st.n - st.i); into1(st.out, st.i, c2, decChunk(new Rd(st.r.bytes(len)), c2, st.out.subarray(st.i, st.i + c2))); st.i += st.c; }
      } finally { KWC = null; }
      return st.i >= st.n;
    }
    // windowOpen: the column opened without being decoded. block(b) decodes block b (8,192 numbers) into w.out when asked for; all() decodes the rest. Blocks stand alone, so this reads exactly what unpack() reads.
    function windowOpen(bytes, count, wasm) {
      var r = new Rd(bytes), n = r.vi(), c = r.vi(), starts = [], lens = [], i, len, out, done, t2 = c > TBL_MARK;
      if (c === V3.MARK) return v3Window(bytes, v3Open(r, n, count), n, wasm);
      if (t2) c -= TBL_MARK;
      if (n !== count || c < 1 || c > 1048576) pfail('the data does not match the column');
      for (i = 0; i < n; i += c) { len = r.vi(); starts.push(r.p); lens.push(len); r.bytes(len); }
      out = new Float64Array(n); done = new Uint8Array(starts.length);
      return {
        n: n, c: c, out: out,
        block: function (b) {
          var at, c2;
          if (done[b]) return;
          at = b * c; c2 = Math.min(c, n - at);
          KWC = wasm === false ? null : kwGet(); TBL2 = t2;
          try { into1(out, at, c2, decChunk(new Rd(bytes.subarray(starts[b], starts[b] + lens[b])), c2, out.subarray(at, at + c2))); } finally { KWC = null; }
          done[b] = 1;
        },
        all: function () {
          var b, at, c2;
          KWC = wasm === false ? null : kwGet(); TBL2 = t2;
          try {
            for (b = 0; b < starts.length; b++) {
              if (done[b]) continue;
              at = b * c; c2 = Math.min(c, n - at);
              into1(out, at, c2, decChunk(new Rd(bytes.subarray(starts[b], starts[b] + lens[b])), c2, out.subarray(at, at + c2)));
              done[b] = 1;
            }
          } finally { KWC = null; }
          return out;
        }
      };
    }
    function v3Window(bytes, P, n, wasm) {      // block(b) reads the pages that hold numbers b * 65,536 to (b + 1) * 65,536 - 1 (a long-runs page holds several blocks, a cut page is 8 pages)
      var out = new Float64Array(n), done = new Uint8Array(P.ms.length), pg = new Int32Array(Math.ceil(n / V3.PAGE)).fill(-1), k, j;
      for (k = 0; k < P.ms.length; k++) for (j = Math.floor(P.at[k] / V3.PAGE); j < pg.length && j * V3.PAGE < P.at[k] + P.ms[k]; j++) if (pg[j] < 0) pg[j] = k;
      function one(k) { if (!done[k]) { v3Page(bytes, P, k, out, wasm); done[k] = 1; } }
      return { n: n, c: V3.PAGE, out: out, block: function (b) { for (var k = pg[b], e = (b + 1) * V3.PAGE; k < P.ms.length && P.at[k] < e; k++) one(k); }, all: function () { for (var k = 0; k < P.ms.length; k++) one(k); return out; } };
    }
    function v3For(opts) { return LE && !(opts && (opts.noEntropy || opts.format === 2)); }      // pack() writes V3 (unless the look at the values sends it to the 2.x blocks)
    return { pack: pack, packSteps: packSteps, unpack: unpack, eachPage: eachPage, available: available, unpackStart: unpackStart, unpackStep: unpackStep, windowOpen: windowOpen, v3For: v3For };
  })();

