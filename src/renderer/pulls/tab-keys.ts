// The keys that go through a review's tabs, and to the ends of the list in one.

import type { KeyboardEvent } from "react";
import { typing } from "../keys.js";

/** Handles `gg` and `G` end-of-list motions; returns true when the event was handled. */
export function endKey(
  e: KeyboardEvent,
  pendingG: { current: boolean },
  onFirst: () => void,
  onLast: () => void,
): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  if (e.key === "G" && e.shiftKey) {
    pendingG.current = false;
    onLast();
  } else if (e.key === "g" && !e.shiftKey) {
    const second = pendingG.current;
    pendingG.current = !second;
    if (second) onFirst();
  } else {
    pendingG.current = false;
    return false;
  }
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/** Resolves ArrowLeft/ArrowRight/Home/End inside a horizontal tablist. */
export function arrowTab<T extends string>(key: string, tabs: readonly T[], current: T): T | undefined {
  const i = tabs.indexOf(current);
  if (key === "ArrowRight") return tabs[(i + 1) % tabs.length];
  if (key === "ArrowLeft") return tabs[(i - 1 + tabs.length) % tabs.length];
  if (key === "Home") return tabs[0];
  return key === "End" ? tabs.at(-1) : undefined;
}

/** How the keys go through `all` from the picked one: by steps, round the ends with `wrap`, and to its first and last. */
export function walk<T>(all: readonly T[], picked: T | undefined, wrap: boolean, goTo: (next: T | undefined) => void) {
  return {
    move: (by: number) => {
      if (picked === undefined) return;
      const next = all.indexOf(picked) + by;
      goTo(all[wrap ? (next + all.length) % all.length : Math.min(all.length - 1, Math.max(0, next))]);
    },
    first: () => goTo(all[0]),
    last: () => goTo(all.at(-1)),
  };
}
