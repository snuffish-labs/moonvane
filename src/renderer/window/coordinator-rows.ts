import { startedInOf } from "../../shared/folders.js";
import { isCounted, isToPush, type WayOut, worksOf } from "../../shared/landing.js";
import { heldByWindow, type Limits, spentUpBy, waitsFor } from "../../shared/limits.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { counted, repositoryAt, shortPath } from "./sessions.js";
import type { SessionEntry } from "./Window.js";

// Not in the overview's words, which load with a coordinator's view: the rows are in the window's first paint.

/** Whether a session stopped by itself, so that you have to start it again: its process ended, or Claude Code in it. */
export const stoppedAlone = ({ stoppedAt, error }: SessionSnapshot["info"]) =>
  stoppedAt !== undefined && error !== undefined;

/** Whether a queued session couldn't start at its turn, so that you have to have it try again. */
export const cannotStart = ({ state, error }: SessionSnapshot["info"]) => state === "queued" && error !== undefined;

/** Whether a session failed, which its ring says only under a coordinator. */
export const hasFailed = (info: SessionSnapshot["info"]) => stoppedAlone(info) || cannotStart(info);

/** What decides a coordinator's words. */
interface CoordinatorNow {
  /** Its row as any session's: what its own process, card or turn says. Its ring is an error when it stopped by itself. */
  own: SessionEntry;
  /** How many sessions its proposal that waits would start, or null. */
  proposes: number | null;
  /**
   * The sessions it started, wherever they stand in the sidebar, whether a remote has each one's branch, if known, and
   * where its work is on its way out.
   * One that `stopped` has an error for a ring when it did by itself, and a `queued` one when it couldn't start.
   */
  its: readonly (Pick<SessionEntry, "ring"> & {
    pushed: boolean | undefined;
    toPush?: boolean;
    out?: WayOut | undefined;
    stopped?: boolean;
    queued?: boolean;
    conflicts?: boolean;
  })[];
  /** The 5-hour window while it alone keeps one of them from starting. */
  paused?: Limits["window"];
  /** What it and they spent today, once that is all they may. */
  spent?: number | null;
  /** It has a question of its own for you, on a card. */
  asks?: boolean;
}

/**
 * What a coordinator's row and the status bar say: how its sessions do, the most urgent first. Its own words while it
 * has none, waits for you or starts, which its sessions don't tell; its own turn shows in the ring. A stopped one says
 * how many of its sessions go on without it.
 */
export function coordinatorStatus({
  own,
  proposes,
  its,
  paused,
  spent = null,
  asks = false,
}: CoordinatorNow): Pick<SessionEntry, "ring" | "status" | "age"> {
  // The window keeps the cards of a process that ended, so before its proposal.
  if (own.status === "Stopped") {
    const on = its.filter((s) => !s.stopped && !s.queued).length;
    if (on === 0) return own;
    return { ring: own.ring, status: `Stopped · ${sessionCount(on)} ${on === 1 ? "keeps" : "keep"} running` };
  }
  if (own.stopped) return own;
  if (proposes !== null) return { ring: "waiting", status: `Proposes ${sessionCount(proposes)}` };
  const conflicts = its.filter((s) => s.conflicts).length;
  if (asks && conflicts > 0) return { ring: "waiting", status: `${conflicts} would conflict · asks you` };
  if (own.ring === "waiting") return own;
  if (its.length === 0) return aloneStatus(own, spent);
  return itsStatus(its, own.ring === "working", spent === null ? paused && windowWords(paused) : spentWords(spent));
}

/** What of its sessions' work no remote has, once all are done, else what lacks a pull request, else how many are open. */
function pushedWords(all: CoordinatorNow["its"]): string | false {
  const its = all.filter((s) => isCounted(s.out));
  if (its.length === 0) return false;
  if (its.every((s) => s.pushed === false)) return "nothing pushed";
  const left = its.filter((s) => s.toPush).length;
  if (left > 0) return `${left} not pushed`;
  const toOpen = its.filter((s) => s.out?.next === "open" && s.out.opens).length;
  if (toOpen > 0) return toOpen === its.length ? "no pull request yet" : `${counted(toOpen, "draft")} to open`;
  const open = its.filter((s) => s.out?.pull).length;
  return open > 0 && `${counted(open, "pull request")} open`;
}

/** Until when none of its queued ones starts. */
const windowWords = ({ used, resetsAt }: NonNullable<Limits["window"]>) =>
  `window at ${used}% · on at ${clockTime(resetsAt, Date.now())}`;

const spentWords = (usd: number) => `$${usd} spent today`;

/** What one without sessions says: it can have spent the day's dollars alone, or with ones you archived since. */
const aloneStatus = (own: SessionEntry, spent: number | null): Pick<SessionEntry, "ring" | "status" | "age"> =>
  spent !== null && own.ring === "idle" ? { ring: "idle", status: `Paused · ${spentWords(spent)}` } : own;

const some = (n: number, does: string) => n > 0 && `${n} ${does}`;

/** How a coordinator's sessions do, or what it is `paused` by, and the ring for it; `turning` while its own turn runs. */
function itsStatus(
  its: CoordinatorNow["its"],
  turning: boolean,
  paused: string | null | undefined,
): Pick<SessionEntry, "ring" | "status"> {
  const stopped = its.filter((s) => s.stopped).length;
  const stuck = its.filter((s) => s.queued && s.ring === "error").length;
  const queued = its.filter((s) => s.queued).length - stuck;
  const count = (ring: SessionEntry["ring"]) => its.filter((s) => s.ring === ring && !s.stopped && !s.queued).length;
  const [asks, working, done, idle] = [count("waiting"), count("working"), count("done"), count("idle")];
  const allDone = done === its.length;
  const asking = asks > 0 && `${asks} ${asks === 1 ? "needs" : "need"} you`;
  const parts = [
    asking || (!allDone && stopped + stuck === 0 && sessionCount(its.length)),
    ...[some(stopped, "stopped"), some(stuck, "can't start"), some(working, "working")],
    ...[some(done, "done"), some(idle, "idle"), some(queued, "queued")],
    allDone && pushedWords(its),
  ];
  const resting = allDone ? "done" : "idle";
  const going = working > 0 || turning ? "working" : resting;
  // Only you can start one again, so it comes before what works.
  const yours = its.some((s) => s.ring === "error") ? "error" : going;
  const waits = paused && !asking && !allDone && stopped + stuck === 0;
  return {
    ring: asking ? "waiting" : yours,
    status: waits ? `Paused · ${paused}` : parts.filter(Boolean).join(" · "),
  };
}

const sessionCount = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

/**
 * The row of a session a coordinator started in `home`, one of its folders: the repository and its branch in place of
 * its worktree's path, a passed check in few words, since the row is narrower, and why it stopped, since its coordinator
 * can't start it. A queued one `waits` for something.
 */
function startedRow(row: SessionEntry, home: string, info: SessionSnapshot["info"], waits: string): SessionEntry {
  const there = { ...row, path: repositoryAt(home, info.branch?.name), project: shortPath(home) };
  const { checked, age: _, ...rest } = there;
  if (cannotStart(info)) return { ...rest, ring: "error", status: "Queued · can't start" };
  if (info.state === "queued") return { ...rest, status: `Queued${waits}` };
  if (ringIn(row, info) === "error") {
    return { ...rest, ring: "error", status: `Stopped · ${whyStopped(info)}` };
  }
  if (row.status === "Done" && info.doneAgain) {
    const warns = checked?.tests === "failed" || checked?.tests === "none";
    const committed = info.workLeft?.files === 0 ? " · all committed" : "";
    return warns ? { ...there, status: "Done again" } : { ...rest, status: `Done again${committed}` };
  }
  if (checked?.tests === "passed") return { ...rest, status: `${row.status} · tests ran, ${checked.count} passed` };
  if (checked?.tests === "ran") return { ...rest, status: `${row.status} · tests ran` };
  return there;
}

function whyStopped({ folderGone, state, exitCode }: SessionSnapshot["info"]): string {
  if (folderGone) return "its folder is gone";
  return state === "stopped" && exitCode === undefined ? "it didn't start" : "its process ended";
}

/** A row's ring, an error on one that stopped by itself or couldn't start. */
const ringIn = (row: SessionEntry, info: SessionSnapshot["info"]): SessionEntry["ring"] =>
  (row.status === "Stopped" && stoppedAlone(info)) || cannotStart(info) ? "error" : row.ring;

/** Whether a session takes one of its coordinator's places and runs. */
const takesPlace = ({ state, stoppedAt, done, finished }: SessionSnapshot["info"]) =>
  (state === "running" || state === "starting") && stoppedAt === undefined && !done && !finished;

/** The rows with each coordinator's saying how its sessions do, and each session it started saying where it works. */
export function coordinatorRows(
  rows: readonly SessionEntry[],
  sessions: readonly Pick<SessionSnapshot, "info" | "proposes" | "card">[],
  limits: Limits | null,
): SessionEntry[] {
  const byId = new Map(sessions.map((s) => [s.info.id, s]));
  const infos = sessions.map((s) => s.info);
  /** The first a queued one waits for: how many run, or have a place while they rest, the day's dollars or the window. */
  const waitsOf = ({ id, startedBy: by = "" }: SessionSnapshot["info"]) => {
    const [wait] = limits ? waitsFor(infos, by, id, limits) : [];
    if (wait?.for === "day") return ` · ${spentWords(wait.spent)}`;
    if (wait?.for === "window") return ` · window at ${wait.window.used}%`;
    const placed = worksOf(infos, by).filter(takesPlace);
    // One that rests has its place until it is done, and "running" would hide that.
    const resting = placed.some((s) => rows.find((r) => r.id === s.id)?.ring === "idle");
    return placed.length > 0 ? ` · ${placed.length} ${resting ? "not done" : "running"}` : "";
  };
  return rows.map((row) => {
    const { info, proposes = null, card } = byId.get(row.id) ?? {};
    const by = info?.startedBy === undefined ? undefined : byId.get(info.startedBy)?.info;
    if (info && by) return startedRow(row, startedInOf(info, by), info, waitsOf(info));
    if (!info || !row.coordinator) return row;
    const works = new Set(worksOf(infos, row.id));
    const its = rows.flatMap((other) => {
      const { id, status, earlierPhases = [] } = other;
      // One you ran as phases goes on in the newest phase's session, on whose row it is.
      const phases = [id, ...earlierPhases.map((e) => e.id)].map((phase) => byId.get(phase)?.info);
      // Of one that handed its work on only a card or question of its own counts.
      const counts = other.ring === "waiting" || phases.some((s) => s && works.has(s));
      const started = counts ? phases.find((s) => s?.startedBy === row.id) : undefined;
      const stopped = status === "Stopped";
      const now = byId.get(id)?.info ?? started;
      // What keeps it from being done, such as a file that isn't committed, is no matter for one that stays.
      const isOver = now?.finished && started?.wayOut?.stays;
      return started
        ? [
            {
              ring: isOver && !stopped ? "done" : ringIn(other, byId.get(id)?.info ?? started),
              ...{
                stopped,
                queued: started.state === "queued",
                pushed: started.branch?.pushed,
                toPush: isToPush({ ...byId.get(id)?.info, wayOut: started.wayOut }),
              },
              out: started.wayOut,
              conflicts: started.wouldConflict !== undefined,
            },
          ]
        : [];
    });
    const { age: _, ...rest } = row;
    const { ring, status, age } = coordinatorStatus({
      own: { ...row, ring: ringIn(row, info) },
      proposes,
      its,
      paused: limits && heldByWindow(infos, row.id, limits),
      spent: limits && spentUpBy(infos, row.id, limits),
      asks: card?.kind === "question",
    });
    return { ...rest, ring, status, ...(age === undefined ? {} : { age }) };
  });
}
