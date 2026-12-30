// Where a comment you sent shows in the changes as they are now (plan RV4): Claude has often changed the very lines it
// was on.

import type { FileDiff } from "@moonvane/core";
import { lastLine, movedTo, type SentComment, type Spot } from "./comments.js";

/** The file of a comment in the changes, also under the name it had. */
export const fileOf = (c: { path: string }, files: readonly FileDiff[]): FileDiff | undefined =>
  files.find((f) => f.path === c.path) ?? files.find((f) => f.oldPath === c.path);

/** The lines `file` lost that end what `c` was on, by their numbers then. */
function lostEnds({ before = [] }: SentComment, file: FileDiff): number[] {
  if (before.length === 0) return [];
  return file.hunks.flatMap((h) => {
    const old = h.lines.filter((l) => l.kind !== "add");
    return old.flatMap((_, i) => {
      const end = old[i + before.length - 1];
      const isHere = end?.kind === "del" && before.every((text, j) => old[i + j]?.text === text);
      return isHere && end.old !== undefined ? [end.old] : [];
    });
  });
}

const nearest = (lines: readonly number[], to: number): number | undefined =>
  lines.toSorted((a, b) => Math.abs(a - to) - Math.abs(b - to))[0];

/** Where its lines stand in the file now, `now`; undefined when they are gone, or stood on the old side. */
function standsAt(c: SentComment, now: readonly string[]): number | undefined {
  if (c.removed || !c.before || c.before.length === 0) return undefined;
  const end = lastLine(movedTo(c, now));
  const start = end - c.before.length;
  return c.before.every((text, i) => now[start + i] === text) ? end : undefined;
}

/**
 * The line `c` shows under in `file`, which reads `now`: the one it was on where the change took that out, else where it
 * stands now, else where Claude's answer says the change is. Null when none of them is there.
 */
export function placeIn(c: SentComment, file: FileDiff, now: readonly string[]): Spot | null {
  const { path } = file;
  const lost = lostEnds(c, file);
  const on = (line: number, removed: boolean): Spot => ({ path, line, removed });
  if (lost.includes(lastLine(c))) return on(lastLine(c), true);
  const stands = standsAt(c, now);
  if (stands !== undefined) return on(stands, false);
  const old = nearest(lost, lastLine(c));
  if (old !== undefined) return on(old, true);
  const changed = c.answer?.changed.find((at) => at.path === path && at.line <= now.length);
  return changed ? on(changed.line, false) : null;
}
