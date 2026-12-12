// Service worker Event Slate : l'application s'ouvre et fonctionne sans réseau ; les données restent sur l'appareil.
const VERSION = 'pe-2026-12-12-13';
const SHELL = ['/', '/index.html', '/feuille.html', '/controle.html', '/xlroute.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(K => Promise.all(K.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin && /^\/(api|auth)\//.test(u.pathname)) return; // toujours en direct
  if (r.mode === 'navigate') { e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(VERSION).then(x => x.put(u.pathname === '/' ? '/' : r, c)); return res; }).catch(() => caches.match(u.pathname.startsWith('/feuille') ? '/feuille.html' : u.pathname.startsWith('/controle') ? '/controle.html' : '/').then(x => x || caches.match('/index.html')))); return; }
  const staticFile = u.origin === location.origin && /\.(js|css|png|svg|ico|webmanifest|woff2?)$/.test(u.pathname);
  if (staticFile || CDN.test(r.url)) {
    e.respondWith(caches.match(r).then(hit => { const net = fetch(r).then(res => { if (res.ok || res.type === 'opaque') { const c = res.clone(); caches.open(VERSION).then(x => x.put(r, c)); } return res; }).catch(() => hit); return hit || net; }));
  }
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'Event Slate', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Event Slate', { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: d.tag, data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => { for (const c of L) { if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); } } return self.clients.openWindow(url); }));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
