/* Service worker: offline support without trapping users on stale code.
   HTML is network-first (fresh page when online, cache when offline);
   static assets are stale-while-revalidate. Bump CACHE on each release. */
"use strict";
const CACHE = "taimeru-v5-20261223";
const CORE_ASSETS = [
  "./", "index.html", "stopwatch.html", "pomodoro.html", "routine.html",
  "countdown.html", "alarm.html", "kitchen.html", "study.html",
  "hiit.html", "metronome.html", "breathing.html", "chess.html",
  "404.html", "styles.css",
  "core.js", "common.js", "timer.js", "stopwatch.js", "pomodoro.js",
  "routine.js", "countdown.js", "alarm.js", "kitchen.js", "study.js",
  "hiit.js", "metronome.js", "breathing.js", "chess.js", "qr.js",
  "favicon.svg",
  "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isPage = req.mode === "navigate" ||
    url.pathname.endsWith(".html") || url.pathname.endsWith("/");
  if (isPage) {
    /* network-first: updates arrive immediately when online */
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true })
          .then((hit) => hit || caches.match("index.html")))
    );
    return;
  }
  /* assets: stale-while-revalidate */
  event.respondWith(
    caches.match(req).then((hit) => {
      const refresh = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || refresh;
    })
  );
});
