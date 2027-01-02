// The window's rules that need no React: what follows a phase's end, what Mark done and Archive report, and what the
// view shown is called. Here, not in the entry module, so tests can import them.

import type { PullEnd } from "@moonvane/azure-devops/protocol";
import { capabilitiesFor } from "@moonvane/core/protocol";
import type { WorktreeEnd } from "../../main/coordinator/worktrees.js";
import type { PhaseNext } from "../../main/plans/handoffs.js";
import type { ReviewPull, SessionInfo } from "../../main/sessions/sessions.js";
import { copyText } from "../../ui/components/ReportButton.js";
import { chipsNow } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { cliCommand } from "../cli-command.js";
import { errorText } from "../error-text.js";
import type { ShortcutScope } from "../keys.js";
import { endWords } from "../pulls/ended.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import type { Say } from "./messages.js";
import type { Route, View } from "./route.js";
import { nameOf } from "./sessions.js";

/** What these need of the handoff sheet's state (main.tsx's useHandOff). */
type HandOff = { open: object | null; start: (id: string) => unknown; edit: (file: string, cwd?: string) => unknown };

/**
 * The `?` sheet's scope for the view behind it: its keys first. `pull`: a session shows a pull request's review;
 * `cloudReview`: the cloud session shows Review of its branch.
 */
export function scopeOf(
  route: Route,
  pull: boolean,
  coordinator = false,
  surface = false,
  cloudReview = false,
): ShortcutScope {
  if (route.view === "needs-you") return "Needs you";
  if (route.view === "devops") return "Work";
  if (pull) return "Review";
  if (route.view === "pulls") return route.pulls.open ? "Review" : "PRs";
  if (route.view === "cloud" && cloudReview) return "Review";
  if (route.view !== "session") return "Everywhere";
  if (route.session.over !== null) return "Review";
  if (coordinator) return "Coordinator";
  return surface ? "Surface" : "Session";
}

/**
 * Whether archiving `session` now would drop messages (`queued`, their ids) the user wasn't told about: they wait
 * only in this window, also while it is stopped, for when it starts again. Says so once for each, noted in `told`, so
 * archiving again goes through.
 */
export function warnsOfWaiting(
  session: SessionInfo,
  queued: readonly string[],
  told: Set<string>,
  notice: Say,
): boolean {
  if (queued.every((id) => told.has(id))) return false;
  for (const id of queued) told.add(id);
  notice(`${nameOf(session)} has messages waiting for Claude. Archive it again to drop them.`);
  return true;
}

/** What became of an archived session's worktree, as a sentence after the first; "" for a session without one. */
function worktreeWords(end: WorktreeEnd | null): string {
  if (end === null) return "";
  if ("gone" in end) return " Its worktree was already gone: something else removed it, not MoonVane.";
  if ("stays" in end) return ` Its worktree stays: ${end.stays}.`;
  return ` Its worktree is removed; its branch ${end.branch} stays.`;
}

/** Archive (⌘⌫): main ends the session and drops it from the list; the status bar says where it and its worktree went. */
export function archive(session: SessionInfo, notice: Say): void {
  const { server } = session;
  bridge()
    .archive(session.id)
    .then(
      (worktree) => {
        if (server) return notice({ news: `Stopped ${nameOf(session)} on ${server.name}. Its work stays there.` });
        notice({
          news: `Archived ${nameOf(session)}.${worktreeWords(worktree)} History (${chipsNow()("window.history")}) can reopen it.`,
        });
      },
      (err: unknown) => notice(`Couldn't ${server ? "stop" : "archive"} ${nameOf(session)}: ${errorText(err)}`),
    );
}

/**
 * Archives the `sessions` picked in Clear sessions, one after another: those that stand under another before it, or they
 * would get rows of their own for a moment. That can take a while, so one that is `busy` when its turn comes stays. The
 * status bar says what became of them all.
 */
export async function clearAll(
  sessions: readonly SessionInfo[],
  busy: (id: string) => boolean,
  notice: Say,
): Promise<void> {
  const [only, another] = sessions;
  if (only && !another) return archive(only, notice);
  const ends: (WorktreeEnd | null)[] = [];
  const failed: string[] = [];
  const kept: string[] = [];
  for (const session of [...sessions].reverse()) {
    if (busy(session.id)) {
      kept.push(`${nameOf(session)} stays, since it is in use again.`);
      continue;
    }
    try {
      ends.push(await bridge().archive(session.id));
    } catch (err) {
      failed.push(`Couldn't archive ${nameOf(session)}: ${errorText(err)}.`);
    }
  }
  const removed = ends.filter((end) => end !== null && "branch" in end).length;
  const stay = ends.flatMap((end) => (end !== null && "stays" in end ? [end.stays] : []));
  const all = ends.length === sessions.length;
  const words = [
    `Archived ${ends.length}${all ? "" : ` of ${sessions.length}`} sessions.`,
    ...kept,
    removed > 0 &&
      `${removed === 1 ? "A worktree is" : `${removed} worktrees are`} removed; the work stays on its branch.`,
    stay.length > 0 &&
      `${stay.length === 1 ? "A worktree stays" : `${stay.length} worktrees stay`}: ${[...new Set(stay)].join("; ")}.`,
    ends.length > 0 && `History (${chipsNow()("window.history")}) can reopen them.`,
  ];
  if (failed.length > 0) return notice([words[0], ...kept, ...failed].join(" "));
  notice({ news: words.filter(Boolean).join(" ") });
}

/** What a session has to go on with in a terminal, and the messages that wait here, their ids. */
type Along = { conversation: string | null; queued: readonly string[] };

/** Whether a session can go on in a terminal now; `backToCli` says why not. */
export const canGoOn = ({ conversation, queued }: Along): boolean => conversation !== null && queued.length === 0;

/**
 * Back to CLI (⇧⌘E): copies the command that goes on with the session's `conversation` in a terminal, then archives it
 * here, so the two never write to one conversation at once. Where something would be lost, the session stays as it is.
 */
export async function backToCli(session: SessionInfo, { conversation, queued }: Along, notice: Say): Promise<void> {
  const name = nameOf(session);
  if (!capabilitiesFor(session.provider ?? "claude").backToCli) {
    notice(`${name} doesn't support Back to CLI.`);
    return;
  }
  if (conversation === null) {
    notice(`${name} has no conversation to go on with in a terminal yet. Send it a message first.`);
    return;
  }
  if (queued.length > 0) {
    notice(`${name} has messages waiting for Claude. Send them now or wait for Claude before you go on in a terminal.`);
    return;
  }
  const command = cliCommand({ cwd: session.cwd, sessionId: conversation });
  const copied = await copyText(command, "Copied. Paste it in a terminal to go on there.", "the command");
  if (copied.failed) {
    notice(copied.text);
    return;
  }
  try {
    await bridge().archive(session.id, true);
    notice({
      news: `${copied.text} ${name} is archived here; History (${chipsNow()("window.history")}) can reopen it.`,
    });
  } catch (err) {
    notice(`Copied, but couldn't archive ${name}: ${errorText(err)}. Archive it before you go on in the terminal.`);
  }
}

/** Archives a review whose pull request ended, and says why it went. */
export function archiveEnded(session: SessionInfo, pull: ReviewPull, end: PullEnd, notice: Say): void {
  bridge()
    .archive(session.id)
    .then(
      () =>
        notice({
          news: `${nameOf(session)} ${endWords(pull, end)}. Its review is archived; History (${chipsNow()("window.history")}) keeps it.`,
        }),
      (err: unknown) => notice(`Couldn't archive ${nameOf(session)}: ${errorText(err)}`),
    );
}

function afterFailed(
  next: Extract<PhaseNext, { step: "failed" }>,
  watching: boolean,
  handOff: HandOff,
  notice: Say,
  cwd?: string,
): void {
  // A handoff already written opens to start from when looking at the phase, rather than popping over another view.
  const file = watching && !handOff.open ? next.file : null;
  if (file) {
    if (cwd !== undefined) handOff.edit(file, cwd);
    else handOff.edit(file);
  }
  notice(
    `Couldn't start the next phase on its own: ${next.error}.${file ? " Start it from the handoff sheet." : " The Phase done card can still write the handoff."}`,
  );
}

function startedBackgroundNotice(next: Extract<PhaseNext, { step: "started" }>): string {
  if (next.plan && next.phase !== undefined) return `${next.plan} started phase ${next.phase} in the background.`;
  if (next.plan) return `${next.plan} started the next phase in the background.`;
  if (next.phase !== undefined) return `Started phase ${next.phase} in the background.`;
  return "Started the next phase in the background.";
}

/**
 * What follows a phase's end (HO4b, PL14): Ask opens the handoff sheet for the session that ended it when looking at
 * it; on its own, the next phase's session shows only when already viewing that plan and otherwise starts in the
 * background without stealing focus; a failure goes to the status bar.
 */
export function afterPhase(
  next: PhaseNext,
  to: {
    views: Pick<SessionViews, "startedOnItsOwn">;
    handOff: HandOff;
    started: (id: string, message: string) => void;
    /** Sends the first message without switching views, when the user is looking elsewhere (PL14). */
    sendBackground: (id: string, message: string) => void;
    notice: Say;
    /** Whether the user is currently looking at `sessionId`'s plan (defaults to true). */
    viewing?: (sessionId: string) => boolean;
    /** Folder of session `sessionId`, so an editable handoff sheet resolves its folder-specific default model (PL15). */
    cwdOf?: (sessionId: string) => string | undefined;
  },
): void {
  const watching = to.viewing ? to.viewing(next.from) : true;
  if (next.step === "ask") {
    if (!watching) return;
    if (to.handOff.open)
      to.notice("A phase is done. Close the open handoff sheet, then write its handoff from its card.");
    else to.handOff.start(next.from);
    return;
  }
  if (next.step === "taken") {
    to.notice({
      news: `Phase ${next.phase} already runs in the session "${next.session}", so no new one started. The handoff is kept.`,
    });
    return;
  }
  if (next.step === "failed") {
    afterFailed(next, watching, to.handOff, to.notice, to.cwdOf?.(next.from));
    return;
  }
  to.views.startedOnItsOwn(next.id);
  if (watching) {
    to.started(next.id, next.message);
  } else {
    to.sendBackground(next.id, next.message);
    to.notice({ news: startedBackgroundNotice(next) });
  }
}

/** Pending keep-or-revert choice after Stop or Edit stopped a phase that modified files (PL15). */
export type StoppedPhaseFiles = {
  edit: boolean;
  phase: number;
  fromPhase: number | null;
  files: readonly string[];
  file: string | undefined;
  cwd: string | undefined;
};

/**
 * Stop and Edit on the banner of a phase started on its own: when the phase modified files since it started, stops it
 * and returns those files so the banner offers Keep vs Revert (PL15). Otherwise archives it right away and opens Edit
 * or shows the notice.
 */
export async function stopOwn(
  id: string,
  edit: boolean,
  sessions: readonly SessionSnapshot[],
  handOff: HandOff,
  notice: Say,
): Promise<StoppedPhaseFiles | null> {
  const match = sessions.find((s) => s.info.id === id)?.info;
  const file = match?.handoff?.file;
  const cwd = match?.cwd;
  // Edit opens the sheet after the session ends, so a sheet already open would leave neither.
  if (edit && handOff.open) {
    notice("Close the open handoff sheet first, then Edit.");
    return null;
  }
  try {
    const res = await bridge().plan.stop(id);
    if (res && !res.archived) {
      return { edit, phase: res.phase, fromPhase: res.fromPhase, files: res.files, file, cwd };
    }
    if (edit && file) handOff.edit(file, cwd);
    else notice({ news: `Stopped the next phase. Its handoff stays${file ? ` in ${file}` : ""}.` });
  } catch (err: unknown) {
    notice(`Couldn't stop the session: ${errorText(err)}`);
  }
  return null;
}

/** Finishes a paused Stop/Edit after the user chooses to keep or revert the phase's modified files (PL15). */
export async function finishStopOwn(
  id: string,
  action: "keep" | "revert",
  pending: StoppedPhaseFiles,
  handOff: HandOff,
  notice: Say,
): Promise<boolean> {
  if (pending.edit && handOff.open) {
    notice("Close the open handoff sheet first, then Edit.");
    return false;
  }
  try {
    const res = await bridge().plan.stop(id, action);
    if (pending.edit && pending.file) {
      handOff.edit(pending.file, pending.cwd);
    } else {
      const count = res?.files.length ?? pending.files.length;
      const filesText = `${count} ${count === 1 ? "file" : "files"}`;
      const where = pending.file ? ` in ${pending.file}` : "";
      notice({
        news:
          action === "revert"
            ? `Stopped Phase ${pending.phase} and reverted ${filesText}. Its handoff stays${where}.`
            : `Stopped Phase ${pending.phase} (${filesText} left in the folder). Its handoff stays${where}.`,
      });
    }
    return true;
  } catch (err: unknown) {
    notice(`Couldn't stop the session: ${errorText(err)}`);
    return false;
  }
}

/** Mark done (⌘D) and Mark not done: the one the session isn't, so the same key undoes it. */
export function markDone(session: SessionInfo, notice: Say): void {
  bridge()
    .markDone(session.id, !session.done)
    .catch((err: unknown) => notice(`Couldn't mark ${nameOf(session)}: ${errorText(err)}`));
}

/** The window's views, by the name feedback knows them by. */
const VIEW_NAMES: Record<View, string> = {
  session: "Session",
  home: "Home",
  "needs-you": "Needs you",
  pulls: "Pull requests",
  devops: "Work",
  history: "History",
  library: "Library",
  performance: "Performance",
  cloud: "Cloud session",
  settings: "Settings",
  tour: "Tour",
};

/** What the route shows of a session: its chat, what stands over it, or a coordinator's page. */
function partOf({ over, page }: Route["session"]): string {
  if (over !== null) return over === "review" ? "Review" : "Pull request";
  return page.tab === "Conversation" ? "Session" : page.tab;
}

/** Where the window is, for feedback: the view's name, or what shows of a session, and which. */
export const viewName = (route: Route, shown: SessionInfo | undefined): string =>
  shown ? `${partOf(route.session)} · ${nameOf(shown)}` : VIEW_NAMES[route.view];
