// بيخلي التطبيق يفتح من غير نت: النت الأول، ولو مفيش نرجع للنسخة المحفوظة
const CACHE = 'budget-v1';
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'logic.js', 'store.js', 'config.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES);
    await Promise.allSettled(['app', 'auth', 'firestore'].map((n) => cache.add(`${SDK}/firebase-${n}.js`)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const own = request.url.startsWith(self.location.origin);
  if (request.method !== 'GET' || (!own && !request.url.startsWith(SDK))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    } catch (error) {
      const saved = await cache.match(request, { ignoreSearch: true });
      if (saved) return saved;
      throw error;
    }
  })());
});
