// The lines a comment on a pull request is about, out of the pull request's changes.

import type { FileDiff } from "@moonvane/core";

/** How many lines show over the one a comment is on, and under it. */
const BESIDE = 2;

/** One line of code; `it` is the one the comment is on. */
export type CodeLine = { n: number; text: string; it: boolean };

const cutTo = (lines: readonly Omit<CodeLine, "it">[], line: number): CodeLine[] | null => {
  const at = lines.findIndex(({ n }) => n === line);
  if (at < 0) return null;
  return lines.slice(Math.max(0, at - BESIDE), at + BESIDE + 1).map((l) => ({ ...l, it: l.n === line }));
};

/**
 * Line `line` of a changed file with those beside it, as the file is now, or as it was for a comment on a line that the
 * pull request `removed`. Null for a line the changes don't show.
 */
export function around({ hunks }: Pick<FileDiff, "hunks">, line: number, removed: boolean): CodeLine[] | null {
  for (const hunk of hunks) {
    const side = hunk.lines.flatMap((l) => {
      const n = removed ? l.old : l.new;
      return n === undefined ? [] : [{ n, text: l.text }];
    });
    const found = cutTo(side, line);
    if (found) return found;
  }
  return null;
}

/** The same out of the whole file. */
export const aroundIn = (file: readonly string[], line: number): CodeLine[] | null =>
  cutTo(
    file.map((text, i) => ({ n: i + 1, text })),
    line,
  );
