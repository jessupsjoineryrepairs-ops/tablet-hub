// Minimal service worker: makes the hub installable on a phone and lets the app shell open
// instantly. Always tries the network first, so updates show up straight away. Live data
// (/api, event streams, camera video, photos) is never cached.
const CACHE = 'hub-shell-v1';
const SHELL = ['/', '/style.css', '/art.js', '/app.js', '/chimes.js', '/voice.js', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (!SHELL.includes(url.pathname)) return; // everything else goes straight to the network
  e.respondWith(fetch(req).then((r) => {
    if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req).then((m) => m || caches.match('/'))));
});
