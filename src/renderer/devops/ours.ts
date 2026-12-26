import { typing } from "../keys.js";

/** Whether a key is pressed in `page`, or with the focus nowhere, but not in a dialog, a menu or a text field. */
export function pressedIn(e: KeyboardEvent, page: HTMLElement | null): boolean {
  if (e.defaultPrevented || typing(e.target) || !(e.target instanceof Element)) return false;
  if (e.target.closest("dialog, [role=dialog], [role=menu]")) return false;
  return e.target === document.body || page?.contains(e.target) === true;
}

/** The same for a key that can't change, which has no modifiers. `shift`: whether it is one that comes with ⇧. */
export function isOurs(e: KeyboardEvent, page: HTMLElement | null, shift = false): boolean {
  return !e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey === shift && pressedIn(e, page);
}
