import { createSession, mountSessionView, type Session } from "visual-companion/session-view";
import type { SessionInfo } from "../sessions.js";
import { ChatColumn } from "./chat/ChatColumn.js";
import { rowStatus, type SessionStatus } from "./window/sessions.js";

/** What the sidebar shows of one session, and since when its status reads as it does. */
export interface SessionSnapshot extends SessionStatus {
  info: SessionInfo;
  connected: boolean;
  /** Several reconnects in a row failed: its process is likely gone. */
  unreachable: boolean;
  since: number;
}

const same = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.info === b.info &&
  a.ring === b.ring &&
  a.status === b.status &&
  a.connected === b.connected &&
  a.unreachable === b.unreachable;

interface View {
  session: Session;
  snap: SessionSnapshot;
  unsubscribe: () => void;
}

/**
 * Every session's vc `Session` (plan 2b2), made the first time main lists the session and closed when it leaves the
 * list. Only the shown session's view is mounted: vc's hotkeys, title updates and notifications act on the whole
 * page. A session is connected only while main reports its process running, so a restart dials again at once.
 * A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  private snapshot: readonly SessionSnapshot[] = [];
  private stage: HTMLElement | null = null;
  private shown: string | null = null;
  private mounted: { id: string; unmount: () => void } | null = null;

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      view.unsubscribe();
      view.session.close();
      this.views.delete(id);
    }
    for (const info of list) {
      const known = this.views.get(info.id);
      const view = known ?? this.make(info);
      const wasRunning = known?.snap.info.state === "running";
      if (info.state !== "running") view.session.close();
      else if (!wasRunning) {
        view.session.close();
        view.session.open();
      }
      view.snap = this.snapOf(view, info);
    }
    this.place();
    this.emit();
  }

  /** Where the shown view goes: the window's main area. */
  attach(host: HTMLElement): void {
    const stage = document.createElement("div");
    stage.className = "kd-window-stage";
    host.append(stage);
    this.stage = stage;
    this.place();
  }

  /** Shows session `id`, or none. */
  show(id: string | null): void {
    this.shown = id;
    this.place();
  }

  /** Sends `text` to session `id` as the user's message (a review's verdict and comments). */
  send(id: string, text: string): void {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    // A stopped session has no connection to queue on, so the message would vanish.
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    view.session.send({ type: "send", text });
  }

  /** The view mounts once its stage is in the page, so its divider measures the space it has. */
  private place(): void {
    const stage = this.stage;
    if (!stage) return;
    const view = this.shown === null ? undefined : this.views.get(this.shown);
    if (this.mounted && this.mounted.id === this.shown && view) return;
    this.mounted?.unmount();
    this.mounted = null;
    if (!(view && this.shown)) return;
    const unmount = mountSessionView(stage, view.session, (props) => <ChatColumn {...props} />);
    this.mounted = { id: this.shown, unmount };
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): readonly SessionSnapshot[] => this.snapshot;

  private make(info: SessionInfo): View {
    const session = createSession(info.id);
    const view: View = {
      session,
      snap: { info, connected: false, unreachable: false, since: Date.now(), ring: "idle", status: "" },
      unsubscribe: () => undefined,
    };
    this.views.set(info.id, view);
    // vc's state changes with every streamed chunk; the sidebar redraws only when what it shows changes.
    view.unsubscribe = session.subscribe(() => {
      const snap = this.snapOf(view, view.snap.info);
      if (same(snap, view.snap)) return;
      view.snap = snap;
      this.emit();
    });
    return view;
  }

  private snapOf(view: View, info: SessionInfo): SessionSnapshot {
    const state = view.session.getSnapshot().state;
    const { ring, status } = rowStatus(info.state, state);
    const since = status === view.snap.status ? view.snap.since : Date.now();
    return { info, connected: state.connected, unreachable: state.unreachable, ring, status, since };
  }

  private emit(): void {
    this.snapshot = [...this.views.values()].map((v) => v.snap);
    for (const fn of this.listeners) fn();
  }
}
