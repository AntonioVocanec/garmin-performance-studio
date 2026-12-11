importScripts('/training-outbox.js');

self.addEventListener('sync', event => {
  if (event.tag === self.trainingOutbox.tag) event.waitUntil(self.trainingOutbox.flush());
});

const CACHE_NAME = "garmin-performance-shell-v7";
const APP_SHELL = [
  "/",
  "/training-outbox.js",
  "/training-offline.html",
  "/manifest.webmanifest",
  "/icons/icon-180.png?v=5",
  "/icons/icon-192.png?v=5",
  "/icons/icon-512.png?v=5",
  "/icons/icon-512-maskable.png?v=5",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith("garmin-performance-shell-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok && url.pathname !== "/training-offline.html") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
        }
        return response;
      }).catch(async () => (await caches.match(url.pathname === "/training-offline.html" ? url.pathname : "/")) || Response.error()),
    );
    return;
  }

  if (url.pathname === "/manifest.webmanifest" || url.pathname === "/training-outbox.js") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request, { cache: "no-cache" });
        if (response.ok) {
          await cache.put(request, response.clone()).catch(() => undefined);
          return response;
        }
        return (await cache.match(request)) || response;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
    return;
  }

  const isAppAsset = url.pathname.startsWith("/icons/") || url.pathname.startsWith("/assets/");
  if (!isAppAsset) return;
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    })),
  );
});
