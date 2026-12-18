// Offline support for the app's own files only. Calls to Supabase (login, data, live
// updates) are never touched: they go straight to the network.
// Network first, so updates show straight away; the cached copy is used when there is no signal.
const CACHE = 'ccm-facilities-v3';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'store.js', 'rota.js', 'config.js', 'manifest.webmanifest',
  'vendor/supabase.min.js', 'assets/logo.png', 'assets/emblem.png', 'assets/logo-inverse.png',
  'assets/icon-192.png', 'assets/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)) }
    return res;
  }).catch(() => caches.match(e.request)));
});
