self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(key => key.startsWith('pocket-bot-shell-'))
        .map(key => caches.delete(key)));
    } catch {}
    try { await self.clients.claim(); } catch {}
    try { await self.registration?.unregister?.(); } catch {}
  })());
});
