// The phone's service worker (plan PH6): shows what MoonVane sends, and opens what it is about. It caches nothing.

self.addEventListener("push", (event) => {
  const { title, session, card, entry } = event.data.json();
  // One for each thing that waits: with the session's alone, a later one would take its place without a sound.
  const about = { tag: `${session} ${entry}`, data: { session, card }, icon: "/phone-icon.png" };
  event.waitUntil(self.registration.showNotification(title, about));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const at = event.notification.data;
  const open = async () => {
    // The page that turned notifications on was open before this worker, which doesn't control it.
    const [page] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!page) {
      const named = Object.entries(at).filter(([, id]) => id !== null);
      await self.clients.openWindow(`/?${new URLSearchParams(named)}`);
      return;
    }
    page.postMessage(at);
    await page.focus();
  };
  event.waitUntil(open());
});
