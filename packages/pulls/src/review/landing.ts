// Where a comment's lines are after a newer push: a review is written on one push and posted on another when someone
// pushed in between, and a line number alone would put it on other code.

import type { FileDiff, Hunk } from "@moonvane/core/diff";
import type { PushRange } from "./pushes.js";

/** The lines a comment is on, on the new side. */
export type Lines = { path: string; line: number; end?: number };

/** The line's number after `file`'s changes, or null when they changed the line or took it away. */
function lineAfter(file: FileDiff, line: number): number | null {
  let moved = 0;
  for (const h of file.hunks) {
    // Git gives a hunk without old lines the number of the line before it, which stays where it is.
    if (line < h.oldStart || (h.oldLines === 0 && line === h.oldStart)) break;
    if (line < h.oldStart + h.oldLines) return h.lines.find((l) => l.old === line)?.new ?? null;
    moved += h.newLines - h.oldLines;
  }
  return line + moved;
}

/**
 * Where `at` is after the pushes `files` tell of (the diff from the push it was written on to the latest), in a renamed
 * file too. Null when one of its lines changed or is gone, or when something was put between them.
 */
export function landingOf(files: readonly FileDiff[], at: Lines): Lines | null {
  const file = files.find((f) => f.status !== "added" && (f.oldPath ?? f.path) === at.path);
  if (!file) return at;
  if (file.status === "deleted" || file.binary) return null;
  const last = at.end ?? at.line;
  const first = lineAfter(file, at.line);
  if (first === null) return null;
  for (let line = at.line + 1; line <= last; line += 1)
    if (lineAfter(file, line) !== first + line - at.line) return null;
  return { path: file.path, line: first, ...(at.end === undefined ? {} : { end: first + last - at.line }) };
}

/** Whether a pull request's changes show these lines, changed or beside a change, on the old side for `removed` ones. */
export function isShown(files: readonly FileDiff[], at: Lines, removed: boolean): boolean {
  const side = removed ? "old" : "new";
  const has = (hunk: Hunk, line: number) => hunk.lines.some((l) => l[side] === line);
  const file = files.find((f) => f.path === at.path);
  return file?.hunks.some((h) => has(h, at.line) && has(h, at.end ?? at.line)) ?? false;
}

/**
 * What was pushed since a review was written: the latest push's commit, who made it, the commits' subject lines, the
 * pushes to compare, and where each comment lands, in the order they were sent (null: its line changed or is gone).
 * `quoted`: which of them go in the review's own text, on GitHub, which takes comments only on lines it shows.
 */
export type Newer = {
  head: string;
  by: string;
  commits: string[];
  range: PushRange;
  landings: (Lines | null)[];
  quoted?: boolean[];
};
