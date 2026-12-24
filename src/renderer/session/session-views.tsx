import type { Card, ImageInput, UsageInfo } from "@moonvane/core/protocol";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { asksYou, cardsOf, type Waiting } from "../../shared/cards.js";
import type { Limits } from "../../shared/limits.js";
import { bridge } from "../bridge.js";
import type { ChatColumnProps, WatchWaits } from "../chat/ChatColumn.js";
import type { EmptyActions } from "../chat/EmptySession.js";
import type { Decisions } from "../coordinator/CoordinatorChat.js";
import { RuleDrafts } from "../coordinator/rule-drafts.js";
import type { FollowSource } from "../devops/FollowCard.js";
import type { LiveSurfaceEntry } from "../palette/items.js";
import type { ReviewAsk } from "../review/ReviewView.js";
import { ASKED_YOU, nameOf, rowStatus, type SessionStatus } from "../window/sessions.js";
import { NEEDS_YOU } from "../window/Window.js";
import { bashCommand, createSession, type SessionClient } from "./session-client.js";
import type { SessionSettings, SessionViewHandle, SettingMsg } from "./types.js";

type Session = SessionClient;

interface ViewBundle {
  mountSessionView: typeof import("./mount-session-view.js").mountSessionView;
  SessionChat: typeof import("./SessionChat.js").SessionChat;
  Starting: typeof import("../window/Starting.js").Starting;
  CoordinatorChat: typeof import("../coordinator/CoordinatorChat.js").CoordinatorChat;
  CoordinatorOverview: typeof import("../coordinator/Overview.js").CoordinatorOverview;
  Queued: typeof import("../coordinator/Queued.js").Queued;
}

export type First = { text: string; images: ImageInput[] };

/** Sends a session's first message, or runs it when it is a `!` line; `behind` another, it waits for that one's turn. */
function sendFirstTo(session: Session, { text, images }: First, behind: boolean): void {
  const command = images.length === 0 ? bashCommand(text) : null;
  if (command !== null) session.send({ type: "bash", command });
  else if (behind) session.sendChat(text, images, true);
  else session.send({ type: "send", text, ...(images.length > 0 ? { images } : {}) });
}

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
  /** The card that waits first, for its coordinator's overview; null for none. */
  card: Card | null;
  /** How many sessions a coordinator's proposal that waits would start, or null. */
  proposes: number | null;
  /** For the session menu: the model, effort and mode in effect; null until the session reports them. */
  settings: SessionSettings | null;
  /** Its view shows the starting state, so the plan strip over the view takes no clicks either. */
  starting: boolean;
  /** A review session's box on the stage, once it was shown: the window draws the review in it (RS2). */
  reviewIn: HTMLElement | null;
}

const same = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.info === b.info &&
  a.ring === b.ring &&
  a.status === b.status &&
  a.connected === b.connected &&
  a.unreachable === b.unreachable &&
  a.usage === b.usage &&
  a.approval === b.approval &&
  a.card === b.card &&
  a.proposes === b.proposes &&
  a.settings === b.settings &&
  a.starting === b.starting;

/** The session's next report of its settings, which it sends after every change, taken or not. */
function nextSettings(session: Session, timeoutMs: number): Promise<SessionSettings | null> {
  const before = session.getSnapshot().state.settings;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("The session didn't answer the change"));
    }, timeoutMs);
    const off = session.subscribe(() => {
      const now = session.getSnapshot().state.settings;
      if (now === before) return;
      clearTimeout(timer);
      off();
      resolve(now);
    });
  });
}

/** Whether the reported settings hold the change. */
function took(msg: SettingMsg, s: SessionSettings | null): boolean {
  if (!s) return false;
  if (msg.type === "set-model") return s.model === msg.model;
  if (msg.type === "set-effort") return s.effort === msg.effort;
  return s.mode === msg.mode;
}

interface View {
  session: Session;
  snap: SessionSnapshot;
  unsubscribe: () => void;
  /** Its view, from the first time it was shown until the session leaves the list. */
  mounted?: { el: HTMLElement; handle: SessionViewHandle; visible: boolean };
}

/** Where a session's view goes in a workspace laid out in panes (WS3): its pane's place, as shares of the stage. */
export interface ViewPlace {
  session: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const samePlace = (a: ViewPlace, b: ViewPlace | undefined): boolean =>
  b !== undefined && a.session === b.session && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Puts a view's element in its pane's place, or takes the place off a view that shows alone or not at all. */
function placeIn(el: HTMLElement, p: ViewPlace | undefined): void {
  for (const side of ["x", "y", "w", "h"] as const) {
    if (p) el.style.setProperty(`--pane-${side}`, String(p[side]));
    else el.style.removeProperty(`--pane-${side}`);
  }
}

/**
 * Every session's vc `Session` (plan 2b2), made the first time main lists the session and closed when it leaves the
 * list. A session's view mounts the first time it is shown and then stays, hidden behind the shown one (plan 3b4), so
 * switching keeps its screens and Live loaded; a hidden view takes no keys and raises no alerts. In a workspace laid
 * out in panes (WS3) every pane's view is drawn in its place, and only the shown one takes keys; the others are quiet.
 * Views never move to another element, since that would reload the screens in them.
 * A session is connected only while main reports its process running, so a restart dials again at once.
 * A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  private reviewers = new Set<(id: string, ask: ReviewAsk) => void>();
  private continuers = new Set<(past: string) => Promise<void>>();
  private handoffOpeners = new Set<(file: string) => void>();
  private handoffWriters = new Set<(id: string) => void>();
  private surfaceReopeners = new Set<(cwd: string, message: string) => Promise<void>>();
  private sessionOpeners = new Set<(id: string, reply: boolean) => void>();
  private rulesOpeners = new Set<(coordinator: string, draft: string) => void>();
  private landingOpeners = new Set<(id: string) => void>();
  private ownStoppers = new Set<(id: string, edit: boolean) => void>();
  /** Sessions a phase's end started on their own in this run (HO4b): their banners offer Stop and Edit. */
  private onItsOwn = new Set<string>();
  readonly ruleDrafts = new RuleDrafts();
  /** What coordinators' sessions are held to; null until main says. */
  limits: Limits | null = null;
  private snapshot: readonly SessionSnapshot[] = [];
  private stage: HTMLElement | null = null;
  private shown: string | null = null;
  private places: readonly ViewPlace[] = [];
  private bundle: ViewBundle | null = null;
  private loading = false;
  /** First messages for started sessions this list doesn't show running yet (`sendFirst`). */
  private firsts: (First & { id: string; sent: () => void; failed: (err: Error) => void })[] = [];
  /** Sessions that left the list. Main never reuses an id, so a first message for one of them can only fail. */
  private archived = new Set<string>();

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      this.unmount(view);
      view.unsubscribe();
      view.session.close();
      this.views.delete(id);
      this.archived.add(id);
    }
    for (const info of list) {
      const known = this.views.get(info.id);
      const view = known ?? this.make(info);
      const wasRunning = known?.snap.info.state === "running";
      // A queued session gets its folder as it starts, and its view is drawn for one folder.
      if (view.snap.info.cwd !== info.cwd) this.unmount(view);
      if (info.state !== "running") view.session.close();
      else if (!wasRunning) {
        view.session.close();
        view.session.open();
      }
      view.snap = this.snapOf(view, info);
    }
    this.sendFirsts();
    this.place();
    this.emit();
  }

  /** Follows the limits main holds coordinators' sessions to. */
  setLimits(limits: Limits): void {
    this.limits = limits;
    this.emit();
  }

  /** Where the views go: the window's main area. A window drawn anew has another one, and the open views move there. */
  attach(host: HTMLElement): void {
    this.stage = host;
    for (const { mounted } of this.views.values())
      if (mounted && mounted.el.parentElement !== host) host.append(mounted.el);
    this.place();
  }

  /** Shows session `id`, or none; with `places`, every pane's session in its place beside it. */
  show(id: string | null, places: readonly ViewPlace[] = []): void {
    const same =
      id === this.shown && places.length === this.places.length && places.every((p, i) => samePlace(p, this.places[i]));
    // The window calls this on every render, and each place() renders the views it shows again.
    if (same) return;
    this.shown = id;
    this.places = places;
    this.place();
  }

  /**
   * Calls `fn` with a session's id when it asks for its Review tab: on this turn (an approval card's Review this turn),
   * on Not committed (an empty session's uncommitted files), or at a file (a mockup's Review changes).
   */
  onReview(fn: (id: string, ask: ReviewAsk) => void): () => void {
    this.reviewers.add(fn);
    return () => this.reviewers.delete(fn);
  }

  /** Calls `fn` with a past session's Claude Code id when an empty session's Continue asks to go on with it. */
  onContinue(fn: (past: string) => Promise<void>): () => void {
    this.continuers.add(fn);
    return () => this.continuers.delete(fn);
  }

  /** Calls `fn` with a handoff's file when a session's banner asks to open the handoff it started from (HO1d). */
  onOpenHandoff(fn: (file: string) => void): () => void {
    this.handoffOpeners.add(fn);
    return () => this.handoffOpeners.delete(fn);
  }

  /** Calls `fn` with a session's id when its Phase done card asks to write the handoff (HO2c). */
  onWriteHandoff(fn: (id: string) => void): () => void {
    this.handoffWriters.add(fn);
    return () => this.handoffWriters.delete(fn);
  }

  /** Calls `fn` with a session's folder and the message that has a new session there show the surface on its stage. */
  onReopenSurface(fn: (cwd: string, message: string) => Promise<void>): () => void {
    this.surfaceReopeners.add(fn);
    return () => this.surfaceReopeners.delete(fn);
  }

  /**
   * Calls `fn` with the id of a session, or `NEEDS_YOU`, that is to be shown: it was picked in a coordinator's view.
   * With `reply` you are to write to it next.
   */
  onOpenSession(fn: (id: string, reply: boolean) => void): () => void {
    this.sessionOpeners.add(fn);
    return () => this.sessionOpeners.delete(fn);
  }

  /** Calls `fn` with a coordinator's id and the key of one of its `ruleDrafts` when its Rules are to open at that. */
  onOpenRules(fn: (coordinator: string, draft: string) => void): () => void {
    this.rulesOpeners.add(fn);
    return () => this.rulesOpeners.delete(fn);
  }

  /** Calls `fn` with a coordinator's id when Open Landing under its turn is pressed. */
  onOpenLanding(fn: (id: string) => void): () => void {
    this.landingOpeners.add(fn);
    return () => this.landingOpeners.delete(fn);
  }

  /** Marks session `id` as started on its own at a phase's end, before its view mounts. */
  startedOnItsOwn(id: string): void {
    this.onItsOwn.add(id);
  }

  /** Session `id` runs a phase you gave it: its banner's Stop would end more than the phase that started on its own. */
  goesOn(id: string): void {
    this.onItsOwn.delete(id);
  }

  /** Calls `fn` with a session's id when its banner asks to Stop (or, with `edit`, to Edit) a phase it started on its own. */
  onStopOwn(fn: (id: string, edit: boolean) => void): () => void {
    this.ownStoppers.add(fn);
    return () => this.ownStoppers.delete(fn);
  }

  /** Session `id`'s conversation, for the review drawn in its place (RS3). */
  client(id: string): SessionClient {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    return view.session;
  }

  /** Sends `text` to session `id` as the message box does: while a turn runs, it waits in the box's queue. */
  sendChat(id: string, text: string): void {
    this.running(id).session.sendChat(text);
  }

  /** Sends `text` to session `id` as the user's message (a review's verdict and comments). */
  send(id: string, text: string): void {
    this.running(id).session.send({ type: "send", text });
  }

  private running(id: string): View {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    // A stopped session has no connection to queue on, so the message would vanish.
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    return view;
  }

  /**
   * Sends session `id`, which main has just started, its first message. Main's answer to the start can reach the
   * window before the list that shows the session running, so the message waits for that list; it fails if the list
   * shows the session stopped or archived first.
   */
  sendFirst(id: string, text: string, images: ImageInput[] = []): Promise<void> {
    return new Promise((sent, failed) => {
      this.firsts.push({ id, text, images, sent, failed });
      this.sendFirsts();
    });
  }

  /** Sends `text` to session `id` as `sendChat` does, or as its first message once it runs when it is starting. */
  async sendWhenRunning(id: string, text: string): Promise<void> {
    if (this.views.get(id)?.snap.info.state === "running") this.sendChat(id, text);
    else await this.sendFirst(id, text);
  }

  /** Starts session `id` again, which stopped, and sends it `first` once it runs. Rejects with why it couldn't. */
  async startAgain(id: string, first?: First): Promise<void> {
    await bridge().restart(id);
    if (first) await this.sendFirst(id, first.text, first.images);
  }

  private sendFirsts(): void {
    // The session says its turn runs only later, so a second message is told to wait for it.
    const begun = new Set<string>();
    this.firsts = this.firsts.filter((first) => {
      const view = this.views.get(first.id);
      if (this.archived.has(first.id)) first.failed(new Error("The session was archived"));
      else if (view?.snap.info.state === "stopped") first.failed(new Error("The session isn't running"));
      else if (view?.snap.info.state === "running") {
        // One that ran already, as a repository's coordinator, may be in the middle of an answer.
        const busy = view.session.getSnapshot().state.busy;
        sendFirstTo(view.session, first, busy || begun.has(first.id));
        begun.add(first.id);
        first.sent();
      } else return true;
      return false;
    });
  }

  /**
   * What session `id` takes along to a terminal: the Claude Code session it runs, null until its first message gives it
   * one, and the ids of the messages that still wait here for Claude's turn to end, which no other program knows of.
   */
  toTakeAlong(id: string): { conversation: string | null; queued: string[] } {
    const snap = this.views.get(id)?.session.getSnapshot();
    return { conversation: snap?.state.context?.sessionId ?? null, queued: snap?.queue.map((q) => q.id) ?? [] };
  }

  /** Changes session `id`'s model, effort or mode; the session reports what it took, so a refusal snaps back. */
  configure(id: string, msg: SettingMsg): void {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    view.session.send(msg);
  }

  /**
   * Makes several changes one after another, each once the session has reported the one before it in effect, and
   * stops at the first the session didn't take: vc runs changes side by side, so a refused model could otherwise
   * leave the effort and mode changed without it.
   */
  async configureInTurn(id: string, msgs: readonly SettingMsg[], timeoutMs = 10_000): Promise<void> {
    for (const msg of msgs) {
      const view = this.views.get(id);
      if (!view) throw new Error(`No session ${id}`);
      const reported = nextSettings(view.session, timeoutMs);
      this.configure(id, msg);
      const settings = await reported;
      if (!took(msg, settings)) throw new Error(`The session kept its ${msg.type.slice(4)}`);
    }
  }

  private loadBundle(): void {
    if (this.bundle || this.loading) return;
    this.loading = true;
    void Promise.all([
      import("./mount-session-view.js"),
      import("./SessionChat.js"),
      import("../window/Starting.js"),
      import("../coordinator/CoordinatorChat.js"),
      import("../coordinator/Overview.js"),
      import("../coordinator/Queued.js"),
    ]).then(
      ([
        { mountSessionView },
        { SessionChat },
        { Starting },
        { CoordinatorChat },
        { CoordinatorOverview },
        { Queued },
      ]) => {
        this.bundle = { mountSessionView, SessionChat, Starting, CoordinatorChat, CoordinatorOverview, Queued };
        this.loading = false;
        this.place();
      },
      (err: unknown) => {
        this.loading = false;
        throw err;
      },
    );
  }

  /**
   * Draws the shown view, and in a workspace laid out in panes every pane's view at its place (CSS sets the boxes from
   * `--pane-*`); a view mounts once its stage is in the page, so its divider measures the space it has.
   */
  private place(): void {
    const host = this.stage;
    if (!host) return;
    const view = this.shown === null ? undefined : this.views.get(this.shown);
    const at = new Map(this.places.map((p) => [p.session, p]));
    host.toggleAttribute("data-split", at.size > 0);
    const drawn = new Set([...at.keys(), ...(view ? [view.snap.info.id] : [])]);
    for (const id of drawn) {
      const v = this.views.get(id);
      if (v && !v.mounted) this.mountIn(v, host);
    }
    for (const [id, v] of this.views) {
      if (!v.mounted) continue;
      const { el, handle, visible } = v.mounted;
      el.hidden = !drawn.has(id);
      el.toggleAttribute("data-quiet", drawn.has(id) && v !== view);
      placeIn(el, at.get(id));
      const nextVisible = v === view;
      if (visible !== nextVisible) {
        v.mounted.visible = nextVisible;
        handle.show(nextVisible);
      }
    }
  }

  private unmount(view: View): void {
    view.mounted?.handle.unmount();
    view.mounted?.el.remove();
    delete view.mounted;
  }

  private mountIn(view: View, host: HTMLElement): void {
    if (view.snap.info.pull) this.mountReview(view, host);
    else if (this.bundle) this.mount(view, host, this.bundle);
    else this.loadBundle();
  }

  /** A review session's view is the review, which the window draws, since it follows the inbox. */
  private mountReview(view: View, host: HTMLElement): void {
    const el = this.box(view, host);
    view.mounted = { el, visible: true, handle: { show: () => undefined, unmount: () => undefined } };
    view.snap = { ...view.snap, reviewIn: el };
    this.emit();
  }

  private box(view: View, host: HTMLElement): HTMLElement {
    const el = document.createElement("div");
    el.className = "kd-window-stage";
    // Which session a click landed in, so a click in a quiet pane can show it.
    el.dataset.session = view.snap.info.id;
    host.append(el);
    return el;
  }

  private mount(view: View, host: HTMLElement, bundle: ViewBundle): void {
    const { mountSessionView, SessionChat, Starting, CoordinatorChat, CoordinatorOverview, Queued } = bundle;
    const el = this.box(view, host);
    const id = view.snap.info.id;
    // One function for the view's life, so the card subscribes once, not on every render of the chat.
    const watchPhases = (fn: (done: PhaseDone | null) => void) => bridge().plan.onPhaseDone(id, fn);
    const watchWaits: WatchWaits = (fn) =>
      bridge().needsYou.onQueue((waiting, sending) => {
        const own = (cards: readonly Waiting[]) => cards.filter((w) => w.sessionId === id);
        fn(
          new Map(own(cardsOf(waiting)).map((w) => [w.card.id, w.since])),
          new Set(own(sending).map((w) => w.card.id)),
        );
      });
    const watchQueue = (fn: (waiting: readonly Waiting[]) => void) =>
      bridge().needsYou.onQueue((waiting) => fn(cardsOf(waiting)));
    const decided: Decisions = {
      watch: (fn, onError) => bridge().decided(fn, onError),
      takeBack: (decision) => bridge().takeBack(decision),
    };
    const follow: FollowSource = {
      watch: (fn) => bridge().follows.onChange((offers) => fn(offers.find((o) => o.sessions.includes(id)) ?? null)),
      link: (item, pull) => bridge().items.link(item, pull),
      move: (item, move) => bridge().items.move(item, move),
      answer: (answer) => bridge().follows.answer(answer),
    };
    const review = (ask: ReviewAsk) => {
      for (const fn of this.reviewers) fn(id, ask);
    };
    const show = (what: string, reply = false) => {
      for (const fn of this.sessionOpeners) fn(what, reply);
    };
    const empty: EmptyActions = {
      cwd: view.snap.info.cwd,
      read: () => bridge().folderOf(id),
      onReview: () => review("uncommitted"),
      onContinue: async (past) => {
        await Promise.all([...this.continuers].map((fn) => fn(past)));
      },
    };
    view.mounted = {
      el,
      visible: true,
      handle: mountSessionView(
        el,
        view.session,
        // The link as it is now: a session keeps the handoff it started from for its whole life.
        (slot) => {
          const props: ChatColumnProps = {
            ...slot,
            onReview: () => review("turn"),
            onReviewPlan: () => review("branch"),
            empty,
            placeholder: view.snap.info.coordinator && "Write to the coordinator",
            handoff: view.snap.info.handoff,
            onOpenHandoff: () => {
              const file = view.snap.info.handoff?.file;
              if (file) for (const fn of this.handoffOpeners) fn(file);
            },
            watchPhases,
            watchWaits,
            follow,
            onItsOwn: this.onItsOwn.has(id),
            onStop: (edit) => {
              for (const fn of this.ownStoppers) fn(id, edit);
            },
            onWriteHandoff: () => {
              for (const fn of this.handoffWriters) fn(id);
            },
            askPhase: (question) => {
              const from = view.snap.info.handoff?.from;
              return from
                ? bridge().handoff.ask(from, question)
                : Promise.reject(new Error("This session has no handoff"));
            },
          };
          return view.snap.info.coordinator ? (
            <CoordinatorChat
              {...props}
              views={this}
              id={id}
              watchQueue={watchQueue}
              decided={decided}
              onOpen={show}
              onNeedsYou={() => show(NEEDS_YOU)}
              onReply={(session) => show(session, true)}
              onRaise={() => bridge().raiseForToday()}
              drafts={this.ruleDrafts}
              onDraft={(draft) => {
                for (const fn of this.rulesOpeners) fn(id, draft);
              }}
              onLanding={() => {
                for (const fn of this.landingOpeners) fn(id);
              }}
            />
          ) : (
            <SessionChat {...props} views={this} id={id} />
          );
        },
        // The name as it is now: a task Claude Code names later changes it.
        (props) => (
          <Queued views={this} id={id} retry={() => bridge().restart(id)}>
            <Starting {...props} name={nameOf(view.snap.info)} retry={() => bridge().restart(id)} />
          </Queued>
        ),
        (path) => review(path === undefined ? "turn" : { path }),
        view.snap.info.cwd,
        async (message) => {
          await Promise.all([...this.surfaceReopeners].map((fn) => fn(view.snap.info.cwd, message)));
        },
        view.snap.info.coordinator &&
          ((tools) => <CoordinatorOverview views={this} id={id} tools={tools} onOpen={show} />),
      ),
    };
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): readonly SessionSnapshot[] => this.snapshot;

  /** Currently open DSL surfaces across all live sessions, waiting surfaces first. */
  openSurfaces(): LiveSurfaceEntry[] {
    const out: LiveSurfaceEntry[] = [];
    for (const [sessionId, view] of this.views) {
      for (const item of view.session.surfaces.getSnapshot().open) {
        out.push({
          sessionId,
          surfaceId: item.id,
          title: item.summary.title || item.id,
          slot: item.summary.slot,
          wait: item.summary.wait,
          confidence: item.summary.confidence,
        });
      }
    }
    return out.sort((a, b) => Number(b.wait) - Number(a.wait));
  }

  /** Selects `surfaceId` inside `sessionId`'s surface store so its stage focuses that tab. */
  selectSurface(sessionId: string, surfaceId: string): void {
    this.views.get(sessionId)?.session.surfaces.select(surfaceId);
  }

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
        card: null,
        proposes: null,
        settings: null,
        starting: true,
        reviewIn: null,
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
    const { ring, status } = rowStatus(info, state);
    const changed = status === view.snap.status ? view.snap.since : Date.now();
    // Idle since its last turn, which main keeps across launches, not since the window opened.
    const before = (status === "Idle" && info.activeAt) || changed;
    // Also after a relaunch, and for one question right after another.
    const since = status === ASKED_YOU && asksYou(info) ? info.asked.at : before;
    const approval = state.cards.find((c) => c.kind === "approval");
    const proposal = state.cards.find((c) => c.kind === "proposal");
    return {
      info,
      connected: state.connected,
      unreachable: state.unreachable,
      ring,
      status,
      since,
      usage: state.usage,
      approval: approval?.kind === "approval" ? approval.tool : null,
      card: state.cards[0] ?? null,
      proposes: proposal?.kind === "proposal" ? proposal.sessions.length : null,
      settings: state.settings,
      // As the view decides when to show its starting state.
      starting: !state.started && state.cards.length === 0 && !state.stopped,
      reviewIn: view.snap.reviewIn,
    };
  }

  private emit(): void {
    this.snapshot = [...this.views.values()].map((v) => v.snap);
    for (const fn of this.listeners) fn();
  }
}
