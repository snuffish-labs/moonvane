// Commenting on several lines (plan RX12): a drag down the line numbers, ⇧↑ and ⇧↓ from a line's +, or C on selected
// lines. Rows say in the page
// which line they take a comment on (`data-side`, `data-at`), so both read a range from the rows alone.

import type { DiffLine as Line } from "@moonvane/core";
import {
  type ClipboardEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useState,
} from "react";
import { typing } from "../keys.js";
import { cursorRow, inCode } from "./code-field.js";
import { lastLine, type Part, type Spot, wholeLines } from "./comments.js";

const ROW = ".kd-review-row[data-at]";
const PLUS = "button.kd-review-add";
/** What a press on a line's numbers or + is on: they are drawn on the row, whose code is an element of its own. */
const GUTTER = `${ROW}, ${ROW} > .kd-diff-line, ${PLUS}`;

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

/** The characters of a line that `range` is about, when it is about part of its lines. */
function partOn(l: Line, side: "both" | "old" | "new", range: Spot | null): { from: number; to: number } | null {
  if (!range?.part || !inRange(l, side, range)) return null;
  const no = range.removed ? l.old : l.new;
  return { from: no === range.line ? range.part.from : 0, to: no === lastLine(range) ? range.part.to : l.text.length };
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
      write((same(drag.from, drag.to) && selectionOn(article.current, drag.from)) || between(drag.from, drag.to));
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
    /** The characters of a line to mark as what is being written on. */
    part: (l: Line, side: "both" | "old" | "new") => partOn(l, side, comments?.writing ?? null),
    onKeyDown: write && keys.onKeyDown,
    onFocus: keys.onFocus,
    onBlur: keys.onBlur,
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
      // The + that holds the lines picked with the keys writes on them all, by its click.
      const plus = (e.target as Element).closest(PLUS);
      if (plus && keys.range && keys.to && same(keys.to, from)) return;
      // So does the + of a selected line, on the selection.
      if (plus && selectionOn(article.current, from)) return;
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
  const rows = [
    ...(e.currentTarget.closest(".kd-review-diffs")?.querySelectorAll<HTMLElement>(".kd-review-row") ?? []),
  ];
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
 * What `selected` holds of the lines from `first` to `last`, rows of one side of `file`; none when that is the lines
 * whole, give or take the space around.
 */
function partIn(selected: Range, file: Element, first: HTMLElement, last: HTMLElement): { part?: Part } {
  const [start, end] = [heldBy(selected, first), heldBy(selected, last)];
  if (!start || !end) return {};
  const [head, tail] = [codeOf(first).slice(0, start.from), codeOf(last).slice(end.to)];
  if (head.trim() === "" && tail.trim() === "") return {};
  const lines: string[] = [];
  let next = Number(first.dataset.at);
  for (const row of file.querySelectorAll<HTMLElement>(ROW)) {
    const at = Number(row.dataset.at);
    if (row.dataset.side !== first.dataset.side || at < next || at > Number(last.dataset.at)) continue;
    // Lines without a row on this side: folded away, or unchanged between removed ones.
    if (at > next) lines.push("…");
    const code = codeOf(row);
    lines.push(code.slice(row === first ? start.from : 0, row === last ? end.to : code.length));
    next = at + 1;
  }
  const text = lines.join("\n");
  return text.trim() === "" ? {} : { part: { from: start.from, to: end.to, text } };
}

/**
 * The code selected in `diffs`, in the first file the selection touches. It stays on one side: the removed
 * lines when it starts and ends on them, since a selection down Split's old side runs through the new one too; else the
 * new lines when any added line is selected, else the removed ones, else the unchanged.
 */
export function selectedRange(diffs: HTMLElement): Spot | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const selected = selection.getRangeAt(0);
  const rows = [...diffs.querySelectorAll<HTMLElement>(ROW)].filter((row) => heldBy(selected, row));
  const file = rows[0]?.closest(".kd-review-file");
  const mine = rows.filter((row) => file?.contains(row));
  const added = mine.some((row) => row.querySelector('.kd-diff-line[data-kind="add"]'));
  const old = (row: HTMLElement | undefined) => row?.dataset.side === "old";
  const side = (old(mine.at(0)) && old(mine.at(-1))) || (!added && mine.some(old)) ? "old" : "new";
  const sided = mine.filter((row) => row.dataset.side === side);
  const [first, last] = [sided.at(0), sided.at(-1)];
  const [from, to] = [spotOfRow(first), spotOfRow(last)];
  if (!file || !first || !last || !from || !to) return null;
  return { ...between(from, to), ...partIn(selected, file, first, last) };
}

/** What is selected in `file`, when that takes in the line at `spot`, whose + and number then comment on it. */
export function selectionOn(file: HTMLElement | null, spot: Spot): Spot | null {
  const selected = file && selectedRange(file);
  if (!selected || selected.path !== spot.path || selected.removed !== spot.removed) return null;
  return selected.line <= spot.line && spot.line <= lastLine(selected) ? selected : null;
}

/** The lines selected in the diffs of `review`, or picked with ⇧↑ and ⇧↓ from the + in focus; null with none. */
export function selectedLines(review: Element | null): Spot | null {
  const diffs = review?.querySelector<HTMLElement>(".kd-review-diffs");
  if (!diffs) return null;
  const selected = selectedRange(diffs);
  // A question is about lines, which Claude is given whole.
  if (selected) return wholeLines(selected);
  // Only while a + holds the focus: other marked rows are a comment being written, which isn't asked about.
  const plus = document.activeElement?.closest(PLUS);
  const file = plus?.closest(".kd-review-file");
  if (!file || !diffs.contains(file) || !plus?.closest("[data-range]")) return null;
  const rows = [...file.querySelectorAll<HTMLElement>(`${ROW}[data-range]`)].map(spotOfRow);
  const [first, last] = [rows.at(0), rows.at(-1)];
  return first && last ? between(first, last) : null;
}

/**
 * C, and ↵ in code: a comment on the code selected in `diffs`, or with none, on the cursor's line or what the + in focus
 * comments on. False when the key is another or there is none of them.
 */
export function commentOnSelection(e: KeyboardEvent, diffs: HTMLElement | null, write: (spot: Spot) => void): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  if (e.key !== "c" && !(e.key === "Enter" && !e.shiftKey && inCode(e.target))) return false;
  const range = diffs && selectedRange(diffs);
  const plus = (e.target as Element).closest<HTMLElement>(PLUS);
  const on = range ?? spotOfRow(cursorRow());
  if (!on && !plus) return false;
  e.preventDefault();
  if (!on) {
    plus?.click();
    return true;
  }
  window.getSelection()?.removeAllRanges();
  write(on);
  return true;
}
