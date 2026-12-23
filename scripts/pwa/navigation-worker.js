importScripts('/training-outbox.js');

self.addEventListener('sync', event => {
  if (event.tag === self.trainingOutbox.tag) event.waitUntil(self.trainingOutbox.flush());
});

const CACHE_NAME = "garmin-performance-shell-v7";
const APP_SHELL = [
  "/training-outbox.js",
  "/training-offline.html",
  "/manifest.webmanifest",
  "/icons/icon-180.png?v=5",
  "/icons/icon-192.png?v=5",
  "/icons/icon-512.png?v=5",
  "/icons/icon-512-maskable.png?v=5",
];

// The hashed entry and its navigation chunk may already have loaded before the
// worker first takes control. Treat one exact entry HTML and its static shell
// dependencies as a unit. Never cache APIs, private responses or lazy reports.
// One pre-manifest release predates the new install protocol. Only its exact
// public HTML and digest-pinned public bootstrap assets qualify for rollback.
const PREDECESSOR_ENTRY = "a34febc4b01177f294ad84390be9907e73119be6b16cfff507981ba874c8fdbd";
const PREDECESSOR_MAP = "/assets/gps-shell-predecessor-2c0ecb128f541aa78c12de5cd5140007657a23f529e737a79972b5384a5cd484.json";
const PREDECESSOR_MAP_SHA = "2c0ecb128f541aa78c12de5cd5140007657a23f529e737a79972b5384a5cd484";
const sha256 = async bytes => Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  octet => octet.toString(16).padStart(2, "0"),
).join("");

async function readLegacyMap(cache) {
  const cached = await cache.match(PREDECESSOR_MAP);
  let bytes = cached && await cached.arrayBuffer();
  if (!bytes || await sha256(bytes) !== PREDECESSOR_MAP_SHA) {
    const response = await fetch(new Request(PREDECESSOR_MAP, {
      mode: "same-origin", redirect: "error", cache: "no-cache",
    }));
    if (!response.ok || response.type !== "basic") throw new Error("Missing predecessor descriptor");
    bytes = await response.arrayBuffer();
    if (await sha256(bytes) !== PREDECESSOR_MAP_SHA) throw new Error("Unexpected predecessor descriptor");
    await cache.put(PREDECESSOR_MAP, new Response(bytes, {headers: {"Content-Type": "application/json"}}));
  }
  const map = JSON.parse(new TextDecoder().decode(bytes));
  if (map.entrySHA256 !== PREDECESSOR_ENTRY) throw new Error("Wrong predecessor entry");
  return map.assets;
}
let newestNavigation = 0;
let newestSavedNavigation = -1;
let shellCommit = Promise.resolve();
async function saveShell(cache, response, sequence) {
  if (!response.ok || response.redirected || !response.headers.get("content-type")?.startsWith("text/html")) return false;
  const html = await response.clone().text();
  const tag = html.match(/<meta\s+name="gps-offline-assets"\s+content="([^"]+)"\s*\/?>/i);
  let expected;
  if (!tag) {
    // When the legacy worker is still downloading/waiting, we are responsible
    // for the offline cache even though the online browser has already rolled back.
    if (await sha256(await response.clone().arrayBuffer()) !== PREDECESSOR_ENTRY) return false;
    expected = await readLegacyMap(cache);
  }
  const paths = tag ? [...new Set(tag[1].split(/\s+/))] : Object.keys(expected);
  if (!paths.length || paths.length > 64 || !paths.every(p => /^\/assets\/[A-Za-z0-9._-]+\.(?:css|js)$/.test(p))) return false;
  // Hold new public responses until every required asset passed validation. A broken
  // manifest must not leave the successful subset behind for every failed release.
  const pending = new AbortController();
  const additions = await Promise.all(paths.map(async path => {
    const old = await cache.match(path);
    if (old && (!expected || await sha256(await old.arrayBuffer()) === expected[path])) return;
    const asset = await fetch(new Request(path, {mode:"same-origin",redirect:"error",signal:pending.signal}));
    if (!asset.ok || asset.type!=="basic" || !/javascript|text\/css/i.test(asset.headers.get("content-type") || ""))
      throw new Error("Required navigation asset unavailable.");
    if (expected && await sha256(await asset.clone().arrayBuffer()) !== expected[path])
      throw new Error("Old navigation asset content mismatch.");
    return {path, asset};
  })).catch(error => { pending.abort(); throw error; });
  await Promise.all(additions.filter(Boolean).map(({path, asset}) => cache.put(path, asset)));
  // Only fully prepared navigations compete. A later offline/failed tab must
  // not veto a previous success; an older success must not overwrite a newer one.
  const commit = shellCommit.then(async () => {
    if (sequence < newestSavedNavigation) return false;
    await cache.put("/", response);
    newestSavedNavigation = sequence;
    return true;
  });
  // A transient cache write failure must not poison future navigations.
  shellCommit = commit.catch(() => undefined);
  return commit;
}
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const html = await fetch(new Request("/", {cache:"no-cache",mode:"same-origin",redirect:"error"}));
    await cache.addAll(APP_SHELL);
    await readLegacyMap(cache);
    if (!await saveShell(cache, html, newestNavigation)) throw new Error("Offline shell unavailable.");
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith("garmin-performance-shell-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    if (url.pathname !== "/") {
      event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname === "/training-offline.html" ? url.pathname : "/")) || Response.error()));
      return;
    }
    const sequence = ++newestNavigation;
    const live = fetch(request);
    event.waitUntil(live.then(async response => {
      const copy = response.clone();
      const cache = await caches.open(CACHE_NAME);
      return saveShell(cache, copy, sequence);
    }).catch(() => undefined));
    event.respondWith(live.catch(async () => (await caches.match("/")) || Response.error()));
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
