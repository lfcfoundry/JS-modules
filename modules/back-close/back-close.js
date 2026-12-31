/*!
 * back-close.js: make the phone's back swipe or back button close the top panel, instead of leaving the page.
 * Uses CloseWatcher, which is also what the Escape key and the desktop close gestures go through.
 * Part of JS-modules, https://github.com/lfcfoundry/JS-modules
 * Copyright (c) 2026 LFC Foundry. MIT License (see LICENSE at the repository root).
 * Version 1.2.2 (API 1)
 *
 *   var panelBack = BackClose.watch(panel, function () { closePanel(); });   // panel: any element that uses the `hidden` attribute
 *   closeButton.onclick = function () { panelBack.close(); };                // optional: the X button and pad B take the same route
 *
 * The watcher is armed while the panel is shown (its `hidden` attribute is absent and it is in the page) and removed when it
 * is hidden, however that happens, so your own close button needs no extra code. If your close function leaves the panel
 * open (for example while it is locked), the watcher is armed again, unless the panel was removed from the page or the
 * watcher was destroyed. CloseWatcher exists in Chrome 126+ and Firefox 149+, not in Safari or Safari on iPhone.
 *
 * Opt-in for browsers without CloseWatcher:  BackClose.watch(panel, closeFn, { historyFallback: true })
 * pushes one history entry when the panel is shown, closes the panel on the back button, and removes the entry again when the
 * panel is closed another way. Caveats: the address-bar history changes; Chrome may skip entries added without a tap, so
 * show the panel from a tap; not tried on a real iPhone. Without the option, browsers without CloseWatcher get
 * { supported: false } and your normal close controls still work.
 *
 * Panels that are not toggled with `hidden`: BackClose.watch(panel, closeFn, { isShown: function (el) { return el.classList.contains('open'); },
 * attributes: ['class'] }) decides "shown" your way and watches those attributes instead. Panels that are not an element at all (drawn on a
 * canvas, or several panels that one back swipe should close together):
 *   var back = BackClose.watchWhen(function () { return anyPanelOpen(); }, function () { closeAllPanels(); });
 *   // call back.sync() whenever panels open or close; it arms or removes the watcher to match (back.close() and back.destroy() work as above)
 *
 * Several panels open at once: the most recently shown one closes first. Panels shown without a tap or key in
 * between (for example by a timer) can be grouped by the browser and close together on one back swipe; show a panel
 * from a user action where you can. For a native <dialog> or popover you need none of this: the browser already routes close requests to them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BackClose = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function hasCW(needObserver) { return typeof CloseWatcher === 'function' && (!needObserver || typeof MutationObserver === 'function'); }
//@begin history
  function hasHistory(needObserver) {
    return typeof window !== 'undefined' && (!needObserver || typeof MutationObserver === 'function') && !!window.history &&
      typeof window.history.pushState === 'function' && typeof window.history.back === 'function' && typeof window.addEventListener === 'function';
  }
//@end

//@begin history
  // history fallback, shared by all panels: one popstate listener, a stack of the entries we pushed
  var stack = [], ignore = 0, listening = false;
  function sync() {
    if (stack.length || ignore) { if (!listening) { window.addEventListener('popstate', onPop); listening = true; } }
    else if (listening) { window.removeEventListener('popstate', onPop); listening = false; }
  }
  function backOne(n) { ignore++; try { if (n > 1) window.history.go(-n); else window.history.back(); } catch (e) { ignore--; } }
  function dropDone() { var n = 0; while (stack.length && stack[stack.length - 1].done) { stack.pop(); n++; } return n; }   // entries of panels closed another way
  function onPop() {
    if (ignore > 0) { ignore--; sync(); return; }              // the popstate of an entry we removed ourselves
    var r = stack.pop();
    if (r) r.onBack();
    var n = dropDone(); if (n) backOne(n);                     // step over them in one move
    sync();
  }
  function push(r) {
    try { window.history.pushState({ backClose: true }, ''); } catch (e) { return false; }
    stack.push(r); sync(); return true;
  }
  function unpush(r) {                                         // the panel closed another way: take our entry out again
    var i = stack.indexOf(r);
    if (i < 0) return;
    if (r.going) { stack.splice(i, 1); ignore++; var n = dropDone(); if (n) backOne(n); }   // close() already asked for the step back and it is on its way: a second one would leave the page
    else if (i === stack.length - 1) { stack.pop(); backOne(1 + dropDone()); }   // and the closed ones right under it: left there, one later back press would do nothing and the next would be ignored
    else r.done = true;                                        // buried under a newer panel: skipped when the user reaches it
    sync();
  }
//@end

//@begin element
  // watch(el, close, opts): the panel is an element; it counts as shown while `isShown(el)` says so (default: no `hidden` attribute and in the page)
  // and the element is watched for changes of the attributes in `opts.attributes` (default ['hidden']).
  function watch(el, close, opts) { return make(el, close, opts, null); }
//@end
  // watchWhen(isOpen, close, opts): for panels that are not an element (a canvas drawing, several panels at once). Nothing is watched:
  // call handle.sync() whenever isOpen() may have changed and the watcher is armed or removed to match.
  function watchWhen(isOpen, close, opts) { return make(null, close, opts, typeof isOpen === 'function' ? isOpen : null); }

  function make(el, close, opts, openFn) {
//@begin history
    var useFallback = !!(opts && opts.historyFallback);
//@end
//@begin element
    var userShown = opts && typeof opts.isShown === 'function' ? opts.isShown : null;
//@end
//@begin element
    var attrs = opts && opts.attributes && opts.attributes.length ? opts.attributes : ['hidden'], needMO = !!el;
//@else
//@    var needMO = false;
//@end
    var known = typeof close === 'function' && (el ? true : !!openFn);
    var mode = !known ? 'none' : hasCW(needMO) ? 'closewatcher'
//@begin history
      : useFallback && hasHistory(needMO) ? 'history'
//@end
      : 'none';
    var handle = { supported: mode !== 'none', mode: mode, destroy: function () {}, close: function () { return false; }, sync: function () {} };
    function shown() {
      try {
        if (openFn) return !!openFn();
//@begin element
        if (!el || el.isConnected === false) return false;
        return userShown ? !!userShown(el) : !el.hidden;
//@else
//@        return false;
//@end
      } catch (e) { return false; }
    }
    if (mode === 'none') {                                     // no back-swipe support here, but handle.close() still runs your close function
//@begin closeRoute
      handle.close = function () {
        if (!known || !shown()) return false;
        try { close(); } catch (e) { /* the page's close function failed */ }
        return true;
      };
//@end
      return handle;
    }
    var cw = null, destroyed = false;
//@begin history
    var rec = null;
//@end
//@begin element
    var mo = null;
//@end

    function run() {                                           // the page's close function, then arm again if it stayed open
      try { close(); } catch (e) { /* the page's close function failed; do not trap the user */ }
      if (!destroyed && shown()) arm();
    }
    function arm() {
      if (destroyed || cw ||
//@begin history
        rec ||
//@end
        !shown()) return;
      if (mode === 'closewatcher') {
        try { cw = new CloseWatcher(); } catch (e) { cw = null; return; }
        cw.onclose = function () { cw = null; run(); };
      } else {
//@begin history
        var r = { done: false, onBack: function () {
          if (rec === r) rec = null;
          if (r.done || !shown()) backOne();                   // an entry whose panel is already closed: step over it
          else run();
        } };
        if (push(r)) rec = r;
//@end
      }
    }
    function disarm() {
      if (cw) { try { cw.destroy(); } catch (e) { /* already gone */ } cw = null; }
//@begin history
      if (rec) { var r = rec; rec = null; unpush(r); }
//@end
    }
    function sync() { if (destroyed) return; if (shown()) arm(); else disarm(); }
//@begin element
    if (el) {
      mo = new MutationObserver(sync);
      mo.observe(el, { attributes: true, attributeFilter: attrs });
    }
//@end
    arm();
    handle.sync = sync;
    handle.destroy = function () {
      destroyed = true;
//@begin element
      if (mo) mo.disconnect(); mo = null;
//@end
      disarm();
    };
    // one route for every way to close: the on-screen X, the controller B button and the back swipe all end up in your close function
//@begin closeRoute
    handle.close = function () {
      if (destroyed || !shown()) return false;
      if (cw) { try { cw.requestClose(); return true; } catch (e) { /* fall through to the direct call */ } }
//@begin history
      else if (rec && stack[stack.length - 1] === rec) {
        var now = Date.now(); if (rec.going && now - rec.going < 1000) return true;   // pressed again before the browser answered: one step back is enough (since 1.2.2)
        try { rec.going = now; window.history.back(); return true; } catch (e) { rec.going = 0; /* fall through */ }
      }
//@end
      run(); return true;
    };
//@end
    return handle;
  }

  var api = {
//@begin element
    watch: watch,
//@end
    watchWhen: watchWhen
  };
//@begin supported
  Object.defineProperty(api, 'supported', { enumerable: true, get: function () { return hasCW(true); } });
//@end
  return api;
});
