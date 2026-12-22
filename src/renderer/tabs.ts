/** A key as React's event or the window's own has it. */
type TabKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "preventDefault">;

/** The tab after `tab` in `tabs`, or before it with `back`, wrapping round. */
export function nextTab<T>(tabs: readonly T[], tab: T, back: boolean): T {
  const at = tabs.indexOf(tab) + (back ? -1 : 1);
  return tabs[(at + tabs.length) % tabs.length] ?? tab;
}

/**
 * Tab and ⇧Tab step through a row of tabs, wrapping, with a ⇥ chip at the row's end: from the search field of the
 * palette and the shortcuts sheet, where focus stays in the field, and from anywhere but a text field in the pull
 * request inbox and review. Says whether it took the key.
 */
export function stepTabs<T>(e: TabKey, tabs: readonly T[], tab: T, pick: (next: T) => void): boolean {
  if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return false;
  e.preventDefault();
  pick(nextTab(tabs, tab, e.shiftKey));
  return true;
}
