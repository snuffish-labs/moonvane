// A drawn file that is far from the view. It stays drawn, so scrolling back shows it at once, but the browser leaves its
// lines out of its work until they come near, or a review gets slower with each file you have been past.

import { type RefObject, useContext, useLayoutEffect } from "react";
import { DiffsSizes } from "./LaterRows.js";

/**
 * Marks `article` with `data-far` and its height in `--tall` while it is a few screens away. Only then: what is left out
 * is also clipped, and a menu may reach past its file. Each time the file draws or the diffs' sizes change it is
 * measured again.
 */
export function FarFile({ article }: { article: RefObject<HTMLElement | null> }) {
  useContext(DiffsSizes);
  useLayoutEffect(() => {
    const el = article.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const near = () => {
      delete el.dataset.far;
      el.style.removeProperty("--tall");
    };
    const seen = new IntersectionObserver(
      (entries) => {
        const at = entries.at(-1);
        if (!at || at.isIntersecting) return near();
        const { height } = at.boundingClientRect;
        // Zen mode hides the files it isn't at, which have no height then.
        if (height === 0) return;
        el.style.setProperty("--tall", `${height}px`);
        el.dataset.far = "";
      },
      { root: el.closest(".kd-review-diffs"), rootMargin: "3000px 0px" },
    );
    seen.observe(el);
    return () => {
      seen.disconnect();
      near();
    };
  });
  return null;
}
