// Klådler: what Claude changed in each session, for the Review tab (plan step 6b). Each scope is a diff from a point
// in time: the folder as the session found it, or where its branch left main.

import { branchBase, diffSince, type FileDiff, snapshot } from "./diff.js";

/** Whole session, or Branch vs main. This turn and Since my review come with the turn and review events (6c). */
export type ReviewScope = "session" | "branch";

type Start = { tree: string } | { error: Error };

export class Reviews {
  private sessions = new Map<string, { cwd: string; start: Promise<Start> }>();

  /**
   * Keeps the folder as it is when a session first appears; a restart under the same id keeps the first one. Resolves
   * once it is kept, and never rejects.
   */
  async track(id: string, cwd: string): Promise<void> {
    if (this.sessions.has(id)) return;
    // Held as a result, not a rejected promise: a folder outside git is ordinary, and fails only when asked for a diff.
    const start = snapshot(cwd).then(
      (tree): Start => ({ tree }),
      (err: unknown): Start => ({ error: err instanceof Error ? err : new Error(String(err)) }),
    );
    this.sessions.set(id, { cwd, start });
    await start;
  }

  async diff(id: string, scope: ReviewScope): Promise<FileDiff[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    if (scope === "branch") return diffSince(session.cwd, await branchBase(session.cwd));
    const start = await session.start;
    if ("error" in start) throw start.error;
    return diffSince(session.cwd, start.tree);
  }
}
