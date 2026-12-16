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
  /** The element vc's view renders into; mounted the first time it is shown. */
  stage: HTMLElement;
  mounted: boolean;
  snap: SessionSnapshot;
  unsubscribe: () => void;
}

/**
 * Every session's vc `Session` and view (plan 2b2), made the first time main lists the session and closed when it
 * leaves the list. Each view stays mounted in the window, hidden when another session is shown, so its screens and
 * chat keep their state. A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  private snapshot: readonly SessionSnapshot[] = [];
  private host: HTMLElement | null = null;
  private shown: string | null = null;

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      view.unsubscribe();
      view.session.close();
      view.stage.remove();
      this.views.delete(id);
    }
    for (const info of list) {
      const view = this.views.get(info.id) ?? this.make(info);
      view.snap = this.snapOf(view, info);
    }
    this.place();
    this.emit();
  }

  /** Where the views go: the window's main area. */
  attach(host: HTMLElement): void {
    this.host = host;
    this.place();
  }

  /** Shows session `id`, or none. */
  show(id: string | null): void {
    this.shown = id;
    this.place();
  }

  /** A view mounts the first time it is shown in the page, so its divider measures the space it has. */
  private place(): void {
    const host = this.host;
    if (!host) return;
    for (const [id, view] of this.views) {
      if (view.stage.parentElement !== host) host.append(view.stage);
      view.stage.hidden = id !== this.shown;
      if (id !== this.shown || view.mounted) continue;
      view.mounted = true;
      mountSessionView(view.stage, view.session, (props) => <ChatColumn {...props} />);
    }
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): readonly SessionSnapshot[] => this.snapshot;

  private make(info: SessionInfo): View {
    const session = createSession(info.id);
    const stage = document.createElement("div");
    stage.className = "kd-window-stage";
    const view: View = {
      session,
      stage,
      mounted: false,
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
    session.open();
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
