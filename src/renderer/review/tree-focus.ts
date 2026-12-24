import { type FocusEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps the focus in a file list whose rows go away under it: with Hide viewed on, the ring you press takes its row
 * with it, and the review's keys go nowhere from the page. The focus goes to the ring of the next file, so a press goes
 * on down the list, else to what is left of the list, or to its foot. Rows that go because the diffs moved to another
 * file, `here`, are the review's to answer for. The list takes `onFocus` and `onBlur`.
 */
export function useFocusKept(here: string | undefined) {
  const was = useRef(here);
  const had = useRef<{ row: Element; list: Element; after: Element[] } | null>(null);
  const keep = (row: Element, list: Element) => {
    const rows = [...list.children];
    had.current = { row, list, after: rows.slice(rows.indexOf(row) + 1) };
  };
  useLayoutEffect(() => {
    const moved = was.current !== here;
    was.current = here;
    if (had.current === null) return;
    const { row, list, after } = had.current;
    if (row.isConnected) {
      keep(row, list);
      return;
    }
    had.current = null;
    if (moved || document.activeElement !== document.body) return;
    // By the rows themselves: a folder that is empty now goes too, so the places have changed.
    const left = after.filter((other) => other.isConnected);
    const next = left.find((other) => other.matches("[data-path]")) ?? left[0] ?? list.lastElementChild;
    const foot = list.closest("nav")?.querySelector<HTMLElement>(".kd-review-files-foot button");
    // A folder's own button comes before its ring: Space there opens it, and marks nothing you haven't seen.
    (next?.querySelector<HTMLElement>("input, button") ?? foot)?.focus();
  });
  return {
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const row = e.target.closest(".kd-tree-row");
      if (row) keep(row, e.currentTarget);
    },
    onBlur: () => {
      had.current = null;
    },
  };
}
