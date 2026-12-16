import type { UsageInfo } from "@kladler/core/protocol";
import { createSession, mountSessionView, type Session, type SessionViewHandle } from "visual-companion/session-view";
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
  /** For the footer's usage meters. */
  usage: UsageInfo;
  /** The tool of the session's first approval card waiting for an answer, or null. */
  approval: string | null;
}

const same = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.info === b.info &&
  a.ring === b.ring &&
  a.status === b.status &&
  a.connected === b.connected &&
  a.unreachable === b.unreachable &&
  a.usage === b.usage &&
  a.approval === b.approval;

interface View {
  session: Session;
  snap: SessionSnapshot;
  unsubscribe: () => void;
  /** Its view, from the first time it was shown until the session leaves the list. */
  mounted?: { el: HTMLElement; handle: SessionViewHandle };
}

/**
 * Every session's vc `Session` (plan 2b2), made the first time main lists the session and closed when it leaves the
 * list. A session's view mounts the first time it is shown and then stays, hidden behind the shown one (plan 3b4), so
 * switching keeps its screens and Live loaded; a hidden view takes no keys and raises no alerts.
 * A session is connected only while main reports its process running, so a restart dials again at once.
 * A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  private reviewers = new Set<(id: string) => void>();
  private snapshot: readonly SessionSnapshot[] = [];
  private stage: HTMLElement | null = null;
  private shown: string | null = null;

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      view.mounted?.handle.unmount();
      view.mounted?.el.remove();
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

  /** Where the views go: the window's main area. */
  attach(host: HTMLElement): void {
    this.stage = host;
    this.place();
  }

  /** Shows session `id`, or none. */
  show(id: string | null): void {
    this.shown = id;
    this.place();
  }

  /** Calls `fn` with a session's id when its chat asks for its Review tab (an approval card's Review this turn). */
  onReview(fn: (id: string) => void): () => void {
    this.reviewers.add(fn);
    return () => this.reviewers.delete(fn);
  }

  /** Sends `text` to session `id` as the user's message (a review's verdict and comments). */
  send(id: string, text: string): void {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    // A stopped session has no connection to queue on, so the message would vanish.
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    view.session.send({ type: "send", text });
  }

  /** A view mounts once its stage is in the page, so its divider measures the space it has. */
  private place(): void {
    const host = this.stage;
    if (!host) return;
    const view = this.shown === null ? undefined : this.views.get(this.shown);
    if (view && !view.mounted) {
      const el = document.createElement("div");
      el.className = "kd-window-stage";
      host.append(el);
      const id = view.snap.info.id;
      const review = () => {
        for (const fn of this.reviewers) fn(id);
      };
      view.mounted = {
        el,
        handle: mountSessionView(el, view.session, (props) => <ChatColumn {...props} onReview={review} />),
      };
    }
    for (const v of this.views.values()) {
      if (!v.mounted) continue;
      v.mounted.el.hidden = v !== view;
      v.mounted.handle.show(v === view);
    }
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
      snap: {
        info,
        connected: false,
        unreachable: false,
        since: Date.now(),
        ring: "idle",
        status: "",
        usage: session.getSnapshot().state.usage,
        approval: null,
      },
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
    const approval = state.cards.find((c) => c.kind === "approval");
    return {
      info,
      connected: state.connected,
      unreachable: state.unreachable,
      ring,
      status,
      since,
      usage: state.usage,
      approval: approval?.kind === "approval" ? approval.tool : null,
    };
  }

  private emit(): void {
    this.snapshot = [...this.views.values()].map((v) => v.snap);
    for (const fn of this.listeners) fn();
  }
}
