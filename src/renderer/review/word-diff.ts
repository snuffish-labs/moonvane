// Which words changed inside a changed line (plan CV2, board D): a removed line and the added line that replaces it
// are compared word by word, and the words not in both are marked.

import type { DiffLine as Line } from "@moonvane/core";
import type { Token } from "./highlight.js";

/** Characters `from` up to `to` of a line. */
export type Range = { from: number; to: number };

const WORDS = /\w+|\s+|[^\w\s]/g;

// Below this share of unchanged characters the lines are rewritten, not edited: marking nearly all of both helps no one.
const ALIKE = 0.4;

// Past this many word pairs a line is too long to compare at typing speed; it is shown without marks.
const MOST_PAIRS = 40_000;

/** Which words (or lines) of `a` and of `b` are in their longest common run of them, by index. */
export function commonWords(a: string[], b: string[]): { keptA: Set<number>; keptB: Set<number> } {
  // Lengths from the end, then one walk from the start.
  const width = b.length + 1;
  const len = new Int32Array((a.length + 1) * width);
  const at = (i: number, j: number) => len[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const keptA = new Set<number>();
  const keptB = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keptA.add(i++);
      keptB.add(j++);
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return { keptA, keptB };
}

/** The changed ranges of `before` and `after`, word by word; null when the lines have too little in common to pair. */
export function changedWords(before: string, after: string): { before: Range[]; after: Range[] } | null {
  const a = before.match(WORDS) ?? [];
  const b = after.match(WORDS) ?? [];
  if (a.length * b.length > MOST_PAIRS) return null;
  const { keptA, keptB } = commonWords(a, b);
  const same = [...keptA].reduce((n, i) => n + (a[i]?.length ?? 0), 0);
  if (same < ALIKE * Math.max(before.length, after.length)) return null;
  return { before: rangesOf(a, keptA), after: rangesOf(b, keptB) };
}

/** The runs of words not kept, as character ranges, without the spaces at their ends. */
function rangesOf(words: string[], kept: Set<number>): Range[] {
  const out: Range[] = [];
  let at = 0;
  words.forEach((w, i) => {
    const last = out.at(-1);
    if (!kept.has(i)) {
      if (last && last.to === at) last.to += w.length;
      else out.push({ from: at, to: at + w.length });
    }
    at += w.length;
  });
  const text = words.join("");
  return out
    .map((r) => {
      const run = text.slice(r.from, r.to);
      return { from: r.from + (run.length - run.trimStart().length), to: r.to - (run.length - run.trimEnd().length) };
    })
    .filter((r) => r.to > r.from);
}

/**
 * The marks of a hunk's lines: each run of removed lines followed by added lines is paired line by line, as far as
 * the shorter run goes. Lines left over, or too unlike their pair, get none.
 */
export function marksOf(lines: readonly Line[]): Map<Line, Range[]> {
  const marks = new Map<Line, Range[]>();
  const runOf = (from: number, kind: Line["kind"]) => {
    let to = from;
    while (lines[to]?.kind === kind) to++;
    return to;
  };
  for (let i = 0; i < lines.length; ) {
    const d = runOf(i, "del");
    const e = runOf(d, "add");
    if (d > i && e > d) {
      lines.slice(i, d).forEach((del, k) => {
        const add = lines[d + k];
        const changed = add ? changedWords(del.text, add.text) : null;
        if (!add || !changed) return;
        marks.set(del, changed.before);
        marks.set(add, changed.after);
      });
    }
    i = Math.max(e, i + 1);
  }
  return marks;
}

type Piece = Token & { marked: boolean; picked?: true };

const holds = (r: Range, at: number) => r.from <= at && at < r.to;

/** The places to cut `text`, which starts at `at` in its line, so no piece crosses the edge of a range. */
function cutsOf(text: string, at: number, ranges: readonly Range[]): number[] {
  const edges = ranges.flatMap((r) => [r.from - at, r.to - at]).filter((p) => p > 0 && p < text.length);
  return [...new Set([0, ...edges, text.length])].sort((x, y) => x - y);
}

/** A line's tokens cut at its marks and at `pick`, each piece saying whether it is marked and whether it is picked. */
export function marked(tokens: readonly Token[], ranges: readonly Range[], pick: Range | null = null): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const t of tokens) {
    const cuts = cutsOf(t.text, at, pick ? [...ranges, pick] : ranges);
    for (const [k, to] of cuts.slice(1).entries()) {
      const from = cuts[k] ?? 0;
      const place = at + from;
      out.push({
        ...t,
        text: t.text.slice(from, to),
        marked: ranges.some((r) => holds(r, place)),
        ...(pick && holds(pick, place) ? { picked: true } : {}),
      });
    }
    at += t.text.length;
  }
  return out;
}

/** The pieces in runs, marked and not by turns, so changed words in a row share one mark. */
export function runsOf(pieces: readonly Piece[]): Piece[][] {
  const runs: Piece[][] = [];
  for (const piece of pieces) {
    const run = runs.at(-1);
    if (run?.[0]?.marked === piece.marked) run.push(piece);
    else runs.push([piece]);
  }
  return runs;
}
