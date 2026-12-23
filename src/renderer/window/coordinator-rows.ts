import type { SessionSnapshot } from "../session/session-views.js";
import { folderName, shortPath } from "./sessions.js";
import type { SessionEntry } from "./Window.js";

/** What decides a coordinator's words. */
interface CoordinatorNow {
  /** Its row as any session's: what its own process, card or turn says. */
  own: SessionEntry;
  /** How many sessions its proposal that waits would start, or null. */
  proposes: number | null;
  /** The sessions it started, wherever they stand in the sidebar, and whether a remote has each one's branch, if known. */
  its: readonly (Pick<SessionEntry, "ring"> & { pushed: boolean | undefined })[];
}

/**
 * What a coordinator's row and the status bar say: how its sessions do, the most urgent first. Its own words while it
 * has none, waits for you or doesn't run, which its sessions don't tell; its own turn shows in the ring.
 */
export function coordinatorStatus({
  own,
  proposes,
  its,
}: CoordinatorNow): Pick<SessionEntry, "ring" | "status" | "age"> {
  // The window keeps the cards of a process that ended, so before its proposal.
  if (own.stopped || own.status === "Stopped") return own;
  if (proposes !== null) return { ring: "waiting", status: `Proposes ${sessionCount(proposes)}` };
  if (its.length === 0 || own.ring === "waiting") return own;
  return itsStatus(its, own.ring === "working");
}

/** How a coordinator's sessions do, and the ring for it; `turning` while the coordinator's own turn runs. */
function itsStatus(its: CoordinatorNow["its"], turning: boolean): Pick<SessionEntry, "ring" | "status"> {
  const count = (ring: SessionEntry["ring"]) => its.filter((s) => s.ring === ring).length;
  const [asks, working, done, idle] = [count("waiting"), count("working"), count("done"), count("idle")];
  const allDone = done === its.length;
  const unpushed = allDone && its.every((s) => s.pushed === false);
  const asking = asks > 0 && `${asks} ${asks === 1 ? "needs" : "need"} you`;
  const parts = [
    asking || (!allDone && sessionCount(its.length)),
    working > 0 && `${working} working`,
    done > 0 && `${done} done`,
    idle > 0 && `${idle} idle`,
    unpushed && "nothing pushed",
  ];
  const resting = allDone ? "done" : "idle";
  return {
    ring: asking ? "waiting" : working > 0 || turning ? "working" : resting,
    status: parts.filter(Boolean).join(" · "),
  };
}

const sessionCount = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

/**
 * The row of a session the coordinator in `home` started: the repository and its branch in place of its worktree's
 * path, and a passed check in few words, since the row is narrower.
 */
function startedRow(row: SessionEntry, home: string, branch: string | undefined): SessionEntry {
  const repository = folderName(home);
  const there = { ...row, path: branch ? `${repository} @ ${branch}` : repository, project: shortPath(home) };
  const { checked, age: _, ...rest } = there;
  if (checked?.tests === "passed") return { ...rest, status: `${row.status} · tests ran, ${checked.count} passed` };
  if (checked?.tests === "ran") return { ...rest, status: `${row.status} · tests ran` };
  return there;
}

/** The rows with each coordinator's saying how its sessions do, and each session it started saying where it works. */
export function coordinatorRows(
  rows: readonly SessionEntry[],
  sessions: readonly Pick<SessionSnapshot, "info" | "proposes">[],
): SessionEntry[] {
  const byId = new Map(sessions.map((s) => [s.info.id, s]));
  return rows.map((row) => {
    const { info, proposes = null } = byId.get(row.id) ?? {};
    const home = info?.startedBy === undefined ? undefined : byId.get(info.startedBy)?.info.cwd;
    if (home !== undefined) return startedRow(row, home, info?.branch?.name);
    if (!row.coordinator) return row;
    const its = rows.flatMap(({ id, ring, earlierPhases = [] }) => {
      // One you ran as phases goes on in the newest phase's session, on whose row it is.
      const phases = [id, ...earlierPhases.map((e) => e.id)].map((phase) => byId.get(phase)?.info);
      const started = phases.find((s) => s?.startedBy === row.id);
      return started ? [{ ring, pushed: started.branch?.pushed }] : [];
    });
    const { age: _, ...rest } = row;
    const { ring, status, age } = coordinatorStatus({ own: row, proposes, its });
    return { ...rest, ring, status, ...(age === undefined ? {} : { age }) };
  });
}
