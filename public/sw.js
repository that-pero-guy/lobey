const CACHE_NAME = 'lobey-os-shell-v132';
const API_CACHE_NAME = 'lobey-os-api-v132';
const ASSET_VER = 'v132';

// Minimal boot shell precache (avoids saturating first-load bandwidth with 75 modules).
// All route chunks under /assets/v<N>/ are cached lazily on first fetch.
const APP_SHELL_ASSETS = [
    '/',
    '/login',
    '/register',
    '/manifest.json',
    '/assets/images/lobey-logo.png',
    '/assets/images/lobey-icon.png',
    `/assets/${ASSET_VER}/css/app.css?v=${ASSET_VER}`,
    `/assets/${ASSET_VER}/css/coconut-ui.css?v=${ASSET_VER}`,
    `/assets/${ASSET_VER}/js/app.js?v=${ASSET_VER}`,
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/dexie@4.0.8/+esm'
];

// Only explicitly public GET APIs are cached in Cache Storage.
// Authenticated tenant/user APIs stay in user-scoped IndexedDB (Dexie) to prevent cross-user leakage on shared terminals.
const PUBLIC_API_PATHS = new Set([
    '/api/v1/superadmin/overview',
    '/api/v1/content',
    '/api/v1/changelogs',
    '/api/v1/changelogs/latest'
]);

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await Promise.allSettled(
                APP_SHELL_ASSETS.map((url) => cache.add(url).catch(() => null))
            );
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== CACHE_NAME && k !== API_CACHE_NAME)
                    .map((k) => caches.delete(k))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'CLEAR_API_CACHE') {
        event.waitUntil(
            caches.keys().then((keys) =>
                Promise.all(
                    keys
                        .filter((k) => k.startsWith('lobey-os-api-'))
                        .map((k) => caches.delete(k))
                )
            )
        );
    }
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') {
        return;
    }

    const url = new URL(event.request.url);

    // 1. Network-First for explicitly PUBLIC Live API GET requests only (never cache authenticated API responses)
    if (url.pathname.startsWith('/api/v1/') && event.request.method === 'GET') {
        if (!PUBLIC_API_PATHS.has(url.pathname)) {
            return;
        }
        event.respondWith(
            fetch(event.request)
                .then((res) => {
                    if (res && res.status === 200) {
                        const copy = res.clone();
                        caches.open(API_CACHE_NAME).then((cache) => cache.put(event.request, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    // Do not intercept non-v1 API requests
    if (url.pathname.startsWith('/api/')) {
        return;
    }

    // 2. Network-First for clean extensionless HTML navigation routes with App Shell fallback
    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request)
                .then((res) => {
                    if (res && res.status === 200) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(event.request).then((matched) => matched || caches.match('/')))
        );
        return;
    }

    // 3. Cache-First for versioned same-origin assets (/assets/v<N>/... or ?v=...); Network-First for unversioned assets
    if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
        const isVersionedPath = /^\/assets\/v\d+\//.test(url.pathname);
        if (url.searchParams.has('v') || isVersionedPath) {
            event.respondWith(
                caches.match(event.request).then((cached) => {
                    if (cached) return cached;
                    return fetch(event.request).then((res) => {
                        if (res && res.status === 200) {
                            const copy = res.clone();
                            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                        }
                        return res;
                    });
                })
            );
            return;
        }
        event.respondWith(
            fetch(event.request)
                .then((res) => {
                    if (res && res.status === 200) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    // 4. Cache-First for external CDN assets (Bootstrap, Font Awesome, Dexie) and manifest/icons
    event.respondWith(
        caches.match(event.request).then((cached) => {
            if (cached) {
                return cached;
            }
            return fetch(event.request).then((res) => {
                if (res && (res.status === 200 || res.type === 'opaque')) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                }
                return res;
            });
        })
    );
});
