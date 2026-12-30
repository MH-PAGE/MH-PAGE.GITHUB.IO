// Keep a complete, coherent shell for this release. Bump on every Pages release.
// Updates apply immediately: a new worker activates as soon as its shell is
// fully precached, and code files are network-first (cache is the offline
// fallback), so an uploaded release is picked up on the next load/refresh
// instead of waiting for every tab and the installed app to close.
const CACHE_NAME = 'MH-PAGE-shell-v2.3.5';
const SHELL_PREFIX = 'MH-PAGE-shell-';
const SCOPE = self.registration.scope;
const CORE = [
  'index.html', 'styles.css', 'manifest.json', 'firebase-config.js',
  'default-data.js', 'app.js', 'cloud-backup.js', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'apple-touch-icon.png', 'project-atlassub.svg', 'project-substudio.svg', 'project-mhlmp.png', 'project-directors-cut.png',
  'project-tripmh.jpg', 'project-hadad360.png', 'project-sidduron.png'
];
// Code/content files: always try the network first so updates land at once.
const NETWORK_FIRST = [
  'index.html', 'styles.css', 'manifest.json', 'firebase-config.js',
  'default-data.js', 'app.js', 'cloud-backup.js'
];
const coreUrls = new Set(CORE.map((path) => new URL(path, SCOPE).href));
const networkFirstUrls = new Set(NETWORK_FIRST.map((path) => new URL(path, SCOPE).href));
const entry = new URL('index.html', SCOPE).href;
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('install', (event) => {
  // Precache the complete shell first: if the upload is incomplete this
  // fails and the previous version keeps serving. Once the shell is whole,
  // activate immediately instead of waiting for all clients to close.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(
      [...coreUrls].map((url) => new Request(url, { cache: 'reload' }))
    );
    await self.skipWaiting();
  })());
});

// Force open windows onto the new version. Each window is asked first: a
// window with unsaved CMS edits answers {dirty:true} and is left alone
// (it shows an update banner instead). A window that does not answer —
// including one still running older code with no update logic at all —
// is navigated to the fresh version after a short wait.
function forceClientToNewVersion(client) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (navigate) => {
      if (done) return;
      done = true;
      if (navigate && client.navigate) {
        client.navigate(client.url).catch(() => {});
      }
      resolve();
    };
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = (e) => finish(!(e.data && e.data.dirty));
      setTimeout(() => finish(true), 700);
      client.postMessage({ type: 'MH_UPDATE_READY' }, [channel.port2]);
    } catch {
      finish(true);
    }
  });
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const hadPreviousShell = names.some(
      (name) => name !== CACHE_NAME && (name === 'MH-PAGE-v2.0' || name.startsWith(SHELL_PREFIX))
    );
    for (const name of names) {
      if (name !== CACHE_NAME && (name === 'MH-PAGE-v2.0' || name.startsWith(SHELL_PREFIX))) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
    if (hadPreviousShell) {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await Promise.all(windows.map((client) => forceClientToNewVersion(client)));
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Network-first with a short timeout: fresh code wins when online, the
// precached shell serves instantly when offline or on a very slow network,
// and the cache is refreshed in the background either way.
function networkFirst(event, cacheKey) {
  const fetchPromise = fetch(cacheKey, { cache: 'no-cache' }).then(async (fresh) => {
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey, fresh.clone());
    }
    return fresh;
  });
  event.waitUntil(fetchPromise.catch(() => {}));
  return (async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cacheKey);
    if (!cached) return fetchPromise;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS));
    const fresh = await Promise.race([fetchPromise.catch(() => null), timeout]);
    return (fresh && fresh.ok) ? fresh : cached;
  })();
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const path = `${url.origin}${url.pathname}`;
  if (event.request.mode === 'navigate' && (path === SCOPE || path === entry)) {
    event.respondWith(networkFirst(event, entry));
  } else if (networkFirstUrls.has(url.href)) {
    event.respondWith(networkFirst(event, url.href));
  } else if (coreUrls.has(url.href)) {
    // Images/icons: cache-first, refreshed wholesale on each release.
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
      (await cache.match(event.request)) || fetch(event.request)
    ));
  }
  // Firebase, Auth, remote assets and other same-origin content are not cached.
});
