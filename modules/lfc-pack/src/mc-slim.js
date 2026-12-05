// Copyright (c) 2026 LFC Foundry. MIT License. Source part of lfc-pack.js (joined by build.py; since 1.2.3).
  // The memory-compression calls format 2 makes (pack of one Float64Array page in balanced mode, unpack of such a page, ready) with
  // the same bytes as memory-compression.js, built from only the pieces they use: its packing core, its number picker, the picker's
  // WebAssembly helpers and lfc-pack's copy of its V3 format. The whole file (730 KB) cost every worker 20 to 30 ms to load even unused.
  var T_TYPED = 14, T_TYPEDA = 20, RAW_LIMIT = 48, ADAPT_MIN = 1024, JSO_VERSION = 5;
  var TYPED_CTORS = [Uint8Array, Int8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array];
  var LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  function jfail(m) { throw new Error('MemoryCompressionJSO: ' + m); }
  function wasmForbidden() { return false; }   // as lfc-pack's V3 copy: a refused WebAssembly start falls back to the JavaScript inside
  var IDLE_T = null;
  function idleSoon() {   // after a big pack has been quiet for 2 s, the helpers give back memory they grew past 4 MB
    if (IDLE_T !== null) clearTimeout(IDLE_T);
    if (typeof setTimeout !== 'function') return;
    IDLE_T = setTimeout(function () { IDLE_T = null; kwTrim(); MC.trimMemory(); if (!MC._noReserve) { try { MC.ready(); kwGet(); } catch (e) { /* the next call makes them */ } } }, 2000);   // then a small fresh pair right away, as memory-compression does
    if (IDLE_T && typeof IDLE_T.unref === 'function') IDLE_T.unref();
  }
  if (typeof MC.onGrow === 'function') MC.onGrow(idleSoon);
  var V3 = MCV3;
  /*MC-SLIM:KW*/
  /*MC-SLIM:NARROW*/
  /*MC-SLIM:PK*/
  function Bw() { this.b = new Uint8Array(64); this.p = 0; }
  Bw.prototype.need = function (k) { if (this.p + k > this.b.length) { var nb = new Uint8Array(Math.max(this.b.length * 2, this.p + k)); nb.set(this.b.subarray(0, this.p)); this.b = nb; } };
  Bw.prototype.u8 = function (v) { this.need(1); this.b[this.p++] = v; };
  Bw.prototype.varint = function (v) { this.need(10); while (v >= 128) { this.b[this.p++] = (v % 128) | 128; v = Math.floor(v / 128); } this.b[this.p++] = v; };
  Bw.prototype.bytes = function (u) { this.need(u.length); this.b.set(u, this.p); this.p += u.length; };
  Bw.prototype.f64s = function (t) { this.need(t.length * 8); var dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.length), i; for (i = 0; i < t.length; i++) dv.setFloat64(this.p + i * 8, t[i], true); this.p += t.length * 8; };
  Bw.prototype.done = function () { return this.b.subarray(0, this.p); };
  // pack(v, opts): v a Float64Array, opts.mode 'balanced' (format 2's only call): memory-compression's object layer writing that one value
  function pack(v, opts) {
    if (!(v instanceof Float64Array)) jfail('lfc-pack keeps only the number pages of memory-compression');
    var n = v.length, mco = { mode: 'fast' }, ctl = new Bw(), bl = new Bw(), ver = 2, ab = null, pre = null, out = new Bw();
    if (opts && opts.wasm === false) mco.wasm = false;
    if (opts && opts.mode !== 'balanced') jfail('lfc-pack keeps only the balanced mode of memory-compression');
    if (n < 64) return MC.pack(v, mco);   // the router: under 64 numbers a balanced pack goes to the packing core as mode 'fast'
    if (n >= ADAPT_MIN && PK.v3For(null)) {   // the object layer's adaptBytes, V3 branch
      try { ab = PK.pack(v, { wasm: mco.wasm }); } catch (e) { ab = null; }
      if (!(ab && ab.length < n * 6)) pre = MC.pack(v, mco);
      if (ab && (pre === null || ab.length < Math.min(pre.length, n * 8))) { ver = 5; ctl.u8(T_TYPEDA); ctl.u8(0); ctl.varint(n); ctl.varint(ab.length); bl.bytes(ab); }
      else ab = null;
    }
    if (!ab) {   // T_TYPED kind 8 and the object layer's blob()
      ctl.u8(T_TYPED); ctl.u8(8); ctl.varint(n);
      if (n * 8 < RAW_LIMIT) { bl.u8(0); bl.f64s(v); }
      else { pre = pre || MC.pack(v, mco); if (pre.length < n * 8) { bl.u8(1); bl.varint(pre.length); bl.bytes(pre); } else { bl.u8(2); bl.f64s(v); } }
    }
    var c = ctl.done(), b = bl.done();
    out.u8(0x4D); out.u8(0x4A); out.u8(ver); out.u8(0); out.varint(c.length); out.varint(c.length); out.bytes(c); out.bytes(b);
    return out.done().slice();
  }
  function Rd(b, p, end) { this.b = b; this.p = p; this.end = end; }
  Rd.prototype.u8 = function () { if (this.p >= this.end) jfail('data is cut off'); return this.b[this.p++]; };
  Rd.prototype.varint = function () { var v = 0, m = 1, c; for (;;) { c = this.u8(); v += (c & 127) * m; if (c < 128) return v; m *= 128; if (m > 9007199254740992) jfail('bad number'); } };
  Rd.prototype.take = function (k) { if (k > this.end - this.p) jfail('data is cut off'); var u = this.b.subarray(this.p, this.p + k); this.p += k; return u; };
  function rawGet(r, Ctor, n) {
    var w = Ctor.BYTES_PER_ELEMENT, u = r.take(n * w), t = new Ctor(n), i, dv;
    if (w === 1) { t.set(u); return t; }
    dv = new DataView(u.buffer, u.byteOffset, u.length);
    if (Ctor === Float64Array) for (i = 0; i < n; i++) t[i] = dv.getFloat64(i * 8, true);
    else if (Ctor === Float32Array) for (i = 0; i < n; i++) t[i] = dv.getFloat32(i * 4, true);
    else if (w === 4) for (i = 0; i < n; i++) t[i] = dv.getUint32(i * 4, true);
    else for (i = 0; i < n; i++) t[i] = dv.getUint16(i * 2, true);
    return t;
  }
  function blob(r, Ctor, n, into, wasm) {
    var kind = r.u8(), len, u, t;
    if (kind === 0 || kind === 2) return rawGet(r, Ctor, n);
    if (kind !== 1) jfail('bad blob');
    len = r.varint(); u = r.take(len);
    t = MC.unpack(u, into && into.constructor === Ctor && into.length === n ? { maxSize: n * Ctor.BYTES_PER_ELEMENT + 64, wasm: wasm, into: into } : { maxSize: n * Ctor.BYTES_PER_ELEMENT + 64, wasm: wasm });
    if (!(t instanceof Ctor) || t.length !== n) jfail('a packed column has the wrong size');
    return t;
  }
  // unpack(bytes, opts): a container whose value is one typed array (all format 2 has ever written); opts.into: the array to fill
  function unpack(bytes, opts) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength), flags, end = b.length, crc, r, ctlRaw, ctlStored, ctl, c, bl, tag, n, k, t, raw, into = opts && opts.into, wasm = opts && opts.wasm === false ? false : undefined;
    if (b.length < 2 || b[0] !== 0x4D || b[1] !== 0x4A) return MC.unpack(bytes, opts);   // the router: anything not 'MJ' is the packing core's
    if (b.length < 6) jfail('not a MemoryCompressionJSO container');
    if (b[2] > JSO_VERSION || b[2] < 1) jfail('made by a newer version of the module (format ' + b[2] + ')');
    flags = b[3];
    if (flags & 4) {
      if (b.length < 10) jfail('data is cut off');
      end -= 4; crc = (b[end] | b[end + 1] << 8 | b[end + 2] << 16 | b[end + 3] << 24) >>> 0;
      if (MC.crc32(b.subarray(0, end)) >>> 0 !== crc) jfail('checksum does not match');
    }
    if (flags & 1) jfail('lfc-pack keeps only the number pages of memory-compression');
    r = new Rd(b, 4, end); ctlRaw = r.varint(); ctlStored = r.varint(); ctl = r.take(ctlStored);
    if (flags & 2) { ctl = MC.unpack(ctl, { maxSize: ctlRaw + 64, wasm: wasm }); if (ctl.length !== ctlRaw) jfail('control data has the wrong size'); }
    else if (ctlStored !== ctlRaw) jfail('bad control size');
    c = new Rd(ctl, 0, ctl.length); bl = new Rd(b, r.p, end); tag = c.u8();
    if (tag === T_TYPEDA) {
      k = c.u8(); n = c.varint(); var tm = c.varint();
      if (k > 1) jfail('bad adaptive array');
      var ta = bl.take(tm);
      if (!PK.available()) jfail('this file stores a number array with the number picker, which needs a little-endian machine');
      try { if (k) ta = MC.unpack(ta, { maxSize: tm * 64 + n * 16 + 4096, wasm: wasm }); t = PK.unpack(ta, n, wasm, into instanceof Float64Array && into.length === n ? into : undefined); } catch (err) { jfail('an adaptive number array is damaged'); }
      if (!(t instanceof Float64Array) || t.length !== n) jfail('an adaptive number array is damaged');
      // 1.7.1: the pages are read straight into opts.into (it used to be read into a fresh array and copied: 10% of a taxi readAll in Chromium)
      if (into instanceof Float64Array && into.length === n && t !== into) { into.set(t); t = into; }
    } else if (tag === T_TYPED) {   // the object layer's Dec.typed
      k = c.u8(); n = c.varint(); if (k >= TYPED_CTORS.length) jfail('unsupported typed array');
      var Ctor = TYPED_CTORS[k], ito = ArrayBuffer.isView(into) ? into : null;
      if (k === 0) t = blob(bl, Uint8Array, n, ito, wasm);
      else if (k === 1 || k === 2) { raw = blob(bl, Uint8Array, n, null, wasm); t = new Ctor(raw.buffer, raw.byteOffset, n); }
      else if (k === 7 || k === 8) t = blob(bl, Ctor, n, ito, wasm);
      else { t = blob(bl, k === 3 || k === 4 ? Uint16Array : Uint32Array, n, k === 4 || k === 6 ? ito : null, wasm); if (!(k === 4 || k === 6)) t = new Ctor(t.buffer, t.byteOffset, n); }
    } else jfail('lfc-pack keeps only the number pages of memory-compression');
    if (c.p !== c.end) jfail('extra data after the value');
    return t;
  }
  return { pack: pack, unpack: unpack, ready: MC.ready, accelerated: MC.accelerated };
