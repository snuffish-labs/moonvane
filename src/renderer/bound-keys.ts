// The window's shortcuts as they are bound (decision 1997): a handler asks `isKey`, and what shows a key asks
// `useKeys`, by the shortcut's id. Neither names a key itself, so a changed one acts and shows at once.

import { useSyncExternalStore } from "react";
import type { ShortcutId } from "../shared/default-keys.js";
import type { Way } from "../shared/ipc.js";
import { editsText, fitsMenu, type KeyMap, keyOf, keyText } from "../shared/key-map.js";
import { isMac, terminalKeeps, typing, wayKey } from "./keys.js";

declare global {
  /**
   * The keys as they were bound when the window was made, from its preload. The answer panel and a phone's page have
   * none, since they show no key that can change.
   */
  var moonvaneKeys: KeyMap;
}

/** What a shortcut's chip shows. */
export type Chips = (id: ShortcutId) => string;

const chipsOf =
  (keys: KeyMap, mac: boolean): Chips =>
  (id) =>
    keyText(keys[id], mac);
const boundTo = (keys: KeyMap) => ({ keys, mac: chipsOf(keys, true), other: chipsOf(keys, false) });

let bound: ReturnType<typeof boundTo> | undefined;
const now = () => {
  bound ??= boundTo(globalThis.moonvaneKeys);
  return bound;
};
const listeners = new Set<() => void>();

export const boundKeys = (): KeyMap => now().keys;

let isPaused = false;
/** While on, no press is a shortcut: a row of Settings waits for a new key, which may be one that another has. */
export function pauseKeys(on: boolean): void {
  isPaused = on;
}

/** Main's keys, each time one changes. */
export function setKeys(keys: KeyMap): void {
  bound = boundTo(keys);
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/**
 * Whether a press is the shortcut's key. One that types or deletes never is, in a text field, and in a terminal only
 * the window's own are, and the one that folds it.
 */
export function isKey(e: KeyboardEvent, id: ShortcutId, mac = isMac()): boolean {
  if (id !== "session.shell" && terminalKeeps(e, mac)) return false;
  const key = now().keys[id];
  return !isPaused && keyOf(e, mac) === key && !(editsText(key) && typing(e.target));
}

/** Back or forward, when a press is its key and neither a terminal's nor one a row of Settings waits for. */
export const wayOf = (e: KeyboardEvent, mac = isMac()): Way | null =>
  isPaused || terminalKeeps(e, mac) ? null : wayKey(e, mac);

/** Whether a press is any shortcut's key: what a text field lets through, though it keeps the keys that move in it. */
export function isBound(e: KeyboardEvent, mac = isMac()): boolean {
  const key = keyOf(e, mac);
  return !isPaused && key !== null && !(editsText(key) && typing(e.target)) && Object.values(now().keys).includes(key);
}

/** What a press does, of a view's `acts` by their shortcuts, as `isKey` says. */
export function actOf<T>(e: KeyboardEvent, acts: Partial<Record<ShortcutId, T>>, mac = isMac()): T | undefined {
  const id = (Object.keys(acts) as ShortcutId[]).find((one) => isKey(e, one, mac));
  return id && acts[id];
}

/** `isKey` for a shortcut of the application menu, which the page answers to only when the menu can't have its key. */
export const isMenuKey = (e: KeyboardEvent, id: ShortcutId, mac = isMac()): boolean =>
  !fitsMenu(now().keys[id]) && isKey(e, id, mac);

/** The text of each shortcut's chip as bound now, for words that are said once, such as a notice. */
export const chipsNow = (mac = isMac()): Chips => (mac ? now().mac : now().other);

/** The text of each shortcut's chip, drawn again when a key changes. */
export function useKeys(mac = isMac()): Chips {
  const chips = () => chipsNow(mac);
  return useSyncExternalStore(subscribe, chips, chips);
}
