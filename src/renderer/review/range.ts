// Commenting on several lines (plan RX12): a drag down the line numbers, or C on selected lines. Rows say in the page
// which line they take a comment on (`data-side`, `data-at`), so both read a range from the rows alone.

import type { DiffLine as Line } from "@moonvane/core";
import { type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";
import { lastLine, type Spot } from "./comments.js";

const ROW = ".kd-review-row[data-at]";

/** The line a row takes a comment on; null for a row that takes none, such as a split diff's old side of a kept line. */
function spotOfRow(row: HTMLElement | null | undefined): Spot | null {
  const path = row?.closest(".kd-review-file")?.getAttribute("aria-label");
  if (!row || !path) return null;
  return { path, line: Number(row.dataset.at), removed: row.dataset.side === "old" };
}

/** From one line to another of the same side, in either order; one line alone is no range. */
function between(a: Spot, b: Spot): Spot {
  const line = Math.min(a.line, b.line);
  const end = Math.max(a.line, b.line);
  return { path: a.path, line, removed: a.removed, ...(end > line ? { end } : {}) };
}

const rowAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(ROW) : null);

/** Whether a line is in `range`, on the range's side; `side` is the one a split diff's cell shows. */
function inRange(l: Line, side: "both" | "old" | "new", range: Spot | null): boolean {
  if (!range || side === (range.removed ? "new" : "old")) return false;
  const no = range.removed ? l.old : l.new;
  return no !== undefined && no >= range.line && no <= lastLine(range);
}

/**
 * Picks lines of one file with the mouse: from the number (or the +) pressed to the line of the same side it is let go
 * on, then writes a comment there. `row` is what a row says in the page: the line it takes a comment on, if any, and
 * whether it is in the range being picked or written on.
 */
export function useDragRange(
  article: RefObject<HTMLElement | null>,
  comments: { writing: Spot | null; onWrite: (spot: Spot) => void } | undefined,
) {
  const write = comments?.onWrite;
  const [drag, setDrag] = useState<{ from: Spot; to: Spot } | null>(null);
  useEffect(() => {
    if (!drag || !write) return;
    const over = (e: globalThis.MouseEvent) => {
      const row = rowAt(e.target);
      const to = article.current?.contains(row) ? spotOfRow(row) : null;
      if (to && to.removed === drag.from.removed) setDrag({ from: drag.from, to });
    };
    const up = () => {
      setDrag(null);
      write(between(drag.from, drag.to));
    };
    window.addEventListener("mouseover", over);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mouseover", over);
      window.removeEventListener("mouseup", up);
    };
  }, [article, drag, write]);
  const range = drag ? between(drag.from, drag.to) : (comments?.writing ?? null);
  return {
    row: (l: Line, side: "both" | "old" | "new", spot: Spot, commentable: boolean) => ({
      "data-range": inRange(l, side, range) || undefined,
      ...(write && commentable ? { "data-side": spot.removed ? "old" : "new", "data-at": spot.line } : {}),
    }),
    onMouseDown: (e: MouseEvent) => {
      // On a Mac, Control-click is a right-click: it opens the line's menu.
      if (!write || e.button !== 0 || e.ctrlKey || !(e.target as Element).closest(".kd-diff-no, .kd-review-add"))
        return;
      const from = spotOfRow(rowAt(e.target));
      if (!from) return;
      // A drag from a number would select the code it passes.
      e.preventDefault();
      setDrag({ from, to: from });
    },
  };
}

/**
 * Goes back to a comment being written in `review` when its box holds text, so a press on another line doesn't drop it.
 * False when no box holds any.
 */
export function backToWriting(review: HTMLElement | null): boolean {
  const box = review?.querySelector<HTMLTextAreaElement>("textarea[data-writing]");
  if (!box?.value.trim()) return false;
  box.focus();
  return true;
}

/** Whether `selected` holds any of the row's code; a selection that stops at the next line's start leaves it out. */
function holds(selected: Range, row: HTMLElement): boolean {
  const code = row.querySelector(".kd-diff-code");
  if (!code || !selected.intersectsNode(code)) return false;
  const part = document.createRange();
  part.selectNodeContents(code);
  if (selected.compareBoundaryPoints(Range.START_TO_START, part) > 0)
    part.setStart(selected.startContainer, selected.startOffset);
  if (selected.compareBoundaryPoints(Range.END_TO_END, part) < 0)
    part.setEnd(selected.endContainer, selected.endOffset);
  return part.toString() !== "";
}

/**
 * The lines selected in `diffs`, in the first file the selection touches. It stays on one side: the new lines when any
 * added line is selected, else the removed ones, else the unchanged.
 */
function selectedRange(diffs: HTMLElement): Spot | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const selected = selection.getRangeAt(0);
  const rows = [...diffs.querySelectorAll<HTMLElement>(ROW)].filter((row) => holds(selected, row));
  const file = rows[0]?.closest(".kd-review-file");
  const mine = rows.filter((row) => file?.contains(row));
  const added = mine.some((row) => row.querySelector('.kd-diff-line[data-kind="add"]'));
  const side = !added && mine.some((row) => row.dataset.side === "old") ? "old" : "new";
  const spots = mine.filter((row) => row.dataset.side === side).map(spotOfRow);
  const [first, last] = [spots.at(0), spots.at(-1)];
  return first && last ? between(first, last) : null;
}

/** C: a comment on the lines selected in `diffs`. False when the key isn't C or nothing there is selected. */
export function commentOnSelection(e: KeyboardEvent, diffs: HTMLElement | null, write: (spot: Spot) => void): boolean {
  if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  const range = diffs && selectedRange(diffs);
  if (!range) return false;
  e.preventDefault();
  window.getSelection()?.removeAllRanges();
  write(range);
  return true;
}
