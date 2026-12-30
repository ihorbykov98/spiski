// При любом изменении файлов приложения увеличьте VERSION: иначе у пользователей останется старая копия.
const VERSION = 13;
const PREFIX = 'spiski-';
const CACHE = PREFIX + VERSION;
const FILES = ['./', 'styles.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/onest-cyrillic-ext.woff2', 'fonts/onest-cyrillic.woff2', 'fonts/onest-latin-ext.woff2', 'fonts/onest-latin.woff2'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});
