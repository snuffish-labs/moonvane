// Commenting on several lines (plan RX12): a drag down the line numbers, ⇧↑ and ⇧↓ from a line's +, or C on selected
// lines. Rows say in the page
// which line they take a comment on (`data-side`, `data-at`), so both read a range from the rows alone.

import type { DiffLine as Line } from "@moonvane/core";
import { type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";
import { lastLine, type Spot } from "./comments.js";

const ROW = ".kd-review-row[data-at]";
const PLUS = "button.kd-review-add";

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

const same = (a: Spot, b: Spot) => a.line === b.line && a.removed === b.removed;

const rowAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(ROW) : null);

/** Whether a line is in `range`, on the range's side; `side` is the one a split diff's cell shows. */
function inRange(l: Line, side: "both" | "old" | "new", range: Spot | null): boolean {
  if (!range || side === (range.removed ? "new" : "old")) return false;
  const no = range.removed ? l.old : l.new;
  return no !== undefined && no >= range.line && no <= lastLine(range);
}

/**
 * The lines ⇧↑ and ⇧↓ pick: from the + that had the focus to the one of the same side they move it to. They stay picked
 * while the focus does.
 */
function useKeyRange(article: RefObject<HTMLElement | null>) {
  const [keyed, setKeyed] = useState<{ from: Spot; to: Spot } | null>(null);
  const grow = (e: KeyboardEvent, step: 1 | -1) => {
    const row = (e.target as Element).closest(PLUS) && rowAt(e.target);
    const at = spotOfRow(row);
    if (!row || !at) return;
    // Kept from selecting the text it passes.
    e.preventDefault();
    const side = [...(article.current?.querySelectorAll<HTMLElement>(ROW) ?? [])].filter(
      (r) => r.dataset.side === row.dataset.side,
    );
    const next = side[side.indexOf(row) + step];
    const to = spotOfRow(next);
    if (!to) return;
    // C comments on what is selected before what is picked here.
    window.getSelection()?.removeAllRanges();
    setKeyed({ from: keyed?.from ?? at, to });
    next?.querySelector<HTMLElement>(PLUS)?.focus();
  };
  return {
    range: keyed && !same(keyed.from, keyed.to) ? between(keyed.from, keyed.to) : null,
    /** The end the focus is on, whose + writes on the whole range. */
    to: keyed?.to,
    clear: () => setKeyed(null),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) grow(e, e.key === "ArrowDown" ? 1 : -1);
      else if (e.key === "Escape" && keyed) {
        // Lets the lines go, and leaves the review open.
        e.preventDefault();
        e.stopPropagation();
        setKeyed(null);
      }
    },
    onFocus: (e: FocusEvent) => {
      const at = e.target.closest(PLUS) ? spotOfRow(rowAt(e.target)) : null;
      setKeyed((was) => (was && at && same(was.to, at) ? was : null));
    },
    onBlur: (e: FocusEvent) => {
      if (!article.current?.contains(e.relatedTarget)) setKeyed(null);
    },
  };
}

/**
 * Picks lines of one file: with the mouse, from the number (or the +) pressed to the line of the same side it is let go
 * on, where it writes a comment; or with the keys, whose + writes it. `row` is what a row says in the page: the line it
 * takes a comment on, if any, and whether it is in the range being picked or written on.
 */
export function usePickRange(
  article: RefObject<HTMLElement | null>,
  comments: { writing: Spot | null; asked?: Spot | null; onWrite: (spot: Spot) => void } | undefined,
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
  const keys = useKeyRange(article);
  const settled = keys.range ?? comments?.writing ?? comments?.asked ?? null;
  const range = drag ? between(drag.from, drag.to) : settled;
  return {
    /** The range picked with the keys, or the one being written on or asked about; a drag's shows once it is let go. */
    settled,
    /** What the + of `spot` comments on: the range picked with the keys from the end the focus is on, else its line. */
    of: (spot: Spot): Spot => (keys.range && keys.to && same(keys.to, spot) ? keys.range : spot),
    onKeyDown: write && keys.onKeyDown,
    onFocus: keys.onFocus,
    onBlur: keys.onBlur,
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
      // The + that holds the lines picked with the keys writes on them all, by its click.
      if (keys.range && keys.to && same(keys.to, from) && (e.target as Element).closest(PLUS)) return;
      keys.clear();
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

/** The lines selected in the diffs of `review`, or picked with ⇧↑ and ⇧↓ from the + in focus; null with none. */
export function selectedLines(review: Element | null): Spot | null {
  const diffs = review?.querySelector<HTMLElement>(".kd-review-diffs");
  if (!diffs) return null;
  const selected = selectedRange(diffs);
  if (selected) return selected;
  // Only while a + holds the focus: other marked rows are a comment being written, which isn't asked about.
  const plus = document.activeElement?.closest(PLUS);
  const file = plus?.closest(".kd-review-file");
  if (!file || !diffs.contains(file) || !plus?.closest("[data-range]")) return null;
  const rows = [...file.querySelectorAll<HTMLElement>(`${ROW}[data-range]`)].map(spotOfRow);
  const [first, last] = [rows.at(0), rows.at(-1)];
  return first && last ? between(first, last) : null;
}

/**
 * C: a comment on the lines selected in `diffs`, or with none, what the + in focus comments on. False when the key isn't
 * C or there is neither.
 */
export function commentOnSelection(e: KeyboardEvent, diffs: HTMLElement | null, write: (spot: Spot) => void): boolean {
  if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  const range = diffs && selectedRange(diffs);
  const plus = (e.target as Element).closest<HTMLElement>(PLUS);
  if (!range && !plus) return false;
  e.preventDefault();
  if (!range) {
    plus?.click();
    return true;
  }
  window.getSelection()?.removeAllRanges();
  write(range);
  return true;
}
