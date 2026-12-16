// Where focus goes in the window's normal mode (plan M2 K1, decision 0016): into the view you pick, and back out of a
// text field on Esc.
import { type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";

/** The element a view wants focus on when it is shown: its open card, first row or message box. */
const TARGET = "[data-view-focus]";

/** How long a view may take to draw what it wants focused, such as History reading its rows. */
const LATE_MS = 2000;

/** Whether an element is shown: a view that steps aside (a session under its Review tab) is `hidden`. */
const drawn = (el: Element) => el.closest("[hidden]") === null;

/** The shown view's focus target in the window's main region, if it has drawn one. */
function targetIn(main: HTMLElement): HTMLElement | null {
  return [...main.querySelectorAll<HTMLElement>(TARGET)].find(drawn) ?? null;
}

/** Whether a sheet or popover is open over the window; a view's own overlay (vc's "Starting") sits inside `main`. */
const sheetOver = (main: HTMLElement) =>
  [...document.querySelectorAll('[role="dialog"]')].some((d) => !main.contains(d));

/** Whether focus is nowhere in particular: on the page, or on the main region itself. */
const idle = (main: HTMLElement) =>
  document.activeElement === null || document.activeElement === document.body || document.activeElement === main;

/**
 * Moves focus into the shown view whenever `shown` changes: its target, or the main region until a target that is
 * drawn late (rows read from disk) appears. A focus the user moves meanwhile wins, and so does an open sheet.
 */
export function useViewFocus(main: RefObject<HTMLElement | null>, shown: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` is the trigger: focus moves each time the view changes.
  useEffect(() => {
    const region = main.current;
    if (!region || sheetOver(region)) return;
    const target = targetIn(region);
    if (target) return target.focus();
    region.focus({ preventScroll: true });
    const late = new MutationObserver(() => {
      const found = targetIn(region);
      if (!found) return;
      late.disconnect();
      if (idle(region)) found.focus();
    });
    late.observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    const stop = setTimeout(() => late.disconnect(), LATE_MS);
    return () => {
      late.disconnect();
      clearTimeout(stop);
    };
  }, [main, shown]);
}

/**
 * Esc in a text field outside a sheet leaves it, as Esc leaves insert mode: focus goes to the view's target, or to
 * the main region when the field is the target (the message box). A field that used Esc itself prevents it.
 */
export function leaveField(e: KeyboardEvent, main: HTMLElement | null): boolean {
  if (e.key !== "Escape" || e.defaultPrevented || !main || !typing(e.target)) return false;
  if (!(e.target instanceof HTMLElement) || e.target.closest('[role="dialog"]')) return false;
  const target = targetIn(main);
  e.target.blur();
  (target && target !== e.target ? target : main).focus({ preventScroll: true });
  return true;
}

/** The keyboard's mode: typing into a field, or normal, where single keys act. */
export type KeyMode = "normal" | "insert";

/** The mode, from where focus is: INSERT in a text field, NORMAL anywhere else. */
export function useKeyMode(): KeyMode {
  const [mode, setMode] = useState<KeyMode>(() => (typing(document.activeElement) ? "insert" : "normal"));
  useEffect(() => {
    // focusout comes before the next focusin, so read where focus landed once both have run.
    const update = () => queueMicrotask(() => setMode(typing(document.activeElement) ? "insert" : "normal"));
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return mode;
}
