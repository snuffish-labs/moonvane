// Whether help is on (issue 2833), and which mark's box is open. One for the window, so the status bar's chip knows it too.

import { useSyncExternalStore } from "react";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import { asking } from "../asking.js";
import { typing } from "../keys.js";
import { leaderWaits } from "../leader-waits.js";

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
/** The mark that opened by itself. */
let opened: string | null = null;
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
  if (help) endHelp();
  else {
    before = document.activeElement;
    opened = null;
    set(START);
  }
}

/** Whether an element shows: one in a rail that is folded away, in a view that has stepped aside, or in one that a start covers, doesn't. */
export const isShown = (el: Element) => !isAside(el) && !el.closest("[inert]") && (el.checkVisibility?.() ?? true);

/** The marks in sight, in the order they stand. */
const marks = () => [...document.querySelectorAll<HTMLElement>(".kd-help-mark")].filter(isShown);

/** Calls `act` once an element that stays in the page no longer shows; returns how to stop watching it. */
export function whenHidden(el: Element, act: () => void): () => void {
  const look = () => isShown(el) || act();
  const sized = new ResizeObserver(look);
  sized.observe(el);
  // What a start covers keeps its size.
  const covered = new MutationObserver(look);
  covered.observe(document.body, { subtree: true, attributeFilter: ["inert"] });
  return () => {
    sized.disconnect();
    covered.disconnect();
  };
}

/** Opens a mark's box, and gives the mark the focus so that what is around it scrolls into sight. */
export function openMark(id: string | undefined): void {
  set({ at: id ?? null, more: false });
  if (id !== undefined) document.getElementById(id)?.focus();
}

/** Goes to the next link in the open section, if there is one that way. */
function stepLinks(by: 1 | -1): boolean {
  const section = document.querySelector(".kd-help-section");
  const links = [...(section?.querySelectorAll<HTMLElement>("a[href]") ?? [])];
  const at = links.indexOf(document.activeElement as HTMLElement);
  // ⇧⇥ goes into it only from one of its links.
  const to = at === -1 && by === -1 ? undefined : links[at + by];
  to?.focus();
  return to !== undefined;
}

/** ⇥ and ⇧⇥: through the links of an open section, then on to the next part. */
export function stepMarks(by: 1 | -1): void {
  if (stepLinks(by)) return;
  const all = marks();
  const at = all.findIndex((m) => m.id === help?.at);
  // From none, ⇧⇥ goes to the last.
  openMark(all.at((at === -1 && by === -1 ? -1 : at + by) % all.length)?.id);
}

/**
 * The first mark in the view opens as help starts. They come one by one in any order, so it gives way to one that stands
 * before it, until you do something.
 */
export function markDrawn(id: string): void {
  const untouched = help?.at === opened && !help?.more && document.activeElement?.id === opened;
  if (help !== START && !untouched) return;
  opened = marks()[0]?.id ?? id;
  if (opened !== help?.at) openMark(opened);
}

/**
 * When the open mark goes, the mark of the same part takes its place, as when another row is picked, or else the first
 * one. It takes the focus only if that went with the mark, and nothing opens while you write.
 */
export function markGone(id: string, part: string): void {
  if (help?.at !== id) return;
  const rest = marks().filter((m) => m.id !== id);
  const next = (rest.find((m) => m.dataset.part === part) ?? rest[0])?.id;
  if (typing(document.activeElement)) set({ at: null, more: false });
  else if (document.activeElement === document.body) openMark(next);
  else set({ at: next ?? null, more: false });
}

export function toggleMore(): void {
  if (!help?.at) return;
  // The text it folds away may have the focus.
  if (help.more) document.getElementById(help.at)?.focus();
  set({ ...help, more: !help.more });
}

/** Whether a press can be one of help's own keys: not in a text field, under a sheet, after Space or a question's own. */
export const forHelp = (e: KeyboardEvent): boolean =>
  !(e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || layerOpen() || leaderWaits()) &&
  !(asking.length > 0 && (e.key === "Enter" || e.key === "Escape"));
