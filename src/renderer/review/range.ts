// Commenting on several lines (plan RX12): a drag down the line numbers, or C on selected lines. Rows say in the page
// which line they take a comment on (`data-side`, `data-at`), so both read a range from the rows alone.

import type { DiffLine as Line } from "@moonvane/core";
import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useState } from "react";
import { isKey } from "../bound-keys.js";
import { cursorRow, inCode, OPEN_ROW, reveal, takesComment } from "../code/code-field.js";
import { pathAt } from "../code/file-at.js";
import { typing } from "../keys.js";
import { wordsIn } from "../markdown/Box.js";
import { lastLine, type Part, type Spot, wholeLines } from "./comments.js";

const ROW = ".kd-review-row[data-at]";
/** What a press on a line's numbers or + is on: they are drawn on the row, whose code is an element of its own. */
const GUTTER = `${ROW}, ${ROW} > .kd-diff-line`;

/** The line a row takes a comment on; null for a row that takes none, such as a split diff's old side of a kept line. */
function spotOfRow(row: HTMLElement | null | undefined): Spot | null {
  const path = pathAt(row);
  if (!row?.dataset.at || !path) return null;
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
 * Picks lines of one file with the mouse, from the number or the + pressed to the line of the same side it is let go on,
 * where it writes a comment. `row` is what a row says in the page: the line it takes a comment on, if any, and whether it
 * is in the range being picked or written on.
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
      write((same(drag.from, drag.to) && selectionOn(article.current, drag.from)) || between(drag.from, drag.to));
    };
    window.addEventListener("mouseover", over);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mouseover", over);
      window.removeEventListener("mouseup", up);
    };
  }, [article, drag, write]);
  const settled = comments?.writing ?? comments?.asked ?? null;
  const range = drag ? between(drag.from, drag.to) : settled;
  return {
    /** The lines to mark as held while no comment's box does it: being dragged over, or asked about. */
    held: range === comments?.writing ? null : range,
    /** The range being written on or asked about; a drag's shows once it is let go. */
    settled,
    row: (l: Line, side: "both" | "old" | "new", spot: Spot, commentable: boolean) => ({
      "data-range": inRange(l, side, range) || undefined,
      ...(write && commentable ? { "data-side": spot.removed ? "old" : "new", "data-at": spot.line } : {}),
    }),
    onMouseDown: (e: MouseEvent) => {
      // On a Mac, Control-click is a right-click: it opens the line's menu.
      if (!write || e.button !== 0 || e.ctrlKey || !(e.target as Element).matches(GUTTER)) return;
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
  const field = wordsIn(review?.querySelector("[data-writing]") ?? null);
  if (!field) return false;
  // Zen mode hides what isn't in the change that shows.
  reveal(field);
  field.focus();
  return true;
}

/** A row's code, without the \r a Windows line end leaves on it. */
const codeOf = (row: HTMLElement) => (row.querySelector(".kd-diff-code")?.textContent ?? "").replace(/\r$/, "");

/**
 * The characters of the row's code that `selected` holds, or null for none; a selection that stops at the next line's
 * start leaves that line out.
 */
function heldBy(selected: Range, row: HTMLElement): { from: number; to: number } | null {
  const code = row.querySelector(".kd-diff-code");
  if (!code || !selected.intersectsNode(code)) return null;
  const part = document.createRange();
  part.selectNodeContents(code);
  if (selected.compareBoundaryPoints(Range.START_TO_START, part) > 0)
    part.setStart(selected.startContainer, selected.startOffset);
  if (selected.compareBoundaryPoints(Range.END_TO_END, part) < 0)
    part.setEnd(selected.endContainer, selected.endOffset);
  const before = document.createRange();
  before.selectNodeContents(code);
  before.setEnd(part.startContainer, part.startOffset);
  const from = before.toString().length;
  const to = Math.min(from + part.toString().length, codeOf(row).length);
  return to > from ? { from, to } : null;
}

/** A press in what stands under a line selects its words, and one anywhere else selects code alone: the CSS reads which. */
export function selectFrom(e: MouseEvent) {
  const at = e.target as Element;
  at.closest(".kd-review-diffs")?.toggleAttribute("data-selects-notes", at.closest(".kd-review-span") !== null);
}

/** Copying from the lines gives their code alone, joined by newlines, with nothing for what stands between them. */
export function copyCode(e: ClipboardEvent) {
  const selection = window.getSelection();
  if (typing(e.target) || !selection || selection.isCollapsed) return;
  const selected = selection.getRangeAt(0);
  const start = selected.startContainer;
  if ((start instanceof Element ? start : start.parentElement)?.closest(".kd-review-span")) return;
  const rows = [...(e.currentTarget.closest(".kd-review-diffs")?.querySelectorAll<HTMLElement>(OPEN_ROW) ?? [])];
  const lines = rows.flatMap((row) => {
    const code = row.querySelector(".kd-diff-code");
    if (!code || !selected.intersectsNode(code)) return [];
    const held = heldBy(selected, row);
    return [held ? codeOf(row).slice(held.from, held.to) : ""];
  });
  if (lines.length === 0) return;
  e.preventDefault();
  e.clipboardData.setData("text/plain", lines.join("\n"));
}

/**
 * What the characters from `start` in the line of `first` to `end` in the line of `last` are, rows of one side of `file`;
 * none when that is the lines whole, give or take the space around.
 */
function partIn(file: Element, first: HTMLElement, last: HTMLElement, start: number, end: number): { part?: Part } {
  const [head, tail] = [codeOf(first).slice(0, start), codeOf(last).slice(end)];
  if (head.trim() === "" && tail.trim() === "") return {};
  const lines: string[] = [];
  let next = Number(first.dataset.at);
  for (const row of file.querySelectorAll<HTMLElement>(ROW)) {
    const at = Number(row.dataset.at);
    if (row.dataset.side !== first.dataset.side || at < next || at > Number(last.dataset.at)) continue;
    // Lines without a row on this side: folded away, or unchanged between removed ones.
    if (at > next) lines.push("…");
    const code = codeOf(row);
    lines.push(code.slice(row === first ? start : 0, row === last ? end : code.length));
    next = at + 1;
  }
  const text = lines.join("\n");
  return text.trim() === "" ? {} : { part: { from: start, to: end, text } };
}

/**
 * The code selected in `diffs`, in the first file the selection touches. It is on one side: the removed lines when it
 * starts and ends on them; else the new lines when any added line is selected, else the removed ones, else the
 * unchanged, which on Split's old side are the same lines on its new one.
 */
export function selectedRange(diffs: HTMLElement): Spot | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const selected = selection.getRangeAt(0);
  const rows = [...diffs.querySelectorAll<HTMLElement>(OPEN_ROW)].flatMap((row) => {
    const held = heldBy(selected, row);
    return held ? [{ row, held }] : [];
  });
  const file = rows[0]?.row.closest(".kd-review-file");
  const touched = rows.filter(({ row }) => file?.contains(row));
  const own = touched.filter(({ row }) => row.dataset.at);
  const mine = own.length > 0 ? own : touched.map(({ row, held }) => ({ row: takesComment(row) ?? row, held }));
  const added = mine.some(({ row }) => row.querySelector('.kd-diff-line[data-kind="add"]'));
  const old = (at: (typeof mine)[number] | undefined) => at?.row.dataset.side === "old";
  const side = (old(mine.at(0)) && old(mine.at(-1))) || (!added && mine.some(old)) ? "old" : "new";
  const sided = mine.filter(({ row }) => row.dataset.side === side);
  const [first, last] = [sided.at(0), sided.at(-1)];
  const [from, to] = [spotOfRow(first?.row), spotOfRow(last?.row)];
  if (!file || !first || !last || !from || !to) return null;
  return { ...between(from, to), ...partIn(file, first.row, last.row, first.held.from, last.held.to) };
}

/** What is selected in `file`, when that takes in the line at `spot`, whose + and number then comment on it. */
export function selectionOn(file: HTMLElement | null, spot: Spot): Spot | null {
  const selected = file && selectedRange(file);
  if (!selected || selected.path !== spot.path || selected.removed !== spot.removed) return null;
  return selected.line <= spot.line && spot.line <= lastLine(selected) ? selected : null;
}

/** The lines selected in the diffs of `review`; null with none. */
export function selectedLines(review: Element | null): Spot | null {
  const diffs = review?.querySelector<HTMLElement>(".kd-review-diffs");
  if (!diffs) return null;
  const selected = selectedRange(diffs);
  // A question is about lines, which Claude is given whole.
  return selected && wholeLines(selected);
}

/** What its key asks Claude about in a session's review: the lines selected, else the cursor's; null outside the code. */
export const linesToAsk = (review: Element | null): Spot | null =>
  selectedLines(review) ?? spotOfRow(takesComment(cursorRow()));

/**
 * Its key, and ↵ in code: a comment on the code selected in `diffs`, or with none, on the cursor's line. False when the key is
 * another or there is neither.
 */
export function commentOnSelection(
  e: KeyboardEvent,
  diffs: HTMLElement | null,
  write: (spot: Spot) => void,
  mac: boolean,
): boolean {
  if (typing(e.target)) return false;
  const enter = e.key === "Enter" && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) && inCode(e.target);
  if (!enter && !isKey(e.nativeEvent, "review.comment", mac)) return false;
  const on = (diffs && selectedRange(diffs)) ?? spotOfRow(takesComment(cursorRow()));
  if (!on) return false;
  e.preventDefault();
  window.getSelection()?.removeAllRanges();
  write(on);
  return true;
}
