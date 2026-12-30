import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

/** Runs the service worker as a browser does, with `pages` of MoonVane open. */
function worker(...pages: object[]) {
  const on = new Map<string, (event: object) => void>();
  const self = {
    addEventListener: (type: string, fn: (event: object) => void) => on.set(type, fn),
    registration: { showNotification: vi.fn(async () => undefined) },
    clients: {
      // Pages from before the worker are left out unless asked for.
      matchAll: async (of: { includeUncontrolled?: boolean }) => (of.includeUncontrolled ? pages : []),
      openWindow: vi.fn(async () => null),
    },
  };
  const code = readFileSync(new URL("../../../src/renderer/public/phone-push.js", import.meta.url), "utf8");
  new Function("self", code)(self);
  const send = async (type: string, event: object) => {
    let done: unknown;
    on.get(type)?.({ ...event, waitUntil: (work: unknown) => (done = work) });
    await done;
  };
  return { self, send };
}
const tapped = (data: object) => ({ notification: { data, close: () => undefined } });

it("shows what MoonVane sent, one for each thing that waits", async () => {
  const { self, send } = worker();
  const sent = { title: "Refund table needs you", session: "3b60ae15", card: null, entry: "asked:1/5" };
  await send("push", { data: { json: () => sent } });
  expect(self.registration.showNotification).toHaveBeenCalledWith("Refund table needs you", {
    tag: "3b60ae15 asked:1/5",
    data: { session: "3b60ae15", card: null },
    icon: "/phone-icon.png",
  });
});

it("opens the page at what was tapped, or tells the one that is open", async () => {
  const closed = worker();
  await closed.send("notificationclick", tapped({ session: null, card: "asked:3/1" }));
  expect(closed.self.clients.openWindow).toHaveBeenCalledWith("/?card=asked%3A3%2F1");
  const page = { postMessage: vi.fn(), focus: vi.fn(async () => undefined) };
  const open = worker(page);
  await open.send("notificationclick", tapped({ session: "3b60ae15", card: "c1" }));
  expect(page.postMessage).toHaveBeenCalledWith({ session: "3b60ae15", card: "c1" });
  expect(page.focus).toHaveBeenCalled();
  expect(open.self.clients.openWindow).not.toHaveBeenCalled();
});
