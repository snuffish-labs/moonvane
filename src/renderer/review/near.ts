import { type RefObject, useEffect, useState } from "react";

/**
 * Whether `ref` has come near what shows of the `scroller` it is in, a screen or two away; it stays true once it has. Where the page can't
 * tell (no IntersectionObserver), everything counts as near, and so does what is known to be from the start (`isNear`).
 */
export function useNear(ref: RefObject<HTMLElement | null>, scroller: string, isNear = false): boolean {
  const [near, setNear] = useState(isNear || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    // Measured against its own scroll, so the margin reaches past what it clips.
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
      root: el.closest(scroller),
      rootMargin: "1500px 0px",
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, near, scroller]);
  return near;
}
