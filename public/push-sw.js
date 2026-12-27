/* Homyx Warga Web Push Service Worker Handlers */

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Homyx Warga',
    body: 'Ada pembaruan baru di lingkungan perumahan Anda.',
    tag: 'homyx-warga-notif',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' ? parsed.body : payload.body,
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : payload.tag,
          url: typeof parsed.url === 'string' && parsed.url.trim() ? parsed.url : '/',
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text && text.trim()) {
          payload.body = text.trim();
        }
      } catch {
        // Fallback to default payload
      }
    }
  }

  const targetUrl = payload.url || '/';

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      vibrate: [200, 100, 200],
      data: {
        url: targetUrl,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl =
    (event.notification &&
      event.notification.data &&
      typeof event.notification.data.url === 'string' &&
      event.notification.data.url) ||
    '/';

  let targetUrl = rawUrl;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch {
    targetUrl = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          try {
            const clientOrigin = new URL(client.url).origin;
            if (clientOrigin === self.location.origin) {
              if (client.url !== targetUrl && 'navigate' in client) {
                try {
                  await client.navigate(targetUrl);
                } catch {
                  // Ignore navigate failure and still focus tab
                }
              }
              if ('focus' in client) {
                return client.focus();
              }
            }
          } catch {
            // Skip malformed client URL
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
