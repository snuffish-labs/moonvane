// Where things lie along a file's whole length, for the overview ruler beside the diffs (plan RX16). Everything is in
// line numbers, not pixels, so a folded hunk, a gap or rows not drawn yet hold their place.

import type { FileDiff } from "@moonvane/core";
import { linesOf, type Spot } from "./comments.js";
import { gapsOf } from "./gaps.js";

/** Something on a file's lines to mark: a thread, Claude's suggestion or your draft. */
export type RulerNote = Spot & { kind: "thread" | "suggestion" | "draft" };

/** A mark: the lines it covers, counted along the file, and what hovering it says. */
export type RulerMark = {
  kind: "add" | "del" | "both" | RulerNote["kind"];
  from: number;
  to: number;
  name: string;
};

const WORDS: Record<RulerNote["kind"], string> = {
  thread: "thread",
  suggestion: "Claude's suggestion",
  draft: "your draft",
};

/**
 * The line a spot sits at along the file: its own number, or for a removed line the one its place has now. A deleted
 * file is counted by its old lines, the only ones it has.
 */
function alongOf(file: FileDiff): (line: number, removed: boolean) => number {
  if (file.status === "deleted") return (line) => line;
  const now = new Map<number, number>();
  for (const h of file.hunks) {
    let next = h.newLines === 0 ? h.newStart + 1 : h.newStart;
    for (const l of h.lines) {
      if (l.old !== undefined) now.set(l.old, l.new ?? next);
      if (l.new !== undefined) next = l.new + 1;
    }
  }
  const gaps = gapsOf(file);
  const inGap = (old: number) => gaps.findLast((g) => g.from + g.offset <= old)?.offset ?? 0;
  return (line, removed) => (removed ? (now.get(line) ?? line - inGap(line)) : line);
}

/** How many lines long a file is: `whole` once it is read, else as far as its hunks and marks reach. */
export function lengthOf(file: FileDiff, whole: number | null, marks: readonly RulerMark[]): number {
  // A thread from before a push can be on a line the file no longer has.
  if (whole !== null) return Math.max(1, whole);
  const ends = file.hunks.map((h) =>
    file.status === "deleted" ? h.oldStart + h.oldLines - 1 : h.newStart + h.newLines - 1,
  );
  return Math.max(1, ...ends, ...marks.map((m) => m.to));
}

/** A mark per hunk, over its first to its last changed line, then one per note on the file. */
export function rulerMarks(file: FileDiff, notes: readonly RulerNote[]): RulerMark[] {
  const along = alongOf(file);
  const changes = file.hunks.flatMap((h, i): RulerMark[] => {
    const changed = h.lines.filter((l) => l.kind !== "context");
    const at = changed.map((l) => (l.kind === "add" ? (l.new ?? 0) : along(l.old ?? 0, true)));
    if (at.length === 0) return [];
    const [adds, dels] = [changed.some((l) => l.kind === "add"), changed.some((l) => l.kind === "del")];
    const [from, to] = [Math.min(...at), Math.max(...at)];
    const lines = from === to ? `line ${from}` : `lines ${from}–${to}`;
    return [{ kind: adds && dels ? "both" : adds ? "add" : "del", from, to, name: `change ${i + 1} · ${lines}` }];
  });
  const noted = notes
    .filter((n) => n.path === file.path)
    .map((n): RulerMark => {
      const lines = `${n.end === undefined ? "line" : "lines"} ${linesOf(n)}${n.removed ? ", removed" : ""}`;
      const [from, to] = [along(n.line, n.removed), along(n.end ?? n.line, n.removed)];
      return { kind: n.kind, from, to, name: `${WORDS[n.kind]} · ${lines}` };
    });
  return [...changes, ...noted];
}
