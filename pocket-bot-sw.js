const CACHE = 'pocket-bot-shell-v22';
const SHELL = '/pocket-bot/app';
const ENTRIES = new Set([SHELL, '/pocket-bot/ios']);
const NETWORK_FIRST = new Set([...ENTRIES, '/pocket-bot/pwa.js', '/pocket-bot/ui/pwa.js']);
const ROOM_PACKS = '/assets/pocket-bot/room-packs/v1/';
const editions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
const PRECACHE = [
  ...ENTRIES,
  ...['drop.css', 'drop.js', 'living-office.css', 'native.css', 'pwa.css', 'living-office.js', 'license.js', 'native.js',
    'offline-brain.js', 'partners.js', 'preview-editions.js', 'pwa.js', 'room-packs.js',
    'tauri-bridge.js', 'updater.js', 'issue-report.js'].map(file => '/pocket-bot/' + file),
  '/pocket-bot/rooms/lucas-film-edge.webp',
  ...editions.flatMap(edition => [
    '/pocket-bot/rooms/' + edition + '-hardware.webp',
    '/pocket-bot/rooms/' + edition + '-room-plate.webp',
    '/pocket-bot/figures/' + edition + '-body.webp',
    '/assets/pocket-bot/app-icons/' + edition + '.png',
    '/assets/pocket-bot/pwa/manifest' + (edition === 'lucas' ? '' : '-' + edition) + '.webmanifest',
    ...['.json', '-entry-v1.wav', '-reply-v1.wav', '-file-drop-v1.wav'].map(file => ROOM_PACKS + edition + file),
  ]),
];
const assets = new Set(PRECACHE);
const onDemand = new Set(['pdf-library.js', 'pdf-worker.js', 'pdf-fonts.js', 'fallback-cues.js']
  .map(file => '/pocket-bot/' + file));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('pocket-bot-shell-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const {pathname} = url;
  if ((request.mode === 'navigate' && ENTRIES.has(pathname)) || NETWORK_FIRST.has(pathname)) {
    const cacheKey = ENTRIES.has(pathname) ? pathname : (pathname === '/pocket-bot/ui/pwa.js' ? '/pocket-bot/pwa.js' : pathname);
    event.respondWith(caches.open(CACHE).then(async cache => {
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(cacheKey, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(cacheKey)) || Response.error();
      }
    }));
  } else if (onDemand.has(pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    }));
  } else if (pathname.startsWith(ROOM_PACKS)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      try {
        const response = await fetch(request);
        if (response.ok && assets.has(pathname)) await cache.put(pathname, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(pathname)) || Response.error();
      }
    }));
  } else if (assets.has(pathname) && !ENTRIES.has(pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(pathname)) || fetch(request)));
  }
});
