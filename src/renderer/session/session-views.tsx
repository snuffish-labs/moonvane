import type { Card, ImageInput, Noted, ProviderCapabilities, UsageInfo } from "@moonvane/core/protocol";
import { printSurface } from "@moonvane/dsl";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { asksYou } from "../../shared/cards.js";
import type { UnsentMessage } from "../../shared/ipc.js";
import type { Limits } from "../../shared/limits.js";
import { commandsIn, startedFirst } from "../../shared/still-runs.js";
import { bridge } from "../bridge.js";
import { agentsAtWork } from "../chat/agents.js";
import { RuleDrafts } from "../coordinator/rule-drafts.js";
import { errorText } from "../error-text.js";
import type { LiveSurfaceEntry } from "../palette/items.js";
import { ASKED_YOU, folderName, rowStatus, type SessionStatus } from "../window/sessions.js";
import {
  asksTrust,
  bashCommand,
  createSession,
  isStarting,
  type SessionClient,
  type SessionClientSnapshot,
  startCovers,
} from "./session-client.js";
import type { McpAsk, McpState, SessionSettings, SettingMsg } from "./types.js";

type Session = SessionClient;

export type First = { text: string; images: ImageInput[] };

const isCommand = ({ text, images }: First) => images.length === 0 && bashCommand(text) !== null;

/** Sends a session's first message, or runs it when it is a `!` line; `behind` another, it waits for that one's turn. */
function sendFirstTo(session: Session, { text, images }: First, behind: boolean): void {
  const command = images.length === 0 ? bashCommand(text) : null;
  if (command !== null) session.send({ type: "bash", command });
  else session.sendChat(text, images, behind);
}

/** An open surface in a live session with its serialized DSL, for starting a template from it. */
export type LiveSurfaceSource = {
  sessionId: string;
  sessionTitle: string;
  cwd: string;
  surfaceId: string;
  title: string;
  dsl: string;
  openedAt: number;
};

/** What a session at work does once you archive it, or go on with it in a terminal, which archives it here too. */
export type Archiving = { when: "asks" | "later"; to: "archive" | "terminal" | "home" };

/** What the sidebar shows of one session, and since when its status reads as it does. */
export interface SessionSnapshot extends SessionStatus {
  info: SessionInfo;
  connected: boolean;
  /** Several reconnects in a row failed: its process is likely gone. */
  unreachable: boolean;
  since: number;
  /** Something you wrote in it hasn't gone to Claude: in its message box, or waiting for its turn. */
  written?: boolean;
  /** How far its checklist is while Claude works on it, "4 of 8". */
  steps?: string | undefined;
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
  /** Whether it loaded its folder's own Claude Code settings beside the user's; null until it says. */
  projectSettings: boolean | null;
  mcp: McpState;
  /** Capability flags reported by the session's provider backend; absent defaults to Claude's capabilities. */
  capabilities?: ProviderCapabilities | undefined;
  /** Claude Code still starts, or didn't, so there is nothing to hand off yet. */
  starting: boolean;
  /** Its start stands over the view, so the plan strip over that takes no clicks either. */
  covered: boolean;
}

/**
 * How far the newest checklist is, "4 of 8", while an item on it is under way. A turn's end leaves none under way, so a list
 * from an earlier turn says nothing of what Claude does now.
 */
function stepsOf(noted: readonly Noted[]): string | undefined {
  const items = noted.findLast((n) => n.items)?.items;
  if (!items?.some((i) => i.status === "doing")) return undefined;
  return `${items.filter((i) => i.status === "done").length} of ${items.length}`;
}

/** Whether something you wrote waits here: in the message box, for its turn, or to come back as a draft. */
const hasWritten = ({ writes, queue, unsent, taken }: SessionClientSnapshot): boolean =>
  writes || queue.length > 0 || unsent.length > 0 || taken !== null;

const same = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.info === b.info &&
  a.ring === b.ring &&
  a.status === b.status &&
  a.steps === b.steps &&
  a.written === b.written &&
  a.connected === b.connected &&
  a.unreachable === b.unreachable &&
  a.usage === b.usage &&
  a.approval === b.approval &&
  a.card === b.card &&
  a.proposes === b.proposes &&
  a.settings === b.settings &&
  a.projectSettings === b.projectSettings &&
  a.mcp === b.mcp &&
  a.capabilities === b.capabilities &&
  a.starting === b.starting &&
  a.covered === b.covered;

/** Whether a session can be reached: its process runs, and so does the line to it when that is on your own server. */
const runs = (info: SessionInfo | undefined) => info?.state === "running" && info.server?.lostAt === undefined;

const isSame = (a: SessionInfo, b: SessionInfo) => JSON.stringify(a) === JSON.stringify(b);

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
}

/**
 * What every session's connection says, and the way to say something back. A session's client is made the first time main
 * lists the session, and closed when it leaves the list; it is connected only while main reports its process running, so
 * a restart dials again at once.
 * A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  /** Sessions a phase's end started on their own in this run (HO4b): their banners offer Stop and Edit. */
  private onItsOwn = new Set<string>();
  readonly ruleDrafts = new RuleDrafts();
  /** The sessions at work that you archive: its chat asks you first, or it goes later, once its turn ends (CT15). */
  private archiving = new Map<string, Archiving>();
  /** What coordinators' sessions are held to; null until main says. */
  limits: Limits | null = null;
  private snapshot: readonly SessionSnapshot[] = [];
  /** First messages for started sessions this list doesn't show running yet (`sendFirst`). */
  private firsts: (First & { id: string; sent: () => void; failed: (err: Error) => void })[] = [];
  /** Sessions that left the list. Main never reuses an id, so a first message for one of them can only fail. */
  private archived = new Set<string>();

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      // Remove before closing the client so listeners fired by close() see the session as gone, not idle.
      this.views.delete(id);
      this.archived.add(id);
      view.unsubscribe();
      view.session.close();
    }
    for (const listed of list) {
      const known = this.views.get(listed.id);
      // Main sends each list as a copy, and a chat is drawn again for another `info`, not for what another session did.
      const info = known && isSame(known.snap.info, listed) ? known.snap.info : listed;
      const view = known ?? this.make(info);
      const wasRunning = runs(known?.snap.info);
      if (!runs(info)) view.session.close();
      else if (!wasRunning) {
        view.session.close();
        view.session.open();
      }
      view.session.cutOff(info.cut, info.cutBeside);
      view.snap = this.snapOf(view, info);
      if (info.folderGone && !known?.snap.info.folderGone) void this.readPast(view, info.id);
    }
    this.sendFirsts();
    this.emit();
  }

  /** Has a session that can't start show its conversation, unless its process told it before. */
  private async readPast({ session }: View, id: string): Promise<void> {
    if (session.getSnapshot().state.threadId !== "") return;
    try {
      session.showPast(await bridge().conversationOf(id));
    } catch (err) {
      const problem = `Couldn't read what was said here: ${errorText(err)}`;
      session.showPast({ messages: [], checklist: [], problem });
    }
  }

  /** Follows the limits main holds coordinators' sessions to. */
  setLimits(limits: Limits): void {
    this.limits = limits;
    this.emit();
  }

  /** Marks session `id` as started on its own at a phase's end, before its view is drawn. */
  startedOnItsOwn(id: string): void {
    this.onItsOwn.add(id);
  }

  /** Session `id` runs a phase you gave it: its banner's Stop would end more than the phase that started on its own. */
  goesOn(id: string): void {
    this.onItsOwn.delete(id);
  }

  /** Whether session `id`'s banner has Stop and Edit. */
  isOnItsOwn(id: string): boolean {
    return this.onItsOwn.has(id);
  }

  /** Session `id`'s conversation, for the view drawn of it. */
  client(id: string): SessionClient {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    return view.session;
  }

  /** Whether session `id` is still in the window's list. */
  has(id: string): boolean {
    return this.views.has(id);
  }

  /** Whether session `id` is running and currently mid-turn or draining queued messages. */
  isBusy(id: string): boolean {
    const view = this.views.get(id);
    if (!view || !runs(view.snap.info)) return false;
    const snap = view.session.getSnapshot();
    return !snap.state.stopped && (snap.state.busy || snap.queue.length > 0);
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
    if (!runs(view.snap.info)) throw new Error(`Can't reach ${view.snap.info.server?.name}`);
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
      this.emit();
    });
  }

  /** What session `id` is sent once it runs, also when that is in the build you left. */
  firstsOf(id: string): UnsentMessage[] {
    // A `!` line is no message: the build it waits for would send it as one.
    return this.firsts
      .filter((f) => f.id === id)
      .map(({ text, images = [] }) => ({ text, images, ...(!isCommand({ text, images }) && { goes: true as const }) }));
  }

  /** Sends `text` to session `id` as `sendChat` does, or as its first message once it runs when it is starting. */
  async sendWhenRunning(id: string, text: string, images: ImageInput[] = [], instead = false): Promise<void> {
    const view = this.views.get(id);
    if (view?.snap.info.state === "running" && view.session.settled) {
      const command = images.length === 0 ? bashCommand(text) : null;
      if (command !== null) view.session.send({ type: "bash", command });
      else if (instead) view.session.sendInstead(text, images);
      else view.session.sendChat(text, images);
    } else {
      await this.sendFirst(id, text, images);
    }
  }

  /** Starts session `id` again, which stopped, and sends it `first` once it runs. Rejects with why it couldn't. */
  async startAgain(id: string, first?: First): Promise<void> {
    await bridge().restart(id);
    if (first) await this.sendFirst(id, first.text, first.images);
  }

  /** `startAgain` of a session whose folder is gone, with that made again first. */
  async makeFolder(id: string, first?: First): Promise<void> {
    await bridge().makeFolder(id);
    if (first) await this.sendFirst(id, first.text, first.images);
  }

  /** Whether any went, or failed. */
  private sendFirsts(): boolean {
    const goes = this.firsts.filter((first) => this.archived.has(first.id) || this.takes(first));
    if (goes.length === 0) return false;
    // Before any is sent: what a session says as it gets one comes back here.
    this.firsts = this.firsts.filter((first) => !goes.includes(first));
    // The session says its turn runs only later, so a second message is told to wait for it.
    const begun = new Set<string>();
    for (const first of goes) {
      const view = this.views.get(first.id);
      if (this.archived.has(first.id)) first.failed(new Error("The session was archived"));
      else if (view?.snap.info.state !== "running") first.failed(new Error("The session isn't running"));
      else {
        // One that ran already, as a repository's coordinator, may be in the middle of an answer.
        const { state } = view.session.getSnapshot();
        sendFirstTo(view.session, first, state.busy || asksTrust(state) || begun.has(first.id));
        begun.add(first.id);
        first.sent();
      }
    }
    return true;
  }

  /**
   * Whether the session of `first` can have it now, or never will. It waits here until the session has read its folder's
   * settings, or among the messages that wait while it asks you to trust them: the session would only hold it, and a quit
   * lose it. A `!` line is no message, so it waits here for your answer too.
   */
  private takes(first: First & { id: string }): boolean {
    const view = this.views.get(first.id);
    if (view?.snap.info.state !== "running") return view?.snap.info.state === "stopped";
    return view.session.settled || (!isCommand(first) && asksTrust(view.session.getSnapshot().state));
  }

  /**
   * What session `id` takes along to a terminal: the Claude Code session it runs, null until its first message gives it
   * one, and the ids of the messages that still wait here for Claude's turn to end, which no other program knows of.
   */
  toTakeAlong(id: string): { conversation: string | null; queued: string[] } {
    const snap = this.views.get(id)?.session.getSnapshot();
    return { conversation: snap?.state.context?.sessionId ?? null, queued: snap?.queue.map((q) => q.id) ?? [] };
  }

  /**
   * Whether session `id`'s chat asks before it is archived or goes `to` a terminal, since Claude is in a turn, or a subagent or a
   * command it goes on after runs on. Not a review, which has no chat and changes nothing, nor one you press the same key on a second time.
   */
  asksToArchive(id: string, to: Archiving["to"]): boolean {
    const view = this.views.get(id);
    const now = this.archivingOf(id);
    if (!view || view.snap.info.pull || (now?.when === "later" && now.to === to)) return false;
    const { busy, subagents } = view.session.getSnapshot().state;
    const { state, background } = view.snap.info;
    const helped = state === "running" && agentsAtWork(subagents) + commandsIn(background).length > 0;
    if (!busy && !helped) return false;
    this.setArchiving(id, { when: "asks", to });
    return true;
  }

  archivingOf(id: string): Archiving | undefined {
    return this.archiving.get(id);
  }

  /** Undefined: it stays. */
  setArchiving(id: string, to?: Archiving): void {
    if (to) this.archiving.set(id, to);
    else this.archiving.delete(id);
    this.emit();
  }

  /** Has Claude Code say again how full session `id`'s context is and what fills it. */
  readContext(id: string): void {
    this.running(id).session.send({ type: "read-context" });
  }

  /**
   * Changes session `id`'s model, effort or mode, or asks something of its MCP servers; the session reports what it
   * took, so a refusal snaps back.
   */
  configure(id: string, msg: SettingMsg | McpAsk): void {
    this.running(id).session.send(msg);
  }

  /**
   * Makes several changes one after another, each once the session has reported the one before it in effect, and
   * stops at the first the session didn't take: a session runs changes side by side, so a refused model could otherwise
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

  /** Open surfaces across live sessions (excluding template-draft sessions), newest first, with their DSL source. */
  liveSurfaces(): LiveSurfaceSource[] {
    const out: LiveSurfaceSource[] = [];
    for (const [sessionId, view] of this.views) {
      if (view.snap.info.makes !== undefined) continue;
      const sessionTitle = view.snap.info.title || folderName(view.snap.info.cwd);
      for (const item of view.session.surfaces.getSnapshot().open) {
        out.push({
          sessionId,
          sessionTitle,
          cwd: view.snap.info.cwd,
          surfaceId: item.id,
          title: item.summary.title || item.id,
          dsl: printSurface(item.surface, item.data),
          openedAt: item.openedAt,
        });
      }
    }
    return out.sort((a, b) => b.openedAt - a.openedAt);
  }

  /** Selects `surfaceId` inside `sessionId`'s surface store so its stage focuses that tab. */
  selectSurface(sessionId: string, surfaceId: string): void {
    this.views.get(sessionId)?.session.surfaces.select(surfaceId);
  }

  private make(info: SessionInfo): View {
    const session = createSession(info.id, info.provider);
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
        projectSettings: null,
        mcp: session.getSnapshot().state.mcp,
        capabilities: session.getSnapshot().state.capabilities,
        starting: true,
        covered: false,
      },
      unsubscribe: () => undefined,
    };
    this.views.set(info.id, view);
    // The session's state changes with every streamed chunk; the sidebar redraws only when what it shows changes.
    view.unsubscribe = session.subscribe(() => {
      const sends = this.sendFirsts();
      const snap = this.snapOf(view, view.snap.info);
      if (same(snap, view.snap) && !sends) return;
      view.snap = snap;
      this.emit();
    });
    return view;
  }

  private snapOf(view: View, info: SessionInfo): SessionSnapshot {
    const said = view.session.getSnapshot();
    const { state, cut, queue, unsent, taken } = said;
    const agents = agentsAtWork(state.subagents);
    // A message that goes once Claude Code is ready is work under way, unless it didn't start.
    const goes = isStarting(state) && !startCovers(state, info.state) && queue.some((q) => !q.held);
    const { ring, status } = rowStatus(info, goes ? { ...state, busy: true } : state, {
      cut,
      drafted: unsent.length > 0 || taken !== null,
      agents,
    });
    const changed = status === view.snap.status ? view.snap.since : Date.now();
    // Idle since its last turn, which main keeps across launches, not since the window opened.
    const before = ((status.startsWith("Idle") || cut !== null) && info.activeAt) || changed;
    // Also after a relaunch, and for one question right after another.
    const asked = status === ASKED_YOU && asksYou(info) ? info.asked.at : before;
    // Where only what it started works: since the first of that started, however much is left.
    const beside = agents > 0 ? state.subagents.filter((a) => a.status === "running") : commandsIn(info.background);
    const helped = beside.length > 0 && ring === "working" && !state.busy && !info.readingPush;
    const since = helped ? startedFirst(beside) : asked;
    const approval = state.cards.find((c) => c.kind === "approval");
    const proposal = state.cards.find((c) => c.kind === "proposal");
    return {
      info,
      connected: state.connected,
      unreachable: state.unreachable,
      ring,
      status,
      since,
      written: hasWritten(said),
      steps: stepsOf(state.checklist),
      usage: state.usage,
      approval: approval?.kind === "approval" ? approval.tool : null,
      card: state.cards[0] ?? null,
      proposes: proposal?.kind === "proposal" ? proposal.sessions.length : null,
      settings: state.settings,
      projectSettings: state.projectSettings,
      mcp: state.mcp,
      capabilities: state.capabilities,
      starting: isStarting(state),
      covered: startCovers(state, info.state),
    };
  }

  private emit(): void {
    this.snapshot = [...this.views.values()].map((v) => v.snap);
    for (const fn of this.listeners) fn();
  }
}
