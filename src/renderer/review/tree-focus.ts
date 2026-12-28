// The focus in a review's file tree and its keys (plan FT5).

import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { isKey } from "../bound-keys.js";
import type { Row } from "./tree.js";
import { type Step, stepOf } from "./tree-keys.js";
import { showRow } from "./tree-mark.js";

/** The row `target` is in; null in the menu opened from one, which is drawn in the row but has keys of its own. */
const rowAt = (target: EventTarget) => {
  const el = target as Element;
  return el.closest('[role="menu"]') ? null : el.closest<HTMLElement>(".kd-tree-row");
};
const indexOf = (row: HTMLElement | null) => Number(row?.dataset.at ?? -1);
const rowNo = (list: HTMLElement | null, at: number) =>
  list?.querySelector<HTMLElement>(`:scope > [data-at="${at}"]`) ?? null;

/**
 * A chapter the review's own keys go to, by its place among them. Its row comes into sight, and takes the focus once
 * `stays`, which had it, is gone; null for the focus in any case.
 */
export type Asked = { chapter: number; stays: Element | null };

/**
 * Makes a file list one stop for Tab, with the arrow keys between its rows: `stop` is the row the keys are on, or while
 * they are elsewhere the marked one, `at`, else the first. `act` does what a key asks of a row. The list takes `keys`.
 *
 * A row that goes from under the focus, as with Hide viewed on, hands it to the next file, so V goes on down the list and
 * marks no folder you haven't seen, else to what is left of the list, or to its foot: the review's keys go nowhere from
 * the page. Rows that go because the diffs moved to another file, `here`, are the review's to answer for.
 */
export function useTreeFocus(
  tree: {
    list: RefObject<HTMLElement | null>;
    rows: readonly Row[];
    at: number;
    here: string | undefined;
    /** Rows can fold: not while the list is filtered. */
    folds: boolean;
    asked: Asked | null;
  },
  act: (step: Exclude<Step, object> | "mark", row: Row) => void,
) {
  const { list, rows, at, here, folds, asked } = tree;
  const [on, setOn] = useState<string | null>(null);
  const held = rows.findIndex((row) => row.id === on);
  const was = useRef({ rows, held, here });
  const handed = useRef(false);
  /** The focus goes to row `to`, which comes into sight. The row that has it is always drawn, but not before then. */
  const go = (to: number) => {
    const row = rows[to];
    if (!row || !list.current) return;
    showRow(list.current, rows, to, false);
    if (to === held) rowNo(list.current, to)?.focus({ preventScroll: true });
    else {
      handed.current = true;
      setOn(row.id);
    }
  };
  useLayoutEffect(() => {
    const last = was.current;
    was.current = { rows, held, here };
    if (handed.current) rowNo(list.current, held)?.focus({ preventScroll: true });
    handed.current = false;
    if (held >= 0 || on === null) return;
    setOn(null);
    if (last.here !== here || document.activeElement !== document.body) return;
    // By the rows themselves: a folder that is empty now goes too, so the places have changed.
    const after = new Set(last.rows.slice(last.held + 1).map((row) => row.id));
    const left = rows.flatMap((row, i) => (after.has(row.id) && row.kind !== "said" ? [i] : []));
    if (rows.length > 0)
      go(left.find((i) => rows[i]?.kind === "file") ?? left[0] ?? rows.findLastIndex((row) => row.kind !== "said"));
    else list.current?.closest("nav")?.querySelector<HTMLElement>(".kd-review-files-foot button")?.focus();
  });
  // Once drawn: the chapter's row can come with what asked for it.
  useEffect(() => {
    if (!asked) return;
    const to = rows.findIndex((row) => row.kind === "chapter" && row.at === asked.chapter);
    // Without chapters, or with a filter that keeps none of this one's files, the list's first row stands in.
    if (!asked.stays?.isConnected) go(Math.max(to, 0));
    else if (to >= 0 && list.current) showRow(list.current, rows, to, false);
  });
  return {
    stop: held >= 0 ? held : Math.max(at, 0),
    keys: {
      onFocus: (e: FocusEvent) => {
        const row = rowAt(e.target);
        // A click on a row's name or its ring gives that the focus, but the keys are the row's.
        if (row && e.target !== row) row.focus({ preventScroll: true });
        else if (row) setOn(rows[indexOf(row)]?.id ?? null);
      },
      onBlur: (e: FocusEvent) => {
        // The window lost the focus and gives it back to this row, which has to be there then.
        if (document.activeElement === e.target) return;
        if (!e.currentTarget.contains(e.relatedTarget)) setOn(null);
      },
      onKeyDown: (e: KeyboardEvent) => {
        const mark = isKey(e.nativeEvent, "review.viewed");
        if (!mark && (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)) return;
        const index = indexOf(rowAt(e.target));
        const step = mark ? "mark" : stepOf(e.key, rows, index, folds);
        const row = rows[index];
        if (step === null || !row) return;
        e.preventDefault();
        // The review marks the file in the diffs with the same key.
        e.stopPropagation();
        if (typeof step !== "string") go(step.to);
        // A key held too long would mark file after file, as each one hidden hands the focus on.
        else if (!e.repeat) act(step, row);
      },
      // ⇧F10 and the Menu key ask the row, which has the focus, for the menu of what is in it.
      onContextMenu: (e: MouseEvent) => {
        const inside = rowAt(e.target) === e.target && (e.target as Element).firstElementChild;
        if (!inside) return;
        const { clientX, clientY } = e;
        const opens = !inside.dispatchEvent(
          new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }),
        );
        if (opens) e.preventDefault();
      },
    },
  };
}
