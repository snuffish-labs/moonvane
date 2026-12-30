import { useEffect, useState } from "react";
import type { ShortcutId } from "../shared/default-keys.js";
import { layerOpen } from "../ui/sheet-open.js";
import { isKey } from "./bound-keys.js";
import { isMac, pressed, typing, windowKey } from "./keys.js";

/** A card this new hasn't been read: a click or ⌘↵ on it was meant for the one it took the place of. */
export const UNREAD_MS = 500;

/** On these ↵ is theirs: it presses, picks or types. */
const TAKES_ENTER = "button, a, input, label, summary";

/** In a list j and k walk its rows, and gg and G go to its ends (`focus.ts`). */
const walks = (key: string, target: EventTarget | null) =>
  ["j", "k", "g", "G"].includes(key) && target instanceof Element && target.closest("[data-nav-list]") !== null;

/** Whether a press is `key`, `⇧R` with Shift, and no other modifier. */
function isSingle(e: KeyboardEvent, key: string): boolean {
  const shift = key.startsWith("⇧");
  return pressed(e, shift ? key.slice(1) : key) && e.shiftKey === shift && !e.metaKey && !e.ctrlKey && !e.altKey;
}

/** The list a field opens under itself, such as the message box's / menu. */
const listOf = (field: EventTarget | null) =>
  field instanceof Element ? document.getElementById(field.getAttribute("aria-controls") ?? "") : null;

/** Hears a press that `is` says is its own, anywhere in the window but in a text field or under a sheet or menu. */
function usePress(on: boolean, is: (e: KeyboardEvent) => boolean, onPress: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!is(e) || e.defaultPrevented || e.repeat || typing(e.target) || layerOpen()) return;
      e.preventDefault();
      onPress();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, is, onPress]);
}

/** A single key, such as R, ⇧R or ↵, while `on`. */
export function useSingleKey(on: boolean, key: string, onPress: () => void) {
  const is = (e: KeyboardEvent) =>
    isSingle(e, key) &&
    !walks(key, e.target) &&
    !(key === "Enter" && e.target instanceof Element && e.target.closest(TAKES_ENTER));
  usePress(on, is, onPress);
}

/** A shortcut that can change, on the key it is bound to, while `on`. */
export function useShortcut(on: boolean, id: ShortcutId, onPress: () => void, mac = isMac()) {
  // A list the focus is in comes first.
  const moves = (e: KeyboardEvent) => walks(e.key, e.target) && !e.metaKey && !e.ctrlKey && !e.altKey;
  usePress(on, (e) => isKey(e, id, mac) && !moves(e), onPress);
}

/**
 * ⌘↵ gives the open card's main answer from anywhere in the window while `on`. It never answers a card under a sheet or
 * menu, whose own ⌘↵ it may be, nor one that just took the place of another, so a held or doubled ⌘↵ answers only one.
 * In a text field it is that field's, but for one that `writesIn` names, where it answers in place of what it does there.
 */
export function useAnswerKey(
  on: boolean,
  mac: boolean,
  onAnswer: () => void,
  writesIn?: (field: EventTarget | null) => boolean,
) {
  const [shownAt] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const isIts = (e: KeyboardEvent, list?: Element | null) =>
      windowKey(e, mac) === "enter" && !e.defaultPrevented && !layerOpen(list);
    const isRead = () => Date.now() - shownAt >= UNREAD_MS;
    const onKey = (e: KeyboardEvent) => {
      if (!isIts(e) || e.repeat || typing(e.target) || !isRead()) return;
      e.preventDefault();
      onAnswer();
    };
    // Before the field hears it. A press too soon does nothing there either, as it was meant for a card.
    const onWriting = (e: KeyboardEvent) => {
      if (e.isComposing || !typing(e.target) || !writesIn?.(e.target) || !isIts(e, listOf(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && isRead()) onAnswer();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onWriting, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onWriting, true);
    };
  }, [on, mac, shownAt, onAnswer, writesIn]);
}
