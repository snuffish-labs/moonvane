// Where a review's lines say what ⌘F looks for, read from the diff itself: the page draws only the files near the view.

import type { DiffLine, FileDiff } from "@moonvane/core";
import { gapsOf, type OpenGaps } from "./gaps.js";

/** A place in the diffs' text: a line, by its number on its side as `Place` in Diffs.tsx names it, and a column from 0. */
export type Spot = { path: string; line: number; removed: boolean; from: number };

/** One match: where it starts and ends, and which of its file's shown lines it is on. */
export type Match = Spot & { to: number; nth: number };

/** The lines of each file's open gaps, by path. */
type Gaps = ReadonlyMap<string, OpenGaps>;

/** `query` as literal text, in any case. A regular expression, since lower-casing can change how long a text is. */
const literally = (query: string) => new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "giu");

/** The lines a file shows once it is open, top to bottom: its hunks', and those of its open gaps. */
function linesOf({ path, hunks }: FileDiff, gaps: Gaps): DiffLine[] {
  const open = gaps.get(path);
  return [...hunks.flatMap((h, i) => [...(open?.get(i) ?? []), ...h.lines]), ...(open?.get(hunks.length) ?? [])];
}

/** Whether a file has unchanged lines behind a gap that is closed. */
export const hidesLines = (file: FileDiff, gaps: Gaps): boolean =>
  gapsOf(file).some((g) => !gaps.get(file.path)?.has(g.before));

/** Every match in the lines the diffs show, top to bottom. */
export function matchesIn(files: readonly FileDiff[], gaps: Gaps, query: string): Match[] {
  if (query === "") return [];
  const looked = literally(query);
  const found: Match[] = [];
  for (const file of files)
    for (const [nth, { text, old, new: now }] of linesOf(file, gaps).entries())
      for (const m of text.matchAll(looked)) {
        const at = { path: file.path, line: now ?? old ?? 0, removed: now === undefined, nth };
        found.push({ ...at, from: m.index, to: m.index + m[0].length });
      }
  return found;
}

/** The first of `matches` at or after `spot`, going round the end to the first. */
export function matchFrom(
  files: readonly FileDiff[],
  gaps: Gaps,
  matches: readonly Match[],
  spot: Spot | null,
): number {
  const file = files.findIndex((f) => f.path === spot?.path);
  const here = files[file];
  if (!spot || !here) return 0;
  const lines = linesOf(here, gaps);
  const is = (l: DiffLine) => (l.new === undefined) === spot.removed && (l.new ?? l.old) === spot.line;
  // A line that isn't shown, as in a closed gap, goes on from the first one after it.
  const on = lines.findIndex(is);
  const nth = on >= 0 ? on : lines.findIndex((l) => (l.new ?? 0) > spot.line);
  const from = on >= 0 ? spot.from : 0;
  const after = new Set(files.slice(file + 1).map((f) => f.path));
  const next = matches.findIndex((m) =>
    m.path === spot.path ? nth >= 0 && (m.nth > nth || (m.nth === nth && m.from >= from)) : after.has(m.path),
  );
  return Math.max(0, next);
}
