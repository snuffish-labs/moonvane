// What a coordinator's Landing says of each session (plan CO14): why it stands where it does, from what git told main,
// and whether it is ready to be pushed.

import {
  isCommitted,
  type Landing,
  type LandingHost,
  type LandingRow,
  leftOf,
  type Why,
} from "../../shared/landing.js";
import { shortName } from "../../shared/session-name.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { counted, nameOf } from "../window/sessions.js";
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

/** Its work is finished, also while only what isn't committed keeps it from being done. */
const isThrough = (session: SessionSnapshot) => saysDone(session) || session.info.finished === true;

/** The files you can commit from its row: all that aren't committed, while nothing works on them. 0 for none. */
function toCommit({ branch, strayed }: LandingRow, { info, ring }: SessionSnapshot): number {
  if (branch === null || strayed || ring === "working" || ring === "waiting") return 0;
  return info.workLeft?.files ?? 0;
}

/** What keeps it from being pushed as it is, the plainest first, beside what its Commit button says. */
function blocksOf(row: LandingRow, session: SessionSnapshot, landing: Landing, places: Places): RowBadge[] {
  const badges: RowBadge[] = [];
  if (session.status === "Stopped") badges.push({ tone: "danger", text: "stopped" });
  else if (!isThrough(session)) badges.push({ tone: "warn", text: "not done" });
  if (row.why?.is === "gone") return [...badges, { tone: "danger", text: "no worktree" }];
  if (row.why?.is === "unread" || session.info.workLeft === null)
    return [...badges, { tone: "warn", text: "couldn't be read" }];
  if (isThrough(session) && !isCommitted(session.info) && toCommit(row, session) === 0)
    badges.push({ tone: "warn", text: "not committed" });
  const clash = clashWords(row, landing.onto, places);
  if (clash) badges.push({ tone: "danger", text: clash });
  const left = leftOf(row, landing);
  if (!left.push && !left.open) return badges;
  // Git named no branch, and it could read the worktree.
  if (row.why && row.branch === null) badges.push({ tone: "danger", text: "no branch" });
  if (row.strayed) badges.push({ tone: "danger", text: "not its branch" });
  return badges;
}

/** Its branch is pushed and has had no pull request, also where MoonVane can't open one. */
const lacksPull = (row: LandingRow) => row.pushed !== undefined && leftOf(row, { pulls: true }).open;

/** Where the pull request of a pushed branch stands. */
function pullBadge(row: LandingRow, landing: Landing): RowBadge {
  if (row.pull?.open) return { tone: "ok", text: row.pull.draft ? "draft open" : "pull request open" };
  if (leftOf(row, landing).open) {
    if (landing.pushing === row.session) return { text: "opening pull request" };
    if (row.failed !== undefined) return { tone: "danger", text: "no pull request" };
  }
  return landing.host !== null && lacksPull(row)
    ? { tone: "warn", text: "pushed, no pull request yet" }
    : { tone: "ok", text: "pushed" };
}

/** Where its push stands, and after it its pull request. */
function pushBadge(row: LandingRow, landing: Landing): RowBadge {
  if (row.pushed) return pullBadge(row, landing);
  if (row.why?.is === "nothing") return { text: "nothing to push" };
  if (landing.pushing === row.session) return { text: "pushing" };
  return row.failed === undefined ? { tone: "ok", text: "ready" } : { tone: "danger", text: "not pushed" };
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
  /** The files its Commit button commits; 0 for no button. */
  files: number;
  /**
   * Something keeps it from being pushed. `files`: only that its work isn't committed, or, with `base`, that it is
   * built on such work, and the others can go without it. `done`: its session isn't, and that keeps them all, as
   * `other` does.
   */
  held: "files" | "base" | "done" | "other" | null;
  /** The button pushes its branch. */
  toPush: boolean;
  /** The button opens its pull request. */
  toOpen: boolean;
  /** When MoonVane pushed it and opened its pull request; null when it didn't. */
  pushedAt: number | null;
  openedAt: number | null;
  /** Its pull request, while that is open. */
  pull: { key: NonNullable<LandingRow["pull"]>["key"]; draft: boolean } | null;
  /** Its branch is pushed and has had none. */
  lacksPull: boolean;
  /** The last push stopped at it, and what git or the host said. */
  failed: string | undefined;
  /** That is only because the repository allows no drafts. */
  noDrafts: boolean;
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
  const lines = there.map(({ row, own, session }) => ({
    ...lineOf(lasting(row), session, landing, places),
    session: own,
  }));
  return waitingOnBase(
    lines,
    there.map(({ row }) => row),
    places,
  );
}

/** The lines, where one whose branch holds work of a session that can't go yet waits for that, unless that work is pushed. */
function waitingOnBase(lines: LandingLine[], rows: readonly LandingRow[], places: Places): LandingLine[] {
  const left = new Set(lines.flatMap((l, i) => (l.held === "files" && !rows[i]?.pushed ? [l.session.info.id] : [])));
  return lines.map((line, i) => {
    const on = (rows[i]?.holds ?? []).filter((id) => left.has(id));
    if (line.held !== null || on.length === 0 || !(line.toPush || line.toOpen)) return line;
    return { ...line, held: "base", badges: [{ tone: "warn", text: `waits for ${places(on)}` }] };
  });
}

function lineOf(
  row: LandingRow,
  session: SessionSnapshot,
  landing: Landing,
  places: Places,
): Omit<LandingLine, "session"> {
  const blocks = blocksOf(row, session, landing, places);
  const done = isThrough(session);
  const files = toCommit(row, session);
  const left = leftOf(row.why?.is === "nothing" && (!done || files > 0) ? { ...row, why: null } : row, landing);
  const why = row.why?.is === "nothing" && files > 0 ? null : whyWords(row, places);
  const clear = files > 0 ? "files" : null;
  const held = blocks.length > 0 || row.why === null ? "other" : clear;
  return {
    now: session,
    why: [done ? null : taskOf(session.info), files > 0 && `${counted(files, "file")} not committed`, why]
      .filter(Boolean)
      .join(" · "),
    badges: files > 0 ? blocks : badgesOf(row, blocks, landing),
    files,
    held: done ? held : "done",
    ...{ toPush: left.push, toOpen: left.open },
    ...{ pushedAt: row.pushed?.at ?? null, openedAt: row.pull?.at ?? null },
    pull: row.pull?.open ? { key: row.pull.key, draft: row.pull.draft } : null,
    lacksPull: lacksPull(row),
    failed: row.failed,
    noDrafts: row.noDrafts === true,
  };
}

/** The sessions a push leaves out, and how many it sends; null while something keeps all of them. */
export function readyIn(lines: readonly LandingLine[]): { leaves: string[]; ready: number } | null {
  if (lines.some((l) => l.held === "done" || l.held === "other")) return null;
  const leaves = lines.flatMap((l) => (l.held === null ? [] : [l.session.info.id]));
  return { leaves, ready: lines.filter((l) => l.held === null && (l.toPush || l.toOpen)).length };
}

/** Whose work isn't committed, and what you can do about it; null when all of it is, or something else is in the way. */
function uncommittedWords(lines: readonly LandingLine[], { host }: Landing): string | null {
  const now = readyIn(lines);
  const n = lines.filter((l) => l.files > 0).length;
  if (!now || n === 0) return null;
  const all = lines.length === 1 ? "It has" : n === lines.length ? `All ${n} have` : null;
  const has = all ?? `${n} of ${lines.length} ${n === 1 ? "has" : "have"}`;
  if (now.ready === 0) return `${has} work that isn't committed. Commit it here to push it.`;
  const opens = lines.filter((l) => l.held === null && l.toOpen).length;
  const ready = `the ${now.ready} that ${now.ready === 1 ? "is" : "are"} ready`;
  return `${has} work that isn't committed. Commit it here, or push ${ready}${opens > 0 ? `, which opens ${drafts(opens, host)}` : ""}.`;
}

/** What each host is called, and where in it a pull request is. */
export const HOSTS: Record<LandingHost, { name: string; on: string }> = {
  github: { name: "GitHub", on: "on GitHub" },
  azure: { name: "Azure DevOps", on: "in Azure DevOps" },
};

const branches = (n: number) => (n === 1 ? "1 branch" : `${n} branches`);
const onHost = (host: LandingHost | null) => (host === null ? "" : ` ${HOSTS[host].on}`);
const drafts = (n: number, host: LandingHost | null) => `${counted(n, "draft pull request")}${onHost(host)}`;
const pullRequests = (n: number, host: LandingHost | null) => `${counted(n, "pull request")}${onHost(host)}`;

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the button does next: push, only open pull requests, or what has to be done outside this page for the next step. */
export type Press = "push" | "open" | "sign-in" | "track" | "show" | null;

export function pressOf({ host, pulls, untracked }: Landing, lines: readonly LandingLine[]): Press {
  if (lines.some((l) => l.toPush)) return "push";
  if (lines.some((l) => l.toOpen)) return "open";
  if (host !== null && !pulls && lines.some((l) => l.lacksPull)) return "sign-in";
  if (!lines.some((l) => l.pull)) return null;
  return untracked === undefined ? "show" : "track";
}

/** The button that leads to where you sign in. */
export const signInWords = ({ host }: Landing) => `Sign in to ${host === null ? "" : HOSTS[host].name}`;

/** What the button says. */
export function buttonWords(landing: Landing, lines: readonly LandingLine[]): string {
  const now = readyIn(lines);
  const press = pressOf(landing, lines);
  const toOpen = lines.filter((l) => l.toOpen).length;
  if (press === "show") return "Go to Pull requests";
  if (press === "track") return `Track ${landing.untracked}`;
  if (press === "sign-in") return signInWords(landing);
  if (press !== null && now && now.leaves.length > 0 && now.ready > 0)
    return `${press === "push" ? "Push" : "Open"} the ${now.ready} ready`;
  const draftsOf = `${toOpen} ${toOpen === 1 ? "draft" : "drafts"}`;
  if (press === "open") return lines.some((l) => l.pull) ? `Open the ${toOpen} left` : `Open ${draftsOf}`;
  return toOpen > 0 ? `Push and open ${draftsOf}` : "Push in this order";
}

/** What the button of `line` says that opens all there is left ready for review; null while it is itself held back. */
export function readyWords(line: LandingLine, lines: readonly LandingLine[]): string | null {
  if (line.held !== null || !readyIn(lines)) return null;
  const sent = lines.filter((l) => l.held === null && l.toOpen);
  const does = sent.some((l) => l.toPush) ? "Push and open" : "Open";
  return `${does} ${sent.length > 1 ? `the ${sent.length}` : "it"} ready for review`;
}

/** Under the button: what it leaves alone. */
export function footWords(landing: Landing, lines: readonly LandingLine[]): string | null {
  const press = pressOf(landing, lines);
  if (press === "show" || press === "track" || press === "sign-in") return null;
  const failed = lines.find((l) => l.failed !== undefined && (l.toPush || l.toOpen));
  if (failed)
    return `The button goes on from ${shortName(nameOf(failed.session.info))}. Nothing is pushed or opened twice.`;
  if (press === "open") return "Drafts ask nobody for a review until you publish them.";
  return "The button is the only thing here that sends anything, and it is yours to press.";
}

/** What has been done, and when, also what was pushed since; null for nothing. */
function doneWords(lines: readonly LandingLine[], host: LandingHost | null, now: number): string | null {
  const pushed = lines.filter((l) => l.pushedAt !== null).length;
  const opened = lines.filter((l) => l.openedAt !== null);
  const times = lines.map((l) => (opened.length > 0 ? l.openedAt : l.pushedAt) ?? 0).filter((at) => at > 0);
  if (times.length === 0) return null;
  const last = Math.max(...times);
  // One you published since, or that never was a draft, isn't called one.
  const what = opened.every((l) => l.pull?.draft) ? drafts : pullRequests;
  const did = opened.length > 0 ? `Opened ${what(opened.length, host)}` : `Pushed ${branches(pushed)}`;
  // You can have moved a session since.
  const inOrder = times.length > 1 && times.every((at, i) => at >= (times[i - 1] ?? 0));
  const since = lines.map((l) => l.pushedAt ?? 0).filter((at) => at > last);
  const again = since.length > 0 && ` Pushed ${branches(since.length)} at ${clockTime(Math.max(...since), now)}.`;
  return `${did} at ${clockTime(last, now)}${inOrder ? ", in this order" : ""}.${again || ""}`;
}

/** What is next once nothing is left for the button to send; null for nothing. */
function nextWords(landing: Landing, lines: readonly LandingLine[]): string | null {
  const { host, untracked } = landing;
  const open = lines.flatMap((l) => l.pull ?? []);
  const lacking = lines.filter((l) => l.lacksPull).length;
  const its = lacking === 1 ? "its pull request" : "their pull requests";
  const them = open.length === 1 ? "it" : "them";
  switch (pressOf(landing, lines)) {
    case "sign-in":
      return `${noSignIn(host)} Next: sign in, then open ${its} here.`;
    case "track":
      return `Next: track ${untracked}, to follow ${them} in Pull requests.`;
    case "show":
      return open.some((p) => p.draft) ? `Next: check and publish ${them}.` : `Next: follow ${them} in Pull requests.`;
    default:
      return lacking > 0 ? `Next: open ${its} where the repository is, as MoonVane can't there.` : null;
  }
}

/** Azure DevOps can be signed in to and still not reach the repository's organization. */
const noSignIn = (host: LandingHost | null) =>
  host === "azure"
    ? "MoonVane has no sign-in that reaches this organization in Azure DevOps."
    : "MoonVane isn't signed in to GitHub.";

/** What is left where only pull requests are to be opened. */
function toOpenWords(lines: readonly LandingLine[]): string {
  const open = lines.flatMap((l) => l.pull ?? []);
  const toOpen = lines.filter((l) => l.toOpen).length;
  if (open.length === 0)
    return `Pushed ${branches(toOpen)}. Next: ${toOpen === 1 ? "its pull request" : "a pull request for each"}.`;
  const all = open.length + toOpen;
  const what = open.every((p) => p.draft) ? "drafts" : "pull requests";
  return `${open.length} of ${all} ${what} ${open.length === 1 ? "is" : "are"} open. Next: the ${toOpen} that ${toOpen === 1 ? "is" : "are"} left.`;
}

/** What the button will do or has done, and what is next; `now` is the time, for when that was. */
export function pushWords(landing: Landing, lines: readonly LandingLine[], now: number): string {
  const { to, host, pushing, problem } = landing;
  const press = pressOf(landing, lines);
  if (pushing !== undefined) return press === "open" ? "Opening their pull requests." : "Pushing in this order.";
  if (problem !== undefined) return "Nothing can be pushed until git can tell the order.";
  if (to === null) return "There is nowhere to push to: the repository has no remote named origin.";
  const uncommitted = uncommittedWords(lines, landing);
  if (uncommitted) return uncommitted;
  if (press !== "push" && press !== "open") {
    const said = [doneWords(lines, host, now) ?? "Nothing is left to push.", nextWords(landing, lines)];
    return said.filter(Boolean).join(" ");
  }
  const words = press === "open" ? toOpenWords(lines) : willPush(landing, lines);
  if (lines.some((l) => l.held === "done")) return `${words} It waits until every session is done.`;
  return lines.some((l) => l.held) ? `${words} It waits until nothing is in the way of any session.` : words;
}

function willPush({ host, pulls }: Landing, lines: readonly LandingLine[]): string {
  const toPush = lines.filter((l) => l.toPush).length;
  const toOpen = lines.filter((l) => l.toOpen).length;
  const what = lines.some((l) => l.pushedAt !== null) ? `the ${branches(toPush)} left` : branches(toPush);
  const does = [`pushes ${what}`, toOpen > 0 && `opens ${drafts(toOpen, host)}`];
  const left = lines.filter((l) => l.toPush || l.toOpen).length;
  const words = `${upper(does.filter(Boolean).join(" and "))}${left > 1 ? ", in this order" : ""}.`;
  return host === null || pulls ? words : `${words} It opens no pull requests: ${noSignIn(host)}`;
}
