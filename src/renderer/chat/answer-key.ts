import { useEffect, useState } from "react";
import { typing, windowKey } from "../keys.js";

/** A card this new hasn't been read: a click or ⌘↵ on it was meant for the one it took the place of. */
export const UNREAD_MS = 500;

/** Whether a sheet or panel stands over the view, wherever it is drawn. */
export const sheetOpen = () =>
  [...document.querySelectorAll('[role="dialog"]')].some((d) => d.closest("[hidden]") === null);

/**
 * ⌘↵ gives the open card's main answer from anywhere in the window while `on`. It never answers a card under a sheet,
 * whose own ⌘↵ it may be, nor one that just took the place of another, so a held or doubled ⌘↵ answers only one.
 */
export function useAnswerKey(on: boolean, mac: boolean, onAnswer: () => void) {
  const [shownAt] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter" || e.defaultPrevented || e.repeat || typing(e.target) || sheetOpen()) return;
      if (Date.now() - shownAt < UNREAD_MS) return;
      e.preventDefault();
      onAnswer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, mac, shownAt, onAnswer]);
}
