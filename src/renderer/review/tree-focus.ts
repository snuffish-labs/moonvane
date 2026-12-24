// The focus in a review's file tree and its keys (plan FT5).

import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Row } from "./tree.js";
import { type Step, stepOf } from "./tree-keys.js";
import { showRow } from "./tree-mark.js";

/** The row `target` is in; null in the menu opened from one, which is drawn in the row but has keys of its own. */
const rowAt = (target: EventTarget) => {
  const el = target as Element;
  return el.closest('[role="menu"]') ? null : el.closest<HTMLElement>(".kd-tree-row");
};
const indexOf = (row: Element | null) => (row?.parentElement ? [...row.parentElement.children].indexOf(row) : -1);

/**
 * Makes a file list one stop for Tab, with the arrow keys between its rows: `stop` is the row the keys are on, or while
 * they are elsewhere the marked one, `at`, else the first. `act` does what a key asks of a row. The list takes `keys`.
 *
 * A row that goes from under the focus, as with Hide viewed on, hands it to the row now in its place, or to the list's
 * foot when none is left: the review's keys go nowhere from the page. Rows that go because the diffs moved to another
 * file, `here`, are the review's to answer for.
 */
export function useTreeFocus(
  list: RefObject<HTMLElement | null>,
  rows: readonly Row[],
  at: number,
  here: string | undefined,
  act: (step: Exclude<Step, object>, row: Row) => void,
) {
  const [on, setOn] = useState<string | null>(null);
  const held = rows.findIndex((row) => row.id === on);
  const was = useRef({ held: 0, here });
  useLayoutEffect(() => {
    const last = was.current;
    was.current = { held: held >= 0 ? held : last.held, here };
    if (held >= 0 || on === null) return;
    setOn(null);
    if (last.here !== here || document.activeElement !== document.body) return;
    const next = list.current?.children[Math.min(last.held, rows.length - 1)];
    const foot = list.current?.closest("nav")?.querySelector(".kd-review-files-foot button");
    ((next ?? foot) as HTMLElement | null | undefined)?.focus();
  });
  const go = (to: number) => {
    (list.current?.children[to] as HTMLElement | undefined)?.focus({ preventScroll: true });
    if (list.current) showRow(list.current, to, false);
  };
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
        if (!e.currentTarget.contains(e.relatedTarget)) setOn(null);
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
        const index = indexOf(rowAt(e.target));
        const step = stepOf(e.key, rows, index);
        const row = rows[index];
        if (step === null || !row) return;
        e.preventDefault();
        // The review has a V of its own, for the file in the diffs.
        e.stopPropagation();
        if (typeof step === "string") act(step, row);
        else go(step.to);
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
