// بيخلي التطبيق يفتح من غير نت: النت الأول، ولو مفيش نرجع للنسخة المحفوظة
const CACHE = 'budget-v4';
const REMINDERS = 'budget-reminders';
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'logic.js', 'notify.js', 'store.js', 'config.js',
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
    await Promise.all(names.filter((n) => n !== CACHE && n !== REMINDERS).map((n) => caches.delete(n)));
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

// محاولة تنبيه والتطبيق مقفول (أندرويد بيقرر يشغلها امتى، مش مضمونة)
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'budget-due') return;
  event.waitUntil((async () => {
    const cache = await caches.open(REMINDERS);
    const saved = await cache.match('schedule');
    if (!saved) return;
    const d = new Date();
    const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const body = (await saved.json())[today];
    const shown = await cache.match('shown');
    if (!body || (shown && await shown.text() === today)) return;
    await self.registration.showNotification('ميزانيتي', { body, tag: 'budget-due', icon: 'icon-192.png', dir: 'rtl', lang: 'ar' });
    await cache.put('shown', new Response(today));
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (open) await open.focus(); else await self.clients.openWindow('./');
  })());
});
