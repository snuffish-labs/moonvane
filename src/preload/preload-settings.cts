// MoonVane's minimal sandboxed preload for the Settings window (settings.html).
// Exposes only `window.moonvane.settings` and `viewFailed`, with no session, review, pulls, workspaces, or feedback surface.

import electron = require("electron");

import type { MoonVaneBridge } from "../shared/ipc.js";

const { ipcRenderer } = electron;

function subscribe<T>(pushChannel: string, getChannel: string, fn: (value: T) => void): () => void {
  // The first reply is stale once a matching push has come, and unwanted after unsubscribing.
  let current = true;
  const listener = (_e: unknown, value: unknown) => {
    current = false;
    fn(value as T);
  };
  ipcRenderer.on(pushChannel, listener);
  ipcRenderer.invoke(getChannel).then(
    (reply: unknown) => {
      if (current) fn(reply as T);
    },
    (err: unknown) => {
      if (current) console.error(`IPC ${getChannel} failed:`, err);
    },
  );
  return () => {
    current = false;
    ipcRenderer.off(pushChannel, listener);
  };
}

const bridge: Pick<MoonVaneBridge, "settings" | "viewFailed"> = {
  settings: {
    onChange: (fn) => subscribe("settings:changed", "settings:get", fn),
    onFind(fn) {
      let active = true;
      // Main only nudges; the page takes the find itself, so one asked before the page listens isn't lost.
      const take = () =>
        void ipcRenderer.invoke("settings:take-find").then(
          (text: string | null) => {
            if (active && text !== null) fn(text);
          },
          (err: unknown) => {
            if (active) console.error("IPC settings:take-find failed:", err);
          },
        );
      ipcRenderer.on("settings:find", take);
      take();
      return () => {
        active = false;
        ipcRenderer.off("settings:find", take);
      };
    },
    set: (key, value) => ipcRenderer.invoke("settings:set", key, value),
    removeRule: (list, rule) => ipcRenderer.invoke("settings:set", "removeRule", { list, rule }),
    forgetFolder: (cwd) => ipcRenderer.invoke("settings:set", "forgetFolder", cwd),
    repos: () => ipcRenderer.invoke("settings:repos"),
    neverRead: (key) => ipcRenderer.invoke("settings:set", "neverRead", key),
    readAgain: (key) => ipcRenderer.invoke("settings:set", "readAgain", key),
    follow: (team) => ipcRenderer.invoke("settings:set", "team", team),
    pickRepoCheckout: (key) => ipcRenderer.invoke("settings:pick-repo-checkout", key),
    clearRepoCheckout: (key) => ipcRenderer.invoke("settings:set", "clearRepoCheckout", key),
    openKeyMap: () => ipcRenderer.invoke("settings:open-keys"),
    resetKeyMap: () => ipcRenderer.invoke("settings:set", "resetKeys", null),
    revealLogs: () => ipcRenderer.invoke("settings:reveal-logs"),
    about: () => ipcRenderer.invoke("settings:about"),
    copyDiagnostics: () => ipcRenderer.invoke("settings:copy-diagnostics"),
    projects: () => ipcRenderer.invoke("settings:projects"),
    setProject: (path, key, value) => ipcRenderer.invoke("settings:set-project", { path, key, value }),
    claude: {
      account: () => ipcRenderer.invoke("claude:account"),
      setToken: (token) => ipcRenderer.invoke("claude:set-token", token),
      clearToken: () => ipcRenderer.invoke("claude:clear-token"),
    },
    devOps: {
      account: () => ipcRenderer.invoke("devops:account"),
      signIn: (signIn) => ipcRenderer.invoke("devops:sign-in", signIn),
      signOut: (drops) => ipcRenderer.invoke("devops:sign-out", drops),
      teams: () => ipcRenderer.invoke("devops:teams"),
    },
    phone: {
      onChange: (fn) => subscribe("phone:changed", "phone:get", fn),
      look: () => ipcRenderer.invoke("phone:look"),
      offer: () => ipcRenderer.invoke("phone:offer"),
      withdraw: () => ipcRenderer.invoke("phone:withdraw"),
      remove: (id) => ipcRenderer.invoke("phone:remove", id),
      openTailscale: () => ipcRenderer.invoke("phone:open-tailscale"),
    },
  },
  viewFailed: (view, text) => ipcRenderer.invoke("view:failed", view, text),
};
electron.contextBridge.exposeInMainWorld("moonvane", bridge);
