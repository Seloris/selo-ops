/* global self, URL */
// app FR-05, FR-15, FR-16: shows the pushes Selo Ops sends. No fetch handler, no cache: the app stays online-only.

self.addEventListener("install", () => self.skipWaiting());
// Controls the open pages at once, so that a click on a notification can navigate them.
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null;
  }
  if (!data || typeof data.title !== "string") return;
  event.waitUntil(
    windows().then((clients) => {
      // app FR-16: a window of the app visible on this device already shows the change.
      if (clients.some((c) => c.visibilityState === "visible")) return;
      return self.registration.showNotification(data.title, {
        body: data.body,
        // One notification per session, the newer replacing the older and shown again.
        tag: data.tag,
        renotify: Boolean(data.tag),
        icon: "/icon-192.png",
        badge: "/badge-96.png",
        data: { url: data.url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only a page of this app: the payload comes from Selo Ops, the check costs nothing.
  const target = new URL(typeof event.notification.data?.url === "string" ? event.notification.data.url : "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    windows().then(async (clients) => {
      const client = clients[0];
      if (!client) return self.clients.openWindow(url);
      await client.focus();
      // A window this worker does not control (a hard reload) refuses to navigate: a new one opens instead.
      return client.navigate(url).catch(() => self.clients.openWindow(url));
    }),
  );
});
