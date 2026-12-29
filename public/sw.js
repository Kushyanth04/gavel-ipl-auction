// Offline copy of the game's page, so it opens instantly even while the free server is asleep.
// Network first (fresh files whenever the server answers quickly), saved copy if it doesn't.
// Game data (/api, live socket) is never cached.
const CACHE = 'gavel-shell-v1';
const SHELL = ['/', '/app.js', '/styles.css', '/icons.js', '/socket.io/socket.io.js', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const nav = req.mode === 'navigate';
  const key = nav ? '/' : url.pathname;
  if (!nav && !SHELL.includes(key)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(req).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      cache.put(key, r.clone()).catch(() => {});
      return r;
    });
    e.waitUntil(net.catch(() => {}));
    const saved = await cache.match(key);
    if (!saved) return net;
    // a sleeping server holds the request for up to a minute: use the saved copy after a moment
    const wait = new Promise((_, no) => setTimeout(() => no(new Error('slow')), nav ? 2500 : 3000));
    try { return await Promise.race([net, wait]); } catch { return saved; }
  })());
});
