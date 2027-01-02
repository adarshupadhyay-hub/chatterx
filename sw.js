/* ChatterX service worker: offline app shell, plus notification clicks.
   Only our own public app files and the Firebase SDK files are cached.
   Private data, API replies, media and other sites always go to the network. */
const CACHE = 'chatterx-shell-10';
const SHELL = [
  'index.html',
  'app.js', 'login.js', 'safety.js', 'social.js', 'features.js', 'extras.js',
  'calls.js', 'capsule.js', 'chatbot.js', 'suggest.js', 'scenes.js', 'sounds.js',
  'taps.js', 'bow.js', 'media-config.js', 'sentry-config.js', 'app-check-config.js',
  'chatterx.css', 'polish.css', 'scenes.css', 'cloud.css', 'taps.css', 'bow.css',
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'
];
// The Firebase SDK comes from another site, but the app cannot start without it.
const FIREBASE = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js', 'firebase-app-check-compat.js']
  .map(name => `https://www.gstatic.com/firebasejs/10.12.2/${name}`);
const scoped = path => new URL(path, self.registration.scope).href;
const SHELL_URLS = new Set([...SHELL.map(scoped), ...FIREBASE]);
const SHELL_PATHS = new Set(SHELL.map(path => new URL(path, self.registration.scope).pathname));

/* ---------- install: keep the app shell on the device ---------- */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Add each file on its own, so one missing file does not stop the rest.
    await Promise.all([...SHELL_URLS].map(async url => {
      try { await cache.add(new Request(url, { cache: 'reload' })); } catch {}
    }));
    await self.skipWaiting();
  })());
});

/* ---------- activate: drop old copies, take over at once ---------- */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== CACHE && name.startsWith('chatterx-')).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* ---------- fetch: serve public app files from the cache when offline ---------- */
const publicPage = url => url.origin === self.location.origin && (url.pathname === '/' || SHELL_PATHS.has(url.pathname));

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && publicPage(url)) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const shell = request.mode === 'navigate' ? await cache.match(scoped('index.html')) : null;
    if (shell) return shell;
    throw error;
  }
}

async function staleWhileRevalidate(request, url) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then(response => {
    // Only cache our own public list. Never API replies, private data or errors.
    if (response.ok && response.type !== 'opaque' && SHELL_URLS.has(url.href)) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  return cached || (await fresh) || Response.error();
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  // Media range requests, API calls, signed-in requests and other sites stay on the network.
  if (request.headers.has('range') || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && (url.pathname.startsWith('/api/') || url.search)) return;
  if (request.mode === 'navigate') {
    if (!publicPage(url)) return;
    event.respondWith(networkFirst(request, url));
    return;
  }
  if (!SHELL_URLS.has(url.href)) return;
  // Our own app files go to the network first, so a new button never runs an old script.
  // The Firebase SDK files from another site stay cache-first for speed.
  if (url.origin === self.location.origin) event.respondWith(networkFirst(request, url));
  else event.respondWith(staleWhileRevalidate(request, url));
});

/* ---------- notification clicks ---------- */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  let target = self.registration.scope;
  try {
    const url = new URL(typeof rawUrl === 'string' ? rawUrl : target, self.location.origin);
    if (url.origin === self.location.origin) target = url.href;
  } catch {}
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        try { return await client.focus(); } catch {}
      }
    }
    return self.clients.openWindow(target);
  })());
});
