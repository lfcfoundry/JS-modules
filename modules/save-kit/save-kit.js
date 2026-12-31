/*!
 * save-kit.js: safe localStorage saves, a rolling backup slot, and checksummed copy-paste save codes.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 2.9.0 (API 2)
 *
 * What it gives you
 *  - validate(): rebuilds a state object from untrusted data using a field schema. Every field falls back on its own, so one
 *    damaged number never costs the rest of the save. Prototype-pollution keys are dropped. Counts are capped.
 *  - save(): refuses to write when a number is NaN/Infinity/negative (a bug must never overwrite good progress),
 *    stamps `seen`, and copies the last good save to a backup slot at most once a minute. Never throws.
 *  - load(): reads the main slot and the backup slot and rebuilds the state from the better one, field by field with
 *    validate(), so one bad number costs only that number. Returns null only when neither slot holds an object.
 *  - exportCode()/importCode(): 'AB1z.<base64url>.<7-char check>' codes (deflate-raw squeezed where the browser can, and
 *    only when that is actually shorter). The check catches a code that was cut off while copying. Pasted text is refused
 *    when it is too long, and unpacking stops when the result passes a limit (see create() below).
 *  - autosave(): timer + pagehide + visibilitychange, because phones close hidden pages without warning.
 *  - twoTap(): "tap again to confirm" helper for destructive buttons (pop-up confirm() is often unavailable).
 *  - onOtherTab(cb): tells you when another tab of the same game wrote a save (so an old tab can stop overwriting a newer one).
 *  - persist(): asks the browser not to delete this site's storage when space runs low. Resolves true/false, never rejects.
 *  - Options added in 1.2.0 (all off unless given; they let a game that already has saves in the wild move to save-kit without breaking them):
 *    codeCheck ('hex8' = 8 hex characters, 'plain36' = base 36 without leading zeros, for codes written before save-kit), backupKey (name of the backup slot),
 *    damagedKey (keeps main-slot text that could not be used), readBackupWithoutMain:false (an empty main slot never brings back a leftover backup),
 *    afterValidate(clean, raw) (the game's own checks after the schema), stamp (name of the timestamp field, default 'seen').
 *    modules/save-kit/lean.py makes a smaller file without the parts a game does not use.
 *  - durable: true keeps a second copy of every save in IndexedDB; recover() gives it back after a crash. Since 2.9.0 the newer of the two is told by which save
 *    came out of which, not by the clock: see recover(), recoverLater(), lastRecover(), otherSave(), startOver() and the options pick and otherKey.
 *  - Options added in 1.1.0 (all off unless given): version + migrate (upgrade old saves), skipUnchangedMs (fewer storage writes),
 *    compactCodes (shorter codes: leaves out `seen` and fields equal to their default).
 *
 * Notes
 *  - `seen` (a timestamp) is stamped on every save and export, and removed again by load()/validate() unless your schema lists it.
 *  - 'counts' and 'raw' results: counts objects have NO prototype (Object.create(null)), so use SaveKit.has(obj, key) instead of
 *    obj.hasOwnProperty(key). 'raw' results are plain objects with __proto__/constructor/prototype keys removed.
 *
 * Schema types (strings): 'num' finite >= 0 | 'int' whole >= 0 | 'flag' 0 or 1 (a missing or broken value uses the default, so a
 *   new on-by-default setting stays on for returning players) | 'str:N' string up to N chars |
 *   'int:N' whole 0..N | 'counts' map of name -> whole number (>0, capped at 1e6) |
 *   { type:'counts', max:20, maxKeys:500 } (max = biggest value, maxKeys = most names kept, default 1000) |
 *   { type:'int', max:99 } | { type:'str', max:20 } | { type:'raw' } (kept as-is if JSON-plain, use sparingly)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SaveKit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var countsSeen = 0, countsBad = 0;  // while load() checks its main slot: counts fields the full loop below looked at whole, and how many of them held a broken number
  var cleanHits = 0;                  // how many counts fields the clean fast path below kept as they were (load() uses it to skip a second walk)
  var fresh = false;                  // set only while load() rebuilds a state from text it parsed itself, so a clean counts object can be reused instead of copied
  var shortKeys = false, shortRoots = new WeakSet();   // WebKit load: slot texts proven to hold no name over 200 characters
  // Does the text hold 201 or more characters in a row with no quote? (A name over 200 characters would.) Looks only around every 201st character, so a
  // 14 KB save costs about 1 us in WebKitGTK, against about 19 us for the same test as a regular expression; same answer as /[^"]{201}/.
  function longRun(t) { for (var p = 200, n = t.length, a, b; p < n; p += 201) { if (t.charCodeAt(p) === 34) continue; a = t.lastIndexOf('"', p); b = t.indexOf('"', p); if ((b < 0 ? n : b) - a > 201) return true; } return false; }
  var JSC = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(navigator.userAgent);   // experiment: Object.values is much faster than Object.keys here
  var V8 = typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent || '');   // Chromium-family browsers: create() saves big counts maps as [names, counts] (see packed())
  var packedClean = typeof WeakSet === 'function' ? new WeakSet() : null, packedLive = 0;   // maps unpack() rebuilt from [names, counts] with every entry clean: cleanField keeps them as they are
  var trusted = false;                // set only while createLarge().load() rebuilds a state from bytes that passed their check and contain no prototype-pollution key names
  var BAD_KEYS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
  var PROTO_NAMES = /__proto__|"constructor"|"prototype"/;   // does a saved text name a prototype-pollution key (one pass over a big text; three indexOf calls took about 3 times as long)
  var DEFAULT_MAX_KEYS = 1000;        // most names kept in one 'counts' field
//@begin codes
  var DEFAULT_MAX_BYTES = 262144;     // biggest unpacked save a code may hold: 256 KiB
  var TOO_BIG = 'That code is too big to open. Copy only the code and try again.';
  var DAMAGED = 'That code is damaged.';
  var INCOMPLETE = 'That code is not complete. Copy the whole code and try again.';
//@end

  function bag() { return Object.create(null); }
  // Since 2.8.0 every create() save ends in a check mark: 32 bits as 16 blanks (space, tab, line feed, carriage return, 2 bits each) after the closing brace.
  // JSON ignores blanks there, so older copies and any other JSON reader open the save as before. A save without the mark (written before 2.8.0) is read as before.
  // Two running sums over 8 characters at a time; each step can be undone, so one changed character always changes the mark. Not a protection against cheating.
  var BLANKS = [' ', '\t', '\n', '\r'];
  // s: the sums after a text that stands in front of t (see sumsOf), so a long save need not be joined to it first.
  function sumOf(t, n, s) {
    var a = s ? s.a : 0x811c9dc5 | 0, b = s ? s.b : 0x2545f491, i = 0, m = n - 7;
    for (; i < m; i += 8) {
      a = Math.imul(a ^ t.charCodeAt(i) ^ t.charCodeAt(i + 1) << 5 ^ t.charCodeAt(i + 2) << 11 ^ t.charCodeAt(i + 3) << 16, 0x01000193); a ^= a >>> 15;   // the shift brings high bits back down, so two changes cannot cancel out
      b = Math.imul(b ^ t.charCodeAt(i + 4) ^ t.charCodeAt(i + 5) << 5 ^ t.charCodeAt(i + 6) << 11 ^ t.charCodeAt(i + 7) << 16, 0x5bd1e995); b ^= b >>> 15;
    }
    for (; i < n; i++) a = Math.imul(a ^ t.charCodeAt(i), 0x01000193);
    return a ^ (b << 13 | b >>> 19) ^ (s ? n + s.n : n);
  }
  function sealed(t, l) { var h = sumOf(t, t.length, l), s = '', i; for (i = 0; i < 32; i += 2) s += BLANKS[h >>> i & 3]; return l ? l.t + t + s : t + s; }
  // 0: no check mark, 1: the mark fits the text, 2: it does not (something in the save changed after it was written).
  function markOf(t) {
    var n = t.length - 16, h = 0, i, c;
    if (n < 2 || t.charCodeAt(n - 1) !== 125) return 0;
    for (i = 0; i < 16; i++) { c = t.charCodeAt(n + i); c = c === 32 ? 0 : c === 9 ? 1 : c === 10 ? 2 : c === 13 ? 3 : 4; if (c === 4) return 0; h |= c << i * 2; }
    return sumOf(t, n) === h ? 1 : 2;
  }
  function isNum(v) { return typeof v === 'number' && v - v === 0 && v >= 0; }   // v - v is 0 for every finite number and NaN for NaN and Infinity
  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  function norm(spec) {
    if (spec && typeof spec === 'object') return spec;
    var m = /^(\w+)(?::(\d+))?$/.exec(String(spec)) || [];
    return { type: m[1] || 'raw', max: m[2] ? +m[2] : undefined };
  }

//@begin raw
  // True when v nests no deeper than 32 levels (looks only, builds nothing).
  function shallow(v, depth) {
    if (v === null || typeof v !== 'object') return true;
    if (depth > 32) return false;
    var i, k, c;
    if (Array.isArray(v)) { for (i = 0; i < v.length; i++) { c = v[i]; if (typeof c === 'object' && c !== null && !shallow(c, depth + 1)) return false; } return true; }
    for (k in v) { c = v[k]; if (typeof c === 'object' && c !== null && !shallow(c, depth + 1)) return false; }   // for...in, not Object.keys: no list of names is made for each of a big save's objects (it only ever sees parsed JSON)
    return true;
  }
//@end
//@begin raw
  // Copies JSON-plain data into fresh plain objects, leaving out __proto__/constructor/prototype keys. Throws if nested too deep.
  function scrub(v, depth) {
    if (depth > 32) throw new Error('too deep');
    if (v === null || typeof v !== 'object') return v;
    var out, i;
    if (Array.isArray(v)) { out = []; for (i = 0; i < v.length; i++) out.push(scrub(v[i], depth + 1)); return out; }
    out = {};
    Object.keys(v).forEach(function (k) { if (!BAD_KEYS[k]) out[k] = scrub(v[k], depth + 1); });
    return out;
  }
//@end

  // Rebuilds one field's value from untrusted data; `d` is the default used when the value is missing or broken.
  function cleanField(spec, v, d) {
    spec = norm(spec);
    switch (spec.type) {
      case 'num': return isNum(v) ? v : d;
      case 'int': return isNum(v) ? Math.min(Math.floor(v), spec.max == null ? Number.MAX_SAFE_INTEGER : spec.max) : d;
      case 'flag': return v === 1 ? 1 : v === 0 ? 0 : (d === 1 ? 1 : 0);
      case 'str': return typeof v === 'string' && v.length <= (spec.max === 0 ? 0 : spec.max || 200) ? v : (d == null ? '' : d);
      case 'counts':
        var ks, brk, out = bag(), kept = 0, maxKeys = spec.maxKeys === 0 ? 0 : spec.maxKeys > 0 ? spec.maxKeys : DEFAULT_MAX_KEYS;
        if (isObj(v)) brk = 0;
        else { if (fresh) countsSeen++; v = d; if (!isObj(v)) return out; brk = -1; }   // a missing or broken field starts from its default (1.0.0 always gave an empty map here); it was not a map, so nothing in it counts as broken
        if (brk === 0 && packedLive > 0 && fresh && packedClean.has(v)) { packedClean.delete(v); packedLive--; cleanHits++; return v; }   // checked entry by entry while it was rebuilt
        var cap = spec.max === 0 ? 0 : spec.max || 1e6, i, k, n, ok;
        if (brk < 0) { ks = Object.keys(v); for (i = 0; i < ks.length; i++) { k = ks[i]; if (k.length > 200 || kept >= maxKeys || k === '__proto__' || k === 'constructor' || k === 'prototype') continue; n = v[k]; if (cap > 0 && typeof n === 'number' && n - n === 0 && n > 0) { out[k] = Math.min(Math.floor(n), cap); kept++; } } return out; }
        if (JSC && fresh && cap > 0 && Object.getPrototypeOf(v) === Object.prototype) {   // WebKit
          if (shortKeys) {   // the slot text had no backslash and no quote followed by 201 other characters, so no name is longer than 200: check the values only (Object.values is about 4x faster than walking the names there)
            var vs = Object.values(v), hop = Object.prototype.hasOwnProperty;
            i = vs.length; ok = i >= 32 && i <= maxKeys && !hop.call(v, '__proto__') && !hop.call(v, 'constructor') && !hop.call(v, 'prototype');
            for (var j = 0; ok && j < i; j++) { n = vs[j]; if (typeof n !== 'number' || !(n >= 1 && n <= cap) || n !== Math.floor(n)) ok = false; }
            if (ok) { Object.setPrototypeOf(v, null); cleanHits++; return v; }
          } else {
            i = 0; ok = true;
            for (k in v) { n = v[k]; i++; if (k.length > 200 || typeof n !== 'number' || !(n >= 1 && n <= cap) || n !== Math.floor(n) || k === '__proto__' || k === 'constructor' || k === 'prototype') { ok = false; break; } }
            if (ok && i >= 32 && i <= maxKeys) { Object.setPrototypeOf(v, null); cleanHits++; return v; }
          }
        }
        ks = Object.keys(v);
        if (!JSC && fresh && ks.length >= 32 && ks.length <= maxKeys && cap > 0 && Object.getPrototypeOf(v) === Object.prototype) {   // every entry already clean: keep the parsed object, without a prototype
          for (i = 0; i < ks.length; i++) { k = ks[i]; n = v[k]; if (k.length > 200 || typeof n !== 'number' || !(n >= 1 && n <= cap) || n !== Math.floor(n) || k === '__proto__' || k === 'constructor' || k === 'prototype') break; }
          if (i === ks.length) { Object.setPrototypeOf(v, null); cleanHits++; return v; }
        }
        for (i = 0; i < ks.length; i++) {
          k = ks[i]; n = v[k];
          if (!(typeof n === 'number' && n - n === 0 && n >= 0)) brk = 1;   // the same test as countsSound, so load() need not walk the map again
          if (k.length > 200 || kept >= maxKeys || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          if (cap > 0 && typeof n === 'number' && n - n === 0 && n > 0) { out[k] = Math.min(Math.floor(n), cap); kept++; }
        }
        if (fresh) { countsSeen++; countsBad += brk; }
        return out;
//@begin raw
      case 'raw': if (trusted && v !== undefined && shallow(v, 0)) return v; try { return scrub(JSON.parse(JSON.stringify(v)), 0); } catch (e) { try { return scrub(JSON.parse(JSON.stringify(d)), 0); } catch (e2) { return d; } }   // a fresh copy of the default, never the default object itself
//@end
      default: return d;
    }
  }

  // validate(schema, defaults, untrusted) -> a new, clean state object. Fields not in the schema are dropped.
  function validate(schema, defaults, input) { return validateWith(fieldsOf(schema), defaults, input); }
  // The field rules read once: [name, normalized rule] pairs (create() keeps them, so a save or load does not parse the rules again).
  function fieldsOf(schema) {
    var ks = Object.keys(schema), f = [], i;
    for (i = 0; i < ks.length; i++) { var sp = norm(schema[ks[i]]); f.push([ks[i], sp, ks[i] in Object.prototype, sp.max == null ? Number.MAX_SAFE_INTEGER : sp.max]); }   // third: the name also exists on Object.prototype, so only an own value counts
    return f;
  }
  // A plain object holding every schema name (value 0) in schema order, made by JSON.parse: copying it with {...} gives V8 a ready shape, so the
  // fields below are filled in place instead of growing an object name by name (which V8 turns into a slow dictionary past a dozen names).
  function shapeOf(fields) {
    if (fields.shape === undefined) {
      fields.shape = null;
      try { var o = {}, i; for (i = 0; i < fields.length; i++) { if (BAD_KEYS[fields[i][0]]) return null; o[fields[i][0]] = 0; } var t = JSON.parse(JSON.stringify(o)); if (Object.keys(t).length === fields.length) fields.shape = t; } catch (e) {}
    }
    return fields.shape;
  }
  function validateWith(fields, defaults, input) {
    var sh = fields.length > 8 ? shapeOf(fields) : null, out = sh ? { ...sh } : {}, i, f, k, v, t, d, plain;
    input = isObj(input) ? input : {};
    shortKeys = JSC && shortRoots.has(input);
    plain = Object.getPrototypeOf(input) === Object.prototype;   // a plain object (what JSON.parse makes) has no inherited fields to mistake for saved ones, apart from the names on Object.prototype
    for (i = 0; i < fields.length; i++) {
      f = fields[i]; k = f[0]; t = f[1].type;
      v = (plain && !f[2]) || has(input, k) ? input[k] : undefined;
      d = defaults ? defaults[k] : undefined;
      if (t === 'num') out[k] = isNum(v) ? v : d;   // the two commonest types are done here, the rest in cleanField
      else if (t === 'flag') out[k] = v === 1 ? 1 : v === 0 ? 0 : (d === 1 ? 1 : 0);
      else if (t === 'int') out[k] = isNum(v) ? (v === Math.floor(v) && v <= f[3] ? v : Math.min(Math.floor(v), f[3])) : d;   // f[3]: the cap, read once
      else out[k] = cleanField(f[1], v, d);
    }
    return out;
  }

  // isSound(state, keys): true when every listed numeric field that is present is a sound number.
  function isSound(state, keys) {
    for (var i = 0; i < keys.length; i++) { var v = state[keys[i]]; if (v !== undefined && !isNum(v)) return false; }
    return true;
  }

  // countsSound(v): true when v is not a map, or every value in the map is a finite number >= 0 (a NaN written to storage comes back as null).
  function countsSound(v) {
    if (!isObj(v)) return true;
    if (JSC) { var vs = Object.values(v); for (var j = 0; j < vs.length; j++) if (!isNum(vs[j])) return false; return true; }
    var ks = Object.keys(v);
    for (var i = 0; i < ks.length; i++) if (!isNum(v[ks[i]])) return false;
    return true;
  }

//@begin codes
  // ---- codes ----
  // FNV-1a, 32 bit. style: 'padded36' (default, always 7 base-36 characters, so words pasted after a code are not swallowed), 'plain36' (base 36 with
  // no leading zeros, 1 to 7 characters) or 'hex8' (8 hex characters). The last two exist to read and write the codes of games that predate save-kit.
  function checksum(t, style) {
    var h = 0x811c9dc5;
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return style === 'hex8' ? ('00000000' + h.toString(16)).slice(-8) : style === 'plain36' ? h.toString(36) : ('0000000' + h.toString(36)).slice(-7);
  }
  // Base64 without padding, URL-safe. Uses the browser's own Uint8Array.toBase64/fromBase64 when it has them (Chrome 140, Firefox 133,
  // Safari 18.2), else the loops below.
  function toB64(bytes) {
//@begin nativeBase64
    try { if (typeof bytes.toBase64 === 'function') return bytes.toBase64({ alphabet: 'base64url' }).replace(/=+$/, ''); } catch (e) {}
//@end
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64(t) {
//@begin nativeBase64
    try { if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(t, { alphabet: 'base64url' }); } catch (e) {}
//@end
    var bin = atob(t.replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var squeezes = null;   // asked once per page: building two streams on every export and import was wasted work
  function canSqueeze() {
    if (squeezes === null) { try { new CompressionStream('deflate-raw'); new DecompressionStream('deflate-raw'); squeezes = true; } catch (e) { squeezes = false; } }
    return squeezes;
  }
  function deflate(bytes) {
    var out = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Response(out).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
//@begin streamLimit
  // Unpacks deflate-raw bytes, reading the output in pieces; gives up (rejects TOO_BIG) as soon as the output passes `limit`,
  // so a tiny code that expands about 1000 to 1 is cut off early instead of filling memory.
  function inflate(bytes, limit) {
    return new Promise(function (resolve, reject) {
      var reader, chunks = [], total = 0;
      try { reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); } catch (e) { reject(DAMAGED); return; }
      function pump() {
        reader.read().then(function (r) {
          if (r.done) {
            var out = new Uint8Array(total), at = 0;
            chunks.forEach(function (c) { out.set(c, at); at += c.length; });
            resolve(out); return;
          }
          total += r.value.length;
          if (total > limit) { try { reader.cancel().then(null, function () {}); } catch (e) {} reject(TOO_BIG); return; }
          chunks.push(r.value);
          pump();
        }, function () { reject(DAMAGED); });
      }
      pump();
    });
  }
//@else
//@   function inflate(bytes, limit) {   // simple form: unpacks it all, then checks the size (a tiny hostile code can briefly fill memory)
//@     var p;
//@     try { p = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); } catch (e) { return Promise.reject(DAMAGED); }
//@     return p.then(function (b) { return b.byteLength > limit ? Promise.reject(TOO_BIG) : new Uint8Array(b); }, function () { return Promise.reject(DAMAGED); });
//@   }
//@end
  function escapeRe(t) { return t.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&'); }
//@end

//@begin durable
  // ---- durable mirror (IndexedDB copy of create()'s saves) ----
  // Each save is also put in IndexedDB with durability 'strict' (written through to disk before the browser says done), newest only:
  // while one write runs, later saves wait and only the newest is written. The record already there is read before any write (since 2.9.0 a read
  // that failed is tried again at the next write, and nothing is written until one works), then gate(job) says whether this save may replace it.
  function durableMirror(name, given, gate, stored) {
    var idb = given !== undefined ? given : typeof indexedDB !== 'undefined' ? indexedDB : null, dbp = null, busy = false, pend = null, waiters = [], boot = null;
    var m = { state: 0, rec: null, look: look, write: write, swap: swap, drop: function () { pend = null; }, flushed: flushed };   // state: 0 not answered yet, 1 read (rec: what was there, null for nothing), 2 could not be read
    function db() {
      if (!dbp) dbp = new Promise(function (ok) {
        if (!idb) { ok(null); return; }
        try {
          var rq = idb.open(name, 1);
          rq.onupgradeneeded = function () { rq.result.createObjectStore('slots'); };
          rq.onsuccess = function () { var d = rq.result; d.onversionchange = d.onclose = function () { try { d.close(); } catch (e) {} dbp = null; }; ok(d); };
          rq.onerror = rq.onblocked = function () { dbp = null; ok(null); };
        } catch (e) { dbp = null; ok(null); }
      });
      return dbp;
    }
    // -> Promise<boolean>: was the copy read? One read is enough; a failed one is done again.
    function look() {
      if (boot && m.state !== 2) return boot;
      m.state = 0;
      boot = db().then(function (d) {
        return new Promise(function (ok) {
          if (!d) { ok(false); return; }
          try { var rq = d.transaction('slots', 'readonly').objectStore('slots').get('main'); rq.onsuccess = function () { m.rec = rq.result || null; ok(true); }; rq.onerror = function () { ok(false); }; } catch (e) { ok(false); }
        });
      }).then(function (r) { m.state = r ? 1 : 2; return r; });
      return boot;
    }
    function done(r) { var w = waiters; waiters = []; for (var i = 0; i < w.length; i++) w[i](r); }
    function run() {
      if (busy || !pend) return;
      busy = true;
      look().then(function (r) {
        var ok = r && !!pend && gate(pend), job = pend;   // gate() may swap the waiting text
        pend = null;
        return ok ? db().then(function (d) { return put(d, job); }) : false;
      }).then(null, function () { return false; }).then(function (r) { busy = false; if (pend) run(); else done(r); });
    }
    function put(d, job) {
      return new Promise(function (ok) {
        if (!d) { ok(false); return; }
        try {
          var t = d.transaction('slots', 'readwrite', { durability: 'strict' });
          t.objectStore('slots').put(job, 'main');
          t.oncomplete = function () { stored(job); ok(true); }; t.onerror = t.onabort = function () { ok(false); };
        } catch (e) { ok(false); }
      });
    }
    function write(t, at) { pend = { t: t, n: t.length, at: at }; run(); }
    function swap(a, b) { if (pend && pend.t === a) { pend.t = b; pend.n = b.length; } }
    function flushed() { return !busy && !pend ? Promise.resolve(true) : new Promise(function (ok) { waiters.push(ok); }); }
    look();
    return m;
  }
  function whole(r) { return !!r && typeof r.t === 'string' && r.t.length === r.n; }
  // durableCopy(name, { indexedDB }) -> { newer(seq), next(seq), write(text, seq), flushed(), readFailed() }: the same strict IndexedDB copy for any text
  // (an app with its own save format and checks). write() never throws and keeps only the newest waiting text; it never puts a lower seq over a higher one.
  // newer(seq) -> Promise<{ text, seq, fork } or null>: the copy that was there when this page opened, when its seq is above the given one (the seq of what
  // the app loaded) and its text is whole; fork: true (else missing) when the app's own text was also changed since the two parted. next(seq), since 2.9.0: the number for the next
  // save, given the number of what the app holds now. It goes up a whole step only once the copy was read and is not newer; until then it stays half a step
  // up, so saves made without seeing the copy can never look newer than it, whatever the clock says and however many there are.
  function durableCopy(name, o) {
    var base = null, first = null, handed = false;
    var m = durableMirror(String(name || 'save-kit-durable'), o && 'indexedDB' in o ? o.indexedDB : undefined, function (job) {
      var r = m.rec;
      if (!first) first = r;
      if (!whole(r) || !isNum(r.at)) return true;
      return job.at >= r.at && (handed || base === null || r.at <= base);
    }, function (job) { m.rec = job; handed = true; });
    return {
      write: function (text, seq) { if (typeof text === 'string' && isNum(seq)) m.write(text, seq); },
      next: function (seq) {
        var r = m.rec, n = isNum(seq) ? Math.floor(seq) : 0;
        return m.state !== 1 || (whole(r) && isNum(r.at) && r.at > (isNum(seq) ? seq : -1)) ? n + 0.5 : Math.max(Date.now(), n + 1);
      },
      newer: function (seq) {
        if (base === null) base = isNum(seq) ? seq : -Infinity;
        return m.look().then(function (ok) {
          var r = first || (first = m.rec);
          if (!ok || !whole(r) || !isNum(r.at) || r.at <= (isNum(seq) ? seq : -Infinity)) return null;
          handed = true;
          return isNum(seq) && seq !== Math.floor(seq) ? { text: r.t, seq: r.at, fork: true } : { text: r.t, seq: r.at };
        }, function () { return null; });
      },
      readFailed: function () { return m.state === 2; },
      flushed: m.flushed
    };
  }
  // ---- line of descent (since 2.9.0) ----
  // Which of two saves came out of the other? The clock cannot tell: an older game that saves again looks newer. So with the durable option each save starts with
  // blanks (2 bits each, before the opening brace, where JSON ignores them; older copies open it as before, and the check mark covers them) that say:
  //   v: a number drawn for this visit (page load); saves of one visit follow each other by their time stamp.
  //   open: this visit had read the IndexedDB copy, so its own saves may be there too.
  //   parent: [visit, time] of the save this visit started from.   known: [visit, time] of the IndexedDB copies this save already contains.
  // Visit 0 stands for every save without such a line (2.8.0 and older): there only the clock is left, the same rule as before.
  var LINE = '\t\n\t\r';
  function blanks(n, k) { for (var s = ''; k > 0; k--) { s += BLANKS[n % 4]; n = Math.floor(n / 4); } return s; }
  function lineText(l) {
    var s = LINE + BLANKS[(l.open ? 1 : 0) + (l.parent ? 2 : 0)] + BLANKS[l.known.length] + blanks(l.v, 16), all = l.parent ? [l.parent].concat(l.known) : l.known, i;
    for (i = 0; i < all.length; i++) s += blanks(all[i][0], 16) + blanks(all[i][1], 26);
    while (s.length % 8) s += ' ';   // whole steps of the check mark's sums
    return s;
  }
  // The check mark's sums after the line t (the first loop of sumOf), kept so that each save only sums its own text.
  function sumsOf(t) {
    var a = 0x811c9dc5 | 0, b = 0x2545f491, i;
    for (i = 0; i < t.length; i += 8) {
      a = Math.imul(a ^ t.charCodeAt(i) ^ t.charCodeAt(i + 1) << 5 ^ t.charCodeAt(i + 2) << 11 ^ t.charCodeAt(i + 3) << 16, 0x01000193); a ^= a >>> 15;
      b = Math.imul(b ^ t.charCodeAt(i + 4) ^ t.charCodeAt(i + 5) << 5 ^ t.charCodeAt(i + 6) << 11 ^ t.charCodeAt(i + 7) << 16, 0x5bd1e995); b ^= b >>> 15;
    }
    return { t: t, a: a, b: b, n: t.length };
  }
  function readLine(t) {
    if (typeof t !== 'string' || t.charCodeAt(0) !== 9 || t.slice(0, 4) !== LINE) return null;
    var at = 4, bad = false;
    function num(k) { var n = 0, w = 1; for (; k > 0; k--, w *= 4) { var c = BLANKS.indexOf(t.charAt(at++)); if (c < 0) { bad = true; return 0; } n += c * w; } return n; }
    var f = num(1), n = num(1), l = { v: num(16), open: (f & 1) === 1, parent: null, known: [] };
    if (f & 2) l.parent = [num(16), num(26)];
    for (; n > 0 && !bad; n--) l.known.push([num(16), num(26)]);
    at = Math.ceil(at / 8) * 8;
    if (bad || t.charCodeAt(at) !== 123) return null;
    l.size = at;
    return l;
  }
  function pair(v, at) { return [v, Math.min(Math.floor(at), 4503599627370495)]; }
  function contains(known, p) { for (var i = 0; i < known.length; i++) if ((known[i][0] === 0 || known[i][0] === p[0]) && p[1] <= known[i][1]) return true; return false; }
//@end

  // ---- the store ----
  // create({ key, schema, defaults, soundKeys, prefix, storage, maxCodeBytes, maxCodeChars, backupEveryMs, trust })
  //   key: localStorage key. schema/defaults: see validate(). soundKeys: numeric fields that must be sound to write a save
  //   (default: every 'num'/'int' field; every value inside a 'counts' field is always checked too). prefix: 2 capital letters + digit for codes,
  //   default 'SK1'. maxCodeBytes: biggest save a code may unpack to (default 262144 = 256 KiB). maxCodeChars: longest pasted text
  //   importCode() will look at (default about 4/3 of maxCodeBytes plus 1024, so 350549). storage: any object with getItem/setItem.
  function create(o) {
    o = o || {};
    var key = o.key, schema = o.schema || {}, defaults = o.defaults || {}, prefix = o.prefix || 'SK1';
    var storage = o.storage || null;
    if (!storage) { try { storage = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { storage = null; } }   // touching localStorage can throw when storage is blocked
//@begin codes
    var maxBytes = o.maxCodeBytes > 0 ? o.maxCodeBytes : DEFAULT_MAX_BYTES;
    var maxChars = o.maxCodeChars > 0 ? o.maxCodeChars : Math.ceil(maxBytes * 4 / 3) + 1024;
//@end
    var fields = fieldsOf(schema);
    var kinds = function (t) { return fields.filter(function (f) { return f[1].type === t; }).map(function (f) { return f[0]; }); };
    var soundKeys = o.soundKeys || kinds('num').concat(kinds('int'));
    var countKeys = kinds('counts');
    var countRules = fields.filter(function (f) { return f[1].type === 'counts'; }).map(function (f) {
      var sp = f[1]; return [f[0], sp.max === 0 ? 0 : sp.max || 1e6, sp.maxKeys === 0 ? 0 : sp.maxKeys > 0 ? sp.maxKeys : DEFAULT_MAX_KEYS]; });
    // Since 2.0.0 a save written in a Chromium-family browser stores each counts map of 32 or more names as [names, counts]: V8 reads and writes
    // two arrays far faster than one object with hundreds of names. unpack() turns them back into maps right after JSON.parse, in every browser.
    function unpack(x) {
      for (var j = 0; j < countRules.length; j++) {
        var f = countRules[j][0], a = x[f];
        if (!Array.isArray(a) || a.length !== 2 || !Array.isArray(a[0]) || !Array.isArray(a[1]) || a[0].length !== a[1].length) continue;
        var ks = a[0], vs = a[1], cap = countRules[j][1], o = bag(), i, k, n, ok = ks.length <= countRules[j][2] && cap > 0;
        for (i = 0; ok && i < ks.length; i++) {
          k = ks[i]; n = vs[i];
          if (typeof k !== 'string' || k.length > 200 || typeof n !== 'number' || !(n >= 1 && n <= cap) || n !== Math.floor(n) || k === '__proto__' || k === 'constructor' || k === 'prototype') ok = false;   // a repeated name keeps its first place and last count, as JSON.parse does with an object
          else o[k] = n;
        }
        if (ok) { if (packedClean) { packedClean.add(o); packedLive++; } x[f] = o; continue; }
        o = {};   // something is off: hand the ordinary checks a plain map with the saved entries, as JSON.parse would have made it
        for (i = 0; i < ks.length; i++) if (typeof ks[i] === 'string') Object.defineProperty(o, ks[i], { value: vs[i], enumerable: true, writable: true, configurable: true });
        x[f] = o;
      }
      return x;
    }
    // The object JSON.stringify writes in a Chromium-family browser, or null when a number is broken (the same rule as soundState).
    function packed(state) {
      if (!isObj(state) || !isSound(state, soundKeys)) return null;
      var o = {}, ks = Object.keys(state), i, j, k, v, names, vs;
      for (i = 0; i < ks.length; i++) if (ks[i] !== '__proto__') o[ks[i]] = state[ks[i]];
      for (j = 0; j < countKeys.length; j++) {
        v = state[countKeys[j]];
        if (!isObj(v)) continue;
        names = Object.keys(v);
        if (names.length < 32) { if (!countsSound(v)) return null; continue; }   // small maps stay objects
        vs = new Array(names.length);
        for (i = 0; i < names.length; i++) { k = v[names[i]]; if (!isNum(k)) return null; vs[i] = k; }
        o[countKeys[j]] = [names, vs];
      }
      return o;
    }
//@begin codes
    var re = new RegExp(escapeRe(prefix) + '([zp])\\.([A-Za-z0-9_-]+)\\.');
    var style = o.codeCheck;
//@end
    var off = false, backupAt = 0, backupEvery = o.backupEveryMs == null ? 60000 : o.backupEveryMs;
//@begin migrate
    var version = o.version > 0 ? Math.floor(o.version) : 0, migrate = typeof o.migrate === 'function' ? o.migrate : null;
//@end
//@begin skipUnchanged
    var skipMs = o.skipUnchangedMs > 0 ? o.skipUnchangedMs : 0;
    var lastProbe = null, lastWriteAt = 0, lastSeen;   // for skipUnchangedMs: the last written text (with seen = 0), when, and its seen
//@end
//@begin compact
    var compact = !!o.compactCodes;
//@end
    var stamp = o.stamp || 'seen', bak = o.backupKey || key + '-backup', damaged = o.damagedKey || '', after = typeof o.afterValidate === 'function' ? o.afterValidate : null;
    var orphan = o.readBackupWithoutMain !== false;   // false: a missing main slot never brings back a leftover backup
//@begin durable
    // durable: true (database 'save-kit-durable:<key>') or a database name: every save is also kept in IndexedDB, see recover().
    var mirror = o.durable ? durableMirror(o.durable === true ? 'save-kit-durable:' + key : String(o.durable), o.indexedDB, function () { return settled || settle(); }, function () { if (line) { line.known = []; lead = null; } }) : null;
    var loadedAt = null, loadedT = '';   // the save load() used: when it was written, and its text ('' when there was none, or it does not fit its mark)
    var other = o.otherKey || key + '-other', pick = typeof o.pick === 'function' ? o.pick : null, otherT = null;
    var line = null, lead = null, lastAt = 0;      // this visit's line of descent, its text, and the time stamp of its last save (always going up, also when the clock does not)
    var settled = false, held = null, early = null, undo = null, forked = false;   // settled: the IndexedDB copy was read and is contained in this game (or was handed over). held: it is not. early: last save made before settled
    function tick() { return lastAt = Math.max(Math.floor(Date.now()), lastAt + 1); }
    function trace() {   // where this visit's saves come from; worked out at the first save or recover() after a load()
      if (loadedAt === null) {   // no load() yet: the main slot as it is now
        var t = textOf(key), x = parseSlot(t), sl = x && !doubt ? stampOf(x) : undefined;
        loadedAt = isNum(sl) ? sl : 0; loadedT = x && !doubt ? t : '';
      }
      if (line && line.src === loadedT) return;
      var l = readLine(loadedT), v = line ? line.v : 1 + Math.floor(Math.random() * 4294967295);
      if (line && l && l.v === v) { line.src = loadedT; return; }   // our own save read back
      line = { v: v, open: !!line && line.open, src: loadedT, parent: loadedT ? pair(l ? l.v : 0, loadedAt) : null,
        known: !loadedT ? [] : !l ? [pair(0, loadedAt)] : l.open ? l.known.concat([pair(l.v, loadedAt)]).slice(-3) : l.known };
      lead = null;
    }
    function leadNow() { trace(); return lead || (lead = sumsOf(lineText(line))); }
    function led(t) { var l = leadNow(); return trustMe ? l.t + t : sealed(t, l); }   // the save text with this visit's line in front, and its check mark
    // The copy was read. true: this game contains it (or it is unusable), so saves may replace it. false: it holds progress this game does not have.
    function settle() {
      if (held) return false;
      trace();
      var r = mirror.rec, l, x, at;
      if (!whole(r)) { accept(null); return true; }
      l = readLine(r.t);
      if (isNum(r.at) && isOurs(l, r.at)) { accept(pair(l ? l.v : 0, r.at)); return true; }   // the usual case: no need to parse the copy
      x = parseSlot(r.t); at = x ? stampOf(x) : undefined;
      if (!x || doubt || badFields(x) > 0 || !isNum(at)) { accept(null); return true; }
      if (isOurs(l, at)) { accept(pair(l ? l.v : 0, at)); return true; }
      held = { t: r.t, l: l, at: at, p: pair(l ? l.v : 0, at) };
      return false;
    }
    function isOurs(l, at) { return (!!l && l.v === line.v) || contains(line.known, pair(l ? l.v : 0, at)); }
    function accept(p) {
      settled = true; held = null; line.open = true; line.known = p ? [p] : []; lead = null;
      var t = early, n;
      early = null;
      if (!t) return;
      n = relabel(t);   // a save made before the copy answered says "not read yet": say it right in both places
      try { if (textOf(key) === t) storage.setItem(key, n); } catch (e) {}
      mirror.swap(t, n);
    }
    function relabel(t) { var l = readLine(t); return led(t.slice(l ? l.size : 0, markOf(t) ? -16 : t.length)); }   // the same save with this visit's line in front
    function setOther(t) { otherT = t; try { if (t === null) storage.removeItem(other); else storage.setItem(other, t); } catch (e) {} }
    // Did save a (the copy) come out of save b (the main slot), so that nothing is lost by taking a?
    function follows(l, at, lb, atb) {
      if (!l) return at > atb;
      if (!lb) return l.parent && l.parent[0] === 0 ? atb <= l.parent[1] : at > atb;
      return l.v === lb.v || (!!l.parent && l.parent[0] === lb.v && atb <= l.parent[1]);
    }
//@end

//@begin migrate
    // Runs the game's migrate(save, fromVersion) on a save written with a lower `version` (no `v` counts as 0); a migrate that
    // throws or returns a non-object leaves the save as it was. The save is a copy, so migrate may change it freely.
    function upgrade(raw) {
      if (!migrate || !version) return raw;
      var from = isNum(raw.v) ? Math.floor(raw.v) : 0;
      if (from >= version) return raw;
      try { var r = migrate(JSON.parse(JSON.stringify(raw)), from); return isObj(r) ? r : raw; } catch (e) { return raw; }
    }
    function copyOf(x) { var c = {}; Object.keys(x).forEach(function (k) { c[k] = x[k]; }); return c; }
//@else
//@     function upgrade(raw) { return raw; }
//@end

    // How many fields hold a broken number (numbers in soundKeys, and values inside counts fields).
    function badFields(x) {
      var n = 0, i, v;
      for (i = 0; i < soundKeys.length; i++) { v = x[soundKeys[i]]; if (v !== undefined && !isNum(v)) n++; }
      for (i = 0; i < countKeys.length; i++) if (!countsSound(x[countKeys[i]])) n++;
      return n;
    }
    function soundState(x) { return isObj(x) && badFields(x) === 0; }
    function textOf(slot) { try { return storage.getItem(slot); } catch (e) { return undefined; } }   // null = empty slot, undefined = storage refused
    var plainText = new WeakSet(), hasRaw = kinds('raw').length > 0;   // parsed slots whose text names no __proto__, constructor or prototype key: JSON.parse already made fresh plain objects of them (only looked for when the schema has a raw field)
    var doubt = false;   // set by parseSlot(): the slot's check mark does not fit its text
    function parseSlot(t) {
      doubt = false;
      try {
        if (t && t.charCodeAt(t.length - 1) !== 125) { var mk = markOf(t); if (mk) { doubt = mk === 2; t = t.slice(0, -16); } }
        var x = strip && t ? parseStripped(t) : JSON.parse(t || 'null');
        if (isObj(x)) { if (JSC && t.indexOf('\\') < 0 && !longRun(t)) shortRoots.add(x); if (countRules.length && t.indexOf('[[') >= 0) unpack(x); if (hasRaw && t.indexOf('__proto__') < 0 && t.indexOf('constructor') < 0 && t.indexOf('prototype') < 0) plainText.add(x); return x; }
      } catch (e) {}
      return null;
    }
    function readSlot(slot) { return parseSlot(textOf(slot)); }
    // Schema check, then the game's own afterValidate(clean, raw) if there is one: it may change `clean` in place, return a replacement object, or return
    // false/null to refuse the save. A hook that throws is ignored (the schema-checked state is used). Returns null when refused.
    function finish(raw) { return hook(finishC(raw), raw); }
    function finishC(raw) {   // the schema-checked state, before afterValidate
      var c, was = trusted;
      trusted = plainText.has(raw) && !(typeof migrate !== 'undefined' && migrate && version && isNum(raw.v) && raw.v < version);
      try { c = validateWith(fields, defaults, upgrade(raw)); } finally { trusted = was; }
      return c;
    }
    // The main slot checked once, before it is known whether the backup is needed: { c: clean state, bad: broken fields }. When every counts field came through the
    // clean fast path unchanged, none of them can hold a broken number, so only the plain number fields are counted again. null when a migrate would change the save.
    function checkMain(raw) {
      if (typeof migrate !== 'undefined' && migrate && version && !(isNum(raw.v) && Math.floor(raw.v) >= version)) return null;
      var c, i, v, n = 0, was = trusted;
      trusted = plainText.has(raw); cleanHits = 0; countsSeen = 0; countsBad = 0; fresh = true;
      try { c = validateWith(fields, defaults, raw); } finally { trusted = was; fresh = false; }
      if (cleanHits + countsSeen !== countKeys.length) return { c: c, bad: badFields(raw) };   // a counts field was not looked at whole: count again the old way
      n = countsBad;
      for (i = 0; i < soundKeys.length; i++) { v = raw[soundKeys[i]]; if (v !== undefined && !isNum(v)) n++; }
      return { c: c, bad: n };
    }
    function hook(c, raw) {
      var r;
      if (!after) return c;
      try { r = after(c, raw); } catch (e) { return c; }
      return r === false || r === null ? null : isObj(r) ? r : c;
    }
    var warmed = null;   // what warm() found: { out, mt, bt }; load() hands it out once
    // Since 2.3.0, trust: true (off by default) skips every check: load() hands back the stored JSON as it is (the backup only when the main slot is
    // missing or not a JSON object), and save() writes the state without looking at it. No schema, defaults, soundKeys, migrate or afterValidate.
    var trustMe = o.trust === true;
    // Since 2.6.0, in Chromium-family browsers, when nothing can look at the stored stamp (no afterValidate, no migrate, not trust, the stamp is not a schema field or in soundKeys),
    // a slot text ending in ,"seen":<digits>} (how save() writes it) is parsed without that last name, and the stamp is kept beside the object. load() drops
    // the stamp anyway; parsing it away spares V8 a delete that turns the object into a slow dictionary (WebKitGTK and Firefox delete cheaply, and in
    // WebKitGTK the cut text parsed slower, so they keep the plain parse).
    var strip = V8 && !trustMe && !after && !(typeof migrate !== 'undefined' && migrate) && !has(schema, stamp) && soundKeys.indexOf(stamp) < 0 && typeof WeakMap === 'function';
    var stamps = strip ? new WeakMap() : null, tail = ',' + JSON.stringify(String(stamp)) + ':';
    function parseStripped(t) {
      var n = t.length, i, j, c, k, x;
      if (t.charCodeAt(n - 1) === 125 && (i = t.lastIndexOf(tail)) > 1) {
        j = i + tail.length; c = t.charCodeAt(j); k = t.charCodeAt(i - 1);
        if (c >= 49 && c <= 57 && n - 1 - j <= 16 && (k === 34 || k === 93 || k === 125 || k === 101 || k === 108 || (k >= 48 && k <= 57))) {   // a whole number with no leading zero, right after the end of a value
          for (k = j + 1; k < n - 1; k++) { c = t.charCodeAt(k); if (c < 48 || c > 57) break; }
          if (k === n - 1) {
            try { x = JSON.parse(t.slice(0, i) + '}'); } catch (e) { x = undefined; }
            if (isObj(x)) { stamps.set(x, +t.slice(j, n - 1)); return x; }
          }
        }
      }
      return JSON.parse(t);
    }
    function stampOf(x) { return has(x, stamp) ? x[stamp] : stamps ? stamps.get(x) : undefined; }
    // Since 2.6.0, for the main slot (just parsed, so nobody else holds it): when every field already holds what validate() would give, or only needs a
    // value put in its place, the parsed object itself is the clean state (no new object, no second set of names). null when anything needs the
    // ordinary path: a broken number (the backup may then win), a name the schema does not list, a counts map of 32 names or more, or an afterValidate,
    // migrate or trust option. The result is the same as validate() gives, names in the stored order.
    var reusable = !trustMe && !after && !(typeof migrate !== 'undefined' && migrate);
    var extraSound = null;   // soundKeys that reuse() does not see as num/int fields (looked at as badFields() does); worked out at the first reuse(), so create() stays cheap
    function extras() {
      var ni = {}, i, out = [];
      for (i = 0; i < fields.length; i++) if (fields[i][1].type === 'num' || fields[i][1].type === 'int') ni[fields[i][0]] = 1;
      for (i = 0; i < soundKeys.length; i++) if (soundKeys[i] in Object.prototype || !has(ni, soundKeys[i])) out.push(soundKeys[i]);
      return out;
    }
    function reuse(x) {
      if (Object.getPrototypeOf(x) !== Object.prototype) return null;
      var i, j, f, k, t, v, w, d, n = 0, fix = null, ks, wasT;
      for (i = 0; i < fields.length; i++) {
        f = fields[i]; k = f[0]; t = f[1].type;
        v = f[2] ? (has(x, k) ? x[k] : undefined) : x[k];
        d = defaults[k];
        if (v === undefined) { (fix || (fix = [])).push(k, cleanField(f[1], undefined, d)); continue; }
        n++;
        if (t === 'int') { if (!isNum(v)) return null; if (v !== Math.floor(v) || v > f[3]) (fix || (fix = [])).push(k, Math.min(Math.floor(v), f[3])); }
        else if (t === 'num') { if (!isNum(v)) return null; }
        else if (t === 'flag') { if (v !== 1 && v !== 0) (fix || (fix = [])).push(k, d === 1 ? 1 : 0); }
        else if (t === 'str') { if (!(typeof v === 'string' && v.length <= (f[1].max === 0 ? 0 : f[1].max || 200))) (fix || (fix = [])).push(k, d == null ? '' : d); }
        else if (t === 'counts') {
          if (isObj(v)) { ks = Object.keys(v); if (ks.length >= 32) return null; for (j = 0; j < ks.length; j++) if (!isNum(v[ks[j]])) return null; }
          (fix || (fix = [])).push(k, cleanField(f[1], v, d));   // small maps are copied into a map without a prototype, as validate() does
        } else {
          wasT = trusted; trusted = plainText.has(x);
          try { w = cleanField(f[1], v, d); } finally { trusted = wasT; }
          if (w !== v) (fix || (fix = [])).push(k, w);
        }
      }
      if (!extraSound) extraSound = extras();
      for (i = 0; i < extraSound.length; i++) { v = x[extraSound[i]]; if (v !== undefined && !isNum(v)) return null; }
      var drop = !has(schema, stamp) && has(x, stamp);
      j = 0; for (k in x) j++;
      if (j !== n + (drop ? 1 : 0)) return null;   // a name the schema does not list
      if (fix) for (i = 0; i < fix.length; i += 2) x[fix[i]] = fix[i + 1];
      if (drop) delete x[stamp];
      return x;
    }
    // Since 2.6.0: from the third load() of the same main-slot text on, load() starts from a copy of the schema-checked state made then (the main slot was
    // sound, so the backup never mattered) instead of parsing and checking the text again. afterValidate still runs on every load, on fresh copies of
    // that state and of the parsed slot, so a hook that answers differently now is still heard (a refusal reads both slots again). Not with migrate or trust.
    var memoOK = !trustMe && !(typeof migrate !== 'undefined' && migrate);
    var memoT = null, memo = null, lastT = null;   // lastT: the main-slot text of the last full load (the copy is only made when the same text comes back, so a page's first load pays nothing for it)
    function deep(v, depth) {
      if (v === null || typeof v !== 'object' || depth > 40) return v;
      var c, i, ks;
      if (Array.isArray(v)) { c = new Array(v.length); for (i = 0; i < v.length; i++) c[i] = deep(v[i], depth + 1); return c; }
      c = Object.getPrototypeOf(v) === null ? bag() : {}; ks = Object.keys(v);
      for (i = 0; i < ks.length; i++) { if (ks[i] === '__proto__') Object.defineProperty(c, ks[i], { value: deep(v[ks[i]], depth + 1), enumerable: true, writable: true, configurable: true }); else c[ks[i]] = deep(v[ks[i]], depth + 1); }
      return c;
    }
    function flat(x, nest) { var c = { ...x }, i; if (nest) for (i = 0; i < nest.length; i++) c[nest[i]] = deep(c[nest[i]], 0); return c; }
    // A private copy of the checked state c (and, with afterValidate, of the parsed slot raw), taken before anyone can change them; null if c is not a plain object.
    function snap(c, raw) {
      if (!isObj(c) || Object.getPrototypeOf(c) !== Object.prototype || has(c, '__proto__')) return null;
      var n = [], k, m = { c: null, n: null, r: null, rn: null, at: 0, plain: false, short: false };
      for (k in c) if (typeof c[k] === 'object' && c[k] !== null) n.push(k);
      m.n = n.length ? n : null; m.c = flat(c, m.n);
      if (after) {
        if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || has(raw, '__proto__')) return null;
        n = []; for (k in raw) if (typeof raw[k] === 'object' && raw[k] !== null) n.push(k);
        m.rn = n.length ? n : null; m.r = flat(raw, m.rn); m.plain = plainText.has(raw); m.short = shortRoots.has(raw);
      }
      return m;
    }
    function recall() {
      var c = flat(memo.c, memo.n), r;
      if (!after) return c;
      r = flat(memo.r, memo.rn); if (memo.plain) plainText.add(r); if (memo.short) shortRoots.add(r);
      return hook(c, r);
    }
    function trustSlot(t) { try { var x = JSON.parse(t || 'null'); if (!isObj(x)) return null; if (countRules.length && t.indexOf('[[') >= 0) unpack(x); return x; } catch (e) { return null; } }
    function readNow(given, want) {
      try {
        if (trustMe) { var tm = given !== undefined ? given : textOf(key), tx = trustSlot(tm), tb; if (!tx && (tm !== null || orphan)) tx = trustSlot(tb = textOf(bak)); return { out: tx, mt: tm, bt: tb, from: !tx ? null : tb === undefined ? 'main' : 'backup', bad: !!tm && tb !== undefined, at: tx ? tx[stamp] : 0 }; }
        var mt = given !== undefined ? given : textOf(key), a = parseSlot(mt), odd = doubt, b = null, bt, first, second, out = null, used = null, r, pend = null;
        if (mt === null && !orphan) return { out: null, mt: mt, from: null, bad: false, at: 0 };
        var sa = a ? stampOf(a) : undefined;   // read before reuse() takes the stamp off
        if (a && !odd && reusable && (r = reuse(a))) {
//@begin durable
          loadedAt = isNum(sa) ? sa : 0; loadedT = mt;
//@end
          if (want && memoOK) { try { pend = snap(r, null); } catch (e) { pend = null; } }
          return { out: r, mt: mt, bt: undefined, pend: pend, from: 'main', bad: false, at: sa };
        }
        var pre = a && countKeys.length ? checkMain(a) : null, badA = (pre ? pre.bad : a ? badFields(a) : 0) + (odd ? 1 : 0), badB, oddB = false;   // a check mark that does not fit counts like one broken number: the backup wins if it is sound
        if (!a || badA > 0) { b = parseSlot(bt = textOf(bak)); oddB = doubt; badB = b ? badFields(b) + (doubt ? 1 : 0) : 0; }   // a sound main slot can never lose to the backup, so only read the backup when it could matter
        if (a || b) {
          first = !b ? a : !a ? b : (badB < badA ? b : a);
          var c0;
          if (pre && first === a) c0 = pre.c;
          else { fresh = true; try { c0 = finishC(first); } finally { fresh = false; } }
          if (want && first === a && !b && memoOK) { try { pend = snap(c0, a); } catch (e) { pend = null; } }
          out = hook(c0, first);
          used = first;
          if (!out) {   // refused by afterValidate: try the other slot
            second = first === a ? (b || parseSlot(bt = textOf(bak))) : a; if (second && second !== a && second !== b) oddB = doubt;
            out = second ? finish(second) : null; used = second;
          }
        }
        if (damaged && mt && (!a || odd || used !== a)) { try { storage.setItem(damaged, mt); } catch (e) {} }
//@begin durable
        var su = used ? stampOf(used) : undefined; loadedT = used && !(used === a ? odd : oddB) ? (used === a ? mt : bt) : ''; loadedAt = isNum(su) && loadedT ? su : 0;   // a save that does not fit its mark never hides a sound durable copy
//@end
        return { out: out, mt: mt, bt: bt, pend: out && used === a && bt === undefined ? pend : null, from: !out ? null : used === a ? 'main' : 'backup', bad: !!mt && (!a || badA > 0), at: used ? stampOf(used) : 0 };
      } catch (e) { return { out: null, mt: undefined, bt: undefined, from: null, bad: false, at: 0 }; }
    }
    var last = null;   // how the last load() went, for lastLoad()
    function putMain(txt) {   // the spare copy gives up its room for one more try, and goes back if that fails too (it may be the only good save)
      try { storage.setItem(key, txt); } catch (e) {
        var spare = storage.getItem(bak);
        if (spare === null) throw e;
        storage.removeItem(bak);
        try { storage.setItem(key, txt); } catch (e2) { try { storage.setItem(bak, spare); } catch (e3) {} throw e2; }
      }
    }
    var api = {
      validate: function (input) { return validateWith(fields, defaults, input); },
      // Returns a clean state rebuilt from the better slot (the main slot unless the backup has fewer broken numbers), else null.
      // With damagedKey, main-slot text that was not used (unreadable, refused by afterValidate, or worse than the backup) is copied there first.
      load: function () {
        var w = warmed;
        warmed = null;
        if (w) { try { if (textOf(key) === w.mt && (w.bt === undefined || textOf(bak) === w.bt)) { last = w; return w.out; } } catch (e) {} }   // warm() already did this load and neither slot changed since
        var t = textOf(key), c;
        if (memoT !== null && t === memoT) {
          try { c = recall(); } catch (e) { c = null; }
          if (c) {
//@begin durable
            loadedAt = memo.at; loadedT = memo.t;
//@end
            last = memo.info;
            return c;
          }
        }
        var r = readNow(t, typeof t === 'string' && t === lastT);
        last = r; memoT = null; lastT = typeof r.mt === 'string' && r.out ? r.mt : null;
        if (r.pend && typeof r.mt === 'string') {
          memo = r.pend; memoT = r.mt; memo.info = { from: r.from, bad: r.bad, at: r.at };
//@begin durable
          memo.at = loadedAt; memo.t = loadedT;
//@end
        }
        return r.out;
      },
      // Since 2.8.0: how the last load() went. from: 'main', 'backup' or null (nothing loaded). damaged: true when the main save was there but unreadable, changed since
      // it was written, or holding a broken number. savedAt: when the save that was used was written (ms, 0 if unknown). Tell the player when from is 'backup' and damaged is true.
      lastLoad: function () { return { from: last ? last.from : null, damaged: !!last && last.bad, savedAt: last && isNum(last.at) ? last.at : 0 }; },
      // Since 2.1.0 (off unless called): does load()'s reading and checking now, for example while the game's page is still starting, so the next
      // load() only compares the stored text (a few microseconds) and hands over the same result. Any save() or a changed slot makes load() read again.
      // The game's afterValidate runs during warm(). Returns true when a save was found. Never throws.
      warm: function () { warmed = null; try { warmed = readNow(); return !!warmed.out; } catch (e) { warmed = null; return false; } },
      // Writes the state. Returns false (and writes nothing) if a number is broken, saving is switched off, or storage fails.
      // Returns true when the main slot was written, even if the backup write failed (the backup is tried again next time).
      // With the skipUnchangedMs option, a save whose fields are all the same as the last written one (only `seen` differs) is not written
      // again until that many ms have passed; save(state, true) always writes.
      save: function (state, force) {
        warmed = null;
        try {
          if (off || !storage) return false;
          var usePk = V8 && countKeys.length > 0 && !trustMe, pk = usePk ? packed(state) : null;   // Chromium-family browsers: the [names, counts] form, checked while it is made
          if (trustMe ? !isObj(state) : usePk ? !pk : !soundState(state)) return false;
          var now = Date.now(), probe = null;
//@begin durable
          if (mirror) now = tick();
//@end
//@begin migrate
          if (version) { state.v = version; if (pk) pk.v = version; }
//@end
//@begin skipUnchanged
          if (skipMs) {
            state[stamp] = 0; if (pk) pk[stamp] = 0; probe = JSON.stringify(pk || state);
            if (force !== true && probe === lastProbe && now - lastWriteAt < skipMs) { state[stamp] = lastSeen; return true; }
          }
//@end
          state[stamp] = now; if (pk) pk[stamp] = now;
          var txt = JSON.stringify(pk || state);
//@begin durable
          if (mirror) { txt = led(txt); undo = null; if (!settled) early = txt; } else
//@end
          if (!trustMe) txt = sealed(txt);
          // Storage full: the durable copy, which has room of its own, still takes this save, and recover() brings it back at the next start.
          // save() still returns false: that write is not finished yet (flushed() tells when, and whether, it was kept).
          try { putMain(txt); } catch (e) {
//@begin durable
            if (mirror) mirror.write(txt, now);
//@end
            throw e;
          }
//@begin durable
          if (mirror) mirror.write(txt, now);
//@end
//@begin skipUnchanged
          lastProbe = probe; lastWriteAt = now; lastSeen = now;
//@end
          if (Date.now() - backupAt > backupEvery) {
            try { storage.setItem(bak, txt); backupAt = Date.now(); } catch (e) { /* storage full: the main slot is safe */ }
          }
          return true;
        } catch (e) {
//@begin skipUnchanged
          lastProbe = null;
//@end
          return false;
        }
      },
      forceBackupNext: function () { backupAt = 0; },
//@begin durable
      // With the durable option: -> Promise<clean state or null>, never rejects. Resolves the IndexedDB copy when it holds progress that the save load() returned
      // (or, before any load(), the main slot) does not contain, else null. A browser that crashed can lose the last stretch of localStorage writes (Chromium
      // about a minute, Firefox about 10 s) while the strict IndexedDB copy keeps every finished save. load() stays synchronous and fast; call recover() right
      // after it and switch to the state it gives, if any. The copy is also written back to the main slot.
      // Since 2.9.0 "contains" goes by descent, not by the clock (see "line of descent"), and until recover() has handed the copy over, no save replaces it. A game that
      // cannot use the state right now calls recoverLater(). When the main save has progress of its own too (lastRecover().fork), the copy is given and the main save is
      // set aside (otherSave()), unless pick(copy, current) says false: then the current game stays, the copy is set aside, and the answer is null.
      recover: function () {
        if (!mirror) return Promise.resolve(null);
        return mirror.look().then(function (read) {
          try {
            if (!read || off || settled || settle()) return null;
            var h = held, mt = textOf(key), x = parseSlot(mt), at = x && !doubt ? stampOf(x) : undefined, out, now, stay = false;
            forked = !!x && !doubt && !follows(h.l, h.at, readLine(mt), isNum(at) ? at : 0);
            if (forked && pick) now = finish(x);
            out = finish(parseSlot(h.t));
            if (!out) { forked = false; accept(null); return null; }   // refused by afterValidate: of no use to this game
            if (now) { try { stay = pick(out, now) === false; } catch (e) {} }
            if (stay) {
              early = null; setOther(h.t); accept(h.p);
              at = isNum(at) ? at : 0; lastAt = Math.max(lastAt, at); mt = relabel(mt);   // the game that stays now counts as a save of this visit
              try { storage.setItem(key, mt); } catch (e) {}
              mirror.write(mt, at);
              return null;
            }
            undo = { t: mt, line: line, early: early, held: h, other: textOf(other) };
            line = { v: line.v, open: true, src: line.src, parent: h.p, known: [] };
            early = null; accept(h.p); mirror.drop();   // a save still waiting belongs to the older game
            try { putMain(h.t); } catch (e) { /* no room: the durable copy keeps it */ }
            if (forked) setOther(mt);
//@begin skipUnchanged
            lastProbe = null;
//@end
            return out;
          } catch (e) { return null; }
        });
      },
      // Since 2.9.0. Call it instead of using the state recover() just gave (say, the player is already in the middle of a game): the main slot goes back to the game being
      // played, the copy stays safe in IndexedDB, and the next recover(), now or at the next start, offers it again. false when it is too late (a save was made since).
      recoverLater: function () {
        if (!undo) return false;
        var u = undo;
        undo = null;
        try { if (textOf(key) === u.held.t) { if (typeof u.t === 'string') putMain(u.t); else storage.removeItem(key); } } catch (e) {}
        if (forked) setOther(typeof u.other === 'string' ? u.other : null);
        line = u.line; early = u.early; held = u.held; settled = false; lead = null; forked = false;
        return true;
      },
      // Since 2.9.0. failed: the IndexedDB copy could not be read (this visit's saves are in the main slot only). waiting: it was read and holds progress this game does not have.
      // fork: the last copy found and the main save each had progress the other lacks, so one of them was set aside.
      lastRecover: function () { return { failed: !!mirror && mirror.state === 2, waiting: !!held, fork: forked }; },
      // Since 2.9.0: the save that was set aside at the last fork (clean state, or null). Show it to the player as a choice; to switch to it, use it as the state and save() it.
      // otherSave(true) also removes it.
      otherSave: function (clear) {
        var t = null, x = null;
        try { t = textOf(other); if (typeof t !== 'string') t = otherT; x = t ? parseSlot(t) : null; x = x ? finish(x) : null; } catch (e) { x = null; }
        if (clear) setOther(null);
        return x;
      },
      // Since 2.9.0. Call it just before saving a game that replaces the old one on purpose (start over, an opened save code): an IndexedDB copy that could not be read
      // yet then counts as replaced too, instead of coming back later. stageImport() does this by itself.
      startOver: function () {
        if (!mirror) return;
        trace();
        var r = mirror.rec;
        line = { v: line.v, open: line.open, src: line.src, parent: null, known: [pair(0, Math.max(tick(), r && isNum(r.at) ? r.at : 0))] };
        held = early = undo = lead = null; forked = false;
        if (mirror.state === 1) { settled = true; line.open = true; }
      },
      // With the durable option: -> Promise<boolean> once the newest save so far is in IndexedDB (false if IndexedDB refused it).
      flushed: function () { return mirror ? mirror.flushed() : Promise.resolve(false); },
//@end
      // Switches saving off (true) or on (false). Used while a loaded save waits for a page reload, so the old game can't overwrite it.
      pause: function (v) { off = v !== false; },
//@begin autosave
      // Calls getState() and saves: every `every` ms, on pagehide, and when the page is hidden. A getState() that throws is skipped.
      autosave: function (getState, every) {
        var tick = function (force) { var s; try { s = getState(); } catch (e) { return; } api.save(s, force === true); };
        var iv = setInterval(tick, every || 2000);
        function onLeave() { tick(true); }   // leaving or hiding the page always writes, even with skipUnchangedMs
        function onHide() { if (typeof document !== 'undefined' && document.hidden) { api.forceBackupNext(); tick(true); } }
        if (typeof window !== 'undefined') { window.addEventListener('pagehide', onLeave); document.addEventListener('visibilitychange', onHide); }
        return function stop() { clearInterval(iv); if (typeof window !== 'undefined') { window.removeEventListener('pagehide', onLeave); document.removeEventListener('visibilitychange', onHide); } };
      },
//@end
//@begin codes
      // -> Promise<string> like 'SK1z.<data>.<check>' (z = squeezed, p = plain; whichever is shorter). Rejects with a message (string)
      //    when there is no state, a number is broken, or the save is bigger than maxCodeBytes. Never throws.
      exportCode: function (state) {
        try {
          if (!isObj(state)) return Promise.reject('There is nothing to make a code from yet.');
          if (!soundState(state)) return Promise.reject('A number in the game is broken, so no code was made. Reload the page and try again.');
          try { state[stamp] = Date.now(); } catch (e) {}
          var body = state;
//@begin compact
          if (compact) {   // only the schema's fields that differ from their default (and `seen` only if the schema lists it)
            body = {};
            Object.keys(schema).forEach(function (k) { if (has(state, k) && !(has(defaults, k) && JSON.stringify(state[k]) === JSON.stringify(defaults[k]))) body[k] = state[k]; });
          }
//@end
//@begin migrate
          if (version) { if (body === state) body = copyOf(state); body.v = version; }
//@end
          var raw = new TextEncoder().encode(JSON.stringify(body));
          if (raw.length > maxBytes) return Promise.reject('This save is too big to turn into a code.');
          var plain = toB64(raw);
          var done = function (flag, d) { return prefix + flag + '.' + d + '.' + checksum(d, style); };
          if (!canSqueeze()) return Promise.resolve(done('p', plain));
          return deflate(raw).then(function (b) { var z = toB64(b); return z.length < plain.length ? done('z', z) : done('p', plain); }, function () { return done('p', plain); });
        } catch (e) { return Promise.reject('This save could not be turned into a code.'); }
      },
      // -> Promise<clean state>; rejects with a short human-readable message (string). Never throws.
      //    Refuses text longer than maxCodeChars, and stops unpacking when the result passes maxCodeBytes.
      importCode: function (text) {
        try {
          var t = String(text == null ? '' : text);
          if (t.length > maxChars) return Promise.reject(TOO_BIG);
          var flat = t.replace(/\s+/g, '');
          var m = re.exec(flat);
          if (!m) return Promise.reject(flat.indexOf(prefix) >= 0 ? INCOMPLETE : 'That is not a save code for this game.');
          var want = checksum(m[2], style);
          if (flat.substr(m.index + m[0].length, want.length) !== want) return Promise.reject(INCOMPLETE);
          var bytes;
          try { bytes = fromB64(m[2]); } catch (e) { return Promise.reject(DAMAGED); }
          var get;
          if (m[1] === 'z') get = canSqueeze() ? inflate(bytes, maxBytes) : Promise.reject('This browser cannot open that code. Try a newer browser.');
          else get = bytes.length > maxBytes ? Promise.reject(TOO_BIG) : Promise.resolve(bytes);
          return get.then(function (b) {
            var x = JSON.parse(new TextDecoder().decode(b));
            if (!soundState(x)) throw 0;
            x = finish(x);
            if (!x) throw 0;
            return x;
          }).catch(function (e) { throw typeof e === 'string' ? e : DAMAGED; });
        } catch (e) { return Promise.reject(DAMAGED); }
      },
//@begin files
      // Since 2.8.0: progress kept outside the browser, where clearing the browser's data cannot reach it. The file holds the same text exportCode() gives.
      // saveFile(state, name) -> Promise<true> once the browser was asked: it downloads a small text file (default name '<key>-save.txt'). Call it from a click. Rejects like exportCode().
      saveFile: function (state, name) {
        return api.exportCode(state).then(function (code) {
          var url = URL.createObjectURL(new Blob([code + '\n'], { type: 'text/plain' })), a = document.createElement('a');
          a.href = url; a.download = name || String(key).replace(/[^\w.-]+/g, '-') + '-save.txt'; a.style.display = 'none';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          return true;
        }).catch(function (e) { throw typeof e === 'string' ? e : 'This browser could not save the file.'; });
      },
      // openFile(file) -> Promise<clean state>, for a File from <input type="file"> or a drop. Rejects like importCode(); a file that is too big is not read.
      openFile: function (file) {
        if (!file || !isNum(file.size)) return Promise.reject('Pick a save file first.');
        if (file.size > maxChars * 3) return Promise.reject('That file is too big to be a save file.');
        return (file.text ? file.text() : new Response(file).text()).then(function (t) { return api.importCode(t); }, function () { return Promise.reject('That file could not be read.'); });
      },
//@end
//@end
//@begin onOtherTab
      // Calls cb(cleanState, event) when ANOTHER tab of this site changes the save (the browser never tells the tab that wrote it), or
      // cb(null, event) when it removed the save. Use it to stop an old tab from overwriting newer progress: pause(true) and offer a reload.
      // Returns a function that stops listening. Does nothing outside a browser.
      onOtherTab: function (cb) {
        if (typeof window === 'undefined' || !window.addEventListener || typeof cb !== 'function') return function () {};
        function on(e) {
          if (e.key !== null && e.key !== key) return;   // key null: the other tab cleared all storage
          if (e.storageArea && storage && e.storageArea !== storage) return;
          var x = null, clean = null;
          try { x = e.newValue == null ? null : parseSlot(e.newValue); } catch (err) {}   // parseSlot also turns [names, counts] back into maps
          try { if (isObj(x)) clean = finish(x); } catch (err) {}
          try { cb(clean, e); } catch (err) {}
        }
        window.addEventListener('storage', on);
        return function () { window.removeEventListener('storage', on); };
      },
//@end
//@begin persist
      // Asks the browser not to delete this site's storage when space runs low (and, in Safari, after a long time unvisited). Resolves
      // true if storage is now (or already was) persistent, false if refused or unsupported; never rejects. The browser may say no.
      persist: function () {
        try {
          var sm = navigator.storage;
          if (sm && sm.persist) return (sm.persisted ? sm.persisted() : Promise.resolve(false)).then(function (p) { return p || sm.persist(); }).then(Boolean, function () { return false; });
        } catch (e) {}
        return Promise.resolve(false);
      },
//@end
//@begin stageImport
      // Stores an imported state for the next page load: keeps the current game in `<key>-before-load`, pauses saving.
      // Call location.reload() afterward. Returns false if storage refused.
      stageImport: function (imported, currentState) {
//@begin durable
        var was = null;
//@end
        try {
          imported[stamp] = Date.now();
//@begin durable
          if (mirror) { trace(); was = { l: line, s: settled, h: held, e: early }; api.startOver(); imported[stamp] = tick(); }
//@end
//@begin migrate
          if (version) imported.v = version;   // it already went through migrate
//@end
          if (currentState) storage.setItem(key + '-before-load', JSON.stringify(currentState));
          off = true;
//@begin skipUnchanged
          lastProbe = null;
//@end
          var txt = JSON.stringify(imported);
//@begin durable
          if (mirror) txt = led(txt); else
//@end
          if (!trustMe) txt = sealed(txt);
          storage.setItem(key, txt);
          storage.setItem(bak, txt);
          return true;
        } catch (e) {
//@begin durable
          if (was) { line = was.l; settled = was.s; held = was.h; early = was.e; lead = null; }
//@end
          off = false; return false;
        }
      }
//@end
    };
    return api;
  }

//@begin large
  // ---- large saves (IndexedDB) ----
  // createLarge({ name, schema, defaults, soundKeys, backupEveryMs, stamp, afterValidate, version, lock, skipUnchangedMs, indexedDB })
  // The same checks and backup slot as create(), over IndexedDB, for saves of a few MB and up (localStorage holds about 5 MB for the whole site).
  // Every call returns a Promise and never rejects. load() resolves null both when there is no save and when the browser's storage could not be opened or read;
  // readFailed() tells the two apart, and after a failed read save() writes nothing until the storage reads again (see put()) or startOver() is called. A save is stored as its JSON text plus the text length, in one transaction with the
  // backup slot, so a half-written save cannot exist (the browser's own storage adds its own checksums); load() ignores a slot whose
  // text is cut short or is not a JSON object and falls back to the other slot.
  // While a write is running, newer saves wait and only the newest is written (each caller's Promise resolves true once that save or a newer one is stored).
  function createLarge(o) {
    o = o || {};
    var dbName = o.name || 'save-kit-large', schema = o.schema || {}, defaults = o.defaults || {}, stamp = o.stamp || 'seen';
    var fields = fieldsOf(schema), after = typeof o.afterValidate === 'function' ? o.afterValidate : null;
    var kinds = function (t) { return fields.filter(function (f) { return f[1].type === t; }).map(function (f) { return f[0]; }); };
    var soundKeys = o.soundKeys || kinds('num').concat(kinds('int')), countKeys = kinds('counts'), hasRaw = kinds('raw').length > 0;
    var version = o.version > 0 ? Math.floor(o.version) : 0;
    var backupEvery = o.backupEveryMs == null ? 60000 : o.backupEveryMs, backupAt = 0, off = false;
    var idb = 'indexedDB' in o ? o.indexedDB : typeof indexedDB !== 'undefined' ? indexedDB : null, dbp = null;
    var last = null, there = {};   // last: how the last load() went, for lastLoad(); there: whether a slot held a record when it was read
    var unread = false, had = false, loading = null, overs = 0, FAIL = {};   // had: this page had a good load or save; loading: settles when every running load() has answered; overs: times the block was lifted by startOver(), clear() or empty storage; unread: the last load() could not read the storage, so a good save may be there; FAIL: what slot() answers then
    var plain = new WeakSet();   // parsed states whose text names no prototype-pollution key
    var chan = null, listeners = [], mine = Math.random().toString(36).slice(2);
    var skipMs = o.skipUnchangedMs > 0 ? o.skipUnchangedMs : 0, lastProbe = null, lastWriteAt = 0, lastSeen = 0;   // skipUnchangedMs: the last stored text, when, and its stamp
    var useLock = !!o.lock, held = null, first = null, lostCb = null, CHUNK_MIN = 100000, COLS_MIN = 10000;   // arrays shorter than CHUNK_MIN entries stay in the one text

    function badFields(x) {
      var n = 0, i, v;
      for (i = 0; i < soundKeys.length; i++) { v = x[soundKeys[i]]; if (v !== undefined && !isNum(v)) n++; }
      for (i = 0; i < countKeys.length; i++) if (!countsSound(x[countKeys[i]])) n++;
      return n;
    }
    function finish(raw) {
      var c = validateWith(fields, defaults, raw), r;
      if (!after) return c;
      try { r = after(c, raw); } catch (e) { return c; }
      return r === false || r === null ? null : isObj(r) ? r : c;
    }
    // finish() for a state that came out of open(): when its text names no __proto__, constructor or prototype key, 'raw' fields skip the deep copy and scrub.
    function fin(x) { trusted = plain.has(x); try { return finish(x); } finally { trusted = false; } }
    function db() {
      if (!dbp) dbp = new Promise(function (ok) {
        if (!idb) { ok(null); return; }
        try {
          var rq = idb.open(dbName, 1);
          rq.onupgradeneeded = function () { rq.result.createObjectStore('slots'); };
          rq.onsuccess = function () { var d = rq.result; d.onversionchange = d.onclose = function () { try { d.close(); } catch (e) {} dbp = null; }; ok(d); };
          rq.onerror = rq.onblocked = function () { dbp = null; ok(null); };
        } catch (e) { dbp = null; ok(null); }
      });
      return dbp;
    }
    function tx(d, mode) { return d.transaction('slots', mode); }
    // After a failed read: lets go of the connection, so the next call opens a fresh one (a broken one would fail every time). A write still running on it finishes first.
    function drop(d) { dbp = null; try { d.close(); } catch (e) {} }
    // After a failed read, before a write: true when both slots can be looked at and are empty, so there is nothing to protect.
    function empty(d) {
      return new Promise(function (ok) {
        try {
          var s = tx(d, 'readonly').objectStore('slots'), a = s.count('main'), b = s.count('backup');
          a.onerror = b.onerror = function () { ok(false); };
          b.onsuccess = function () { ok(a.result === 0 && b.result === 0); };
        } catch (e) { drop(d); ok(false); }
      });
    }
    // One slot -> Promise<state, null (missing or damaged) or FAIL (the browser could not read it)>. A save with a big array field is stored as a head record plus pieces of that array (rec.c = { f: field name, k: piece count, m: entries in all, g: save id }; each piece has the save id g and its index i);
    // the pieces are read in the same transaction, all requests at once, and parsed one by one (smaller texts parse faster, and the browser reads them side by side).
    function slot(d, name) {
      return new Promise(function (ok) {
        try {
          var t = tx(d, 'readonly'), s = t.objectStore('slots'), rq = s.get(name);
          rq.onerror = function () { ok(FAIL); };
          rq.onsuccess = function () {
            var rec = rq.result, c = rec && rec.c, k, got = [], left, i; there[name] = !!rec;
            if (!c) { ok(open(rec)); return; }
            if (rec.q) { ok(c.k === 1 ? open(rec, [rec.q]) : null); return; }   // one columns piece kept inside the head record
            k = c.k;
            if (!(k >= 1 && k <= 64 && k % 1 === 0 && typeof c.f === 'string')) { ok(null); return; }
            left = k;
            for (i = 0; i < k; i++) (function (i) {
              var r = s.get(name + '#' + i);
              r.onsuccess = function () { got[i] = r.result; if (--left === 0) ok(open(rec, got)); };
              r.onerror = function () { ok(FAIL); };
            })(i);
          };
        } catch (e) { ok(FAIL); }
      });
    }
    // Columns: a piece whose entries are all plain objects with the same names in the same order, holding only numbers, strings, true/false
    // or null, is stored as { k: names, c: one array per name } (r.f = 1). That text is about 40% shorter and parses faster, and load() builds
    // the same objects again (same names, same order, same values) in one loop.
    function cols(a, from, to) {
      var f = a[from], keys, m, c = [], j;
      if (!f || f.constructor !== Object) return null;
      keys = Object.keys(f); m = keys.length;
      if (m === 0 || m > 64 || keys.indexOf('__proto__') >= 0) return null;
      for (j = 0; j < m; j++) c.push(V8 ? [] : new Array(to - from));
      return (V8 ? colsIn : colsKeys)(a, from, to, keys, c) ? { k: keys, c: c } : null;
    }
    // V8 lists the names of a row fastest with for-in (no array made per row); the others with Object.keys.
    function colsIn(a, from, to, keys, c) {
      var m = keys.length, i, j, o, v, t, key;
      for (i = from; i < to; i++) {
        o = a[i];
        if (!o || o.constructor !== Object) return false;
        j = 0;
        for (key in o) {
          if (j >= m || key !== keys[j]) return false;
          v = o[key]; t = typeof v;
          if (t !== 'number' && t !== 'string' && t !== 'boolean' && v !== null) return false;
          c[j++].push(v);
        }
        if (j !== m) return false;
      }
      return true;
    }
    function colsKeys(a, from, to, keys, c) {
      var m = keys.length, i, j, o, ks, v, t;
      for (i = from; i < to; i++) {
        o = a[i];
        if (!o || o.constructor !== Object) return false;
        ks = Object.keys(o);
        if (ks.length !== m) return false;
        for (j = 0; j < m; j++) {
          if (ks[j] !== keys[j]) return false;
          v = o[keys[j]]; t = typeof v;
          if (t !== 'number' && t !== 'string' && t !== 'boolean' && v !== null) return false;
          c[j][i - from] = v;
        }
      }
      return true;
    }
    function rows(x) {
      if (!isObj(x) || !Array.isArray(x.k) || !Array.isArray(x.c)) return null;
      var k = x.k, c = x.c, m = k.length, n, out, i, j, o;
      if (m === 0 || m > 64 || c.length !== m || !Array.isArray(c[0])) return null;
      n = c[0].length;
      for (j = 0; j < m; j++) { if (typeof k[j] !== 'string' || k[j] === '__proto__' || k.indexOf(k[j]) !== j || !Array.isArray(c[j]) || c[j].length !== n) return null; }
      out = new Array(n);
      for (i = 0; i < n; i++) { o = {}; for (j = 0; j < m; j++) o[k[j]] = c[j][i]; out[i] = o; }
      return out;
    }
    // The state a record holds, or null when the record is missing, has the wrong length, or is not a JSON object.
    function open(rec, parts) {
      try {
        if (!rec || typeof rec.t !== 'string' || rec.t.length !== rec.n) return null;
        var t = rec.t, x = JSON.parse(t), clean = hasRaw, arrs, i, r;
        if (!isObj(x)) return null;
        if (parts) {
          if (PROTO_NAMES.test(rec.c.f)) return null;
          if (clean && PROTO_NAMES.test(t)) clean = false;
          arrs = [];
          for (i = 0; i < parts.length; i++) {
            r = parts[i];
            if (!r || r.g !== rec.c.g || r.i !== i || typeof r.t !== 'string' || r.t.length !== r.n) return null;
            if (clean && PROTO_NAMES.test(r.t)) clean = false;
            r = r.f === 1 ? rows(JSON.parse(r.t)) : JSON.parse(r.t);
            if (!Array.isArray(r)) return null;
            arrs.push(r);
          }
          x[rec.c.f] = Array.prototype.concat.apply([], arrs);
          if (x[rec.c.f].length !== rec.c.m) return null;
        } else if (clean && PROTO_NAMES.test(t)) clean = false;
        if (isNum(rec.at)) x[stamp] = rec.at;   // with skipUnchangedMs the stamp is kept beside the text
        if (clean) plain.add(x);   // only 'raw' fields use this, so a save without one skips the pass over the text; one pass, not three
        return x;
      } catch (e) { return null; }
    }
    // load(). other: a read for onOtherTab(); when that one fails, the listeners are not called, and a page that already had a good load or save goes on saving.
    function read(other) {
      var bad = false, info = { from: null, bad: false, at: 0 }, all, p = db().then(function (d) {
        if (!d) { bad = true; return null; }
        return slot(d, 'main').then(function (a) {
          if (a && a !== FAIL && badFields(a) === 0) { info.at = a[stamp]; var c = fin(a); if (c) info.from = 'main'; return c; }
          return slot(d, 'backup').then(function (b) {
            bad = a === FAIL || b === FAIL;
            if (bad) drop(d);
            info.bad = a !== FAIL && !!there.main;   // the main slot was read, and is damaged or holds a broken number
            if (a === FAIL) a = null;
            if (b === FAIL) b = null;
            var first = !b ? a : !a ? b : (badFields(b) < badFields(a) ? b : a), at = first && first[stamp], out = first ? fin(first) : null, second;
            if (!out && first) { second = first === a ? b : a; at = second && second[stamp]; out = second ? fin(second) : null; first = second; }
            if (out) { info.from = first === a ? 'main' : 'backup'; info.at = at; }
            return out;
          });
        });
      }).then(null, function () { bad = true; return null; }).then(function (s) {
        if (!bad) { unread = false; had = true; } else if (!other || !had) unread = true;
        if (!other) last = info;
        if (other) listeners.slice().forEach(function (f) { if (!bad) try { f(s); } catch (e) {} });
        return s;
      });
      all = Promise.all([loading, p]).then(function () { if (loading === all) loading = null; });
      loading = all;
      return p;
    }
    function claim(steal) {
      if (!(typeof navigator !== 'undefined' && navigator.locks)) return Promise.resolve(true);
      return new Promise(function (ok) {
        try {
          navigator.locks.request('save-kit-large:' + dbName, steal ? { steal: true } : { ifAvailable: true }, function (l) {
            if (!l) { ok(false); return; }
            ok(true);
            return new Promise(function () {});   // held until the page closes (or another tab steals it)
          }).then(null, function () { held = false; if (lostCb) try { lostCb(); } catch (e) {} });
        } catch (e) { ok(true); }
      }).then(function (g) { held = g; return g; });
    }

    function channel() {
      if (!chan) { chan = new BroadcastChannel('save-kit-large:' + dbName); chan.onmessage = function (e) { if (e.data && e.data.from !== mine && listeners.length) read(true); }; }
      return chan;
    }
    var busy = false, next = null, lastK = -1;   // lastK: pieces in the last main slot this page wrote (-1: not known yet)
    function blocked(slot) { return unread || (slot.held && slot.over === overs); }
    function put(slot) {
      var started = slot.at;
      return db().then(function (d) {
        if (!d) return false;
        if (loading) return loading.then(function () { return put(slot); });   // a load() is running: its answer decides
        if (!blocked(slot)) return write(d, slot, started);
        // The last load() failed, or had failed when this save was made (a load() that works in between does not make this state the good one): a save that is there stays.
        return empty(d).then(function (e) {
          if (e) { unread = false; overs++; }   // nothing stored: nothing to protect, for the other saves made meanwhile too
          return blocked(slot) ? false : write(d, slot, started);
        });
      });
    }
    function write(d, slot, started) {
      return new Promise(function (ok) {
        try {
          var t = tx(d, 'readwrite'), s = t.objectStore('slots'), now = Date.now(), backup = now - backupAt > backupEvery;
          var parts = slot.parts, k = parts ? parts.length : 0, i;
          if (lastK < 0 || k < lastK) s.delete(IDBKeyRange.bound('main#', 'main#\uffff'));   // pieces left over from an older, bigger save
          s.put(slot.rec, 'main');
          for (i = 0; i < k; i++) s.put(parts[i], 'main#' + i);
          if (backup) {
            if (parts || lastK !== 0) s.delete(IDBKeyRange.bound('backup#', 'backup#\uffff'));
            s.put(slot.rec, 'backup');
            for (i = 0; i < k; i++) s.put(parts[i], 'backup#' + i);
          }
          t.oncomplete = function () { had = true; lastK = k; if (backup) backupAt = now; try { channel().postMessage({ from: mine, at: started }); } catch (e) {} ok(true); };
          t.onerror = t.onabort = function () { ok(false); };
        } catch (e) { ok(false); }
      });
    }
    function pump() {
      if (busy || !next) return;
      var job = next; next = null; busy = true;
      put(job).then(function (r) { return r; }, function () { return false; }).then(function (r) {
        busy = false;
        job.done.forEach(function (f) { f(r); });
        pump();
      });
    }
    function enqueue(rec, parts, held, over) {
      return new Promise(function (ok) {
        var done = next ? next.done : [];   // a write waiting behind the running one is replaced; its callers wait for the newer one
        done.push(ok);
        next = { rec: rec, parts: parts, at: Date.now(), done: done, held: held, over: over };
        pump();
      });
    }

    var api = {
      validate: function (input) { return validateWith(fields, defaults, input); },
      // -> Promise<clean state or null>: from the main slot, or from the backup when the main slot is missing, damaged or has more broken numbers.
      // null: no save, or the storage could not be read (readFailed() is then true). When only one slot could be read, its state is given and readFailed() is true as well.
      load: function () { return read(false); },
      // Since 2.8.0: how the last load() went, as create()'s lastLoad(): { from: 'main', 'backup' or null, damaged, savedAt }.
      lastLoad: function () { return { from: last ? last.from : null, damaged: !!last && last.bad, savedAt: last && isNum(last.at) ? last.at : 0 }; },
      // true when the last load() could not open or read the browser's storage: a save may be there, so do not start a new game. Try load() again, or tell the person.
      // Until a load() works, save() (also one called before that load() answers) resolves false and leaves both slots alone (it writes only if it can see that both are empty).
      readFailed: function () { return unread; },
      // The person chose to go on without the save that could not be read: save() may replace it again.
      startOver: function () { unread = false; overs++; },
      // -> Promise<boolean>. False (and nothing written) when a number is broken, saving is off, another tab holds the lock, storage fails, or the last load() could not read it.
      // With skipUnchangedMs, a save whose fields equal the last stored one (only the stamp differs) resolves true without writing until that many ms
      // pass; save(state, true) always writes.
      save: function (state, force) {
        try {
          if (off || !idb || !isObj(state) || badFields(state) > 0) return Promise.resolve(false);
          if (version) state.v = version;
          var now = Date.now(), t, rec, wasUnread = unread, over = overs;
          if (skipMs) {
            state[stamp] = 0; t = JSON.stringify(state);
            if (force !== true && t === lastProbe && now - lastWriteAt < skipMs) { state[stamp] = lastSeen; return Promise.resolve(true); }
            state[stamp] = now; rec = { t: t, n: t.length, at: now };
            var probe = t; lastProbe = probe; lastWriteAt = lastSeen = now;
            var wrap = function (p) { return p.then(function (r) { if (!r && lastProbe === probe) lastProbe = null; return r; }); };
            if (useLock && held === null) return (first || (first = claim(false))).then(function (g) { return g ? wrap(enqueue(rec, null, wasUnread, over)) : (lastProbe = null, false); });
            return useLock && !held ? (lastProbe = null, Promise.resolve(false)) : wrap(enqueue(rec, null, wasUnread, over));
          }
          state[stamp] = now;
          var parts = null, big = null, bigN = CHUNK_MIN - 1, name, head, g, per, i;
          for (name in state) if (Array.isArray(state[name]) && state[name].length > bigN) { big = name; bigN = state[name].length; }
          if (big) {   // the biggest array field goes in pieces of about 40,000 entries (at most 8): reads run side by side and each piece parses faster than one huge text
            var arr = state[big], k = Math.min(8, Math.ceil(arr.length / 40000));
            head = {}; for (name in state) if (name !== big) head[name] = state[name];
            t = JSON.stringify(head); g = now + '-' + Math.random().toString(36).slice(2); rec = { t: t, n: t.length, c: { f: big, k: k, m: arr.length, g: g } };
            per = Math.ceil(arr.length / k); parts = [];
            for (i = 0; i < k; i++) { var lo = i * per, hi = Math.min(arr.length, lo + per), cx = cols(arr, lo, hi), pt = JSON.stringify(cx || arr.slice(lo, hi)); parts.push(cx ? { t: pt, n: pt.length, g: g, i: i, f: 1 } : { t: pt, n: pt.length, g: g, i: i }); }
          } else {
            bigN = COLS_MIN - 1; for (name in state) if (Array.isArray(state[name]) && state[name].length > bigN) { big = name; bigN = state[name].length; }
            var cx = big ? cols(state[big], 0, bigN) : null;
            if (cx) {   // a smaller list of same-shape records: one columns piece, kept inside the head record (one read)
              head = {}; for (name in state) if (name !== big) head[name] = state[name];
              t = JSON.stringify(head); pt = JSON.stringify(cx); g = now + '-' + Math.random().toString(36).slice(2);
              rec = { t: t, n: t.length, c: { f: big, k: 1, m: bigN, g: g }, q: { t: pt, n: pt.length, g: g, i: 0, f: 1 } };
            } else { t = JSON.stringify(state); rec = { t: t, n: t.length }; }
          }
          if (useLock && held === null) return (first || (first = claim(false))).then(function (gr) { return gr ? enqueue(rec, parts, wasUnread, over) : false; });
          return useLock && !held ? Promise.resolve(false) : enqueue(rec, parts, wasUnread, over);
        } catch (e) { return Promise.resolve(false); }
      },
      // -> Promise<boolean>: removes both slots.
      clear: function () {
        return db().then(function (d) {
          if (!d) return false;
          return new Promise(function (ok) {
            try { var t = tx(d, 'readwrite'), s = t.objectStore('slots'); s.delete('main'); s.delete('backup'); s.delete(IDBKeyRange.bound('main#', 'main#\uffff')); s.delete(IDBKeyRange.bound('backup#', 'backup#\uffff')); t.oncomplete = function () { unread = false; overs++; ok(true); }; t.onerror = t.onabort = function () { ok(false); }; } catch (e) { ok(false); }
          });
        });
      },
      forceBackupNext: function () { backupAt = 0; },
      pause: function (v) { off = v !== false; },
      // With the lock option: -> Promise<boolean>, true when this tab may write. claim(true) takes the lock from the tab that holds it.
      claim: function (steal) { return claim(steal === true); },
      // cb() runs when another tab takes the lock from this one (this tab's saves then return false).
      onLost: function (cb) { lostCb = typeof cb === 'function' ? cb : null; },
      // cb(cleanState) runs when ANOTHER tab (same name) has stored a save. Returns a function that stops listening.
      onOtherTab: function (cb) {
        if (typeof BroadcastChannel === 'undefined' || typeof cb !== 'function') return function () {};
        channel();
        listeners.push(cb);
        return function () { var i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); };
      },
      // Closes the database and the channel (a later call opens them again).
      close: function () { return db().then(function (d) { if (d) { try { d.close(); } catch (e) {} } dbp = null; if (chan) { try { chan.close(); } catch (e) {} chan = null; } }); }
    };
    return api;
  }
//@end

//@begin twoTap
  // twoTap(fn, ms, onArm, onDisarm) -> a click handler: the first call arms (and calls onArm), a second call within ms runs fn.
  function twoTap(fn, ms, onArm, onDisarm) {
    var armed = null;
    return function () {
      if (!armed) { armed = setTimeout(function () { armed = null; if (onDisarm) onDisarm(); }, ms || 3000); if (onArm) onArm(); return false; }
      clearTimeout(armed); armed = null; if (onDisarm) onDisarm();
      fn.apply(this, arguments); return true;
    };
  }
//@end

  return {
    create: create,
//@begin durable
    durableCopy: durableCopy,
//@end
//@begin large
    createLarge: createLarge,
//@end
    validate: validate, isSound: isSound,
//@begin codes
    checksum: checksum, toBase64Url: toB64, fromBase64Url: fromB64,
//@end
//@begin twoTap
    twoTap: twoTap,
//@end
    bag: bag, has: has
  };
});
