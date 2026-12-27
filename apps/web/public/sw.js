/*
 * Krikbuzz Live service worker.
 *
 * Wicket alerts (phase 12): shows each push as a notification, and opens the match when it is tapped.
 *
 * Offline (phase 8): keeps the app itself, so it opens with no network. The app then shows the last
 * scorecard it saved on the device, with when that was. API replies are not cached here: the app saves the
 * few it needs, and live data must never come from a stale cache while online.
 *
 * - Pages: network first, falling back to the saved index.html. Every page is the same single-page app.
 * - /assets/*: cache first. Vite gives them content hashes, so a cached copy is never out of date.
 * - Other files of this site: the cached copy at once, refreshed in the background.
 * - Anything on another origin, such as the API, is left alone.
 */
const SHELL = 'krikbuzz-shell-v1';
/**
 * Lookups ignore Vary: everything kept here is a static build file, and a server's Vary: Origin would
 * otherwise miss every module script, which the page requests with an Origin header.
 */
const MATCH = { ignoreVary: true };
const STATIC = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/apple-touch-icon.png'];

/**
 * Saves the app: index.html and every file of its build, which the build lists in /asset-list.json, then
 * forgets the files of older builds. Files already saved are not fetched again: their names change with them.
 */
async function saveShell(pageResponse) {
  const cache = await caches.open(SHELL);
  const list = await fetch('/asset-list.json', { cache: 'no-store' });
  if (!list.ok) throw new Error('No asset list');
  const assets = await list.json();
  await Promise.all(
    assets.map(async (url) => {
      if (!(await cache.match(url, MATCH))) await cache.add(url);
    }),
  );
  // Only once every file is in, so a half-saved build never replaces a whole one.
  await cache.put('/', pageResponse);
  const keep = new Set(assets);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/assets/') && !keep.has(pathname)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.all(STATIC.filter((url) => url !== '/').map((url) => cache.add(url).catch(() => {})));
      const page = await fetch('/', { cache: 'reload' });
      if (page.ok) await saveShell(page);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== SHELL) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

async function page(request, event) {
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get('content-type') ?? '').includes('text/html')) {
      // In the background, so the page never waits for it.
      event.waitUntil(saveShell(response.clone()).catch(() => {}));
    }
    return response;
  } catch {
    const saved = await caches.match('/', { ...MATCH, cacheName: SHELL });
    return saved ?? Response.error();
  }
}

async function asset(request) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match(request, MATCH);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function file(request, event) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match(request, MATCH);
  const fresh = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => saved ?? Response.error());
  if (saved) {
    event.waitUntil(fresh.then(() => undefined));
    return saved;
  }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return; // the API on the same origin
  if (url.pathname === '/asset-list.json') return;
  if (request.mode === 'navigate') event.respondWith(page(request, event));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
  else event.respondWith(file(request, event));
});

// ---- Wicket alerts (phase 12)

self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' ? data.title : 'Krikbuzz Live';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      // One notification per match: a newer wicket replaces the last one instead of piling up.
      tag: typeof data.tag === 'string' ? data.tag : 'krikbuzz',
      renotify: true,
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const same = open.find((client) => client.url === url) ?? open[0];
      if (same) {
        await same.focus();
        if (same.url !== url && 'navigate' in same) await same.navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
