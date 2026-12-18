/** What Connection needs of the session's port: the shape of a WebSocket, which the port takes on. */
export type Socket = {
  readonly readyState: number;
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};

/** What Klådler's preload gives the page: a way to ask main for a port to a session (its first one when no id). */
export type KladlerBridge = { connect(id?: string): void };

/** The message the preload posts with the port, once main has sent it. */
export const PORT_MESSAGE = "kladler:session-port";

export const OPEN = 1;
const CLOSED = 3;

type Waiter = { id: string | undefined; deliver: (port: MessagePort | null) => void };

/** Sockets waiting for their port, matched by `sessionId` (with safe fallback for default/untagged replies). */
const waiting: Waiter[] = [];
let inflight = 0;
let listening = false;

function ensureListening(): void {
  if (listening) return;
  addEventListener("message", onPortMessage);
  listening = true;
}

function maybeStopListening(): void {
  if (!listening || waiting.length > 0 || inflight > 0) return;
  removeEventListener("message", onPortMessage);
  listening = false;
}

function removeWaiter(waiter: Waiter): void {
  const idx = waiting.indexOf(waiter);
  if (idx >= 0) waiting.splice(idx, 1);
  maybeStopListening();
}

function takeWaiter(sessionId: string | null): Waiter | undefined {
  if (sessionId === null) return waiting.shift();
  const exact = waiting.findIndex((w) => w.id === sessionId);
  if (exact >= 0) return waiting.splice(exact, 1)[0];
  // `dialSession()` without an id asks main for its default (`first`) session, whose id main resolves.
  const fallback = waiting.findIndex((w) => w.id === undefined);
  if (fallback >= 0) return waiting.splice(fallback, 1)[0];
  return undefined;
}

function onPortMessage(e: MessageEvent): void {
  const data = e.data as { type?: unknown; sessionId?: unknown; port?: unknown } | null;
  if (e.source !== window || e.origin !== location.origin || data?.type !== PORT_MESSAGE) return;
  if (inflight > 0) inflight--;
  const port = data.port instanceof MessagePort ? data.port : null;
  const sessionId = typeof data.sessionId === "string" ? data.sessionId : null;
  const waiter = takeWaiter(sessionId);
  if (waiter) waiter.deliver(port);
  else port?.close();
  maybeStopListening();
}

/**
 * A tab of the session over a port that Klådler's main process hands this window (plan 0d3), carrying the same JSON
 * text as the WebSocket. It opens when the port arrives, and closes when main refuses (null), when the session's end
 * goes, or when the caller closes it; the session then drops the tab. A port that comes after close is closed too.
 */
function portSocket(bridge: KladlerBridge, id: string | undefined): Socket {
  let port: MessagePort | null = null;
  let state = 0;
  const end = (): void => {
    if (state === CLOSED) return;
    state = CLOSED;
    removeWaiter(waiter);
    const openPort = port;
    port = null;
    if (openPort) {
      openPort.onmessage = null;
      openPort.removeEventListener("close", end);
      openPort.close();
    }
    s.onclose?.();
  };
  const s: Socket = {
    get readyState() {
      return state;
    },
    send: (text) => port?.postMessage(text),
    close: end,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const waiter: Waiter = {
    id,
    deliver: (p) => {
      if (state === CLOSED || !p) {
        p?.close();
        return end();
      }
      port = p;
      port.onmessage = (m) => s.onmessage?.(m);
      port.addEventListener("close", end);
      state = OPEN;
      s.onopen?.();
    },
  };
  waiting.push(waiter);
  ensureListening();
  // After the caller has set its handlers: the port may come back before this function returns.
  queueMicrotask(() => {
    if (state === CLOSED) return;
    inflight++;
    bridge.connect(id);
  });
  return s;
}

/** Session `id`'s socket (the first session's without one): the port Klådler's main process hands this window. */
export function dialSession(id?: string): Socket {
  const bridge = (window as { kladler?: KladlerBridge }).kladler;
  if (!bridge) throw new Error("vc's session view runs only in Klådler's window: window.kladler is missing.");
  return portSocket(bridge, id);
}
