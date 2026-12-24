// Copyright (c) 2026 LFC Foundry. MIT License. Part of memory-compression.js; build.py joins the pieces in src/ (this line is left out of the built file).
  // ================================================================ the object layer
  // Everything below needs only the packing core above (MC). Layout of a packed value:
  //   'M' 'J' version flags | [crc32] | control bytes (tags, counts, key names; packed when large) | blob area (packed numeric columns)
  // A value is walked once. Arrays of 16 or more things become COLUMNS: numbers as the narrowest exact integer, a decimal
  // scaled to integers, a float32 or a float64; strings as a dictionary or one joined text; booleans as bits; objects as
  // one column per key (a "shape"); arrays as lengths plus one flattened column. Each numeric column then goes through the
  // core's byte shuffle and LZ4/deflate stage. Anything irregular falls back to a plain tagged encoding.

  var JSO_VERSION = 5;                            // 2: a record column list starts with a directory of sizes so one column can be read alone; version 1 files are still read
  var T_UNDEF = 0, T_NULL = 1, T_FALSE = 2, T_TRUE = 3, T_INT = 4, T_F64 = 5, T_STR = 6, T_STR16 = 7, T_ARR = 8, T_OBJ = 9, T_OBJ0 = 10,
    T_COLS = 11, T_BIGINT = 12, T_DATE = 13, T_TYPED = 14, T_ABUF = 15, T_MAP = 16, T_SET = 17, T_REF = 18, T_REGEX = 19, T_TYPEDA = 20;
  var CT_CONST = 0, CT_INT = 1, CT_DEC = 2, CT_F32 = 3, CT_F64 = 4, CT_BOOL = 5, CT_STRD = 6, CT_STRR = 7, CT_NULLABLE = 8,
    CT_ARRAYS = 9, CT_TUPLE = 10, CT_RECORDS = 11, CT_ANY = 12, CT_TEMPLATE = 13, CT_REFS = 14, CT_REFRECS = 15, CT_TIMES = 16, CT_FSST = 17, CT_PCO = 18, CT_FRONT = 19, CT_ADAPT = 20, CT_STRDP = 21, CT_HEX = 22, CT_SHAPED = 23;
  var MIN_COLUMN = 16, MAX_TEMPLATES = 32, MAX_SLOTS = 32, MAX_SHAPES = 64, MAX_SHAPES_FAST = 16, MAX_FUSED_KEYS = 64, MAX_DEPTH = 400, RAW_LIMIT = 48, ADAPT_MIN = 1024, DEFAULT_MAX_ITEMS = 100000000;
  var TYPED_CTORS = [Uint8Array, Int8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array];
  var G = typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : {};
  var OP = Object.prototype, TEXT_ENC = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null, TEXT_DEC = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { ignoreBOM: true }) : null;
  var RE_LONE = /(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF])/;
  var P10 = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000, 10000000000];
  // Generated loops need new Function. It is not even tried (so a page that forbids it logs no blocked-eval error) when the page sets MEMORY_COMPRESSION_NO_EVAL = true
  // before this file loads, or has a <meta> Content-Security-Policy whose script-src (else default-src) lacks 'unsafe-eval'. A CSP sent as a header cannot be read from a page: use the switch there.
  function evalForbidden() { return policyLacks(["'unsafe-eval'"], true); }
  function wasmForbidden() { return policyLacks(["'unsafe-eval'", "'wasm-unsafe-eval'"], false); }
  function policyLacks(tokens, useSwitch) {      // true when a <meta> policy's script-src (else default-src) has none of the tokens (or, for eval, the global switch is set)
    var g = typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : undefined, m, i, c, parts, j, d, s;
    if (useSwitch && g && g.MEMORY_COMPRESSION_NO_EVAL === true) return true;
    try {
      m = g && g.document && g.document.querySelectorAll ? g.document.querySelectorAll('meta[http-equiv]') : [];
      for (i = 0; i < m.length; i++) {
        if (String(m[i].getAttribute('http-equiv')).toLowerCase() !== 'content-security-policy') continue;
        parts = String(m[i].getAttribute('content') || '').split(';'); d = null; s = null;
        for (j = 0; j < parts.length; j++) {
          c = parts[j].trim().toLowerCase();
          if (/^script-src(\s|$)/.test(c) && s === null) s = c; else if (/^default-src(\s|$)/.test(c) && d === null) d = c;
        }
        c = s !== null ? s : d;
        if (c !== null && !tokens.some(function (t) { return c.indexOf(t) >= 0; })) return true;
      }
    } catch (e) { /* no page, or no access: go on to the real test */ }
    return false;
  }
  var CAN_EVAL = (function () { if (evalForbidden()) return false; try { return new Function('return 1')() === 1; } catch (e) { return false; } })();
  var GEN_CACHE = {}, GEN_COUNT = 0, GEN_LIMIT = 500;                 // generated helpers, kept per layout; forgotten all at once past 500 so odd inputs cannot grow it forever
  // Number columns taken from a small pool of Float64Arrays that pack() hands back when it is done, so a second pack of similar data allocates (and has zeroed) no new column memory.
  // The pool keeps at most POOL_MAX bytes between calls; freeBuffers() empties it, pack(x, {pool: false}) leaves it alone.
  var POOL = [], POOL_BYTES = 0, POOL_MAX = 48000000, POOL_ON = true;
  function takeF64(n) {
    var best = -1, bl = Infinity, i, a, l;
    if (POOL_ON) for (i = 0; i < POOL.length; i++) { l = POOL[i].length; if (l >= n && l < bl && l <= n * 2) { best = i; bl = l; } }
    if (best < 0) return new Float64Array(n);
    a = POOL.splice(best, 1)[0]; POOL_BYTES -= a.byteLength;
    return a.length === n ? a : a.subarray(0, n);
  }
  // the number arrays of tuples, one-pattern text and ISO times come from the pool too, in Chromium and Firefox (Chromium 156 whole pack 0.95-0.96x; Firefox 158 only together with
  // the Array pool below; WebKitGTK 2.52.6 0.95-1.05x, so not there)
  var IS_FIREFOX = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent || '');
  var POOL_MORE = typeof navigator === 'undefined' || IS_FIREFOX || /Chrome\/|Chromium\//.test(navigator.userAgent || '');
  // Firefox: the plain Arrays of the record split are kept too (same length only), emptied when handed back so they hold no rows' values between packs.
  // Chromium 156 measured 1.15-1.18x slower with this, so it is Firefox only.
  var APOOL = [], APOOL_MAX = 24, APOOL_ON = IS_FIREFOX;
  function takeArr(n) {
    var i, a;
    if (APOOL_ON && POOL_ON) for (i = APOOL.length - 1; i >= 0; i--) { a = APOOL[i]; if (a.length === n) { APOOL[i] = APOOL[APOOL.length - 1]; APOOL.pop(); return a; } }
    return new Array(n);
  }
  function giveArr(cols) {
    var i, c;
    if (!APOOL_ON || !POOL_ON) return;
    for (i = 0; i < cols.length; i++) { c = cols[i]; if (Array.isArray(c) && c.length >= 1024 && APOOL.length < APOOL_MAX) { c.fill(undefined); APOOL.push(c); } }
  }
  function takeF64b(n) { return POOL_MORE ? takeF64(n) : new Float64Array(n); }
  function giveF64(cols) {
    var i, c, a;
    if (!POOL_ON) return;
    for (i = 0; i < cols.length; i++) {
      c = cols[i];
      if (!(c instanceof Float64Array) || c.byteOffset !== 0 || c.buffer.byteLength < 4096 || POOL_BYTES + c.buffer.byteLength > POOL_MAX || POOL.length >= 16) continue;
      a = c.length === c.buffer.byteLength / 8 ? c : new Float64Array(c.buffer);
      POOL.push(a); POOL_BYTES += a.byteLength;
    }
    if (POOL_BYTES > 0) idleSoon();
  }
  function freeBuffers() { POOL = []; POOL_BYTES = 0; MC.dropPackBuffer(); }   // also lets go of the output buffer pack() keeps between calls
  // After the last big pack has been quiet for IDLE_MS, the buffer pool is emptied and both WebAssembly helpers give their memory back (a page that packs again simply makes them again, about 1 to 4 ms).
  var IDLE_MS = 2000, idleTimer = null, RESERVE = true;      // since 2.8.1: after the idle trim a small fresh pair of helpers is made right away (about 6 MB) so the next pack does not pay for starting them
  function idleSoon() {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (typeof setTimeout !== 'function') return;
    idleTimer = setTimeout(function () { idleTimer = null; freeBuffers(); kwTrim(); V3.trim(); MC.trimMemory(); if (RESERVE && !MC._noReserve) { try { MC.ready(); kwGet(); } catch (e) { /* the next call makes them */ } } }, IDLE_MS);
    if (idleTimer && typeof idleTimer.unref === 'function') idleTimer.unref();
  }
  if (typeof MC.onGrow === 'function') MC.onGrow(idleSoon);
  function genStore(sig, f) { if (GEN_COUNT >= GEN_LIMIT) { GEN_CACHE = {}; LEARNED = {}; GEN_COUNT = 0; } GEN_CACHE[sig] = f; GEN_COUNT++; }

  function jfail(m) { throw new Error('MemoryCompressionJSO: ' + m); }
  // The same bytes as TEXT_ENC.encode(s). Plain ASCII text (the usual case) is written with encodeInto into a buffer of exactly its length, which is several times faster than encode() in V8; anything else falls back.
  function utf8(s) {
    var n = s.length, out, r;
    if (n < 1024) return TEXT_ENC.encode(s);
    out = new Uint8Array(n); r = TEXT_ENC.encodeInto(s, out);
    return r.read === n && r.written === n ? out : TEXT_ENC.encode(s);
  }
  function wellFormed(s) { return typeof s.isWellFormed === 'function' ? s.isWellFormed() : !RE_LONE.test(s); }

  // ---- byte streams
  function Out() { this.b = new Uint8Array(2048); this.p = 0; this.dv = null; }
  Out.prototype.need = function (n) {
    if (this.p + n > this.b.length) { var nb = new Uint8Array(Math.max(this.b.length * 2, this.p + n)); nb.set(this.b.subarray(0, this.p)); this.b = nb; this.dv = null; }
  };
  Out.prototype.u8 = function (v) { if (this.p >= this.b.length) this.need(1); this.b[this.p++] = v; };
  Out.prototype.varint = function (v) {
    this.need(10);
    var b = this.b, p = this.p;
    if (v < 4294967296) { while (v > 127) { b[p++] = (v & 127) | 128; v >>>= 7; } b[p++] = v; }
    else { while (v >= 128) { b[p++] = (v % 128) | 128; v = Math.floor(v / 128); } b[p++] = v; }
    this.p = p;
  };
  Out.prototype.zigzag = function (v) { this.varint(v >= 0 ? v * 2 : -v * 2 - 1); };
  Out.prototype.bytes = function (u8) { this.need(u8.length); this.b.set(u8, this.p); this.p += u8.length; };
  Out.prototype.f64 = function (v) { this.need(8); if (!this.dv) this.dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.length); this.dv.setFloat64(this.p, v, true); this.p += 8; };
  Out.prototype.shortAscii = function (s, tag) {        // tag, length and bytes of a string under 24 characters when all of it is ASCII; else writes nothing and says false
    var n = s.length, b, p, i, ch;
    this.need(n + 2); b = this.b; p = this.p + 2;
    for (i = 0; i < n; i++) { ch = s.charCodeAt(i); if (ch > 127) return false; b[p + i] = ch; }
    b[p - 2] = tag; b[p - 1] = n; this.p += n + 2; return true;
  };
  Out.prototype.str = function (s) {          // length in bytes, then UTF-8; callers check wellFormed first
    var n = s.length, w, lenBytes, b, p, i, ch;
    if (n === 0) { this.u8(0); return; }
    this.need(n * 3 + 6);
    if (n < 24) {                                   // short and plain ASCII (most keys and labels): a loop beats the call into the encoder
      b = this.b; p = this.p + 1;
      for (i = 0; i < n; i++) { ch = s.charCodeAt(i); if (ch > 127) break; b[p + i] = ch; }
      if (i === n) { b[this.p] = n; this.p += n + 1; return; }
    }
    w = TEXT_ENC.encodeInto(s, this.b.subarray(this.p + 5)).written;
    lenBytes = w < 128 ? 1 : w < 16384 ? 2 : w < 2097152 ? 3 : w < 268435456 ? 4 : 5;
    if (lenBytes !== 5) this.b.copyWithin(this.p + lenBytes, this.p + 5, this.p + 5 + w);
    this.varintAt(w, lenBytes);
    this.p += lenBytes + w;
  };
  Out.prototype.varintAt = function (v, len) { var p = this.p, i; for (i = 0; i < len - 1; i++) { this.b[p++] = (v & 127) | 128; v >>>= 7; } this.b[p] = v; };
  Out.prototype.done = function () { return this.b.subarray(0, this.p); };

  // The packed column data: small writes go to a head buffer; a big packed column is kept as it is (no copy, no doubling buffer) and everything is joined once at the end.
  function Chunks() { this.list = []; this.base = 0; this.b = new Uint8Array(4096); this.p = 0; this.dv = null; }
  Chunks.prototype.need = Out.prototype.need;
  Chunks.prototype.u8 = Out.prototype.u8;
  Chunks.prototype.varint = Out.prototype.varint;
  Chunks.prototype.pos = function () { return this.base + this.p; };
  Chunks.prototype.flush = function () { if (this.p > 0) { this.list.push(this.b.subarray(0, this.p)); this.base += this.p; this.b = new Uint8Array(4096); this.p = 0; this.dv = null; } };
  Chunks.prototype.bytes = function (u8) {          // u8 must not be changed afterward by the caller
    if (u8.length < 2048 || u8.byteOffset !== 0 || u8.buffer.byteLength !== u8.length) { this.need(u8.length); this.b.set(u8, this.p); this.p += u8.length; return; }     // views of bigger buffers (the helper's memory) are copied
    this.flush(); this.list.push(u8); this.base += u8.length;
  };
  Chunks.prototype.size = function () { return this.base + this.p; };
  Chunks.prototype.copyTo = function (dst, at) {
    var i, c; this.flush();
    for (i = 0; i < this.list.length; i++) { c = this.list[i]; dst.set(c, at); at += c.length; }
    return at;
  };
  function In(b, p, end) { this.b = b; this.p = p; this.end = end === undefined ? b.length : end; this.dv = null; }
  In.prototype.u8 = function () { if (this.p >= this.end) jfail('data is cut off'); return this.b[this.p++]; };
  In.prototype.varint = function () {
    var b = this.b, p = this.p, end = this.end, v = 0, m = 1, c;
    for (;;) {
      if (p >= end) jfail('data is cut off');
      c = b[p++]; v += (c & 127) * m;
      if (c < 128) break;
      m *= 128; if (m > 9007199254740992) jfail('number is too long');
    }
    this.p = p;
    return v;
  };
  In.prototype.zigzag = function () { var v = this.varint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  In.prototype.take = function (n) { if (n < 0 || this.p + n > this.end) jfail('data is cut off'); var r = this.b.subarray(this.p, this.p + n); this.p += n; return r; };
  In.prototype.f64 = function () {
    if (this.p + 8 > this.end) jfail('data is cut off');
    if (!this.dv) this.dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.length);
    var v = this.dv.getFloat64(this.p, true); this.p += 8; return v;
  };
  In.prototype.str = function () {
    var n = this.varint();
    if (n === 0) return '';
    var u = this.take(n);
    if (n < 24) { var s = '', i, c; for (i = 0; i < n; i++) { c = u[i]; if (c > 127) return TEXT_DEC.decode(u); s += String.fromCharCode(c); } return s; }
    return TEXT_DEC.decode(u);
  };

  // ---- tiny typed arrays are written raw, little-endian; bigger ones go through the packing core
  function rawPut(out, t) {
    var n = t.length, i, w = t.BYTES_PER_ELEMENT;
    if (w === 1) { out.bytes(t); return; }
    out.need(n * w);
    var dv = new DataView(out.b.buffer, out.b.byteOffset, out.b.length), p = out.p;
    if (t instanceof Float64Array) for (i = 0; i < n; i++) dv.setFloat64(p + i * 8, t[i], true);
    else if (t instanceof Float32Array) for (i = 0; i < n; i++) dv.setFloat32(p + i * 4, t[i], true);
    else if (w === 4) for (i = 0; i < n; i++) dv.setUint32(p + i * 4, t[i], true);
    else for (i = 0; i < n; i++) dv.setUint16(p + i * 2, t[i], true);
    out.p += n * w;
  }
  function rawGet(inp, Ctor, n) {
    var w = Ctor.BYTES_PER_ELEMENT, u = inp.take(n * w), t = new Ctor(n), i, dv;
    if (w === 1) { t.set(u); return t; }
    dv = new DataView(u.buffer, u.byteOffset, u.length);
    if (Ctor === Float64Array) for (i = 0; i < n; i++) t[i] = dv.getFloat64(i * 8, true);
    else if (Ctor === Float32Array) for (i = 0; i < n; i++) t[i] = dv.getFloat32(i * 4, true);
    else if (w === 4) for (i = 0; i < n; i++) t[i] = dv.getUint32(i * 4, true);
    else for (i = 0; i < n; i++) t[i] = dv.getUint16(i * 2, true);
    return t;
  }

  // ================================================================ writer
  function Enc(opts) {
    this.ctl = new Out(); this.blobs = new Chunks(); this.nBlobs = 0; this.light = null;
    this.mode = opts && opts.mode === 'small' ? 'small' : 'fast';
    this.picker = opts && opts.mode === 'balanced' ? opts.picker !== false : this.mode === 'small' ? !(opts && opts.picker === false) : !!(opts && opts.picker);     // fast: off unless asked; balanced and small: on
    this.level = opts && opts.level;
    this.refs = !!(opts && opts.refs);
    this.fastRead = !!(opts && opts.fastRead);                         // opt-in (4.1.0): number columns in kind 10 pages (bigger, 2 to 3 times faster to read)
    this.chunkInts = !!(opts && opts.chunks);                          // opt-in: long whole-number columns are packed in pieces of 64 KB, so view() can open one piece at a time (same format, older readers read these files)
    this.front = !(opts && opts.front === false);                       // text columns that share long starts with the row before (sorted words, paths) may be stored as 'start length + new end'
    this.fsst = !!(opts && opts.fsst);                                  // opt-in: text columns may be stored as FSST codes (any one string readable alone); costs training time
    this.patterns = !(opts && opts.patterns === false);                 // text patterns on by default; off saves time on text-heavy data at the cost of size
    this.quick = !!(opts && opts.quickTries);                           // opt-in: the picker tries every way on the first block only (faster pack, up to about 1% bigger)
    this.auto = !(opts && opts.autoTries === false);                    // since 2.8.0, on by default: whole-number columns of up to 100,000 values try every way on their first block only (as quickTries); autoTries: false = the 2.7.0 bytes
    this.float32 = !!(opts && opts.float32);                       // opt-in and lossy: columns of fractions that need 8 bytes each are kept in 4
    this.seen = this.refs ? new Map() : null;
    this.keys = new Map(); this.depth = 0;
    this.report = opts && opts.report || null;
    this.path = '';
    this.mcOpts = { mode: this.mode }; if (this.level !== undefined) this.mcOpts.level = this.level;
    if (opts && opts.wasm === false) this.mcOpts.wasm = false;
    this.hints = opts && opts.hints && typeof opts.hints === 'object' ? opts.hints : null;         // what won for each column in earlier packs of the same kind of list (pager pages): later packs try those ways first
    this.blobBytes = 0;
    this.given = null;
    this.defer = opts && opts.defer || null;                          // packAsync: the picker runs later (on workers); the plain form is written now and its place in the streams is noted
  }
  Enc.prototype.lightOpts = function () { return this.light || (this.light = Object.assign({}, this.mcOpts, { lightTrial: true, trialMemo: {} })); };
  Enc.prototype.blob = function (t, name, pre, ck) {      // t: a typed array. Raw when tiny, else packed by the core when that is smaller (pre: that packed form, when the caller already made it)
    var o = this.blobs, raw = t.length * t.BYTES_PER_ELEMENT, packed, start = o.pos();
    if (raw < RAW_LIMIT) { o.u8(0); rawPut(o, t); }
    else {
      packed = pre || MC.pack(t, ck ? Object.assign({}, this.mcOpts, { chunk: ck }) : (++this.nBlobs > 16 ? this.lightOpts() : this.mcOpts));     // a wide table (more than 16 blobs in one pack): the transform trials look at half as much, which is faster
      if (packed.length < raw) { o.u8(1); o.varint(packed.length); o.bytes(packed); }
      else { o.u8(2); rawPut(o, t); }
    }
    if (this.report) this.report.push({ path: this.path, part: name || '', count: t.length, rawBytes: raw, bytes: o.pos() - start });
  };

  Enc.prototype.value = function (v) {
    var c = this.ctl, t = typeof v;
    if (t === 'number') { this.number(v); return; }
    if (t === 'string') {
      if (v.length < 24 && c.shortAscii(v, T_STR)) return;     // short plain ASCII (most labels): one loop, no well-formed check needed
      if (wellFormed(v)) { c.u8(T_STR); c.str(v); } else { c.u8(T_STR16); this.str16(v); } return;
    }
    if (t === 'boolean') { c.u8(v ? T_TRUE : T_FALSE); return; }
    if (t === 'undefined') { c.u8(T_UNDEF); return; }
    if (v === null) { c.u8(T_NULL); return; }
    if (t === 'bigint') { c.u8(T_BIGINT); c.str(v.toString()); return; }
    if (t === 'object') { this.object(v); return; }
    jfail('cannot pack a ' + t + (this.path ? ' at ' + this.path : ''));
  };
  Enc.prototype.number = function (v) {
    var c = this.ctl, b, q;
    if ((v | 0) === v && (v !== 0 || 1 / v > 0)) {          // a 32-bit whole number: tag and zigzag bytes straight into the stream
      c.need(7); b = c.b; q = c.p; b[q++] = T_INT; v = v >= 0 ? v * 2 : -v * 2 - 1;
      while (v > 127) { b[q++] = (v & 127) | 128; v >>>= 7; }
      b[q++] = v; c.p = q; return;
    }
    if (v === Math.floor(v) && v > -4503599627370496 && v < 4503599627370496 && !(v === 0 && 1 / v < 0)) { c.u8(T_INT); c.zigzag(v); }
    else { c.u8(T_F64); c.f64(v); }
  };
  Enc.prototype.str16 = function (s) {
    var n = s.length, u = new Uint16Array(n), i;
    for (i = 0; i < n; i++) u[i] = s.charCodeAt(i);
    this.ctl.varint(n); this.blob(u, 'text');
  };
  Enc.prototype.key = function (k) {                  // property names are numbered the first time they appear
    var id = this.keys.get(k), c = this.ctl;
    if (id !== undefined) { c.varint(id + 1); return; }
    this.keys.set(k, this.keys.size); c.varint(0);
    if (wellFormed(k)) { c.u8(0); c.str(k); } else { c.u8(1); this.str16(k); }
  };
  Enc.prototype.object = function (v) {
    var c = this.ctl, seen = this.seen, i, n, keys, k, proto;
    if (seen) { i = seen.get(v); if (i !== undefined) { c.u8(T_REF); c.varint(i); return; } seen.set(v, seen.size); }
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply (or it refers to itself: pass refs: true)');
    if (Array.isArray(v)) this.array(v);
    else if ((proto = Object.getPrototypeOf(v)) === OBJ_PROTO) this.plain(v, proto);    // a plain object is the common case: skip the Date/view/Map/Set/RegExp checks
    else if (v instanceof Date) { c.u8(T_DATE); c.f64(v.getTime()); }
    else if (ArrayBuffer.isView(v)) {
      var kind = -1, carrier;
      for (i = 0; i < TYPED_CTORS.length; i++) if (v instanceof TYPED_CTORS[i]) { kind = i; break; }
      if (kind < 0) jfail(v instanceof DataView ? 'cannot pack a DataView' : 'cannot pack 64-bit integer arrays yet');
      carrier = kind <= 2 ? new Uint8Array(v.buffer, v.byteOffset, v.length) : kind === 3 ? new Uint16Array(v.buffer, v.byteOffset, v.length) : kind === 5 ? new Uint32Array(v.buffer, v.byteOffset, v.length) : v;
      if (kind === 8 && this.picker && v.length >= ADAPT_MIN) {      // since 2.19.0 a Float64Array also goes through the number picker (it only reached columns of records before); kept only when smaller
        var ab2 = this.given ? this.given.ab : this.adaptBytes(carrier), pre2 = this.given ? this.given.pre : null;      // given: packAsync made both in slices before
        if (!this.given && !(ab2 && ab2.bytes.length < v.length * (ab2.v3 ? 6 : 4) && ab2.gain >= 1.3)) pre2 = MC.pack(carrier, this.mcOpts);      // since 3.0.0 a V3 column under 6 bytes a number skips it too      // since 2.19.2 the general compressor is skipped when the chooser already beat it on the first 8,192 numbers by 30% and packs the column under half
        if (ab2 && (pre2 === null || ab2.bytes.length < Math.min(pre2.length, v.length * 8))) {
          this.needsV5 = true; c.u8(T_TYPEDA); c.u8(ab2.z); c.varint(v.length); c.varint(ab2.bytes.length); this.blobs.bytes(ab2.bytes);
          if (this.report) this.report.push({ path: this.path, part: 'picker', count: v.length, rawBytes: v.length * 8, bytes: ab2.bytes.length });
        } else { c.u8(T_TYPED); c.u8(kind); c.varint(v.length); this.blob(carrier, 'typed', pre2); }
      } else { c.u8(T_TYPED); c.u8(kind); c.varint(v.length); this.blob(carrier, 'typed', this.given && this.given.pre); }
    } else if (v instanceof ArrayBuffer) { c.u8(T_ABUF); c.varint(v.byteLength); this.blob(new Uint8Array(v), 'bytes'); }
    else if (v instanceof Map) {
      n = v.size; c.u8(T_MAP); c.varint(n);
      var ks = new Array(n), vs = new Array(n); i = 0;
      v.forEach(function (val, key) { ks[i] = key; vs[i++] = val; });
      this.items(ks, n); this.items(vs, n);
    } else if (v instanceof Set) {
      n = v.size; c.u8(T_SET); c.varint(n);
      var xs = new Array(n); i = 0; v.forEach(function (val) { xs[i++] = val; });
      this.items(xs, n);
    } else if (v instanceof RegExp) { c.u8(T_REGEX); c.str(v.source); c.str(v.flags); }
    else this.plain(v, proto);
    this.depth--;
  };
  var OBJ_PROTO = Object.prototype;
  Enc.prototype.plain = function (v, proto) {
    var c = this.ctl, keys = Object.keys(v), n = keys.length, i, k;
    c.u8(proto === null ? T_OBJ0 : T_OBJ); c.varint(n);
    for (i = 0; i < n; i++) {
      k = keys[i]; this.key(k);
      if (this.report) this.path += '.' + k;
      this.value(v[k]);
      if (this.report) this.path = this.path.slice(0, this.path.length - k.length - 1);
    }
  };
  Enc.prototype.array = function (a) {
    var c = this.ctl, n = a.length, i;
    if (n >= MIN_COLUMN) { c.u8(T_COLS); c.varint(n); this.column(a, n); return; }
    c.u8(T_ARR); c.varint(n);
    for (i = 0; i < n; i++) this.value(a[i]);
  };
  Enc.prototype.items = function (a, n) {               // a list of n things with the count known to the reader
    var i;
    if (n >= MIN_COLUMN) { this.ctl.u8(1); this.column(a, n); }
    else { this.ctl.u8(0); for (i = 0; i < n; i++) this.value(a[i]); }
  };

  // ---- columns
  Enc.prototype.column = function (vals, n) {
    var t0 = this.report ? performance.now() : 0, path = this.path;
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    this.columnBody(vals, n);
    this.depth--;
    if (this.report) this.report.push({ path: path, part: 'column (time includes everything inside it)', count: n, ms: Math.round((performance.now() - t0) * 100) / 100 });
  };
  // one tight pass over a column that is probably all numbers; results go to SCAN (module-level so nothing is allocated)
  var SCAN = { min: 0, max: 0, allInt: true, f32: true, neg0: false, same: true };
  function scanNumbers(vals, n) {                              // in chunks: each chunk call finishes (and so warms its tail) before the loop gets hot
    var from, to, st = SCAN_ST;
    st.min = Infinity; st.max = -Infinity; st.same = true; st.nonInt = false; st.nonF32 = false; st.neg0 = false; st.first = vals[0];
    for (from = 0; from < n; from += 8192) {
      to = from + 8192 < n ? from + 8192 : n;
      if (!scanChunk(vals, from, to)) return false;
    }
    SCAN.min = st.min; SCAN.max = st.max; SCAN.allInt = !st.nonInt; SCAN.f32 = !st.nonF32; SCAN.neg0 = st.neg0; SCAN.same = st.same;
    return true;
  }
  var SCAN_ST = { min: 0, max: 0, same: true, nonInt: false, nonF32: false, neg0: false, first: 0 };
  function scanChunk(vals, from, to) {
    var i, x, st = SCAN_ST, min = st.min, max = st.max, first = st.first, same = st.same, nonInt = st.nonInt, nonF32 = st.nonF32, neg0 = st.neg0;
    for (i = from; i < to; i++) {
      x = vals[i];
      if (typeof x !== 'number') return false;
      if (x < min) min = x;
      if (x > max) max = x;
      if (x !== first) same = false;
      if ((x | 0) !== x) {
        if (!nonInt && (x !== Math.floor(x) || x - x !== 0)) nonInt = true;
        if (!nonF32 && x === x && Math.fround(x) !== x) nonF32 = true;
      } else if (x === 0) { if (1 / x < 0) neg0 = true; }
      else if (!nonF32 && (x > 16777216 || x < -16777216) && Math.fround(x) !== x) nonF32 = true;      // a whole number a 32-bit float cannot hold
    }
    st.min = min; st.max = max; st.same = same; st.nonInt = nonInt; st.nonF32 = nonF32; st.neg0 = neg0;
    return true;
  }
  function sameKind(vals, n, first) {                                 // -1 all text and not all the same, -2 all the same text, 0 something that is not text
    var i, x;
    for (i = 1; i < n; i++) { x = vals[i]; if (typeof x !== 'string') return 0; if (x !== first) break; }
    if (i === n) return -2;
    for (; i < n; i++) if (typeof vals[i] !== 'string') return 0;
    return -1;
  }
  function kindScan(vals, n, first) {                                 // the mixed-kind pass on its own, so number columns never share its type feedback
    var i, x, t, nNum = 0, nStr = 0, nBool = 0, nNull = 0, nUndef = 0, nArr = 0, nObj = 0, nOther = 0, allInt = true, f32 = true, neg0 = false, min = Infinity, max = -Infinity, same = true;
    for (i = 0; i < n; i++) {
      x = vals[i]; t = typeof x;
      if (t === 'number') {
        nNum++;
        if (x !== x) { allInt = false; }
        else {
          if (allInt && x !== Math.floor(x)) allInt = false;
          if (f32 && Math.fround(x) !== x) f32 = false;
          if (x < min) min = x; if (x > max) max = x;
          if (x === 0 && 1 / x < 0) neg0 = true;
        }
        if (x - x !== 0) allInt = false;                           // NaN or an infinity
        if (same && x !== first) same = false;
      } else if (t === 'string') { nStr++; if (same && x !== first) same = false; }
      else if (t === 'boolean') { nBool++; if (same && x !== first) same = false; }
      else if (x === null) { nNull++; if (same && x !== first) same = false; }
      else if (t === 'undefined') { nUndef++; if (same && x !== first) same = false; }
      else if (t === 'object') {
        same = false;
        if (Array.isArray(x)) nArr++;
        else if (Object.getPrototypeOf(x) === OP) nObj++;
        else nOther++;
      } else nOther++;
    }
    return { nNum: nNum, nStr: nStr, nBool: nBool, nNull: nNull, nUndef: nUndef, nArr: nArr, nObj: nObj, nOther: nOther, allInt: allInt, f32: f32, neg0: neg0, min: min, max: max, same: same };
  }
  Enc.prototype.columnBody = function (vals, n) {
    var c = this.ctl, i, x, t, nNum = 0, nStr = 0, nBool = 0, nNull = 0, nUndef = 0, nArr = 0, nObj = 0, nOther = 0;
    var allInt = true, f32 = true, neg0 = false, min = Infinity, max = -Infinity, same = true, first = vals[0];
    if (typeof first === 'number' && scanNumbers(vals, n)) {
      if (SCAN.same && n > 1 && !(first === 0 && SCAN.neg0)) { c.u8(CT_CONST); this.value(first); return; }
      if (this.defer && n >= ADAPT_MIN) { this.deferNumbers(vals, n, SCAN.allInt && !SCAN.neg0, SCAN.f32, SCAN.min, SCAN.max, SCAN.neg0); return; }
      this.numbers(vals, n, SCAN.allInt && !SCAN.neg0, SCAN.f32, SCAN.min, SCAN.max, SCAN.neg0); return;
    }
    if (this.refs && typeof first === 'object' && first !== null) {           // with shared objects kept: a column of references to objects already written, or of flat records written here
      if (this.seen.has(first)) { if (this.refColumn(vals, n)) return; }
      else if (Object.getPrototypeOf(first) === OP && this.refRecords(vals, n)) return;
    } else if (typeof first === 'object' && first !== null) {          // a column of arrays or plain objects with one layout: checked and split in a single pass
      if (Array.isArray(first)) { if ((first.length > 0 && first.length <= 8 && this.fusedTuples(vals, n, first.length)) || this.fusedArrays(vals, n)) return; }
      else if (Object.getPrototypeOf(first) === OP && this.fusedRecords(vals, n)) return;
    }
    if (typeof first === 'string' && n > 1) {                      // text columns (the usual case): one tight pass; anything else in it goes to the full kind pass
      i = sameKind(vals, n, first);
      if (i === -1) { this.strings(vals, n); return; }
      if (i === -2) { c.u8(CT_CONST); this.value(first); return; }
    }
    var K = kindScan(vals, n, first);
    nNum = K.nNum; nStr = K.nStr; nBool = K.nBool; nNull = K.nNull; nUndef = K.nUndef; nArr = K.nArr; nObj = K.nObj; nOther = K.nOther;
    allInt = K.allInt; f32 = K.f32; neg0 = K.neg0; min = K.min; max = K.max; same = K.same;
    var kinds = (nNum > 0) + (nStr > 0) + (nBool > 0) + (nArr > 0) + (nObj > 0), nonValue = nNull + nUndef;
    if (nOther > 0 || kinds > 1 || (this.refs && (nArr || nObj))) { this.any(vals, n); return; }
    if (kinds === 0) { if (same) { c.u8(CT_CONST); this.value(first); } else this.nullable(vals, n); return; }
    if (same && n > 1 && !(nNum && first === 0 && neg0)) { c.u8(CT_CONST); this.value(first); return; }
    if (nonValue > 0) { this.nullable(vals, n, nNull); return; }
    if (nNum) this.numbers(vals, n, allInt && !neg0, f32, min, max, neg0);
    else if (nStr) this.strings(vals, n);
    else if (nBool) this.bools(vals, n);
    else if (nArr) this.arrays(vals, n);
    else this.records(vals, n);
  };
  // Plain objects with many different key sets (optional fields): each object is its layout number (a byte, packed as a column) and then its values in order; the names are written once per layout.
  Enc.prototype.shapedRows = function (vals, n) {
    var c = this.ctl, ids = new Uint8Array(n), root = { m: Object.create(null), sh: undefined }, shapes = [], i, j, o, keys, k, nd, nx, nk, ns;
    for (i = 0; i < n; i++) {
      o = vals[i]; if (Object.getPrototypeOf(o) !== OBJ_PROTO) return false;
      keys = Object.keys(o); nk = keys.length; nd = root;
      for (j = 0; j < nk; j++) {                                  // one walk down a tree of names finds the layout: one lookup per name, no number written per value
        k = keys[j]; nx = nd.m[k]; if (nx === undefined) nx = nd.m[k] = { m: Object.create(null), sh: undefined };
        nd = nx;
      }
      if (nd.sh === undefined) { if (shapes.length >= 256) return false; nd.sh = { id: shapes.length, keys: keys }; shapes.push(nd.sh); }
      ids[i] = nd.sh.id;
    }
    ns = shapes.length;
    c.u8(CT_SHAPED); c.varint(ns);
    for (i = 0; i < ns; i++) {
      keys = shapes[i].keys; nk = keys.length; c.varint(nk);
      for (j = 0; j < nk; j++) { if (wellFormed(keys[j])) { c.u8(0); c.str(keys[j]); } else { c.u8(1); this.str16(keys[j]); } }
    }
    c.bytes(ids);
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    for (i = 0; i < n; i++) { o = vals[i]; keys = shapes[ids[i]].keys; for (j = 0; j < keys.length; j++) this.value(o[keys[j]]); }
    this.depth--;
    return true;
  };
  Enc.prototype.any = function (vals, n) {
    var i; this.ctl.u8(CT_ANY);
    for (i = 0; i < n; i++) this.value(vals[i]);
  };
  Enc.prototype.nullable = function (vals, n, nNull) {
    var kind = new Uint8Array(n), i, x, m = 0, compact, j = 0;
    for (i = 0; i < n; i++) { x = vals[i]; if (x === null) kind[i] = 1; else if (x === undefined) kind[i] = 2; else m++; }
    compact = new Array(m);
    for (i = 0; i < n; i++) if (kind[i] === 0) compact[j++] = vals[i];
    this.ctl.u8(CT_NULLABLE); this.ctl.varint(m);
    this.blob(kind, 'nulls');
    if (m > 0) this.column(compact, m);
  };
  function fillU8(t, vals, min, n) { for (var i = 0; i < n; i++) t[i] = vals[i] - min; }            // one loop per width: each sees one kind of array
  function fillU16(t, vals, min, n) { for (var i = 0; i < n; i++) t[i] = vals[i] - min; }
  function fillU32(t, vals, min, n) { for (var i = 0; i < n; i++) t[i] = vals[i] - min; }
  // CT_INT body: width, base, packed offsets. Caller checked max - min < 2^32. With a tag (CT_INT, or CT_DEC with its scale e) this writes the tag too, and
  // a column of 1024 or more is also tried with the number picker when it is on: the smaller one is kept.
  Enc.prototype.intData = function (vals, n, min, max, tag, e) {
    var range = max - min, w = range < 256 ? 1 : range < 65536 ? 2 : 4, i, t = w === 1 ? new Uint8Array(n) : w === 2 ? new Uint16Array(n) : new Uint32Array(n), pre = null, src, c = this.ctl;
    if (w === 1) fillU8(t, vals, min, n); else if (w === 2) fillU16(t, vals, min, n); else fillU32(t, vals, min, n);
    if (tag !== undefined) {
      if (this.picker && n >= ADAPT_MIN) {
        pre = MC.pack(t, this.mcOpts);
        if (vals instanceof Float64Array) src = vals;
        else { src = new Float64Array(n); for (i = 0; i < n; i++) src[i] = vals[i]; }
        if (this.altStore(src, n, tag === CT_DEC ? e : 0, Math.min(pre.length, n * t.BYTES_PER_ELEMENT))) return;
      }
      c.u8(tag); if (tag === CT_DEC) c.u8(e);
    }
    c.u8(w); c.zigzag(min); this.blob(t, 'ints', pre, this.chunkInts && (tag === CT_INT || tag === CT_DEC) && n >= CHUNK_MIN && !this.defer ? 65536 : 0);
    if (this.defer) this.deferEnd();
  };
  // A number column stored by the number picker: src is a Float64Array of n whole numbers (or doubles). Written only when smaller than plainLen. False writes nothing.
  Enc.prototype.altStore = function (src, n, e, plainLen) {
    var ab, c = this.ctl, t0 = this.report ? performance.now() : 0;
    if (this.defer) {                                                 // packAsync: note where the plain form goes (the caller writes it next); deferEnd() closes the note
      this.defer.cur = { src: this.defer.local ? src : new Float64Array(src), n: n, e: e, plainLen: plainLen, c0: c.p, b0: this.blobs.pos(), c1: -1, b1: -1, res: null };
      this.defer.jobs.push(this.defer.cur);
      return false;
    }
    ab = this.adaptBytes(src);
    if (this.report && ab) this.report.push({ path: this.path, part: 'picker (time to try)', count: n, ms: Math.round((performance.now() - t0) * 100) / 100 });
    if (!ab || ab.bytes.length >= plainLen) return false;
    this.needsV5 = true;
    c.u8(CT_ADAPT); c.u8(e); c.u8(ab.z); c.varint(ab.bytes.length); this.blobs.bytes(ab.bytes);
    if (this.report) this.report.push({ path: this.path, part: 'picker', count: n, rawBytes: n * 8, bytes: ab.bytes.length });
    return true;
  };
  Enc.prototype.deferNumbers = function (vals, n, allInt, f32, min, max, neg0) {   // packAsync: the whole number column is encoded elsewhere; only its place is kept
    var src, i, at = this.blobs.pos();
    if (vals instanceof Float64Array && vals.length === n) src = this.defer.local ? vals : vals.slice(); else { src = new Float64Array(n); for (i = 0; i < n; i++) src[i] = vals[i]; }
    this.defer.jobs.push({ kind: 1, src: src, n: n, a: [allInt, f32, min, max, neg0], c0: this.ctl.p, c1: this.ctl.p, b0: at, b1: at });
  };
  Enc.prototype.deferEnd = function () { var j = this.defer.cur; if (j) { j.c1 = this.ctl.p; j.b1 = this.blobs.pos(); this.defer.cur = null; } };
  // The codes of a text dictionary through the number picker: written only when smaller than the plain index column (a dictionary of names in a sorted or clustered order shrinks a lot).
  Enc.prototype.dictCodes = function (idx, n, m, dict) {
    var pre = MC.pack(idx, this.mcOpts), plain = Math.min(pre.length, n * idx.BYTES_PER_ELEMENT), ab, c = this.ctl;
    ab = this.adaptBytes(Float64Array.from(idx));
    if (!ab || ab.bytes.length >= plain) return false;
    this.needsV5 = true;
    c.u8(CT_STRDP); c.varint(m); this.rawStrings(dict, m); c.u8(ab.z); c.varint(ab.bytes.length); this.blobs.bytes(ab.bytes);
    if (this.report) this.report.push({ path: this.path, part: 'picker (dictionary codes)', count: n, rawBytes: n * idx.BYTES_PER_ELEMENT, bytes: ab.bytes.length });
    return true;
  };
  // The chooser's bytes for a Float64Array. In small mode the general compressor also gets a go at them, and at a version without the byte-coded ways (which it can still shrink).
  Enc.prototype.adaptBytes = function (src) {
    var a = PK, small = this.mode === 'small', best, z = 0, p, ne, probe, got, got0, plain, tryNe = true, i, gain = 0, seed = {};
    if (!small && a.v3For(null)) {                  // since 3.0.0: the V3 format packs every column at least as small as plain doubles, so no first try on 8,192 numbers; over 6 bytes a number counts as no gain (the caller then also tries the general compressor)
      try { best = a.pack(src, { wasm: this.mcOpts.wasm, fastRead: this.fastRead }); } catch (err) { return null; }
      return { bytes: best, z: 0, gain: best.length < src.length * 6 ? 99 : 0, v3: true };
    }
    try {
      if (src.length >= 32768) {                    // a long column is first tried on its first 8,192 numbers; if the chooser gains under 5% there, the rest is not tried
        probe = src.subarray(0, 8192); got = got0 = a.pack(probe, { sample: true, quick: this.quick, auto: this.auto, wasm: this.mcOpts.wasm, tplOut: seed });
        if (small) { p = MC.pack(got, this.mcOpts); if (p.length < got.length) got = p; }
        plain = MC.pack(probe, this.mcOpts); gain = plain.length / got.length;
        if (got.length > plain.length * 0.95) return null;
        if (small) {                                // the second pass (no entropy coding, then deflate) is only worth its time when it comes close on the same 8,192 numbers
          ne = a.pack(probe, { sample: true, quick: this.quick, auto: this.auto, noEntropy: true, wasm: this.mcOpts.wasm });
          if (ne.length === got0.length) { for (i = 0; i < ne.length && ne[i] === got0[i]; i++); tryNe = i < ne.length; }   // the very same bytes: the second pass would only repeat the first
          if (tryNe) { p = MC.pack(ne, this.mcOpts); tryNe = p.length < got.length * 1.02; }
        }
      }
      best = a.pack(src, { sample: true, quick: this.quick, auto: this.auto, wasm: this.mcOpts.wasm, tplIn: seed, hint: this.hints ? (this.hints[this.path] || (this.hints[this.path] = {})) : null });
      if (small) {
        p = MC.pack(best, this.mcOpts); if (p.length < best.length) { best = p; z = 1; }
        if (tryNe) { ne = a.pack(src, { sample: true, quick: this.quick, auto: this.auto, noEntropy: true }); p = MC.pack(ne, this.mcOpts); if (p.length < best.length) { best = p; z = 1; } }
      }
    } catch (err) { return null; }
    return { bytes: best, z: z, gain: gain };
  };
  // decimals scaled straight into the packed offsets (no Float64Array in between): the same test as scaleDecimals, one loop per width
  function scaleU8(t, vals, n, p, lo) { for (var i = 0, x, y; i < n; i++) { x = vals[i]; y = Math.round(x * p); if (y / p !== x) return false; t[i] = y - lo; } return true; }
  function scaleU16(t, vals, n, p, lo) { for (var i = 0, x, y; i < n; i++) { x = vals[i]; y = Math.round(x * p); if (y / p !== x) return false; t[i] = y - lo; } return true; }
  function scaleU32(t, vals, n, p, lo) { for (var i = 0, x, y; i < n; i++) { x = vals[i]; y = Math.round(x * p); if (y / p !== x) return false; t[i] = y - lo; } return true; }
  function scaleDecimals(vals, n, p) {                  // whole numbers = value * p, only when dividing by p gives every value back exactly
    var t = new Float64Array(n), i, x, y;
    for (i = 0; i < n; i++) { x = vals[i]; y = Math.round(x * p); if (y / p !== x) return null; t[i] = y; }
    return t;
  }
  Enc.prototype.numbers = function (vals, n, allInt, f32, min, max, neg0) {
    var c = this.ctl, i, e, p, x, y, ints, ok, t, lo, hi, pre = null;
    if (allInt && (min <= -4503599627370496 || max >= 4503599627370496)) allInt = false;        // whole numbers beyond 2^52 stay plain doubles
    if (allInt && max - min < 4294967296) { this.intData(vals, n, min, max, CT_INT); return; }
    if (!allInt && !neg0 && min === min && max - min < 1e15 && min > -1e15 && max < 1e15) {     // decimals such as 12.34 or 0.125: scaled to whole numbers
      ok = false;
      for (e = 1; e <= 10 && !ok; e++) {                                    // pick the smallest scale that is exact for a sample, then check all
        p = P10[e]; ok = true;
        for (i = 0; i < n && i < 48; i++) { x = vals[i]; y = Math.round(x * p); if (y / p !== x) { ok = false; break; } }
      }
      for (e--; ok && e <= 10; e++) {                                       // a later value may need more digits than the sample: try the next scales
        p = P10[e];
        if (f32 && (max - min) * p >= 65536) break;                         // would be stored as 32-bit floats anyway
        if (!(this.picker && n >= ADAPT_MIN)) {                // no picker: the offsets are written in the same pass as the exactness test
          lo = Math.round(min * p); hi = Math.round(max * p);
          if (!(hi < 4503599627370496 && lo > -4503599627370496 && hi - lo < 4294967296 && (hi - lo < 65536 || !f32))) break;   // a larger scale is only wider
          t = hi - lo < 256 ? new Uint8Array(n) : hi - lo < 65536 ? new Uint16Array(n) : new Uint32Array(n);
          if (t.BYTES_PER_ELEMENT === 1 ? scaleU8(t, vals, n, p, lo) : t.BYTES_PER_ELEMENT === 2 ? scaleU16(t, vals, n, p, lo) : scaleU32(t, vals, n, p, lo)) {
            c.u8(CT_DEC); c.u8(e); c.u8(t.BYTES_PER_ELEMENT); c.zigzag(lo);
            this.blob(t, 'ints', null, this.chunkInts && n >= CHUNK_MIN && !this.defer ? 65536 : 0);
            if (this.defer) this.deferEnd();
            return;
          }
          if (e >= 3) break;
          continue;
        }
        ints = scaleDecimals(vals, n, p);
        if (ints) {
          lo = Math.round(min * p); hi = Math.round(max * p);
          if (hi < 4503599627370496 && lo > -4503599627370496 && hi - lo < 4294967296 && (hi - lo < 65536 || !f32)) { this.intData(ints, n, lo, hi, CT_DEC, e); return; }
          break;
        }
        if (e >= 3) break;
      }
    }
    if (f32 || (this.float32 && !allInt && min > -3e38 && max < 3e38)) { t = new Float32Array(n); for (i = 0; i < n; i++) t[i] = vals[i]; c.u8(CT_F32); this.blob(t, 'f32'); return; }
    if (vals instanceof Float64Array) t = vals;
    else { t = new Float64Array(n); for (i = 0; i < n; i++) t[i] = vals[i]; }
    if (this.picker && n >= ADAPT_MIN) {
      pre = MC.pack(t, this.mcOpts);
      if (this.altStore(t, n, 0, Math.min(pre.length, n * 8))) return;
    }
    c.u8(CT_F64); this.blob(t, 'f64', pre);
    if (this.defer) this.deferEnd();
  };
  Enc.prototype.bools = function (vals, n) {
    var bits = new Uint8Array((n + 7) >> 3), i;
    for (i = 0; i < n; i++) if (vals[i]) bits[i >> 3] |= 1 << (i & 7);
    this.ctl.u8(CT_BOOL); this.blob(bits, 'bits');
  };
  Enc.prototype.strings = function (vals, n) {
    var c = this.ctl, i, s, seen, dict, idx, id, m, sample = n < 256 ? n : 256, d0 = new Set(), pre;
    for (i = 0; i < sample; i++) d0.add(vals[i]);
    if (d0.size * 2 <= sample || n <= 64) {
      dict = []; idx = new Uint16Array(n);
      i = BUCKETS ? bucketScan(vals, n, idx, dict) : 0;
      seen = new Map(); for (id = 0; id < dict.length; id++) seen.set(dict[id], id);
      for (; i < n; i++) {
        s = vals[i];
        id = seen.get(s);                                                  // (a 'same as the last one' shortcut and a compare loop for few values were measured: no gain in V8, 0.8 to 1.6 ms slower to pack in WebKit)
        if (id === undefined) {
          id = dict.length;
          if (id >= 65536 || (id > 4096 && id * 2 > i + 1)) { seen = null; break; }
          seen.set(s, id); dict.push(s);
        }
        idx[i] = id;
      }
      if (seen) {
        m = dict.length; if (m <= 256) idx = new Uint8Array(idx);
        if (this.picker && n >= ADAPT_MIN && m >= 2 && this.dictCodes(idx, n, m, dict)) return;
        c.u8(CT_STRD); c.varint(m); this.rawStrings(dict, m); this.blob(idx, 'dict-index'); return;
      }
    }
    if (n >= 32 && this.patterns && this.timesFixed(vals, n)) return;
    if (n >= 32 && this.patterns && this.onePattern(vals, n)) return;
    if (n >= 32 && this.patterns && this.mode === 'small' && this.hexColumn(vals, n)) return;
    pre = joinText(vals, n);
    if (n >= 32 && this.patterns && pre && pre.ascii && this.template(vals, n, pre)) return;
    if (this.front && pre && pre.bytes && n >= 64 && this.frontColumn(vals, n, pre)) return;
    if (this.fsst && pre && this.fsstColumn(vals, n, pre)) return;
    c.u8(CT_STRR); this.rawStrings(vals, n, pre);
  };
  // the lengths and the joined UTF-8 text of a list of strings (kept for the writer so it is made once); null when it is too long for one piece
  // all-ASCII text written straight to bytes with no joined string and no TextEncoder pass (as lfc-pack B51); null at the first char above 127
  var JT_ASCII = typeof globalThis !== 'undefined' && globalThis.__MC_JT_ASCII !== undefined ? !!globalThis.__MC_JT_ASCII : typeof navigator !== 'undefined' && /AppleWebKit\//.test(navigator.userAgent || '') && !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent || '');   // WebKit only: Chromium 156 measured 1.03-1.07x slower, and Firefox's TextEncoder is fast
  function asciiText(vals, n) {
    var lens = new Uint32Array(n), total = 0, i, k, x, l, c, p = 0, u;
    for (i = 0; i < n; i++) { l = vals[i].length; lens[i] = l; total += l; }
    if (total > 67108864) return null;
    u = new Uint8Array(total);
    for (i = 0; i < n; i++) { x = vals[i]; l = x.length; for (k = 0; k < l; k++) { c = x.charCodeAt(k); if (c > 127) return null; u[p++] = c; } }
    return { lens: lens, joined: null, bytes: u, ascii: true };
  }
  // A text dictionary of up to 256 values found through 4,096 buckets keyed by the length and the first and last char, then a compare:
  // 2 to 4 times faster than a Map (no hashing of every string, which costs most for separate strings from JSON.parse). The ids are in first-seen order, as with the Map.
  var BUCKETS = true, BK = null, BKN = null;
  function bucketScan(vals, n, idx, dict) {                     // fills idx from 0 up to the returned row (n when done; earlier when the 257th value turns up)
    var bk = BK || (BK = new Int32Array(4096)), nx = BKN || (BKN = new Int32Array(256)), i, x, l, h, id, m = 0;
    bk.fill(-1);
    for (i = 0; i < n; i++) {
      x = vals[i]; l = x.length;
      h = l ? ((l << 5) ^ x.charCodeAt(0) ^ (x.charCodeAt(l - 1) << 3)) & 4095 : 0;
      id = bk[h];
      while (id >= 0 && dict[id] !== x) id = nx[id];
      if (id < 0) { if (m >= 256) return i; id = m++; dict.push(x); nx[id] = bk[h]; bk[h] = id; }
      idx[i] = id;
    }
    return n;
  }
  function joinText(vals, n) {
    if (JT_ASCII) { var a = asciiText(vals, n); if (a) return a; }
    var lens = new Uint32Array(n), total = 0, i, l, joined, bytes;
    for (i = 0; i < n; i++) { l = vals[i].length; lens[i] = l; total += l; }
    if (total > 67108864) return null;
    joined = vals.join('');
    if (!wellFormed(joined)) return { lens: lens, joined: joined, bytes: null, ascii: false };
    bytes = utf8(joined);
    return { lens: lens, joined: joined, bytes: bytes, ascii: bytes.length === total };
  }
  // Strings that follow a pattern ('user' + number + '@example.org', '2025-03-05T04:15:00Z', 'Item 7 flow'): the text between the numbers is kept
  // once, each number goes into a column of its own. Up to 32 patterns with the same count of numbers. Returns false (and writes nothing) when the strings do not fit.
  function tplOf(s) {                                                     // the pieces of text between maximal runs of 1 to 15 digits; null when a run is longer
    var lits = [], n = s.length, i = 0, start = 0, c, e;
    while (i < n) {
      c = s.charCodeAt(i);
      if (c >= 48 && c <= 57) {
        e = i + 1; while (e < n && (c = s.charCodeAt(e)) >= 48 && c <= 57) e++;
        if (e - i > 15) return null;
        lits.push(s.substring(start, i)); start = i = e;
      } else i++;
    }
    lits.push(s.substring(start, n));
    return lits;
  }
  // ---- the pattern scan: JavaScript below, and the same loop in WebAssembly (wasm/jso-kernels.c) when the page allows it
  var TRIE_NODES = 1024, KERNELS_B64 = /*KW:BEGIN*/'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/wFxIQxBfyEHAkACQAJAIApBf0oNAEEQIQogAUEQSQ0DIAYgACgABCIINgIEIAYgACgACCIONgIIIAYgACgADCINNgIMIAAvAAAgAC0AAkEQdHIgDEEYdEGAgID4B3FyIQtBACEMIAJBBEkNAiABQX9qIQNBECEKQQAhDANAIAQgDCIQaiIMIAtB/x9xIhFB6N+IgABqLQAAIhI6AAACQAJAIBJBAnRB4NOIgABqKAIAIAtBDHZsIBFqIBJBAXRB4NuIgABqLwEAayILQYCAgARJIhINACAKIBJqIRJBACERDAELIAogEmohEkEAIREgC0EIdCAAIAogAyAKIAFJG2otAAByIgtB////A0sNACALQQh0IAAgEiADIBIgAUkbai0AAHIhC0EBIRELIAxBAWogCEH/H3EiE0Ho34iAAGotAAAiCjoAACASIBFqIRICQAJAIApBAnRB4NOIgABqKAIAIAhBDHZsIBNqIApBAXRB4NuIgABqLwEAayIIQYCAgARJIgoNACASIApqIRFBACETDAELIBIgCmohEUEAIRMgCEEIdCAAIBIgAyASIAFJG2otAAByIghB////A0sNACAIQQh0IAAgESADIBEgAUkbai0AAHIhCEEBIRMLIAxBAmogDkH/H3EiFEHo34iAAGotAAAiCjoAACARIBNqIRICQAJAIApBAnRB4NOIgABqKAIAIA5BDHZsIBRqIApBAXRB4NuIgABqLwEAayIOQYCAgARJIgoNACASIApqIRFBACETDAELIBIgCmohEUEAIRMgDkEIdCAAIBIgAyASIAFJG2otAAByIg5B////A0sNACAOQQh0IAAgESADIBEgAUkbai0AAHIhDkEBIRMLIAxBA2ogDUH/H3EiEkHo34iAAGotAAAiCjoAACARIBNqIQwCQAJAIApBAnRB4NOIgABqKAIAIA1BDHZsIBJqIApBAXRB4NuIgABqLwEAayINQYCAgARJIgoNACAMIApqIQpBACESDAELIAwgCmohCkEAIRIgDUEIdCAAIAwgAyAMIAFJG2otAAByIg1B////A0sNACANQQh0IAAgCiADIAogAUkbai0AAHIhDUEBIRILIBBBBGohDCAKIBJqIQogEEEIaiACSw0CDAALCwJAIAINAEEADwsgDEEYdCAALQAAciAALQABQQh0ciAALQACQRB0ciEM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'/*KW:END*/, KW = null, KW_STATE = 0;
  function b64bytes(t) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(t);
    var bin = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('binary'), u = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function kwTrim() { if (KW_STATE === 1 && KW && KW.mem.buffer.byteLength > 4194304) { KW = null; KW_STATE = 0; } }
  function kwGet() {                                // the helper's instance, made on first use; null when WebAssembly is missing or the page refuses it
    var inst;
    if (KW_STATE) return KW;
    KW_STATE = 2;
    try {
      if (typeof WebAssembly !== 'object' || !KERNELS_B64) return null;
      inst = new WebAssembly.Instance(KW_MOD || new WebAssembly.Module(b64bytes(KERNELS_B64)), {});
      KW = { x: inst.exports, mem: inst.exports.memory, base: (inst.exports.__heap_base.value + 15) & ~15 }; KW_STATE = 1;
    } catch (e) { KW = null; }
    return KW;
  }
  // Compiling starts when this file loads, in the background, so the first pack or unpack that wants the helper finds it ready (compiling it on the spot costs about 1 to 4 ms on the page's own
  // thread). Not started when a <meta> policy would refuse it (no error is logged for a page that forbids WebAssembly). If it is not ready yet when needed, it is compiled on the spot as before.
  var KW_MOD = null;
  (function () {
    try { if (typeof WebAssembly === 'object' && typeof WebAssembly.compile === 'function' && KERNELS_B64 && !wasmForbidden()) WebAssembly.compile(b64bytes(KERNELS_B64)).then(function (m) { KW_MOD = m; }, function () {}); } catch (e) { /* no helper: the plain code runs */ }
  })();
  function kwRoom(bytes) {                          // makes sure the helper's memory holds `bytes` after its base; false if it cannot (or it would be too big to keep)
    var need = KW.base + bytes, have = KW.mem.buffer.byteLength;
    if (need > 134217728) return false;
    if (need > have) { try { KW.mem.grow(Math.ceil((need - have) / 65536)); } catch (e) { return false; } if (need > 4194304) idleSoon(); }
    return true;
  }
  // The known patterns form a tree over the bytes of their text, with one branch (256) for "a run of digits"; a row is read by walking the tree once,
  // which gives the pattern and the numbers together. Node 0 is the root; next[node * 257 + byte] is the next node (0 = none), term[node] the pattern at its end.
  function Trie(next, term) { this.next = next; this.term = term; this.n = 1; next.fill(0, 0, 257); term[0] = -1; }
  Trie.prototype.child = function (node, edge) {
    var x = this.next[node * 257 + edge];
    if (x !== 0) return x;
    if (this.n >= TRIE_NODES) return -1;
    x = this.n++; this.next.fill(0, x * 257, x * 257 + 257); this.term[x] = -1; this.next[node * 257 + edge] = x; return x;
  };
  Trie.prototype.add = function (lits, id) {          // false when the tree is full
    var node = 0, j, k, L, R = lits.length - 1;
    for (j = 0; j <= R; j++) {
      L = lits[j];
      for (k = 0; k < L.length; k++) { node = this.child(node, L.charCodeAt(k)); if (node < 0) return false; }
      if (j < R) { node = this.child(node, 256); if (node < 0) return false; }
    }
    this.term[node] = id; return true;
  };
  function scanJS(b, lens, start, n, p, next, term, slots, R, tid, minL, maxL, lead, out) {      // same contract as tpl_scan in jso-kernels.c
    var i, end, node, q, k, ch, e, v, len, t;
    for (i = start; i < n; i++) {
      end = p + lens[i]; node = 0; q = p; k = 0;
      while (q < end) {
        ch = b[q];
        if (ch >= 48 && ch <= 57) {
          e = q; v = 0;
          do { v = v * 10 + (ch - 48); e++; } while (e < end && (ch = b[e]) >= 48 && ch <= 57);
          len = e - q;
          if (len > 15 || k >= R) { out[0] = i; out[1] = p; return i; }
          node = next[node * 257 + 256];
          if (node === 0) { out[0] = i; out[1] = p; return i; }
          slots[k * n + i] = v;
          if (len < minL[k]) minL[k] = len; if (len > maxL[k]) maxL[k] = len;
          if (len > 1 && b[q] === 48) lead[k] = 1;
          k++; q = e;
        } else { node = next[node * 257 + ch]; if (node === 0) { out[0] = i; out[1] = p; return i; } q++; }
      }
      t = term[node];
      if (t < 0) { out[0] = i; out[1] = p; return i; }
      tid[i] = t; p = end;
    }
    out[0] = n; out[1] = p; return n;
  }
  // Dates and times written as text ('2025-03-05T04:15:00Z'): the 3 to 7 numbers of the date and time can become one number (days, minutes, seconds or milliseconds
  // since 1970-01-01), which changes slowly in sorted data and so packs much smaller than separate month, day, hour columns. Only when every row is a real date.
  var TS_WIDTH = [4, 2, 2, 2, 2, 2, 3], TS_SEP = ['-', '-', 'T', ':', ':', '.'];
  function tsGroup(lits, R, minL, maxL) {                 // how many leading numbers form a date-time (0, 3, 5, 6 or 7), judged from the text between them and their fixed widths
    var g, j, ok;
    for (g = 7; g >= 3; g--) {
      if (g === 4 || g > R) continue;
      ok = true;
      for (j = 0; j < g && ok; j++) if (minL[j] !== TS_WIDTH[j] || maxL[j] !== TS_WIDTH[j]) ok = false;
      for (j = 1; j < g && ok; j++) if (lits[j] !== (j === 3 && lits[3] === ' ' ? ' ' : TS_SEP[j - 1])) ok = false;
      if (ok) return g;
    }
    return 0;
  }
  function daysFromCivil(y, m, d) {
    var era, yoe, doy;
    if (m <= 2) y--;
    era = Math.floor(y / 400); yoe = y - era * 400;
    doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
  }
  var DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  // the numbers of the date-time in slotsAll (slot j of row i at j * n + i) as one column, or null when a row is not a real date and time or when one number would cost more than the
  // separate ones (made-up dates that cycle through months, days and hours pack to almost nothing as separate columns): each is priced at the bytes of its range or of its
  // biggest step from the row before, whichever is smaller.
  function widthOf(x) { return x === 0 ? 0 : x < 256 ? 1 : x < 65536 ? 2 : x < 4294967296 ? 4 : 8; }
  function tsPackW(g, n, oSlots, oOut, oSt) {                // tsPack in the helper: same checks, same sampled ranges and steps, same price
    var st, j, cost = 0, own, out;
    if (!KW.x.ts_pack(oSlots, n, g, oOut, oSt)) return null;
    st = new Float64Array(KW.mem.buffer, oSt, 3 * g + 3);
    for (j = 0; j < g; j++) cost += st[g + j] === st[j] ? 0 : Math.min(widthOf(st[g + j] - st[j]), widthOf(st[2 * g + j] * 2));
    own = st[3 * g + 1] === st[3 * g] ? 0 : Math.min(widthOf(st[3 * g + 1] - st[3 * g]), widthOf(st[3 * g + 2] * 2));
    if (own > cost) return null;
    out = new Float64Array(n); out.set(new Float64Array(KW.mem.buffer, oOut, n));
    return out;
  }
  function tsPack(g, f, n) {
    var out = new Float64Array(n), i, j, y, mo, d, h = 0, mi = 0, sec = 0, days, v, x, mn = [], mx = [], dm = [], cost = 0, own, tmin = Infinity, tmax = -Infinity, tdm = 0, mask = 0;
    while ((n >> (mask + 1)) > 1024) mask++;
    mask = (1 << mask) - 1;
    for (j = 0; j < g; j++) { mn.push(Infinity); mx.push(-Infinity); dm.push(0); }
    for (i = 0; i < n; i++) {
      y = f[i]; mo = f[n + i]; d = f[2 * n + i];
      if (mo < 1 || mo > 12 || d < 1 || d > (mo === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : DIM[mo - 1])) return null;
      days = daysFromCivil(y, mo, d);
      if (g === 3) v = days;
      else {
        h = f[3 * n + i]; mi = f[4 * n + i];
        if (h > 23 || mi > 59) return null;
        if (g === 5) v = days * 1440 + h * 60 + mi;
        else {
          sec = f[5 * n + i];
          if (sec > 59) return null;
          v = days * 86400 + h * 3600 + mi * 60 + sec;
          if (g === 7) v = v * 1000 + f[6 * n + i];
        }
      }
      out[i] = v;
      if ((i & mask) !== 0) continue;                        // the price is judged from about 1000 rows spread over the column
      if (v < tmin) tmin = v; if (v > tmax) tmax = v;
      if (i > 0) { x = v - out[i - 1]; if (x < 0) x = -x; if (x > tdm) tdm = x; }
      for (j = 0; j < g; j++) {
        x = f[j * n + i]; if (x < mn[j]) mn[j] = x; if (x > mx[j]) mx[j] = x;
        if (i > 0) { x -= f[j * n + i - 1]; if (x < 0) x = -x; if (x > dm[j]) dm[j] = x; }
      }
    }
    for (j = 0; j < g; j++) cost += mx[j] === mn[j] ? 0 : Math.min(widthOf(mx[j] - mn[j]), widthOf(dm[j] * 2));
    own = tmax === tmin ? 0 : Math.min(widthOf(tmax - tmin), widthOf(tdm * 2));
    return own <= cost ? out : null;
  }
  // back to the separate numbers, one Int32Array per slot; the calendar part is worked out once per distinct day (sorted data repeats days)
  function tsUnpack(g, ts, n) {
    var cY = new Int32Array(n), cM = new Int32Array(n), cD = new Int32Array(n), cH = g >= 5 ? new Int32Array(n) : null, cI = g >= 5 ? new Int32Array(n) : null, cS = g >= 6 ? new Int32Array(n) : null, cF = g === 7 ? new Int32Array(n) : null;
    var per = g === 3 ? 1 : g === 5 ? 1440 : g === 6 ? 86400 : 86400000, i, v, days, rest, last = -1e18, y = 0, m = 0, d = 0, z, era, doe, yoe, doy, mp, ms, ra = ts.mode === 3 ? null : ts.a, cv = ts.mode === 3 ? ts.d : 0;
    for (i = 0; i < n; i++) {
      v = ra ? ra[i] : cv;
      days = Math.floor(v / per); rest = (v - days * per) | 0;
      if (days !== last) {
        last = days; z = days + 719468; era = Math.floor(z / 146097); doe = (z - era * 146097) | 0;
        yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
        doy = doe - (365 * yoe + (yoe >> 2) - ((yoe / 100) | 0)); mp = ((5 * doy + 2) / 153) | 0;
        d = doy - (((153 * mp + 2) / 5) | 0) + 1; m = mp < 10 ? mp + 3 : mp - 9; y = yoe + era * 400 + (m <= 2 ? 1 : 0);
      }
      cY[i] = y; cM[i] = m; cD[i] = d;
      if (g === 3) continue;
      if (g === 7) { ms = rest % 1000; rest = (rest - ms) / 1000 | 0; cF[i] = ms; }
      if (g === 5) { cH[i] = (rest / 60) | 0; cI[i] = rest % 60; continue; }
      cH[i] = (rest / 3600) | 0; cI[i] = ((rest % 3600) / 60) | 0; cS[i] = rest % 60;
    }
    return g === 3 ? [cY, cM, cD] : g === 5 ? [cY, cM, cD, cH, cI] : g === 6 ? [cY, cM, cD, cH, cI, cS] : [cY, cM, cD, cH, cI, cS, cF];
  }
  var TRIE_JS = null;
  // Fixed-width ISO date-times ('2025-03-05T04:15:00Z', 20 characters, or '2025-03-05T04:15:00.123Z', 24) are read straight from the strings, digit by digit at fixed positions, into the
  // seconds (or milliseconds) column: no joined text, no byte copy and no pattern scan. The checks, the price and the bytes are those of the pattern path (tsPack); a column that
  // has any other kind of row, an impossible date, or that would cost more as one number returns null and goes the pattern way unchanged. The fixed-position read is the idea behind
  // the date fast paths in other JSON/CBOR/MessagePack parsers; the layout of the result is this module's own.
  function tsFixed(vals, n, g) {
    var L = g === 6 ? 20 : 24, out = takeF64b(n), mask = 0, i, s, y, mo, d, h, mi, sec, ms = 0, a, b, c, e, days, dk, lk = -1, ld = 0, yy, era, yoe, doy, v, x, j,
        mn = [], mx = [], dm = [], pv = [0, 0, 0, 0, 0, 0, 0], cu = [0, 0, 0, 0, 0, 0, 0], tmin = Infinity, tmax = -Infinity, tdm = 0, cost = 0, own;
    while ((n >> (mask + 1)) > 1024) mask++;
    mask = (1 << mask) - 1;
    for (j = 0; j < g; j++) { mn.push(Infinity); mx.push(-Infinity); dm.push(0); }
    for (i = 0; i < n; i++) {
      s = vals[i];
      if (s.length !== L) return null;
      a = s.charCodeAt(0) - 48; b = s.charCodeAt(1) - 48; c = s.charCodeAt(2) - 48; e = s.charCodeAt(3) - 48;
      if ((a | b | c | e | (9 - a) | (9 - b) | (9 - c) | (9 - e)) < 0) return null;       // each 0-9: x and 9 - x both not negative
      y = ((a * 10 + b) * 10 + c) * 10 + e;
      if (s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45 || s.charCodeAt(10) !== 84 || s.charCodeAt(13) !== 58 || s.charCodeAt(16) !== 58) return null;
      a = s.charCodeAt(5) - 48; b = s.charCodeAt(6) - 48; c = s.charCodeAt(8) - 48; e = s.charCodeAt(9) - 48;
      if ((a | b | c | e | (9 - a) | (9 - b) | (9 - c) | (9 - e)) < 0) return null; mo = a * 10 + b; d = c * 10 + e;
      a = s.charCodeAt(11) - 48; b = s.charCodeAt(12) - 48; c = s.charCodeAt(14) - 48; e = s.charCodeAt(15) - 48;
      if ((a | b | c | e | (9 - a) | (9 - b) | (9 - c) | (9 - e)) < 0) return null; h = a * 10 + b; mi = c * 10 + e;
      a = s.charCodeAt(17) - 48; b = s.charCodeAt(18) - 48; if ((a | b | (9 - a) | (9 - b)) < 0) return null; sec = a * 10 + b;
      if (g === 6) { if (s.charCodeAt(19) !== 90) return null; }
      else {
        if (s.charCodeAt(19) !== 46 || s.charCodeAt(23) !== 90) return null;
        a = s.charCodeAt(20) - 48; b = s.charCodeAt(21) - 48; c = s.charCodeAt(22) - 48;
        if ((a >>> 0) > 9 || (b >>> 0) > 9 || (c >>> 0) > 9) return null; ms = (a * 10 + b) * 10 + c;
      }
      if (h > 23 || mi > 59 || sec > 59) return null;
      dk = y * 10000 + mo * 100 + d;
      if (dk !== lk) {                                           // a new day: checked and turned into days once (sorted or nearby times repeat the day for many rows)
        if (mo < 1 || mo > 12 || d < 1 || d > (mo === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : DIM[mo - 1])) return null;
        yy = mo <= 2 ? y - 1 : y;
        era = yy >= 0 ? (yy / 400) | 0 : -(((399 - yy) / 400) | 0); yoe = yy - era * 400;
        doy = (((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) | 0) + d - 1;
        ld = era * 146097 + yoe * 365 + ((yoe / 4) | 0) - ((yoe / 100) | 0) + doy - 719468; lk = dk;
      }
      days = ld;
      v = days * 86400 + h * 3600 + mi * 60 + sec;
      if (g === 7) v = v * 1000 + ms;
      out[i] = v;
      if ((i & mask) !== 0) { if (((i + 1) & mask) === 0) { pv[0] = y; pv[1] = mo; pv[2] = d; pv[3] = h; pv[4] = mi; pv[5] = sec; pv[6] = ms; } continue; }     // keep the row before a sampled row, whose steps are priced
      if (v < tmin) tmin = v; if (v > tmax) tmax = v;
      if (i > 0) { x = v - out[i - 1]; if (x < 0) x = -x; if (x > tdm) tdm = x; }
      cu[0] = y; cu[1] = mo; cu[2] = d; cu[3] = h; cu[4] = mi; cu[5] = sec; cu[6] = ms;
      for (j = 0; j < g; j++) {
        x = cu[j]; if (x < mn[j]) mn[j] = x; if (x > mx[j]) mx[j] = x;
        if (i > 0) { x -= pv[j]; if (x < 0) x = -x; if (x > dm[j]) dm[j] = x; }
      }
      if (((i + 1) & mask) === 0) { pv[0] = y; pv[1] = mo; pv[2] = d; pv[3] = h; pv[4] = mi; pv[5] = sec; pv[6] = ms; }   // a sampled row that is also the row before the next sampled row (every row when mask is 0)
    }
    for (j = 0; j < g; j++) cost += mx[j] === mn[j] ? 0 : Math.min(widthOf(mx[j] - mn[j]), widthOf(dm[j] * 2));
    own = tmax === tmin ? 0 : Math.min(widthOf(tmax - tmin), widthOf(tdm * 2));
    return own <= cost ? out : 0;                              // 0: every row is a real date-time but one number would cost more than separate ones
  }

  // One ISO date-time of 20 or 24 characters checked as tsFixed checks it: its 6 or 7 numbers go to p, the result is its one number (NaN when it is not one).
  function tsParse1(s, g, p) {
    var L = g === 6 ? 20 : 24, a, b, c, e, y, mo, d, h, mi, sec, ms = 0, yy, era, yoe, doy, days, v;
    if (s.length !== L) return NaN;
    a = s.charCodeAt(0) - 48; b = s.charCodeAt(1) - 48; c = s.charCodeAt(2) - 48; e = s.charCodeAt(3) - 48;
    if ((a >>> 0) > 9 || (b >>> 0) > 9 || (c >>> 0) > 9 || (e >>> 0) > 9) return NaN;
    y = ((a * 10 + b) * 10 + c) * 10 + e;
    if (s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45 || s.charCodeAt(10) !== 84 || s.charCodeAt(13) !== 58 || s.charCodeAt(16) !== 58) return NaN;
    a = s.charCodeAt(5) - 48; b = s.charCodeAt(6) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return NaN; mo = a * 10 + b;
    a = s.charCodeAt(8) - 48; b = s.charCodeAt(9) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return NaN; d = a * 10 + b;
    a = s.charCodeAt(11) - 48; b = s.charCodeAt(12) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return NaN; h = a * 10 + b;
    a = s.charCodeAt(14) - 48; b = s.charCodeAt(15) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return NaN; mi = a * 10 + b;
    a = s.charCodeAt(17) - 48; b = s.charCodeAt(18) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return NaN; sec = a * 10 + b;
    if (g === 6) { if (s.charCodeAt(19) !== 90) return NaN; }
    else {
      if (s.charCodeAt(19) !== 46 || s.charCodeAt(23) !== 90) return NaN;
      a = s.charCodeAt(20) - 48; b = s.charCodeAt(21) - 48; c = s.charCodeAt(22) - 48;
      if ((a >>> 0) > 9 || (b >>> 0) > 9 || (c >>> 0) > 9) return NaN; ms = (a * 10 + b) * 10 + c;
    }
    if (mo < 1 || mo > 12 || d < 1 || d > (mo === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : DIM[mo - 1]) || h > 23 || mi > 59 || sec > 59) return NaN;
    yy = mo <= 2 ? y - 1 : y;
    era = yy >= 0 ? (yy / 400) | 0 : -(((399 - yy) / 400) | 0); yoe = yy - era * 400;
    doy = (((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) | 0) + d - 1;
    days = era * 146097 + yoe * 365 + ((yoe / 4) | 0) - ((yoe / 100) | 0) + doy - 719468;
    v = days * 86400 + h * 3600 + mi * 60 + sec;
    if (g === 7) v = v * 1000 + ms;
    p[0] = y; p[1] = mo; p[2] = d; p[3] = h; p[4] = mi; p[5] = sec; p[6] = ms;
    return v;
  }
  // tsFixed's choice (one number, or separate numbers) made from the rows it prices, without reading the rest: 1 one number, 0 separate numbers, -1 a priced row is not a date-time.
  // Only for n > 2048, where tsFixed prices a sample.
  function tsChoose(vals, n, g) {
    var mask = 0, i, j, x, v, vp, mn = [], mx = [], dm = [], pv = [0, 0, 0, 0, 0, 0, 0], cu = [0, 0, 0, 0, 0, 0, 0], tmin = Infinity, tmax = -Infinity, tdm = 0, cost = 0, own;
    while ((n >> (mask + 1)) > 1024) mask++;
    mask = (1 << mask) - 1;
    for (j = 0; j < g; j++) { mn.push(Infinity); mx.push(-Infinity); dm.push(0); }
    for (i = 0; i < n; i += mask + 1) {
      if (i > 0) { vp = tsParse1(vals[i - 1], g, pv); if (vp !== vp) return -1; }
      v = tsParse1(vals[i], g, cu); if (v !== v) return -1;
      if (v < tmin) tmin = v; if (v > tmax) tmax = v;
      if (i > 0) { x = v - vp; if (x < 0) x = -x; if (x > tdm) tdm = x; }
      for (j = 0; j < g; j++) {
        x = cu[j]; if (x < mn[j]) mn[j] = x; if (x > mx[j]) mx[j] = x;
        if (i > 0) { x -= pv[j]; if (x < 0) x = -x; if (x > dm[j]) dm[j] = x; }
      }
    }
    for (j = 0; j < g; j++) cost += mx[j] === mn[j] ? 0 : Math.min(widthOf(mx[j] - mn[j]), widthOf(dm[j] * 2));
    own = tmax === tmin ? 0 : Math.min(widthOf(tmax - tmin), widthOf(tdm * 2));
    return own <= cost ? 1 : 0;
  }
  // tsSlots for rows not yet checked: every row checked as tsFixed checks it (null when one is not a date-time), each number read once
  function tsSlotsChecked(vals, n, g, lead) {
    var L = g === 6 ? 20 : 24, f = new Float64Array(n * g), i, s, a, b, c, e, y, mo, d, h, mi, sec, ms, l0 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0, l6 = 0;
    for (i = 0; i < n; i++) {
      s = vals[i];
      if (s.length !== L) return null;
      a = s.charCodeAt(0) - 48; b = s.charCodeAt(1) - 48; c = s.charCodeAt(2) - 48; e = s.charCodeAt(3) - 48;
      if ((a >>> 0) > 9 || (b >>> 0) > 9 || (c >>> 0) > 9 || (e >>> 0) > 9) return null;
      if (a === 0) l0 = 1;
      y = ((a * 10 + b) * 10 + c) * 10 + e;
      if (s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45 || s.charCodeAt(10) !== 84 || s.charCodeAt(13) !== 58 || s.charCodeAt(16) !== 58) return null;
      a = s.charCodeAt(5) - 48; b = s.charCodeAt(6) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return null; if (a === 0) l1 = 1; mo = a * 10 + b;
      a = s.charCodeAt(8) - 48; b = s.charCodeAt(9) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return null; if (a === 0) l2 = 1; d = a * 10 + b;
      a = s.charCodeAt(11) - 48; b = s.charCodeAt(12) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return null; if (a === 0) l3 = 1; h = a * 10 + b;
      a = s.charCodeAt(14) - 48; b = s.charCodeAt(15) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return null; if (a === 0) l4 = 1; mi = a * 10 + b;
      a = s.charCodeAt(17) - 48; b = s.charCodeAt(18) - 48; if ((a >>> 0) > 9 || (b >>> 0) > 9) return null; if (a === 0) l5 = 1; sec = a * 10 + b;
      if (g === 6) { if (s.charCodeAt(19) !== 90) return null; }
      else {
        if (s.charCodeAt(19) !== 46 || s.charCodeAt(23) !== 90) return null;
        a = s.charCodeAt(20) - 48; b = s.charCodeAt(21) - 48; c = s.charCodeAt(22) - 48;
        if ((a >>> 0) > 9 || (b >>> 0) > 9 || (c >>> 0) > 9) return null; if (a === 0) l6 = 1; ms = (a * 10 + b) * 10 + c;
        f[6 * n + i] = ms;
      }
      if (mo < 1 || mo > 12 || d < 1 || d > (mo === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : DIM[mo - 1]) || h > 23 || mi > 59 || sec > 59) return null;
      f[i] = y; f[n + i] = mo; f[2 * n + i] = d; f[3 * n + i] = h; f[4 * n + i] = mi; f[5 * n + i] = sec;
    }
    lead[0] = l0; lead[1] = l1; lead[2] = l2; lead[3] = l3; lead[4] = l4; lead[5] = l5; if (g === 7) lead[6] = l6;
    return f;
  }
  function tsSlots(vals, n, g, lead) {                      // the numbers of rows tsFixed has already checked, one array of n per number after another
    var f = new Float64Array(n * g), i, s, a, b, w = [4, 2, 2, 2, 2, 2, 3], o = [0, 5, 8, 11, 14, 17, 20], j, k;
    for (i = 0; i < n; i++) {
      s = vals[i];
      for (j = 0; j < g; j++) {
        a = s.charCodeAt(o[j]) - 48; if (a === 0) lead[j] = 1;
        for (k = 1; k < w[j]; k++) a = a * 10 + s.charCodeAt(o[j] + k) - 48;
        f[j * n + i] = a;
      }
    }
    return f;
  }
  // text that is the same words around one whole number in every row ('user' + id + '@example.org', 'Item 7', or digits alone): read straight from the strings, with no joined
  // text, no UTF-8 pass and no pattern scan. The same bytes as the pattern path writes for one pattern with one number; false (nothing written) for anything else.
  var OP_NATIVE = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent || '');   // Firefox: startsWith/endsWith are the faster check; Chromium and WebKit: comparing char codes (measured 0.55-0.65x of startsWith there)
  function asciiNoDigits(t) { var i, ch; for (i = 0; i < t.length; i++) { ch = t.charCodeAt(i); if (ch > 127 || (ch >= 48 && ch <= 57)) return false; } return true; }
  var OPS = { lead: 0, total: 0, minL: 99, maxL: 0 };
  function opCheck(pre, suf) {                                    // onePattern's row loop for one pair of words, generated; true and OPS filled, or false
    var sig = 'o' + pre + '\u0001' + suf, f = GEN_CACHE[sig], a = pre.length, b = suf.length, ab = a + b, k, cond = [], src;
    if (f) return f;
    for (k = 0; k < a; k++) cond.push('s.charCodeAt(' + k + ')!==' + pre.charCodeAt(k));
    for (k = 0; k < b; k++) cond.push('s.charCodeAt(e+' + k + ')!==' + suf.charCodeAt(k));
    src = 'var i,s,l,e,k,v,ch,lead=0,total=0,minL=99,maxL=0;for(i=0;i<n;i++){s=vals[i];l=s.length;e=l-' + b + ';if(l<' + (ab + 1) + '||l>' + (ab + 15) + ')return false;';
    if (cond.length) src += 'if(' + cond.join('||') + ')return false;';
    src += 'v=s.charCodeAt(' + a + ')-48;if((v>>>0)>9)return false;if(v===0&&e-' + a + '>1)lead=1;';
    src += 'for(k=' + (a + 1) + ';k<e;k++){ch=s.charCodeAt(k)-48;if((ch>>>0)>9)return false;v=v*10+ch;}f[i]=v;total+=l;l=e-' + a + ';if(l<minL)minL=l;if(l>maxL)maxL=l;}';
    src += 'o.lead=lead;o.total=total;o.minL=minL;o.maxL=maxL;return true;';
    f = new Function('vals', 'n', 'f', 'o', src);
    genStore(sig, f);
    return f;
  }
  Enc.prototype.onePattern = function (vals, n) {
    var s = vals[0], lits = tplOf(s), pre, suf, a, b, ab, l, ch, f, i, k, v, e, minL = 99, maxL = 0, lead = 0, total = 0, w, c = this.ctl;
    if (!lits || lits.length !== 2) return false;
    pre = lits[0]; suf = lits[1]; a = pre.length; b = suf.length; ab = a + b;
    if (!asciiNoDigits(pre) || !asciiNoDigits(suf)) return false;
    var pc = new Int32Array(a), sc = new Int32Array(b); for (k = 0; k < a; k++) pc[k] = pre.charCodeAt(k); for (k = 0; k < b; k++) sc[k] = suf.charCodeAt(k);
    f = takeF64b(n);                                               // every row is written before it is read; handed back after its column
    if (!OP_NATIVE && CAN_EVAL) {                                  // Chromium and WebKit: the words as constants in generated code (one compare per char, no table reads)
      if (!opCheck(pre, suf)(vals, n, f, OPS)) return false;
      lead = OPS.lead; total = OPS.total; minL = OPS.minL; maxL = OPS.maxL;
    } else for (i = 0; i < n; i++) {
      s = vals[i]; l = s.length; e = l - b;
      if (l - ab < 1 || l - ab > 15) return false;
      if (!OP_NATIVE) { for (k = 0; k < a; k++) if (s.charCodeAt(k) !== pc[k]) return false; for (k = 0; k < b; k++) if (s.charCodeAt(e + k) !== sc[k]) return false; }
      else { if (a && !s.startsWith(pre)) return false; if (b && !s.endsWith(suf)) return false; }
      v = s.charCodeAt(a) - 48;
      if ((v >>> 0) > 9) return false;
      if (v === 0 && e - a > 1) lead = 1;
      for (k = a + 1; k < e; k++) { ch = s.charCodeAt(k) - 48; if ((ch >>> 0) > 9) return false; v = v * 10 + ch; }
      f[i] = v; total += l; l = e - a;
      if (l < minL) minL = l; if (l > maxL) maxL = l;
    }
    if (total > 67108864) return false;
    w = lead ? (minL === maxL ? minL : -1) : 0;
    if (w < 0) return false;
    c.u8(CT_TEMPLATE); c.varint(1); c.varint(1); c.str(pre); c.str(suf); c.varint(w);
    this.column(f, n);
    if (!this.defer) giveF64([f]);
    return true;
  };
  Enc.prototype.timesFixed = function (vals, n) {
    var s0 = vals[0], g = s0.length === 20 ? 6 : s0.length === 24 ? 7 : 0, ts, c = this.ctl, lits, j, f, lead;
    if (!g || n > 3000000) return false;
    if (n > 2048) {                                              // a large column: the sample decides first, so separate numbers skip the one-number pass
      j = tsChoose(vals, n, g);
      if (j < 0) return false;
      if (j === 0) {
        lead = new Uint8Array(g); f = tsSlotsChecked(vals, n, g, lead);
        if (!f) return false;
        lits = g === 6 ? ['', '-', '-', 'T', ':', ':', 'Z'] : ['', '-', '-', 'T', ':', ':', '.', 'Z'];
        c.u8(CT_TEMPLATE); c.varint(1); c.varint(g);
        for (j = 0; j <= g; j++) c.str(lits[j]);
        for (j = 0; j < g; j++) c.varint(lead[j] ? (j === 0 ? 4 : j === 6 ? 3 : 2) : 0);
        for (j = 0; j < g; j++) this.column(f.subarray(j * n, (j + 1) * n), n);
        return true;
      }
    }
    ts = tsFixed(vals, n, g);
    if (ts === null) return false;
    lits = g === 6 ? ['', '-', '-', 'T', ':', ':', 'Z'] : ['', '-', '-', 'T', ':', ':', '.', 'Z'];
    if (ts) {
      this.usedTimes = true;
      c.u8(CT_TIMES); c.u8(g); c.varint(g);
      for (j = 0; j <= g; j++) c.str(lits[j]);
      this.column(ts, n);
      if (!this.defer) giveF64([ts]);
      return true;
    }
    lead = new Uint8Array(g); f = tsSlots(vals, n, g, lead);                // the separate numbers, as the pattern path would have made them
    c.u8(CT_TEMPLATE); c.varint(1); c.varint(g);
    for (j = 0; j <= g; j++) c.str(lits[j]);
    for (j = 0; j < g; j++) c.varint(lead[j] ? (j === 0 ? 4 : j === 6 ? 3 : 2) : 0);
    for (j = 0; j < g; j++) this.column(f.subarray(j * n, (j + 1) * n), n);
    return true;
  };
  // Text of one length whose changing places hold only the digits 0-9 a-f (ids, hashes, UUIDs): the same-everywhere characters are kept once as a mask, and each changing place is 4 bits.
  // The packed 4-bit stream is half the size of the text before the compressor sees it, so the compressor has half the bytes to go through.
  var HEXV = new Int8Array(65536).fill(-1);                       // indexed by the UTF-16 unit itself: no range check in the hot loop
  (function () { var i; for (i = 0; i < 10; i++) HEXV[48 + i] = i; for (i = 0; i < 6; i++) HEXV[97 + i] = 10 + i; })();
  Enc.prototype.hexColumn = function (vals, n) {
    var s0 = vals[0], L = s0.length, first, vary, i, k, x, ch, v, H, nib, p, mask, c = this.ctl, hv = HEXV, nv = 0, pos, letters = 0, probe = n < 64 ? n : 64;
    if (L < 4 || L > 256) return false;
    first = new Uint8Array(L); vary = new Uint8Array(L);
    for (k = 0; k < L; k++) { ch = s0.charCodeAt(k); if (ch > 126 || ch === 0) return false; first[k] = ch; }
    for (i = 1; i < probe; i++) {                                    // the first 64 rows say which places change
      x = vals[i]; if (typeof x !== 'string' || x.length !== L) return false;
      for (k = 0; k < L; k++) {
        ch = x.charCodeAt(k);
        if (ch !== first[k] && !vary[k]) { vary[k] = 1; nv++; }
      }
    }
    if (nv < 8) return false;
    pos = new Uint16Array(nv); H = 0;
    for (k = 0; k < L; k++) if (vary[k]) { if (hv[first[k]] < 0) return false; pos[H++] = k; }
    nib = new Uint8Array((n * H + 1) >> 1); p = 0;
    for (i = 0; i < n; i++) {                                        // one pass over every row: a changing place must hold 0-9 a-f, any other place must equal the first row's
      x = vals[i]; if (typeof x !== 'string' || x.length !== L) return false;
      for (k = 0; k < L; k++) {
        ch = x.charCodeAt(k);
        if (vary[k]) {
          v = hv[ch]; if (v < 0) return false;
          letters |= v > 9;
          if (p & 1) nib[p >> 1] |= v; else nib[p >> 1] = v << 4;
          p++;
        } else if (ch !== first[k]) return false;
      }
    }
    if (!letters) return false;                                    // digits only (dates, numbers): the pattern and number columns do those better
    mask = ''; for (k = 0; k < L; k++) mask += vary[k] ? '\0' : s0[k];
    c.u8(CT_HEX); c.varint(L); c.str(mask);
    this.blob(nib, 'hex');
    return true;
  };
  Enc.prototype.template = function (vals, n, pre) {
    var b = pre.bytes, lens = pre.lens, lits0 = tplOf(vals[0]), R, tpls, j, t, i, widths, L, c = this.ctl, nt, total = b.length, tr, kw = null, buf, off, at;
    var next, term, slotsAll, tid, minL, maxL, lead, out, bb, ll, row, p, r, g, ts;
    if (!lits0 || lits0.length < 2 || lits0.length > MAX_SLOTS + 1) return false;
    R = lits0.length - 1; tpls = [lits0];
    if (this.mcOpts.wasm !== false && n >= 4096 && (kw = kwGet())) {          // the helper's memory holds the bytes, lengths, numbers and tree; below 4096 rows the copy-in costs more than it saves
      at = KW.base;
      var oNext = at; at += TRIE_NODES * 257 * 2; var oTerm = at; at += TRIE_NODES; at = (at + 15) & ~15;
      var oBytes = at; at += total; at = (at + 15) & ~15;
      var oLens = at; at += n * 4; var oTid = at; at += n; at = (at + 15) & ~15;
      var oSlots = at; at += n * R * 8; var oTsOut = at; at += n * 8; var oTsSt = at; at += 32 * 8; var oMin = at; at += R * 4; var oMax = at; at += R * 4; var oLead = at; at += R; at = (at + 15) & ~15; var oOut = at; at += 8;
      if (!kwRoom(at - KW.base + 64)) kw = null;
      else {
        buf = KW.mem.buffer;
        next = new Int16Array(buf, oNext, TRIE_NODES * 257); term = new Int8Array(buf, oTerm, TRIE_NODES);
        bb = new Uint8Array(buf, oBytes, total); bb.set(b); ll = new Uint32Array(buf, oLens, n); ll.set(lens);
        tid = new Uint8Array(buf, oTid, n); slotsAll = new Float64Array(buf, oSlots, n * R);
        minL = new Int32Array(buf, oMin, R); maxL = new Int32Array(buf, oMax, R); lead = new Uint8Array(buf, oLead, R); out = new Uint32Array(buf, oOut, 2);
      }
    }
    if (!kw) {
      if (!TRIE_JS) TRIE_JS = [new Int16Array(TRIE_NODES * 257), new Int8Array(TRIE_NODES)];       // the tree is only read while scanning and every node is cleared when it is made, so one pair serves every column
      next = TRIE_JS[0]; term = TRIE_JS[1]; bb = b; ll = lens; tid = new Uint8Array(n); slotsAll = new Float64Array(n * R);
      minL = new Int32Array(R); maxL = new Int32Array(R); lead = new Uint8Array(R); out = new Uint32Array(2);
    }
    minL.fill(99); maxL.fill(0); lead.fill(0);
    tr = new Trie(next, term); tr.add(lits0, 0);
    row = 0; p = 0;
    for (;;) {
      r = kw ? KW.x.tpl_scan(oBytes, oLens, row, n, p, oNext, oTerm, oSlots, R, oTid, oMin, oMax, oLead, oOut) : scanJS(bb, ll, row, n, p, next, term, slotsAll, R, tid, minL, maxL, lead, out);
      if (r >= n) break;
      row = out[0]; p = out[1];                                     // this row fits no known pattern: add one (or give up)
      if (tpls.length >= MAX_TEMPLATES) return false;
      L = tplOf(vals[row]); if (!L || L.length !== R + 1) return false;
      if (!tr.add(L, tpls.length)) return false;
      tpls.push(L);
    }
    widths = [];
    for (j = 0; j < R; j++) { if (!lead[j]) widths.push(0); else if (minL[j] === maxL[j]) widths.push(minL[j]); else return false; }
    nt = tpls.length;
    if (nt === 1 && (g = tsGroup(tpls[0], R, minL, maxL)) && (ts = kw ? tsPackW(g, n, oSlots, oTsOut, oTsSt) : tsPack(g, slotsAll, n))) {
      this.usedTimes = true;
      c.u8(CT_TIMES); c.u8(g); c.varint(R);
      for (j = 0; j <= R; j++) c.str(tpls[0][j]);
      for (j = g; j < R; j++) c.varint(widths[j]);
      this.column(ts, n);
      for (j = g; j < R; j++) this.column(slotsAll.subarray(j * n, (j + 1) * n), n);
      return true;
    }
    c.u8(CT_TEMPLATE); c.varint(nt); c.varint(R);
    for (t = 0; t < nt; t++) for (j = 0; j <= R; j++) c.str(tpls[t][j]);
    for (j = 0; j < R; j++) c.varint(widths[j]);
    if (nt > 1) this.blob(tid, 'template-ids');
    for (j = 0; j < R; j++) this.column(slotsAll.subarray(j * n, (j + 1) * n), n);
    return true;
  };
  // ================================================================ FSST (short strings, each readable alone)
  // After Boncz, Neumann and Leis, "FSST: Fast Random Access String Compression", VLDB 2020. A table of up to 255 symbols (1 to 8 bytes) learned from the column; a string becomes one
  // byte per symbol and code 255 means "the next byte is literal", so any one string can be read without the others. The table is trained here in JavaScript; the wasm kernel (when
  // present, 4,096 strings and up) encodes and decodes whole columns with the same codes.
  var FS_ESC = 255, FS_ROUNDS = 5, FS_SAMPLE = 16384;
  function FsTable(symbols) {
    var b, i, sy = symbols;
    this.symbols = sy; this.byFirst = []; this.len = 0;
    for (b = 0; b < 256; b++) this.byFirst.push([]);
    for (i = 0; i < sy.length; i++) this.byFirst[sy[i][0]].push(i);
    for (b = 0; b < 256; b++) this.byFirst[b].sort(function (x, y) { return sy[y].length - sy[x].length; });
  }
  FsTable.prototype.match = function (s, pos, end) {                       // the code of the longest symbol at pos, or -1; the symbol's length goes in this.len
    var c = this.byFirst[s[pos]], syms = this.symbols, k, sym, L, j;
    for (k = 0; k < c.length; k++) {
      sym = syms[c[k]]; L = sym.length;
      if (pos + L > end) continue;
      j = 1; while (j < L && s[pos + j] === sym[j]) j++;
      if (j === L) { this.len = L; return c[k]; }
    }
    return -1;
  };
  function fsKey(u8) { var s = '', i; for (i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return s; }
  function fsConcat(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; }
  function fsTrain(bytes, offs, n) {                                       // a table from a random sample of the strings (a regular step lines up with repeating data and misses most of the variety)
    var data = [], total = offs[n], keep = total > FS_SAMPLE ? FS_SAMPLE / total : 1, rs = 2463534242, i, g, r, table = new FsTable([]), cnt, m, s, pos, end, c, sym, k, prev, e;
    var count1, count2, cand, out, seen, u, kk, ks, cs, k2;
    for (i = 0; i < n; i++) {
      rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5;
      if (keep < 1 && (rs >>> 0) / 4294967296 >= keep) continue;
      if (offs[i + 1] > offs[i]) data.push(bytes.subarray(offs[i], offs[i + 1]));
    }
    if (!data.length) return table;
    for (g = 1; g <= FS_ROUNDS; g++) {
      m = Math.max(1, Math.round(data.length * (g === FS_ROUNDS ? 1 : (8 + 30 * g) / 128)));        // later rounds use more of the sample
      count1 = {}; count2 = {};
      for (i = 0; i < m; i++) {
        s = data[(i * 7919) % data.length]; pos = 0; end = s.length; prev = null;
        while (pos < end) {
          c = table.match(s, pos, end);
          if (c < 0) { sym = s.subarray(pos, pos + 1); pos += 1; } else { sym = table.symbols[c]; pos += sym.length; }
          k = fsKey(sym); count1[k] = (count1[k] || 0) + 1;
          if (prev !== null && prev.sym.length + sym.length <= 8) { k2 = prev.k + '\u0100' + k; e = count2[k2]; if (e) e.n++; else count2[k2] = { n: 1, a: prev.sym, b: sym }; }
          prev = { k: k, sym: sym };
        }
      }
      cand = [];
      for (kk in count1) { u = new Uint8Array(kk.length); for (i = 0; i < kk.length; i++) u[i] = kk.charCodeAt(i); cand.push({ sym: u, gain: count1[kk] * u.length }); }
      for (kk in count2) { e = count2[kk]; cs = fsConcat(e.a, e.b); cand.push({ sym: cs, gain: e.n * cs.length }); }
      cand.sort(function (x, y) { return y.gain - x.gain || x.sym.length - y.sym.length; });
      seen = {}; out = [];
      for (i = 0; i < cand.length && out.length < 255; i++) { ks = fsKey(cand[i].sym); if (seen[ks]) continue; seen[ks] = 1; out.push(cand[i].sym); }
      table = new FsTable(out);
    }
    return table;
  }
  function fsEncodeJS(table, bytes, offs, n) {                             // { codes, coff }: all codes back to back and n + 1 offsets into them
    var coff = new Uint32Array(n + 1), codes = new Uint8Array(offs[n] * 2 + 8), o = 0, i, pos, end, c;
    for (i = 0; i < n; i++) {
      pos = offs[i]; end = offs[i + 1];
      while (pos < end) {
        c = table.match(bytes, pos, end);
        if (c >= 0) { codes[o++] = c; pos += table.len; } else { codes[o++] = FS_ESC; codes[o++] = bytes[pos++]; }
      }
      coff[i + 1] = o;
    }
    return { codes: codes.subarray(0, o), coff: coff };
  }
  function fsLoadKernel(kw, symbols) {                                     // the helper keeps one table at a time
    var tp = kw.x.fsst_tbl(), m = new Uint8Array(kw.mem.buffer), i, j, s;
    for (i = 0; i < symbols.length; i++) { s = symbols[i]; m[tp + i * 9] = s.length; for (j = 0; j < s.length; j++) m[tp + i * 9 + 1 + j] = s[j]; }
    kw.x.fsst_init(symbols.length);
  }
  function fsEncodeKernel(kw, table, bytes, offs, n) {                     // null when the helper's memory cannot hold the column
    var total = offs[n], al = function (x) { return (x + 15) & ~15; }, srcP = kw.base, offP = al(srcP + total + 16), dstP = al(offP + (n + 1) * 4), ooP = al(dstP + total * 2 + 16), end = ooP + (n + 1) * 4, o, mem;
    if (!kwRoom(end - kw.base + 64)) return null;
    mem = new Uint8Array(kw.mem.buffer);
    mem.set(bytes.subarray(0, total), srcP); mem.fill(0, srcP + total, srcP + total + 16);
    new Uint32Array(kw.mem.buffer, offP, n + 1).set(offs.subarray(0, n + 1));
    fsLoadKernel(kw, table.symbols);
    o = kw.x.fsst_encode_col(srcP, offP, n, dstP, ooP) >>> 0;
    return { codes: new Uint8Array(kw.mem.buffer, dstP, o).slice(), coff: new Uint32Array(kw.mem.buffer, ooP, n + 1).slice() };
  }
  function utf8Len(s) {
    var n = 0, i, c, l = s.length;
    for (i = 0; i < l; i++) { c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : (c & 0xFC00) === 0xD800 ? (i++, 4) : 3; }
    return n;
  }
  function narrow(lens, n) {                                               // the smallest unsigned array that holds the lengths
    var max = 0, i, t;
    for (i = 0; i < n; i++) if (lens[i] > max) max = lens[i];
    t = max < 256 ? new Uint8Array(n) : max < 65536 ? new Uint16Array(n) : new Uint32Array(n);
    for (i = 0; i < n; i++) t[i] = lens[i];
    return t;
  }
  Enc.prototype.packedSize = function (t) {                                // what blob() would store for this array
    var raw = t.length * t.BYTES_PER_ELEMENT, p;
    if (raw < RAW_LIMIT) return raw + 1;
    p = MC.pack(t, this.mcOpts);
    return (p.length < raw ? p.length : raw) + 6;
  };
  // Front coding: each string stores how many UTF-16 units it shares with the string before it and then only its new end. Wins on sorted words, file paths and
  // other text whose neighbors start alike; tried only when the first 1,024 neighbors share a quarter of their characters, and kept only when at least 15% smaller than the joined text (a smaller win is not worth the extra time to read it back).
  Enc.prototype.frontColumn = function (vals, n, pre) {
    var i, j, a, b, m, k, pa, pb, shared = 0, total = 0, P, S, pre2, frontSize, textSize, c = this.ctl, ss = n < 1025 ? n : 1025;
    for (i = 1; i < ss; i++) {
      a = vals[i - 1]; b = vals[i]; m = a.length < b.length ? a.length : b.length;
      for (j = 0; j < m && a.charCodeAt(j) === b.charCodeAt(j); j++);
      shared += j; total += b.length;
    }
    if (shared * 4 < total) return false;
    if (pre.ascii && pre.bytes.length < 134217728) return this.frontBytes(n, pre);          // plain ASCII: the same work straight on the bytes, no new strings
    P = new Uint32Array(n); S = new Array(n); S[0] = vals[0];
    for (i = 1; i < n; i++) {
      a = vals[i - 1]; b = vals[i]; m = a.length < b.length ? a.length : b.length;
      for (j = 0; j < m && a.charCodeAt(j) === b.charCodeAt(j); j++);
      if (j > 0 && j < b.length && (b.charCodeAt(j - 1) & 0xFC00) === 0xD800) j--;               // never cut between the two halves of a pair
      P[i] = j; S[i] = j ? b.substring(j) : b;
    }
    k = n > 4096 ? 2048 : n;                                  // big columns are judged on their first 2,048 rows so the decision costs little
    if (k < n) {
      pa = joinText(vals.slice(0, k), k); pb = joinText(S.slice(0, k), k);
      if (!pa || !pa.bytes || !pb || !pb.bytes) return false;
      frontSize = this.packedSize(narrow(P.subarray(0, k), k)) + this.packedSize(narrow(pb.lens, k)) + this.packedSize(pb.bytes);
      textSize = this.packedSize(narrow(pa.lens, k)) + this.packedSize(pa.bytes);
      if (frontSize * 100 > textSize * 85) return false;
      pre2 = joinText(S, n);
      if (!pre2 || !pre2.bytes) return false;
    } else {
      pre2 = joinText(S, n);
      if (!pre2 || !pre2.bytes) return false;
      frontSize = this.packedSize(narrow(P, n)) + this.packedSize(narrow(pre2.lens, n)) + this.packedSize(pre2.bytes);
      textSize = this.packedSize(narrow(pre.lens, n)) + this.packedSize(pre.bytes);
      if (frontSize * 100 > textSize * 85) return false;
    }
    this.usedFront = true;
    c.u8(CT_FRONT); this.lengths(P, n); this.rawStrings(S, n, pre2);
    return true;
  };
  Enc.prototype.frontBytes = function (n, pre) {              // the front-coding step for ASCII text (one byte per character), judged on the first 2,048 rows when the column is large
    var bytes = pre.bytes, lens = pre.lens, P = new Uint32Array(n), L2 = new Uint32Array(n), out = new Uint8Array(bytes.length), i, j, m, l, o = 0, po = 0, w = 0, e, k = n > 4096 ? 2048 : n, frontSize, textSize, c = this.ctl;
    for (i = 0; i < n; i++) {
      l = lens[i]; j = 0;
      if (i > 0) { m = lens[i - 1] < l ? lens[i - 1] : l; while (j < m && bytes[po + j] === bytes[o + j]) j++; }
      P[i] = j; L2[i] = l - j;
      for (e = o + l, j += o; j < e; j++) out[w++] = bytes[j];
      po = o; o += l;
      if (i + 1 === k) {                                       // judged here, so a column that will not win stops after its first rows
        frontSize = this.packedSize(narrow(P.subarray(0, k), k)) + this.packedSize(narrow(L2.subarray(0, k), k)) + this.packedSize(out.subarray(0, w));
        textSize = this.packedSize(narrow(lens.subarray(0, k), k)) + this.packedSize(bytes.subarray(0, o));
        if (frontSize * 100 > textSize * 85) return false;
      }
    }
    this.usedFront = true;
    c.u8(CT_FRONT); this.lengths(P, n); this.rawStrings(null, n, { lens: L2, bytes: out.subarray(0, w), ascii: true });
    return true;
  };
  // A text column with no pattern and no small dictionary, stored as FSST codes when that is smaller than the joined text (pack option fsst: true). False writes nothing.
  Enc.prototype.fsstColumn = function (vals, n, pre) {
    var bytes = pre.bytes, total, offs, i, table, enc, kw = null, textLens, codeLens, fsSize, textSize, c = this.ctl, ns, j, s;
    if (!bytes || bytes.length === 0 || n < 512) return false;
    total = bytes.length;
    offs = new Uint32Array(n + 1);
    if (pre.ascii) for (i = 0; i < n; i++) offs[i + 1] = offs[i] + pre.lens[i];
    else for (i = 0; i < n; i++) offs[i + 1] = offs[i] + utf8Len(vals[i]);
    if (offs[n] !== total) return false;
    table = fsTrain(bytes, offs, n);
    ns = table.symbols.length;
    if (ns === 0) return false;
    if (this.mcOpts.wasm !== false && n >= 4096 && (kw = kwGet())) enc = fsEncodeKernel(kw, table, bytes, offs, n);
    if (!enc) enc = fsEncodeJS(table, bytes, offs, n);
    codeLens = new Uint32Array(n); for (i = 0; i < n; i++) codeLens[i] = enc.coff[i + 1] - enc.coff[i];
    fsSize = 1 + ns * 5 + this.packedSize(narrow(codeLens, n)) + this.packedSize(enc.codes);
    textSize = this.packedSize(narrow(pre.lens, n)) + this.packedSize(bytes);
    if (fsSize > textSize) return false;
    this.needsV3 = true;
    c.u8(CT_FSST); c.varint(ns);
    for (j = 0; j < ns; j++) { s = table.symbols[j]; c.u8(s.length); c.bytes(s); }
    c.varint(total);
    this.lengths(codeLens, n);
    this.blob(enc.codes, 'fsst-codes');
    return true;
  };
  Enc.prototype.rawStrings = function (vals, n, pre) {         // lengths (UTF-16 units) as numbers, then the joined text in pieces of at most 64M characters
    var c = this.ctl, lens = new Uint32Array(n), i, j, acc = 0, bounds = [0], joined, bytes, u, piece, limit = 67108864;
    if (pre) {
      this.lengths(pre.lens, n); c.varint(1); c.varint(n);
      if (pre.bytes) { c.u8(0); c.varint(pre.bytes.length); this.blob(pre.bytes, 'text'); }
      else { joined = pre.joined; c.u8(1); u = new Uint16Array(joined.length); for (j = 0; j < joined.length; j++) u[j] = joined.charCodeAt(j); c.varint(u.length); this.blob(u, 'text'); }
      return;
    }
    for (i = 0; i < n; i++) {
      lens[i] = vals[i].length;
      if (acc + lens[i] > limit && i > bounds[bounds.length - 1]) { bounds.push(i); acc = 0; }
      acc += lens[i];
    }
    bounds.push(n);
    this.lengths(lens, n);
    c.varint(bounds.length - 1);
    for (i = 0; i + 1 < bounds.length; i++) {
      piece = bounds.length === 2 ? vals : vals.slice(bounds[i], bounds[i + 1]);
      c.varint(bounds[i + 1] - bounds[i]);
      joined = piece.join('');
      if (wellFormed(joined)) { c.u8(0); bytes = utf8(joined); c.varint(bytes.length); this.blob(bytes, 'text'); }
      else { c.u8(1); u = new Uint16Array(joined.length); for (j = 0; j < joined.length; j++) u[j] = joined.charCodeAt(j); c.varint(u.length); this.blob(u, 'text'); }
    }
  };
  Enc.prototype.lengths = function (lens, n) {
    var i, max = 0, min = Infinity;
    for (i = 0; i < n; i++) { if (lens[i] > max) max = lens[i]; if (lens[i] < min) min = lens[i]; }
    if (min === max) { this.ctl.u8(CT_CONST); this.ctl.varint(min); return; }
    this.ctl.u8(CT_INT); this.intData(lens, n, min, max);
  };
  Enc.prototype.arrays = function (vals, n) {
    var c = this.ctl, i, j, k = vals[0].length, same = true, total = 0, a, lens, flat, col;
    for (i = 0; i < n; i++) { a = vals[i]; if (a.length !== k) same = false; total += a.length; }
    if (same && k > 0 && k <= 8) {
      c.u8(CT_TUPLE); c.varint(k);
      col = new Array(n);
      for (j = 0; j < k; j++) { for (i = 0; i < n; i++) col[i] = vals[i][j]; this.column(col, n); }
      return;
    }
    lens = new Uint32Array(n); flat = new Array(total); var q = 0;
    for (i = 0; i < n; i++) { a = vals[i]; lens[i] = a.length; for (j = 0; j < a.length; j++) flat[q++] = a[j]; }
    c.u8(CT_ARRAYS); c.varint(total);
    this.lengths(lens, n);
    if (total > 0) this.column(flat, total);
  };
  Enc.prototype.fusedTuples = function (vals, n, k) {
    var first = vals[0], idx = [], j, cols, c = this.ctl;
    for (j = 0; j < k; j++) idx.push(j);
    cols = splitColumns(function (types) { return tupleSplitter(k, types); }, 'T' + k, first, idx, vals, n);
    if (!cols) return false;
    c.u8(CT_TUPLE); c.varint(k);
    for (j = 0; j < k; j++) this.column(cols[j], n);
    if (!this.defer) giveF64(cols);
    return true;
  };
  Enc.prototype.fusedArrays = function (vals, n) {
    var lens, q = 0, i, j, a, len, k = 0, flat, cols, r;
    if (LIST_DICT && !this.refs && !this.defer && !this.report) {     // lists of text: lengths and dictionary in one walk over the lists
      for (i = 0; i < n; i++) { a = vals[i]; if (!Array.isArray(a)) return false; if (a.length) break; }
      if (i < n && typeof a[0] === 'string') {
        r = listScan(vals, n, i);
        if (r === -2) return false;
        if (r >= 0) {
          q = r; lens = LS.lens;
          this.ctl.u8(CT_ARRAYS); this.ctl.varint(q);
          this.lengths(lens, n);
          if (this.listDictEnd(q)) return true;
          flat = q > 30000000 ? [] : new Array(q); q = 0;
          for (i = 0; i < n; i++) { a = vals[i]; len = a.length; for (j = 0; j < len; j++) flat[q++] = a[j]; }
          this.column(flat, q);
          return true;
        }
      }
    }
    lens = new Uint32Array(n);
    for (i = 0; i < n; i++) {
      a = vals[i]; if (!Array.isArray(a)) return false;
      len = a.length; lens[i] = len; q += len;
      if (k === 0 && len > 0 && Array.isArray(a[0])) k = a[0].length;
    }
    this.ctl.u8(CT_ARRAYS); this.ctl.varint(q);
    this.lengths(lens, n);
    if (q === 0) return true;
    if (k > 0 && k <= 8) {                                             // arrays of small tuples (coordinate lists): flattened and split into one column per position in one pass
      cols = splitColumns(function (types) { return tupleFlattener(k, types); }, 'F' + k, vals[firstNonEmpty(vals, n)][0], tupleIdx(k), vals, n, q);
      if (cols) {
        this.ctl.u8(CT_TUPLE); this.ctl.varint(k);
        for (j = 0; j < k; j++) this.column(cols[j], q);
        if (!this.defer) giveF64(cols);
        return true;
      }
    }
    if (LIST_DICT && !this.refs && !this.defer && !this.report && typeof vals[firstNonEmpty(vals, n)][0] === 'string' && this.listDict(vals, n, q)) return true;
    flat = q > 30000000 ? [] : new Array(q); q = 0;
    for (i = 0; i < n; i++) { a = vals[i]; len = a.length; for (j = 0; j < len; j++) flat[q++] = a[j]; }
    this.column(flat, q);
    return true;
  };
  // lists of text from a few values (tags, roles): the dictionary is built straight from the lists, with no flat copy and no kind pass; the same bytes as column(flat)
  // when every item is text, there are 2 or more values and the text dictionary would be used; false (nothing written) otherwise
  var LIST_DICT = true, LS = { lens: null, idx: null, dict: null, top: -1 };
  // listDict's dictionary and fusedArrays' lengths in one walk, from the first list with items (row i0, whose first item is text).
  // The item count (0 or more) when every row is a list of text the dictionary takes; -2 a row is not a list (fusedArrays gives up); -1 anything else (the usual path runs).
  function listScan(vals, n, i0) {
    var lens = new Uint32Array(n), cap = n * 2 + 16, idx = new Uint16Array(cap), dict = [], seen = null, bk, nx, i, j, a, len, s, l, h, id, p = 0, top = -1, t;
    bk = BK || (BK = new Int32Array(4096)); nx = BKN || (BKN = new Int32Array(256)); bk.fill(-1);
    for (i = i0; i < n; i++) {
      a = vals[i]; if (!Array.isArray(a)) return -2;
      len = a.length; lens[i] = len;
      if (p + len > cap) { cap = (p + len) * 2; t = new Uint16Array(cap); t.set(idx.subarray(0, p)); idx = t; }
      for (j = 0; j < len; j++) {
        s = a[j];
        if (typeof s !== 'string') return -1;
        if (seen === null) {
          l = s.length; h = l ? ((l << 5) ^ s.charCodeAt(0) ^ (s.charCodeAt(l - 1) << 3)) & 4095 : 0;
          id = bk[h];
          while (id >= 0 && dict[id] !== s) id = nx[id];
          if (id >= 0) { if (p < 256 && id > top) top = id; idx[p++] = id; continue; }
          if (dict.length < 256) { id = dict.length; dict.push(s); nx[id] = bk[h]; bk[h] = id; if (p < 256 && id > top) top = id; idx[p++] = id; continue; }
          seen = new Map(); for (id = 0; id < dict.length; id++) seen.set(dict[id], id);
        }
        id = seen.get(s);
        if (id === undefined) {
          id = dict.length;
          if (id >= 65536 || (id > 4096 && id * 2 > p + 1)) return -1;
          seen.set(s, id); dict.push(s);
        }
        if (p < 256 && id > top) top = id;
        idx[p++] = id;
      }
    }
    LS.lens = lens; LS.idx = idx; LS.dict = dict; LS.top = top;
    return p;
  }
  // listDict's ending for a listScan result: false (nothing written) when the text dictionary would not be used
  Enc.prototype.listDictEnd = function (q) {
    var dict = LS.dict, idx = LS.idx, top = LS.top, m = dict.length, sample = q < 256 ? q : 256, c = this.ctl;
    LS.lens = LS.idx = LS.dict = null;
    if (m < 2 || !((top + 1) * 2 <= sample || q <= 64)) return false;
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    idx = m <= 256 ? new Uint8Array(idx.subarray(0, q)) : idx.slice(0, q);
    if (!(this.picker && q >= ADAPT_MIN && this.dictCodes(idx, q, m, dict))) { c.u8(CT_STRD); c.varint(m); this.rawStrings(dict, m); this.blob(idx, 'dict-index'); }
    this.depth--;
    return true;
  };
  Enc.prototype.listDict = function (vals, n, q) {
    var seen = null, dict = [], idx = new Uint16Array(q), i, j, a, len, s, id, p = 0, sample = q < 256 ? q : 256, top = -1, m, c = this.ctl, l, h, bk = null, nx = null;
    if (BUCKETS) { bk = BK || (BK = new Int32Array(4096)); nx = BKN || (BKN = new Int32Array(256)); bk.fill(-1); } else seen = new Map();
    for (i = 0; i < n; i++) {
      a = vals[i]; len = a.length;
      for (j = 0; j < len; j++) {
        s = a[j];
        if (typeof s !== 'string') return false;
        if (seen === null) {
          l = s.length; h = l ? ((l << 5) ^ s.charCodeAt(0) ^ (s.charCodeAt(l - 1) << 3)) & 4095 : 0;
          id = bk[h];
          while (id >= 0 && dict[id] !== s) id = nx[id];
          if (id >= 0) { if (p < sample && id > top) top = id; idx[p++] = id; continue; }
          if (dict.length < 256) { id = dict.length; dict.push(s); nx[id] = bk[h]; bk[h] = id; if (p < sample && id > top) top = id; idx[p++] = id; continue; }
          seen = new Map(); for (id = 0; id < dict.length; id++) seen.set(dict[id], id);
        }
        id = seen.get(s);
        if (id === undefined) {
          id = dict.length;
          if (id >= 65536 || (id > 4096 && id * 2 > p + 1)) return false;
          seen.set(s, id); dict.push(s);
        }
        if (p < sample && id > top) top = id;
        idx[p++] = id;
      }
    }
    m = dict.length;
    if (m < 2 || !((top + 1) * 2 <= sample || q <= 64)) return false;
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    if (m <= 256) idx = new Uint8Array(idx);
    if (!(this.picker && q >= ADAPT_MIN && this.dictCodes(idx, q, m, dict))) { c.u8(CT_STRD); c.varint(m); this.rawStrings(dict, m); this.blob(idx, 'dict-index'); }
    this.depth--;
    return true;
  };
  function varintLen(v) { var n = 1; while (v > 127) { v = Math.floor(v / 128); n++; } return n; }
  function patch5(b, at, v) { var i; for (i = 0; i < 4; i++) { b[at + i] = (v % 128) | 128; v = Math.floor(v / 128); } b[at + 4] = v; }
  // The columns of one list of same-shape records, each with its own key numbering, behind a directory of (control bytes, data bytes) per column
  // (written as 5-byte numbers filled in afterward) so a reader can skip to any column.
  Enc.prototype.dirColumns = function (cols, n, keys, path) {
    var st = this.dirStart(cols.length), j;
    for (j = 0; j < cols.length; j++) this.dirColumn(st, cols[j], n, keys, j, path);
    this.path = path;
  };
  Enc.prototype.dirStart = function (nk) {
    var c = this.ctl, dir, j;
    c.need(nk * 10 + 16); dir = c.p;
    for (j = 0; j < nk * 2; j++) { c.b[c.p++] = 128; c.b[c.p++] = 128; c.b[c.p++] = 128; c.b[c.p++] = 128; c.b[c.p++] = 0; }
    return dir;
  };
  Enc.prototype.dirColumn = function (dir, col, n, keys, j, path) {
    var st = this.dirColumnBegin(j, keys, path);
    this.column(col, n);
    this.dirColumnEnd(dir, st, j);
  };
  Enc.prototype.dirColumnBegin = function (j, keys, path) {
    var st = { c0: this.ctl.p, b0: this.blobs.pos(), saved: this.keys, j0: this.defer ? this.defer.jobs.length : 0 };
    this.keys = new Map();
    if (this.report) this.path = path + '.' + keys[j];
    return st;
  };
  Enc.prototype.dirColumnEnd = function (dir, st, j) {
    var c = this.ctl;
    this.keys = st.saved;
    patch5(c.b, dir + j * 10, c.p - st.c0); patch5(c.b, dir + j * 10 + 5, this.blobs.pos() - st.b0);
    if (this.defer) this.defer.dirs.push({ at: dir + j * 10, c0: st.c0, c1: c.p, b0: st.b0, b1: this.blobs.pos(), j0: st.j0, j1: this.defer.jobs.length });
  };
  Enc.prototype.fusedRecords = function (vals, n) {
    var c = this.ctl, keys = Object.keys(vals[0]), nk = keys.length, cols, j, path = this.path;
    if (nk === 0 || nk > MAX_FUSED_KEYS) return false;
    cols = splitColumns(function (types) { return fusedExtractor(keys, types); }, 'R' + JSON.stringify(keys), vals[0], keys, vals, n);
    if (!cols) return false;
    c.u8(CT_RECORDS); c.varint(1); c.varint(nk);
    for (j = 0; j < nk; j++) { if (wellFormed(keys[j])) { c.u8(0); c.str(keys[j]); } else { c.u8(1); this.str16(keys[j]); } }
    this.dirColumns(cols, n, keys, path);
    if (!this.defer || !this.defer.local) giveF64(cols);                  // packAsync on the page reads these columns again after a yield: another pack must not get them meanwhile
    giveArr(cols);
    return true;
  };
  // refs: true. Objects are numbered in the order they are written. A column whose values are all objects written before is just their numbers;
  // a column of flat records (every value a number, text, boolean, null or undefined, an object written before, or a plain flat object or array; none of the records written before or twice) is stored as columns, the records numbered one after another.
  Enc.prototype.refColumn = function (vals, n) {
    var ids = new Float64Array(n), i, id;
    for (i = 0; i < n; i++) { id = this.seen.get(vals[i]); if (id === undefined) return false; ids[i] = id; }
    this.ctl.u8(CT_REFS); this.column(ids, n);
    return true;
  };
  function flatContainer(v) {                          // an array or plain object holding only numbers, text, booleans, null, undefined or bigints
    var p, x, t, i;
    if (Array.isArray(v)) {
      for (i = 0; i < v.length; i++) { x = v[i]; t = typeof x; if ((t === 'object' && x !== null) || t === 'function' || t === 'symbol') return false; }
      return true;
    }
    if (Object.getPrototypeOf(v) !== OP) return false;
    for (p in v) { x = v[p]; t = typeof x; if ((t === 'object' && x !== null) || t === 'function' || t === 'symbol') return false; }
    return true;
  }
  // One pass over the records: checks each (same keys in the same order, none written before or twice) and splits it into columns; the records are numbered as they pass
  // (the caller takes the numbers back if it returns -1). Values that are objects must be ones written before (not siblings) or plain and flat (collected in `nested`).
  function refSplitter(keys) {
    var sig = 'g' + JSON.stringify(keys), f = GEN_CACHE[sig], j, src, nk = keys.length;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var r=[],i,o,k,p,v,t,id;';
      for (j = 0; j < nk; j++) src += 'var c' + j + '=new Array(n);r.push(c' + j + ');';
      src += 'for(i=0;i<n;i++){o=rows[i];if(typeof o!=="object"||o===null||Object.getPrototypeOf(o)!==OP||seen.has(o)){H.done=i;return -1;}seen.set(o,seen.size);H.done=i+1;k=0;for(p in o){if(p!==keys[k++])return -1;}if(k!==' + nk + ')return -1;';
      for (j = 0; j < nk; j++) {
        src += 'v=o[' + JSON.stringify(keys[j]) + '];c' + j + '[i]=v;t=typeof v;';
        src += 'if(t==="object"||t==="function"||t==="symbol"){if(t!=="object")return -1;if(v!==null){id=seen.get(v);if(id===undefined){if(!flat(v))return -1;nested.push(v);}else if(id>=base)return -1;}}';
      }
      src += '}return r;';
      f = new Function('rows', 'n', 'keys', 'OP', 'seen', 'base', 'nested', 'flat', 'H', src);
    } else {
      f = function (rows, n, ks, OPp, seen, base, nested, flat, H) {
        var r = [], i, jj, o, k, p, v, t, id;
        for (jj = 0; jj < nk; jj++) r.push(new Array(n));
        for (i = 0; i < n; i++) {
          o = rows[i];
          if (typeof o !== 'object' || o === null || Object.getPrototypeOf(o) !== OPp || seen.has(o)) { H.done = i; return -1; }
          seen.set(o, seen.size); H.done = i + 1; k = 0;
          for (p in o) { if (p !== ks[k++]) return -1; }
          if (k !== nk) return -1;
          for (jj = 0; jj < nk; jj++) {
            v = o[ks[jj]]; r[jj][i] = v; t = typeof v;
            if (t === 'object' || t === 'function' || t === 'symbol') { if (t !== 'object') return -1; if (v !== null) { id = seen.get(v); if (id === undefined) { if (!flat(v)) return -1; nested.push(v); } else if (id >= base) return -1; } }
          }
        }
        return r;
      };
    }
    genStore(sig, f);
    return f;
  }
  Enc.prototype.refRecords = function (vals, n) {
    var keys = Object.keys(vals[0]), nk = keys.length, i, j, id, c = this.ctl, seen = this.seen, nested = [], base = seen.size, H = { done: 0 }, cols, path = this.path, ok;
    if (nk === 0 || nk > MAX_FUSED_KEYS) return false;
    cols = refSplitter(keys)(vals, n, keys, OP, seen, base, nested, flatContainer, H);
    ok = typeof cols !== 'number';
    if (ok) for (i = 0; i < nested.length; i++) { id = seen.get(nested[i]); if (id !== undefined && id >= base) { ok = false; break; } }    // a record that holds another record of this list could not be built in one go
    if (!ok) { for (i = 0; i < H.done; i++) seen.delete(vals[i]); return false; }
    c.u8(CT_REFRECS); c.varint(1); c.varint(nk);
    for (j = 0; j < nk; j++) { if (wellFormed(keys[j])) { c.u8(0); c.str(keys[j]); } else { c.u8(1); this.str16(keys[j]); } }
    this.dirColumns(cols, n, keys, path);
    return true;
  };
  Enc.prototype.records = function (vals, n) {
    var c = this.ctl, i, j, m, o, keys, list, shapes = [], byLen = [], sh, last = null, lk, shapeOf = null, nk, same;
    for (i = 0; i < n; i++) {
      o = vals[i]; keys = Object.keys(o);
      if (last !== null && keys.length === last.keys.length) {
        same = true; lk = last.keys;
        for (j = 0; j < lk.length; j++) if (keys[j] !== lk[j]) { same = false; break; }
        if (same) { if (shapeOf) { shapeOf[i] = last.id; last.rows.push(o); } else last.count++; continue; }
      }
      list = byLen[keys.length]; sh = undefined;
      if (list === undefined) list = byLen[keys.length] = [];
      else for (m = 0; m < list.length; m++) {                                    // a layout seen before: compare the names one by one (no joined text per row)
        lk = list[m].keys;
        for (j = 0; j < lk.length; j++) if (keys[j] !== lk[j]) break;
        if (j === lk.length) { sh = list[m]; break; }
      }
      if (sh === undefined) {
        if (shapes.length >= (this.mode === 'small' ? MAX_SHAPES : MAX_SHAPES_FAST)) { if (this.mode !== 'small' && this.shapedRows(vals, n)) return; this.any(vals, n); return; }   // small mode takes up to 64 layouts: much smaller for sparse optional fields, but slower to start (balanced and fast keep 16)
        sh = { id: shapes.length, keys: keys, rows: [], count: 0 }; list.push(sh); shapes.push(sh);
        if (shapes.length === 2 && !shapeOf) {                                  // a second shape appeared: go back and number the earlier rows
          shapeOf = new Uint8Array(n); shapes[0].rows = new Array(shapes[0].count); for (j = 0; j < i; j++) shapes[0].rows[j] = vals[j];
        }
      }
      if (shapeOf) { shapeOf[i] = sh.id; sh.rows.push(o); } else sh.count++;
      last = sh;
    }
    c.u8(CT_RECORDS); c.varint(shapes.length);
    for (i = 0; i < shapes.length; i++) {
      sh = shapes[i]; nk = sh.keys.length; c.varint(nk);
      for (j = 0; j < nk; j++) { if (wellFormed(sh.keys[j])) { c.u8(0); c.str(sh.keys[j]); } else { c.u8(1); this.str16(sh.keys[j]); } }
    }
    if (shapes.length > 1) this.blob(shapeOf, 'shape-index');
    for (i = 0; i < shapes.length; i++) {
      sh = shapes[i]; var rows = shapeOf ? sh.rows : vals, cnt = rows.length;
      if (shapes.length > 1) c.varint(cnt);
      var cols = (cnt < 1024 && shapes.length > MAX_SHAPES_FAST ? extractorPlain(sh.keys) : extractor(sh.keys))(rows, cnt), path = this.path;     // many small layouts: no generated function for each (making 64 of them costs more than it saves)
      if (shapes.length === 1) this.dirColumns(cols, cnt, sh.keys, path);
      else for (j = 0; j < sh.keys.length; j++) {
        if (this.report) this.path = path + '.' + sh.keys[j];
        if (cnt > 0) this.column(cols[j], cnt);
      }
      this.path = path;
    }
  };

  // ---- generated helpers (new Function when allowed; otherwise plain loops that do the same)
  function extractorPlain(keys) {
    return function (rows, n) {
      var r = [], i, jj, o, nk = keys.length;
      for (jj = 0; jj < nk; jj++) r.push(new Array(n));
      for (i = 0; i < n; i++) { o = rows[i]; for (jj = 0; jj < nk; jj++) r[jj][i] = o[keys[jj]]; }
      return r;
    };
  }
  function extractor(keys) {
    var sig = 'x' + JSON.stringify(keys), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var r=[],i,o;';
      for (j = 0; j < keys.length; j++) src += 'var c' + j + '=new Array(n);r.push(c' + j + ');';
      src += 'for(i=0;i<n;i++){o=rows[i];';
      for (j = 0; j < keys.length; j++) src += 'c' + j + '[i]=o[' + JSON.stringify(keys[j]) + '];';
      src += '}return r;';
      f = new Function('rows', 'n', src);
    } else {
      f = function (rows, n) {
        var r = [], i, jj, o;
        for (jj = 0; jj < keys.length; jj++) r.push(new Array(n));
        for (i = 0; i < n; i++) { o = rows[i]; for (jj = 0; jj < keys.length; jj++) r[jj][i] = o[keys[jj]]; }
        return r;
      };
    }
    genStore(sig, f);
    return f;
  }
  function extractorSlice(keys) {                                        // extractor() for rows from..to into columns made beforehand
    var sig = 'y' + keys.join('\u0001'), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL && keys.length) {
      src = 'var i,o';
      for (j = 0; j < keys.length; j++) src += ',c' + j + '=cols[' + j + ']';
      src += ';for(i=from;i<to;i++){o=rows[i];';
      for (j = 0; j < keys.length; j++) src += 'c' + j + '[i]=o[' + JSON.stringify(keys[j]) + '];';
      f = new Function('rows', 'from', 'to', 'cols', src + '}');
    } else {
      f = function (rows, from, to, cols) { for (var i = from, jj, o; i < to; i++) { o = rows[i]; for (jj = 0; jj < keys.length; jj++) cols[jj][i] = o[keys[jj]]; } };
    }
    genStore(sig, f);
    return f;
  }
  // One pass over rows that all have the same plain-object layout: checks each row and splits it into one column per key.
  // Keys whose first value is a number go straight into a Float64Array (no boxed numbers, nothing for the collector to scan);
  // 'types' says which ('n' number, 'a' any). Returns the columns, -1 when a row does not fit, or -(2 + j) when key j held a non-number.
  function typesFor(first, keys, learned) {
    var t = learned ? learned.slice() : [], j;
    if (!learned) for (j = 0; j < keys.length; j++) t.push(typeof first[keys[j]] === 'number' ? 'n' : 'a');
    return t;
  }
  // fixed-arity record splitters for pages that forbid generated code: one function per number of fields (1 to 16), rows from..to, columns filled in place; 0, -1 or -(2 + j)
  var FIXED_FUSE = [null,
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==1)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==2)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==3)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==4)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==5)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==6)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==7)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==8)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==9)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==10)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==11)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n',k11=ks[11],c11=cols[11],n11=ty[11]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==12)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;v=o[k11];if(n11&&typeof v!=='number')return -13;c11[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n',k11=ks[11],c11=cols[11],n11=ty[11]==='n',k12=ks[12],c12=cols[12],n12=ty[12]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==13)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;v=o[k11];if(n11&&typeof v!=='number')return -13;c11[i]=v;v=o[k12];if(n12&&typeof v!=='number')return -14;c12[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n',k11=ks[11],c11=cols[11],n11=ty[11]==='n',k12=ks[12],c12=cols[12],n12=ty[12]==='n',k13=ks[13],c13=cols[13],n13=ty[13]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==14)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;v=o[k11];if(n11&&typeof v!=='number')return -13;c11[i]=v;v=o[k12];if(n12&&typeof v!=='number')return -14;c12[i]=v;v=o[k13];if(n13&&typeof v!=='number')return -15;c13[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n',k11=ks[11],c11=cols[11],n11=ty[11]==='n',k12=ks[12],c12=cols[12],n12=ty[12]==='n',k13=ks[13],c13=cols[13],n13=ty[13]==='n',k14=ks[14],c14=cols[14],n14=ty[14]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==15)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;v=o[k11];if(n11&&typeof v!=='number')return -13;c11[i]=v;v=o[k12];if(n12&&typeof v!=='number')return -14;c12[i]=v;v=o[k13];if(n13&&typeof v!=='number')return -15;c13[i]=v;v=o[k14];if(n14&&typeof v!=='number')return -16;c14[i]=v;}return 0;},
    function(rows,from,to,ks,ty,cols){var i,o,q,p,v,k0=ks[0],c0=cols[0],n0=ty[0]==='n',k1=ks[1],c1=cols[1],n1=ty[1]==='n',k2=ks[2],c2=cols[2],n2=ty[2]==='n',k3=ks[3],c3=cols[3],n3=ty[3]==='n',k4=ks[4],c4=cols[4],n4=ty[4]==='n',k5=ks[5],c5=cols[5],n5=ty[5]==='n',k6=ks[6],c6=cols[6],n6=ty[6]==='n',k7=ks[7],c7=cols[7],n7=ty[7]==='n',k8=ks[8],c8=cols[8],n8=ty[8]==='n',k9=ks[9],c9=cols[9],n9=ty[9]==='n',k10=ks[10],c10=cols[10],n10=ty[10]==='n',k11=ks[11],c11=cols[11],n11=ty[11]==='n',k12=ks[12],c12=cols[12],n12=ty[12]==='n',k13=ks[13],c13=cols[13],n13=ty[13]==='n',k14=ks[14],c14=cols[14],n14=ty[14]==='n',k15=ks[15],c15=cols[15],n15=ty[15]==='n';for(i=from;i<to;i++){o=rows[i];if(typeof o!=='object'||o===null||Object.getPrototypeOf(o)!==OP)return -1;q=0;for(p in o){if(p!==ks[q++])return -1;}if(q!==16)return -1;v=o[k0];if(n0&&typeof v!=='number')return -2;c0[i]=v;v=o[k1];if(n1&&typeof v!=='number')return -3;c1[i]=v;v=o[k2];if(n2&&typeof v!=='number')return -4;c2[i]=v;v=o[k3];if(n3&&typeof v!=='number')return -5;c3[i]=v;v=o[k4];if(n4&&typeof v!=='number')return -6;c4[i]=v;v=o[k5];if(n5&&typeof v!=='number')return -7;c5[i]=v;v=o[k6];if(n6&&typeof v!=='number')return -8;c6[i]=v;v=o[k7];if(n7&&typeof v!=='number')return -9;c7[i]=v;v=o[k8];if(n8&&typeof v!=='number')return -10;c8[i]=v;v=o[k9];if(n9&&typeof v!=='number')return -11;c9[i]=v;v=o[k10];if(n10&&typeof v!=='number')return -12;c10[i]=v;v=o[k11];if(n11&&typeof v!=='number')return -13;c11[i]=v;v=o[k12];if(n12&&typeof v!=='number')return -14;c12[i]=v;v=o[k13];if(n13&&typeof v!=='number')return -15;c13[i]=v;v=o[k14];if(n14&&typeof v!=='number')return -16;c14[i]=v;v=o[k15];if(n15&&typeof v!=='number')return -17;c15[i]=v;}return 0;}];
  var KEYS_CHECK = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent || '');   // measured: Firefox 158 split 0.79-0.86x with Object.keys; Chromium 156 1.1-1.2x slower, so for-in there
  function fusedExtractor(keys, types) {
    var sig = 'f' + JSON.stringify(keys) + types.join(''), f = GEN_CACHE[sig], j, src, nk = keys.length;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var r=[],i,o,k,p,v;';
      for (j = 0; j < nk; j++) src += 'var c' + j + '=' + (types[j] === 'n' ? 'T(n)' : 'A(n)') + ';r.push(c' + j + ');';
      if (KEYS_CHECK) src += 'for(p in OP)return -1;var ks;';      // Firefox: Object.keys is the faster key check; it lists what for-in lists while Object.prototype has nothing enumerable (checked here)
      src += 'for(i=0;i<n;i++){o=rows[i];if(typeof o!=="object"||o===null||Object.getPrototypeOf(o)!==OP)return -1;';
      src += KEYS_CHECK ? 'ks=Object.keys(o);if(ks.length!==' + nk + ')return -1;for(k=0;k<' + nk + ';k++)if(ks[k]!==keys[k])return -1;' : 'k=0;for(p in o){if(p!==keys[k++])return -1;}if(k!==' + nk + ')return -1;';
      for (j = 0; j < nk; j++) {
        if (types[j] === 'n') src += 'v=o[' + JSON.stringify(keys[j]) + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[i]=v;';
        else src += 'c' + j + '[i]=o[' + JSON.stringify(keys[j]) + '];';
      }
      src += '}return r;';
      f = new Function('rows', 'n', 'keys', 'OP', 'T', 'A', src);
      f = (function (g) { return function (rows, n, ks) { return g(rows, n, ks, OP, takeF64, takeArr); }; })(f);
    } else if (FIXED_FUSE[nk]) {
      f = function (rows, n, ks) {
        var r = [], jj, c;
        for (jj = 0; jj < nk; jj++) r.push(types[jj] === 'n' ? takeF64(n) : new Array(n));
        c = FIXED_FUSE[nk](rows, 0, n, ks, types, r);
        return c === 0 ? r : c;
      };
    } else {
      f = function (rows, n, ks) {
        var r = [], i, jj, o, k, p, v;
        for (jj = 0; jj < nk; jj++) r.push(types[jj] === 'n' ? takeF64(n) : new Array(n));
        for (i = 0; i < n; i++) {
          o = rows[i];
          if (typeof o !== 'object' || o === null || Object.getPrototypeOf(o) !== OP) return -1;
          k = 0; for (p in o) { if (p !== ks[k++]) return -1; }
          if (k !== nk) return -1;
          for (jj = 0; jj < nk; jj++) { v = o[ks[jj]]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); r[jj][i] = v; }
        }
        return r;
      };
    }
    genStore(sig, f);
    return f;
  }
  // rows that are all arrays of exactly k items: one column per position, same conventions as fusedExtractor
  function tupleSplitter(k, types) {
    var sig = 't' + k + types.join(''), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var r=[],i,a,v;';
      for (j = 0; j < k; j++) src += 'var c' + j + '=' + (types[j] === 'n' ? 'T(n)' : 'new Array(n)') + ';r.push(c' + j + ');';
      src += 'for(i=0;i<n;i++){a=rows[i];if(!Array.isArray(a)||a.length!==' + k + ')return -1;';
      for (j = 0; j < k; j++) {
        if (types[j] === 'n') src += 'v=a[' + j + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[i]=v;';
        else src += 'c' + j + '[i]=a[' + j + '];';
      }
      src += '}return r;';
      f = new Function('rows', 'n', 'T', src);
      f = (function (g) { return function (rows, n) { return g(rows, n, takeF64b); }; })(f);
    } else {
      f = function (rows, n) {
        var r = [], i, jj, a, v;
        for (jj = 0; jj < k; jj++) r.push(types[jj] === 'n' ? new Float64Array(n) : new Array(n));
        for (i = 0; i < n; i++) {
          a = rows[i]; if (!Array.isArray(a) || a.length !== k) return -1;
          for (jj = 0; jj < k; jj++) { v = a[jj]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); r[jj][i] = v; }
        }
        return r;
      };
    }
    genStore(sig, f);
    return f;
  }
  function firstNonEmpty(vals, n) { var i = 0; while (i < n && vals[i].length === 0) i++; return i; }
  function tupleIdx(k) { var r = [], j; for (j = 0; j < k; j++) r.push(j); return r; }
  // rows are arrays of tuples of k items: every tuple of every row, in order, split into one column per position
  function tupleFlattener(k, types) {
    var sig = 'u' + k + types.join(''), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var r=[],i,m,a,t,v,q=0,len;';
      for (j = 0; j < k; j++) src += 'var c' + j + '=' + (types[j] === 'n' ? 'T(total)' : 'new Array(total)') + ';r.push(c' + j + ');';     // number columns from the pool (handed back by fusedArrays)
      src += 'for(i=0;i<n;i++){a=rows[i];len=a.length;for(m=0;m<len;m++){t=a[m];if(!Array.isArray(t)||t.length!==' + k + ')return -1;';
      for (j = 0; j < k; j++) {
        if (types[j] === 'n') src += 'v=t[' + j + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[q]=v;';
        else src += 'c' + j + '[q]=t[' + j + '];';
      }
      src += 'q++;}}return r;';
      f = new Function('rows', 'n', 'keys', 'total', 'T', src);
      f = (function (g) { return function (rows, n, ks, total) { return g(rows, n, ks, total, takeF64b); }; })(f);
    } else {
      f = function (rows, n, ks, total) {
        var r = [], i, m, jj, a, t, v, q = 0, len;
        for (jj = 0; jj < k; jj++) r.push(types[jj] === 'n' ? takeF64b(total) : new Array(total));
        for (i = 0; i < n; i++) {
          a = rows[i]; len = a.length;
          for (m = 0; m < len; m++) {
            t = a[m]; if (!Array.isArray(t) || t.length !== k) return -1;
            for (jj = 0; jj < k; jj++) { v = t[jj]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); r[jj][q] = v; }
            q++;
          }
        }
        return r;
      };
    }
    genStore(sig, f);
    return f;
  }
  var LEARNED = {};                                         // per layout: which positions turned out not to be plain numbers
  function splitColumns(make, sig, first, keys, vals, n, total) {  // runs an extractor, demoting a key to 'any' each time it meets a non-number; null when the rows do not fit
    var types = typesFor(first, keys, LEARNED[sig]), r, tries = 0;
    for (;;) {
      r = make(types)(vals, n, keys, total);
      if (typeof r !== 'number') { LEARNED[sig] = types; return r; }
      if (r === -1 || ++tries > keys.length) return null;
      types[-r - 2] = 'a';
    }
  }

  // builds rows from columns. Each column is described by [a, d, mode]: 0 a[i], 1 a[i] === 1, 2 d[a[i]], 3 d (a constant)
  function builder(keys, modes) {
    var sig = 'b' + JSON.stringify(keys) + '\u0002' + modes.join(''), f = GEN_CACHE[sig], j, src, expr, pk;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var out=new Array(n),i;for(i=0;i<n;i++){out[i]={';
      for (j = 0; j < keys.length; j++) {
        expr = modes[j] === 0 ? 'a' + j + '[i]' : modes[j] === 1 ? '(a' + j + '[i]===1)' : modes[j] === 2 ? 'd' + j + '[a' + j + '[i]]' : 'd' + j;
        pk = keys[j] === '__proto__' ? '["__proto__"]' : JSON.stringify(keys[j]);
        src += (j ? ',' : '') + pk + ':' + expr;
      }
      src += '};}return out;';
      var params = ['n'];
      for (j = 0; j < keys.length; j++) { params.push('a' + j); params.push('d' + j); }
      f = new Function(params.join(','), src);
    } else {
      f = function (n) {
        var out = new Array(n), i, jj, o, m;
        for (i = 0; i < n; i++) {
          o = {};
          for (jj = 0; jj < keys.length; jj++) {
            m = modes[jj]; var a = arguments[1 + jj * 2], d = arguments[2 + jj * 2];
            define(o, keys[jj], m === 0 ? a[i] : m === 1 ? a[i] === 1 : m === 2 ? d[a[i]] : d);
          }
          out[i] = o;
        }
        return out;
      };
    }
    genStore(sig, f);
    return f;
  }
  // Rows without generated code (a page that forbids new Function): one plain function per number of fields, 1 to 16, each setting its keys in a fixed order. Measured against a loop over the
  // keys (what this was before): opens 1.5 to 3x faster in Firefox, WebKitGTK and GNOME Web, a tie to 1.2x in Chromium. (Computed keys in the literal were tried: fast in Firefox, 3x slower in Chromium.)
  var FIXED_ROWS = [null,
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0];for(i=from;i<to;i++){r={};r[k0]=c0[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10],k11=k[11],c11=c[11];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];r[k11]=c11[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10],k11=k[11],c11=c[11],k12=k[12],c12=c[12];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];r[k11]=c11[i];r[k12]=c12[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10],k11=k[11],c11=c[11],k12=k[12],c12=c[12],k13=k[13],c13=c[13];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];r[k11]=c11[i];r[k12]=c12[i];r[k13]=c13[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10],k11=k[11],c11=c[11],k12=k[12],c12=c[12],k13=k[13],c13=c[13],k14=k[14],c14=c[14];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];r[k11]=c11[i];r[k12]=c12[i];r[k13]=c13[i];r[k14]=c14[i];out[i]=r;}},
    function(out,from,to,k,c){var i,r,k0=k[0],c0=c[0],k1=k[1],c1=c[1],k2=k[2],c2=c[2],k3=k[3],c3=c[3],k4=k[4],c4=c[4],k5=k[5],c5=c[5],k6=k[6],c6=c[6],k7=k[7],c7=c[7],k8=k[8],c8=c[8],k9=k[9],c9=c[9],k10=k[10],c10=c[10],k11=k[11],c11=c[11],k12=k[12],c12=c[12],k13=k[13],c13=c[13],k14=k[14],c14=c[14],k15=k[15],c15=c[15];for(i=from;i<to;i++){r={};r[k0]=c0[i];r[k1]=c1[i];r[k2]=c2[i];r[k3]=c3[i];r[k4]=c4[i];r[k5]=c5[i];r[k6]=c6[i];r[k7]=c7[i];r[k8]=c8[i];r[k9]=c9[i];r[k10]=c10[i];r[k11]=c11[i];r[k12]=c12[i];r[k13]=c13[i];r[k14]=c14[i];r[k15]=c15[i];out[i]=r;}}
  ];
  var STREAM_LAZY_ROWS = 131072;      // stream: lists up to this many rows take the plain path (no gain from pages, and it is faster)
  function pageCols(cols, a, z) {                                    // rows a..z-1 of every column as plain arrays that start at 0, so a page of rows is made by the same row builders as a whole list
    var res = new Array(cols.length), j, i, c, m, o, x, d;
    for (j = 0; j < cols.length; j++) {
      c = cols[j]; m = c.mode; x = c.a; d = c.d;
      if (m === 0) { res[j] = Array.isArray(x) ? x.slice(a, z) : x.subarray(a, z); continue; }
      o = new Array(z - a);
      if (m === 1) for (i = a; i < z; i++) o[i - a] = x[i] === 1;
      else if (m === 2) for (i = a; i < z; i++) o[i - a] = d[x[i]];
      else if (m === 3) for (i = a; i < z; i++) o[i - a] = d;
      else for (i = a; i < z; i++) o[i - a] = c.get(i);
      res[j] = o;
    }
    return res;
  }
  function plainCol(col) { return col.mode === 0 ? col.a : col.full(); }
  function fixedRows(out, from, to, keys, cols) {
    var f = FIXED_ROWS[keys.length], i, j, r, nk = keys.length;
    if (f && keys.indexOf('__proto__') < 0) { f(out, from, to, keys, cols); return; }
    for (i = from; i < to; i++) { r = {}; for (j = 0; j < nk; j++) define(r, keys[j], cols[j][i]); out[i] = r; }
  }
  function define(o, k, v) { if (k === '__proto__') Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true }); else o[k] = v; }

  // ================================================================ reader
  var RESERVED = {};                                 // stands in the reference list for a record that is not built yet
  function Dec(ctl, blobs, opts) {
    this.c = ctl; this.bl = blobs; this.keys = []; this.depth = 0; this.refs = null; this.ver = JSO_VERSION;
    this.budget = opts && opts.maxItems !== undefined ? opts.maxItems : DEFAULT_MAX_ITEMS;
    this.wasm = opts && opts.wasm === false ? false : undefined;
  }
  Dec.prototype.spend = function (n) { this.budget -= n; if (this.budget < 0) jfail('the data asks for more than maxItems values; pass a bigger maxItems if it is yours'); };
  Dec.prototype.blob = function (Ctor, n, into) {                       // into: a typed array of n the caller keeps; a packed piece is unpacked straight into it instead of into fresh memory
    var b = this.bl, kind = b.u8(), len, t, u;
    if (kind === 0 || kind === 2) return rawGet(b, Ctor, n);
    if (kind !== 1) jfail('bad blob');
    len = b.varint(); u = b.take(len);
    t = MC.unpack(u, into && into.constructor === Ctor && into.length === n ? { maxSize: n * Ctor.BYTES_PER_ELEMENT + 64, wasm: this.wasm, into: into } : { maxSize: n * Ctor.BYTES_PER_ELEMENT + 64, wasm: this.wasm });
    if (!(t instanceof Ctor) || t.length !== n) jfail('a packed column has the wrong size');
    return t;
  };
  var BG = [], bgOn = false;                                       // pieces still to open behind the reads of all windowed columns: one timer, 3 ms of work per turn, columns in turn
  function bgRun() {
    var t0 = performance.now(), i = 0, more;
    while (BG.length && performance.now() - t0 < 3) { i = i % BG.length; more = BG[i](); if (more) i++; else BG.splice(i, 1); }
    if (BG.length) setTimeout(bgRun, 0); else bgOn = false;
  }
  function bgAdd(f) { BG.push(f); if (!bgOn) { bgOn = true; setTimeout(bgRun, 0); } }
  Dec.prototype.blobWindows = function (Ctor, n, base, scale) {           // a packed blob of several pieces (MC.view) opened without decoding: the reader of a number column as the picker's windows (block(b), all()); null: one piece or not packed
    var b = this.bl, p0 = b.p, kind, len, u, mv, per, out, done, i, self = this;
    if (b.u8() !== 1) { b.p = p0; return null; }
    len = b.varint(); u = b.take(len);
    try { mv = MC.view(u, { maxSize: n * Ctor.BYTES_PER_ELEMENT + 64, wasm: this.wasm }); } catch (err) { jfail('a packed column is damaged'); }
    if (mv.chunks < 2 || mv.chunkBytes > 131072 || mv.size !== n * Ctor.BYTES_PER_ELEMENT || mv.chunkBytes % Ctor.BYTES_PER_ELEMENT) { b.p = p0; return null; }
    per = mv.chunkBytes / Ctor.BYTES_PER_ELEMENT; done = new Uint8Array(mv.chunks);
    if (scale) out = new Float64Array(n);                                                              // decimals: each value is the whole number over the scale
    else if (base === 0) out = new Ctor(n);                                                            // no base to add: each piece is unpacked straight into place
    else out = Ctor !== Uint32Array && base >= -2147483648 && base + 65535 <= 2147483647 ? new Int32Array(n) : new Float64Array(n);
    function dec(k) {
      var c2 = Math.min(per, n - k * per), t, j, o = k * per, bpe = Ctor.BYTES_PER_ELEMENT;
      if (base === 0 && !scale) { mv.read(k, new Uint8Array(out.buffer, out.byteOffset + o * bpe, c2 * bpe)); done[k] = 1; return; }
      t = mv.read(k);
      if (t.length !== c2 * bpe) jfail('a packed column has the wrong size');
      t = new Ctor(t.buffer, t.byteOffset, c2);
      if (scale) for (j = 0; j < c2; j++) out[o + j] = (t[j] + base) / scale; else for (j = 0; j < c2; j++) out[o + j] = t[j] + base;
      done[k] = 1;
    }
    var kicked = false, nextBg = 0;
    function stepBg() {
      if (nextBg < mv.chunks) { if (!done[nextBg]) dec(nextBg); nextBg++; }
      if (nextBg >= mv.chunks) { if (wr && wr.settle) wr.settle(); return false; }                              // every piece is open: the column becomes a plain array, as one read whole is
      return true;
    }       // one piece; false when no more
    var wr = null;
    return { n: n, c: per, out: out, setReader: function (r) { wr = r; },
      block: function (k) { if (!done[k]) dec(k); if (!kicked && typeof setTimeout === 'function') { kicked = true; bgAdd(stepBg); } },
      all: function () { var k; for (k = 0; k < mv.chunks; k++) if (!done[k]) dec(k); return out; } };
  };
  Dec.prototype.str16 = function () {
    var n = this.c.varint(), u;
    this.spend(n); u = this.blob(Uint16Array, n);
    return codesToString(u);
  };
  function codesToString(u) { var s = '', i, n = u.length; for (i = 0; i < n; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(n, i + 8192))); return s; }
  Dec.prototype.keyName = function () {
    var id = this.c.varint(), k;
    if (id > 0) { if (id > this.keys.length) jfail('bad key reference'); return this.keys[id - 1]; }
    k = this.c.u8() === 0 ? this.c.str() : this.str16();
    this.keys.push(k); return k;
  };
  Dec.prototype.value = function () {
    var c = this.c, tag = c.u8(), n, i, r, k, v;
    switch (tag) {
      case T_UNDEF: return undefined;
      case T_NULL: return null;
      case T_FALSE: return false;
      case T_TRUE: return true;
      case T_INT: return c.zigzag();
      case T_F64: return c.f64();
      case T_STR: return c.str();
      case T_STR16: return this.str16();
      case T_BIGINT: return BigInt(c.str());
      case T_DATE: r = new Date(c.f64()); if (this.refs) this.refs.push(r); return r;
      case T_REF: i = c.varint(); if (!this.refs || i >= this.refs.length || this.refs[i] === RESERVED) jfail('bad reference'); return this.refs[i];
    }
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    switch (tag) {
      case T_ARR:
        n = c.varint(); this.spend(n); r = new Array(n); if (this.refs) this.refs.push(r);
        for (i = 0; i < n; i++) r[i] = this.value();
        break;
      case T_COLS:
        n = c.varint(); this.spend(n);
        if (this.refs) {                                              // the array exists (and can be referred to) before its values are restored
          r = new Array(n); this.refs.push(r);
          k = this.column(n);
          for (i = 0; i < n; i++) r[i] = k.get(i);
        } else r = this.column(n).full();
        break;
      case T_OBJ: case T_OBJ0:
        n = c.varint(); this.spend(n); r = tag === T_OBJ0 ? Object.create(null) : {}; if (this.refs) this.refs.push(r);
        for (i = 0; i < n; i++) { k = this.keyName(); v = this.value(); define(r, k, v); }
        break;
      case T_TYPED:
        k = c.u8(); n = c.varint(); this.spend(n);
        if (k >= TYPED_CTORS.length) jfail('unsupported typed array');
        r = this.typed(k, n); if (this.refs) this.refs.push(r);
        break;
      case T_TYPEDA:
        var tk = c.u8(), tm; n = c.varint(); tm = c.varint(); this.spend(n);
        if (tk > 1) jfail('bad adaptive array');
        var ta = this.bl.take(tm);
        if (!PK.available()) jfail('this file stores a number array with the number picker, which needs a little-endian machine');
        if (this.pages) { if (tk) ta = MC.unpack(ta, { maxSize: tm * 64 + n * 16 + 4096, wasm: this.wasm }); try { PK.eachPage(ta, n, this.pages, this.wasm); } catch (err) { if (err && err.pageFn) throw err.pageFn; jfail('an adaptive number array is damaged'); } this.pages = null; r = PAGED; break; }
        try { if (tk) ta = MC.unpack(ta, { maxSize: tm * 64 + n * 16 + 4096, wasm: this.wasm }); r = PK.unpack(ta, n, this.wasm, this.into); } catch (err) { jfail('an adaptive number array is damaged'); }
        if (!(r instanceof Float64Array) || r.length !== n) jfail('an adaptive number array is damaged');
        if (r !== this.into && this.into instanceof Float64Array && this.into.length === n) { this.into.set(r); r = this.into; }      // a V3 array is read straight into it (3.0.7); the 2.x forms still copy
        this.into = null;
        if (this.refs) this.refs.push(r);
        break;
      case T_ABUF: n = c.varint(); this.spend(n); r = this.blob(Uint8Array, n).buffer; if (this.refs) this.refs.push(r); break;
      case T_MAP:
        n = c.varint(); this.spend(n); r = new Map(); if (this.refs) this.refs.push(r);
        var ks = this.items(n), vs = this.items(n);
        for (i = 0; i < n; i++) r.set(ks[i], vs[i]);
        break;
      case T_SET:
        n = c.varint(); this.spend(n); r = new Set(); if (this.refs) this.refs.push(r);
        var xs = this.items(n); for (i = 0; i < n; i++) r.add(xs[i]);
        break;
      case T_REGEX: r = new RegExp(c.str(), c.str()); if (this.refs) this.refs.push(r); break;
      default: jfail('unknown tag ' + tag);
    }
    this.depth--;
    return r;
  };
  Dec.prototype.typed = function (kind, n) {
    var Ctor = TYPED_CTORS[kind], raw, t, into = this.into;
    this.into = null;                                                   // only the first typed array (the whole value) may use the caller's array
    if (kind === 0) return this.blob(Uint8Array, n, into);
    if (kind === 1 || kind === 2) { raw = this.blob(Uint8Array, n); return new Ctor(raw.buffer, raw.byteOffset, n); }
    if (kind === 7 || kind === 8) return this.blob(Ctor, n, into);
    t = this.blob(kind === 3 || kind === 4 ? Uint16Array : Uint32Array, n, kind === 4 || kind === 6 ? into : null);
    return kind === 4 || kind === 6 ? t : new Ctor(t.buffer, t.byteOffset, n);
  };
  Dec.prototype.items = function (n) {
    var c = this.c, flag = c.u8(), i, r;
    if (flag === 1) return this.column(n).full();
    r = new Array(n); for (i = 0; i < n; i++) r[i] = this.value();
    return r;
  };

  // A column is returned as {n, mode, a, d}: mode 0 a[i] is the value, 1 a[i] === 1 is the value, 2 d[a[i]], 3 every value is d.
  // A top-level text column of a view (lazyText) is made by lazyCol and has t = 4, 5 or 6 and the same mode: 4 FSST codes decoded per row, 5 one decoded text with the row ends (a.big, a.off: a string is cut when asked for),
  // 6 a pattern whose strings are put together per row (a.row(i); the slots' numbers and lookup tables are kept for the memory report). The first reads cut one string each, so opening a page and reading a row or two stays cheap.
  // A column that keeps being read (a scan, a list on screen) is turned into its strings in one pass after n/32 reads (at least 32; not for columns over 16,384 rows, so no read waits for a long pass), because cutting them all in a tight loop costs about a third of cutting them one by one;
  // it then becomes a plain mode 0 column (t stays, for the memory report), so later reads cost what any column costs.
  // Modes 7 to 10 are for a nested column of a view (lazyNow): 7 records (an object made per row from its columns), 8 arrays (row ends plus one flat column), 9 tuples (an array made per row), 10 date-times (text made per row from the numbers);
  // a.row(i) makes the value. They are never turned into plain arrays (that would hold every object), so each read makes its own value.
  // full() gives a plain array of the values.
  var CHUNK_MIN = 400000;                            // opt-in chunks only for columns this long: below it the first read saves little and phones pay a few ms more in pack and unpack
  var WIN_MIN = 16384;                               // a column of fewer rows is just decoded whole
  function winRow(w, p, d) {                           // the reader of a number column (p: divisor, 0 for none) or dictionary column (d: the table) that decodes 8,192 numbers at a time
    var out = w.out, c = w.c, m = d ? d.length : 0, scaled = false, hits = 0, lim = w.n >> 9, r;
    r = {
      col: null,
      row: function (i) {
        var b = (i / c) | 0, v, x;
        if (++hits > lim && r.col) { x = r.col; if (d) { x.a = r.codes(); x.d = d; x.mode = 2; } else { x.a = r.all(); x.d = null; x.mode = 0; } x.t = 0; return d ? d[x.a[i]] : x.a[i]; }       // read often enough: the rest is decoded in one go and the column becomes a plain one (the reads after that cost what any column costs)
        w.block(b); v = out[i];
        if (d) { if (!(v >= 0 && v < m)) jfail('dictionary index out of range'); return d[v]; }
        return p && !scaled ? v / p : v;
      },
      all: function () {
        var i, n = w.n, r;
        w.all();
        if (d) { r = new Array(n); for (i = 0; i < n; i++) { if (!(out[i] >= 0 && out[i] < m)) jfail('dictionary index out of range'); r[i] = d[out[i]]; } return r; }
        if (p && !scaled) { for (i = 0; i < n; i++) out[i] = out[i] / p; scaled = true; }
        return out;
      },
      codes: function () {                              // a dictionary column as the table plus its small codes, the form a column read whole has
        var q, k, n = w.n, cd = new (m <= 256 ? Uint8Array : m <= 65536 ? Uint16Array : Uint32Array)(n);
        w.all();
        for (q = 0; q < n; q++) { k = out[q]; if (!(k >= 0 && k < m)) jfail('dictionary index out of range'); cd[q] = k; }
        return cd;
      },
      settle: function () { var x = r.col; if (x && !d && !p && x.mode === 11) { x.a = r.all(); x.d = null; x.mode = 0; x.t = 0; } },
      bytes: function () { return 64 + out.byteLength; }
    };
    return r;
  }
  function Col(n, mode, a, d) { this.n = n; this.mode = mode; this.a = a; this.d = d; this.t = 0; this.hits = 0; }
  Col.prototype.get = function (i) { var m = this.mode; return m === 0 ? this.a[i] : m === 1 ? this.a[i] === 1 : m === 2 ? this.d[this.a[i]] : m === 3 ? this.d : this.cut(i); };   // kept small on purpose: it is read once per value in every row builder and must stay inlinable
  function lazyCol(n, kind, a) { var c = new Col(n, kind, a, null); c.t = kind; return c; }
  Col.prototype.cut = function (i) {                                  // one string of a column that is not made yet
    var a = this.a, m = this.mode;
    if (m >= 7) return a.row(i);                                      // nested kinds and date-times: a value made per read
    if (this.n <= 16384 && ++this.hits > (this.n >> 5 > 32 ? this.n >> 5 : 32)) { this.fill(); return this.a[i]; }       // not for a column of more than 16,384 rows: making them all in one go would hold a slice of unpackAsync up
    return m === 5 ? a.big.substring(a.off[i], a.off[i + 1]) : m === 6 ? a.row(i) : fsGet(a, i);
  };
  Col.prototype.make = function () {                                  // a new array of all the strings of a column that is not made yet
    var n = this.n, a = this.a, out, i, big, off;
    if (this.mode === 11) return this.a.all();
    if (this.mode === 4) return fsAll(a, n);
    out = new Array(n);
    if (this.mode === 5) { big = a.big; off = a.off; for (i = 0; i < n; i++) out[i] = big.substring(off[i], off[i + 1]); }
    else for (i = 0; i < n; i++) out[i] = a.row(i);
    return out;
  };
  Col.prototype.fill = function () {                                  // keep the strings and let go of what only the cutting needed (row ends, numbers, codes); the big text stays, the cut strings are slices of it
    var out = this.make();
    this.d = this.mode === 5 ? { big: this.a.big, wide: this.a.wide } : null;
    this.a = out; this.mode = 0;
    return out;
  };
  Col.prototype.full = function () {
    var n = this.n, a = this.a, d = this.d, out, i, m = this.mode;
    if (m === 11) return a.all();
    if (m >= 4) return this.make();
    if (m === 0 && Array.isArray(a)) return this.t ? a.slice() : a;
    out = new Array(n);
    if (m === 0) {                                                   // one loop per kind of array, so each loop sees one type
      if (a instanceof Float64Array) for (i = 0; i < n; i++) out[i] = a[i];
      else if (a instanceof Int32Array) for (i = 0; i < n; i++) out[i] = a[i];
      else if (a instanceof Uint8Array) for (i = 0; i < n; i++) out[i] = a[i];
      else if (a instanceof Uint16Array) for (i = 0; i < n; i++) out[i] = a[i];
      else for (i = 0; i < n; i++) out[i] = a[i];
    } else if (m === 1) for (i = 0; i < n; i++) out[i] = a[i] === 1;
    else if (m === 2) for (i = 0; i < n; i++) out[i] = d[a[i]];
    else for (i = 0; i < n; i++) out[i] = d;
    return out;
  };

  // lazyNow(): this column may be kept in pieces and made per row: a top-level column of a view, or one inside a nested column that is itself kept in pieces (lazyAt says which depth)
  Dec.prototype.lazyNow = function () { return this.lazyText === true && this.depth === (this.lazyAt || 1); };
  Dec.prototype.column = function (n) {
    if (++this.depth > MAX_DEPTH) jfail('nested too deeply');
    var r = this.columnBody(n);
    this.depth--;
    return r;
  };
  Dec.prototype.columnBody = function (n) {
    var c = this.c, ct = c.u8(), i, j, m, k, w, e, p, base, t, a, b, o, big, d, u, out, col, lens, flat, kinds, inner;
    switch (ct) {
      case CT_CONST: return new Col(n, 3, null, this.value());
      case CT_INT: return this.intCol(n, true);
      case CT_DEC:
        e = c.u8(); if (e > 10) jfail('bad scale'); p = P10[e];
        return this.intCol(n, true, p);                              // windows (view) or one pass into the doubles
      case CT_PCO: jfail('this file has a number column written with Pcodec (module 1.2.0 or 1.3.0 with its add-on), which this module no longer supports; read it with 1.3.0');
      case CT_ADAPT:
        this.spend(n);
        e = c.u8(); k = c.u8(); m = c.varint();
        if (e > 10 || k > 1) jfail('bad adaptive column');
        a = this.bl.take(m);
        if (!PK.available()) jfail('this file stores a number column with the number picker, which needs a little-endian machine');
        if (this.win && (this.depth === 1 || this.depth === this.winAt) && !k && n >= WIN_MIN) {
          try { t = PK.windowOpen(a, n, this.wasm); } catch (err) { jfail('an adaptive number column is damaged'); }
          col = new Col(n, 11, winRow(t, e > 0 ? P10[e] : 0, null), null); col.a.col = col; return col;
        }
        try {
          if (k) a = MC.unpack(a, { maxSize: m * 64 + n * 16 + 4096, wasm: this.wasm });
          t = PK.unpack(a, n, this.wasm);
        } catch (err) { jfail('an adaptive number column is damaged'); }
        if (!(t instanceof Float64Array) || t.length !== n) jfail('an adaptive number column is damaged');
        if (e > 0) { p = P10[e]; a = new Float64Array(n); for (i = 0; i < n; i++) a[i] = t[i] / p; t = a; }
        return new Col(n, 0, t, null);
      case CT_FRONT:
        this.spend(n);
        if (n < 1) jfail('bad front-coded column');
        lens = this.lengthCol(n); flat = this.rawStrings(n, true); out = new Array(n);
        if (lens.get(0) !== 0) jfail('bad front-coded column');
        if (!Array.isArray(flat)) {
          t = flat.bytes; d = flat.lens; a = new Uint32Array(n + 1); w = 0;
          for (i = 0; i < n; i++) { w += d.get(i); if (w > 4294967295) jfail('bad string lengths'); a[i + 1] = w; }                                  // a[i+1]: end of the new ends so far
          if (w === t.length) {                                                                      // all ASCII: rebuild the whole text as bytes, decode it once
            b = new Uint32Array(n + 1); w = 0;                                                       // b[i]: where row i starts in the rebuilt text
            for (i = 0; i < n; i++) {
              m = lens.get(i);
              if (i > 0 && m > b[i] - b[i - 1]) jfail('bad front-coded column');
              e = b[i] + m + (a[i + 1] - a[i]);
              if (e > 134217728) jfail('a front-coded column would be too big');
              b[i + 1] = e;
            }
            u = new Uint8Array(b[n]);
            for (i = 0; i < n; i++) {
              m = lens.get(i); o = b[i];
              if (m > 24) u.copyWithin(o, b[i - 1], b[i - 1] + m); else for (j = 0; j < m; j++) u[o + j] = u[b[i - 1] + j];
              for (j = a[i], k = o + m; j < a[i + 1]; j++) u[k++] = t[j];
            }
            big = TEXT_DEC.decode(u);
            for (i = 0; i < n; i++) out[i] = big.substring(b[i], b[i + 1]);
            return new Col(n, 0, out, null);
          }
          big = TEXT_DEC.decode(t); flat = new Array(n);
          if (w !== big.length) jfail('bad string lengths');
          for (i = 0; i < n; i++) { if (a[i + 1] > big.length) jfail('bad string lengths'); flat[i] = big.substring(a[i], a[i + 1]); }
        }
        out[0] = flat[0]; w = flat[0].length;
        for (i = 1; i < n; i++) {
          m = lens.get(i);
          if (m > out[i - 1].length) jfail('bad front-coded column');
          out[i] = m ? out[i - 1].substring(0, m) + flat[i] : flat[i];
          w += out[i].length; if (w > 134217728) jfail('a front-coded column would be too big');         // a damaged file cannot ask for a thousand copies of a long string
        }
        return new Col(n, 0, out, null);
      case CT_F32: return new Col(n, 0, this.blob(Float32Array, n), null);
      case CT_F64: return new Col(n, 0, this.blob(Float64Array, n), null);
      case CT_BOOL: t = this.blob(Uint8Array, (n + 7) >> 3); a = new Uint8Array(n); for (i = 0; i < n; i++) a[i] = (t[i >> 3] >> (i & 7)) & 1; return new Col(n, 1, a, null);
      case CT_STRD:
        m = c.varint(); this.spend(m); if (m > n) jfail('dictionary bigger than its column');
        d = this.rawStrings(m);
        a = this.blob(m <= 256 ? Uint8Array : m <= 65536 ? Uint16Array : Uint32Array, n);
        for (i = 0; i < n; i++) if (a[i] >= m) jfail('dictionary index out of range');
        return new Col(n, 2, a, d);
      case CT_STRDP:
        m = c.varint(); this.spend(m); this.spend(n); if (m > n || m < 2) jfail('bad dictionary column');
        d = this.rawStrings(m); k = c.u8(); e = c.varint(); if (k > 1) jfail('bad dictionary column');
        t = this.bl.take(e);
        if (this.win && (this.depth === 1 || this.depth === this.winAt) && !k && n >= WIN_MIN) {
          try { a = PK.windowOpen(t, n, this.wasm); } catch (err) { jfail('a dictionary column is damaged'); }
          col = new Col(n, 11, winRow(a, 0, d), null); col.a.col = col; return col;
        }
        try { if (k) t = MC.unpack(t, { maxSize: e * 64 + n * 16 + 4096, wasm: this.wasm }); t = PK.unpack(t, n, this.wasm); } catch (err) { jfail('a dictionary column is damaged'); }
        a = new (m <= 256 ? Uint8Array : m <= 65536 ? Uint16Array : Uint32Array)(n);
        for (i = 0; i < n; i++) { if (!(t[i] >= 0 && t[i] < m)) jfail('dictionary index out of range'); a[i] = t[i]; }
        return new Col(n, 2, a, d);
      case CT_STRR: t = this.rawStrings(n, false, this.lazyNow()); return t instanceof Col ? t : new Col(n, 0, t, null);
      case CT_NULLABLE:
        m = c.varint(); if (m > n) jfail('bad count');
        kinds = this.blob(Uint8Array, n);
        inner = m > 0 ? this.column(m) : null;
        out = new Array(n); j = 0;
        for (i = 0; i < n; i++) {
          k = kinds[i];
          if (k === 0) { if (j >= m) jfail('bad nullable column'); out[i] = inner.get(j++); } else if (k === 1) out[i] = null; else if (k === 2) out[i] = undefined; else jfail('bad nullable column');
        }
        if (j !== m) jfail('bad nullable column');
        return new Col(n, 0, out, null);
      case CT_TUPLE:
        k = c.varint(); if (k < 1 || k > 8) jfail('bad tuple'); this.spend(n * k);
        var cols = [], lz = this.lazyNow(), la = this.lazyAt, wa5 = this.winAt; if (lz) { this.lazyAt = this.depth + 1; this.winAt = this.depth + 1; }
        for (j = 0; j < k; j++) cols.push(this.column(n));
        this.lazyAt = la; this.winAt = wa5;
        if (lz) return new Col(n, 9, { cols: cols, k: k, row: k === 2 ? function (i) { return [cols[0].get(i), cols[1].get(i)]; } : function (i) { var r = new Array(k), q; for (q = 0; q < k; q++) r[q] = cols[q].get(i); return r; } }, null);
        out = new Array(n);
        if (k === 2) {
          var c0 = cols[0], c1 = cols[1], x0 = c0.mode === 0 ? c0.a : null, x1 = c1.mode === 0 ? c1.a : null;
          if (x0 instanceof Float64Array && x1 instanceof Float64Array) for (i = 0; i < n; i++) out[i] = [x0[i], x1[i]];                      // the usual coordinate pair: both columns are plain decimals, read straight from their arrays
          else { var y0 = x0 || c0.full(), y1 = x1 || c1.full(); for (i = 0; i < n; i++) out[i] = [y0[i], y1[i]]; }      // plain arrays first: no get() call per item
        }
        else { var pa = new Array(k); for (j = 0; j < k; j++) pa[j] = cols[j].mode === 0 ? cols[j].a : cols[j].full(); for (i = 0; i < n; i++) { var r = new Array(k); for (j = 0; j < k; j++) r[j] = pa[j][i]; out[i] = r; } }
        return new Col(n, 0, out, null);
      case CT_ARRAYS:
        m = c.varint(); this.spend(m + n);
        lens = this.lengthCol(n);
        var lz = this.lazyNow(), la = this.lazyAt, wa2 = this.winAt; if (lz) { this.lazyAt = this.depth + 1; this.winAt = this.depth + 1; }
        flat = m > 0 ? this.column(m) : null;
        this.lazyAt = la; this.winAt = wa2;
        if (lz) {                                                                          // row ends and the one flat column; an array is made when its row is read
          var ro = new Uint32Array(n + 1), la2 = lens.mode === 0 ? lens.a : null;
          if (la2 !== null) for (i = 0; i < n; i++) { ro[i + 1] = ro[i] + la2[i]; if (ro[i + 1] > m) jfail('bad array lengths'); }       // the row lengths are a plain array: summed straight from it
          else for (i = 0; i < n; i++) { ro[i + 1] = ro[i] + lens.get(i); if (ro[i + 1] > m) jfail('bad array lengths'); }
          if (ro[n] !== m) jfail('bad array lengths');
          return new Col(n, 8, { off: ro, flat: flat, row: flat === null ? function () { return []; } : flat.mode === 0 && Array.isArray(flat.a) ? function (i) { return flat.a.slice(ro[i], ro[i + 1]); } : function (i) { var b = ro[i], e = ro[i + 1], r = new Array(e - b), q; for (q = b; q < e; q++) r[q - b] = flat.get(q); return r; } }, null);
        }
        out = new Array(n); var off = 0, len, row, fa = flat !== null && flat.mode === 0 && Array.isArray(flat.a) ? flat.a : null;
        for (i = 0; i < n; i++) {
          len = lens.get(i); if (off + len > m) jfail('bad array lengths');
          if (fa !== null) row = fa.slice(off, off + len);                                  // items already in a plain array: the engine copies the stretch in one go
          else { row = new Array(len); for (j = 0; j < len; j++) row[j] = flat.get(off + j); }
          out[i] = row; off += len;
        }
        if (off !== m) jfail('bad array lengths');
        return new Col(n, 0, out, null);
      case CT_RECORDS: return this.records(n, false);
      case CT_REFRECS: if (!this.refs) jfail('records with numbers in a file without references'); return this.records(n, true);
      case CT_REFS:
        if (!this.refs) jfail('references in a file without references');
        col = this.column(n); out = new Array(n);
        for (i = 0; i < n; i++) { j = col.get(i); if (j !== Math.floor(j) || j < 0 || j >= this.refs.length || this.refs[j] === RESERVED) jfail('bad reference'); out[i] = this.refs[j]; }
        return new Col(n, 0, out, null);
      case CT_TEMPLATE: return this.template(n);
      case CT_HEX: return this.hexColumn(n);
      case CT_TIMES: return this.times(n);
      case CT_FSST: return this.fsst(n);
      case CT_SHAPED: {
        var ns = c.varint(), shp = [], nk, keys, ids2, r, o2, q;
        if (ns < 1 || ns > 256) jfail('bad shape count');
        for (i = 0; i < ns; i++) { nk = c.varint(); if (nk > 100000) jfail('too many keys'); keys = []; for (j = 0; j < nk; j++) keys.push(c.u8() === 0 ? c.str() : this.str16()); shp.push(keys); }
        if (c.p + n > c.end) jfail('damaged shape index'); ids2 = c.b.subarray(c.p, c.p + n); c.p += n; out = new Array(n); this.spend(n);
        for (i = 0; i < n; i++) {
          q = ids2[i]; if (q >= ns) jfail('bad shape index');
          keys = shp[q]; o2 = {}; this.spend(keys.length);
          for (j = 0; j < keys.length; j++) define(o2, keys[j], this.value());
          out[i] = o2;
        }
        return new Col(n, 0, out, null);
      }
      case CT_ANY:
        out = new Array(n); this.spend(n);
        for (i = 0; i < n; i++) out[i] = this.value();
        return new Col(n, 0, out, null);
      default: jfail('unknown column type ' + ct);
    }
  };
  // The text of a whole date-time column straight from its numbers (nothing in between): the calendar part once per distinct day (a small cache), 'hh:mm:' from a table of 1440,
  // ':ss' from 60, '.mmm' from 1000. The tables are filled with push, not by writing into new Array(n): WebKit keeps the second kind of array in a slow "has holes" form (2 times slower here).
  // Two passes, like the text-pattern builder: a tight numeric pass turns each row into a day number, a minute of the day and a second (small arrays, no strings), then a
  // generated one-line loop joins pre-built pieces. WebKit runs this about 2 times faster than one loop that does the date arithmetic and the joining together.
  function dayText(days, L) {
    var z = days + 719468, era = Math.floor(z / 146097), doe = (z - era * 146097) | 0, yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
    var doy = doe - (365 * yoe + (yoe >> 2) - ((yoe / 100) | 0)), mp = ((5 * doy + 2) / 153) | 0, d = doy - (((153 * mp + 2) / 5) | 0) + 1, m = mp < 10 ? mp + 3 : mp - 9, y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    return L[0] + pad(y, 4) + L[1] + pad(m, 2) + L[2] + pad(d, 2) + L[3];
  }
  function timesJoin(g) {
    var f = GEN_CACHE['tm' + g], src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'for(var i=0;i<n;i++)out[i]=DT[di[i]]' + (g >= 5 ? '+HM[mi[i]]' : '') + (g >= 6 ? '+SC[si[i]]' : '') + (g === 7 ? '+FR[fi[i]]' : '') + ';';
      f = new Function('out', 'n', 'DT', 'di', 'HM', 'mi', 'SC', 'si', 'FR', 'fi', src);
    } else {
      f = function (out, n, DT, di, HM, mi, SC, si, FR, fi) {
        var i;
        for (i = 0; i < n; i++) out[i] = g === 3 ? DT[di[i]] : g === 5 ? DT[di[i]] + HM[mi[i]] : g === 6 ? DT[di[i]] + HM[mi[i]] + SC[si[i]] : DT[di[i]] + HM[mi[i]] + SC[si[i]] + FR[fi[i]];
      };
    }
    genStore('tm' + g, f);
    return f;
  }
  function buildTimesFast(n, L, g, ts, minDay, span) {
    var per = g === 3 ? 1 : g === 5 ? 1440 : g === 6 ? 86400 : 86400000, ra = ts.mode === 3 ? null : ts.a, cv = ts.mode === 3 ? ts.d : 0;
    var di = new Int32Array(n), mi = g >= 5 ? new Uint16Array(n) : null, si = g >= 6 ? new Uint8Array(n) : null, fi = g === 7 ? new Uint16Array(n) : null;
    var dmap = new Int32Array(span).fill(-1), DT = [], HM = [], SC = [], FR = [], k, i, v, days, rest, sec, ms, last = NaN, id = 0, q;
    for (i = 0; i < n; i++) {
      v = ra ? ra[i] : cv;
      days = Math.floor(v / per);
      if (days !== last) {
        last = days; q = days - minDay; id = dmap[q];
        if (id < 0) { id = dmap[q] = DT.length; DT.push(dayText(days, L)); }
      }
      di[i] = id;
      if (g >= 5) {
        rest = (v - days * per) | 0;
        if (g === 5) mi[i] = rest;
        else {
          if (g === 7) { ms = rest % 1000; sec = (rest - ms) / 1000 | 0; fi[i] = ms; } else sec = rest;
          k = (sec / 60) | 0; mi[i] = k; si[i] = sec - k * 60;
        }
      }
    }
    if (g >= 5) for (k = 0; k < 1440; k++) HM.push(pad((k / 60) | 0, 2) + L[4] + pad(k % 60, 2) + L[5]);
    if (g >= 6) for (k = 0; k < 60; k++) SC.push(pad(k, 2) + L[6]);
    if (g === 7) for (k = 0; k < 1000; k++) FR.push(pad(k, 3) + L[7]);
    var out = new Array(n);
    timesJoin(g)(out, n, DT, di, HM, mi, SC, si, FR, fi);
    return out;
  }
  // The text of one date-time from its number, the calendar part kept for the last 256 distinct days; the column keeps just the numbers.
  function timesLazy(n, L, g, ts) {
    var wn = ts.mode === 11 ? ts.a : null, per = g === 3 ? 1 : g === 5 ? 1440 : g === 6 ? 86400 : 86400000, ra = ts.mode === 3 || wn ? null : ts.a, cv = ts.mode === 3 ? ts.d : 0, i, v;
    if (!wn) for (i = 0; i < n; i++) { v = ra ? ra[i] : cv; if (v - v !== 0) jfail('bad date pattern'); if (!ra) break; }        // numbers in windows are checked when their row is read
    var tags = new Float64Array(256).fill(NaN), strs = new Array(256).fill(''), last = NaN, lastDay = '';
    function row(i) {
      var v = wn ? wn.row(i) : ra ? ra[i] : cv, days = Math.floor(v / per), slot, day, rest, sec, ms, k;
      if (wn && v - v !== 0) jfail('bad date pattern');
      if (days === last) day = lastDay;
      else {
        slot = days & 255;
        if (tags[slot] === days) day = strs[slot]; else { day = dayText(days, L); tags[slot] = days; strs[slot] = day; }
        last = days; lastDay = day;
      }
      if (g === 3) return day;
      rest = (v - days * per) | 0;
      if (g === 5) return day + pad((rest / 60) | 0, 2) + L[4] + pad(rest % 60, 2) + L[5];
      if (g === 7) { ms = rest % 1000; sec = (rest - ms) / 1000 | 0; } else sec = rest;
      k = (sec / 60) | 0;
      return day + pad((k / 60) | 0, 2) + L[4] + pad(k % 60, 2) + L[5] + pad(sec - k * 60, 2) + L[6] + (g === 7 ? pad(ms, 3) + L[7] : '');
    }
    return new Col(n, 10, { ts: ts, row: row }, null);
  }
  function buildTimes(n, L, g, ts) {
    var per = g === 3 ? 1 : g === 5 ? 1440 : g === 6 ? 86400 : 86400000, ra = ts.mode === 3 ? null : ts.a, lo = Infinity, hi = -Infinity, i, v, span;
    for (i = 0; i < n; i++) {
      v = ra ? ra[i] : ts.d;
      if (v - v !== 0) jfail('bad date pattern');
      if (v < lo) lo = v; if (v > hi) hi = v;
      if (!ra) break;
    }
    lo = Math.floor(lo / per); span = Math.floor(hi / per) - lo + 1;
    if (span <= 262144) return buildTimesFast(n, L, g, ts, lo, span);                                         // up to about 700 years of days
    return buildTimesSlow(n, L, g, ts);
  }
  function buildTimesSlow(n, L, g, ts) {
    var out = new Array(n), per = g === 3 ? 1 : g === 5 ? 1440 : g === 6 ? 86400 : 86400000, ra = ts.mode === 3 ? null : ts.a, cv = ts.mode === 3 ? ts.d : 0;
    var hm = [], sc = [], fr = [], k, i, v, days, rest, day = '', z, era, doe, yoe, doy, mp, y, m, d, sec, ms;
    var tags = new Float64Array(4096).fill(NaN), strs = new Array(4096).fill(''), slot, last = NaN;
    if (g >= 5) for (k = 0; k < 1440; k++) hm.push(pad((k / 60) | 0, 2) + L[4] + pad(k % 60, 2) + L[5]);
    if (g >= 6) for (k = 0; k < 60; k++) sc.push(pad(k, 2) + L[6]);
    if (g === 7) for (k = 0; k < 1000; k++) fr.push(pad(k, 3) + L[7]);
    for (i = 0; i < n; i++) {
      v = ra ? ra[i] : cv;
      if (v - v !== 0) jfail('bad date pattern');
      days = Math.floor(v / per);
      if (days !== last) {
        last = days; slot = days & 4095;
        if (tags[slot] === days) day = strs[slot];
        else {
          z = days + 719468; era = Math.floor(z / 146097); doe = (z - era * 146097) | 0;
          yoe = ((doe - ((doe / 1460) | 0) + ((doe / 36524) | 0) - ((doe / 146096) | 0)) / 365) | 0;
          doy = doe - (365 * yoe + (yoe >> 2) - ((yoe / 100) | 0)); mp = ((5 * doy + 2) / 153) | 0;
          d = doy - (((153 * mp + 2) / 5) | 0) + 1; m = mp < 10 ? mp + 3 : mp - 9; y = yoe + era * 400 + (m <= 2 ? 1 : 0);
          day = L[0] + pad(y, 4) + L[1] + pad(m, 2) + L[2] + pad(d, 2) + L[3];
          tags[slot] = days; strs[slot] = day;
        }
      }
      if (g === 3) { out[i] = day; continue; }
      rest = (v - days * per) | 0;
      if (g === 5) { out[i] = day + hm[rest]; continue; }
      if (g === 7) { ms = rest % 1000; sec = (rest - ms) / 1000 | 0; } else sec = rest;
      k = (sec / 60) | 0;
      out[i] = g === 7 ? day + hm[k] + sc[sec - k * 60] + fr[ms] : day + hm[k] + sc[sec - k * 60];
    }
    return out;
  }
  // FSST column, read side. a = { syms, symLen, codes, coff, raw, scratch, wasm }: a string is decoded when asked for
  function fsGet(f, i) {
    var from = f.coff[i], to = f.coff[i + 1], codes = f.codes, syms = f.syms, out = f.scratch, o = 0, k, c, sy, j, str;
    if ((to - from) * 8 + 8 > out.length) out = f.scratch = new Uint8Array((to - from) * 8 + 64);
    for (k = from; k < to; k++) {
      c = codes[k];
      if (c === FS_ESC) out[o++] = codes[++k];
      else { sy = syms[c]; for (j = 0; j < sy.length; j++) out[o++] = sy[j]; }
    }
    if (o < 24) { str = ''; for (j = 0; j < o; j++) { c = out[j]; if (c > 127) return TEXT_DEC.decode(out.subarray(0, o)); str += String.fromCharCode(c); } return str; }
    return TEXT_DEC.decode(out.subarray(0, o));
  }
  function fsAll(f, n) {                                                   // every string: all the bytes are decoded at once (by the wasm helper for 4,096 strings and up), then cut into strings
    var res = new Array(n), i, kw = null, al = function (x) { return (x + 15) & ~15; }, codesP, coffP, outP, ooP, end, u = null, ooff = null, joined, b, e, k, c, sy, j, o, codes = f.codes, coff = f.coff, syms = f.syms;
    if (f.wasm !== false && n >= 4096 && (kw = kwGet())) {
      codesP = kw.base; coffP = al(codesP + codes.length + 16); outP = al(coffP + (n + 1) * 4); ooP = al(outP + f.raw + 64); end = ooP + (n + 1) * 4;
      if (kwRoom(end - kw.base + 64)) {
        new Uint8Array(kw.mem.buffer).set(codes, codesP);
        new Uint32Array(kw.mem.buffer, coffP, n + 1).set(coff);
        fsLoadKernel(kw, syms);
        if ((kw.x.fsst_decode_col(codesP, coffP, n, outP, ooP) >>> 0) !== f.raw) jfail('FSST column decodes to the wrong size');
        u = new Uint8Array(kw.mem.buffer, outP, f.raw); ooff = new Uint32Array(kw.mem.buffer, ooP, n + 1);
      }
    }
    if (!u) {
      u = new Uint8Array(f.raw + 8); ooff = new Uint32Array(n + 1); o = 0;
      for (i = 0; i < n; i++) {
        e = coff[i + 1];
        for (k = coff[i]; k < e; k++) {
          c = codes[k];
          if (c === FS_ESC) u[o++] = codes[++k];
          else { sy = syms[c]; for (j = 0; j < sy.length; j++) u[o++] = sy[j]; }
        }
        ooff[i + 1] = o;
      }
    }
    joined = TEXT_DEC.decode(u.subarray(0, f.raw));
    if (joined.length === f.raw) { for (i = 0; i < n; i++) res[i] = joined.substring(ooff[i], ooff[i + 1]); return res; }          // plain ASCII: one character a byte
    for (i = 0; i < n; i++) { b = ooff[i]; e = ooff[i + 1]; res[i] = e === b ? '' : TEXT_DEC.decode(u.subarray(b, e)); }
    return res;
  }
  Dec.prototype.fsst = function (n) {
    var c = this.c, ns = c.varint(), syms = [], symLen = [], i, l, raw, lens, coff, total = 0, codes, k, e, dec = 0, a, kq;
    if (ns < 1 || ns > 255) jfail('bad FSST table');
    this.spend(n);
    for (i = 0; i < ns; i++) { l = c.u8(); if (l < 1 || l > 8) jfail('bad FSST table'); syms.push(c.take(l)); symLen.push(l); }
    raw = c.varint();
    if (raw > 67108864) jfail('FSST column is too big');
    lens = this.lengthCol(n); coff = new Uint32Array(n + 1);
    for (i = 0; i < n; i++) { total += lens.mode === 3 ? lens.d : lens.a[i]; if (total > 134217728) jfail('FSST column is too big'); coff[i + 1] = total; }
    codes = this.blob(Uint8Array, total);
    for (i = 0; i < n; i++) {                                              // every code names a symbol (or is a literal escape with its byte), and the decoded size adds up
      k = coff[i]; e = coff[i + 1];
      while (k < e) {
        a = codes[k++];
        if (a === FS_ESC) { if (k >= e) jfail('bad FSST codes'); k++; dec++; }
        else if (a >= ns) jfail('bad FSST codes');
        else dec += symLen[a];
      }
    }
    if (dec !== raw) jfail('FSST column decodes to the wrong size');
    a = { syms: syms, symLen: symLen, codes: codes, coff: coff, raw: raw, scratch: new Uint8Array(256), wasm: this.wasm };
    if (this.lazyNow()) return lazyCol(n, 4, a);
    return new Col(n, 0, fsAll(a, n), null);
  };
  Dec.prototype.times = function (n) {
    var c = this.c, g = c.u8(), R = c.varint(), L = [], widths = [], cols, ts, j;
    if ((g !== 3 && g !== 5 && g !== 6 && g !== 7) || R < g || R > MAX_SLOTS) jfail('bad date pattern');
    this.spend(n * (R + 1));
    for (j = 0; j <= R; j++) L.push(c.str());
    for (j = 0; j < R; j++) { if (j < g) widths.push(TS_WIDTH[j]); else { widths.push(c.varint()); if (widths[j] === 1 || widths[j] > 15) jfail('bad date pattern'); } }
    var lzd = R === g && this.lazyNow(), wa3 = this.winAt;
    if (lzd) this.winAt = this.depth + 1;                           // the numbers of a date column read lazily may be opened in windows
    ts = this.column(n); this.winAt = wa3;
    if (ts.mode !== 0 && ts.mode !== 3 && !(lzd && ts.mode === 11)) jfail('bad date pattern');
    if (lzd) return timesLazy(n, L, g, ts);
    if (R === g && n >= 2048) return new Col(n, 0, buildTimes(n, L, g, ts), null);
    cols = tsUnpack(g, ts, n).map(function (a) { var k, x = a[0]; for (k = 1; k < n && a[k] === x; k++); return k === n ? new Col(n, 3, null, x) : new Col(n, 0, a, null); });   // a number that never changes becomes part of the text
    for (j = g; j < R; j++) cols.push(this.column(n));
    return buildTemplate(n, [L], R, widths, null, cols, false);
  };
  Dec.prototype.hexColumn = function (n) {
    var c = this.c, L = c.varint(), mask = c.str(), i, k, H = 0, pos, nib, lit, buf, p, q, b, out, joined, HX;
    if (L < 4 || L > 256 || mask.length !== L) jfail('bad hex column');
    lit = new Uint8Array(L); pos = [];
    for (k = 0; k < L; k++) { b = mask.charCodeAt(k); if (b === 0) pos.push(k); else if (b > 126) jfail('bad hex column'); lit[k] = b; }
    H = pos.length; if (H < 1) jfail('bad hex column');
    this.spend(n * L);
    nib = this.blob(Uint8Array, (n * H + 1) >> 1);
    buf = new Uint8Array(n * L); HX = HEXCH;
    if ((H & 1) === 0) {                                              // an even count of places: each byte is two places, a table gives both characters, the same-everywhere text is tiled once
      var ne = n * L, w, ex = hexExpander(pos, H, L);
      buf.set(lit, 0);
      for (w = L; w < ne; w *= 2) buf.copyWithin(w, 0, w < ne - w ? w : ne - w);
      ex(buf, nib, HEXPAIR, n);
    } else {
      for (i = 0, p = 0; i < n; i++) {
        q = i * L; buf.set(lit, q);
        for (k = 0; k < H; k++, p++) buf[q + pos[k]] = HX[(p & 1) ? nib[p >> 1] & 15 : nib[p >> 1] >> 4];
      }
    }
    joined = TEXT_DEC.decode(buf);
    if (this.lazyNow()) {                                              // like a plain text column: keep the text whole, cut a row out when it is read
      var off = new Uint32Array(n + 1);
      for (i = 0; i < n; i++) off[i + 1] = off[i] + L;
      return lazyCol(n, 5, { big: joined, off: off, wide: false });
    }
    out = new Array(n);
    for (i = 0; i < n; i++) out[i] = joined.substring(i * L, i * L + L);
    return new Col(n, 0, out, null);
  };
  function hexExpander(pos, H, L) {                               // a function that writes the two characters of each byte at the changing places of every row; one per mask (unrolled when code may be made)
    var sig = 'hx' + pos.join(','), f = GEN_CACHE[sig], src, j;
    if (f) return f;
    if (CAN_EVAL && H <= 128) {
      src = 'var p=0,q=0,t,i;for(i=0;i<n;i++){';
      for (j = 0; j < H; j += 2) src += 't=T[nib[p++]];buf[q+' + pos[j] + ']=t&255;buf[q+' + pos[j + 1] + ']=t>>8;';
      src += 'q+=' + L + ';}';
      f = new Function('buf', 'nib', 'T', 'n', src);
    } else {
      f = function (buf, nib, T, n) {
        var p = 0, q = 0, t, i, k;
        for (i = 0; i < n; i++, q += L) for (k = 0; k < H; k += 2) { t = T[nib[p++]]; buf[q + pos[k]] = t & 255; buf[q + pos[k + 1]] = t >> 8; }
      };
    }
    genStore(sig, f);
    return f;
  }
  var HEXCH = new Uint8Array([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 97, 98, 99, 100, 101, 102]);
  var HEXPAIR = new Uint16Array(256);
  (function () { var b; for (b = 0; b < 256; b++) HEXPAIR[b] = HEXCH[b >> 4] | (HEXCH[b & 15] << 8); })();
  Dec.prototype.template = function (n) {
    var c = this.c, nt = c.varint(), R = c.varint(), tpls = [], widths = [], tid = null, cols = [], t, j, i, L, w;
    if (nt < 1 || nt > MAX_TEMPLATES || R < 1 || R > MAX_SLOTS) jfail('bad string pattern');
    this.spend(n * (R + 1));
    for (t = 0; t < nt; t++) { L = []; for (j = 0; j <= R; j++) L.push(c.str()); tpls.push(L); }
    for (j = 0; j < R; j++) { w = c.varint(); if (w === 1 || w > 15) jfail('bad string pattern'); widths.push(w); }
    if (nt > 1) { tid = this.blob(Uint8Array, n); for (i = 0; i < n; i++) if (tid[i] >= nt) jfail('bad string pattern'); }
    var lzt = this.lazyNow(), wa4 = this.winAt;
    if (lzt) this.winAt = this.depth + 1;                           // the number slots of a template read lazily may be opened in windows
    for (j = 0; j < R; j++) cols.push(this.column(n));
    this.winAt = wa4;
    return buildTemplate(n, tpls, R, widths, tid, cols, lzt);
  };
  var ZEROS = '000000000000000';
  function pad(v, w) { var s = '' + v; return s.length >= w ? s : ZEROS.substring(0, w - s.length) + s; }
  // Slots that are table lookups (kind 1) and sit side by side are merged into one lookup: the row's combination of their values is one number (mixed radix), and its
  // text is made once per combination that shows up (a month, a day and an hour is at most 12 * 28 * 24 combinations however many rows there are). A row then costs one lookup instead
  // of a join of several pieces. Only for one pattern, at most 65,536 combinations, and at most 4 per row. Returns the merged slots, or null when nothing can be merged.
  function mixInto(idx, a, lo, span, n) {                          // one loop per kind of array, so each loop sees one type
    var i;
    if (a instanceof Uint8Array) for (i = 0; i < n; i++) idx[i] = idx[i] * span + (a[i] - lo);
    else if (a instanceof Uint16Array) for (i = 0; i < n; i++) idx[i] = idx[i] * span + (a[i] - lo);
    else if (a instanceof Int32Array) for (i = 0; i < n; i++) idx[i] = idx[i] * span + (a[i] - lo);
    else if (a instanceof Float64Array) for (i = 0; i < n; i++) idx[i] = idx[i] * span + (a[i] - lo);
    else for (i = 0; i < n; i++) idx[i] = idx[i] * span + (a[i] - lo);
  }
  function templateRun(n, L, R, widths, kinds, arrs, tabs, los) {
    var j0 = -1, j1 = -1, P = 1, cnt = 0, j, span, other = false, idx, T, make, k, r;
    for (j = 0; j < R; j++) {
      if (kinds[j] === 1) {
        span = tabs[j].length;
        if (j0 < 0) { j0 = j1 = j; P = span; cnt = 1; }
        else if (!other && P * span <= 65536 && P * span <= 4 * n) { P *= span; j1 = j; cnt++; }
        else other = true;
      } else if (kinds[j] !== 3) { if (j0 >= 0 && !other) other = true; else if (j0 < 0) other = true; }
    }
    if (cnt < 2 || P > 4 * n) return null;
    idx = new Uint16Array(n);
    for (j = j0; j <= j1; j++) if (kinds[j] === 1) mixInto(idx, arrs[j], los[j], tabs[j].length, n);
    T = new Array(P).fill('');
    make = function (x) {
      var vals = [], d, sp, q, str;
      for (q = j1; q >= j0; q--) { if (kinds[q] === 1) { sp = tabs[q].length; d = x % sp; x = (x - d) / sp; vals[q] = tabs[q][d]; } else vals[q] = tabs[q]; }
      str = vals[j0];
      for (q = j0 + 1; q <= j1; q++) str += L[q] + vals[q];
      return str;
    };
    for (k = 0; k < n; k++) { r = idx[k]; if (T[r] === '') T[r] = make(r); }
    // the slots after the merged ones that vary (or any slot that is not a constant outside the run) keep their own place; if nothing varies outside, the text around is folded in too
    for (j = 0; j < R; j++) if ((j < j0 || j > j1) && kinds[j] !== 3) { other = true; break; }
    var nl = [], nw = [], nk = [], na = [], nt = [], nlo = [];
    if (!other) {
      var pre = L[0], post = '', q2;
      for (q2 = 0; q2 < j0; q2++) pre += tabs[q2] + L[q2 + 1];
      pre = j0 > 0 ? pre : L[0];
      post = L[j1 + 1];
      for (q2 = j1 + 1; q2 < R; q2++) post += tabs[q2] + L[q2 + 1];
      if (pre || post) for (k = 0; k < P; k++) if (T[k] !== '') T[k] = pre + T[k] + post;
      return { lits: ['', ''], R: 1, widths: [0], kinds: [1], arrs: [idx], tabs: [T], los: [0] };
    }
    for (j = 0; j < j0; j++) { nl.push(L[j]); nw.push(widths[j]); nk.push(kinds[j]); na.push(arrs[j]); nt.push(tabs[j]); nlo.push(los[j]); }
    nl.push(L[j0]); nw.push(0); nk.push(1); na.push(idx); nt.push(T); nlo.push(0);
    for (j = j1 + 1; j < R; j++) { nl.push(L[j]); nw.push(widths[j]); nk.push(kinds[j]); na.push(arrs[j]); nt.push(tabs[j]); nlo.push(los[j]); }
    nl.push(L[R]);
    return { lits: nl, R: nk.length, widths: nw, kinds: nk, arrs: na, tabs: nt, los: nlo };
  }
  // The strings come back as literal + number + literal ...; a column of numbers that spans few values is turned into text once and looked up.
  var TPL_CHUNK = 8192, TPL_CHUNK_MIN = 65536;
  // A long lazy template column is made in chunks of 8,192 rows when its first row in a chunk is read: the passes over the numbers (range, merged table, text per combination) then
  // cost 8,192 rows each time instead of every row at once, so the first read of a long list does not wait for them. Only for plain number slots; a slot in windows keeps the whole way.
  function chunkedTemplate(n, tpls, R, widths, tid, cols) {
    var nc = Math.ceil(n / TPL_CHUNK), chunks = new Array(nc), j, b;
    function make(b) {
      var s = b * TPL_CHUNK, e = s + TPL_CHUNK < n ? s + TPL_CHUNK : n, sub = [], q;
      for (q = 0; q < R; q++) sub.push(cols[q].mode === 3 ? cols[q] : new Col(e - s, 0, cols[q].a.subarray(s, e), null));
      return buildTemplate(e - s, tpls, R, widths, tid ? tid.subarray(s, e) : null, sub, true, true).a;
    }
    return lazyCol(n, 6, { row: function (i) { var b = i >> 13, ch = chunks[b] || (chunks[b] = make(b)); return ch.row(i - (b << 13)); }, arrs: [], tabs: [], tid: null, chunks: chunks });
  }
  function buildTemplate(n, tpls, R, widths, tid, cols, lazy, inner) {      // a Col; lazy: the strings are put together when a row is read, not now
    var j;
    if (lazy && !inner && n >= TPL_CHUNK_MIN) {
      for (j = 0; j < R; j++) if (cols[j].mode !== 3 && !(cols[j].mode === 0 && cols[j].a.subarray)) break;
      if (j === R) return chunkedTemplate(n, tpls, R, widths, tid, cols);
    }
    var nt = tpls.length, out = new Array(n), kinds = [], arrs = [], tabs = [], los = [], lits, t, i, a, lo, hi, x, k, sig, f, v;
    for (j = 0; j < R; j++) {
      a = cols[j]; kinds.push(0); arrs.push(null); tabs.push(null); los.push(0);
      if (a.mode === 3) { kinds[j] = 3; tabs[j] = widths[j] ? pad(a.d, widths[j]) : '' + a.d; continue; }       // one value for every row: part of the text
      if (a.mode === 11) { kinds[j] = widths[j] ? 5 : 4; arrs[j] = a; continue; }       // numbers in windows: each is read from its column when the row is made
      a = a.a; arrs[j] = a; lo = Infinity; hi = -Infinity;
      for (i = 0; i < n; i++) { x = a[i]; if (x < lo) lo = x; if (x > hi) hi = x; }
      if (hi - lo <= 4096 && n > 4 * (hi - lo + 1) && lo === Math.floor(lo)) {
        v = new Array(hi - lo + 1); for (k = 0; k < v.length; k++) v[k] = widths[j] ? pad(lo + k, widths[j]) : '' + (lo + k);
        kinds[j] = 1; tabs[j] = v; los[j] = lo;
      } else if (widths[j]) kinds[j] = 2;
    }
    if (nt === 1 && (j = templateRun(n, tpls[0], R, widths, kinds, arrs, tabs, los))) { tpls = [j.lits]; R = j.R; widths = j.widths; kinds = j.kinds; arrs = j.arrs; tabs = j.tabs; los = j.los; }
    for (sig = '', j = 0; j < R; j++) if (kinds[j] === 3) sig += '|' + j + '=' + tabs[j];   // constant slots are folded into the generated text, so they must be part of its key (2.16.3: a second column with another constant got the first one's)
    sig = (lazy ? 'q' : 'p') + nt + '|' + R + '|' + kinds.join('') + '|' + widths.join(',') + '|' + JSON.stringify(tpls) + sig;
    f = GEN_CACHE[sig];
    if (!f) {
      if (CAN_EVAL) {
        var src = 'var i,t;for(i=0;i<n;i++){', body = [];
        for (t = 0; t < nt; t++) {
          var e = '', pend = tpls[t][0];
          for (j = 0; j < R; j++) {
            if (kinds[j] === 3) { pend += tabs[j] + tpls[t][j + 1]; continue; }       // constant: folded into the text
            e += (e ? '+' : '') + JSON.stringify(pend) + '+' + (kinds[j] === 0 ? 'A' + j + '[i]' : kinds[j] === 1 ? 'T' + j + '[A' + j + '[i]-' + 'LO' + j + ']' : kinds[j] === 4 ? 'A' + j + '.get(i)' : kinds[j] === 5 ? 'pad(A' + j + '.get(i),' + widths[j] + ')' : 'pad(A' + j + '[i],' + widths[j] + ')');
            pend = tpls[t][j + 1];
          }
          e = e ? e + (pend ? '+' + JSON.stringify(pend) : '') : JSON.stringify(pend);
          body.push(e);
        }
        if (lazy) {
          if (nt === 1) src = 'return function(i){return ' + body[0] + ';};';
          else { src = 'return function(i){switch(tid[i]){'; for (t = 0; t < nt; t++) src += 'case ' + t + ':return ' + body[t] + ';'; src += '}};'; }
        } else if (nt === 1) src += 'out[i]=' + body[0] + ';}';
        else { src += 't=tid[i];switch(t){'; for (t = 0; t < nt; t++) src += 'case ' + t + ':out[i]=' + body[t] + ';break;'; src += '}}'; }
        var params = ['out', 'n', 'tid', 'pad'];
        for (j = 0; j < R; j++) { params.push('A' + j); params.push('T' + j); params.push('LO' + j); }
        f = new Function(params.join(','), src);
      } else {
        f = function (out, n, tid, padf) {
          var i, jj, s, L, t, v, q;
          for (i = 0; i < n; i++) {
            t = tid ? tid[i] : 0; L = tpls[t]; s = L[0];
            for (jj = 0; jj < R; jj++) {
              q = 4 + jj * 3;
              v = kinds[jj] === 3 ? tabs[jj] : kinds[jj] === 1 ? arguments[q + 1][arguments[q][i] - arguments[q + 2]] : kinds[jj] === 2 ? padf(arguments[q][i], widths[jj]) : kinds[jj] === 4 ? arguments[q].get(i) : kinds[jj] === 5 ? padf(arguments[q].get(i), widths[jj]) : arguments[q][i];
              s += v + L[jj + 1];
            }
            out[i] = s;
          }
        };
      }
      genStore(sig, f);
    }
    var args = [out, n, tid, pad];
    for (j = 0; j < R; j++) { args.push(arrs[j]); args.push(tabs[j]); args.push(los[j]); }
    if (lazy && !CAN_EVAL) {                                          // since 2.8.2, a page that forbids eval: the same row, put together by a loop over the slots
      return lazyCol(n, 6, { row: function (i) {
        var tt = tid ? tid[i] : 0, L = tpls[tt], str = L[0], jj, v;
        for (jj = 0; jj < R; jj++) { v = kinds[jj] === 3 ? tabs[jj] : kinds[jj] === 1 ? tabs[jj][arrs[jj][i] - los[jj]] : kinds[jj] === 2 ? pad(arrs[jj][i], widths[jj]) : kinds[jj] === 4 ? arrs[jj].get(i) : kinds[jj] === 5 ? pad(arrs[jj].get(i), widths[jj]) : arrs[jj][i]; str += v + L[jj + 1]; }
        return str;
      }, arrs: arrs, tabs: tabs, tid: tid });
    }
    if (lazy) {
      var row = f.apply(null, args);
      return lazyCol(n, 6, { row: row, arrs: arrs, tabs: tabs, tid: tid });
    }
    f.apply(null, args);
    return new Col(n, 0, out, null);
  }
  function addU8(a, t, base, n) { for (var i = 0; i < n; i++) a[i] = t[i] + base; }
  function addU16(a, t, base, n) { for (var i = 0; i < n; i++) a[i] = t[i] + base; }
  function addU32(a, t, base, n) { for (var i = 0; i < n; i++) a[i] = t[i] + base; }
  function decU8(a, t, base, p, n) { for (var i = 0; i < n; i++) a[i] = (t[i] + base) / p; }
  function decU16(a, t, base, p, n) { for (var i = 0; i < n; i++) a[i] = (t[i] + base) / p; }
  function decU32(a, t, base, p, n) { for (var i = 0; i < n; i++) a[i] = (t[i] + base) / p; }
  Dec.prototype.intCol = function (n, canWin, scale) {
    var c = this.c, w = c.u8(), base, t, i, a, Ctor, col;
    if (w !== 1 && w !== 2 && w !== 4) jfail('bad int width');
    base = c.zigzag(); Ctor = w === 1 ? Uint8Array : w === 2 ? Uint16Array : Uint32Array;
    if (canWin && this.win && (this.depth === 1 || this.depth === this.winAt) && n >= WIN_MIN && (t = this.blobWindows(Ctor, n, base, scale))) {
      col = new Col(n, 11, winRow(t, 0, null), null); col.a.col = col; t.setReader(col.a); return col;
    }
    t = this.blob(Ctor, n);
    if (scale) {                                                       // a decimal column: base added and divided by the scale in one pass, straight into the doubles (no whole-number array in between)
      a = new Float64Array(n);
      if (t instanceof Uint8Array) decU8(a, t, base, scale, n); else if (t instanceof Uint16Array) decU16(a, t, base, scale, n); else decU32(a, t, base, scale, n);
      return new Col(n, 0, a, null);
    }
    if (base === 0) return new Col(n, 0, t, null);
    a = (base >= -2147483648 && base + (w === 4 ? 4294967295 : 65535) <= 2147483647 && w !== 4) ? new Int32Array(n) : new Float64Array(n);
    if (t instanceof Uint8Array) addU8(a, t, base, n); else if (t instanceof Uint16Array) addU16(a, t, base, n); else addU32(a, t, base, n);
    return new Col(n, 0, a, null);
  };
  Dec.prototype.lengthCol = function (n) {
    var c = this.c, ct = c.u8();
    if (ct === CT_CONST) return new Col(n, 3, null, c.varint());
    if (ct !== CT_INT) jfail('bad lengths');
    return this.intCol(n);
  };
  Dec.prototype.rawStrings = function (n, raw, lazy) {                 // raw: a single UTF-8 piece comes back as {lens, bytes} so the caller can work on the bytes
    var c = this.c, lens, pieces, out = new Array(n), q = 0, pi, kind, len, cnt, bytes, big, off, i, u, end;
    this.spend(n);
    lens = this.lengthCol(n);
    pieces = c.varint();
    if (pieces > n + 1) jfail('bad string pieces');
    for (pi = 0; pi < pieces; pi++) {
      cnt = c.varint(); if (q + cnt > n) jfail('bad string pieces');
      kind = c.u8(); len = c.varint(); this.spend(len);
      if (raw && pieces === 1 && kind === 0 && cnt === n) return { lens: lens, bytes: this.blob(Uint8Array, len) };
      if (kind === 0) { bytes = this.blob(Uint8Array, len); big = TEXT_DEC.decode(bytes); }
      else if (kind === 1) { u = this.blob(Uint16Array, len); big = codesToString(u); }
      else jfail('bad text');
      if (lazy && pieces === 1 && cnt === n) {                      // one piece: keep the text whole and the row ends; a string is cut out when it is read
        off = new Uint32Array(n + 1);
        for (i = 0; i < n; i++) { off[i + 1] = off[i] + lens.get(i); if (off[i + 1] > big.length) jfail('bad string lengths'); }
        if (off[n] !== big.length) jfail('bad string lengths');
        return lazyCol(n, 5, { big: big, off: off, wide: kind === 1 });
      }
      off = 0; end = q + cnt;
      for (; q < end; q++) {
        i = lens.get(q);
        if (off + i > big.length) jfail('bad string lengths');
        out[q] = big.substring(off, off + i); off += i;
      }
      if (off !== big.length) jfail('bad string lengths');
    }
    if (q !== n) jfail('bad string lengths');
    return out;
  };
  function recordRowPlain(keys) {                                   // since 2.8.2: the same without making code at run time (a page that forbids eval): one loop over the keys
    return function (c) { var nk = keys.length; return function (i) { var r = {}, j; for (j = 0; j < nk; j++) define(r, keys[j], c[j].get(i)); return r; }; };
  }
  function recordRow(keys) {                                        // a function that gives a function making row i from the columns
    var sig = 'r' + JSON.stringify(keys), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    src = 'return function(i){return {';
    for (j = 0; j < keys.length; j++) src += (j ? ',' : '') + (keys[j] === '__proto__' ? '["__proto__"]' : JSON.stringify(keys[j])) + ':c[' + j + '].get(i)';
    f = new Function('c', src + '};}');
    genStore(sig, f);
    return f;
  }
  Dec.prototype.records = function (n, register) {
    var base = 0, c = this.c, ns = c.varint(), shapes = [], i, j, nk, keys, shapeOf = null, cols, sh, out, counts = [], modes, args, rows, pos, cnt, lz = !register && this.ver >= 2 && this.lazyNow(), la = this.lazyAt;
    if (ns < 1 || ns > MAX_SHAPES || (register && ns !== 1)) jfail('bad shape count');
    if (register) { base = this.refs.length; this.spend(n); for (i = 0; i < n; i++) this.refs.push(RESERVED); }
    for (i = 0; i < ns; i++) {
      nk = c.varint(); if (nk > 100000) jfail('too many keys'); keys = [];
      for (j = 0; j < nk; j++) keys.push(c.u8() === 0 ? c.str() : this.str16());
      shapes.push(keys);
    }
    if (ns > 1) { shapeOf = this.blob(Uint8Array, n); }
    for (i = 0; i < ns; i++) {
      keys = shapes[i]; cnt = ns > 1 ? c.varint() : n;
      if (cnt > n) jfail('bad row count');
      this.spend(cnt * keys.length);
      cols = []; modes = []; args = [cnt];
      if (ns === 1 && this.ver >= 2) {                                            // a directory of sizes comes first; each column has its own key numbering
        var dirC = [], dirB = [], c0, b0, savedKeys;
        for (j = 0; j < keys.length; j++) { dirC.push(c.varint()); dirB.push(c.varint()); }
        var wa = this.winAt; if (lz) { this.lazyAt = this.depth + 1; this.winAt = this.depth + 1; }
        for (j = 0; j < keys.length; j++) {
          c0 = c.p; b0 = this.bl.p; savedKeys = this.keys; this.keys = [];
          var col2 = this.column(cnt); this.keys = savedKeys;
          if (c.p - c0 !== dirC[j] || this.bl.p - b0 !== dirB[j]) jfail('a column does not match its directory entry');
          cols.push(col2); modes.push(col2.mode); args.push(col2.a, col2.d);
        }
        this.lazyAt = la; this.winAt = wa;
        if (lz && ns === 1) return new Col(n, 7, { keys: keys, cols: cols, row: (CAN_EVAL ? recordRow : recordRowPlain)(keys)(cols) }, null);       // an object is made per row from the columns
      } else
      for (j = 0; j < keys.length; j++) {
        if (cnt > 0) { var col = this.column(cnt); cols.push(col); modes.push(col.mode); args.push(col.a, col.d); }
      }
      if (CAN_EVAL) rows = builder(keys, modes).apply(null, args);
      else { rows = new Array(cnt); fixedRows(rows, 0, cnt, keys, cols.map(plainCol)); }
      counts.push(rows);
      shapes[i] = rows;
    }
    if (register) for (i = 0; i < n; i++) this.refs[base + i] = shapes[0][i];
    if (ns === 1) return new Col(n, 0, shapes[0], null);
    out = new Array(n); pos = new Array(ns); for (i = 0; i < ns; i++) pos[i] = 0;
    for (i = 0; i < n; i++) { j = shapeOf[i]; if (j >= ns || pos[j] >= shapes[j].length) jfail('bad shape index'); out[i] = shapes[j][pos[j]++]; }
    return new Col(n, 0, out, null);
  };

  // ================================================================ public
  function toBytes(x) {
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (x && ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    jfail('expected a Uint8Array');
  }
  function pack(value, opts) {
    opts = opts || {};
    if (!TEXT_ENC) jfail('this environment has no TextEncoder');
    var e = new Enc(opts);
    POOL_ON = opts.pool !== false;
    try { e.value(value); } finally { POOL_ON = true; }
    return finishPack(e, e.ctl.done(), e.blobs, opts);
  }
  function finishPack(e, ctlRaw, blobs, opts) {                        // control bytes + blobs -> the packed container
    var flags = 0, head, stored, packedCtl = null, out, p, crc;
    if (ctlRaw.length >= 256) {
      packedCtl = MC.pack(ctlRaw, e.mcOpts);
      if (packedCtl.length >= ctlRaw.length * 0.9) packedCtl = null;
    }
    stored = packedCtl || ctlRaw;
    if (e.refs) flags |= 1; if (packedCtl) flags |= 2; if (opts.check) flags |= 4;
    var blobsLen = blobs.size();
    head = new Out(); head.u8(0x4D); head.u8(0x4A); head.u8(e.needsV5 ? 5 : e.usedFront ? 4 : e.usedTimes || e.needsV3 ? 3 : 2); head.u8(flags);
    head.varint(ctlRaw.length); head.varint(stored.length);
    out = new Uint8Array(head.p + stored.length + blobsLen + (flags & 4 ? 4 : 0));
    out.set(head.done(), 0); p = head.p; out.set(stored, p); p += stored.length; p = blobs.copyTo(out, p);
    if (flags & 4) { crc = MC.crc32(out.subarray(0, p)); out[p] = crc; out[p + 1] = crc >>> 8; out[p + 2] = crc >>> 16; out[p + 3] = crc >>> 24; }
    if (opts.report) { opts.report.summary = { total: out.length, control: stored.length, controlRaw: ctlRaw.length, blobs: blobsLen }; }
    return out;
  }
  // packAsync(value, opts): the same bytes as pack(), but the number picker runs elsewhere. The values are encoded in the plain form first (what fast mode does), the number columns the picker
  // would try are noted with their place in the streams, run(jobs) returns a promise for the picker's answer for each (null: keep the plain form), and the answers that are smaller are spliced in.
  // run is given [{src, n, e, plainLen}] and resolves to an array of {bytes, z} or null; opts.pool (a pool made by makePool) supplies it, else the picker runs here after a yield.
  function packAsync(value, opts) {
    opts = opts || {};
    if (!TEXT_ENC) jfail('this environment has no TextEncoder');
    var defer = { jobs: [], dirs: [], cur: null, local: !(opts.workers && typeof opts.workers.run === 'function') }, o = {}, k, e, runner, T = opts.timing || null, tA = T ? performance.now() : 0, encoded;
    SLICE_T = PIECE_T = performance.now();
    for (k in opts) o[k] = opts[k];
    o.defer = defer; o.hints = null;
    e = new Enc(o);
    if (value && ArrayBuffer.isView(value) && value.byteLength >= 262144 && !e.refs && !e.report && carrierOf(value)) return packTypedAsync(value, opts, o);
    if (Array.isArray(value) && value.length >= SLICE_MIN && !e.refs && !e.report) encoded = encodeSliced(e, value);     // a long list: row-to-column pass and column encodes in short slices, yielding between them
    else {
      POOL_ON = opts.pool !== false && !opts.workers;
      try { e.value(value); } finally { POOL_ON = true; }
      encoded = Promise.resolve(true);
    }
    return encoded.then(function () { return packAsyncRest(e, defer, value, opts, o, T, tA); });
  }
  var SLICE_MIN = 2048, SLICE_MS = 3, UNPACK_SLICE_MS = 5;
  var YCH = null, YQ = [], SLICE_T = 0, PIECE_T = 0, RESOLVED = Promise.resolve();      // one channel for every yield: making a channel per yield cost 1 to 2 ms each in Chromium; SLICE_T: the clock when the running slice began
  function nextTask() {                                                   // a real yield: the page's other tasks run, then the slice clock starts again
    return new Promise(function (res) {
      function resume() { SLICE_T = PIECE_T = performance.now(); res(); }
      if (typeof setImmediate === 'function') { setImmediate(resume); return; }
      if (typeof MessageChannel !== 'function') { setTimeout(resume, 0); return; }
      if (!YCH) { YCH = new MessageChannel(); YCH.port1.onmessage = function () { var f = YQ.shift(); if (f) f(); }; }
      YQ.push(resume); YCH.port2.postMessage(0);
    });
  }
  function pause(ms) {                                                    // between two pieces of work that cannot be cut (a column): yield when the slice has used its time, or when the piece just done (the next is usually as long) would not fit in what is left; a short job never yields
    var t = performance.now(), piece = t - PIECE_T;
    if (t - SLICE_T + piece >= (ms || SLICE_MS)) return nextTask();
    PIECE_T = t; return RESOLVED;
  }
  function stepFor(step, dt, left, min) {                                      // rows for the next chunk: aims at the time left in the slice (dt is 0 or 1 whole milliseconds in some browsers)
    return Math.max(min || 256, Math.min(65536, Math.floor(step * (dt > 0.05 ? Math.max(0.25, left) / dt : 2))));
  }
  function fusedSlicer(keys, types) {                                    // fills columns from row `from` up to `to`: 0, -1 (a row does not fit) or -(2 + j) (key j held a non-number), like fusedExtractor
    var sig = 'g' + JSON.stringify(keys) + types.join(''), f = GEN_CACHE[sig], j, src, nk = keys.length;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var i,o,k,p,v;';
      for (j = 0; j < nk; j++) src += 'var c' + j + '=cols[' + j + '];';
      src += 'for(i=from;i<to;i++){o=rows[i];if(typeof o!=="object"||o===null||Object.getPrototypeOf(o)!==OP)return -1;k=0;for(p in o){if(p!==keys[k++])return -1;}if(k!==' + nk + ')return -1;';
      for (j = 0; j < nk; j++) {
        if (types[j] === 'n') src += 'v=o[' + JSON.stringify(keys[j]) + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[i]=v;';
        else src += 'c' + j + '[i]=o[' + JSON.stringify(keys[j]) + '];';
      }
      src += '}return 0;';
      f = new Function('rows', 'from', 'to', 'keys', 'cols', 'OP', src);
      f = (function (g) { return function (rows, from, to, ks, cols) { return g(rows, from, to, ks, cols, OP); }; })(f);
    } else if (FIXED_FUSE[nk]) {
      f = function (rows, from, to, ks, cols) { return FIXED_FUSE[nk](rows, from, to, ks, types, cols); };
    } else {
      f = function (rows, from, to, ks, cols) {
        var i, jj, o, k, p, v;
        for (i = from; i < to; i++) {
          o = rows[i];
          if (typeof o !== 'object' || o === null || Object.getPrototypeOf(o) !== OP) return -1;
          k = 0; for (p in o) { if (p !== ks[k++]) return -1; }
          if (k !== nk) return -1;
          for (jj = 0; jj < nk; jj++) { v = o[ks[jj]]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); cols[jj][i] = v; }
        }
        return 0;
      };
    }
    genStore(sig, f);
    return f;
  }
  function extractSliced(vals, n, keys, sig) {                           // splitColumns in slices of about SLICE_MS; null when the rows do not fit
    var types = typesFor(vals[0], keys, LEARNED[sig]), tries = 0, nk = keys.length;
    function attempt() {
      var cols = [], j, i = 0, step = 512;
      for (j = 0; j < nk; j++) cols.push(types[j] === 'n' ? takeF64(n) : new Array(n));
      function go() {
        var t0, t1, r, to, dt;
        for (;;) {
          t0 = performance.now(); to = Math.min(n, i + step);
          r = fusedSlicer(keys, types)(vals, i, to, keys, cols);
          if (r !== 0) {
            if (r === -1 || ++tries > nk) return null;
            types[-r - 2] = 'a'; return attempt();
          }
          i = to; t1 = PIECE_T = performance.now(); dt = t1 - t0;
          if (i >= n) { LEARNED[sig] = types; return cols; }
          step = stepFor(step, dt, SLICE_MS - (t1 - SLICE_T));
          if (t1 - SLICE_T >= SLICE_MS) return nextTask().then(go);
        }
      }
      return Promise.resolve().then(go);
    }
    return attempt();
  }
  function slicedLoop(n, work, ms, step0, stepMin) {                                          // work(from, to) -> true to go on, anything else stops with that value; chunks sized to the time left in the slice, a yield only when the slice is used up
    ms = ms || SLICE_MS;
    return new Promise(function (resolve, reject) {
      var i = 0, step = step0 || 512;
      function go() {
        try {
          var t0, t1, to, r, dt;
          for (;;) {
            t0 = performance.now(); to = Math.min(n, i + step); r = work(i, to);
            if (r !== true) { resolve(r); return; }
            i = to; t1 = PIECE_T = performance.now(); dt = t1 - t0;
            if (i >= n) { resolve(true); return; }
            step = stepFor(step, dt, ms - (t1 - SLICE_T), stepMin);
            if (t1 - SLICE_T >= ms) { nextTask().then(go); return; }
          }
        } catch (err) { reject(err); }
      }
      go();
    });
  }
  function sliceStop() { return performance.now() - SLICE_T >= SLICE_MS; }
  function drive(step) {                                                  // step(stop) again and again until it gives an answer, a yield each time the slice is used up: a promise for the answer
    return new Promise(function (resolve, reject) {
      function go() {
        var r;
        try { do { r = step(sliceStop); } while (!r && !sliceStop()); } catch (err) { reject(err); return; }
        if (r) resolve(r); else nextTask().then(go);
      }
      go();
    });
  }
  function corePack(data, opts) { var s = MC.packSteps(data, opts); return s ? drive(s.step) : Promise.resolve(MC.pack(data, opts)); }      // MC.pack() in slices
  // adaptBytes() in slices, on the page: the same answer, a promise
  function adaptSliced(src, mode, wasm, quick, fastRead, auto, level) {
    var seed = {}, probe, got, got0, ne, p, plain, i, gain = 0, tryNe = true, best, z = 0;
    var mo = { mode: mode }; if (level !== undefined) mo.level = level; if (wasm === false) mo.wasm = false;
    function none() { return null; }
    if (mode !== 'small' && PK.v3For(null)) return drive(PK.packSteps(src, { wasm: mo.wasm, fastRead: !!fastRead })).then(function (b) { return { bytes: b, z: 0, gain: b.length < src.length * 6 ? 99 : 0, v3: true }; }, none);
    if (mode !== 'small') return Promise.resolve(adaptFor(src, mode, wasm, quick, fastRead, auto, level));
    return Promise.resolve().then(function () {
      if (src.length < 32768) return true;
      probe = src.subarray(0, 8192); got = got0 = PK.pack(probe, { sample: true, quick: !!quick, auto: auto, wasm: mo.wasm, tplOut: seed });
      p = MC.pack(got, mo); if (p.length < got.length) got = p;
      plain = MC.pack(probe, mo); gain = plain.length / got.length;
      if (got.length > plain.length * 0.95) return false;
      ne = PK.pack(probe, { sample: true, quick: !!quick, auto: auto, noEntropy: true, wasm: mo.wasm });
      if (ne.length === got0.length) { for (i = 0; i < ne.length && ne[i] === got0[i]; i++); tryNe = i < ne.length; }
      if (tryNe) { p = MC.pack(ne, mo); tryNe = p.length < got.length * 1.02; }
      return pause().then(function () { return true; });
    }).then(function (go) {
      if (!go) return null;
      return drive(PK.packSteps(src, { sample: true, quick: !!quick, auto: auto, wasm: mo.wasm, tplIn: seed })).then(function (b) { best = b; return corePack(b, mo); }).then(function (q) {
        if (q.length < best.length) { best = q; z = 1; }
        if (!tryNe) return null;
        return drive(PK.packSteps(src, { sample: true, quick: !!quick, auto: auto, noEntropy: true })).then(function (b2) { return corePack(b2, mo); }).then(function (q2) { if (q2.length < best.length) { best = q2; z = 1; } });
      }).then(function () { return { bytes: best, z: z, gain: gain }; });
    }).then(null, none);
  }
  function colsSliced(src, n, a, wopts) {                                 // colsFor() in slices: the plain form first (a note of what the picker would try, as packAsync does), a yield, the picker page by page, the smaller one kept
    var o = {}, k, d = { jobs: [], dirs: [], cur: null, local: true }, e2, flat, ctl;
    for (k in wopts || {}) o[k] = wopts[k];
    o.defer = d; e2 = new Enc(o); e2.numbers(src, n, a[0], a[1], a[2], a[3], a[4]);
    flat = new Uint8Array(e2.blobs.size()); e2.blobs.copyTo(flat, 0); ctl = e2.ctl.done().slice();
    if (!d.jobs.length) return Promise.resolve({ ctl: ctl, blob: flat, v5: !!e2.needsV5 });
    if (d.jobs.length > 1 || d.jobs[0].c0 !== 0 || d.jobs[0].b0 !== 0 || d.jobs[0].c1 !== ctl.length || d.jobs[0].b1 !== flat.length) return Promise.resolve(colsFor(src, n, a, wopts));      // never seen: a number column is one try
    var j = d.jobs[0], tag;
    return pause().then(function () { return adaptSliced(j.src, e2.mode, e2.mcOpts.wasm, e2.quick, e2.fastRead, e2.auto, e2.level); }).then(function (r) {
      if (!r || r.bytes.length >= j.plainLen) return { ctl: ctl, blob: flat, v5: !!e2.needsV5 };
      tag = new Out(); tag.u8(CT_ADAPT); tag.u8(j.e); tag.u8(r.z); tag.varint(r.bytes.length);
      return { ctl: tag.done().slice(), blob: r.bytes, v5: true };
    });
  }
  function pageJobs(jobs) {                                               // the pool's work done on the page: one job after another in slices, so a page without helpers is not held for all of it
    var res = [], i = 0;
    function next() {
      if (i >= jobs.length) return res;
      var j = jobs[i++];
      return (j.kind === 1 ? colsSliced(j.src, j.n, j.a, j.wopts) : adaptSliced(j.src, j.mode, j.wasm, j.quick, j.fastRead, j.auto, j.level)).then(function (r) { res.push(r); return pause(); }).then(next);
    }
    return Promise.resolve().then(next);
  }
  function carrierOf(v) {                                                 // the array object() hands to the packer for a typed array; null for the kinds it refuses
    var i, kind = -1;
    for (i = 0; i < TYPED_CTORS.length; i++) if (v instanceof TYPED_CTORS[i]) { kind = i; break; }
    if (kind < 0) return null;
    return kind <= 2 ? new Uint8Array(v.buffer, v.byteOffset, v.length) : kind === 3 ? new Uint16Array(v.buffer, v.byteOffset, v.length) : kind === 5 ? new Uint32Array(v.buffer, v.byteOffset, v.length) : v;
  }
  function packTypedAsync(value, opts, o) {                               // one big typed array: the number picker and the general packer in slices, then the bytes pack() writes. Not sent to a helper: one column cannot be shared out, and copying it there took longer (16 MB: 59 to 84 ms against 65 to 68)
    var e, k, o2 = {}, carrier = carrierOf(value), n = value.length, pick;
    for (k in o) o2[k] = o[k]; o2.defer = null;
    e = new Enc(o2); pick = value instanceof Float64Array && e.picker && n >= ADAPT_MIN;
    return (pick ? adaptSliced(value, e.mode, e.mcOpts.wasm, e.quick, e.fastRead, e.auto, e.level) : Promise.resolve(null)).then(function (ab) {
      if (pick && ab && ab.bytes.length < n * (ab.v3 ? 6 : 4) && ab.gain >= 1.3) return { ab: ab, pre: null };
      return corePack(carrier, e.mcOpts).then(function (p) { return { ab: ab, pre: p }; });
    }).then(function (g) { e.given = g; e.value(value); return finishPack(e, e.ctl.done(), e.blobs, opts); });
  }
  function retryOnPage(value, opts) {                                     // a helper failed: the same bytes made on the page, still in slices; the plain pack only when that fails too
    var o = {}, k;
    if (!opts.workers) return pack(value, opts);
    for (k in opts) o[k] = opts[k]; o.workers = null;
    return nextTask().then(function () { return packAsync(value, o); });
  }
  function tupleSplitSlice(k, types) {                                    // tupleSplitter in slices: fills columns from row `from` to `to`; 0, -1 or -(2 + j)
    var sig = 'p' + k + types.join(''), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var i,a,v;';
      for (j = 0; j < k; j++) src += 'var c' + j + '=cols[' + j + '];';
      src += 'for(i=from;i<to;i++){a=rows[i];if(!Array.isArray(a)||a.length!==' + k + ')return -1;';
      for (j = 0; j < k; j++) {
        if (types[j] === 'n') src += 'v=a[' + j + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[i]=v;';
        else src += 'c' + j + '[i]=a[' + j + '];';
      }
      src += '}return 0;';
      f = new Function('rows', 'from', 'to', 'cols', src);
    } else {
      f = function (rows, from, to, cols) {
        var i, jj, a, v;
        for (i = from; i < to; i++) {
          a = rows[i]; if (!Array.isArray(a) || a.length !== k) return -1;
          for (jj = 0; jj < k; jj++) { v = a[jj]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); cols[jj][i] = v; }
        }
        return 0;
      };
    }
    genStore(sig, f);
    return f;
  }
  function tupleFlatSlice(k, types) {                                     // tupleFlattener in slices: rows from..to, items written from position q on; returns the next q, -1 or -(2 + j)
    var sig = 'v' + k + types.join(''), f = GEN_CACHE[sig], j, src;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var i,m,a,t,v,len;';
      for (j = 0; j < k; j++) src += 'var c' + j + '=cols[' + j + '];';
      src += 'for(i=from;i<to;i++){a=rows[i];len=a.length;for(m=0;m<len;m++){t=a[m];if(!Array.isArray(t)||t.length!==' + k + ')return -1;';
      for (j = 0; j < k; j++) {
        if (types[j] === 'n') src += 'v=t[' + j + '];if(typeof v!=="number")return ' + (-(2 + j)) + ';c' + j + '[q]=v;';
        else src += 'c' + j + '[q]=t[' + j + '];';
      }
      src += 'q++;}}return q;';
      f = new Function('rows', 'from', 'to', 'cols', 'q', src);
    } else {
      f = function (rows, from, to, cols, q) {
        var i, m, jj, a, t, v, len;
        for (i = from; i < to; i++) {
          a = rows[i]; len = a.length;
          for (m = 0; m < len; m++) {
            t = a[m]; if (!Array.isArray(t) || t.length !== k) return -1;
            for (jj = 0; jj < k; jj++) { v = t[jj]; if (types[jj] === 'n' && typeof v !== 'number') return -(2 + jj); cols[jj][q] = v; }
            q++;
          }
        }
        return q;
      };
    }
    genStore(sig, f);
    return f;
  }
  function sliceAttempt(sig, first, idx, n, total, fill) {                // splitColumns with slices: fill(types, cols, from, to, state) -> true or an error code; the columns or null
    var types = typesFor(first, idx, LEARNED[sig]), tries = 0, k = idx.length;
    function attempt() {
      var cols = [], j, state = { q: 0 };
      for (j = 0; j < k; j++) cols.push(types[j] === 'n' ? new Float64Array(total) : new Array(total));
      return slicedLoop(n, function (from, to) { return fill(types, cols, from, to, state); }).then(function (r) {
        if (r === true) { LEARNED[sig] = types; return cols; }
        if (r === -1 || ++tries > k) return null;
        types[-r - 2] = 'a'; return attempt();
      });
    }
    return attempt();
  }
  function eachColumn(e, cols, count, j) {                                // the columns one after another, a yield between them
    if (j >= cols.length) return Promise.resolve(true);
    return e.columnAsync(cols[j], count).then(function () { return pause(); }).then(function () { return eachColumn(e, cols, count, j + 1); });
  }
  Enc.prototype.columnAsync = function (vals, n) {                        // column() for the shapes that take long on the page, in slices; anything else is the plain call
    var e = this, first = vals[0], p;
    if (n < 1024 || e.refs || first === null || typeof first !== 'object') { e.column(vals, n); return Promise.resolve(); }
    if (++e.depth > MAX_DEPTH) jfail('nested too deeply');
    if (Array.isArray(first)) {
      p = first.length > 0 && first.length <= 8 ? e.fusedTuplesAsync(vals, n, first.length) : Promise.resolve(false);
      p = p.then(function (ok) { return ok ? true : e.fusedArraysAsync(vals, n); });
    } else if (Object.getPrototypeOf(first) === OP) p = e.fusedRecordsAsync(vals, n).then(function (ok) { return ok || e.mixedRecordsAsync(vals, n); });
    else p = Promise.resolve(false);
    return p.then(function (ok) { e.depth--; if (!ok) e.column(vals, n); });
  };
  Enc.prototype.fusedRecordsAsync = function (vals, n) {
    var e = this, c = e.ctl, keys = Object.keys(vals[0]), nk = keys.length, path = e.path;
    if (nk === 0 || nk > MAX_FUSED_KEYS) return Promise.resolve(false);
    return extractSliced(vals, n, keys, 'R' + JSON.stringify(keys)).then(function (cols) {
      if (!cols) return false;
      var j, dir = 0;
      c.u8(CT_RECORDS); c.varint(1); c.varint(nk);
      for (j = 0; j < nk; j++) { if (wellFormed(keys[j])) { c.u8(0); c.str(keys[j]); } else { c.u8(1); e.str16(keys[j]); } }
      dir = e.dirStart(nk); j = 0;
      function step() {
        if (j >= nk) { e.path = path; return true; }
        var st = e.dirColumnBegin(j, keys, path), jj = j;
        return e.columnAsync(cols[j], n).then(function () { e.dirColumnEnd(dir, st, jj); j++; return pause(); }).then(step);
      }
      return step();
    });
  };
  // records() for plain objects of 2 to a few layouts, in slices: rows sorted by layout, then each layout's columns one at a time. False (nothing written) when it is anything else.
  Enc.prototype.mixedRecordsAsync = function (vals, n) {
    var e = this, c = e.ctl, shapes = [], last = null, shapeOf = new Uint8Array(n), cap = e.mode === 'small' ? MAX_SHAPES : MAX_SHAPES_FAST, path = e.path;
    if (e.report) return Promise.resolve(false);
    function fits(keys, lk) { for (var j = 0; j < lk.length; j++) if (keys[j] !== lk[j]) return false; return keys.length === lk.length; }
    return slicedLoop(n, function (from, to) {
      var i, m, o, keys;
      for (i = from; i < to; i++) {
        o = vals[i]; if (typeof o !== 'object' || o === null || Object.getPrototypeOf(o) !== OP) return -1;
        keys = Object.keys(o);
        if (last === null || !fits(keys, last.keys)) {
          for (m = 0; m < shapes.length; m++) if (fits(keys, shapes[m].keys)) break;
          if (m === shapes.length) { if (m >= cap) return -1; shapes.push({ id: m, keys: keys, rows: [] }); }
          last = shapes[m];
        }
        shapeOf[i] = last.id; last.rows.push(o);
      }
      return true;
    }).then(function (r) {
      var i, j, sh, si = 0;
      if (r !== true || shapes.length < 2) return false;
      c.u8(CT_RECORDS); c.varint(shapes.length);
      for (i = 0; i < shapes.length; i++) {
        sh = shapes[i]; c.varint(sh.keys.length);
        for (j = 0; j < sh.keys.length; j++) { if (wellFormed(sh.keys[j])) { c.u8(0); c.str(sh.keys[j]); } else { c.u8(1); e.str16(sh.keys[j]); } }
      }
      e.blob(shapeOf, 'shape-index');
      function nextShape() {
        if (si >= shapes.length) { e.path = path; return true; }
        var s = shapes[si++], cnt = s.rows.length, nk = s.keys.length, cols = null, jj = 0;
        c.varint(cnt);
        cols = []; for (var q = 0; q < nk; q++) cols.push(new Array(cnt));
        var f = extractorSlice(s.keys);
        return slicedLoop(cnt, function (from, to) { f(s.rows, from, to, cols); return true; }).then(function nextCol() {
          if (jj >= nk) return nextShape();
          return e.columnAsync(cols[jj++], cnt).then(function () { return pause(); }).then(nextCol);
        });
      }
      return nextShape();
    });
  };
  Enc.prototype.fusedTuplesAsync = function (vals, n, k) {
    var e = this, c = e.ctl, idx = tupleIdx(k);
    return sliceAttempt('T' + k, vals[0], idx, n, n, function (types, cols, from, to) { var r = tupleSplitSlice(k, types)(vals, from, to, cols); return r === 0 ? true : r; }).then(function (cols) {
      if (!cols) return false;
      c.u8(CT_TUPLE); c.varint(k);
      return eachColumn(e, cols, n, 0);
    });
  };
  Enc.prototype.fusedArraysAsync = function (vals, n) {
    var e = this, c = e.ctl, lens = new Uint32Array(n), q = 0, i, j, a, len, k = 0, flat, idx, total;
    for (i = 0; i < n; i++) {
      a = vals[i]; if (!Array.isArray(a)) return Promise.resolve(false);
      len = a.length; lens[i] = len; q += len;
      if (k === 0 && len > 0 && Array.isArray(a[0])) k = a[0].length;
    }
    total = q;
    c.u8(CT_ARRAYS); c.varint(q);
    e.lengths(lens, n);
    if (q === 0) return Promise.resolve(true);
    function generic() {
      flat = q > 30000000 ? [] : new Array(q); var m = 0;
      for (i = 0; i < n; i++) { a = vals[i]; len = a.length; for (j = 0; j < len; j++) flat[m++] = a[j]; }
      return e.columnAsync(flat, m).then(function () { return true; });
    }
    if (k > 0 && k <= 8) {
      idx = tupleIdx(k);
      return sliceAttempt('F' + k, vals[firstNonEmpty(vals, n)][0], idx, n, total, function (types, cols, from, to, state) {
        var r = tupleFlatSlice(k, types)(vals, from, to, cols, state.q); if (r < 0) return r; state.q = r; return true;
      }).then(function (cols) {
        if (!cols) return generic();
        c.u8(CT_TUPLE); c.varint(k);
        return eachColumn(e, cols, total, 0);
      });
    }
    return generic();
  };
  function encodeSliced(e, vals) {                                       // the value as a long list: its columns encoded in slices; a promise for true
    var n = vals.length;
    e.depth++;                                                            // the array (value -> object)
    e.ctl.u8(T_COLS); e.ctl.varint(n);
    return e.columnAsync(vals, n).then(function () { e.depth--; return true; });
  }
  function packAsyncRest(e, defer, value, opts, o, T, tA) {
    var runner;
    if (T) T.encode = performance.now() - tA;
    if (!defer.jobs.length) return Promise.resolve(finishPack(e, e.ctl.done(), e.blobs, opts));
    runner = opts.workers && typeof opts.workers.run === 'function' ? opts.workers.run : pageJobs;
    var tB = T ? performance.now() : 0, wopts = { mode: opts.mode, picker: opts.picker, level: opts.level, float32: opts.float32, quickTries: opts.quickTries, autoTries: opts.autoTries, wasm: opts.wasm, fastRead: opts.fastRead };
    var jobsMsg = defer.jobs.map(function (j) { return j.kind === 1 ? { kind: 1, src: j.src, n: j.n, a: j.a, wopts: wopts, mode: e.mode, wasm: e.mcOpts.wasm } : { kind: 0, src: j.src, n: j.n, e: j.e, plainLen: j.plainLen, mode: e.mode, wasm: e.mcOpts.wasm, quick: e.quick, fastRead: e.fastRead, auto: e.auto, level: e.level }; });
    var pr = Promise.resolve().then(function () { return runner(jobsMsg); }); if (T) T.post = performance.now() - tB;
    return pr.then(function (res) {
      var tC = T ? performance.now() : 0, ctl = e.ctl.done(), flat, pos = 0, ctlOut = new Out(), blobOut = [], bpos = 0, i, j, r, tag, acc = [], d, at, dc, db, t, total = 0;
      for (i = 0; i < res.length; i++) if ((!res[i] && defer.jobs[i].kind === 1) || (res[i] && res[i].fail)) throw new Error('worker answer missing');          // caught below: the plain pack
      flat = new Uint8Array(e.blobs.size()); e.blobs.copyTo(flat, 0);
      for (i = 0; i < defer.jobs.length; i++) {
        j = defer.jobs[i]; r = res[i];
        if (j.kind === 1) {                                              // a whole number column: its control and data bytes go in at this place
          ctlOut.bytes(ctl.subarray(pos, j.c0)); ctlOut.bytes(r.ctl); pos = j.c1;
          blobOut.push(flat.subarray(bpos, j.b0)); blobOut.push(r.blob); bpos = j.b1; if (r.v5) e.needsV5 = true;
          acc.push({ j: j, ix: i, dc: r.ctl.length - (j.c1 - j.c0), db: r.blob.length - (j.b1 - j.b0) });
          continue;
        }
        if (!r || !r.bytes || r.bytes.length >= j.plainLen || j.c1 < 0) continue;                // the plain form stays
        ctlOut.bytes(ctl.subarray(pos, j.c0)); tag = new Out(); tag.u8(CT_ADAPT); tag.u8(j.e); tag.u8(r.z); tag.varint(r.bytes.length); ctlOut.bytes(tag.done()); pos = j.c1;
        blobOut.push(flat.subarray(bpos, j.b0)); blobOut.push(r.bytes); bpos = j.b1; e.needsV5 = true;
        acc.push({ j: j, ix: i, dc: tag.p - (j.c1 - j.c0), db: r.bytes.length - (j.b1 - j.b0) });
      }
      ctlOut.bytes(ctl.subarray(pos)); blobOut.push(flat.subarray(bpos));
      for (i = 0; i < blobOut.length; i++) total += blobOut[i].length;
      var newCtl = ctlOut.done();
      for (i = 0; i < defer.dirs.length; i++) {            // a spliced-in column changes the size of the column that holds it: the directory entries (5-byte numbers) are filled in again
        d = defer.dirs[i]; at = d.at; dc = d.c1 - d.c0; db = d.b1 - d.b0;
        for (t = 0; t < acc.length; t++) {
          if (acc[t].j.c1 <= d.at) at += acc[t].dc;
          if (acc[t].ix >= d.j0 && acc[t].ix < d.j1) { dc += acc[t].dc; db += acc[t].db; }
        }
        patch5(newCtl, at, dc); patch5(newCtl, at + 5, db);
      }
      var joined = { size: function () { return total; }, copyTo: function (dst, at2) { for (var q = 0; q < blobOut.length; q++) { dst.set(blobOut[q], at2); at2 += blobOut[q].length; } return at2; } };
      var outp = finishPack(e, newCtl, joined, opts); if (T) T.finish = performance.now() - tC; return outp;
    }).catch(function () { return retryOnPage(value, opts); });                // a worker failed: the same bytes on the page
  }
  function colsFor(src, n, a, wopts) {                                  // a whole number column, encoded on its own: its control bytes, data bytes and whether it needs format 5
    var e2 = new Enc(wopts || {}), blobs = e2.blobs, flat;
    e2.numbers(src, n, a[0], a[1], a[2], a[3], a[4]);
    flat = new Uint8Array(blobs.size()); blobs.copyTo(flat, 0);
    return { ctl: e2.ctl.done().slice(), blob: flat, v5: !!e2.needsV5 };
  }
  function adaptFor(src, mode, wasm, quick, fastRead, auto, level) {                                 // what the picker answers for one column, for a worker or the page
    var mcOpts = { mode: mode }; if (level !== undefined) mcOpts.level = level; if (wasm === false) mcOpts.wasm = false;
    return Enc.prototype.adaptBytes.call({ mode: mode, mcOpts: mcOpts, hints: null, path: '', quick: !!quick, auto: auto, fastRead: !!fastRead }, src);
  }
  function open(bytes, opts) {
    opts = opts || {};
    var b = toBytes(bytes), flags, ctlRaw, ctlStored, p, end = b.length, crc, ctl, rest, inp;
    if (!TEXT_DEC) jfail('this environment has no TextDecoder');
    if (b.length < 6 || b[0] !== 0x4D || b[1] !== 0x4A) jfail('not a MemoryCompressionJSO container');
    if (b[2] > JSO_VERSION || b[2] < 1) jfail('made by a newer version of the module (format ' + b[2] + ')');
    flags = b[3];
    if (flags & 4) {
      if (b.length < 10) jfail('data is cut off');
      end -= 4; crc = (b[end] | b[end + 1] << 8 | b[end + 2] << 16 | b[end + 3] << 24) >>> 0;
      if (MC.crc32(b.subarray(0, end)) >>> 0 !== crc) jfail('checksum does not match');
    }
    inp = new In(b, 4, end);
    ctlRaw = inp.varint(); ctlStored = inp.varint();
    if (ctlRaw > (opts.maxSize !== undefined ? opts.maxSize : 1073741824)) jfail('control data is bigger than maxSize');
    ctl = inp.take(ctlStored);
    if (flags & 2) { ctl = MC.unpack(ctl, { maxSize: ctlRaw + 64, wasm: opts.wasm === false ? false : undefined }); if (ctl.length !== ctlRaw) jfail('control data has the wrong size'); }
    else if (ctlStored !== ctlRaw) jfail('bad control size');
    var d = new Dec(new In(ctl, 0, ctl.length), new In(b, inp.p, end), opts);
    if (flags & 1) d.refs = [];
    d.ver = b[2];
    return d;
  }
  function unpack(bytes, opts) {
    var d = open(bytes, opts), v;
    if (opts && opts.into && ArrayBuffer.isView(opts.into) && (d.c.b[d.c.p] === T_TYPED || d.c.b[d.c.p] === T_TYPEDA)) d.into = opts.into;       // opts.into: for a packed typed array, the array to fill (same type and length) instead of a new one
    v = d.value();
    if (d.c.p !== d.c.end) jfail('extra data after the value');
    return v;
  }
  // eachPage(bytes, fn, opts) (4.1.0): a packed number array handed to fn(values, start) one page at a time (values good only until fn returns: copy what you keep).
  // Number arrays packed with the picker (mode 'balanced') go page by page without making the whole array; anything else is read whole and handed over once.
  var PAGED = {};
  function eachPage(bytes, fn, opts) {
    if (typeof fn !== 'function') jfail('eachPage needs a function');
    var d = open(bytes, opts), v, t = d.c.b[d.c.p];
    if (t === T_TYPEDA) d.pages = function (vals, start) { try { fn(vals, start); } catch (err) { throw { pageFn: err }; } };
    v = d.value();
    if (d.c.p !== d.c.end) jfail('extra data after the value');
    if (v !== PAGED) { if (!ArrayBuffer.isView(v)) jfail('eachPage needs a packed number array'); fn(v, 0); }
  }

  function builderSlice(keys, modes) {                                    // builder() for rows from..to of an array made beforehand
    var sig = 'S' + JSON.stringify(keys) + modes.join(''), f = GEN_CACHE[sig], j, src, expr, pk, params;
    if (f) return f;
    if (CAN_EVAL) {
      src = 'var i;for(i=from;i<to;i++){out[i]={';
      for (j = 0; j < keys.length; j++) {
        expr = modes[j] === 0 ? 'a' + j + '[i]' : modes[j] === 1 ? '(a' + j + '[i]===1)' : modes[j] === 2 ? 'd' + j + '[a' + j + '[i]]' : 'd' + j;
        pk = keys[j] === '__proto__' ? '["__proto__"]' : JSON.stringify(keys[j]);
        src += (j ? ',' : '') + pk + ':' + expr;
      }
      src += '};}';
      params = ['out', 'from', 'to'];
      for (j = 0; j < keys.length; j++) { params.push('a' + j); params.push('d' + j); }
      f = new Function(params.join(','), src);
    } else {
      f = function (out, from, to) {
        var i, jj, o, m, a, d;
        for (i = from; i < to; i++) {
          o = {};
          for (jj = 0; jj < keys.length; jj++) { m = modes[jj]; a = arguments[3 + jj * 2]; d = arguments[4 + jj * 2]; define(o, keys[jj], m === 0 ? a[i] : m === 1 ? a[i] === 1 : m === 2 ? d[a[i]] : d); }
          out[i] = o;
        }
      };
    }
    genStore(sig, f);
    return f;
  }
  // unpackAsync(): the same value as unpack(), a promise; a long list of same-shape records is opened one column at a time and its rows are made in slices of about 5 ms with a yield between them,
  // so the page is never held for the whole open. The columns inside (records in records, arrays, coordinate pairs) are opened the same way. Anything else (short lists, mixed shapes,
  // shared objects, other values) is opened as unpack() does.
  function unpackAsync(bytes, opts) {
    var d, c, p0, n;
    SLICE_T = PIECE_T = performance.now();
    try {
      d = open(bytes, opts); c = d.c; p0 = c.p;
      if (d.refs || d.ver < 2 || c.u8() !== T_COLS) { c.p = p0; return Promise.resolve(finishUnpack(d)); }
      n = c.varint();
      if (n < SLICE_MIN) { c.p = p0; return Promise.resolve(finishUnpack(d)); }
      d.depth = 1; d.spend(n);
      d.onRows = opts && typeof opts.onRows === 'function' ? opts.onRows : null;                 // opts.onRows(rows, from, to): called after each slice with the list being filled, rows from..to-1 ready (a list of records, not nested ones)
      d.stream = !!(d.onRows && opts.stream); if (d.stream) { d.lazyText = true; d.lazyAt = 3; d.streamPage = opts.page > 0 ? opts.page | 0 : 4096; }   // since 2.9.0, opt-in stream: rows are made a page at a time, handed to onRows and let go; text columns stay uncut until a row needs them
    } catch (err) { return Promise.reject(err); }
    return d.columnAsync(n).then(function (col) {
      var out = col.full();
      if (c.p !== c.end) jfail('extra data after the value');
      return out;
    });
  }
  Dec.prototype.columnAsync = function (n) {                              // column() for the shapes that take long on the page, in slices; anything else is the plain call
    var d = this, c = d.c, p1 = c.p, ct, p;
    if (n < 1024) return Promise.resolve(d.column(n));
    try {
      ct = c.u8();
      if (ct === CT_RECORDS) { if (c.varint() !== 1 || d.ver < 2) ct = -1; else c.p = p1 + 1; }
      if (ct !== CT_RECORDS && ct !== CT_TUPLE && ct !== CT_ARRAYS && ct !== CT_ADAPT) { c.p = p1; return Promise.resolve(d.column(n)); }
      if (++d.depth > MAX_DEPTH) jfail('nested too deeply');
    } catch (err) { return Promise.reject(err); }
    p = ct === CT_RECORDS ? d.recordsAsync(n) : ct === CT_TUPLE ? d.tupleAsync(n) : ct === CT_ADAPT ? d.adaptAsync(n) : d.arraysAsync(n);
    return p.then(function (col) { d.depth--; return col; });
  };
  Dec.prototype.recordsAsync = function (n) {                              // CT_RECORDS with one shape (format 2): the byte for the kind is read, the shape count is not
    var d = this, c = d.c, ns = c.varint(), nk, j = 0, keys = [], dirC = [], dirB = [], cols = [], modes = [], out, tell = d.onRows && d.depth === 2 ? d.onRows : null;
    nk = c.varint(); if (nk > 100000) jfail('too many keys');
    for (j = 0; j < nk; j++) keys.push(c.u8() === 0 ? c.str() : d.str16());
    if (d.stream && n <= STREAM_LAZY_ROWS) { d.stream = false; d.lazyText = false; }       // a short list gains nothing from pages (its pauses are short) and the plain path is faster: stream only acts on longer lists
    d.spend(n * nk);
    for (j = 0; j < nk; j++) { dirC.push(c.varint()); dirB.push(c.varint()); }
    j = 0;
    function columns() {
      if (j >= nk) return true;
      var c0 = c.p, b0 = d.bl.p, saved = d.keys;
      d.keys = [];
      return d.columnAsync(n).then(function (col) {
        d.keys = saved;
        if (c.p - c0 !== dirC[j] || d.bl.p - b0 !== dirB[j]) jfail('a column does not match its directory entry');
        cols.push(col); modes.push(col.mode); j++;
        return pause(UNPACK_SLICE_MS);
      }).then(columns);
    }
    return columns().then(function () {
      var k, f, args, plain;
      out = new Array(n);
      if (d.stream && tell) {
        return slicedLoop(n, function (from, to) {
          var a, z, i, pc, tmp;
          for (a = from; a < to; a = z) {
            z = Math.min(to, a + d.streamPage);
            pc = pageCols(cols, a, z); tmp = new Array(z - a); fixedRows(tmp, 0, z - a, keys, pc);
            for (i = a; i < z; i++) out[i] = tmp[i - a];
            tell(out, a, z); for (i = a; i < z; i++) out[i] = undefined;
          }
          return true;
        }, UNPACK_SLICE_MS).then(function () { return new Col(n, 0, out, null); });
      }
      if (!CAN_EVAL) {
        plain = cols.map(plainCol);
        return slicedLoop(n, function (from, to) { fixedRows(out, from, to, keys, plain); if (tell) tell(out, from, to); return true; }, UNPACK_SLICE_MS);
      }
      f = builderSlice(keys, modes); args = [out, 0, 0];
      for (k = 0; k < nk; k++) { args.push(cols[k].a); args.push(cols[k].d); }
      return slicedLoop(n, function (from, to) { args[1] = from; args[2] = to; f.apply(null, args); if (tell) tell(out, from, to); return true; }, UNPACK_SLICE_MS);
    }).then(function () { return new Col(n, 0, out, null); });
  };
  Dec.prototype.adaptAsync = function (n) {                                // CT_ADAPT, a number column from the picker: its blocks of 8,192 numbers are opened a few at a time
    var d = this, c = d.c, e, k, m, a, st, bad = 'an adaptive number column is damaged';
    d.spend(n);
    e = c.u8(); k = c.u8(); m = c.varint();
    if (e > 10 || k > 1) jfail('bad adaptive column');
    a = d.bl.take(m);
    if (!PK.available()) jfail('this file stores a number column with the number picker, which needs a little-endian machine');
    try {
      if (k) a = MC.unpack(a, { maxSize: m * 64 + n * 16 + 4096, wasm: d.wasm });
      st = PK.unpackStart(a, n, d.wasm);
    } catch (err) { jfail(bad); }
    return slicedLoop(Math.ceil(n / st.c), function (from, to) {
      try { PK.unpackStep(st, to - from); } catch (err) { jfail(bad); }
      return true;
    }, UNPACK_SLICE_MS, 2, 1).then(function () {
      var t = st.out, p, q;
      if (!(t instanceof Float64Array) || t.length !== n) jfail(bad);
      if (e === 0) return new Col(n, 0, t, null);
      p = P10[e]; q = new Float64Array(n);
      return slicedLoop(n, function (from, to) { var i; for (i = from; i < to; i++) q[i] = t[i] / p; return true; }, UNPACK_SLICE_MS, 8192).then(function () { return new Col(n, 0, q, null); });
    });
  };
  Dec.prototype.tupleAsync = function (n) {
    var d = this, c = d.c, k = c.varint(), cols = [], j = 0, out;
    if (k < 1 || k > 8) jfail('bad tuple');
    d.spend(n * k);
    function next() {
      if (j >= k) return true;
      return d.columnAsync(n).then(function (col) { cols.push(col); j++; return pause(UNPACK_SLICE_MS); }).then(next);
    }
    return next().then(function () {
      var c0 = cols[0], c1 = cols[1], x0 = k === 2 && c0.mode === 0 ? c0.a : null, x1 = k === 2 && c1.mode === 0 ? c1.a : null, fast = x0 instanceof Float64Array && x1 instanceof Float64Array;
      out = new Array(n);
      return slicedLoop(n, function (from, to) {
        var i, jj, r;
        if (fast) for (i = from; i < to; i++) out[i] = [x0[i], x1[i]];
        else if (k === 2) for (i = from; i < to; i++) out[i] = [c0.get(i), c1.get(i)];
        else for (i = from; i < to; i++) { r = new Array(k); for (jj = 0; jj < k; jj++) r[jj] = cols[jj].get(i); out[i] = r; }
        return true;
      }, UNPACK_SLICE_MS);
    }).then(function () { return new Col(n, 0, out, null); });
  };
  Dec.prototype.arraysAsync = function (n) {
    var d = this, c = d.c, m = c.varint(), lens, out;
    d.spend(m + n);
    lens = d.lengthCol(n);
    return (m > 0 ? d.columnAsync(m) : Promise.resolve(null)).then(function (flat) {
      var off = 0, fa = flat !== null && flat.mode === 0 && Array.isArray(flat.a) ? flat.a : null;
      out = new Array(n);
      return slicedLoop(n, function (from, to) {
        var i, j, len, row;
        for (i = from; i < to; i++) {
          len = lens.get(i); if (off + len > m) jfail('bad array lengths');
          if (fa !== null) row = fa.slice(off, off + len);
          else { row = new Array(len); for (j = 0; j < len; j++) row[j] = flat.get(off + j); }
          out[i] = row; off += len;
        }
        return true;
      }, UNPACK_SLICE_MS).then(function () { if (off !== m) jfail('bad array lengths'); });
    }).then(function () { return new Col(n, 0, out, null); });
  };
  function finishUnpack(d) {
    var v = d.value();
    if (d.c.p !== d.c.end) jfail('extra data after the value');
    return v;
  }

  // view(): for a packed array of objects that stays packed. Nothing is restored when it opens; a column is restored the first time it is read
  // (format 2) and objects are made one at a time. release() lets go of the restored columns again.
  // shortView(): the same calls as view() for a packed array of objects with fewer than 16 rows, which is stored in the general form and cannot open column by column.
  // It is restored whole (it is small) and release() does nothing. Anything that is not an array of plain objects is refused as before.
  function shortView(bytes, opts) {
    var v = unpack(bytes, opts), keys = [], seen = Object.create(null), i, k, o, ok = Array.isArray(v), n = ok ? v.length : 0;
    for (i = 0; ok && i < n; i++) {
      o = v[i]; if (o === null || typeof o !== 'object' || Array.isArray(o) || Object.getPrototypeOf(o) !== Object.prototype && Object.getPrototypeOf(o) !== null) ok = false;
      else for (k in o) if (Object.prototype.hasOwnProperty.call(o, k) && !seen[k]) { seen[k] = 1; keys.push(k); }
    }
    if (!ok) jfail('view() needs a packed array of objects');
    var col = function (key) { var out = new Array(n), q; for (q = 0; q < n; q++) out[q] = v[q][key]; return out; };
    return {
      length: n, keys: keys.slice(), lazy: false,
      get: function (i) { if (i < 0 || i >= n || i !== Math.floor(i)) return undefined; return v[i]; },
      field: function (i, key) { if (!seen[key] || i < 0 || i >= n || i !== Math.floor(i)) return undefined; return v[i][key]; },
      column: function (key) { return seen[key] ? col(key) : undefined; },
      slice: function (from, to) {
        from = from === undefined ? 0 : Math.max(0, Math.floor(from)); to = to === undefined ? n : Math.min(n, Math.floor(to));
        return from <= to ? v.slice(from, to) : [];
      },
      toArray: function () { return v.slice(); },
      loaded: function () { return keys.slice(); },
      release: function () { },
      memory: function () { return { packed: bytes.length, restored: estimateBytes(v) }; }
    };
  }
  function view(bytes, opts) {
    var d = open(bytes, opts), c = d.c, tag = c.u8(), n, ct, ns, nk, keys = [], cols = [], i, j, lazy, dirC = [], dirB = [], offC = [], offB = [], ctlBuf = c.b, blobBuf = d.bl.b, blobEnd = d.bl.end;
    if (tag !== T_COLS) return shortView(bytes, opts);                // under 16 rows (or not objects): restored whole, then shown with the same calls
    n = c.varint(); d.spend(n);
    ct = c.u8();
    if (ct !== CT_RECORDS) jfail('view() needs a packed array of objects');
    ns = c.varint();
    if (ns !== 1) jfail('view() needs objects that all have the same keys');
    nk = c.varint();
    for (j = 0; j < nk; j++) keys.push(c.u8() === 0 ? c.str() : d.str16());
    d.spend(n * nk);
    lazy = d.ver >= 2;
    if (lazy) {                                                       // where each column starts, in the control bytes and in the data bytes
      for (j = 0; j < nk; j++) { dirC.push(c.varint()); dirB.push(c.varint()); }
      var pc = c.p, pb = d.bl.p;
      for (j = 0; j < nk; j++) { offC.push(pc); offB.push(pb); pc += dirC[j]; pb += dirB[j]; }
      if (pc > c.end || pb > blobEnd) jfail('data is cut off');
    } else for (j = 0; j < nk; j++) cols.push(d.column(n));
    var index = {}; for (j = 0; j < nk; j++) index[keys[j]] = j;
    var getter = null, vopts = opts || {};
    function col(q) {                                                  // the restored column q, restored now if it has not been
      var x = cols[q], sub;
      if (x) return x;
      sub = new Dec(new In(ctlBuf, offC[q], offC[q] + dirC[q]), new In(blobBuf, offB[q], offB[q] + dirB[q]), vopts);
      sub.ver = d.ver; sub.lazyText = true; sub.win = true; sub.spend(n);
      x = sub.column(n);
      if (sub.c.p !== sub.c.end || sub.bl.p !== sub.bl.end) jfail('a column does not match its directory entry');
      cols[q] = x; getter = null;
      return x;
    }
    function all() { var q; for (q = 0; q < nk; q++) col(q); }
    function makeGetter() {
      all();
      if (CAN_EVAL) {
        var src = 'return function(i){return {', pj;
        for (pj = 0; pj < nk; pj++) src += (pj ? ',' : '') + (keys[pj] === '__proto__' ? '["__proto__"]' : JSON.stringify(keys[pj])) + ':c[' + pj + '].get(i)';
        getter = new Function('c', src + '};}')(cols);
      } else getter = function (i) { var o = {}, q; for (q = 0; q < nk; q++) define(o, keys[q], cols[q].get(i)); return o; };
      return getter;
    }
    function colBytes(x) {                                          // about what the restored column takes: a number column exactly, text 8 bytes a slot plus a string header (32 for a long one, as it is cut from a bigger text) and the text itself
      var a = x.a, m = x.mode;
      if (m === 3) return 0;
      if (m === 11) return a.bytes();
      if (x.t && m === 0) {                                           // a text column read often enough to have been made in one pass: the strings (a cut one is a 32 byte header on the big text, which stays)
        var k, t2 = 24, len;
        if (!x.d) return t2 + estimateBytes(a);
        for (k = 0; k < a.length; k++) { len = a[k].length; t2 += 8 + (len >= 13 ? 32 : 16 + len); }
        return t2 + x.d.big.length * (x.d.wide ? 2 : 1);
      }
      if (m === 4) return a.codes.byteLength + a.coff.byteLength + a.syms.length * 24 + 64;
      if (m === 5) return 16 + a.off.byteLength + a.big.length * (a.wide ? 2 : 1);
      if (m === 7 || m === 9) { var t7 = 64, q7; for (q7 = 0; q7 < a.cols.length; q7++) t7 += colBytes(a.cols[q7]); return t7; }
      if (m === 8) return 16 + a.off.byteLength + (a.flat ? colBytes(a.flat) : 0);
      if (m === 10) return 4400 + colBytes(a.ts);
      if (m === 6) {                                                  // the numbers each slot reads and the tables of text it looks up
        var t = 16 + (a.tid ? a.tid.byteLength : 0), seen = [], j;
        if (a.chunks) { for (j = 0; j < a.chunks.length; j++) if (a.chunks[j]) t += colBytes({ mode: 6, a: a.chunks[j], n: 0 }); return t; }
        for (j = 0; j < a.arrs.length; j++) if (a.arrs[j] && seen.indexOf(a.arrs[j]) < 0) { seen.push(a.arrs[j]); t += 16 + (a.arrs[j].byteLength !== undefined ? a.arrs[j].byteLength : colBytes(a.arrs[j])); }
        for (j = 0; j < a.tabs.length; j++) if (a.tabs[j]) t += estimateBytes(a.tabs[j], 32);
        return t;
      }
      if (m === 2) return a.byteLength + 16 + estimateBytes(x.d, 32);
      if (a.byteLength !== undefined) return a.byteLength + 16;
      return estimateBytes(a, 32) + 16;
    }
    return {
      length: n, keys: keys.slice(), lazy: lazy,
      get: function (i) { if (i < 0 || i >= n || i !== Math.floor(i)) return undefined; return (getter || makeGetter())(i); },
      field: function (i, key) { var q = index[key]; if (q === undefined || i < 0 || i >= n) return undefined; return col(q).get(i); },
      column: function (key) {                                  // the values of one key: a typed array when the column is numeric, otherwise a plain array
        var q = index[key], x; if (q === undefined) return undefined; x = col(q);
        return x.mode === 0 && !x.t ? x.a : x.full();
      },
      slice: function (from, to) {                                // the objects from row from up to (not including) row to, made now; the other rows stay packed
        var out, g, i;
        from = from === undefined ? 0 : Math.max(0, Math.floor(from)); to = to === undefined ? n : Math.min(n, Math.floor(to));
        if (!(from <= to)) return [];
        g = getter || makeGetter(); out = new Array(to - from);
        for (i = from; i < to; i++) out[i - from] = g(i);
        return out;
      },
      toArray: function () { var out = new Array(n), q, g = getter || makeGetter(); for (q = 0; q < n; q++) out[q] = g(q); return out; },
      loaded: function () { return keys.filter(function (k, q) { return cols[q]; }); },
      release: function () { var q; if (!lazy) jfail('release() needs a file made by format 2 (pack it again)'); for (q = 0; q < nk; q++) cols[q] = undefined; getter = null; },
      memory: function () { var q, dec = 0, any = false; for (q = 0; q < nk; q++) if (cols[q]) { dec += colBytes(cols[q]); any = true; } return { packed: bytes.length, restored: any ? dec + 8192 : 0 }; }   // 8 KB: what an open view itself takes
    };
  }
