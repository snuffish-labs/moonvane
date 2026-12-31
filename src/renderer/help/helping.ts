// Whether help is on (issue 2833), and which mark's box is open. One for the window, so the status bar's chip knows it too.

import { useSyncExternalStore } from "react";
import { isAside } from "../../ui/sheet-open.js";
import { typing } from "../keys.js";

/** `at`: the mark whose box is open, by its id; none until the first mark is drawn, or once the open one has gone. */
interface Help {
  at: string | null;
  /** The box shows the guide's whole section. */
  more: boolean;
}

const START: Help = { at: null, more: false };

let help: Help | null = null;
/** What had the focus before, which gets it back. */
let before: Element | null = null;
const listeners = new Set<() => void>();

function set(next: Help | null): void {
  help = next;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Null while help is off. */
export const useHelp = (): Help | null => useSyncExternalStore(subscribe, () => help);

export function endHelp(): void {
  if (!help) return;
  const inHelp = document.activeElement?.closest(".kd-help-mark, .kd-help-box");
  if (inHelp && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
  before = null;
  set(null);
}

export function toggleHelp(): void {
  if (help) return endHelp();
  before = document.activeElement;
  set(START);
}

/** The marks in sight, in the order they stand. */
const marks = () => [...document.querySelectorAll<HTMLElement>(".kd-help-mark")].filter((m) => !isAside(m));

/** Opens a mark's box, and gives the mark the focus so that what is around it scrolls into sight. */
export function openMark(id: string | undefined): void {
  set({ at: id ?? null, more: false });
  if (id !== undefined) document.getElementById(id)?.focus();
}

export function stepMarks(by: 1 | -1): void {
  const all = marks();
  const at = all.findIndex((m) => m.id === help?.at);
  // From none, ⇧⇥ goes to the last.
  openMark(all.at((at === -1 && by === -1 ? -1 : at + by) % all.length)?.id);
}

/** The first mark drawn opens as help starts. */
export function markDrawn(id: string): void {
  if (help === START) openMark(id);
}

/** The first mark takes the place of the open one when its part goes, unless you write something meanwhile. */
export function markGone(id: string): void {
  if (help?.at !== id) return;
  if (typing(document.activeElement)) set({ at: null, more: false });
  else openMark(marks().find((m) => m.id !== id)?.id);
}

export function toggleMore(): void {
  if (help) set({ ...help, more: !help.more });
}
