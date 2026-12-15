/** The part of a WebSocket that Connection uses; the session's port in Klådler's window takes the same shape. */
export type Socket = {
  readonly readyState: number;
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};

/** What Klådler's preload gives the page: a way to ask main for a port to the session. */
export type KladlerBridge = { connect(): void };

/** The message the preload posts with the port, once main has sent it. */
export const PORT_MESSAGE = "kladler:session-port";

const OPEN = 1;
const CLOSED = 3;

function webSocket(): Socket {
  const ws = new WebSocket(`ws://${location.host}/ws`);
  const s: Socket = {
    get readyState() {
      return ws.readyState;
    },
    send: (text) => ws.send(text),
    close: () => ws.close(),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.onopen = () => s.onopen?.();
  ws.onmessage = (e) => s.onmessage?.(e);
  ws.onclose = () => s.onclose?.();
  ws.onerror = () => s.onerror?.();
  return s;
}

/** Sockets waiting for their port, oldest first: main answers asks in the order they come, one port or null each. */
const waiting: ((port: MessagePort | null) => void)[] = [];
let listening = false;

function onPortMessage(e: MessageEvent): void {
  const data = e.data as { type?: unknown; port?: unknown } | null;
  if (e.source !== window || e.origin !== location.origin || data?.type !== PORT_MESSAGE) return;
  const port = data.port instanceof MessagePort ? data.port : null;
  const take = waiting.shift();
  if (take) take(port);
  else port?.close();
}

/**
 * A tab of the session over a port that Klådler's main process hands this window (plan 0d3), carrying the same JSON
 * text as the WebSocket. It opens when the port arrives, and closes when main refuses (null), when the session's end
 * goes, or when the caller closes it; the session then drops the tab. A port that comes after close is closed too.
 */
function portSocket(bridge: KladlerBridge): Socket {
  let port: MessagePort | null = null;
  let state = 0;
  const end = (): void => {
    if (state === CLOSED) return;
    state = CLOSED;
    port?.close();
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
  waiting.push((p) => {
    if (state === CLOSED || !p) {
      p?.close();
      return end();
    }
    port = p;
    port.onmessage = (m) => s.onmessage?.(m);
    port.addEventListener("close", end);
    state = OPEN;
    s.onopen?.();
  });
  if (!listening) addEventListener("message", onPortMessage);
  listening = true;
  // After the caller has set its handlers: the port may come back before this function returns.
  queueMicrotask(() => bridge.connect());
  return s;
}

/** The session's socket: the port inside Klådler's window, else vc's WebSocket. */
export function dialSession(): Socket {
  const bridge = (window as { kladler?: KladlerBridge }).kladler;
  return bridge ? portSocket(bridge) : webSocket();
}
