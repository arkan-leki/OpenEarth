// Shows weather alerts, and opens the map at the place when one is tapped. It stores nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) =>
      open.length ? open[0].focus() : self.clients.openWindow(new URL(event.notification.data?.view ?? '', self.registration.scope).href)
    )
  );
});
