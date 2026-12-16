// Klådler: what Claude changed in each session, for the Review tab (plan step 6b). Each scope is a diff from a point
// in time: the folder as the session found it, as it was when the latest turn started, or where its branch left main.

import { branchBase, diffSince, type FileDiff, snapshot } from "./diff.js";

/** This turn, Whole session, or Branch vs main. Since my review comes with the review itself (6c). */
export type ReviewScope = "turn" | "session" | "branch";

type Point = { tree: string } | { error: Error };

// Held as a result, not a rejected promise: a folder outside git is ordinary, and fails only when asked for a diff.
function pointOf(cwd: string): Promise<Point> {
  return snapshot(cwd).then(
    (tree): Point => ({ tree }),
    (err: unknown): Point => ({ error: err instanceof Error ? err : new Error(String(err)) }),
  );
}

export class Reviews {
  private sessions = new Map<string, { cwd: string; start: Promise<Point>; turn?: Promise<Point> }>();

  /**
   * Keeps the folder as it is when a session first appears; a restart under the same id keeps the first one. Resolves
   * once it is kept, and never rejects.
   */
  async track(id: string, cwd: string): Promise<void> {
    if (this.sessions.has(id)) return;
    const start = pointOf(cwd);
    this.sessions.set(id, { cwd, start });
    await start;
  }

  /** Keeps the folder as it is when a turn starts, for This turn. Resolves once it is kept, and never rejects. */
  async turnStarted(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    session.turn = pointOf(session.cwd);
    await session.turn;
  }

  async diff(id: string, scope: ReviewScope): Promise<FileDiff[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    if (scope === "branch") return diffSince(session.cwd, await branchBase(session.cwd));
    // Before its first turn, a session's This turn is everything since it started: nothing Claude did yet.
    const point = await (scope === "turn" ? (session.turn ?? session.start) : session.start);
    if ("error" in point) throw point.error;
    return diffSince(session.cwd, point.tree);
  }
}
