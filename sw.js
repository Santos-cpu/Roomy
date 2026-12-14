const CACHE_NAME = 'roomy-v2.24-fast';
const ASSETS = [
    './',
    './index.html',
    './app.js?v=224',
    './manifest.json?v=2',
    './icon-192.png?v=2',
    './icon-512.png?v=2'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // 1. SDKs versionados de Firebase (gstatic.com) y Chart.js: Cache-First (inmutables, ahorra 1-2s al abrir)
    if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
        event.respondWith(
            caches.match(req).then((cached) => {
                if (cached) return cached;
                return fetch(req).then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                });
            })
        );
        return;
    }

    // 2. Fuentes de Google Fonts: Cache-First con actualización en segundo plano
    if (url.origin.includes('fonts.googleapis.com') || url.origin.includes('fonts.gstatic.com')) {
        event.respondWith(
            caches.match(req).then((cached) => {
                const networked = fetch(req).then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                }).catch(() => cached);
                return cached || networked;
            })
        );
        return;
    }

    // 3. Archivos propios de la app: Stale-While-Revalidate (apertura instantánea desde caché + actualiza en segundo plano)
    if (url.origin === self.location.origin) {
        event.respondWith(
            caches.match(req).then((cached) => {
                const networked = fetch(req).then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                }).catch(() => cached);
                return cached || networked;
            })
        );
    }
});
