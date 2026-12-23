// Service worker dos avisos no navegador (Web Push). Só mostra o aviso que a
// coleta manda e abre a página da UF no clique; não guarda nada em cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' ? data.title : 'Monitor SEFAZ';
  const path = typeof data.path === 'string' && !/^[a-z]+:|^\/\//i.test(data.path) ? data.path : '';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag,
      // O aviso novo troca o anterior do mesmo assunto; sem isto, trocaria em silêncio.
      // O navegador recusa `renotify` sem etiqueta.
      renotify: tag !== undefined,
      icon: new URL('apple-touch-icon.png', self.registration.scope).href,
      data: { url: new URL(path, self.registration.scope).href },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url;
  if (!url) return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url === url);
      return open ? open.focus() : self.clients.openWindow(url);
    })
  );
});
