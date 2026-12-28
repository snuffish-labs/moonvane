// The other uses of the name the cursor is on (DX7), marked in the file's drawn lines for as long as it stays on it.

import { type RefObject, useEffect } from "react";
import { cursorRow } from "../code/code-field.js";
import { nameAtCursor, usesOf } from "./name-at.js";

const HIGHLIGHT = "kd-name-uses";
// A shorter name, such as `i`, is in too many places to say anything.
const SHORTEST = 3;
// The grammars colour these as variables, but each stands for the object the code is in, which every method names.
const OWN = new Set(["this", "self", "super"]);

/** An unchanged line's second drawing, on Split's old side. */
const AGAIN = '[data-split] .kd-diff-line[data-kind="ctx"]:not([data-new])';

/** The uses to mark in `file`: none while the cursor isn't on a name there, nor when that is its only use. */
function usesAtCursor(file: Element): StaticRange[] {
  const name = file.contains(cursorRow()) ? nameAtCursor() : null;
  const uses = name && name.length >= SHORTEST && !OWN.has(name) ? usesOf(file, name) : [];
  return uses.filter((use) => !use.startContainer.parentElement?.closest(AGAIN)).length > 1 ? uses : [];
}

/** Marks every use in `article` of the name its cursor is on or has selected. */
export function useNameUses(article: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const file = article.current;
    // jsdom has no highlights.
    if (!file || !globalThis.CSS?.highlights) return;
    let shown: Highlight | null = null;
    const clear = () => {
      // The files share one highlight: another may have marked its own by now.
      if (shown && CSS.highlights.get(HIGHLIGHT) === shown) CSS.highlights.delete(HIGHLIGHT);
      shown = null;
    };
    const mark = () => {
      const uses = usesAtCursor(file);
      if (uses.length === 0) return clear();
      shown = new Highlight(...uses);
      CSS.highlights.set(HIGHLIGHT, shown);
    };
    // focusout comes before the next element has the focus.
    const left = () => queueMicrotask(mark);
    // Lines drawn anew, as when their colours arrive or a gap opens, hold uses of their own.
    const drawn = new MutationObserver(mark);
    drawn.observe(file, { childList: true, characterData: true, subtree: true });
    document.addEventListener("selectionchange", mark);
    file.addEventListener("focusin", mark);
    file.addEventListener("focusout", left);
    return () => {
      drawn.disconnect();
      document.removeEventListener("selectionchange", mark);
      file.removeEventListener("focusin", mark);
      file.removeEventListener("focusout", left);
      clear();
    };
  }, [article]);
}
