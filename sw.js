// Keep a complete, coherent shell for this release. Bump on every Pages release.
const CACHE_NAME = 'MH-PAGE-shell-v2.3.3';
const SHELL_PREFIX = 'MH-PAGE-shell-';
const SCOPE = self.registration.scope;
const CORE = [
  'index.html', 'styles.css', 'manifest.json', 'firebase-config.js',
  'default-data.js', 'app.js', 'cloud-backup.js', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'apple-touch-icon.png', 'project-atlassub.svg', 'project-substudio.svg', 'project-mhlmp.png', 'project-directors-cut.png',
  'project-tripmh.jpg', 'project-hadad360.png', 'project-sidduron.png'
];
const coreUrls = new Set(CORE.map((path) => new URL(path, SCOPE).href));
const entry = new URL('index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  // Do not activate an incomplete upload or displace an open CMS draft.
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(
    [...coreUrls].map((url) => new Request(url, { cache: 'reload' }))
  )));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE_NAME && (name === 'MH-PAGE-v2.0' || name.startsWith(SHELL_PREFIX))) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const path = `${url.origin}${url.pathname}`;
  if (event.request.mode === 'navigate' && (path === SCOPE || path === entry)) {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
      (await cache.match(entry)) || fetch(event.request)
    ));
  } else if (coreUrls.has(url.href)) {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
      (await cache.match(event.request)) || fetch(event.request)
    ));
  }
  // Firebase, Auth, remote assets and other same-origin content are not cached.
});
