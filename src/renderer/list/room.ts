// How much room a view has: by the window, and for a panel beside its list, as DevOps and the pull requests have one.

import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

/** Whether the window is this wide, by a media query such as `(min-width: 1280px)`. */
export function useWindow(width: string): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(width).matches);
  useEffect(() => {
    const query = window.matchMedia(width);
    const changed = () => setWide(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [width]);
  return wide;
}

/** The view's least width for a list of about 640px beside the panel: what a 1280px window leaves beside the sidebar. */
const LEAST = 1040;

/** Whether the view has room for the panel beside a list, kept current as the window or the sidebar is resized. */
export function useRoom(root: RefObject<HTMLElement | null>, shown: boolean): boolean {
  const window1280 = useWindow("(min-width: 1280px)");
  const [fits, setFits] = useState<boolean | null>(null);
  // Before the first paint, so a list beside a wide sidebar doesn't show the panel first.
  useLayoutEffect(() => {
    const el = shown ? root.current : null;
    if (!el) return;
    // A view that isn't shown has no width: it keeps what it had.
    const measure = () => el.offsetWidth > 0 && setFits(el.offsetWidth >= LEAST);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [root, shown]);
  // Until it is measured, by the window alone.
  return fits ?? window1280;
}
