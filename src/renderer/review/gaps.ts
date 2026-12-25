import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import { lastLine, type Spot } from "./comments.js";

/**
 * Unchanged lines a diff leaves out: before hunk `before` (or after the last hunk, when `before` is the hunk count),
 * as line numbers of the file now. `to` is null for the end of the file, whose length is known only once it is read.
 * Lines there are the same on both sides, so the old number is the new one plus `offset`.
 */
export type Gap = { before: number; from: number; to: number | null; offset: number };

/** The gaps a file's hunks leave, in order; none for a file with nothing on both sides to show. */
export function gapsOf(file: FileDiff): Gap[] {
  if (file.binary || file.status === "added" || file.status === "deleted" || file.blob === null) return [];
  const gaps: Gap[] = [];
  let next = { old: 1, new: 1 };
  file.hunks.forEach((h, i) => {
    // An empty side (a hunk that only adds or only removes) names the line before it, not its first line.
    const first = {
      old: h.oldLines === 0 ? h.oldStart + 1 : h.oldStart,
      new: h.newLines === 0 ? h.newStart + 1 : h.newStart,
    };
    if (first.new > next.new) gaps.push({ before: i, from: next.new, to: first.new - 1, offset: next.old - next.new });
    next = { old: first.old + h.oldLines, new: first.new + h.newLines };
  });
  gaps.push({ before: file.hunks.length, from: next.new, to: null, offset: next.old - next.new });
  return gaps;
}

/** The gaps that hide some of the lines a comment is on, counted on its side. */
export function gapsIn(file: FileDiff, at: Spot): Gap[] {
  const line = (n: number, gap: Gap) => (at.removed ? n + gap.offset : n);
  return gapsOf(file).filter((g) => line(g.from, g) <= lastLine(at) && (g.to === null || line(g.to, g) >= at.line));
}

/** A gap's lines, from the file's lines now; an empty list when the file ends where the last hunk does. */
export function gapLines(gap: Gap, lines: readonly string[]): Line[] {
  const to = gap.to ?? lines.length;
  const out: Line[] = [];
  for (let n = gap.from; n <= to; n++)
    out.push({ kind: "context", text: lines[n - 1] ?? "", old: n + gap.offset, new: n });
  return out;
}

/** The lines of a file's gaps that are open, by the hunk each gap is before. */
export type OpenGaps = ReadonlyMap<number, readonly Line[]>;

/** The lines of the gaps before the hunks in `open`, once the file's `lines` are read. */
export const openGaps = (file: FileDiff, open: ReadonlySet<number>, lines: readonly string[] | null): OpenGaps =>
  new Map(lines ? gapsOf(file).flatMap((g) => (open.has(g.before) ? [[g.before, gapLines(g, lines)]] : [])) : []);
