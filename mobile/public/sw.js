const SHELL = 'ack-mobile-shell-__ACK_BUILD__';
const PRELOAD = '__ACK_PRECACHE__';
self.addEventListener('install', event => event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(Array.isArray(PRELOAD) ? PRELOAD : ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'])).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(Promise.all([self.clients.claim(), caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ack-mobile-shell-') && key !== SHELL).map(key => caches.delete(key))))])));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || event.request.method !== 'GET') return;
  const isHashedAsset = url.pathname.startsWith('/assets/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.webmanifest');
  if (isHashedAsset) {
    event.respondWith(caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response.ok) { const clone = response.clone(); void caches.open(SHELL).then(cache => cache.put(event.request, clone)); }
        return response;
      });
    }));
    return;
  }
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const cached = (await cache.match('/')) || (await cache.match(event.request));
      const networkFetch = fetch(event.request)
        .then(response => {
          if (response.ok) {
            void cache.put('/', response.clone());
          }
          return response;
        })
        .catch(() => null);
      if (cached) {
        const fastLive = await Promise.race([
          networkFetch,
          new Promise(resolve => setTimeout(() => resolve(null), 1800)),
        ]);
        if (fastLive) return fastLive;
        event.waitUntil(networkFetch);
        return cached;
      }
      const live = await networkFetch;
      return live || new Response('Çevrimdışı içerik bulunamadı.', { status: 503 });
    })());
    return;
  }
  event.respondWith(fetch(event.request).then(response => { if (response.ok) { const clone = response.clone(); void caches.open(SHELL).then(cache => cache.put(event.request, clone)); } return response; }).catch(async () => (await caches.match(event.request)) || new Response('Çevrimdışı içerik bulunamadı.', {status:503})));
});
self.addEventListener('push', event => {
  let data; try { data = event.data?.json(); } catch { return; }
  if (!data || typeof data.body !== 'string') return;
  let url = '/';
  if (typeof data.url === 'string') {
    if (data.url.startsWith('/#') || data.url.startsWith('#')) {
      url = data.url.startsWith('/') ? data.url : '/' + data.url;
    } else if (data.url.startsWith('/')) {
      url = data.url;
    }
  }
  const title = (typeof data.title === 'string' && data.title) ? data.title : 'ACKDeck';
  event.waitUntil(self.registration.showNotification(title, {body:data.body.slice(0,600),tag:String(data.tag || 'ackdeck'),icon:'/icon-192.png',badge:'/icon-192.png',data:{url}}));
});
function savePendingNav(url) {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('ack-deck-sw-nav', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('nav')) req.result.createObjectStore('nav');
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction('nav', 'readwrite');
          tx.objectStore('nav').put({ url, at: Date.now() }, 'pending');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); resolve(); };
        } catch { resolve(); }
      };
      req.onerror = () => resolve();
    } catch { resolve(); }
  });
}
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients => {
    const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.navigate(target);
        if (typeof client.postMessage === 'function') {
          client.postMessage({ type: 'ack-navigate', url: target });
        }
        return client.focus();
      }
    }
    await savePendingNav(target);
    return self.clients.openWindow(target);
  }));
});
