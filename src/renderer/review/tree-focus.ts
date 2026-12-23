import { type FocusEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps the focus in a file list whose rows go away under it: with Hide viewed on, the ring you press takes its row
 * with it, and the review's keys go nowhere from the page. The focus goes to the ring of the row now in that place, so
 * a press goes on down the list, or to the list's foot when no row is left. Rows that go because the diffs moved to
 * another file, `here`, are the review's to answer for. The list takes `onFocus` and `onBlur`.
 */
export function useFocusKept(here: string | undefined) {
  const was = useRef(here);
  const had = useRef<{ in: Element; list: Element; at: number } | null>(null);
  useLayoutEffect(() => {
    const moved = was.current !== here;
    was.current = here;
    if (had.current === null) return;
    const { in: row, list, at } = had.current;
    if (row.isConnected) {
      had.current.at = [...list.children].indexOf(row);
      return;
    }
    had.current = null;
    if (moved || document.activeElement !== document.body) return;
    const next = list.children[Math.min(at, list.children.length - 1)];
    const foot = list.closest("nav")?.querySelector<HTMLElement>(".kd-review-files-foot button");
    (next?.querySelector<HTMLElement>("input, button") ?? foot)?.focus();
  });
  return {
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const row = e.target.closest(".kd-tree-row");
      const list = e.currentTarget;
      if (row) had.current = { in: row, list, at: [...list.children].indexOf(row) };
    },
    onBlur: () => {
      had.current = null;
    },
  };
}
