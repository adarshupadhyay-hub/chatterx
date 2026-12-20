self.addEventListener('notificationclick', event => {
  event.notification.close();

  const rawUrl = event.notification.data?.url;
  let target = '/';
  try {
    const url = new URL(typeof rawUrl === 'string' ? rawUrl : '/', self.location.origin);
    if (url.origin === self.location.origin) target = url.href;
  } catch {
    target = '/';
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const client of windows) {
      if ('focus' in client) {
        try {
          if ('navigate' in client) await client.navigate(target);
          return await client.focus();
        } catch {
          // Try the next client, or open a new window below.
        }
      }
    }
    return self.clients.openWindow(target);
  })());
});

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
