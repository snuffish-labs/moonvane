// Which rows of a review's file tree are drawn (plan FT8): those in sight and some on each side. They all have one
// height, so where a row is, and which ones the list shows, is a matter of counting.

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Row } from "./tree.js";

/** Rows come and go this many at a time, so most of a scroll draws nothing. */
const BLOCK = 8;

/** The rows drawn, from `from` up to and not with `to`: the blocks in sight, and one more on each side. */
export function partOf(scrolled: number, tall: number, height: number): { from: number; to: number } {
  const block = height * BLOCK;
  return {
    from: Math.max(0, Math.floor(scrolled / block) - 1) * BLOCK,
    to: (Math.ceil((scrolled + tall) / block) + 1) * BLOCK,
  };
}

/** How far the list goes down, in rows, for the first row in sight that is still in it to stay where it is. */
export function movedBy(was: readonly Row[], rows: readonly Row[], inSight: { from: number; to: number }): number {
  const { from, to } = inSight;
  if (was[from] !== undefined && was[from].id === rows[from]?.id) return 0;
  const places = new Map(rows.map((row, i) => [row.id, i]));
  for (let i = from; i < Math.min(to, was.length); i++) {
    const now = places.get(was[i]?.id ?? "");
    if (now !== undefined) return now - i;
  }
  return 0;
}

/** The box the list scrolls in and its rows' height; null while it isn't shown. */
function measure(list: HTMLElement | null) {
  const box = list?.parentElement;
  const height = list?.querySelector<HTMLElement>(".kd-tree-row")?.offsetHeight;
  return box && height ? { box, height } : null;
}

/**
 * The rows that are drawn: those in sight, and some on each side. As rows come and go over the ones in sight, those stay
 * where they are, unless the list is at its top.
 */
export function useDrawn(list: RefObject<HTMLElement | null>, rows: readonly Row[]) {
  // Enough for most windows, until the list is measured before it is first seen.
  const [part, setPart] = useState({ from: 0, to: 6 * BLOCK });
  const was = useRef({ rows, scrolled: 0 });
  const look = useCallback(() => {
    const at = measure(list.current);
    if (!at) return;
    was.current.scrolled = at.box.scrollTop;
    const next = partOf(at.box.scrollTop, at.box.clientHeight, at.height);
    setPart((now) => (now.from === next.from && now.to === next.to ? now : next));
  }, [list]);
  useLayoutEffect(() => {
    const last = was.current;
    was.current = { rows, scrolled: last.scrolled };
    const at = measure(list.current);
    if (at && at.box.scrollTop > 0) {
      // From where it was: a list that got shorter has been scrolled to its new end by now.
      const from = Math.floor(last.scrolled / at.height);
      const moved = movedBy(last.rows, rows, { from, to: from + Math.ceil(at.box.clientHeight / at.height) });
      if (moved !== 0) at.box.scrollTop = last.scrolled + moved * at.height;
    }
    look();
  }, [list, rows, look]);
  useLayoutEffect(() => {
    const box = list.current?.parentElement;
    if (!box) return;
    // In the frame that shows the scroll or the new size, or its rows come a frame late.
    const now = () => flushSync(look);
    box.addEventListener("scroll", now, { passive: true });
    const resized = new ResizeObserver(now);
    resized.observe(box);
    return () => {
      box.removeEventListener("scroll", now);
      resized.disconnect();
    };
  }, [list, look]);
  return part;
}
