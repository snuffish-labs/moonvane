// The files Claude left as they were, among a session's changes for the answers on them (plan RV5): each holds the lines
// around the comments, and never counts as a change.

import type { FileDiff } from "@moonvane/core";
import { lastLine, type SentComment, type Spot } from "./comments.js";

/** A file among the diffs: `unchanged` says since when nothing in it changed, for one that is there for an answer. */
export type ShownFile = FileDiff & { unchanged?: string };

/** How many lines show on each side of a comment, as git has around a change. */
const AROUND = 3;

/** The lines around the comments, which show at `at`, from first to last and none twice. */
function rangesOf(comments: readonly { of: SentComment; at: Spot }[], last: number): [number, number][] {
  const ranges = comments
    .map(({ of, at }): [number, number] => {
      const end = lastLine(at);
      return [Math.max(1, end - (of.before?.length ?? 1) + 1 - AROUND), Math.min(last, end + AROUND)];
    })
    .sort(([a], [b]) => a - b);
  const apart: [number, number][] = [];
  for (const [from, to] of ranges) {
    const before = apart.at(-1);
    if (before && from <= before[1] + 1) before[1] = Math.max(before[1], to);
    else apart.push([from, to]);
  }
  return apart;
}

/** `path` as it reads `now`, git's `blob`, with the lines around the comments on it. */
export function unchangedFile(
  { path, blob, now }: { path: string; blob: string; now: readonly string[] },
  comments: readonly { of: SentComment; at: Spot }[],
): FileDiff {
  const hunks = rangesOf(comments, now.length).map(([from, to]) => ({
    ...{ oldStart: from, oldLines: to - from + 1, newStart: from, newLines: to - from + 1, section: "" },
    lines: now.slice(from - 1, to).map((text, i) => ({ kind: "context" as const, text, old: from + i, new: from + i })),
  }));
  return { path, status: "modified", binary: false, added: 0, removed: 0, blob, hunks };
}
