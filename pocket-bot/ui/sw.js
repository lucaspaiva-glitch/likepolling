const shellCache = 'pocket-bot-shell-20270101-14';
const shell = '/pocket-bot/go';
const scripts = [
  'tauri-bridge.js', 'chat-language.js', 'pwa.js?v=go-cta', 'preview-editions.js', 'room-packs.js', 'partners.js?v=edition-role',
  'analytics-intel.js?v=doers', 'offline-brain.js?v=brain-check-v2', 'license.js?v=go-cta', 'drop.js?v=mobile-v2',
  'native.js', 'updater.js', 'issue-report.js', 'youtube-learn.js', 'living-office.js',
  'native.css?v=mobile-v2', 'living-office.css?v=mobile-v2', 'pwa.css?v=go-cta', 'drop.css?v=mobile-v2',
];
const core = [shell, '/pocket-bot/app', ...scripts.map(path => '/pocket-bot/' + path)];

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(shellCache);
  await cache.addAll(core.map(path => new Request(new URL(path, self.location.origin), {cache: 'reload'})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter(key => key.startsWith('pocket-bot-shell-') && key !== shellCache)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;
  const navigation = request.mode === 'navigate' && /^\/pocket-bot\/(?:go|app|ios)\/?$/.test(url.pathname);
  if (!navigation && !/^\/(?:pocket-bot|assets\/pocket-bot)\/[^?]+\.(?:css|js|webp|png|webmanifest)$/.test(url.pathname)) return;
  event.respondWith((async () => {
    const cacheKey = navigation ? shell : request;
    try {
      const response = await fetch(request, {cache: 'no-store'});
      if (response.ok) {
        try { await (await caches.open(shellCache)).put(cacheKey, response.clone()); } catch {}
      }
      return response;
    } catch (error) {
      const cached = await (await caches.open(shellCache)).match(cacheKey);
      if (cached) return cached;
      throw error;
    }
  })());
});
