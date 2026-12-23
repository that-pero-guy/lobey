const CACHE_NAME = 'lobey-os-shell-v131';
const API_CACHE_NAME = 'lobey-os-api-v131';
const APP_SHELL_ASSETS = [
    '/',
    '/login',
    '/register',
    '/verify',
    '/admin',
    '/manifest.json',
    '/assets/images/lobey-logo.png',
    '/assets/images/lobey-icon.png',
    '/assets/css/app.css',
    '/assets/css/coconut-ui.css',
    '/assets/css/workflow-studio.css',
    '/assets/js/app.js',
    '/assets/js/db.js',
    '/assets/js/sync.js',
    '/assets/js/terminal-switcher.js',
    '/assets/js/ui/coconut-ui.js',
    '/assets/js/ui/app-preview-stage.js',
    '/assets/js/ui/thinking-orb.js',
    '/assets/js/ui/thinking-orbs-core.js',
    '/assets/js/ui/components.js',
    '/assets/js/ui/shadcn-asanshay.js',
    '/assets/js/ui/disclosure.js',
    '/assets/js/ui/dock-status-tray.js',
    '/assets/js/ui/icons.js',
    '/assets/js/ui/html.js',
    '/assets/js/ui/interactions.js',
    '/assets/js/ui/overlays.js',
    '/assets/js/ui/pagination.js',
    '/assets/js/ui/presence.js',
    '/assets/js/ui/skeletons.js',
    '/assets/js/ui/rich-editor.js',
    '/assets/js/ui/drag-drop.js',
    '/assets/js/ui/document-templates.js',
    '/assets/js/ui/financial-statement.js',
    '/assets/js/ui/notifications.js',
    '/assets/js/ui/notification-service.js',
    '/assets/js/ui/permissions.js',
    '/assets/js/ui/sync-status-bar.js',
    '/assets/js/ui/system-navigator.js',
    '/assets/js/ui/tooltip.js',
    '/assets/js/ui/tour-guide.js',
    '/assets/js/ui/wizard-engine.js',
    '/assets/js/modules/os-launcher.js',
    '/assets/js/modules/academic-session.js',
    '/assets/js/modules/workflow-studio.js',
    '/assets/js/modules/report-cards.js',
    '/assets/js/modules/academics.js',
    '/assets/js/modules/bursary.js',
    '/assets/js/modules/marketplace.js',
    '/assets/js/modules/settings.js',
    '/assets/js/modules/controls-suite.js',
    '/assets/js/modules/support.js',
    '/assets/js/modules/superadmin.js',
    '/assets/js/modules/system-config.js',
    '/assets/js/modules/website-builder.js',
    '/assets/js/modules/portal.js',
    '/assets/js/modules/teacher-portal.js',
    '/assets/js/modules/result-checker.js',
    '/assets/js/modules/cbt.js',
    '/assets/js/modules/staff-rbac.js',
    '/assets/js/modules/profile-config.js',
    '/assets/js/modules/data-tools.js',
    '/assets/js/modules/migration-engine.js',
    '/assets/js/modules/ai-token-manager.js',
    '/assets/js/modules/ai-config-assistant.js',
    '/assets/js/modules/sections-promotion.js',
    '/assets/js/modules/checkout.js',
    '/assets/js/modules/onboarding.js',
    '/assets/js/modules/landing.js',
    '/assets/js/modules/first-run-setup.js',
    '/assets/js/modules/workspace-views.js',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/dexie@4.0.8/+esm'
];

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

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') {
        return;
    }

    const url = new URL(event.request.url);

    // 1. Network-First for Live API GET requests (falling back to cache if offline)
    if (url.pathname.startsWith('/api/v1/') && event.request.method === 'GET') {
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

    // Do not intercept non-v1 API or non-GET requests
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

    // 3. Cache-First for versioned same-origin assets; network fallback covers first loads.
    if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
        if (url.searchParams.has('v')) {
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
    // Guarantees UI loads instantly, even on 2G connections or offline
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
