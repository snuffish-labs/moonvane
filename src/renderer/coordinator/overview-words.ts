// What a coordinator's overview says (plan CO3), from what main and each session already report: its sessions in groups,
// a line for each, and the figures of the whole piece of work. No turn is spent on any of it.

import type { PlanView } from "../../main/plans/plans.js";
import { summaryOf } from "../../shared/cards.js";
import { goesOnIn, isCommitted, isCounted, isToPush, worksOf } from "../../shared/landing.js";
import { atItsLimit, type Limits, type Wait, waitsFor } from "../../shared/limits.js";
import { hasPhaseLeft } from "../../shared/plan-left.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { whereIn } from "../chat/PlanRings.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { dayStart } from "../usage/usage.js";
import { cannotStart } from "../window/coordinator-rows.js";
import { ASKED_YOU, counted, isAtRest, PLAN_PAUSED } from "../window/sessions.js";

/** The most of a session's task, or of what it asks in its chat, its line shows: a first prompt can be pages long. */
const LINE_MAX = 80;

/** The sessions the work of the coordinator `id` is in now, and those that handed theirs on but still wait for you. */
export function startedBy(sessions: readonly SessionSnapshot[], id: string): SessionSnapshot[] {
  const works = new Set(
    worksOf(
      sessions.map((s) => s.info),
      id,
    ),
  );
  return sessions.filter((s) => works.has(s.info) || (s.info.startedBy === id && s.ring === "waiting"));
}

/** The session that goes on with the work of `session`, such as with the next phase of its plan; else itself. */
export function nowIn(session: SessionSnapshot, sessions: readonly SessionSnapshot[]): SessionSnapshot {
  const last = goesOnIn(
    session.info,
    sessions.map((s) => s.info),
  );
  return sessions.find((s) => s.info === last) ?? session;
}

/** `session` as it stands in its `plan`: one whose next phase waits for you to go on needs you, though it is done itself. */
export const inPlan = (session: SessionSnapshot, plan: PlanView | undefined): SessionSnapshot =>
  plan?.waits && isAtRest(session.status) ? { ...session, ring: "waiting", status: PLAN_PAUSED } : session;

export type Group = { title: string; members: SessionSnapshot[] };

const GROUPS = ["Needs you", "Stopped", "Ready for review", "Pull request open", "Working", "Queued", "Idle"] as const;

function groupOf({ ring, status, info }: SessionSnapshot): (typeof GROUPS)[number] {
  // Only you can have one that couldn't start try again.
  if (info.state === "queued") return info.error === undefined ? "Queued" : "Stopped";
  if (ring === "waiting") return "Needs you";
  if (status === "Stopped") return "Stopped";
  if (ring === "done") return info.wayOut?.pull ? "Pull request open" : "Ready for review";
  return ring === "working" ? "Working" : "Idle";
}

/** The groups that have members, the one that needs you first. */
export const groupsOf = (members: readonly SessionSnapshot[]): Group[] =>
  GROUPS.map((title) => ({ title, members: members.filter((s) => groupOf(s) === title) })).filter(
    (g) => g.members.length > 0,
  );

/** Whether a stopped session was stopped by you. Main lists one whose Claude Code ended by itself as running still. */
const byYou = ({ state, error }: SessionSnapshot["info"]) => state === "stopped" && error === undefined;

/** A session's ring, with the cross a row in the sidebar has no room to explain: it stopped by itself. */
export const ringOf = ({ ring, status, info }: SessionSnapshot): RingState =>
  (status === "Stopped" && !byYou(info)) || cannotStart(info) ? "error" : ring;

/** Whether a session is done and nothing of its is only in its folder, which is no matter for one that stays. */
const isDone = ({ ring, status, info }: SessionSnapshot) => {
  if (status === "Stopped") return false;
  return info.wayOut?.stays ? ring === "done" || info.finished === true : ring === "done" && isCommitted(info);
};

/** What a press on Landing, or in Pull requests once nothing is left there, does next, in a sentence where that isn't plain. */
export type NextOut = { on: "landing" | "pulls"; says: string | null };

/** What of the sessions `its`, all done and none left out, is pushed and has a pull request. */
function outWords(its: readonly SessionSnapshot[], left: number): string {
  if (its.length === 0) return "nothing goes out";
  if (its.every(({ info }) => info.branch?.pushed === false)) return "nothing is pushed";
  if (left > 0) return "not all of it is pushed";
  const { toOpen, open } = pullsOf(its);
  if (toOpen === its.length) return "no pull request yet";
  if (toOpen > 0) return `${counted(toOpen, "pull request")} to open`;
  return open.length > 0 ? `${counted(open.length, "pull request")} open` : "all of it is pushed";
}

/** How many of them lack a pull request MoonVane can open, and the open ones. */
function pullsOf(its: readonly SessionSnapshot[]) {
  const outs = its.flatMap(({ info }) => info.wayOut ?? []);
  return { toOpen: outs.filter((o) => o.next === "open" && o.opens).length, open: outs.flatMap((o) => o.pull ?? []) };
}

const those = (n: number, all: number) => (n < all ? `the ${n} left` : all === 1 ? "it" : "them");

function nextOut(its: readonly SessionSnapshot[], left: number): NextOut | null {
  const { toOpen, open } = pullsOf(its);
  const signIn = its.find(({ info: { wayOut: o } }) => o?.next === "open" && o.signIn)?.info.wayOut?.signIn;
  const their = its.length === 1 ? "its pull request" : "their pull requests";
  if (left > 0) {
    const opens = toOpen > 0 || its.some(({ info: { wayOut: o } }) => o?.next === "push" && o.opens && !o.pull);
    return {
      on: "landing",
      says: `You push ${those(left, its.length)}${opens ? ` and open ${their}` : ""} on Landing.`,
    };
  }
  if (toOpen > 0)
    return { on: "landing", says: `You open ${toOpen < its.length ? `the ${toOpen} left` : their} on Landing.` };
  if (signIn !== undefined) return { on: "landing", says: `Sign in to ${signIn} on Landing to open ${their} there.` };
  const untracked = open.find((pull) => pull.untracked !== undefined)?.untracked;
  if (untracked !== undefined)
    return { on: "landing", says: `Track ${untracked} on Landing to follow ${their} in MoonVane.` };
  return open.length > 0 ? { on: "pulls", says: null } : null;
}

/** Once all that the coordinator's own sessions `its` began is done: how much of it is out, and what is next; else null. */
export function allDone(
  its: readonly SessionSnapshot[],
  sessions: readonly SessionSnapshot[],
  plans: ReadonlyMap<string, PlanView>,
): { words: string; next: NextOut | null } | null {
  // The one that goes on with its work has its state, and main has said to both where that is on its way out.
  const now = its.map((s) => nowIn(s, sessions));
  if (its.length === 0 || !now.every(isDone)) return null;
  const goesOn = ({ info }: SessionSnapshot) => {
    const plan = plans.get(info.id);
    return plan !== undefined && hasPhaseLeft(plan);
  };
  if (now.some(goesOn)) return null;
  const goes = now.filter(({ info }) => isCounted(info.wayOut));
  const left = goes.filter(({ info }) => isToPush(info)).length;
  return { words: outWords(goes, left), next: nextOut(goes, left) };
}

function cut(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1).trimEnd()}…` : line;
}

/** What a session does, in a line; null without words of its own beside its name. */
export const taskOf = ({ task, title }: SessionSnapshot["info"]): string | null =>
  task && task !== title ? cut(task) : null;

function checkedWords({ checked }: SessionSnapshot["info"]): string | null {
  if (!checked) return null;
  if (checked.tests === "passed") return `tests ran, ${checked.count} passed`;
  if (checked.tests === "ran") return "tests ran";
  return checked.tests === "failed" ? "the last test run failed" : "no tests run since the last edit";
}

function stoppedWords({ info, unreachable }: SessionSnapshot): string {
  if (cannotStart(info)) return `It couldn't start: ${cut(info.error ?? "")}`;
  if (byYou(info)) return "You stopped it";
  if (info.folderGone) return "Its folder is gone";
  if (info.state === "stopped" && info.exitCode === undefined) return "The session didn't start";
  return info.state !== "stopped" && unreachable ? "MoonVane can't reach it" : "The session's process ended";
}

/** What has to be so for a queued session to start: alone after "when", and with others after "once". */
function waitWords(wait: Wait): { when: string; once: string } {
  if (wait.for === "place") return { when: "when one of the others is done", once: "one of the others is done" };
  if (wait.for === "day") return { when: `at midnight, as $${wait.spent} is spent today`, once: "the day is over" };
  const at = clockTime(wait.window.resetsAt, Date.now());
  return { when: `when the 5-hour window resets at ${at}`, once: `the 5-hour window has reset at ${at}` };
}

/** When the queued session `info`, one of `all`, starts, as things are now. */
export function startsWhen(
  { id, startedBy = "" }: SessionSnapshot["info"],
  all: readonly SessionSnapshot[],
  limits: Limits | null,
): string {
  const infos = all.map((s) => s.info);
  const waits = limits ? waitsFor(infos, startedBy, id, limits).map(waitWords) : [];
  const [last, ...before] = waits.toReversed();
  if (!last) return "when one of the others is done";
  if (before.length === 0) return last.when;
  const first = before.toReversed().map((w) => w.once);
  return `once ${first.join(", ")} and ${last.once}`;
}

/** The line under the name of a session, one of `all`: what it does, asks or how it ended, then its counts. */
export function lineOf(
  session: SessionSnapshot,
  all: readonly SessionSnapshot[],
  limits: Limits | null,
  plan?: PlanView,
): string {
  const { info, card, status } = session;
  const { sinceLooked: since, workLeft: left } = info;
  const changed = since && since.added + since.removed > 0 ? `+${since.added} −${since.removed}` : null;
  const full = limits && info.startedBy !== undefined && atItsLimit(info, limits) ? " · at its limit" : "";
  const turns = info.turns ? `${counted(info.turns, "turn")}${full}` : null;
  // The phase says what it does.
  const task = plan ? null : taskOf(info);
  const asks = status === ASKED_YOU && info.asked ? `Asks in its chat: ${cut(info.asked.question)}` : null;
  const done = () => [checkedWords(info), changed, left?.commits ? counted(left.commits, "commit") : null, turns];
  const parts = {
    "Needs you": () => [
      card === null ? (asks ?? status) : card.kind === "question" ? `Asks: ${summaryOf(card)}` : summaryOf(card),
      asks && changed,
      turns,
    ],
    Stopped: () => [stoppedWords(session), turns, left?.files ? `${counted(left.files, "file")} not committed` : null],
    "Ready for review": done,
    "Pull request open": done,
    Working: () => [task, changed && `${changed} since you looked`, turns],
    Queued: () => [`Starts ${startsWhen(info, all, limits)}`, "not started"],
    Idle: () => [
      status === "Idle" ? null : status,
      info.folderBack ? "Its folder was made again" : task,
      changed && `${changed} since you looked`,
      turns,
    ],
  }[groupOf(session)]();
  return [plan && whereIn(plan), ...parts].filter(Boolean).join(" · ");
}

/** What the overview says without sessions; a proposal that waits is what will bring some. */
export function emptyWords(coordinator: SessionSnapshot): string {
  const { card } = coordinator;
  if (card?.kind !== "proposal") return "No sessions yet.";
  const n = card.sessions.length;
  if (n === 1) return "No sessions yet. The one it proposes is in the conversation.";
  return `No sessions yet. The ${["two", "three"][n - 2] ?? n} it proposes are in the conversation.`;
}

/** "Today", "Since yesterday", "Since Dec 21": when the first of the coordinator's sessions started. */
export function sinceWords(members: readonly SessionSnapshot[], now: number): string {
  const first = Math.min(now, ...members.map(({ info }) => info.begunAt ?? info.startedAt));
  // Rounded, since a day the clocks change on is not 24 hours long.
  const days = Math.round((dayStart(now) - dayStart(first)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Since yesterday";
  return `Since ${new Date(first).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

/** "5k tokens". */
export const tokensWords = (n: number) => `${n < 1000 ? n : `${Math.round(n / 1000)}k`} tokens`;
