// The keys of a review's file tree (plan FT5): what each does on a row, and where a row is among those beside it.

import { isHolder, type Row } from "./tree.js";

/** What a key does on a row: the focus goes to another row, by index, or the row itself does something. */
export type Step = { to: number } | "pick" | "turn";

/** The row that holds row `at`, or `at` itself when none does. */
function holderOf(rows: readonly Row[], at: number): number {
  const depth = rows[at]?.depth ?? 0;
  const holder = rows.findLastIndex((row, i) => i < at && row.depth < depth);
  return holder < 0 ? at : holder;
}

/**
 * What `key` does on row `at`, as in any file explorer; null for a key that isn't the list's. While `folds` is false, as in
 * a filtered list, every row stays open, so ← goes out of one.
 */
export function stepOf(key: string, rows: readonly Row[], at: number, folds: boolean): Step | null {
  const row = rows[at];
  if (!row) return null;
  /** The nearest row from `from` on that a key can stop at, or `at` when there is none. */
  const stopAt = (from: number, by: 1 | -1) => {
    let to = from;
    while (rows[to]?.kind === "said") to += by;
    return rows[to] ? to : at;
  };
  const open = isHolder(row) && row.open;
  switch (key) {
    case "ArrowDown":
      return { to: stopAt(at + 1, 1) };
    case "ArrowUp":
      return { to: stopAt(at - 1, -1) };
    case "Home":
      return { to: 0 };
    case "End":
      return { to: stopAt(rows.length - 1, -1) };
    case "ArrowRight":
      if (row.kind === "file") return { to: at };
      return open ? { to: stopAt(at + 1, 1) } : "turn";
    case "ArrowLeft":
      return open && folds ? "turn" : { to: holderOf(rows, at) };
    case "Enter":
      return row.kind === "file" ? "pick" : "turn";
    default:
      return null;
  }
}

/**
 * Each row's place among the rows of one holder, from 1, and how many those are: a flat list can't show it itself. What
 * Claude says under a chapter isn't one of them.
 */
export function placesOf(rows: readonly Row[]): { place: number; of: number }[] {
  // The rows met so far beside the last one, and beside each row that holds it.
  const beside: { count: number }[] = [];
  const places = rows.map((row) => {
    beside.length = Math.min(beside.length, row.depth + 1);
    const group = beside[row.depth] ?? { count: 0 };
    beside[row.depth] = group;
    if (row.kind !== "said") group.count += 1;
    return { place: group.count, group };
  });
  return places.map(({ place, group }) => ({ place, of: group.count }));
}
