import type { ClientMsg, ServerMsg } from "../../shared/protocol";
import { LazySurfaces } from "../surfaces/lazy";
import type { SurfaceStore } from "../surfaces/surface-store";
import { ChatConnection } from "./chat-connection";
import { Connection, type Dropped } from "./connection";
import { dialSession, type Socket } from "./socket";
import { type Action, initialState, reduce, type State } from "./state";

/** What the session view renders from; a new object on every change, for useSyncExternalStore. */
export type SessionSnapshot = {
  state: State;
  /** useChat's connection for the current thread: a new one after a session switch, so the old chat can't swallow the new snapshot. */
  chat: ChatConnection;
  /** A2UI surfaces (experimental): one processor for the tab, loaded with the first surface. */
  surfaceStore: SurfaceStore | null;
};

function droppedNotice(d: Dropped): string {
  const n = d.count === 1 ? "A message" : `${d.count} messages`;
  return d.reason === "session-changed"
    ? `${n} typed while offline ${d.count === 1 ? "was" : "were"} not sent: the session changed in another tab.`
    : `${n} could not be queued while offline. Wait for the connection, then send again.`;
}

/** Hands `text` to the browser as a file download. */
function downloadFile(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * One window's session (plan 0d4c1): its connection, the reduced state and the chat stream, outside React so that
 * Klådler's renderer owns it and vc's view only renders it. vc's own page makes one for itself.
 */
export class Session {
  private snap: SessionSnapshot;
  private threadId = "";
  private listeners = new Set<() => void>();
  private conn: Connection | null = null;
  private lazySurfaces: LazySurfaces | null = null;

  constructor(private dial: () => Socket = dialSession) {
    this.snap = { state: initialState, chat: this.newChat(), surfaceStore: null };
  }

  /** Connects; after close() a new connection, so React's StrictMode remount works. */
  open(): void {
    const conn = new Connection(
      (m) => this.onMessage(m),
      (connected, failures) => this.dispatch({ type: "connected", connected, failures }),
      (d) => this.dispatch({ type: "error", message: droppedNotice(d) }),
      Math.random,
      this.dial,
    );
    this.conn = conn;
    conn.open();
  }

  close(): void {
    this.conn?.close();
    this.conn = null;
  }

  send = (m: ClientMsg): void => this.conn?.send(m);

  dispatch = (a: Action): void => this.set({ state: reduce(this.snap.state, a) });

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): SessionSnapshot => this.snap;

  private set(change: Partial<SessionSnapshot>): void {
    this.snap = { ...this.snap, ...change };
    for (const fn of this.listeners) fn();
  }

  private newChat(): ChatConnection {
    return new ChatConnection((m) => this.send(m));
  }

  private surfaces(): LazySurfaces {
    return (this.lazySurfaces ??= new LazySurfaces((action) => this.send({ type: "surface-action", action }), (surfaceStore) => this.set({ surfaceStore })));
  }

  private onMessage(m: ServerMsg): void {
    if (m.type === "hello" && m.threadId !== this.threadId) {
      this.threadId = m.threadId;
      this.set({ chat: this.newChat() });
    }
    if (m.type === "session-export" && m.html && m.name) downloadFile(m.name, m.html, "text/html");
    if (m.type === "session-export" && m.error) this.dispatch({ type: "error", message: `Export failed: ${m.error}` });
    // The A2UI state lives in the store (mutable models); the reducer keeps only the surface cards.
    this.surfaces().handle(m);
    this.dispatch(m.type === "session-export" ? { ...m, html: undefined } : m);
    // useChat applies the transcript and the live chunks; a hello is a fresh snapshot of the transcript.
    if (m.type === "hello") this.snap.chat.push({ type: "MESSAGES_SNAPSHOT", messages: m.messages, timestamp: Date.now() });
    else if (m.type === "agui") this.snap.chat.push(m.chunk);
  }
}
