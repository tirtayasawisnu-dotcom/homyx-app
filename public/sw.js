/* Homyx Warga Service Worker — Anti-Stuck CSS & Assets Strategy + Web Push */
importScripts('/push-sw.js');

const CACHE_NAME = 'homyx-warga-v6';

const STATIC_ICON_PATHS = new Set([
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/homyx-logo.jpg',
]);

self.addEventListener('install', (event) => {
  // Activate immediately so updated builds replace older SW versions right away
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  // Purge ALL legacy caches (including previous workbox-precache-* caches) and claim open clients
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isSafeAssetResponse(response, pathname) {
  if (!response || response.status !== 200) {
    return false;
  }
  if (response.type !== 'basic' && response.type !== 'cors') {
    return false;
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  // Never store HTML responses (e.g., SPA fallback for missing hashed chunks) in asset cache
  if (contentType.includes('text/html')) {
    return false;
  }
  if (pathname.endsWith('.css') && contentType && !contentType.includes('text/css')) {
    return false;
  }
  if (
    (pathname.endsWith('.js') || pathname.endsWith('.mjs')) &&
    contentType &&
    !contentType.includes('javascript') &&
    !contentType.includes('ecmascript')
  ) {
    return false;
  }
  return true;
}

function createOfflineHtmlResponse() {
  return new Response(
    '<!doctype html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Homyx Warga — Koneksi Terputus</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#071A15;color:#F8FAFC;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}main{max-width:360px}h1{font-size:1.25rem;margin:0 0 8px;color:#E5C98B}p{font-size:.92rem;line-height:1.5;color:#CBD5E1;margin:0 0 20px}button{background:#047857;color:#fff;border:0;padding:12px 20px;border-radius:10px;font-weight:600;font-size:.9rem;cursor:pointer}</style></head><body><main><h1>Koneksi Internet Terputus</h1><p>Homyx Warga memerlukan koneksi internet untuk memuat versi aplikasi terbaru. Periksa jaringan Anda lalu coba lagi.</p><button type="button" onclick="location.reload()">Muat Ulang</button></main></body></html>',
    {
      status: 503,
      statusText: 'Service Unavailable',
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    }
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle same-origin GET requests
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept service worker script, manifest, well-known, or API routes
  if (
    url.pathname === '/sw.js' ||
    url.pathname === '/push-sw.js' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/.well-known/') ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // 1. NEVER cache '/', '/index.html', or navigation requests — always network-first (no-store)
  const isNavigation =
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    url.pathname === '/' ||
    url.pathname === '/index.html';

  if (isNavigation) {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(() => createOfflineHtmlResponse())
    );
    return;
  }

  // 2. Hashed build assets under /assets/* (.css, .js, fonts, etc.)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached && isSafeAssetResponse(cached, url.pathname)) {
          return cached;
        }
        if (cached) {
          await cache.delete(request);
        }

        const networkResponse = await fetch(request);
        if (isSafeAssetResponse(networkResponse, url.pathname)) {
          await cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })
    );
    return;
  }

  // 3. Static PWA icons & logo (network-first with safe cache fallback)
  if (STATIC_ICON_PATHS.has(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const networkResponse = await fetch(request);
          if (isSafeAssetResponse(networkResponse, url.pathname)) {
            await cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached = await cache.match(request);
          if (cached && isSafeAssetResponse(cached, url.pathname)) {
            return cached;
          }
          throw new Error('Asset unavailable offline');
        }
      })
    );
  }
});
