const CACHE = 'suite-pwa-5bee95c6';
// Eager shell precache excludes the ~1 MB PDF.js worker (cached lazily on first PDF upload via LAZY_ASSET_SET).
const SHELL_ASSETS = [
  '/index.html',
  '/assets/styles.c2b2850e.css',
  '/assets/vendor.25d909b5.js',
  '/assets/app.1a845a01.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
];
const LAZY_ASSETS = [
  '/assets/pdf.worker.1baa1844.mjs',
];
const CACHEABLE_SET = new Set([...SHELL_ASSETS, ...LAZY_ASSETS]);
const NETWORK_FIRST_SET = new Set(['/index.html', '/manifest.webmanifest']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => {
        // Retain the single most recent prior hashed cache so already-open tabs lazily fetching pdf.worker do not 404 across deploys.
        const others = keys.filter((k) => k !== CACHE);
        const hashedOthers = others.filter((k) => /^suite-pwa-[0-9a-f]{8}$/.test(k));
        const keepPrev = hashedOthers.length ? hashedOthers[hashedOthers.length - 1] : null;
        return Promise.all(others.filter((k) => k !== keepPrev).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

function offlineFallbackResponse() {
  return new Response('Offline — cached shell unavailable', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const cachePath = (req.mode === 'navigate' || url.pathname === '/') ? '/index.html' : url.pathname;
  if (!CACHEABLE_SET.has(cachePath)) {
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    }
    return;
  }
  const cacheKey = new Request(url.origin + cachePath, { method: 'GET' });
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (NETWORK_FIRST_SET.has(cachePath)) {
        try {
          const res = await fetch(req);
          if (res && res.ok && res.type === 'basic') await cache.put(cacheKey, res.clone());
          return res;
        } catch {
          return (await cache.match(cacheKey)) || offlineFallbackResponse();
        }
      }
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok && res.type === 'basic') await cache.put(cacheKey, res.clone());
        return res;
      } catch {
        return offlineFallbackResponse();
      }
    })
  );
});
