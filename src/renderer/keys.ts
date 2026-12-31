// MoonVane's window keys in one place (plan M2 S4): what the window answers to. What the `?` sheet lists is
// in `shortcuts/shortcut-groups.ts`, which loads with it.

import type { Way } from "../shared/ipc.js";

/** A view's scope, which the `?` sheet opens on; Space is a tab of its own that no view opens on. */
export type ShortcutScope =
  "Everywhere" | "Needs you" | "PRs" | "Session" | "Coordinator" | "Surface" | "Review" | "Work";

/** The key pressed with ⌘ on a Mac, or Ctrl elsewhere, "⇧" first with Shift ("⇧r"); null for anything else. */
export function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey ? `${e.shiftKey ? "⇧" : ""}${e.key.toLowerCase()}` : null;
}

/** Whether a key press types `key`, a letter in either case. */
export function pressed(e: KeyboardEvent, key: string): boolean {
  return e.key.toLowerCase() === key.toLowerCase();
}

/** Inputs that take no text: a key pressed on one is still a shortcut. */
const PICKS = /^(radio|checkbox|button|submit|reset)$/;

/** What you write in, whose letters aren't the view's keys: a field, and one that shows its text as it will look. */
export const FIELDS = "input, textarea, .kd-prose";

/** Whether a key went into a text field, where single keys are text, not shortcuts. A review's code takes no text. */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !PICKS.test(target.type);
  return (
    // A diff's code is one that takes no text; a comment's field between its lines does.
    (target.isContentEditable && !target.closest('[contenteditable="true"]')?.matches('[aria-readonly="true"]')) ||
    /^(TEXTAREA|SELECT)$/.test(target.tagName)
  );
}

/** What a session's terminal is drawn in. */
export const TERMINAL = ".kd-terminal";

/**
 * Whether a key pressed in a terminal goes to the program there, and not to the window: all of them but those with ⌘ on
 * a Mac, or with Ctrl⇧ elsewhere, where Ctrl alone is the program's.
 */
export const terminalKeeps = (e: KeyboardEvent, mac: boolean): boolean =>
  e.target instanceof Element && e.target.closest(TERMINAL) !== null && !(mac ? e.metaKey : e.ctrlKey && e.shiftKey);

/** Whether this window runs on macOS, where shortcuts use ⌘ instead of Ctrl. */
export const isMac = () => typeof navigator !== "undefined" && (navigator.userAgent?.includes("Macintosh") ?? false);

/** The chip for a ⌘ (Ctrl) key: ⌘N and ⇧⌘R on a Mac, CtrlN and Ctrl⇧R elsewhere. */
export function modKey(mac: boolean, key: string, shift = false): string {
  if (mac) return `${shift ? "⇧" : ""}⌘${key}`;
  return `Ctrl${shift ? "⇧" : ""}${key}`;
}

/** The chip for an ⌥ (Alt) key: ⌥↵ on a Mac, Alt↵ elsewhere. */
export const altKey = (mac: boolean, key: string) => `${mac ? "⌥" : "Alt"}${key}`;

/** Back or forward, by its key: ⌃⌘← and ⌃⌘→ on a Mac, Alt← and Alt→ elsewhere; null for any other. */
export function wayKey(e: KeyboardEvent, mac: boolean): Way | null {
  const isIts = mac ? e.metaKey && e.ctrlKey && !e.altKey : e.altKey && !e.metaKey && !e.ctrlKey;
  if (!isIts || e.shiftKey) return null;
  return e.key === "ArrowLeft" ? "back" : e.key === "ArrowRight" ? "forward" : null;
}

/** How that key is written on a Mac, as the list of shortcuts has it. */
export const WAY_KEYS: Record<Way, string> = { back: "⌃⌘←", forward: "⌃⌘→" };

/** The chip for the key that stops Claude while it uses another app. Main holds it (`src/main/other-apps/stop-key.ts`). */
export const stopKey = (mac: boolean) => (mac ? "⌃⌥⎋" : "Ctrl+Alt+.");
