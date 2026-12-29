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

/** A divider's `unit` where its panel has a percent of the box they share. */
export const shareOfParent = (divider: HTMLElement) => (divider.parentElement as HTMLElement).offsetWidth / 100;

/** The width of `ref`'s element, for a range that depends on the room there is; 0 until it is drawn. */
export const useWidth = (ref: RefObject<HTMLElement | null>): number => useLength(ref, "offsetWidth");

/** The height of `ref`'s element, as `useWidth` has its width. */
export const useHeight = (ref: RefObject<HTMLElement | null>): number => useLength(ref, "offsetHeight");

function useLength(ref: RefObject<HTMLElement | null>, which: "offsetWidth" | "offsetHeight"): number {
  const [length, setLength] = useState(0);
  // Before the first paint, so a panel doesn't jump to its size.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setLength(el[which]);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [ref, which]);
  return length;
}
