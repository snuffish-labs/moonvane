// The cursor in a file's code (DX5, decision 0075): each file's lines are one text field that nothing typed changes, so
// the browser gives them a real cursor, the platform's own keys and a selection. Where the cursor is, is read from the
// page alone, as the ranges in range.ts are.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

const FIELD = '.kd-review-lines[role="textbox"]';
const ROW = ".kd-review-row";
const CODE = ".kd-diff-code";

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
function pointAt(row: HTMLElement, column: number): [Node, number] {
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
function firstColumn(row: HTMLElement): number {
  const text = row.querySelector(CODE)?.textContent ?? "";
  return text.length - text.trimStart().length;
}

/** Puts the cursor on a line, at its first character. False where the line is in no field, as in Split. */
function putCursor(row: HTMLElement, column = firstColumn(row)): boolean {
  const field = row.closest<HTMLElement>(FIELD);
  if (!field) return false;
  field.focus({ preventScroll: true });
  window.getSelection()?.collapse(...pointAt(row, column));
  return true;
}

/** Gives a line the focus: the cursor, or in Split its +. */
export function focusLine(row: HTMLElement): void {
  if (!putCursor(row)) row.querySelector<HTMLElement>("button.kd-review-add")?.focus({ preventScroll: true });
}

const firstRow = (file: HTMLElement) => file.querySelector<HTMLElement>(`${FIELD} ${ROW}`);

/**
 * Goes to a file's top with the cursor on its first line. While the file draws no lines it takes the focus itself, and
 * the cursor goes in once it does.
 */
export function goToTop(file: HTMLElement): void {
  file.scrollIntoView?.({ block: "start" });
  const first = firstRow(file);
  if (!first || !putCursor(first)) file.focus({ preventScroll: true });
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
  const [from, to] = [pointAt(anchor.row, anchor.column), pointAt(focus.row, focus.column)];
  window.getSelection()?.setBaseAndExtent(...from, ...to);
}

/**
 * ⇥ and ⇧⇥ from code go to the next or the previous control from the cursor's line; the browser would count from the
 * file's top, which may be far away.
 */
function leaveCode(e: KeyboardEvent): void {
  const row = e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey ? cursorRow() : null;
  if (!row) return;
  const side = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const controls = [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")];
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

const fromBox = (e: Event) => e.target instanceof Element && e.target.closest("textarea, input") !== null;

/** Whether something typed would go in `file`'s code: the cursor stays there while the review around it has the focus. */
const holdsCursor = (file: HTMLElement) => {
  const node = window.getSelection()?.focusNode ?? null;
  return file.contains(node) && !!(node instanceof Element ? node : node?.parentElement)?.closest(FIELD);
};

/**
 * Keeps `article`'s field read-only and its cursor in place: marks the cursor's line (`data-cursor`), refuses what
 * writes, and puts the selection back where React draws the lines under it anew, as when their colours arrive.
 * Returns a count that goes up when the lines must be drawn afresh, since an input method wrote in them.
 */
export function useCodeField(article: RefObject<HTMLElement | null>): number {
  const [writes, setWrites] = useState(0);
  const at = useRef<ReturnType<typeof selectionIn>>(null);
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
    };
    // focusout comes before the next element has the focus.
    const left = () => queueMicrotask(follow);
    const refuse = (e: Event) => {
      if (!fromBox(e) && holdsCursor(file)) e.preventDefault();
    };
    const refuseDrop = (e: Event) => {
      if (!fromBox(e) && (e.target as Element).closest?.(FIELD)) e.preventDefault();
    };
    // An input method or a dead key writes before it can be refused. It replaces what is selected, so nothing is, and
    // what it wrote in the cursor's line goes as the line is drawn afresh.
    const begin = (e: Event) => {
      const selection = window.getSelection();
      if (fromBox(e) || !selection?.focusNode || !holdsCursor(file)) return;
      // With everything selected the cursor can be on no line.
      const held = rowOf(selection.focusNode);
      const row = held ?? firstRow(file);
      if (!row) return;
      const column = held ? columnOf(row, selection.focusNode, selection.focusOffset) : 0;
      selection.collapse(...pointAt(row, column));
      wrote.current = { row: [...file.querySelectorAll(ROW)].indexOf(row), column };
    };
    const end = (e: Event) => {
      if (!fromBox(e) && wrote.current) setWrites((n) => n + 1);
    };
    document.addEventListener("selectionchange", follow);
    file.addEventListener("focusin", follow);
    file.addEventListener("focusout", left);
    for (const type of WRITES) document.addEventListener(type, refuse);
    for (const type of DROPS) file.addEventListener(type, refuseDrop);
    file.addEventListener("keydown", leaveCode);
    document.addEventListener("compositionstart", begin);
    document.addEventListener("compositionend", end);
    return () => {
      document.removeEventListener("selectionchange", follow);
      file.removeEventListener("focusin", follow);
      file.removeEventListener("focusout", left);
      for (const type of WRITES) document.removeEventListener(type, refuse);
      for (const type of DROPS) file.removeEventListener(type, refuseDrop);
      file.removeEventListener("keydown", leaveCode);
      document.removeEventListener("compositionstart", begin);
      document.removeEventListener("compositionend", end);
    };
  }, [article]);

  // The input method's words are gone from the lines drawn afresh, and the cursor is back where it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `writes` is why.
  useLayoutEffect(() => {
    const row = article.current?.querySelectorAll<HTMLElement>(ROW)[wrote.current?.row ?? -1];
    if (row) putCursor(row, wrote.current?.column);
    wrote.current = null;
  }, [article, writes]);

  // After each draw, before the browser says the selection moved.
  useLayoutEffect(() => {
    const file = article.current;
    if (!file) return;
    const first = firstRow(file);
    const [came, went] = [!had.current, !first && had.current];
    had.current = first !== null;
    if (first && came && document.activeElement === file) putCursor(first);
    // The lines went with the cursor in them, as V folds the file it is in: the file has the focus for the next key.
    if (went && at.current && document.activeElement === document.body) file.focus({ preventScroll: true });
    if (went) at.current = null;
    if (at.current && inCode(document.activeElement) && file.contains(document.activeElement)) putBack(at.current);
  });
  return writes;
}
