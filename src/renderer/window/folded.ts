// The sessions whose own ones the sidebar folds, by the `link` that stays a session's across launches. Kept on this
// computer, as the sidebar's width is.

import { useCallback, useSyncExternalStore } from "react";
import { isTree, outOfFold } from "./sessions.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

const STORE = "moonvane.coordinatorsFolded";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

const linksIn = (kept: string | null) => (kept ? kept.split(" ") : []);

/** Folds what stands under the session with this `link`, or shows it. */
export function fold(link: string, on: boolean): void {
  const others = linksIn(localStorage.getItem(STORE)).filter((l) => l !== link);
  localStorage.setItem(STORE, [...others, ...(on ? [link] : [])].join(" "));
  for (const fn of listeners) fn();
}

/** Whether the sessions a row lists under its first are folded. */
export function useFolded(): (row: WorkspaceEntry) => boolean {
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(STORE));
  return useCallback((row) => isTree(row) && linksIn(kept).includes(row.sessions[0]?.link ?? ""), [kept]);
}

/**
 * The sessions the sidebar lists, top to bottom: under a folded row only those that need you, and the one `shown`, which
 * has its place.
 */
export const listed = (
  rows: readonly WorkspaceEntry[],
  folded: (row: WorkspaceEntry) => boolean,
  shown: string | null,
) =>
  rows.flatMap((row) => {
    if (!folded(row)) return row.sessions;
    return row.sessions.filter((s) => s === row.focus || outOfFold(row, s) || isShown(s, shown));
  });

/** Whether `session` is the one shown, or a plan whose earlier phase is. */
export const isShown = (session: SessionEntry, shown: string | null): boolean =>
  session.id === shown || session.earlierPhases?.some((e) => e.id === shown) === true;
