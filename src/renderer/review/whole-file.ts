// The cursor in a whole file (DX8, decision 0075): the peek's code and a code block opened large are the same read-only
// text field as a review's lines. Every line says its number (`data-no`), and lines not drawn yet stand as one text
// with the first one's, so where the cursor is, is a line and a column whichever way they stand.

import { type RefObject, useEffect, useRef, useState } from "react";
import { fieldProps, holdsCursor, refuseWrites } from "../code/code-field.js";

const LINE = "[data-no]";

type Place = { no: number; column: number };
type Held = { anchor: Place; focus: Place };

/** What makes a whole file's code the field. */
export const wholeFileProps = (name: string) => ({ ...fieldProps(name), "data-whole-file": "" });

const lineOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(LINE) ?? null;

function placeAt(node: Node | null, offset: number): Place | null {
  const line = lineOf(node);
  if (!node || !line) return null;
  const before = document.createRange();
  before.selectNodeContents(line);
  before.setEnd(node, offset);
  const lines = before.toString().split("\n");
  return { no: Number(line.dataset.no) + lines.length - 1, column: lines.at(-1)?.length ?? 0 };
}

/** Where a line's column is in the page now: a text and an offset in it, or an empty line's code. */
function pointAt(field: HTMLElement, { no, column }: Place): [Node, number] | null {
  const line = [...field.querySelectorAll<HTMLElement>(LINE)].findLast((l) => Number(l.dataset.no) <= no);
  if (!line) return null;
  const above = (line.textContent ?? "").split("\n").slice(0, no - Number(line.dataset.no));
  let left = above.reduce((n, text) => n + text.length + 1, column);
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) return [node, left];
    left -= length;
  }
  return [line.querySelector("code") ?? line, 0];
}

/** What is selected in `field`, by lines and columns; null where that is elsewhere. */
function heldIn(field: HTMLElement): Held | null {
  const selection = window.getSelection();
  if (!selection || !holdsCursor(field)) return null;
  const anchor = placeAt(selection.anchorNode, selection.anchorOffset);
  const focus = placeAt(selection.focusNode, selection.focusOffset);
  return anchor && focus ? { anchor, focus } : null;
}

function hold(field: HTMLElement, { anchor, focus }: Held): void {
  const [from, to] = [pointAt(field, anchor), pointAt(field, focus)];
  if (from && to) window.getSelection()?.setBaseAndExtent(...from, ...to);
}

/** Gives a whole file the focus, with the cursor on a line's first character. */
export function openAt(field: HTMLElement, no: number): void {
  const line = field.querySelector(`[data-no="${no}"]`)?.textContent ?? "";
  const at = { no, column: line.length - line.trimStart().length };
  field.focus({ preventScroll: true });
  hold(field, { anchor: at, focus: at });
}

/** The status bar's words for the cursor in a whole file, as a review's code has them; null elsewhere. */
export function wholeFileWords(): string | null {
  const field = document.activeElement;
  const at = field instanceof HTMLElement && field.matches("[data-whole-file]") ? heldIn(field)?.focus : null;
  if (!at) return null;
  const selected = window.getSelection()?.toString().length ?? 0;
  return `Ln ${at.no}, Col ${at.column + 1}${selected > 0 ? ` · ${selected} selected` : ""}`;
}

/**
 * Keeps `box`, a whole file, read-only and its cursor in place: marks the cursor's line (`data-cursor`), and puts the
 * selection back where lines are drawn anew under it, as when they come near or their colours arrive. Returns a count
 * that goes up when the lines must be drawn afresh, since an input method wrote in them.
 */
export function useWholeFile(box: RefObject<HTMLElement | null>): number {
  const [writes, setWrites] = useState(0);
  const at = useRef<Held | null>(null);
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    let marked: HTMLElement | null = null;
    let writing = false;
    const mark = () => {
      const line = document.activeElement === field ? lineOf(window.getSelection()?.focusNode ?? null) : null;
      // Lines not drawn yet are one text, which is no line.
      const mine = line?.hasAttribute("data-later") ? null : line;
      if (mine === marked) return;
      marked?.removeAttribute("data-cursor");
      mine?.setAttribute("data-cursor", "");
      marked = mine;
    };
    const follow = () => {
      if (writing) return;
      at.current = heldIn(field) ?? at.current;
      mark();
    };
    // focusout comes before the next element has the focus.
    const left = () => queueMicrotask(mark);
    const drawn = new MutationObserver((changes) => {
      if (writing || !at.current || document.activeElement !== field) return;
      // Lines drawn elsewhere leave the selection alone, which may be newer than the browser has said.
      const { anchorNode, focusNode } = window.getSelection() ?? {};
      if (!changes.some(({ target }) => [anchorNode, focusNode].some((end) => end && target.contains(end)))) return;
      const now = heldIn(field);
      if (JSON.stringify(now) !== JSON.stringify(at.current)) hold(field, at.current);
      mark();
    });
    drawn.observe(field, { childList: true, subtree: true });
    const allow = refuseWrites(field, {
      begin: () => {
        // It replaces what is selected, so nothing is.
        if (at.current) hold(field, { anchor: at.current.focus, focus: at.current.focus });
        at.current = heldIn(field) ?? at.current;
        writing = true;
      },
      end: () => {
        if (!writing) return;
        writing = false;
        setWrites((n) => n + 1);
      },
    });
    document.addEventListener("selectionchange", follow);
    field.addEventListener("focusin", mark);
    field.addEventListener("focusout", left);
    return () => {
      drawn.disconnect();
      allow();
      document.removeEventListener("selectionchange", follow);
      field.removeEventListener("focusin", mark);
      field.removeEventListener("focusout", left);
    };
  }, [box]);
  return writes;
}
