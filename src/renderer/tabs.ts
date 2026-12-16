import type { KeyboardEvent } from "react";

/** The tab after `tab` in `tabs`, or before it with `back`, wrapping round. */
function nextTab<T>(tabs: readonly T[], tab: T, back: boolean): T {
  const at = tabs.indexOf(tab) + (back ? -1 : 1);
  return tabs[(at + tabs.length) % tabs.length] ?? tab;
}

/**
 * Tab and ⇧Tab in a search field step through the tabs under it, wrapping, and focus stays in the field: the palette
 * and the shortcuts sheet, which show a ⇥ chip at the row's end. Says whether it took the key.
 */
export function stepTabs<T>(e: KeyboardEvent, tabs: readonly T[], tab: T, pick: (next: T) => void): boolean {
  if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return false;
  e.preventDefault();
  pick(nextTab(tabs, tab, e.shiftKey));
  return true;
}
