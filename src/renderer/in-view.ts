// What every list the keys move through without moving focus (the : line, the palette, Needs you) needs to stay usable from the keyboard (issue 377).
import { type MouseEvent, useCallback, useLayoutEffect, useRef } from "react";

/**
 * Keeps the list's highlighted option (`id`, the field's aria-activedescendant, or the open card) in sight: whenever
 * it, or the rows in `order`, change, it scrolls the least way that shows all of it. A scroll by mouse stays until
 * either changes.
 */
export function useActiveInView(id: string | undefined, order = ""): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new order moves the highlighted row without changing id.
  useLayoutEffect(() => {
    if (id) document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }, [id, order]);
}

/**
 * Whether a mouse move really moved the pointer. Chromium sends one when the list scrolls under a still pointer, as
 * it does when the keys move the highlight past the rows that fit; that one must not take the highlight back.
 */
export function usePointerMoved(): (e: MouseEvent) => boolean {
  const last = useRef<{ x: number; y: number } | null>(null);
  return useCallback((e: MouseEvent) => {
    const was = last.current;
    last.current = { x: e.screenX, y: e.screenY };
    // The first one may be that scroll too, as the list opened under the pointer.
    return was !== null && (was.x !== e.screenX || was.y !== e.screenY);
  }, []);
}
