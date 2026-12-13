/* global self, URL */
/* Hakoware Web Push Service Worker (background lock-screen notifications) */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Hakoware',
    body: 'You have a new message.',
    url: '/',
    tag: 'hakoware-msg'
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' && parsed.body ? parsed.body : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag
        };
      }
    }
  } catch {
    try {
      const text = event.data?.text?.();
      if (text) payload.body = text.slice(0, 200);
    } catch {
      /* Use fallback payload. */
    }
  }

  event.waitUntil((async () => {
    await self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/hakoware-mark-v2.png',
      badge: '/favicon-v2.png',
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url }
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = typeof event.notification?.data?.url === 'string' && event.notification.data.url.startsWith('/')
    ? event.notification.data.url
    : '/';
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin)) {
        if ('navigate' in client) {
          try { await client.navigate(targetUrl); } catch { /* Best effort navigation. */ }
        }
        if ('focus' in client) return client.focus();
      }
    }
    if (self.clients.openWindow) {
      return self.clients.openWindow(targetUrl);
    }
    return undefined;
  })());
});
