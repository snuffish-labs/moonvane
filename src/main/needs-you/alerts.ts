// MoonVane: OS alerts, Dock badge and icon state, quiet hours, and Status ring entries for Needs you (cards and
// reviewer PR comments). No Electron import here: main injects a narrow OS adapter so Vitest drives it directly.

import type { Builds, Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import type { AnswerMsg, SurfaceReplyMsg } from "@moonvane/core/protocol";
import {
  type Ask,
  buildId,
  mentionId,
  pushWords,
  quickSurfaceReply,
  summaryOf,
  type Waiting,
  type WaitingPush,
  waitingBuilds,
} from "../../shared/cards.js";
import type { DockIcon, QuietHours, Settings } from "../../shared/settings.js";
import type { SessionInfo } from "../sessions/sessions.js";

/** A notification for one card. `actions[i]` is the button text; `answerFor(card, i)` is what pressing it sends. */
type CardNotice = {
  cardId: string;
  title: string;
  body: string;
  actions: string[];
};

/** macOS shows at most a handful of buttons before it folds them away; past this, the window answers. */
const MAX_NOTICE_ACTIONS = 4;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The notice for a card. Buttons only where one press is a whole answer: Allow and Deny on an approval
 * (Always adds a rule, so it stays in the window), a surface with up to four choices of which you pick one, and the
 * options of a card with one single-select question. A trust prompt, a proposal, several questions, or a question or
 * surface that takes several picks open the window instead.
 */
function noticeFor(card: Ask): CardNotice {
  // A screen is picked in its session, so its notice only opens the window.
  if (card.kind === "screen") {
    return { cardId: card.id, title: "Claude shows a screen", body: `${card.file} · ${card.asker}`, actions: [] };
  }
  if (card.kind === "surface") {
    const oneTap = !card.multi && card.choices.length > 0 && card.choices.length <= MAX_NOTICE_ACTIONS;
    return {
      cardId: card.id,
      title: cut(card.title, 60),
      body: card.confidence ? `${card.asker} · ${card.confidence} confidence` : card.asker,
      actions: oneTap ? card.choices.map((c) => cut(c.title, 40)) : [],
    };
  }
  if (card.kind === "approval") {
    return {
      cardId: card.id,
      title: `Claude wants to use ${card.tool}`,
      body: cut(card.detail, 200),
      actions: ["Allow", "Deny"],
    };
  }
  if (card.kind === "trust") {
    return { cardId: card.id, title: "Trust this folder?", body: cut(card.cwd, 200), actions: [] };
  }
  // Hand off opens the handoff sheet, so the window answers it.
  if (card.kind === "compact") {
    return {
      cardId: card.id,
      title: "Hand off or compact?",
      body: "Claude Code held its automatic compact.",
      actions: [],
    };
  }
  // The briefs are read before Start, so the window answers it.
  if (card.kind === "proposal") {
    const names = card.sessions.map((s) => s.name).join(", ");
    return { cardId: card.id, title: summaryOf(card), body: cut(names, 200), actions: [] };
  }
  return questionNotice(card);
}

/** The most of an answer a notification's button shows. */
const ACTION_CHARS = 40;

function questionNotice(card: Extract<Ask, { kind: "question" }>): CardNotice {
  const [first] = card.questions;
  if (!first) return { cardId: card.id, title: "Claude has a question", body: "", actions: [] };
  // A coordinator acts under the whole label, so nobody picks one they can't read to its end.
  const isCut = card.coordinator && first.options.some((o) => o.label.length > ACTION_CHARS);
  const oneTap =
    card.questions.length === 1 && !first.multiSelect && first.options.length <= MAX_NOTICE_ACTIONS && !isCut;
  const body =
    card.questions.length > 1
      ? `${cut(first.question, 160)} (+${card.questions.length - 1} more)`
      : cut(first.question, 200);
  return {
    cardId: card.id,
    title: first.header ? cut(first.header, 60) : "Claude has a question",
    body,
    actions: oneTap ? first.options.map((o) => cut(o.label, ACTION_CHARS)) : [],
  };
}

function surfaceAnswerFor(card: Extract<Ask, { kind: "surface" }>, index: number): SurfaceReplyMsg | null {
  if (card.multi || card.choices.length > MAX_NOTICE_ACTIONS) return null;
  const choice = card.choices[index];
  return choice ? { type: "surface-reply", id: card.id, reply: quickSurfaceReply(card.id, choice.id) } : null;
}

function questionAnswerFor(card: Extract<Ask, { kind: "question" }>, index: number): AnswerMsg | null {
  if (noticeFor(card).actions.length <= index) return null;
  const q = card.questions[0];
  const option = q?.options[index];
  return q && option ? { type: "answer", id: card.id, answer: { answers: { [q.question]: option.label } } } : null;
}

/** The message that answers `card` with notice button `index`; null when that button does not exist. */
export function answerFor(card: Ask, index: number): AnswerMsg | SurfaceReplyMsg | null {
  if (!Number.isInteger(index) || index < 0) return null;
  if (card.kind === "approval") {
    return index > 1 ? null : { type: "answer", id: card.id, answer: { decision: index === 0 ? "allow" : "deny" } };
  }
  if (card.kind === "surface") return surfaceAnswerFor(card, index);
  if (card.kind === "question") return questionAnswerFor(card, index);
  return null;
}

/** One item in the menu-bar menu: a card (with one-click answers), a push to a review, a mention, a failed build or a new reviewer PR comment. */
export type TrayEntry =
  | { kind: "card"; sessionId: string; cardId: string; label: string; answers: string[] }
  | { kind: "push"; sessionId: string; label: string }
  | { kind: "mention"; cardId: string; label: string }
  | { kind: "build"; cardId: string; label: string }
  | { kind: "comment"; label: string };

/** What a card asks, in its own words: Allow is never a click away from a command the menu doesn't show. */
function asksIn(card: Ask): string | undefined {
  // A menu label is one line: a multi-line command reads as one, its line breaks as spaces.
  if (card.kind === "approval") return `${card.tool}: ${cut(card.detail.replace(/\s+/g, " "), 60)}`;
  if (card.kind === "question") return card.questions[0] && cut(card.questions[0].question, 60);
  if (card.kind === "screen") return cut(card.file, 60);
  if (card.kind === "surface") return cut(card.title, 60);
  return undefined;
}

/**
 * The menu-bar menu's items, oldest first: waiting cards (with one-click answers where one press suffices) followed
 * by pushes to the pull requests you review, mentions on work items, failed builds on your branches and new
 * reviewer comments on your own, so the menu never says "Nothing needs you" while the badge counts them.
 */
function trayEntries(
  waiting: readonly Waiting[],
  pushes: readonly WaitingPush[],
  mentions: readonly Discussion[],
  builds: readonly ExplainedBuild[],
  comments: readonly NewComment[],
  sessionName: (id: string) => string,
): TrayEntry[] {
  const cards: TrayEntry[] = waiting.map(({ sessionId, card }) => {
    const notice = noticeFor(card);
    const asks = asksIn(card) ?? notice.title;
    return {
      kind: "card",
      sessionId,
      cardId: card.id,
      label: `${sessionName(sessionId)}: ${asks}`,
      answers: notice.actions,
    };
  });
  const prComments: TrayEntry[] = comments.map((c) => ({
    kind: "comment",
    label: `!${c.pull} · ${c.author}: ${cut(c.text.replace(/\s+/g, " "), 60)}`,
  }));
  const reviews: TrayEntry[] = pushes.map((p) => ({
    kind: "push",
    sessionId: p.sessionId,
    label: `${p.name}: ${pushWords(p.push)}`,
  }));
  const said: TrayEntry[] = mentions.map((d) => ({
    kind: "mention",
    cardId: mentionId(d),
    label: `#${d.id} · ${d.comment.author.name}: ${cut(d.comment.text, 60)}`,
  }));
  const failed: TrayEntry[] = builds.map((b) => ({
    kind: "build",
    cardId: buildId(b),
    label: `${b.branch}: ${b.pipeline} failed`,
  }));
  return [...cards, ...reviews, ...said, ...failed, ...prComments];
}

type DockState = "idle" | "waiting" | "working" | "done";

/** Waiting beats a session that finished unseen, which beats one at work. */
function dockState(waiting: number, doneUnseen: boolean, working: number): DockState {
  if (waiting > 0) return "waiting";
  if (doneUnseen) return "done";
  return working > 0 ? "working" : "idle";
}

/** The file in assets/icons for a state, in the look Settings picks; Auto follows whether the app shows dark now. */
function dockIconFile(state: DockState, look: DockIcon, dark: boolean): string {
  const latte = look === "latte" || (look === "auto" && !dark);
  return `dock-${state}${latte ? "-latte" : ""}.png`;
}

const minutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Whether `at` (local time) falls in the quiet-hours span: from its start, up to but not at its end. */
function inQuietHours(quiet: QuietHours, at: Date): boolean {
  if (quiet === "off") return false;
  const [from = "", to = ""] = quiet.split("-");
  const now = at.getHours() * 60 + at.getMinutes();
  const start = minutes(from);
  const end = minutes(to);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}

export type WindowState = { visible: boolean; minimized: boolean; focused: boolean };

/** A card or comment notifies unless the user is looking at the window, where it already shows. */
function shouldNotify(w: WindowState): boolean {
  return !w.visible || w.minimized || !w.focused;
}

export type NoticeSpec = {
  title: string;
  body: string;
  silent: boolean;
  actions?: string[];
  onClick: () => void;
  onAction?: (index: number) => void;
};

export type NoticeHandle = {
  close(): void;
};

export type AlertSettings = Pick<
  Settings,
  "dockIcon" | "dockBadge" | "dockBounce" | "sound" | "quietHours" | "notifications"
>;

export type AlertsHost = {
  showNotice(spec: NoticeSpec): NoticeHandle | null;
  setBadge(count: number): void;
  setDockIcon(file: string): void;
  bounceDock(type: "informational" | "critical"): void;
  chime(): void;
  updateTray(count: number, entries: readonly TrayEntry[]): void;
  showWindow(): void;
  /** Opens a card or a review session by its id, or Needs you without one. */
  jumpTo(id: string | null): void;
  windowState(): WindowState | null;
  isAnyWindowFocused(): boolean;
  isDark(): boolean;
  readSettings(): AlertSettings;
  sessionName(id: string): string;
  card(sessionId: string, cardId: string): Ask | undefined;
  answerCard(sessionId: string, msg: AnswerMsg | SurfaceReplyMsg): boolean;
  now?(): Date;
};

const cardKey = (sessionId: string, cardId: string) => `card:${sessionId}\0${cardId}`;
const commentKey = (c: NewComment) => `comment:${c.organization}/${c.repositoryId}/${c.pull}/${c.thread}.${c.comment}`;

const pushKey = (p: WaitingPush) => `push:${p.sessionId}\0${p.push.iteration}`;

/**
 * Turns Needs you's cards, pushes to reviews, mentions, failed builds, reviewer PR comments and session turns into OS notifications, the Dock
 * badge and icon, the Dock bounce, the chime and the Status ring menu. Keeps a single waiting count and one notices map
 * across them all, so notices close whenever their card leaves or enters the outbox, their review is opened, their PR
 * is seen, the main window focuses, or the app quits.
 */
export class Alerts {
  private waiting: readonly Waiting[] = [];
  private comments: readonly NewComment[] = [];
  private mentions: readonly Discussion[] = [];
  private builds: readonly ExplainedBuild[] = [];
  /** When your builds were first read since MoonVane started or you signed in: what failed before is no news. */
  private buildsFrom: string | null = null;
  /** The failed builds told of, as one that couldn't be read once comes back in the next read. */
  private readonly toldBuilds = new Set<string>();
  private pushes: readonly WaitingPush[] = [];
  /** The sessions as last heard of: a push one is brought back with at launch is no news. */
  private known: ReadonlySet<string> = new Set();
  private notices = new Map<string, NoticeHandle>();
  private working = new Set<string>();
  /** The sessions with a shell, subagent or workflow running beside their turns. */
  private background = new Set<string>();
  private doneUnseen = false;
  private dockShown = "";

  constructor(private host: AlertsHost) {}

  /**
   * Everything Needs you holds: the cards, the pushes to reviews, the mentions on work items, the failed builds on
   * your branches and the new comments on your own pull requests.
   */
  get waitingCount(): number {
    return this.waiting.length + this.besideCards;
  }

  /** How many sessions quitting would stop in their work: those in a turn, with background work, or with a card that waits. */
  get busySessions(): number {
    return new Set([...this.working, ...this.background, ...this.waiting.map((w) => w.sessionId)]).size;
  }

  private get besideCards(): number {
    return this.pushes.length + this.mentions.length + this.builds.length + this.comments.length;
  }

  /** A mention or a failed build can wait for days, so one never keeps the Dock from bouncing for something else. */
  private get onlyDevOps(): boolean {
    return this.waitingCount === this.mentions.length + this.builds.length;
  }

  /** Shows a card notification while the window is out of sight; its buttons answer where one press can. */
  onCardOpened({ sessionId, card }: Waiting, first: boolean): void {
    // A push or a comment already waiting means the queue wasn't empty: no second bounce.
    if (!this.alert(first && this.pushes.length + this.comments.length === 0)) return;
    const notice = noticeFor(card);
    this.showNotice(cardKey(sessionId, card.id), {
      title: notice.title,
      body: notice.body,
      silent: this.host.readSettings().sound === "chime",
      actions: notice.actions,
      onClick: () => this.host.showWindow(),
      onAction: (index) => this.answerFromOutside(sessionId, card.id, index),
    });
  }

  /** Closes the card's notification once it leaves the queue. */
  onCardClosed({ sessionId, card }: Waiting): void {
    this.closeNotice(cardKey(sessionId, card.id));
  }

  /** Applies a queue update: closes notices for cards now in the outbox and refreshes badge, Dock icon and tray. */
  onQueueChanged(waiting: readonly Waiting[], sending: readonly Waiting[]): void {
    this.waiting = waiting;
    // An answered card's notice would offer a second, different answer while the first waits in the outbox.
    for (const { sessionId, card } of sending) this.closeNotice(cardKey(sessionId, card.id));
    this.syncChrome();
  }

  /**
   * Applies a PR comments update: closes notices for comments no longer waiting, refreshes badge, Dock icon and tray,
   * and alerts for each comment a sync just added (bouncing once on a 0 -> >0 transition).
   */
  onCommentsChanged(comments: readonly NewComment[], added: readonly NewComment[]): void {
    const wasEmpty = this.onlyDevOps;
    this.comments = comments;
    this.keepNotices("comment:", new Set(comments.map(commentKey)));
    this.syncChrome();
    this.tell(wasEmpty, added, (c) => ({
      key: commentKey(c),
      title: `${c.author} commented on !${c.pull}`,
      body: c.text,
      onClick: () => this.host.jumpTo(null),
    }));
  }

  /** Applies a read of your discussions: `mentions` are the new ones that wait, `added` those this read found. */
  onMentionsChanged(mentions: readonly Discussion[], added: readonly Discussion[]): void {
    const wasEmpty = this.waitingCount === 0;
    this.mentions = mentions;
    this.keepNotices("mention:", new Set(mentions.map(mentionId)));
    this.syncChrome();
    this.tell(wasEmpty, added, (d) => ({
      key: mentionId(d),
      title: `${d.comment.author.name} mentioned you on #${d.id}`,
      body: cut(d.comment.text, 200),
      onClick: () => this.host.jumpTo(mentionId(d)),
    }));
  }

  /** Applies a read of the failed builds on your branches, and alerts for each that failed since the first one. */
  onBuildsChanged(read: Builds): void {
    const wasEmpty = this.waitingCount === 0;
    if (read.state === "signed-out") this.buildsFrom = null;
    else if (read.state === "synced") this.buildsFrom ??= read.at;
    const from = Date.parse(this.buildsFrom ?? "");
    this.builds = waitingBuilds(read);
    const added = this.builds.filter((b) => Date.parse(b.finished) > from && !this.toldBuilds.has(buildId(b)));
    for (const b of added) this.toldBuilds.add(buildId(b));
    this.keepNotices("build:", new Set(this.builds.map(buildId)));
    this.syncChrome();
    this.tell(wasEmpty, added, (b) => ({
      key: buildId(b),
      title: `The build on ${cut(b.branch, 60)} failed`,
      body: b.step && "name" in b.step ? `${b.pipeline}: ${b.step.name}` : b.pipeline,
      onClick: () => this.host.jumpTo(buildId(b)),
    }));
  }

  /** A session's turn started or ended, for the Dock icon; `own` for one it took by itself, whose end is no news. */
  onTurn(sessionId: string, started: boolean, own = false): void {
    if (started) this.working.add(sessionId);
    // Green until any MoonVane window is looked at; a turn that ends in front of the user needs no signal.
    else if (this.working.delete(sessionId) && !own && !this.host.isAnyWindowFocused()) this.doneUnseen = true;
    this.applyDock();
  }

  /** A session's background work started, or the last of it ended. */
  onBackground(sessionId: string, running: boolean): void {
    if (running) this.background.add(sessionId);
    else this.background.delete(sessionId);
  }

  /**
   * Drops non-running sessions from `working` and `background`, takes the pushes that wait for you to open a review, alerts for each new
   * one, and refreshes the badge, the Dock icon and the tray.
   */
  onSessionsChanged(list: readonly Pick<SessionInfo, "id" | "state" | "push">[]): void {
    for (const ids of [this.working, this.background]) {
      for (const id of [...ids]) if (!list.some((s) => s.id === id && s.state === "running")) ids.delete(id);
    }
    const wasEmpty = this.onlyDevOps;
    const before = new Set(this.pushes.map(pushKey));
    this.pushes = list.flatMap((s) =>
      s.push ? [{ sessionId: s.id, name: this.host.sessionName(s.id), push: s.push }] : [],
    );
    const now = new Set(this.pushes.map(pushKey));
    for (const key of before) if (!now.has(key)) this.closeNotice(key);
    if (before.size > 0 || now.size > 0) this.applyBadge();
    this.applyDock();
    this.refreshTray();
    const added = this.pushes.filter((p) => this.known.has(p.sessionId) && !before.has(pushKey(p)));
    this.known = new Set(list.map((s) => s.id));
    this.tell(wasEmpty, added, (p) => ({
      key: pushKey(p),
      title: `Push ${p.push.iteration} to ${p.name}`,
      body: pushWords(p.push),
      onClick: () => this.host.jumpTo(p.sessionId),
    }));
  }

  /** Showing the main window answers nothing; the user answers in the card there, so notices clear. */
  onMainWindowFocused(): void {
    this.clearNotices();
  }

  /** A finished turn is seen once any MoonVane window is in front: the main one, Settings or the answer panel. */
  onAnyWindowFocused(): void {
    this.doneUnseen = false;
    this.applyDock();
  }

  /** MoonVane is back in the Dock, with a new tile that needs its icon and badge again. */
  onDockShown(): void {
    this.dockShown = "";
    this.applyDock();
    this.applyBadge();
  }

  /** Re-evaluates Auto's Dock icon when the OS appearance flips. */
  onThemeUpdated(): void {
    this.applyDock();
  }

  /** Applies changed alert settings to the Dock badge and icon. */
  onSettingsChanged(): void {
    this.applyBadge();
    this.applyDock();
  }

  /** Pushes the current waiting count and everything it counts to the Status ring tray. */
  refreshTray(): void {
    this.host.updateTray(
      this.waitingCount,
      trayEntries(this.waiting, this.pushes, this.mentions, this.builds, this.comments, (id) =>
        this.host.sessionName(id),
      ),
    );
  }

  /** Answers a card with one of its notice's buttons, from a notification or the menu bar; else the window answers. */
  answerFromOutside(sessionId: string, cardId: string, index: number): void {
    const open = this.host.card(sessionId, cardId);
    const msg = open ? answerFor(open, index) : null;
    if (!msg || !this.host.answerCard(sessionId, msg)) this.host.jumpTo(cardId);
  }

  /** Closes every open notification (on quit). */
  clearAll(): void {
    this.clearNotices();
  }

  /**
   * What a new item in Needs you sets off while the window is out of sight, by Settings › Needs you & alerts: the
   * chime and one bounce when the queue fills (`first`), unless quiet hours keep it to the badge. True when a
   * notification may show.
   */
  private alert(first: boolean): boolean {
    const w = this.host.windowState();
    if (!w || !shouldNotify(w)) return false;
    const s = this.host.readSettings();
    // Quiet hours: the badge only.
    if (inQuietHours(s.quietHours, this.host.now ? this.host.now() : new Date())) return false;
    if (s.sound === "chime") this.host.chime();
    // One bounce when the queue fills, not one per card. An unsigned dev build gets no notifications on macOS
    // (UNErrorDomain error 1), so the bounce is what reaches the user there.
    // A critical bounce goes on until the app is activated, which is what Until seen means.
    if (first && s.dockBounce !== "never") {
      this.host.bounceDock(s.dockBounce === "until-seen" ? "critical" : "informational");
    }
    return s.notifications;
  }

  /** Alerts for each of `added`, with one bounce when the queue was empty before them. */
  private tell<T>(
    wasEmpty: boolean,
    added: readonly T[],
    noticeOf: (item: T) => { key: string; title: string; body: string; onClick: () => void },
  ): void {
    for (const [i, item] of added.entries()) {
      if (!this.alert(wasEmpty && i === 0)) continue;
      const { key, ...notice } = noticeOf(item);
      this.showNotice(key, { ...notice, silent: this.host.readSettings().sound === "chime" });
    }
  }

  /** Closes the notices of one kind that aren't `active` any more. */
  private keepNotices(kind: string, active: ReadonlySet<string>): void {
    for (const key of [...this.notices.keys()]) if (key.startsWith(kind) && !active.has(key)) this.closeNotice(key);
  }

  private showNotice(key: string, spec: NoticeSpec): void {
    this.closeNotice(key);
    const handle = this.host.showNotice(spec);
    if (handle) this.notices.set(key, handle);
  }

  private closeNotice(key: string): void {
    const existing = this.notices.get(key);
    if (!existing) return;
    existing.close();
    this.notices.delete(key);
  }

  private clearNotices(): void {
    for (const n of this.notices.values()) n.close();
    this.notices.clear();
  }

  private syncChrome(): void {
    this.applyBadge();
    this.applyDock();
    this.refreshTray();
  }

  private applyBadge(): void {
    this.host.setBadge(this.host.readSettings().dockBadge ? this.waitingCount : 0);
  }

  private applyDock(): void {
    const state = dockState(this.waitingCount, this.doneUnseen, this.working.size);
    const file = dockIconFile(state, this.host.readSettings().dockIcon, this.host.isDark());
    if (file === this.dockShown) return;
    this.dockShown = file;
    this.host.setDockIcon(file);
  }
}
