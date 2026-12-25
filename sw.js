/* Offline app shell + same-origin cache for the OCR engine and Russian model. */
const CACHE_NAME = 'grade-planner-v2';
const SCOPE_URL = new URL(self.registration.scope);
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg', './ex.png'];

function remoteFor(relativePath) {
  const p = relativePath.replace(/^\/+/, '');
  if (p === 'vendor/tesseract.min.js') {
    return 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  }
  if (p === 'vendor/worker.min.js') {
    return 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js';
  }
  if (/^vendor\/tesseract-core(?:-simd)?(?:-lstm)?\.wasm(?:\.js)?$/.test(p)) {
    const filename = p.split('/').pop();
    return `https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/${filename}`;
  }
  if (p === 'tessdata/rus.traineddata.gz') {
    return 'https://tessdata.projectnaptha.com/4.0.0/rus.traineddata.gz';
  }
  return null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const asset of ASSETS) {
      const url = new URL(asset, SCOPE_URL);
      try {
        const response = await fetch(url, {cache: 'reload'});
        if (response.ok) await cache.put(url.href, response);
      } catch (_) { /* Keep installation alive; navigation can retry later. */ }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('grade-planner-') && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_URL.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, {ignoreSearch: true});
    if (cached) return cached;

    try {
      const network = await fetch(request);
      if (network && network.ok) {
        await cache.put(request, network.clone());
        return network;
      }
      const relative = url.pathname.slice(SCOPE_URL.pathname.length);
      const remote = remoteFor(relative);
      if (remote) {
        const response = await fetch(remote);
        if (response.ok) {
          await cache.put(request, response.clone());
          return response;
        }
      }
      if (request.mode === 'navigate') {
        const home = await cache.match(new URL('index.html', SCOPE_URL).href);
        if (home) return home;
      }
      return network;
    } catch (error) {
      const relative = url.pathname.slice(SCOPE_URL.pathname.length);
      const remote = remoteFor(relative);
      if (remote) {
        try {
          const response = await fetch(remote);
          if (response.ok) {
            await cache.put(request, response.clone());
            return response;
          }
        } catch (_) { /* OCR asset is not yet available offline. */ }
      }
      if (request.mode === 'navigate') {
        const home = await cache.match(new URL('index.html', SCOPE_URL).href);
        if (home) return home;
      }
      throw error;
    }
  })());
});
