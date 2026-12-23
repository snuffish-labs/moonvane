import { type RefObject, useLayoutEffect, useState, useSyncExternalStore } from "react";

/** The sizes a panel can take, in the unit its divider uses. */
export interface PanelRange {
  usual: number;
  min: number;
  max: number;
}

const listeners = new Set<() => void>();
const onChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/**
 * A panel's size, kept on this computer under `name` (decision 0065) and shared by every panel drawn with that name.
 * A size the range has no room for now is drawn at the nearest that fits, and comes back once there is room. Spread
 * the result on the panel's `Divider`; `value` is the size to draw.
 */
export function usePanelSize(name: string, { usual, min, max }: PanelRange) {
  const store = `moonvane.size.${name}`;
  const text = useSyncExternalStore(onChange, () => localStorage.getItem(store));
  const kept = text === null ? usual : Number(text);
  const write = (change: () => void) => {
    change();
    for (const fn of listeners) fn();
  };
  return {
    value: Math.max(min, Math.min(max, Number.isFinite(kept) ? kept : usual)),
    min,
    max,
    onResize: (size: number) => write(() => localStorage.setItem(store, String(size))),
    onReset: () => write(() => localStorage.removeItem(store)),
  };
}

/** How wide the element is, kept current, for a range that depends on the room there is; null until it is drawn. */
export function useWidth(at: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  // Before the first paint, so a panel doesn't show at a size it has no room for.
  useLayoutEffect(() => {
    const el = at.current;
    if (!el) return;
    // A view that isn't shown has no width: it keeps the one it had.
    const measure = () => el.offsetWidth > 0 && setWidth(el.offsetWidth);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [at]);
  return width;
}
