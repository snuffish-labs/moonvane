import { fireEvent } from "@testing-library/react";
import { cursorRow } from "../../src/renderer/review/code-field.js";

type Of = { removed?: boolean; within?: ParentNode | undefined };

/** The row of a line that takes a comment: of the lines now, or with `removed`, of those the file lost. */
export const codeLine = (line: number, { removed = false, within = document }: Of = {}) =>
  within.querySelector<HTMLElement>(`.kd-review-row[data-side="${removed ? "old" : "new"}"][data-at="${line}"]`);

function drawn(line: number, of?: Of): HTMLElement {
  const row = codeLine(line, of);
  if (!row) throw new Error(`Line ${line} isn't drawn`);
  return row;
}

/** What a press on a line's + or numbers lands on: they are drawn on the line, beside its code. */
export const gutterOf = (row: HTMLElement) => row.querySelector(".kd-diff-line") as HTMLElement;

/** Presses the + of a line. */
export function commentOnLine(line: number, of?: Of): void {
  const gutter = gutterOf(drawn(line, of));
  fireEvent.mouseDown(gutter);
  fireEvent.mouseUp(gutter);
}

/** Puts the cursor on a line, or selects from its start to the end of another, as a click or a drag in code does. */
export function selectLines(from: number, to?: number, of?: Of): void {
  const [first, last] = [drawn(from, of), drawn(to ?? from, of)].map((row) => row.querySelector(".kd-diff-code"));
  if (!first || !last) throw new Error("No code");
  first.closest<HTMLElement>('[role="textbox"]')?.focus();
  const end: [Node, number] = to === undefined ? [first, 0] : [last, last.childNodes.length];
  window.getSelection()?.setBaseAndExtent(first, 0, ...end);
}

/** Puts the cursor on a line, as a click in its code does; jsdom places none. */
export const clickInLine = (line: number, of?: Of) => selectLines(line, undefined, of);

/** The line the cursor is on, as its file, side and number. */
export function cursorLine(): string | null {
  const row = cursorRow();
  const file = row?.closest(".kd-review-file")?.getAttribute("aria-label");
  return row ? `${file} ${row.dataset.side === "old" ? "old " : ""}${row.dataset.at}` : null;
}

/** The path of the file that has the focus, by the cursor in its code or whole. */
export const focusedFile = () => document.activeElement?.closest(".kd-review-file")?.getAttribute("aria-label") ?? null;

/** A box to write in under a line, not the lines themselves, which are a text field too. */
export const BOX = { name: /^(Comment|Edit)/ };
