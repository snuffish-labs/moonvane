// The code a comment is on, marked in the file itself (DX6): held as a selection is while the comment is written or its
// card is pointed at, and quietly for as long as the comment is there. The marks are highlights over the lines, so they
// draw nothing in the text field and change nothing in it.

import { type RefObject, useLayoutEffect } from "react";
import { firstColumn, pointAt } from "../code/code-field.js";
import { lastLine, type Spot } from "./comments.js";

/** `held` looks like a selection, `quiet` a step under it. */
type Mark = "held" | "quiet";

const NAMES: Record<Mark, string> = { held: "kd-commenting", quiet: "kd-commented" };

/** The one highlight all files share, by its name in the CSS. */
function highlightOf(mark: Mark): Highlight {
  const found = CSS.highlights.get(NAMES[mark]) ?? new Highlight();
  CSS.highlights.set(NAMES[mark], found);
  return found;
}

/** A line's number on the side `spot` is on; none for a line that side doesn't have. */
function numberOn(row: HTMLElement, spot: Spot): number {
  const { old, new: now } = row.querySelector<HTMLElement>(".kd-diff-line")?.dataset ?? {};
  return Number(spot.removed ? old : now);
}

/**
 * The code at `spot` in `file`: one range per line, from its first character, so nothing between the lines is in one.
 * Lines of the other side that stand between are in it, as they were in the selection.
 */
function codeAt(file: Element, spot: Spot): Range[] {
  const rows = [...file.querySelectorAll<HTMLElement>(".kd-review-row")];
  const on = (row: HTMLElement) => numberOn(row, spot) >= spot.line && numberOn(row, spot) <= lastLine(spot);
  const [first, last] = [rows.findIndex(on), rows.findLastIndex(on)];
  return rows.slice(Math.max(first, 0), last + 1).flatMap((row) => {
    // Split draws the sides beside each other, so what stands between there is the other one's.
    if (!on(row) && row.closest("[data-split]")) return [];
    const start = row === rows[first] ? spot.part?.from : undefined;
    const end = row === rows[last] ? spot.part?.to : undefined;
    const code = document.createRange();
    code.setStart(...pointAt(row, Math.max(start ?? 0, firstColumn(row))));
    code.setEnd(...pointAt(row, end ?? Number.POSITIVE_INFINITY));
    return code.collapsed ? [] : [code];
  });
}

/** Marks the code at `spot` in the file `at` stands in, for as long as it is there; nothing with no spot or no mark. */
export function useMarked(at: RefObject<HTMLElement | null>, spot: Spot | null, mark: Mark | null): void {
  // After each draw: colours that arrive draw the lines anew, and an opened gap adds some.
  useLayoutEffect(() => {
    const file = at.current?.closest(".kd-review-file");
    // jsdom has no highlights.
    if (!spot || !mark || !file || !globalThis.CSS?.highlights) return;
    const highlight = highlightOf(mark);
    const code = codeAt(file, spot);
    for (const range of code) highlight.add(range);
    return () => {
      for (const range of code) highlight.delete(range);
    };
  });
}
