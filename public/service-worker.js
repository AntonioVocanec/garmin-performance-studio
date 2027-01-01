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
  "/icons/icon-180.png?v=6",
  "/icons/icon-192.png?v=6",
  "/icons/icon-512.png?v=6",
  "/icons/icon-512-maskable.png?v=6",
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

async function offlineEntry(original) {
  const cached = await (await caches.open(CACHE_NAME)).match('/');
  if (!cached) return original || Response.error();
  const html = await cached.text();
  // Only this response is marked. Do not poison the next online navigation
  // with a failed preload of lazy chunks (WebKit retains those failures).
  return new Response(html.replace('<html lang="hr"', '<html data-studio-fallback lang="hr"'), {
    headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'},
  });
}

function navigated(live) {
  return live.then(response => [502,503,504].includes(response.status)
    ? offlineEntry(response) : response, () => offlineEntry());
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")
      || url.pathname.startsWith("/studio-recovery")) return;

  if (request.mode === "navigate") {
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      if (url.pathname === "/training-offline.html")
        event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
      return;
    }
    const live = fetch(request);
    event.waitUntil(live.then(async response => {
      if(response.ok && !response.redirected && response.headers.get('content-type')?.startsWith('text/html')){
        const copy = response.clone();
        await (await caches.open(CACHE_NAME)).put("/", copy);
      }
    }).catch(()=>undefined));
    event.respondWith(navigated(live));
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
