// MoonVane's minimal sandboxed preload for the menu-bar answer panel (panel.html).
// Exposes only the sessions list, Needs you's list, answers and open, and `viewFailed`.

import electron = require("electron");

import type { MoonVaneBridge, NeedsYouBridge } from "../shared/ipc.js";

const { ipcRenderer } = electron;

type SubscribeHandlers<P extends unknown[], R> = {
  onPush: (...args: P) => void;
  onInitial: (reply: R) => void;
};

function subscribe<T>(pushChannel: string, getChannel: string, fn: (value: T) => void): () => void;
function subscribe<P extends unknown[], R>(
  pushChannel: string,
  getChannel: string,
  handlers: SubscribeHandlers<P, R>,
): () => void;
function subscribe(
  pushChannel: string,
  getChannel: string,
  fnOrHandlers: ((value: never) => void) | SubscribeHandlers<never[], never>,
): () => void {
  const handlers: SubscribeHandlers<never[], never> =
    typeof fnOrHandlers === "function"
      ? {
          onPush: (value: never) => fnOrHandlers(value),
          onInitial: fnOrHandlers,
        }
      : fnOrHandlers;

  // The first reply is stale once a matching push has come, and unwanted after unsubscribing.
  let current = true;
  const listener = (_e: unknown, ...pushArgs: unknown[]) => {
    current = false;
    handlers.onPush(...(pushArgs as never[]));
  };
  ipcRenderer.on(pushChannel, listener);
  ipcRenderer.invoke(getChannel).then(
    (reply: unknown) => {
      if (current) handlers.onInitial(reply as never);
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

type PanelBridge = Pick<MoonVaneBridge, "sessions" | "viewFailed"> & {
  needsYou: Pick<NeedsYouBridge, "onQueue" | "answer" | "open">;
};

const bridge: PanelBridge = {
  sessions: (fn) => subscribe("sessions:changed", "sessions:list", fn),
  needsYou: {
    onQueue(fn) {
      type Queue = Parameters<typeof fn>;
      // The pushes only say what changed after this; the current queue comes first.
      return subscribe("needs-you:queue", "needs-you:get", {
        onPush: (...queue: Queue) => fn(...queue),
        onInitial: (q: { waiting: Queue[0]; sending: Queue[1]; order?: Queue[2] }) => fn(q.waiting, q.sending, q.order),
      });
    },
    answer: (sessionId, msg) => ipcRenderer.invoke("needs-you:answer", sessionId, msg),
    open: (cardId) => ipcRenderer.invoke("needs-you:open", cardId),
  },
  viewFailed: (view, text) => ipcRenderer.invoke("view:failed", view, text),
};
electron.contextBridge.exposeInMainWorld("moonvane", bridge);
