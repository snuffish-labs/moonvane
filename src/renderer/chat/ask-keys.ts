import { useEffect, useRef, useState } from "react";
import { layerOpen } from "../../ui/sheet-open.js";
import { UNREAD_MS } from "../answer-key.js";
import { isKey } from "../bound-keys.js";
import { pressed, typing } from "../keys.js";

const FIXED = ["Enter", "i", "o", "Escape"] as const;
const SHORTCUTS = ["session.archiveLater", "coordinator.takeBackLater"] as const;

/** What each key of a question does, by the key itself or by the shortcut that can change. */
export type AskActs = Partial<Record<(typeof FIXED)[number] | (typeof SHORTCUTS)[number], () => void>>;

const isPlain = (e: KeyboardEvent) => !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey;

const askedBy = (e: KeyboardEvent, acts: AskActs) =>
  SHORTCUTS.find((id) => acts[id] && isKey(e, id)) ??
  (isPlain(e) ? FIXED.find((key) => acts[key] && pressed(e, key)) : undefined);

/** The questions whose keys are on, oldest first. */
const asking: object[] = [];

/**
 * The keys of a question in the chat's column, while `on`: before any other of the window's, as a card or a full pane may have the same
 * one. Of two questions the newest has them. A press before you can have read it does nothing.
 */
export function useAskKeys(on: boolean, acts: AskActs) {
  const [shownAt] = useState(Date.now);
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    if (!on) return;
    const me = {};
    asking.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (asking.at(-1) !== me) return;
      const key = askedBy(e, latest.current);
      if (!key || typing(e.target) || layerOpen()) return;
      // On a button ↵ presses that one.
      if (key === "Enter" && e.target instanceof Element && e.target.closest("button, a")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && Date.now() - shownAt >= UNREAD_MS) latest.current[key]?.();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      asking.splice(asking.indexOf(me), 1);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [on, shownAt]);
}
