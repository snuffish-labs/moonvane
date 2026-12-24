// MoonVane's minimal sandboxed preload for the menu-bar answer panel (panel.html).
// Exposes only sessions list, Needs you queue/answer/open, the PR comments, discussions and failed builds subscriptions, and `viewFailed`.

import electron = require("electron");

import type { BuildsBridge, DiscussionsBridge, MoonVaneBridge, NeedsYouBridge, PullsBridge } from "../shared/ipc.js";

const { ipcRenderer } = electron;

type SubscribeHandlers<P extends unknown[], R> = {
  onPush: (...args: P) => void;
  onInitial: (reply: R) => void;
  onError?: ((err: Error) => void) | undefined;
};

function subscribe<T>(
  pushChannel: string,
  getChannel: string,
  fn: (value: T) => void,
  onError?: (err: Error) => void,
): () => void;
function subscribe<P extends unknown[], R>(
  pushChannel: string,
  getChannel: string,
  handlers: SubscribeHandlers<P, R>,
): () => void;
function subscribe(
  pushChannel: string,
  getChannel: string,
  fnOrHandlers: ((value: never) => void) | SubscribeHandlers<never[], never>,
  maybeOnError?: (err: Error) => void,
): () => void {
  const handlers: SubscribeHandlers<never[], never> =
    typeof fnOrHandlers === "function"
      ? {
          onPush: (value: never) => fnOrHandlers(value),
          onInitial: fnOrHandlers,
          onError: maybeOnError,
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
      if (!current) return;
      if (handlers.onError) handlers.onError(err instanceof Error ? err : new Error(String(err)));
      else console.error(`IPC ${getChannel} failed:`, err);
    },
  );
  return () => {
    current = false;
    ipcRenderer.off(pushChannel, listener);
  };
}

type PanelBridge = Pick<MoonVaneBridge, "sessions" | "viewFailed"> & {
  needsYou: Pick<NeedsYouBridge, "onQueue" | "answer" | "open">;
  pulls: Pick<PullsBridge, "onComments">;
  discussions: Pick<DiscussionsBridge, "onChange">;
  builds: BuildsBridge;
};

const bridge: PanelBridge = {
  sessions: (fn) => subscribe("sessions:changed", "sessions:list", fn),
  needsYou: {
    onQueue(fn) {
      type Queue = Parameters<typeof fn>[0];
      type Order = Parameters<typeof fn>[2];
      // The pushes only say what changed after this; the current queue comes first.
      return subscribe("needs-you:queue", "needs-you:get", {
        onPush: (waiting: Queue, sending: Queue, order?: Order) => fn(waiting, sending, order),
        onInitial: (q: { waiting: Queue; sending: Queue; order?: Order }) => fn(q.waiting, q.sending, q.order),
      });
    },
    answer: (sessionId, msg) => ipcRenderer.invoke("needs-you:answer", sessionId, msg),
    open: (cardId) => ipcRenderer.invoke("needs-you:open", cardId),
  },
  pulls: {
    onComments: (fn, onError) => subscribe("pulls:comments-changed", "pulls:comments", fn, onError),
  },
  discussions: {
    onChange: (fn, onError) => subscribe("discussions:changed", "discussions:get", fn, onError),
  },
  builds: {
    onChange: (fn, onError) => subscribe("builds:changed", "builds:get", fn, onError),
  },
  viewFailed: (view, text) => ipcRenderer.invoke("view:failed", view, text),
};
electron.contextBridge.exposeInMainWorld("moonvane", bridge);
