// What a coordinator's Landing says of each session (plan CO14): why it stands where it does, from what git told main,
// and whether it is ready to be pushed.

import { isCommitted, type Landing, type LandingRow, type Why } from "../../shared/landing.js";
import type { SessionSnapshot } from "../session/session-views.js";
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

/** What keeps it from being pushed as it is, the plainest first; `ready` when nothing does. */
function badgesOf(row: LandingRow, session: SessionSnapshot, onto: string | null, places: Places): RowBadge[] {
  const badges: RowBadge[] = [];
  if (session.status === "Stopped") badges.push({ tone: "danger", text: "stopped" });
  else if (!saysDone(session)) badges.push({ tone: "warn", text: "not done" });
  if (row.why?.is === "gone") return [...badges, { tone: "danger", text: "no worktree" }];
  if (row.why?.is === "unread" || session.info.workLeft === null)
    return [...badges, { tone: "warn", text: "couldn't be read" }];
  if (saysDone(session) && !isCommitted(session.info)) badges.push({ tone: "warn", text: "not committed" });
  const clash = clashWords(row, onto, places);
  if (clash) badges.push({ tone: "danger", text: clash });
  if (row.why?.is === "nothing") return [...badges, { text: "nothing to push" }];
  // Git named no branch, and it could read the worktree.
  if (row.why && row.branch === null) badges.push({ tone: "danger", text: "no branch" });
  return badges.length === 0 && row.why ? [{ tone: "ok", text: "ready" }] : badges;
}

export type LandingLine = {
  /** The coordinator's own, by which the order knows it. */
  session: SessionSnapshot;
  /** The one that goes on with its work, whose state the row has and which it opens. */
  now: SessionSnapshot;
  why: string;
  badges: RowBadge[];
};

/** The other sessions `why` names. */
const namedIn = (why: Why | null): readonly string[] => {
  if (why?.is === "clean") return why.after;
  if (why?.is === "conflict") return why.with;
  return why?.is === "built-on" || why?.is === "before-base" ? why.on : [];
};

/** The rows of the order, a line for each session that is still there. One that isn't done says first what it does. */
export function linesOf({ rows, onto }: Landing, sessions: readonly SessionSnapshot[]): LandingLine[] {
  const there = rows.flatMap((row) => {
    const own = sessions.find((s) => s.info.id === row.session);
    return own ? [{ row, own, session: nowIn(own, sessions) }] : [];
  });
  const here = new Set(there.map(({ row }) => row.session));
  const places = placesIn(there.map(({ row }) => row));
  // Until main has the order without one that closed, what a row says of it no longer holds.
  const lasting = (row: LandingRow) => (namedIn(row.why).every((id) => here.has(id)) ? row : { ...row, why: null });
  return there.map(({ row, own, session }) => ({ ...lineOf(lasting(row), session, onto, places), session: own }));
}

function lineOf(row: LandingRow, session: SessionSnapshot, onto: string | null, places: Places) {
  return {
    now: session,
    why: [saysDone(session) ? null : taskOf(session.info), whyWords(row, places)].filter(Boolean).join(" · "),
    badges: badgesOf(row, session, onto, places),
  };
}
