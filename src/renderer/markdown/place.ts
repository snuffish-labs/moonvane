import type { EditorView } from "prosemirror-view";
import { type RefObject, useLayoutEffect } from "react";

/** What stands between the words and the menu, twice that over them, where a selection's ground is higher than its words. */
const GAP = 4;
type Box = { left: number; top: number; bottom: number };

/** Puts what floats over the text beside the words from `from` to `to`, inside the field's width. */
export function useBeside(
  ref: RefObject<HTMLElement | null>,
  view: EditorView,
  side: "above" | "below",
  range: { from: number; to: number } | null,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const around = el?.offsetParent?.getBoundingClientRect();
    if (!el || !around || !range) return;
    const start: Box = view.coordsAtPos(range.from);
    const end: Box = view.coordsAtPos(range.to, -1);
    // Selected lines start at the field's edge, wherever the first of them does.
    const left = end.top > start.top && side === "above" ? view.dom.getBoundingClientRect().left : start.left;
    el.style.left = `${Math.max(0, Math.min(left - around.left, around.width - el.offsetWidth))}px`;
    el.style.top = `${side === "above" ? start.top - around.top - el.offsetHeight - 2 * GAP : end.bottom - around.top + GAP}px`;
  });
}
