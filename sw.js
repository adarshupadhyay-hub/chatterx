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
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
