importScripts('/training-outbox.js');

self.addEventListener('sync', event => {
  if (event.tag === self.trainingOutbox.tag) event.waitUntil(self.trainingOutbox.flush());
});

const CACHE_NAME = "garmin-performance-shell-v7";
const APP_SHELL = [
  "/training-outbox.js",
  "/training-offline.html",
  "/manifest.webmanifest",
  "/icons/icon-180.png?v=6",
  "/icons/icon-192.png?v=6",
  "/icons/icon-512.png?v=6",
  "/icons/icon-512-maskable.png?v=6",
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
// Only delete immutable public assets we can classify. Unknown older builds
// without a lazy-asset list, and open peers of any age, postpone cleanup.
const PREVIOUS_SHELL = '/.gps-previous-shell';
function generation(html) {
  const paths = html.match(/<meta\s+name="gps-offline-assets"\s+content="([^"]+)"/i)?.[1];
  const hashes = html.match(/<meta\s+name="gps-build-hashes"\s+content="([\w -]+)"/i)?.[1];
  return paths && hashes ? {paths:paths.split(/\s+/), hashes:hashes.split(/\s+/)} : null;
}

async function pruneShell(cache, current, previous, event, sequence) {
  if (!event || !current || !previous || self.registration.installing || self.registration.waiting) return;
  if (!Array.isArray(previous.paths) || !previous.paths.length || !Array.isArray(previous.hashes) ||
      !previous.hashes.length || !previous.hashes.every(h=>/^[\w-]{8}$/.test(h))) return;
  const tabs = await self.clients.matchAll({type:'window', includeUncontrolled:true});
  if (tabs.some(tab => tab.id !== event.resultingClientId && tab.id !== event.replacesClientId)) return;
  const keep = new Set([...current.paths, ...previous.paths]);
  const hashes = new Set([...current.hashes, ...previous.hashes]);
  const keys = await cache.keys();
  if (sequence !== newestNavigation) return;
  await Promise.all(keys.map(request => {
    const url = new URL(request.url);
    const hash = /^\/assets\/(?:.+-([\w-]{8})\.[\w]+|training-outbox-[a-f0-9]{20}\.js)$/.exec(url.pathname);
    if (url.origin === self.location.origin && hash && !keep.has(url.pathname) && !hashes.has(hash[1]))
      return cache.delete(request);
  }));
}

let newestNavigation = 0;
let newestSavedNavigation = -1;
let shellCommit = Promise.resolve();
async function saveShell(cache, response, sequence, event) {
  await shellCommit;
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
    // Drain every body before waiting for its peers. Otherwise large uncached
    // bundles can hold all HTTP connections and stall a cold install.
    const bytes = await asset.clone().arrayBuffer();
    if (expected && await sha256(bytes) !== expected[path])
      throw new Error("Old navigation asset content mismatch.");
    return {path, asset};
  })).catch(error => { pending.abort(); throw error; });
  await Promise.all(additions.filter(Boolean).map(({path, asset}) => cache.put(path, asset)));
  // Only fully prepared navigations compete. A later offline/failed tab must
  // not veto a previous success; an older success must not overwrite a newer one.
  const commit = shellCommit.then(async () => {
    if (sequence < newestSavedNavigation) return false;
    const current = generation(html);
    const last = await cache.match('/');
    const prior = last && generation(await last.text());
    const changed = !!last && JSON.stringify(current) !== JSON.stringify(prior);
    await cache.put("/", response);
    newestSavedNavigation = sequence;
    // Keep rollback history only after the new HTML is durable. If the
    // metadata write fails, never prune based on a mismatched older record.
    if (current) {
      try {
        const history = changed ? {current,previous:prior} : await (await cache.match(PREVIOUS_SHELL))?.json();
        if (changed) await cache.put(PREVIOUS_SHELL, new Response(JSON.stringify(history)));
        if (history && JSON.stringify(history.current) === JSON.stringify(current))
          await pruneShell(cache, current, history.previous, event, sequence);
      } catch { /* Cleanup can retry on a subsequent successful navigation. */ }
    }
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
    await cache.addAll(APP_SHELL.map(path => new Request(path, {cache: "no-cache"})));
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
      if (url.pathname === "/training-offline.html") {
        event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
      } else {
        event.respondWith(fetch(request).catch(() => offlineEntry()));
      }
      return;
    }
    const sequence = ++newestNavigation;
    const live = fetch(request);
    event.waitUntil(live.then(async response => {
      const copy = response.clone();
      const cache = await caches.open(CACHE_NAME);
      return saveShell(cache, copy, sequence, event);
    }).catch(() => undefined));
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
