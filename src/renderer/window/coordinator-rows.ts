import type { SessionSnapshot } from "../session/session-views.js";
import { counted, folderName, shortPath } from "./sessions.js";
import type { SessionEntry } from "./Window.js";

// Not in the overview's words, which load with a coordinator's view: the rows are in the window's first paint.

/** Whether a session stopped by itself, so that you have to start it again: its process ended, or Claude Code in it. */
export const stoppedAlone = ({ stoppedAt, error }: SessionSnapshot["info"]) =>
  stoppedAt !== undefined && error !== undefined;

/** What decides a coordinator's words. */
interface CoordinatorNow {
  /** Its row as any session's: what its own process, card or turn says. Its ring is an error when it stopped by itself. */
  own: SessionEntry;
  /** How many sessions its proposal that waits would start, or null. */
  proposes: number | null;
  /**
   * The sessions it started, wherever they stand in the sidebar, whether a remote has each one's branch, if known, and
   * whether its pull request is open.
   * One that `stopped` has an error for a ring when it did by itself.
   */
  its: readonly (Pick<SessionEntry, "ring"> & {
    pushed: boolean | undefined;
    toPush?: boolean;
    pullOpen?: boolean;
    stopped?: boolean;
    conflicts?: boolean;
  })[];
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
  asks = false,
}: CoordinatorNow): Pick<SessionEntry, "ring" | "status" | "age"> {
  // The window keeps the cards of a process that ended, so before its proposal.
  if (own.status === "Stopped") {
    const on = its.filter((s) => !s.stopped).length;
    if (on === 0) return own;
    return { ring: own.ring, status: `Stopped · ${sessionCount(on)} ${on === 1 ? "keeps" : "keep"} running` };
  }
  if (own.stopped) return own;
  if (proposes !== null) return { ring: "waiting", status: `Proposes ${sessionCount(proposes)}` };
  const conflicts = its.filter((s) => s.conflicts).length;
  if (asks && conflicts > 0) return { ring: "waiting", status: `${conflicts} would conflict · asks you` };
  if (its.length === 0 || own.ring === "waiting") return own;
  return itsStatus(its, own.ring === "working");
}

/** What of its sessions' work no remote has, once all are done, else how many of their pull requests are open. */
function pushedWords(its: CoordinatorNow["its"]): string | false {
  if (its.every((s) => s.pushed === false)) return "nothing pushed";
  const left = its.filter((s) => s.toPush).length;
  if (left > 0) return `${left} not pushed`;
  const open = its.filter((s) => s.pullOpen).length;
  return open > 0 && `${counted(open, "pull request")} open`;
}

/** How a coordinator's sessions do, and the ring for it; `turning` while the coordinator's own turn runs. */
function itsStatus(its: CoordinatorNow["its"], turning: boolean): Pick<SessionEntry, "ring" | "status"> {
  const stopped = its.filter((s) => s.stopped).length;
  const count = (ring: SessionEntry["ring"]) => its.filter((s) => s.ring === ring && !s.stopped).length;
  const [asks, working, done, idle] = [count("waiting"), count("working"), count("done"), count("idle")];
  const allDone = done === its.length;
  const asking = asks > 0 && `${asks} ${asks === 1 ? "needs" : "need"} you`;
  const parts = [
    asking || (!allDone && stopped === 0 && sessionCount(its.length)),
    stopped > 0 && `${stopped} stopped`,
    working > 0 && `${working} working`,
    done > 0 && `${done} done`,
    idle > 0 && `${idle} idle`,
    allDone && pushedWords(its),
  ];
  const resting = allDone ? "done" : "idle";
  const going = working > 0 || turning ? "working" : resting;
  // Only you can start one again, so it comes before what works.
  const yours = its.some((s) => s.ring === "error") ? "error" : going;
  return {
    ring: asking ? "waiting" : yours,
    status: parts.filter(Boolean).join(" · "),
  };
}

const sessionCount = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

/**
 * The row of a session the coordinator in `home` started: the repository and its branch in place of its worktree's
 * path, a passed check in few words, since the row is narrower, and why it stopped, since its coordinator can't start it.
 */
function startedRow(row: SessionEntry, home: string, info: SessionSnapshot["info"]): SessionEntry {
  const repository = folderName(home);
  const branch = info.branch?.name;
  const there = { ...row, path: branch ? `${repository} @ ${branch}` : repository, project: shortPath(home) };
  const { checked, age: _, ...rest } = there;
  if (ringIn(row, info) === "error") {
    const why = info.state === "stopped" && info.exitCode === undefined ? "it didn't start" : "its process ended";
    return { ...rest, ring: "error", status: `Stopped · ${why}` };
  }
  if (checked?.tests === "passed") return { ...rest, status: `${row.status} · tests ran, ${checked.count} passed` };
  if (checked?.tests === "ran") return { ...rest, status: `${row.status} · tests ran` };
  return there;
}

/** A row's ring, an error on one that stopped by itself. */
const ringIn = (row: SessionEntry, info: SessionSnapshot["info"]): SessionEntry["ring"] =>
  row.status === "Stopped" && stoppedAlone(info) ? "error" : row.ring;

/** The rows with each coordinator's saying how its sessions do, and each session it started saying where it works. */
export function coordinatorRows(
  rows: readonly SessionEntry[],
  sessions: readonly Pick<SessionSnapshot, "info" | "proposes" | "card">[],
): SessionEntry[] {
  const byId = new Map(sessions.map((s) => [s.info.id, s]));
  return rows.map((row) => {
    const { info, proposes = null, card } = byId.get(row.id) ?? {};
    const home = info?.startedBy === undefined ? undefined : byId.get(info.startedBy)?.info.cwd;
    if (info && home !== undefined) return startedRow(row, home, info);
    if (!info || !row.coordinator) return row;
    const its = rows.flatMap((other) => {
      const { id, status, earlierPhases = [] } = other;
      // One you ran as phases goes on in the newest phase's session, on whose row it is.
      const phases = [id, ...earlierPhases.map((e) => e.id)].map((phase) => byId.get(phase)?.info);
      const started = phases.find((s) => s?.startedBy === row.id);
      const stopped = status === "Stopped";
      return started
        ? [
            {
              ring: ringIn(other, byId.get(id)?.info ?? started),
              ...{ stopped, pushed: started.branch?.pushed, toPush: Boolean(byId.get(id)?.info.workLeft?.commits) },
              pullOpen: started.pullOpen === true,
              conflicts: started.wouldConflict !== undefined,
            },
          ]
        : [];
    });
    const { age: _, ...rest } = row;
    const { ring, status, age } = coordinatorStatus({
      ...{ own: { ...row, ring: ringIn(row, info) }, proposes, its },
      asks: card?.kind === "question",
    });
    return { ...rest, ring, status, ...(age === undefined ? {} : { age }) };
  });
}
