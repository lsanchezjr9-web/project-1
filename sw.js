const CACHE = 'p1-__BUILD__'; // El despliegue sustituye __BUILD__ por la versión real.
const FILES = ['./', './index.html', './styles.css', './core.js', './views.js', './app.js',
  './manifest.webmanifest', './icons/180.png', './icons/192.png', './icons/512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // Solo se borran archivos antiguos de la app. IndexedDB no se toca.
  for (const k of await caches.keys()) if (k.startsWith('p1-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request.mode === 'navigate' ? './index.html' : request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});
