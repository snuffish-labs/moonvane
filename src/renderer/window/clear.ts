// Which sessions Clear sessions lists: those you are done with, and those nothing has happened in for a day.

import type { SessionInfo } from "../../main/sessions/sessions.js";
import { ageOf } from "../clock.js";
import { unsentOf } from "../pulls/ended.js";
import { readDrafts } from "../review/session-kept.js";
import { hasUnsent, IDLE_MS } from "./row-order.js";
import { needsYou, phasesOf, topsOf } from "./sessions.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

type Why = "finished" | "unused" | "idle";

export interface Clearable {
  session: SessionEntry;
  why: Why;
  /** What stands at the end of its line: how it ended, and how long ago. */
  said: string;
  /** It is ticked when the list opens: not one that is only idle, since you may be coming back to it. */
  ticked: boolean;
}

/** Whether you sent or discarded what a review found, or it found nothing. */
const isOver = (r: NonNullable<SessionInfo["reviews"]>[number]) => r.over === true || r.findings.length === 0;

/** Whether it is a review skill's session on another's changes, whose findings you have dealt with. */
function isDealtWith({ skill }: SessionInfo, sessions: readonly SessionInfo[]): boolean {
  if (skill?.of === undefined) return false;
  const { of, name, at = 0 } = skill;
  // What an earlier run of the skill found says nothing of this one, which may have stopped or answered in its own chat.
  return sessions.some((s) => s.link === of && s.reviews?.some((r) => r.by === name && r.at >= at && isOver(r)));
}

/** Whether its folder is still to be read, so what it holds that didn't go out isn't known. */
const isUnread = (s: SessionInfo) => s.workLeft === undefined && !s.readOnly && !s.coordinator && !s.ended;

/** Whether something ends with it: a server Claude left on, or what runs in its terminals and for its App tab. */
const runsOn = (s: SessionInfo) => s.runsBeside === true || s.background?.some((t) => t.server) === true;

/** Whether what a review found in its changes waits in its chat for you, or its coordinator's Landing sends its work. */
const isHalfway = (s: SessionInfo) => s.wayOut?.next !== undefined || s.reviews?.some((r) => !isOver(r)) === true;

/** Whether nothing was sent in it, by you or by what started it. A pull request's session can hold your drafts instead. */
const isUnused = (s: SessionInfo) =>
  !s.turns && s.task === undefined && !(s.pull ?? s.own ?? s.handoff ?? s.skill ?? s.schedule ?? s.brief);

/** What Clear sessions goes by of a session that its row doesn't say. `written`: something of yours in it hasn't gone to Claude. */
export const clearFacts = (info: SessionInfo, written: boolean, sessions: readonly SessionInfo[]) => ({
  ...(isDealtWith(info, sessions) && { dealtWith: true }),
  ...(isUnused(info) && { unused: true }),
  ...((written || isUnread(info) || runsOn(info) || isHalfway(info)) && { keeps: true }),
});

/** Whether comments you wrote in its Review or on its pull request were never sent, or can't be read. It reads the page's storage. */
export function hasDrafts({ id, link, pull, own }: SessionInfo): boolean {
  const on = pull ?? own;
  if (on && unsentOf(on)?.length !== 0) return true;
  try {
    return link !== undefined && readDrafts(link, id).length > 0;
  } catch {
    // Not a failure to show here: it stays, and its Review says that they can't be read.
    return true;
  }
}

/** Whether archiving it now loses or stops nothing: it does nothing, wants nothing from you and has nothing that is only there. */
const isQuiet = (s: SessionEntry) =>
  (s.ring === "idle" || s.ring === "done") && !(s.queued || s.starting || s.failed || s.keeps || hasUnsent(s));

/** Whether it is no session to clear, however long ago you were in it. A coordinator stays as long as it has sessions, and one on your server since History can't reopen it. */
const stays = (s: SessionEntry) =>
  s.cloud || s.server !== undefined || (s.coordinator && s.leads) || needsYou(s) || !phasesOf(s).every(isQuiet);

/** Whether the session `id`, which was listed, has got something to do or to lose since. */
export const isBusyAgain = (rows: readonly WorkspaceEntry[], id: string): boolean =>
  rows.some((row) => row.sessions.some((s) => phasesOf(s).some((phase) => phase.id === id) && stays(s)));

function whyOf(s: SessionEntry, now: number): Why | null {
  if (s.done || s.dealtWith) return "finished";
  if (s.unused) return "unused";
  return s.activeAt && now - s.activeAt > IDLE_MS ? "idle" : null;
}

function saidOf(s: SessionEntry, why: Why, now: number): string {
  const age = s.activeAt ? ageOf(now - s.activeAt) : null;
  if (why === "idle") return age ?? "";
  const words = why === "unused" ? "no message" : s.done ? s.status : "reviewed";
  return age === null ? words : `${words} · ${age}`;
}

/** Whether `session` stands under the one with the id `over`, however far down. */
function isUnder(session: SessionEntry, over: string, all: readonly SessionEntry[]): boolean {
  const { startedBy } = session;
  if (startedBy === undefined) return false;
  const parent = all.find((s) => s.id === startedBy);
  return startedBy === over || (parent !== undefined && isUnder(parent, over, all));
}

/**
 * The sessions there are to clear, in the sidebar's order; with `under`, only those that stand under that one. A pin
 * keeps the sessions a row is made of, not what stands under them. `drafted` is asked last, as it reads storage.
 */
export function clearable(
  rows: readonly WorkspaceEntry[],
  now: number,
  under: string | null,
  drafted: (id: string) => boolean,
): Clearable[] {
  return rows.flatMap((row) => {
    const pinned = row.pinned === undefined ? [] : topsOf(row.sessions);
    return row.sessions.flatMap((session) => {
      if (pinned.includes(session) || stays(session)) return [];
      if (under !== null && !isUnder(session, under, row.sessions)) return [];
      const why = whyOf(session, now);
      if (!why || phasesOf(session).some(({ id }) => drafted(id))) return [];
      return [{ session, why, said: saidOf(session, why, now), ticked: why !== "idle" }];
    });
  });
}
