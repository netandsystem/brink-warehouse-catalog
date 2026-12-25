const CACHE_NAME = "brink-warehouse-catalog-v28";
const ASSETS = ["/", "/index.html", "/catalog/catalog.css", "/catalog/inter.woff2", "/catalog/cascadia-mono.ttf", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];
const sameApp = "brink-warehouse-catalog-";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(sameApp) && key !== CACHE_NAME).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !ASSETS.includes(url.pathname)) return;

  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(url.pathname) ?? Response.error();
  }));
});
