// Keeps the end of Claude's answer in view as it comes, in the box under the lines asked about, as the chat's log does.

import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { Spot } from "../review/comments.js";

/** The first of the lines asked about, in the file the box stands in. */
const firstLine = (box: Element, { line, removed }: Spot) =>
  box
    .closest(".kd-review-file")
    ?.querySelector(`.kd-review-row[data-side="${removed ? "old" : "new"}"][data-at="${line}"]`);

/** How far the diffs can go down before the first of the lines goes behind what sticks to their top. */
function roomOver(row: Element | null | undefined, diffs: Element): number {
  if (!row) return 0;
  const stuck = Number.parseFloat(getComputedStyle(row).scrollMarginTop) || 0;
  return Math.max(0, row.getBoundingClientRect().top - diffs.getBoundingClientRect().top - stuck);
}

/** How far the box's end, with the space around it, is under the diffs' bottom. */
function hiddenUnder(box: Element, diffs: Element): number {
  const space = Number.parseFloat(getComputedStyle(box).marginBottom) || 0;
  return box.getBoundingClientRect().bottom + space - diffs.getBoundingClientRect().bottom;
}

type Going = {
  /** Where the diffs and the turns were left; null until the first look, since sending moves the focus. */
  left: { diffs: number; turns: number } | null;
  /** Claude has begun on it: the question shows in the box a moment before. */
  begun: boolean;
};

/**
 * Returns what starts to follow, for when a question is sent. It goes on while `waits`, once more when the answer is
 * whole and its buttons come, and stops as soon as you scroll yourself. `parts` changes with each turn or wait in the box.
 */
export function useFollowAnswer(box: RefObject<HTMLElement | null>, at: Spot, waits: boolean, parts: string) {
  const going = useRef<Going | null>(null);
  const lines = useRef(at);
  lines.current = at;

  const follow = useCallback(() => {
    const diffs = box.current?.closest(".kd-review-diffs");
    // Behind the chat Review has no height, and goes on when you come back.
    if (!going.current || !box.current || !diffs?.clientHeight) return;
    const turns = box.current.querySelector(".kd-ask-turns");
    const { left } = going.current;
    const isMoved = (now: number, then: number) => Math.abs(now - then) > 1;
    if (left && (isMoved(diffs.scrollTop, left.diffs) || isMoved(turns?.scrollTop ?? 0, left.turns))) {
      going.current = null;
      return;
    }
    if (turns) turns.scrollTop = turns.scrollHeight;
    const down = Math.min(hiddenUnder(box.current, diffs), roomOver(firstLine(box.current, lines.current), diffs));
    if (down > 0) diffs.scrollTop += down;
    going.current.left = { diffs: diffs.scrollTop, turns: turns?.scrollTop ?? 0 };
  }, [box]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `parts` says when there is another last turn to watch.
  useEffect(() => {
    if (!going.current || !box.current) return;
    going.current.begun ||= waits;
    const grown = new ResizeObserver(() => {
      follow();
      if (!waits && going.current?.begun) going.current = null;
    });
    grown.observe(box.current);
    const last = box.current.querySelector(".kd-ask-turns > li:last-child");
    if (last) grown.observe(last);
    return () => grown.disconnect();
  }, [box, follow, waits, parts]);

  return useCallback(() => {
    going.current = { left: null, begun: false };
  }, []);
}
