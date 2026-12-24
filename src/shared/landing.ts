// The order to push a coordinator's sessions in, as main works it out from git and gives it to its Landing page.

/** Why a session stands where it does. A session is named by its id. */
export type Why =
  /** It merges cleanly on the branch the work lands on, after the sessions in `after`. */
  | { is: "clean"; after: string[] }
  /** The same, and nothing else changes anything in the folder `only`, which holds all it changed. */
  | { is: "anywhere"; only: string }
  /** Its branch holds commits of those in `on`, which go before it. */
  | { is: "built-on"; on: string[] }
  /** Its branch holds commits of those in `on`, which an order of yours puts after it. */
  | { is: "before-base"; on: string[] }
  /** It would conflict in `files`: with the sessions in `with`, with the branch itself (`target`), or with neither alone, so only in this place. */
  | { is: "conflict"; with: string[]; target: boolean; files: string[] }
  /** The branch the work lands on has all it holds. */
  | { is: "nothing" }
  /** Its worktree is gone, so there is nothing to read. */
  | { is: "gone" }
  /** Git couldn't read or compare its folder, and what git said. */
  | { is: "unread"; problem: string };

export type LandingRow = {
  /** The session's id. */
  session: string;
  /** The branch checked out in its worktree; null on a detached HEAD, and when the worktree is gone. */
  branch: string | null;
  /** Null when git couldn't say (`Landing.problem`). */
  why: Why | null;
};

export type Landing = {
  /** The branch the work lands on, without the remote's name; null when it couldn't be read. */
  onto: string | null;
  /** You moved a session, so the order is yours. */
  yours: boolean;
  /** In the order to push in. */
  rows: LandingRow[];
  /** Why git couldn't tell how they merge: the rows then stand as they were ordered last, else as they started. */
  problem?: string;
};

/** The session that goes on with the work of `s` in its worktree: the one the newest handoff there started, else itself. */
export function goesOnIn<T extends { cwd: string; state: string; handoff?: { at: number } }>(
  s: T,
  all: readonly T[],
): T {
  // It has no worktree yet, and its folder is its coordinator's.
  if (s.state === "queued") return s;
  const from = (one: T) => (one.cwd === s.cwd && one.handoff?.at) || 0;
  return all.reduce((last, one) => (from(one) > from(last) ? one : last), s);
}

/** Whether everything in a session's folder is committed; not when that couldn't be read. */
export const isCommitted = ({ workLeft }: { workLeft?: { files: number } | null }): boolean =>
  workLeft === undefined || (workLeft !== null && workLeft.files === 0);
