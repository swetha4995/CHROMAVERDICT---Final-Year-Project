// Minimal service worker: makes the dashboard installable as an app.
// It does not cache anything, so live data is always fresh.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
