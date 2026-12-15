// Klådler's preload for vc's page. A sandboxed preload is CommonJS and can require only Electron, so the two channel
// names are written here and in main.ts (SESSION_CONNECT, SESSION_PORT) alike; the smoke test fails if they differ.

import electron = require("electron");

/** The page asks main for a port to its session; the answer comes back as a window message with the port. */
electron.contextBridge.exposeInMainWorld("kladler", { connect: () => electron.ipcRenderer.send("session:connect") });

// No port means main refused; the page then counts a failed connect and tries again.
electron.ipcRenderer.on("session:port", (e) => {
  const [port] = e.ports;
  // To this page's origin only: vc's screens run in frames on other loopback ports.
  if (port) window.postMessage({ type: "kladler:session-port", port }, location.origin, [port]);
  else window.postMessage({ type: "kladler:session-port", port: null }, location.origin);
});
