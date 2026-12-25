// Maximize and restore (plan TL14): a pane that fills its workspace, or the stage or the plan that fills the session.
// Whoever draws the part keeps whether it is maximized; this holds what they share: the ways back, and focus.
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { isAside } from "../../ui/sheet-open.js";
import { typing } from "../keys.js";

/** Asks what covers the shown session's chat to give it back, as the message box's keys do before they focus it. */
const UNCOVER_CHAT = "kd-uncover-chat";

export const uncoverChat = () => window.dispatchEvent(new Event(UNCOVER_CHAT));

/** Whether a layer that Esc closes first is open; one left open in a view that has stepped aside doesn't count. */
const layerOpen = () =>
  [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')].some((layer) => !isAside(layer));

/** What is maximized now, from the outside in: Esc restores the innermost, one at a time. */
const restores: symbol[] = [];

/**
 * While `on`, Esc calls `restore` when nothing else wants it: no layer open, no text field focused, no one took it.
 * `fills` is the workspace for a pane, outside whatever fills the session in it.
 */
export function useEscRestores(on: boolean, fills: "workspace" | "session", restore: () => void): void {
  const latest = useRef(restore);
  latest.current = restore;
  useEffect(() => {
    if (!on) return;
    const me = Symbol();
    if (fills === "workspace") restores.unshift(me);
    else restores.push(me);
    let free = false;
    // Read before anyone handles the key: a menu that Esc closes is gone by the time it gets here.
    const before = (e: KeyboardEvent) => {
      free = e.key === "Escape" && restores.at(-1) === me && !typing(e.target) && !layerOpen();
    };
    const after = (e: KeyboardEvent) => {
      if (!free || e.defaultPrevented) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", before, true);
    window.addEventListener("keydown", after);
    return () => {
      restores.splice(restores.indexOf(me), 1);
      window.removeEventListener("keydown", before, true);
      window.removeEventListener("keydown", after);
    };
  }, [on, fills]);
}

/** While `on`, calls `restore` when the message box's keys ask for the chat back. */
export function useUncovered(on: boolean, restore: () => void): void {
  const latest = useRef(restore);
  latest.current = restore;
  useEffect(() => {
    if (!on) return;
    const show = () => latest.current();
    window.addEventListener(UNCOVER_CHAT, show);
    return () => window.removeEventListener(UNCOVER_CHAT, show);
  }, [on]);
}

/**
 * For what covers the chat while `on`: Esc and the message box's keys restore it, and focus moves into `part` when it
 * was outside, then back to where it was.
 */
export function useCoversChat(on: boolean, part: RefObject<HTMLElement | null>, restore: () => void): void {
  useEscRestores(on, "session", restore);
  // At once, so the message box is back before the key that asked focuses it.
  useUncovered(on, () => flushSync(restore));
  const from = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (on) {
      if (part.current?.contains(at)) return;
      from.current = at;
      part.current?.focus({ preventScroll: true });
      return;
    }
    const back = from.current;
    from.current = null;
    // Focus the user has moved out of the part meanwhile stays where they put it.
    if (back instanceof HTMLElement && (at === document.body || part.current?.contains(at))) back.focus();
  }, [on, part]);
}

/** Whether session `id` shows its stage now, beside the chat or over it; with `over`, only when over it. */
export const stageShows = (id: string, over = false) =>
  document.querySelector(
    `[data-session="${CSS.escape(id)}"] .kd-session-stage-pane${over ? "[data-maximized]" : ""}`,
  ) !== null;
