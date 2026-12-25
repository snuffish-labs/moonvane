import { typing } from "../keys.js";

/**
 * Whether a key is `page`'s own: ones pressed in it, or with the focus nowhere, but not in a dialog, a menu or a text
 * field. `shift`: whether it is one that comes with ⇧.
 */
export function isOurs(e: KeyboardEvent, page: HTMLElement | null, shift = false): boolean {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey !== shift) return false;
  if (typing(e.target) || !(e.target instanceof Element)) return false;
  if (e.target.closest("dialog, [role=dialog], [role=menu]")) return false;
  return e.target === document.body || page?.contains(e.target) === true;
}
