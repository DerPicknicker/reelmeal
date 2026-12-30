// Netzwerk zuerst, Cache als Rückfall: online immer aktuell, offline die zuletzt geladene Liste.
const CACHE = 'reelmeal-v23';
const SHELL = ['/', '/app.js', '/app.css', '/shared/groups.js', '/shared/qty.js', '/shared/ops.js', '/shared/speech.js',
  '/js/core.js', '/js/store.js', '/js/i18n.js', '/js/list.js', '/js/recipes.js', '/js/recipe-share.js', '/js/recipe-pdf.js',
  '/js/recipepdf.js', '/js/importqueue.js', '/js/picnic.js', '/js/plan.js', '/js/voice.js', '/js/settings.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon.svg', '/favicon.svg', '/fonts/plus-jakarta-sans.woff2',
  '/logo-mark.svg', '/logo-mark-dark.svg', '/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname === '/api/events') return;
  if (!SHELL.includes(url.pathname) && url.pathname !== '/api/state') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Einkaufsliste', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'reelmeal', renotify: true, data: { url: '/' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('/');
  }));
});
