// The name in the diff that the peek looks up (plan RX18): the one selected, under the pointer, or on the
// line the focus is in. Rows say their file and code in the page, so all three read it from there.

import { cursorRow, focusedAt } from "../code/code-field.js";
import { pathAt } from "../code/file-at.js";

/**
 * A name in a line of the diff: the file it is read in, whether a grammar marks it there as a function or a type, and
 * where it is drawn, for the peek to open at.
 */
export type NamePlace = { name: string; path: string; marked: boolean; at: Range };

const CODE = ".kd-diff-code";
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
/** Tokens whose words name nothing: `return`, a string's text, all of a comment. */
const WORDS = '.kd-code:is([data-kind="keyword"], [data-kind="string"], [data-kind="number"], [data-inside="comment"])';
/** The functions and types, which a grammar marks: what a line is about, and what a resting pointer looks up. */
const MARKED = '.kd-code:is([data-kind="function"], [data-kind="type"], [data-kind="tag"])';

/** The names in a line's code, in its order. */
function namesIn(code: Element): NamePlace[] {
  const path = pathAt(code);
  if (!path) return [];
  const texts = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const found: NamePlace[] = [];
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const token = node.parentElement;
    if (token?.closest(WORDS)) continue;
    for (const m of (node.textContent ?? "").matchAll(NAME)) {
      const at = document.createRange();
      at.setStart(node, m.index);
      at.setEnd(node, m.index + m[0].length);
      found.push({ name: m[0], path, at, marked: Boolean(token?.closest(MARKED)) });
    }
  }
  return found;
}

/**
 * Every place in `file`'s drawn lines that says `name` as a whole word, a comment's too. The ranges are static: a live
 * one is updated at each change to the page, and a name on each of a thousand lines made drawing them take seconds.
 */
export function usesOf(file: Element, name: string): StaticRange[] {
  const found: StaticRange[] = [];
  for (const code of file.querySelectorAll(`.kd-review-row ${CODE}`)) {
    if (!code.textContent.includes(name)) continue;
    const texts = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode())
      for (const m of (node.textContent ?? "").matchAll(NAME)) {
        if (m[0] !== name) continue;
        const [startOffset, endOffset] = [m.index, m.index + name.length];
        found.push(new StaticRange({ startContainer: node, startOffset, endContainer: node, endOffset }));
      }
  }
  return found;
}

/**
 * The file `name` is drawn in while its code has no colours yet: until then any word counts as a name, such as the `if`
 * a line starts with, and none is marked.
 */
export const uncolouredFile = (name: NamePlace | undefined): Element | null =>
  name?.at.startContainer.parentElement?.closest("[data-colouring]") ?? null;

/** Calls `then` once `file` has its colours, or can't have them. */
export function onceColoured(file: Element, then: () => void): void {
  const seen = new MutationObserver(() => {
    if (file.hasAttribute("data-colouring")) return;
    seen.disconnect();
    then();
  });
  seen.observe(file, { attributeFilter: ["data-colouring"] });
}

/** Functions and types first, then the rest, each name once. */
function inTurn(names: NamePlace[]): NamePlace[] {
  const all = [...names.filter((n) => n.marked), ...names.filter((n) => !n.marked)];
  return all.filter((n, i) => all.findIndex((m) => m.name === n.name) === i);
}

/** Where the pointer is, by what it is over and its place in the window. */
export type Pointer = { over: Element; x: number; y: number };

const holds = (r: DOMRect, { x, y }: Pointer) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** The name of a function or a type the pointer rests on. */
export function markedUnder(pointer: Pointer): NamePlace | null {
  const code = pointer.over.closest(CODE);
  return code
    ? (namesIn(code).find((n) => n.marked && [...n.at.getClientRects()].some((r) => holds(r, pointer))) ?? null)
    : null;
}

const withRest = (first: NamePlace, names: NamePlace[]) => [
  first,
  ...inTurn(names).filter((n) => n.name !== first.name),
];

/** The names gd looks up from the selection, one press after another: the one selected, then the others on its line. */
export function namesSelected(): NamePlace[] {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0);
  const code = range.startContainer.parentElement?.closest(CODE);
  const names = code ? namesIn(code) : [];
  const text = selection.toString().trim();
  const first = names.find((n) => n.name === text && range.isPointInRange(n.at.startContainer, n.at.startOffset));
  return first ? withRest(first, names) : [];
}

/** The name the cursor is on, or the one selected; null on more than a name, and on a word that names nothing. */
export function nameAtCursor(): string | null {
  const { isCollapsed = true, focusNode = null, focusOffset = 0 } = window.getSelection() ?? {};
  const code = cursorRow()?.querySelector(CODE);
  if (!code || !focusNode) return null;
  if (!isCollapsed) return namesSelected()[0]?.name ?? null;
  return namesIn(code).find((n) => n.at.isPointInRange(focusNode, focusOffset))?.name ?? null;
}

const under = (names: NamePlace[], pointer: Pointer) =>
  names.find((n) => [...n.at.getClientRects()].some((r) => holds(r, pointer)));

/** The names gd looks up from the pointer: the one under it, then the others on its line. */
export function namesUnder(pointer: Pointer): NamePlace[] {
  const code = pointer.over.closest(CODE);
  const names = code ? namesIn(code) : [];
  const first = under(names, pointer);
  return first ? withRest(first, names) : [];
}

/** Where the name under the pointer is; null on a keyword, a comment, a string or a number, which name nothing. */
export function nameUnder(pointer: Pointer): Range | null {
  const code = pointer.over.closest(CODE);
  return (code && under(namesIn(code), pointer)?.at) ?? null;
}

/**
 * The names gd looks up from the focus: the one at the cursor, then the others on its line; from a hunk's head, those
 * on the first line it changes.
 */
export function namesByFocus(): NamePlace[] {
  const el = focusedAt();
  const hunk = el?.closest(".kd-review-hunk-head")?.closest(".kd-review-hunk");
  const changed = hunk?.querySelector('.kd-diff-line:not([data-kind="ctx"])')?.closest(".kd-review-row");
  const code = (el?.closest(".kd-review-row") ?? changed)?.querySelector(CODE);
  const names = code ? namesIn(code) : [];
  const { focusNode, focusOffset } = window.getSelection() ?? {};
  const at = focusNode && names.find((n) => n.at.isPointInRange(focusNode, focusOffset ?? 0));
  return at ? withRest(at, names) : inTurn(names);
}
