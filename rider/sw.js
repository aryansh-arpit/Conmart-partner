/* Conmart home-screen app service worker.
 * - Pages (navigations): network first, so a new deploy shows up on the next open. Last good page is kept for offline.
 * - /_expo/static/* files have hashed names and never change, so they are cache-first.
 * - Everything else (APIs, images) goes straight to the network.
 * 20261215-181417 is stamped at build time, so every deploy installs a fresh worker and drops the old caches.
 */
var BUILD = "20261215-181417";
var CACHE = "conmart-" + BUILD;

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-store" }).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put("/index.html", copy); }); }
        return res;
      }).catch(function () {
        return caches.match("/index.html").then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }

  if (url.pathname.indexOf("/_expo/static/") === 0 || url.pathname.indexOf("/assets/") === 0) {
    event.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) { if (res && res.ok) c.put(req, res.clone()); return res; });
        });
      })
    );
  }
});
