// Changing lines yourself in a session's review (LD14): which lines the field takes, the hunk your words are saved as,
// and the colours the lines keep while you type.

import type { FileDiff, Hunk, DiffLine as Line } from "@moonvane/core";
import type { Token } from "../code/highlight.js";
import { lastLine, type Spot } from "./comments.js";

/** The lines of the file now being changed, and where in them the cursor was: a line's number, and a place in it. */
export type Editing = { path: string; line: number; end?: number; removed: false; caret: Caret };
export type Caret = { line: number; column: number };

/** How many lines around the ones you change are read with them, so git finds their place in the file. */
const AROUND = 3;

/**
 * The lines changed from `at`: the ones it names, or with `run` all the added lines around it, which were written
 * together. Null for removed lines and for a file with no text to change.
 */
export function linesToEdit(file: FileDiff, at: Spot, column: number, run: boolean): Editing | null {
  if (at.removed || file.status === "deleted" || file.binary) return null;
  const added = new Set(
    run ? file.hunks.flatMap((h) => h.lines.flatMap((l) => (l.kind === "add" ? [l.new] : []))) : [],
  );
  let line = at.line;
  let end = lastLine(at);
  if (added.has(line)) {
    while (added.has(line - 1)) line--;
    while (added.has(end + 1)) end++;
  }
  const lines = { path: at.path, line, ...(end > line && { end }), removed: false } as const;
  return { ...lines, caret: { line: at.line, column } };
}

/** `lines` as the field shows them: a Windows line end leaves a \r on each, which the field would drop. */
export const asText = (lines: readonly string[]): string => lines.map((l) => l.replace(/\r$/, "")).join("\n");

/** Your `text` in the place of the lines at `at`, in the file as you read it: empty, it takes them away. */
export function editHunk(whole: readonly string[], at: Editing, text: string): Hunk {
  const from = at.line - 1;
  const to = lastLine(at);
  const was = whole.slice(from, to);
  const returns = (line: string | undefined) => (line?.endsWith("\r") ? "\r" : "");
  const words = text === "" ? [] : text.split("\n");
  // The file's last line can end otherwise than the rest.
  const is = words.map((w, i) => w + returns(i === words.length - 1 ? was.at(-1) : whole[0]));
  const start = Math.max(0, from - AROUND);
  const [before, after] = [whole.slice(start, from), whole.slice(to, to + AROUND)];
  const as = (kind: Line["kind"], lines: readonly string[]) => lines.map((l): Line => ({ kind, text: l }));
  const around = before.length + after.length;
  return {
    oldStart: start + 1,
    oldLines: was.length + around,
    newStart: start + 1,
    newLines: is.length + around,
    section: "",
    lines: [...as("context", before), ...as("del", was), ...as("add", is), ...as("context", after)],
  };
}

/** The place in the field's text that `caret` is, and the other way round. */
export const placeIn = (text: string, at: Editing): number => {
  const before = text.split("\n").slice(0, at.caret.line - at.line);
  return Math.min(before.reduce((n, l) => n + l.length + 1, 0) + at.caret.column, text.length);
};
export const caretAt = (text: string, place: number, at: Editing): Caret => {
  const before = text.slice(0, place).split("\n");
  return { line: at.line + before.length - 1, column: before.at(-1)?.length ?? 0 };
};

/** The first `n` characters of `tokens`, and the rest of them. */
function cut(tokens: readonly Token[], n: number): [Token[], Token[]] {
  const [head, tail]: [Token[], Token[]] = [[], []];
  let left = n;
  for (const t of tokens) {
    if (left > 0) head.push({ ...t, text: t.text.slice(0, left) });
    if (left < t.text.length) tail.push({ ...t, text: t.text.slice(Math.max(0, left)) });
    left -= t.text.length;
  }
  return [head, tail];
}

/**
 * `text`'s lines in the colours they had in `was`, until its own have come: what you just typed goes on in the colour it
 * stands after, and nothing else blinks.
 */
export function carryColours(was: { text: string; lines: readonly (readonly Token[])[] }, text: string): Token[][] {
  const most = Math.min(was.text.length, text.length);
  let same = 0;
  while (same < most && was.text[same] === text[same]) same++;
  let after = 0;
  while (after < most - same && was.text.at(-1 - after) === text.at(-1 - after)) after++;
  const all = was.lines.flatMap((l, i) => (i === 0 ? l : [{ text: "\n" }, ...l]));
  const [head] = cut(all, same);
  const [, tail] = cut(all, was.text.length - after);
  const typed = { ...head.at(-1), text: text.slice(same, text.length - after) };
  const lines: Token[][] = [[]];
  for (const t of [...head, typed, ...tail])
    t.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== "") lines.at(-1)?.push({ ...t, text: part });
    });
  return lines;
}
