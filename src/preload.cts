// Klådler's preload for its page. A sandboxed preload is CommonJS and can require only Electron, so the channel
// names are written here and in main.ts alike; the smoke test fails if they differ. The bridge's type is src/ipc.ts.

import electron = require("electron");

import type { KladlerBridge } from "./ipc.js";

const { ipcRenderer } = electron;

const bridge: KladlerBridge = {
  /** The page asks main for a port to its session; the answer comes back as a window message with the port. */
  connect: () => ipcRenderer.send("session:connect"),
  needsYou: {
    onQueue(fn) {
      const listener = (_e: unknown, queue: Parameters<typeof fn>[0]) => fn(queue);
      ipcRenderer.on("needs-you:queue", listener);
      // The pushes only say what changed after this; the current queue comes first.
      void ipcRenderer.invoke("needs-you:get").then(fn);
      return () => ipcRenderer.off("needs-you:queue", listener);
    },
    answer: (sessionId, msg) => ipcRenderer.invoke("needs-you:answer", sessionId, msg),
    next: (cardId) => ipcRenderer.invoke("needs-you:next", cardId),
  },
};
electron.contextBridge.exposeInMainWorld("kladler", bridge);

// No port means main refused; the page then counts a failed connect and tries again.
ipcRenderer.on("session:port", (e) => {
  const [port] = e.ports;
  // To this page's origin only: vc's screens run in frames on other loopback ports.
  if (port) window.postMessage({ type: "kladler:session-port", port }, location.origin, [port]);
  else window.postMessage({ type: "kladler:session-port", port: null }, location.origin);
});
