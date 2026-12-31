/*! save-kit-lite, new in save-kit 1.6.0 (API 1). Copyright (c) 2026 LFC Foundry. MIT License. Version 2.9.0 (API 2) */
/* The small version of save-kit: checked fields (num, int, flag, str), a backup slot, a save that refuses broken numbers. No counts, raw, codes,
 * autosave, versions, other-tab notice or IndexedDB: use save-kit.js for those. Same stored format and same answers as save-kit's create() for these types.
 *
 *   var kit = SaveKitLite({ key: 'mygame', schema: { score: 'num', level: 'int:99', sound: 'flag', name: 'str:20' }, defaults: { sound: 1 } });
 *   var state = kit.load() || kit.validate({});     // a clean state from the better of the main and backup slots, else null
 *   kit.save(state);                                // false (nothing written) if a number is NaN, Infinity or negative
 * Options: key, schema, defaults, storage (default localStorage), backupEveryMs (default 60000), backupKey (default key + '-backup'), stamp (default 'seen'). */
var SaveKitLite = function (o) {
  o = o || {};
  var key = o.key, bak = o.backupKey || key + '-backup', sc = o.schema || {}, df = o.defaults || {}, stamp = o.stamp || 'seen', names = Object.keys(sc), at = 0;
  var every = o.backupEveryMs == null ? 6e4 : o.backupEveryMs, ls = o.storage || null, own = Object.prototype.hasOwnProperty;
  if (!ls) { try { ls = typeof localStorage != 'undefined' ? localStorage : null; } catch (e) { ls = null; } }
  function ok(v) { return typeof v == 'number' && isFinite(v) && v >= 0; }
  function isObj(x) { return !!x && typeof x == 'object' && !Array.isArray(x); }
  var rules = names.map(function (k) { var m = /^(\w+)(?::(\d+))?$/.exec(String(sc[k])) || []; return { t: m[1], m: m[2] ? +m[2] : undefined }; }), n = names.length;   // read once
  function field(r, v, d) {
    switch (r.t) {
      case 'num': return ok(v) ? v : d;
      case 'int': return ok(v) ? Math.min(Math.floor(v), r.m == null ? Number.MAX_SAFE_INTEGER : r.m) : d;
      case 'flag': return v === 1 ? 1 : v === 0 ? 0 : d === 1 ? 1 : 0;
      case 'str': return typeof v == 'string' && v.length <= (r.m === 0 ? 0 : r.m || 200) ? v : d == null ? '' : d;
      default: return d;
    }
  }
  function validate(x) {
    var r = {}, k, j; x = isObj(x) ? x : {};
    for (j = 0; j < n; j++) { k = names[j]; r[k] = field(rules[j], own.call(x, k) ? x[k] : undefined, df[k]); }
    return r;
  }
  var sound = names.filter(function (k, j) { return rules[j].t == 'num' || rules[j].t == 'int'; }), ns = sound.length;
  function bad(x) { var c = 0, j, v; for (j = 0; j < ns; j++) { v = x[sound[j]]; if (v !== undefined && !ok(v)) c++; } return c; }
  // The check mark, as in save-kit.js: 32 bits as 16 blanks after the closing brace (JSON ignores them), so a save that changed after it was written is noticed.
  function mark(t) {
    var a = -2128831035, b = 625341585, i = 0, n = t.length, r = '', c = function (j) { return t.charCodeAt(i + j); };
    for (; i < n - 7; i += 8) { a = Math.imul(a ^ c(0) ^ c(1) << 5 ^ c(2) << 11 ^ c(3) << 16, 16777619); a ^= a >>> 15; b = Math.imul(b ^ c(4) ^ c(5) << 5 ^ c(6) << 11 ^ c(7) << 16, 1540483477); b ^= b >>> 15; }
    for (; i < n; i++) a = Math.imul(a ^ c(0), 16777619);
    for (a ^= (b << 13 | b >>> 19) ^ n, i = 0; i < 32; i += 2) r += ' \t\n\r'[a >>> i & 3];
    return r;
  }
  var odd;   // 1 when the slot just read does not fit its check mark: it then counts like one broken number, and a sound backup wins
  function read(slot) {
    odd = 0;
    try { var t = ls.getItem(slot), m = /\}([ \t\n\r]{16})$/.exec(t), x = JSON.parse(t); if (m && mark(t.slice(0, -16)) != m[1]) odd = 1; return isObj(x) ? x : null; } catch (e) { return null; }
  }
  return {
    validate: validate,
    load: function () {
      try {
        var a = read(key), p = a ? bad(a) + odd : 1, b = p ? read(bak) : null, x = !b ? a : !a || bad(b) + odd < p ? b : a;
        return x && validate(x);
      } catch (e) { return null; }
    },
    save: function (s) {
      try {
        if (!ls || !isObj(s) || bad(s)) return false;
        s[stamp] = Date.now();
        var t = JSON.stringify(s); t += mark(t);
        try { ls.setItem(key, t); } catch (e) {
          var spare = ls.getItem(bak); if (spare === null) throw e;
          ls.removeItem(bak);
          try { ls.setItem(key, t); } catch (e2) { try { ls.setItem(bak, spare); } catch (e3) {} throw e2; }
        }
        if (Date.now() - at > every) { try { ls.setItem(bak, t); at = Date.now(); } catch (e) {} }
        return true;
      } catch (e) { return false; }
    },
    clear: function () { try { ls.removeItem(key); ls.removeItem(bak); return true; } catch (e) { return false; } }
  };
};
if (typeof module == 'object' && module.exports) module.exports = SaveKitLite;
