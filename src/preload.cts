// Klådler's preload for vc's page. A sandboxed preload is CommonJS and can require only Electron, so the channel names
// are written here and in main.ts alike; the smoke test fails if they differ.

import electron = require("electron");

type SessionInfo = import("./sessions.js").SessionInfo;

electron.contextBridge.exposeInMainWorld("kladler", {
  /** Asks main for a port to a session, the first one when `id` is left out; it comes back as a window message. */
  connect: (id?: string) => electron.ipcRenderer.send("session:connect", id),
  /** Calls `fn` with the sessions now and after every change; returns a function that stops it. */
  sessions(fn: (list: SessionInfo[]) => void): () => void {
    const onChange = (_e: unknown, list: SessionInfo[]) => fn(list);
    electron.ipcRenderer.on("sessions:changed", onChange);
    void electron.ipcRenderer.invoke("sessions:list").then(fn);
    return () => electron.ipcRenderer.off("sessions:changed", onChange);
  },
  /** Starts a session in a folder; resolves with its id once it is ready. */
  start: (cwd: string): Promise<string> => electron.ipcRenderer.invoke("session:start", cwd),
  stop: (id: string): Promise<void> => electron.ipcRenderer.invoke("session:stop", id),
  restart: (id: string): Promise<void> => electron.ipcRenderer.invoke("session:restart", id),
});

// No port means main refused; the page then counts a failed connect and tries again.
electron.ipcRenderer.on("session:port", (e) => {
  const [port] = e.ports;
  // To this page's origin only: vc's screens run in frames on other loopback ports.
  if (port) window.postMessage({ type: "kladler:session-port", port }, location.origin, [port]);
  else window.postMessage({ type: "kladler:session-port", port: null }, location.origin);
});
