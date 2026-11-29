const CACHE = 'suite-pwa-9928f76b';
const SHELL_ASSETS = [
  '/index.html',
  '/assets/styles.ee6e5c80.css',
  '/assets/vendor.9f49e276.js',
  '/assets/app.4dec9b33.js',
  '/assets/pdf.worker.bd888051.mjs',
  '/manifest.webmanifest',
  '/icons/icon.svg',
];
const SHELL_ASSET_SET = new Set(SHELL_ASSETS);
const NETWORK_FIRST_SET = new Set(['/index.html', '/manifest.webmanifest']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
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
  if (!SHELL_ASSET_SET.has(cachePath)) return;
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
