/* 一杆入袋 · PRO POOL — Service Worker（离线应用外壳 / PWA 安装）
 * 策略：导航请求「网络优先、离线回退缓存」，保证联网时总能拿到最新构建；
 *       同作用域静态资源「缓存优先」；在线对战 WebSocket 与外部请求不拦截。 */

const VERSION = '1.3.0-r5';
const CACHE = 'pro-pool-v' + VERSION;
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('pro-pool-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 在线对战中继（wss）、外链一律直连
  if (url.pathname.endsWith('/e.gif')) return; // 行为埋点像素（1x1 / 204），不缓存

  if (req.mode === 'navigate') {
    const scopePath = new URL(self.registration.scope).pathname;
    const isRoot = url.pathname === scopePath || url.pathname === scopePath + 'index.html';
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            if (isRoot) caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
            else caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => (isRoot ? caches.match('./index.html') : caches.match(req))
          .then((hit) => hit || caches.match('./index.html').then((root) => root || caches.match('./'))))
    );
    return;
  }

  if (!url.href.startsWith(self.registration.scope)) return; // 只接管本站点目录内的资源

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
