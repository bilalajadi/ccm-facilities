// Offline support: always try the network first (so updates show straight away),
// fall back to the cached copy when the phone has no signal.
const CACHE = 'ccm-facilities-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'store.js', 'rota.js', 'config.js', 'manifest.webmanifest',
  'assets/logo.png', 'assets/emblem.png', 'assets/logo-inverse.png', 'assets/icon-192.png', 'assets/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});
