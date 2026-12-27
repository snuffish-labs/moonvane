// Which suggested changes the author has applied (issue 1868): their lines stand in the code now, and a push after the
// comment put them there. Lines that merely read the same, as they did when the comment was written, don't count.

import type { PullIteration, PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { suggestionOf } from "../review/comments.js";
import { stepsInLines } from "./pushed.js";

/** A suggested change that may have been applied: its lines, and the last push when it was written. */
type Suggested = { key: string; path: string; line: number; after: string[]; from: number };

/** What tells a comment from the others on the pull request. */
export const saidKey = (thread: PullThread, comment: { id: number }) => `${thread.id} ${comment.id}`;

/** The suggested changes whose file was pushed to after they were written. Without that, none can have been applied. */
export function maybeApplied(threads: readonly PullThread[], pushes: readonly PullIteration[]): Suggested[] {
  return threads.flatMap((t) => {
    const { path, line, removed } = t;
    if (path === null || line === null || removed) return [];
    return t.comments.flatMap((c) => {
      const after = suggestionOf(c.text)?.after ?? [];
      // A reply can suggest something long after the push its thread was written on.
      const seen = pushes.findLast((p) => Date.parse(p.created) <= Date.parse(c.published))?.id ?? 0;
      const from = Math.max(seen, t.iteration ?? 0);
      if (after.length === 0 || from === 0) return [];
      if (!pushes.some((p) => p.id > from && p.paths.includes(path))) return [];
      return [{ key: saidKey(t, c), path, line: t.from ?? line, after, from }];
    });
  });
}

/**
 * Whether all of its lines stand where the comment is and `since`, the diff from the push it was written on, changed
 * them. `whole`, the diff of the whole pull request, has lines that `since` leaves out.
 */
export function isApplied(
  { path, line, after }: Suggested,
  since: readonly FileDiff[],
  whole: readonly FileDiff[],
): boolean {
  const now = new Map(
    [...whole, ...since]
      .filter((f) => f.path === path)
      .flatMap((f) => f.hunks.flatMap((h) => h.lines.map((l) => [l.new, l.text] as const))),
  );
  const at = { path, from: line, to: line + after.length - 1 };
  return after.every((text, i) => now.get(line + i) === text) && stepsInLines([at], since).size > 0;
}
