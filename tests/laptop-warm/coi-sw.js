/* Copyright (c) 2026 LFC Foundry. MIT License.
 * Tester pages only: gives the page cross-origin isolation (two response headers) so Firefox and WebKitGTK
 * read the clock finer than 1 ms. Cross-origin files (jsDelivr) pass through untouched. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') return;
  e.respondWith(fetch(r).then(function (res) {
    if (res.status === 0 || new URL(r.url).origin !== self.location.origin) return res;
    var h = new Headers(res.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }).catch(function () { return fetch(r); }));
});
