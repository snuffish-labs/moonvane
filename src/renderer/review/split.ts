import type { DiffLine as Line } from "@moonvane/core";

/** One row of a split diff: the old side's line and the new side's; a context line is the same line on both. */
export type SplitRow = { left: Line | null; right: Line | null };

/**
 * A hunk's lines side by side: each run of removed lines pairs with the run of added lines after it, row by row, and
 * the longer run's rest faces an empty side.
 */
export function splitRows(lines: readonly Line[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let dels: Line[] = [];
  let adds: Line[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++)
      rows.push({ left: dels[i] ?? null, right: adds[i] ?? null });
    dels = [];
    adds = [];
  };
  for (const l of lines) {
    if (l.kind === "context") {
      flush();
      rows.push({ left: l, right: l });
    } else if (l.kind === "del") {
      // A removal after additions starts a new change, as git would show it.
      if (adds.length) flush();
      dels.push(l);
    } else adds.push(l);
  }
  flush();
  return rows;
}
