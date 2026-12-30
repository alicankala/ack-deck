const SHELL = 'ack-mobile-shell-__ACK_BUILD__';
const PRELOAD = '__ACK_PRECACHE__';
function usable(path, response) {
  if (!response?.ok) return false;
  const type = response.headers.get('content-type') || '';
  if (path.endsWith('.js')) return /javascript|ecmascript/i.test(type);
  if (path.endsWith('.css')) return /^text\/css/i.test(type);
  if (path === '/') return /^text\/html/i.test(type);
  return !/^text\/html/i.test(type);
}
const PREFIX = 'ack-mobile-shell-';
const READY = '/.ack-shell-ready';
async function previousShell() {
  if (!caches.keys) return null;
  const names = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== SHELL).reverse();
  for (const name of names) {
    const cache = await caches.open(name);
    const page = await cache.match('/');
    if (!usable('/', page)) continue;
    if (await cache.match(READY)) return {name,cache,page};
    // İlk geçişte eski paketin ana dosyasını ve tüm CSS/JS dosyalarını doğrula.
    const keys = await cache.keys();
    const modules = keys.filter(key => /\.(css|js)$/.test(key.url));
    if (!modules.length) continue;
    if (modules.length) {
      const html = await page.clone().text();
      if (!modules.some(key => key.url.endsWith('.js') && html.includes(new URL(key.url).pathname))) continue;
      const valid = await Promise.all(modules.map(async key => usable(new URL(key.url).pathname, await cache.match(key))));
      if (!valid.every(Boolean)) continue;
    }
    return {name,cache,page};
  }
  return null;
}
async function installShell() {
  const cache = await caches.open(SHELL);
  const files = Array.isArray(PRELOAD) ? PRELOAD : ['/','/manifest.webmanifest','/icon-192.png','/icon-512.png'];
  await Promise.all(files.map(async path => {
    const response = await fetch(path, {cache:'reload'});
    if (!usable(path, response)) throw new Error('Uygulama dosyası geçersiz.');
    if (path === '/' && Array.isArray(PRELOAD)) {
      const html = await response.clone().text();
      const entry = files.find(file => file.startsWith('/assets/index-') && file.endsWith('.js'));
      if (entry && !html.includes(entry)) throw new Error('Uygulama sürümü henüz hazır değil.');
    }
    await cache.put(path, response);
  }));
  await cache.put(READY, new Response('ok'));
  await self.skipWaiting();
}
self.addEventListener('install', event => event.waitUntil(installShell()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const previous = await previousShell();
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== SHELL && key !== previous?.name)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || event.request.method !== 'GET') return;
  const isHashedAsset = url.pathname.startsWith('/assets/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.webmanifest');
  if (isHashedAsset) {
    event.respondWith(caches.open(SHELL).then(cache => cache.match(event.request)).then(async cached => {
      if (usable(url.pathname, cached)) return cached;
      const previous = await previousShell();
      const old = await previous?.cache.match(event.request);
      if (usable(url.pathname, old)) return old;
      return fetch(event.request).then(response => {
        if (!usable(url.pathname, response)) return new Response("Dosya yüklenemedi.", {status:503});
        if (response.ok) { const clone = response.clone(); void caches.open(SHELL).then(cache => cache.put(event.request, clone)); }
        return response;
      });
    }));
    return;
  }
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const current = await cache.match('/');
      const cached = usable('/', current) ? current : null;
      if (!cached || url.searchParams.get('previous') === '1') {
        const previous = await previousShell();
        if (previous) return previous.page;
      }
      const networkFetch = fetch(event.request).then(async response => {
          if (!usable('/', response)) return null;
          if (cached && Array.isArray(PRELOAD)) {
            const entry = PRELOAD.find(file => file.startsWith('/assets/index-') && file.endsWith('.js'));
            if (entry && !(await response.clone().text()).includes(entry)) return cached;
          }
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
