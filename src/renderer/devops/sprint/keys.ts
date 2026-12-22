import type { KeyboardEvent } from "react";

/** Whether `e` is this letter by itself, pressed once. */
export const isKey = (e: KeyboardEvent, key: string) =>
  e.key === key && !(e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);

/** L and → open a row in place or go right, H and ← close it or go left: which of the two `e` asks for, if any. */
export function asksFor(e: KeyboardEvent): "open" | "close" | null {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  if (e.key === "l" || e.key === "ArrowRight") return "open";
  return e.key === "h" || e.key === "ArrowLeft" ? "close" : null;
}
