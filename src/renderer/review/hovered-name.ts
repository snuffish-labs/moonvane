// The name under the pointer in a review's code (DX4), marked for as long as the pointer is on it.

import { type RefObject, useEffect } from "react";
import { nameUnder } from "../pulls/name-at.js";

const HIGHLIGHT = "kd-hovered-name";

/** Marks the name under the pointer in `article`, but not while a press drags a selection: then that is what answers. */
export function useHoveredName(article: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = article.current;
    // jsdom has no highlights.
    if (!el || !globalThis.CSS?.highlights) return;
    const clear = () => void CSS.highlights.delete(HIGHLIGHT);
    const move = (e: MouseEvent) => {
      const name = e.buttons === 0 ? nameUnder({ over: e.target as Element, x: e.clientX, y: e.clientY }) : null;
      if (name) CSS.highlights.set(HIGHLIGHT, new Highlight(name));
      else clear();
    };
    // The lines move under a still pointer: the name it marked is no longer the one it is on.
    const pane = el.closest(".kd-review-diffs");
    el.addEventListener("mousemove", move);
    el.addEventListener("mouseleave", clear);
    pane?.addEventListener("scroll", clear, { passive: true });
    return () => {
      el.removeEventListener("mousemove", move);
      el.removeEventListener("mouseleave", clear);
      pane?.removeEventListener("scroll", clear);
      clear();
    };
  }, [article]);
}
