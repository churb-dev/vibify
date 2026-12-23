// Lets Vibify open without a connection. Only its own files are kept, never anything from Spotify.
const NAME = 'vibify-1', FILES = ['./', 'app.js', 'spotify.js', 'config.js', 'demo.js', 'style.css', 'manifest.webmanifest', 'icon-192.png', '../src/sections.js'];
addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('vibify-') && n !== NAME).map((n) => caches.delete(n)))).then(() => clients.claim())));
// The newest version when there's a connection, the kept one when there isn't.
addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && !url.search) { const copy = r.clone(); e.waitUntil(caches.open(NAME).then((c) => c.put(e.request, copy))); } return r; }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
