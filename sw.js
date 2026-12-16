/* 서비스 워커 — 홈 화면 추가(설치) + 오프라인 열람용. network-first 라서 새 배포가 바로 반영됩니다. */
const CACHE = 'electronic-invoice-v1.1.0';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/api.js',
  './js/config.js',
  './js/store.js',
  './js/ui.js',
  './js/utils.js',
  './js/install.js',
  './js/views/invoices.js',
  './js/views/sites.js',
  './js/views/location.js',
  './js/views/receipts.js',
  './js/views/settings.js',
  './js/views/sign.js',
  './js/views/print.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 일부 파일이 없어도 설치는 계속 (addAll은 하나만 실패해도 전부 실패)
    await Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 외부 CDN(폰트 등)은 그대로 통과

  event.respondWith((async () => {
    try {
      // network-first: 항상 네트워크에서 최신 파일을 받고, 성공하면 캐시 갱신
      const res = await fetch(new Request(req, { cache: 'no-store' }));
      if (res && res.ok) {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const fallback = await caches.match('./index.html');
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});
