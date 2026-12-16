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
function leaveField(e: KeyboardEvent, main: HTMLElement | null): boolean {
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

/** A list j/k walk through: the attribute holds the selector of its rows (`data-nav-list=".kd-history-row"`). */
const LIST = "[data-nav-list]";

/** How long after a first g a second one still means the top, as vc's own gg in the chat. */
const GG_MS = 800;

/** The rows of a list that can take focus, in the order they are drawn. */
function rowsOf(list: Element): HTMLElement[] {
  const rows = list.querySelectorAll<HTMLElement>(list.getAttribute("data-nav-list") ?? "");
  return [...rows].filter((r) => !(r instanceof HTMLButtonElement && r.disabled) && drawn(r));
}

/** Where a key moves in a list of `count` rows from row `at` (-1 when focus is not on a row yet); null for other keys. */
function step(key: string, at: number, count: number, afterG: boolean): number | null {
  if (key === "j" || key === "ArrowDown") return Math.min(at + 1, count - 1);
  if (key === "k" || key === "ArrowUp") return Math.max(at - 1, 0);
  if (key === "G") return count - 1;
  if (key === "g" && afterG) return 0;
  return null;
}

/**
 * j/k (and the arrows), gg and G in the list focus is in (plan M2 K2): the sidebar, History, the pull requests. From
 * the view itself, with no row focused yet, they go to its first list. ↵ is the row's own: it presses the button.
 * `lastG` holds when a lone g was pressed, for gg.
 */
function listKey(e: KeyboardEvent, main: HTMLElement | null, lastG: { at: number }): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !(e.target instanceof HTMLElement)) return false;
  const list = e.target.closest(LIST) ?? (e.target === main ? main.querySelector(LIST) : null);
  if (!list) return false;
  const rows = rowsOf(list);
  const at = rows.indexOf(e.target);
  const afterG = e.key === "g" && e.timeStamp - lastG.at < GG_MS;
  lastG.at = e.key === "g" && !afterG ? e.timeStamp : 0;
  const to = step(e.key, at, rows.length, afterG);
  if (to === null || rows.length === 0) return false;
  e.preventDefault();
  rows[to]?.focus();
  return true;
}

/** The window's normal-mode keys, before its ⌘ keys: Esc out of a field, then j/k, gg and G in a list. */
export function normalKey(e: KeyboardEvent, main: HTMLElement | null, lastG: { at: number }): boolean {
  return leaveField(e, main) || listKey(e, main, lastG);
}

/** A pane inside the view that h and l stop at on their own: the shown session's chat column. */
const PANE = "[data-pane]";

/** Where focus lands in a pane: the sidebar's picked row, else its first; the view's target, else the view; the pane. */
function landing(pane: HTMLElement, main: HTMLElement): HTMLElement {
  if (pane === main) {
    const target = targetIn(main);
    return target && !target.closest(PANE) ? target : main;
  }
  if (!pane.matches(LIST)) return pane;
  const rows = rowsOf(pane);
  return rows.find((r) => r.getAttribute("aria-current") === "true") ?? rows[0] ?? pane;
}

/**
 * Space h and Space l (plan M2 K3): focus the pane on the left or right, from the sidebar through the shown session's
 * chat column to the view. Focus anywhere else, such as the title bar, counts as in the view.
 */
export function focusPane(step: -1 | 1, sidebar: HTMLElement | null, main: HTMLElement | null): void {
  if (!sidebar || !main) return;
  const chat = [...main.querySelectorAll<HTMLElement>(PANE)].find(drawn);
  const panes = chat ? [sidebar, chat, main] : [sidebar, main];
  const at = panes.findIndex((p) => p !== main && p.contains(document.activeElement));
  const to = panes[(at === -1 ? panes.length - 1 : at) + step];
  if (to) landing(to, main).focus({ preventScroll: true });
}

/** Space m: the shown session's message box, its chat column's target. */
export function focusMessageBox(main: HTMLElement | null): void {
  const box = main && [...main.querySelectorAll<HTMLElement>(`${PANE} ${TARGET}`)].find(drawn);
  box?.focus();
}
