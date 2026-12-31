// The cursor in a file's code (DX5, decision 0075): each file's lines are one text field that nothing typed changes, so
// the browser gives them a real cursor, the platform's own keys and a selection. Where the cursor is, is read from the
// page alone, as the ranges in range.ts are.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FIELDS } from "../keys.js";
import { pathAt } from "./file-at.js";

const FIELD = '.kd-review-lines[role="textbox"]';
/** Any code as a read-only field: a file's lines in a review, or a whole file. */
const READ_ONLY = '[role="textbox"][aria-readonly="true"]';
const ROW = ".kd-review-row";
const CODE = ".kd-diff-code";
/** A line the cursor and a selection can go in: any in the unified view, one of the open side's in Split. */
export const OPEN_ROW = `${ROW}:not([contenteditable="false"])`;

/** What makes a file's lines the field. */
export const fieldProps = (path: string) =>
  ({
    contentEditable: true,
    // React draws the lines, and nothing else is let write in them.
    suppressContentEditableWarning: true,
    role: "textbox",
    "aria-multiline": true,
    "aria-readonly": true,
    // Chromium tells a screen reader that whatever is contenteditable can be written in, over aria-readonly.
    "aria-description": "Read-only",
    "aria-label": `Lines of ${path}`,
    spellCheck: false,
    tabIndex: 0,
  }) as const;

/** Whether a key went to a file's code, not to what stands between its lines. */
export const inCode = (target: EventTarget | null) => target instanceof Element && target.matches(FIELD);

const rowOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(ROW) ?? null;

/** The line the cursor is on, which is a selection's moving end; null while the focus isn't in code. */
export function cursorRow(): HTMLElement | null {
  const field = document.activeElement;
  const row = inCode(field) ? rowOf(window.getSelection()?.focusNode ?? null) : null;
  return field?.contains(row) ? row : null;
}

/** The cursor's line and column, to tell whether it moved; null while the focus isn't in code. */
export function cursorAt(): { row: HTMLElement; column: number } | null {
  const row = cursorRow();
  const selection = window.getSelection();
  return row && selection?.focusNode
    ? { row, column: columnOf(row, selection.focusNode, selection.focusOffset) }
    : null;
}

type Side = "old" | "new";

/** The side of Split a row is on; null in the unified view, whose rows are on both. */
function sideOf(row: Element): Side | null {
  if (!row.closest("[data-split]")) return null;
  return row.querySelector<HTMLElement>(".kd-diff-line")?.dataset.new === undefined ? "old" : "new";
}

/**
 * Opens one side of Split to the cursor. The two sides run through each other in the page, a line of the one and then
 * of the other, so the browser is told to pass by the closed one, as it passes by a comment. To a screen reader the
 * field holds the open side alone.
 */
function openSide(field: HTMLElement, wanted: Side): void {
  const split = field.querySelector("[data-split]") !== null;
  const rows = [...field.querySelectorAll<HTMLElement>(ROW)];
  // A deleted file has no lines on the new side.
  const side = rows.some((row) => sideOf(row) === wanted) ? wanted : wanted === "old" ? "new" : "old";
  const path = pathAt(field);
  field.setAttribute("aria-label", `${split ? { old: "Old lines", new: "New lines" }[side] : "Lines"} of ${path}`);
  if (!split) return;
  field.dataset.side = side;
  for (const row of rows) {
    const open = sideOf(row) === side;
    if (open !== row.hasAttribute("aria-hidden")) continue;
    if (open) row.removeAttribute("contenteditable");
    else row.setAttribute("contenteditable", "false");
    if (open) row.removeAttribute("aria-hidden");
    else row.setAttribute("aria-hidden", "true");
  }
}

/** The row beside a row of Split, on its other side; null in the unified view, or where that side has no line there. */
function rowBeside(row: Element): HTMLElement | null {
  const side = sideOf(row);
  const other = side === "old" ? row.nextElementSibling : side === "new" ? row.previousElementSibling : null;
  return other instanceof HTMLElement && other.matches(ROW) ? other : null;
}

/** The row that takes a comment for `row`: itself, or for a kept line on Split's old side, the same line beside it. */
export const takesComment = (row: HTMLElement | null) => (row && !row.dataset.at ? rowBeside(row) : row);

/** What has the focus, as closely as the page says: the cursor's line in code, else the element. */
export const focusedAt = (): Element | null => cursorRow() ?? document.activeElement;

/** How many characters of the row's code stand before a place in it. */
function columnOf(row: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(row.querySelector(CODE) ?? row);
  if (before.comparePoint(node, offset) < 0) return 0;
  before.setEnd(node, offset);
  return before.toString().length;
}

/** Where a column of the row's code is in the page: a text node and an offset in it, or the code of an empty line. */
export function pointAt(row: HTMLElement, column: number): [Node, number] {
  const code = row.querySelector(CODE) ?? row;
  const texts = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  let left = column;
  let last: Node | null = null;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) return [node, left];
    left -= length;
    last = node;
  }
  return last ? [last, last.textContent?.length ?? 0] : [code, 0];
}

/** The column of a line's first character. */
export function firstColumn(row: HTMLElement): number {
  const text = row.querySelector(CODE)?.textContent ?? "";
  return text.length - text.trimStart().length;
}

/** Where the cursor last was in any file's code. */
let last: { row: HTMLElement; column: number } | null = null;

/** Puts the cursor on a line, at its first character. False where the line is in no field. */
export function putCursor(row: HTMLElement, column = firstColumn(row)): boolean {
  const field = row.closest<HTMLElement>(FIELD);
  if (!field) return false;
  const side = sideOf(row);
  if (side && field.dataset.side !== side) openSide(field, side);
  field.focus({ preventScroll: true });
  // As on a tab that isn't shown.
  if (document.activeElement !== field) return false;
  window.getSelection()?.collapse(...pointAt(row, column));
  // The browser says so only later.
  last = { row, column };
  return true;
}

/** What `reveal` sends up from an element the review is about to go to. */
export const REVEAL = "kd-reveal";

/** Asks the review to show `el` before it takes the focus: zen mode hides all but one change. */
export const reveal = (el: Element) => el.dispatchEvent(new Event(REVEAL, { bubbles: true }));

/** Goes to a line and gives it the focus, and marks once where that is. */
export function land(row: HTMLElement): void {
  reveal(row);
  row.scrollIntoView?.({ block: "center" });
  putCursor(row);
  markLanding(row);
}

/** The line lights up and fades, or stands lit a moment under reduced motion: the CSS says which. */
function markLanding(row: HTMLElement): void {
  // One at a time, so a key held down leaves no trail.
  for (const lit of document.querySelectorAll("[data-landed]")) lit.removeAttribute("data-landed");
  // Laid out without it, so that landing on the same line again starts over.
  void row.offsetWidth;
  row.setAttribute("data-landed", "");
  row.addEventListener("animationend", () => row.removeAttribute("data-landed"), { once: true });
}

/** The line in a field that a card stands under: a thread, a suggestion, a comment. None above the files. */
export function lineOver(card: Element): HTMLElement | null {
  // In zen mode it stands under the whole change and names its line.
  const said = card.closest<HTMLElement>("[data-said-at]");
  if (said) {
    const { saidAt, saidSide } = said.dataset;
    const line = `${ROW}[data-at="${saidAt}"][data-side="${saidSide}"]`;
    return said.closest(".kd-review-hunk")?.querySelector<HTMLElement>(line) ?? null;
  }
  const under = card.closest<HTMLElement>(".kd-review-span");
  const old = under?.dataset.under === "old";
  let row = under?.previousElementSibling;
  // Under a pair of Split's, the cards of both sides follow the two lines.
  while (row && !(row.matches(ROW) && (!old || sideOf(row) === "old"))) row = row.previousElementSibling;
  return row instanceof HTMLElement && row.closest(FIELD) ? row : null;
}

const firstRow = (file: HTMLElement) => file.querySelector<HTMLElement>(`${FIELD} ${OPEN_ROW}`);

/**
 * Goes to a file's top with the cursor on its first line. While the file draws no lines it takes the focus itself, and
 * the cursor goes in once it does.
 */
export function goToTop(file: HTMLElement): void {
  reveal(file);
  file.scrollIntoView?.({ block: "start" });
  const first = firstRow(file);
  if (first && putCursor(first)) markLanding(first);
  else file.focus({ preventScroll: true });
}

/**
 * Puts the cursor back in `review`'s code as what has the focus goes: where it was, or from a card under other lines
 * than the cursor's, on the line it stands under. False when there is no such line.
 */
export function backToCode(review: Element | null): boolean {
  const was = last?.row.isConnected && review?.contains(last.row) ? last : null;
  const under = document.activeElement && lineOver(document.activeElement);
  // The lines a comment is being written on say so in the page.
  const on = takesComment(was?.row ?? null);
  if (under && under !== on && !on?.hasAttribute("data-range")) return putCursor(under);
  return was !== null && putCursor(was.row, was.column);
}

/** Whether code is selected, in a review's lines or in a whole file. */
export const isSelecting = () =>
  document.activeElement?.matches(READ_ONLY) === true &&
  document.activeElement.contains(window.getSelection()?.focusNode ?? null) &&
  window.getSelection()?.isCollapsed === false;

/** Esc lets a selection go and leaves the cursor at its end. False when there is none, so Esc goes on as it would. */
export function letGo(e: { key: string; preventDefault: () => void }): boolean {
  const selection = window.getSelection();
  if (e.key !== "Escape" || !isSelecting() || !selection?.focusNode) return false;
  e.preventDefault();
  selection.collapse(selection.focusNode, selection.focusOffset);
  return true;
}

/** `read` of the cursor, again each time it or the focus moves. */
export function useCursor<T>(read: () => T): T {
  const [now, setNow] = useState(read);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `read` only reads the page.
  useEffect(() => {
    // focusout comes before the next element has the focus.
    const look = () => queueMicrotask(() => setNow(read));
    const moves = ["selectionchange", "focusin", "focusout"];
    for (const type of moves) document.addEventListener(type, look);
    // All the page hears when the focus goes into a frame, and comes back.
    for (const type of ["blur", "focus"]) window.addEventListener(type, look);
    return () => {
      for (const type of ["blur", "focus"]) window.removeEventListener(type, look);
      for (const type of moves) document.removeEventListener(type, look);
    };
  }, []);
  return now;
}

/** The status bar's words for the cursor: its line and column, and how much is selected. Null outside code. */
export function cursorWords(): string | null {
  const at = cursorAt();
  if (!at) return null;
  const { old, new: now } = at.row.querySelector<HTMLElement>(".kd-diff-line")?.dataset ?? {};
  const line = now === undefined ? `old line ${old}` : `Ln ${now}`;
  const selected = window.getSelection()?.toString().length ?? 0;
  return `${line}, Col ${at.column + 1}${selected > 0 ? ` · ${selected} selected` : ""}`;
}

/** An end of the selection: its row and column, and the text it stands in, which says whether React redrew it. */
type End = { row: HTMLElement; column: number; node: Node; text: string | null };

function endAt(node: Node | null, offset: number): End | null {
  const row = rowOf(node);
  return node && row ? { row, column: columnOf(row, node, offset), node, text: node.textContent } : null;
}

const stands = (end: End) => end.node.isConnected && end.node.textContent === end.text;

/** The selection in `file`'s code by lines and columns; null where either end is elsewhere. */
function selectionIn(file: HTMLElement): { anchor: End; focus: End } | null {
  const selection = window.getSelection();
  if (!selection || !inCode(document.activeElement) || !file.contains(document.activeElement)) return null;
  const anchor = endAt(selection.anchorNode, selection.anchorOffset);
  const focus = endAt(selection.focusNode, selection.focusOffset);
  return anchor && focus && file.contains(anchor.row) && file.contains(focus.row) ? { anchor, focus } : null;
}

/** Selects again what was selected, where its lines are still there but were drawn anew under it. */
function putBack({ anchor, focus }: { anchor: End; focus: End }): void {
  if (stands(anchor) && stands(focus)) return;
  if (!anchor.row.isConnected || !focus.row.isConnected) return;
  const selection = window.getSelection();
  const now = rowOf(selection?.focusNode ?? null);
  if (!selection?.focusNode || !now || now === focus.row) {
    const [from, to] = [pointAt(anchor.row, anchor.column), pointAt(focus.row, focus.column)];
    selection?.setBaseAndExtent(...from, ...to);
    return;
  }
  // It went to another line since, and the browser hasn't said so yet. The column there is known if `putCursor` did it.
  if (selection.isCollapsed) {
    if (last?.row === now) selection.collapse(...pointAt(now, last.column));
  } else if (rowOf(selection.anchorNode) === anchor.row) {
    selection.setBaseAndExtent(...pointAt(anchor.row, anchor.column), selection.focusNode, selection.focusOffset);
  }
}

/**
 * A selection dragged over Split's closed side goes on along its own: to the end of the line beside the pointer, or its
 * start from the new side. The browser would leave it where the pointer crossed over.
 */
function dragAcross(e: MouseEvent): void {
  const over = (e.target as Element).closest('.kd-review-row[contenteditable="false"], .kd-review-empty');
  const own = over?.closest(FIELD)?.querySelector(`${OPEN_ROW} ${CODE}`)?.getBoundingClientRect();
  if (!own) return;
  const x = Math.min(Math.max(e.clientX, own.left + 1), own.right - 1);
  const at = document.caretPositionFromPoint(x, e.clientY);
  // Where its own side has no line, the selection stays as it was.
  if (at && rowOf(at.offsetNode)?.matches(OPEN_ROW)) window.getSelection()?.extend(at.offsetNode, at.offset);
}

/** Takes the cursor to Split's other side: the line beside the cursor's, else the nearest after it, else before it. */
function crossOver(row: HTMLElement): boolean {
  const rows = [...(row.closest(FIELD)?.querySelectorAll<HTMLElement>(ROW) ?? [])];
  const at = rows.indexOf(row);
  const across = (r: HTMLElement) => sideOf(r) !== sideOf(row);
  const to = rowBeside(row) ?? rows.slice(at).find(across) ?? rows.slice(0, at).findLast(across);
  return to !== undefined && putCursor(to);
}

/**
 * ⇥ and ⇧⇥ from code go to the next or the previous control from the cursor's line; the browser would count from the
 * file's top, which may be far away. Split's old side comes before its new one, as if each were a field of its own.
 */
function leaveCode(e: KeyboardEvent): void {
  const row = e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey ? cursorRow() : null;
  if (!row) return;
  if (sideOf(row) === (e.shiftKey ? "new" : "old") && crossOver(row)) {
    e.preventDefault();
    return;
  }
  const side = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const controls = [...document.querySelectorAll<HTMLElement>(`button, a[href], ${FIELDS}, select, [tabindex]`)];
  const others = controls.filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled") &&
      !el.contains(row) &&
      row.compareDocumentPosition(el) & side &&
      // jsdom lays nothing out.
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
  const next = others.at(e.shiftKey ? -1 : 0);
  if (!next) return;
  e.preventDefault();
  next.focus();
}

/** What writes where the cursor stands. Refused in code; a comment's own box, between the lines, takes it. */
const WRITES = ["beforeinput", "paste", "cut"];
/** What writes where the pointer is. */
const DROPS = ["drop", "dragstart"];

const fromBox = (e: Event) => e.target instanceof Element && e.target.closest(FIELDS) !== null;

/** Whether something typed would go in `file`'s code: the cursor stays there while what is around it has the focus. */
export const holdsCursor = (file: HTMLElement) => {
  const node = window.getSelection()?.focusNode ?? null;
  return (
    file.contains(node) &&
    !!(node instanceof Element ? node : node?.parentElement)?.closest('[contenteditable="true"]')?.matches(READ_ONLY)
  );
};

/**
 * Refuses what writes in `file`'s code. An input method or a dead key writes before it can be refused: `begin` hears
 * that it starts and `end` that it is done. Returns what stops all this.
 */
export function refuseWrites(file: HTMLElement, on: { begin: () => void; end: () => void }): () => void {
  const refuse = (e: Event) => {
    if (!fromBox(e) && holdsCursor(file)) e.preventDefault();
  };
  const refuseDrop = (e: Event) => {
    if (!fromBox(e) && (e.target as Element).closest?.(READ_ONLY)) e.preventDefault();
  };
  const begin = (e: Event) => {
    if (!fromBox(e) && holdsCursor(file)) on.begin();
  };
  const end = (e: Event) => {
    if (!fromBox(e)) on.end();
  };
  for (const type of WRITES) document.addEventListener(type, refuse);
  for (const type of DROPS) file.addEventListener(type, refuseDrop);
  document.addEventListener("compositionstart", begin);
  document.addEventListener("compositionend", end);
  return () => {
    for (const type of WRITES) document.removeEventListener(type, refuse);
    for (const type of DROPS) file.removeEventListener(type, refuseDrop);
    document.removeEventListener("compositionstart", begin);
    document.removeEventListener("compositionend", end);
  };
}

/**
 * Keeps `article`'s field read-only and its cursor in place: marks the cursor's line (`data-cursor`), refuses what
 * writes, and puts the selection back where React draws the lines under it anew, as when their colours arrive.
 * Returns a count that goes up when the lines must be drawn afresh, since an input method wrote in them.
 */
export function useCodeField(article: RefObject<HTMLElement | null>): number {
  const [writes, setWrites] = useState(0);
  const at = useRef<ReturnType<typeof selectionIn>>(null);
  // As React draws, before it changes the lines: the browser may not have said yet what was selected since.
  const drawnOver = article.current && selectionIn(article.current);
  // Where an input method wrote, by the line's place in the file: the row itself is drawn afresh.
  const wrote = useRef<{ row: number; column: number } | null>(null);
  const had = useRef(false);

  useEffect(() => {
    const file = article.current;
    if (!file) return;
    let marked: HTMLElement | null = null;
    const follow = () => {
      const row = cursorRow();
      const mine = file.contains(row) ? row : null;
      if (mine !== marked) {
        marked?.removeAttribute("data-cursor");
        mine?.setAttribute("data-cursor", "");
        marked = mine;
      }
      if (inCode(document.activeElement)) at.current = selectionIn(file);
      if (mine && at.current) last = at.current.focus;
    };
    // focusout comes before the next element has the focus.
    const left = () => queueMicrotask(follow);
    let selecting = false;
    const drag = (e: MouseEvent) => {
      if (selecting && e.buttons === 1) dragAcross(e);
    };
    // A press on a line of Split's other side opens that side before the browser puts the cursor there.
    const press = (e: MouseEvent) => {
      const row = (e.target as Element).closest<HTMLElement>(ROW);
      selecting = (e.target as Element).closest(CODE) !== null;
      const field = row?.closest<HTMLElement>(FIELD);
      const side = row && sideOf(row);
      if (!field || !side || field.dataset.side === side) return;
      // What is selected on the side that closes goes, as from any other field.
      if (field.contains(window.getSelection()?.focusNode ?? null)) window.getSelection()?.removeAllRanges();
      openSide(field, side);
    };
    // It replaces what is selected, so nothing is, and what it wrote in the cursor's line goes as the line is drawn
    // afresh.
    const begin = () => {
      const selection = window.getSelection();
      if (!selection?.focusNode) return;
      // With everything selected the cursor can be on no line.
      const held = rowOf(selection.focusNode);
      const row = held ?? firstRow(file);
      if (!row) return;
      const column = held ? columnOf(row, selection.focusNode, selection.focusOffset) : 0;
      selection.collapse(...pointAt(row, column));
      wrote.current = { row: [...file.querySelectorAll(ROW)].indexOf(row), column };
    };
    const end = () => {
      if (wrote.current) setWrites((n) => n + 1);
    };
    const allow = refuseWrites(file, { begin, end });
    document.addEventListener("selectionchange", follow);
    file.addEventListener("mousedown", press);
    file.addEventListener("mousemove", drag);
    file.addEventListener("focusin", follow);
    file.addEventListener("focusout", left);
    file.addEventListener("keydown", leaveCode);
    return () => {
      document.removeEventListener("selectionchange", follow);
      file.removeEventListener("mousedown", press);
      file.removeEventListener("mousemove", drag);
      file.removeEventListener("focusin", follow);
      file.removeEventListener("focusout", left);
      file.removeEventListener("keydown", leaveCode);
      allow();
    };
  }, [article]);

  // The input method's words are gone from the lines drawn afresh, and the cursor is back where it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `writes` is why.
  useLayoutEffect(() => {
    const row = article.current?.querySelectorAll<HTMLElement>(ROW)[wrote.current?.row ?? -1];
    if (row) putCursor(row, wrote.current?.column);
    wrote.current = null;
  }, [article, writes]);

  // After each draw, since an opened gap draws lines on both sides.
  useLayoutEffect(() => {
    const field = article.current?.querySelector<HTMLElement>(FIELD);
    if (field) openSide(field, field.dataset.side === "old" ? "old" : "new");
  });

  // After each draw, before the browser says the selection moved.
  useLayoutEffect(() => {
    const file = article.current;
    if (!file) return;
    const first = firstRow(file);
    const [came, went] = [!had.current, !first && had.current];
    had.current = first !== null;
    if (first && came && document.activeElement === file) putCursor(first);
    if (went) at.current = null;
    const held = drawnOver ?? at.current;
    if (held && inCode(document.activeElement) && file.contains(document.activeElement)) putBack(held);
  });
  return writes;
}
