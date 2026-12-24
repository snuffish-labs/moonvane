// MoonVane: OS alerts, Dock badge and icon state, quiet hours, and Status ring entries for what Needs you lists.
// No Electron import here: main injects a narrow OS adapter so Vitest drives it directly.

import type { NewComment } from "@moonvane/azure-devops/protocol";
import type { AnswerMsg, SurfaceReplyMsg } from "@moonvane/core/protocol";
import {
  type Ask,
  aboutOf,
  cut,
  type Entry,
  pushWords,
  quickSurfaceReply,
  type WaitingPush,
  wordsOf,
} from "../../shared/cards.js";
import type { DockIcon, QuietHours, Settings } from "../../shared/settings.js";
import type { SessionInfo } from "../sessions/sessions.js";
import { type EntriesChange, entryKey } from "./entries.js";

/** macOS shows at most a handful of buttons before it folds them away; past this, the window answers. */
const MAX_NOTICE_ACTIONS = 4;

/** The most of an answer a notification's button shows. */
const ACTION_CHARS = 40;

/**
 * The buttons on a card's notification and over it in the menu bar; pressing button `i` sends `answerFor(card, i)`.
 * Only where one press is a whole answer: Allow and Deny on an approval (Always adds a rule, so it stays in the
 * window), a surface with up to four choices of which you pick one, and the options of a card with one single-select
 * question. The rest open the window: a trust prompt, several questions, a question or surface that takes several
 * picks, a proposal, whose briefs are read before Start, and a held compact, whose Hand off opens a sheet.
 */
function buttonsOf(card: Ask): string[] {
  if (card.kind === "approval") return ["Allow", "Deny"];
  if (card.kind === "surface") {
    const oneTap = !card.multi && card.choices.length <= MAX_NOTICE_ACTIONS;
    return oneTap ? card.choices.map((c) => cut(c.title, ACTION_CHARS)) : [];
  }
  if (card.kind !== "question") return [];
  const [first, ...more] = card.questions;
  if (!first || more.length > 0 || first.multiSelect || first.options.length > MAX_NOTICE_ACTIONS) return [];
  // A coordinator acts under the whole label, so nobody picks one they can't read to its end.
  if (card.coordinator && first.options.some((o) => o.label.length > ACTION_CHARS)) return [];
  return first.options.map((o) => cut(o.label, ACTION_CHARS));
}

function surfaceAnswerFor(card: Extract<Ask, { kind: "surface" }>, index: number): SurfaceReplyMsg | null {
  if (card.multi || card.choices.length > MAX_NOTICE_ACTIONS) return null;
  const choice = card.choices[index];
  return choice ? { type: "surface-reply", id: card.id, reply: quickSurfaceReply(card.id, choice.id) } : null;
}

function questionAnswerFor(card: Extract<Ask, { kind: "question" }>, index: number): AnswerMsg | null {
  if (buttonsOf(card).length <= index) return null;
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

/**
 * The menu-bar menu's items: waiting cards (with one-click answers where one press suffices) followed by pushes to the
 * pull requests you review, mentions on work items, failed builds on your branches and new reviewer comments on your
 * own, so the menu never says "Nothing needs you" while the badge counts them.
 */
function trayEntries(
  entries: readonly Entry[],
  pushes: readonly WaitingPush[],
  comments: readonly NewComment[],
  sessionName: (id: string) => string,
): TrayEntry[] {
  const listed = entries.map((e): TrayEntry => {
    const label = `${aboutOf(e, sessionName)} · ${wordsOf(e).menu}`;
    return "sessionId" in e
      ? { kind: "card", sessionId: e.sessionId, cardId: e.card.id, label, answers: buttonsOf(e.card) }
      : { kind: e.card.kind, cardId: e.card.id, label };
  });
  const prComments: TrayEntry[] = comments.map((c) => ({
    kind: "comment",
    label: `!${c.pull} · ${c.author}: ${cut(c.text.replace(/\s+/g, " "), 60)}`,
  }));
  const reviews: TrayEntry[] = pushes.map((p) => ({
    kind: "push",
    sessionId: p.sessionId,
    label: `${p.name} · ${pushWords(p.push)}`,
  }));
  return [
    ...listed.filter((e) => e.kind === "card"),
    ...reviews,
    ...listed.filter((e) => e.kind !== "card"),
    ...prComments,
  ];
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

const commentKey = (c: NewComment) => `comment:${c.organization}/${c.repositoryId}/${c.pull}/${c.thread}.${c.comment}`;

const pushKey = (p: WaitingPush) => `push:${p.sessionId}\0${p.push.iteration}`;

/** A mention or a failed build can wait for days, so neither keeps the Dock from bouncing for what comes after it. */
const canWait = (e: Entry) => e.card.kind === "mention" || e.card.kind === "build";

/**
 * Turns what waits on you (the entries of Needs you, pushes to reviews and reviewer PR comments) and session turns into
 * OS notifications, the Dock badge and icon, the Dock bounce, the chime and the Status ring menu. Keeps a single waiting
 * count and one notices map across them all, so notices close whenever their entry no longer waits, their review is
 * opened, their PR is seen, the main window focuses, or the app quits.
 */
export class Alerts {
  private entries: readonly Entry[] = [];
  private comments: readonly NewComment[] = [];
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

  /** Everything Needs you holds: its entries, the pushes to reviews and the new comments on your own pull requests. */
  get waitingCount(): number {
    return this.entries.length + this.pushes.length + this.comments.length;
  }

  /** How many sessions quitting would stop in their work: those in a turn, with background work, or with a card that waits. */
  get busySessions(): number {
    const asking = this.entries.flatMap((e) => ("sessionId" in e ? [e.sessionId] : []));
    return new Set([...this.working, ...this.background, ...asking]).size;
  }

  /** Whether what comes now fills Needs you, which bounces the Dock once. */
  private get fills(): boolean {
    return this.entries.every(canWait) && this.pushes.length + this.comments.length === 0;
  }

  /** Applies a change to what Needs you lists: closes the notices of what is gone, and alerts for what is news. */
  onEntriesChanged({ entries, news, gone }: EntriesChange): void {
    const { fills } = this;
    this.entries = entries;
    for (const e of gone) this.closeNotice(entryKey(e));
    this.syncChrome();
    this.tell(fills, news, (e) => {
      const { title, body } = wordsOf(e);
      const notice = { key: entryKey(e), title, body, onClick: () => this.host.jumpTo(e.card.id) };
      if (!("sessionId" in e)) return notice;
      const { sessionId, card } = e;
      const onAction = (index: number) => this.answerFromOutside(sessionId, card.id, index);
      return { ...notice, actions: buttonsOf(card), onAction };
    });
  }

  /**
   * Applies a PR comments update: closes notices for comments no longer waiting, refreshes badge, Dock icon and tray,
   * and alerts for each comment a sync just added (bouncing once on a 0 -> >0 transition).
   */
  onCommentsChanged(comments: readonly NewComment[], added: readonly NewComment[]): void {
    const { fills } = this;
    this.comments = comments;
    this.keepNotices("comment:", new Set(comments.map(commentKey)));
    this.syncChrome();
    this.tell(fills, added, (c) => ({
      key: commentKey(c),
      title: `${c.author} commented on !${c.pull}`,
      body: c.text,
      onClick: () => this.host.jumpTo(null),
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
    const { fills } = this;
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
    this.tell(fills, added, (p) => ({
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
      trayEntries(this.entries, this.pushes, this.comments, (id) => this.host.sessionName(id)),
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

  /** Alerts for each of `added`, with one bounce when they fill Needs you. */
  private tell<T>(
    fills: boolean,
    added: readonly T[],
    noticeOf: (item: T) => Omit<NoticeSpec, "silent"> & { key: string },
  ): void {
    for (const [i, item] of added.entries()) {
      if (!this.alert(fills && i === 0)) continue;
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
