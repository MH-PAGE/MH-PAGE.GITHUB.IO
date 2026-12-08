// גרסה 2.0 (Full CMS + Instant Auto-Update + Self-Healing + Auth-Safe for MH-PAGE)
const CACHE_NAME = 'MH-PAGE-v2.0';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles.css',
  './firebase-config.js',
  './default-data.js',
  './app.js',
  './icon.svg',
  './assets/project-mhlmp.png',
  './assets/project-directors-cut.png',
  './assets/project-tripmh.jpg',
  './assets/project-hadad360.png'
];

async function fetchFresh(url) {
  const res = await fetch(url, {
    method: 'GET',
    cache: 'no-cache',
    credentials: 'same-origin',
    redirect: 'follow'
  });

  if (res.redirected && res.ok) {
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers
    });
  }
  return res;
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        CORE_ASSETS.map(async asset => {
          const res = await fetchFresh(asset);
          if (res && res.ok) {
            await cache.put(asset, res.clone());
          }
        })
      )
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names =>
        Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // לעולם לא מיירטים חיבורי Firebase, Google Auth או שרתים חיצוניים
  if (url.origin !== self.location.origin || url.pathname.includes('/__/')) {
    return;
  }

  const accept = event.request.headers.get('accept') || '';
  const isHtmlNav = event.request.mode === 'navigate' || accept.includes('text/html');

  event.respondWith(
    fetchFresh(event.request.url)
      .then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (isHtmlNav) return caches.match('./index.html');
        return Response.error();
      })
  );
});
