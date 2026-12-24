// What a coordinator's Landing says of each session (plan CO14): why it stands where it does, from what git told main,
// and whether it is ready to be pushed.

import { isCommitted, type Landing, type LandingRow, leftOf, type Why } from "../../shared/landing.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { counted } from "../window/sessions.js";
import { nowIn, taskOf } from "./overview-words.js";

export type RowBadge = { tone?: "ok" | "warn" | "danger"; text: string };

/** "2", "2 and 3", "2, 3 and 5". */
const listed = (all: readonly (number | string)[]): string =>
  all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;

/** The numbers sessions have in the order. */
type Places = (sessions: readonly string[]) => string;

function placesIn(rows: readonly LandingRow[]): Places {
  const ids = rows.map((r) => r.session);
  return (sessions) => listed(sessions.map((id) => ids.indexOf(id) + 1).toSorted((a, b) => a - b));
}

/** "list.ts", "list.ts and 1 more file". */
function filesWords([first = "", ...more]: readonly string[]): string {
  if (more.length === 0) return first;
  return `${first} and ${more.length} more ${more.length === 1 ? "file" : "files"}`;
}

function whyWords({ why }: LandingRow, places: Places): string | null {
  switch (why?.is) {
    case "clean":
      return why.after.length === 0 ? "merges cleanly on the main branch" : `merges cleanly after ${places(why.after)}`;
    case "anywhere":
      return `touches only ${why.only}, so it can go anywhere`;
    case "built-on":
      return `built on ${places(why.on)}, so it goes after ${why.on.length === 1 ? "it" : "them"}`;
    case "before-base":
      return `built on ${places(why.on)}, so it belongs after ${why.on.length === 1 ? "it" : "them"}`;
    case "conflict":
      return why.target || why.with.length > 0
        ? `conflicts in ${filesWords(why.files)}`
        : `conflicts in ${filesWords(why.files)} with those before it taken together`;
    case "nothing":
      return "holds nothing the main branch lacks";
    case "gone":
      return "its worktree is gone, so there is nothing to read";
    case "unread":
      return why.problem;
    default:
      return null;
  }
}

const saysDone = ({ ring, status }: SessionSnapshot) => ring === "done" && status !== "Stopped";

/** What it would conflict with: other sessions, by their numbers, the branch `onto`, or neither alone. */
function clashWords({ why }: LandingRow, onto: string | null, places: Places): string | null {
  if (why?.is !== "conflict") return null;
  const by = [...(why.target ? [onto ?? "the main branch"] : []), ...(why.with.length > 0 ? [places(why.with)] : [])];
  return by.length === 0 ? "would conflict here" : `would conflict with ${listed(by)}`;
}

/** What keeps it from being pushed as it is, the plainest first. */
function blocksOf(row: LandingRow, session: SessionSnapshot, landing: Landing, places: Places): RowBadge[] {
  const badges: RowBadge[] = [];
  if (session.status === "Stopped") badges.push({ tone: "danger", text: "stopped" });
  else if (!saysDone(session)) badges.push({ tone: "warn", text: "not done" });
  if (row.why?.is === "gone") return [...badges, { tone: "danger", text: "no worktree" }];
  if (row.why?.is === "unread" || session.info.workLeft === null)
    return [...badges, { tone: "warn", text: "couldn't be read" }];
  if (saysDone(session) && !isCommitted(session.info)) badges.push({ tone: "warn", text: "not committed" });
  const clash = clashWords(row, landing.onto, places);
  if (clash) badges.push({ tone: "danger", text: clash });
  const left = leftOf(row, landing);
  if (!left.push && !left.open) return badges;
  // Git named no branch, and it could read the worktree.
  if (row.why && row.branch === null) badges.push({ tone: "danger", text: "no branch" });
  if (row.strayed) badges.push({ tone: "danger", text: "not its branch" });
  return badges;
}

/** Where its push stands, and after it its pull request. */
function pushBadge(row: LandingRow, landing: Landing): RowBadge {
  const turn = landing.pushing === row.session;
  const failed = row.failed !== undefined;
  if (row.pushed) {
    if (row.pull?.open) return { tone: "ok", text: "pull request open" };
    if (leftOf(row, landing).open && turn) return { text: "opening pull request" };
    if (leftOf(row, landing).open && failed) return { tone: "danger", text: "no pull request" };
    return { tone: "ok", text: "pushed" };
  }
  if (row.why?.is === "nothing") return { text: "nothing to push" };
  if (turn) return { text: "pushing" };
  return failed ? { tone: "danger", text: "not pushed" } : { tone: "ok", text: "ready" };
}

/** Its badges: what is in the way, else where its push stands. One with nothing to push says so beside the first too. */
function badgesOf(row: LandingRow, blocks: RowBadge[], landing: Landing): RowBadge[] {
  if (blocks.length === 0) return row.why ? [pushBadge(row, landing)] : [];
  return row.why?.is === "nothing" ? [...blocks, pushBadge(row, landing)] : blocks;
}

export type LandingLine = {
  /** The coordinator's own, by which the order knows it. */
  session: SessionSnapshot;
  /** The one that goes on with its work, whose state the row has and which it opens. */
  now: SessionSnapshot;
  why: string;
  badges: RowBadge[];
  /** Something keeps it, and so all of them, from being pushed; `done` when its session isn't. */
  held: "done" | "other" | null;
  /** The button pushes its branch. */
  toPush: boolean;
  /** The button opens its pull request. */
  toOpen: boolean;
  /** When MoonVane pushed it and opened its pull request; null when it didn't. */
  pushedAt: number | null;
  openedAt: number | null;
  /** The last push stopped at it, and what git or Azure DevOps said. */
  failed: string | undefined;
};

/** The other sessions `why` names. */
const namedIn = (why: Why | null): readonly string[] => {
  if (why?.is === "clean") return why.after;
  if (why?.is === "conflict") return why.with;
  return why?.is === "built-on" || why?.is === "before-base" ? why.on : [];
};

/** The rows of the order, a line for each session that is still there. One that isn't done says first what it does. */
export function linesOf(landing: Landing, sessions: readonly SessionSnapshot[]): LandingLine[] {
  const there = landing.rows.flatMap((row) => {
    const own = sessions.find((s) => s.info.id === row.session);
    return own ? [{ row, own, session: nowIn(own, sessions) }] : [];
  });
  const here = new Set(there.map(({ row }) => row.session));
  const places = placesIn(there.map(({ row }) => row));
  // Until main has the order without one that closed, what a row says of it no longer holds.
  const lasting = (row: LandingRow) => (namedIn(row.why).every((id) => here.has(id)) ? row : { ...row, why: null });
  return there.map(({ row, own, session }) => ({
    ...lineOf(lasting(row), session, landing, places),
    session: own,
  }));
}

function lineOf(
  row: LandingRow,
  session: SessionSnapshot,
  landing: Landing,
  places: Places,
): Omit<LandingLine, "session"> {
  const blocks = blocksOf(row, session, landing, places);
  const done = saysDone(session);
  // One that isn't done has nothing to push only for now.
  const left = leftOf(row.why?.is === "nothing" && !done ? { ...row, why: null } : row, landing);
  const held = blocks.length > 0 || row.why === null ? "other" : null;
  return {
    now: session,
    why: [done ? null : taskOf(session.info), whyWords(row, places)].filter(Boolean).join(" · "),
    badges: badgesOf(row, blocks, landing),
    held: done ? held : "done",
    ...{ toPush: left.push, toOpen: left.open },
    ...{ pushedAt: row.pushed?.at ?? null, openedAt: row.pull?.at ?? null },
    failed: row.failed,
  };
}

const branches = (n: number) => (n === 1 ? "1 branch" : `${n} branches`);
const pullRequests = (n: number) => `${counted(n, "pull request")} in Azure DevOps`;

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What has been done, and when; null for nothing. */
function doneWords(lines: readonly LandingLine[], now: number): string | null {
  const pushed = lines.filter((l) => l.pushedAt !== null).length;
  const opened = lines.filter((l) => l.openedAt !== null).length;
  const times = lines.map((l) => Math.max(l.pushedAt ?? 0, l.openedAt ?? 0)).filter((at) => at > 0);
  if (times.length === 0) return null;
  const did = [pushed > 0 && `pushed ${branches(pushed)}`, opened > 0 && `opened ${pullRequests(opened)}`];
  // You can have moved a session since.
  const inOrder = times.length > 1 && times.every((at, i) => at >= (times[i - 1] ?? 0));
  const at = clockTime(Math.max(...times), now);
  return `${upper(did.filter(Boolean).join(" and "))} at ${at}${inOrder ? ", in this order" : ""}.`;
}

/** What Push in this order will do or has done; `now` is the time, for when that was. */
export function pushWords({ to, pushing, problem }: Landing, lines: readonly LandingLine[], now: number): string {
  if (pushing !== undefined) return "Pushing in this order.";
  if (problem !== undefined) return "Nothing can be pushed until git can tell the order.";
  if (to === null) return "There is nowhere to push to: the repository has no remote named origin.";
  const toPush = lines.filter((l) => l.toPush).length;
  const toOpen = lines.filter((l) => l.toOpen).length;
  const left = lines.filter((l) => l.toPush || l.toOpen).length;
  if (left === 0) return doneWords(lines, now) ?? "Nothing is left to push.";
  const what = lines.some((l) => l.pushedAt !== null) ? `the ${branches(toPush)} left` : branches(toPush);
  const does = [toPush > 0 && `pushes ${what}`, toOpen > 0 && `opens ${pullRequests(toOpen)}`];
  const push = `${upper(does.filter(Boolean).join(" and "))}${left > 1 ? ", in this order" : ""}.`;
  if (lines.some((l) => l.held === "done")) return `${push} It waits until every session is done.`;
  return lines.some((l) => l.held) ? `${push} It waits until nothing is in the way of any session.` : push;
}
