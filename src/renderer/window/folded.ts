// The coordinators whose sessions the sidebar folds, by the `link` that stays a session's across launches. Kept on this
// computer, as the sidebar's width is.

import { useCallback, useSyncExternalStore } from "react";
import { isLed } from "./sessions.js";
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

/** Folds the sessions of the coordinator with this `link`, or shows them. */
export function fold(link: string, on: boolean): void {
  const others = linksIn(localStorage.getItem(STORE)).filter((l) => l !== link);
  localStorage.setItem(STORE, [...others, ...(on ? [link] : [])].join(" "));
  for (const fn of listeners) fn();
}

/** Whether a row is a coordinator's whose sessions are folded. One with no sessions has nothing to fold. */
export function useFolded(): (row: WorkspaceEntry) => boolean {
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(STORE));
  return useCallback(
    (row) => isLed(row) && row.sessions.length > 1 && linksIn(kept).includes(row.sessions[0]?.link ?? ""),
    [kept],
  );
}

/** The sessions the sidebar lists, top to bottom: of a folded coordinator's only the one `shown`, which has its place. */
export const listed = (
  rows: readonly WorkspaceEntry[],
  folded: (row: WorkspaceEntry) => boolean,
  shown: string | null,
) => rows.flatMap((row) => (folded(row) ? row.sessions.filter((s, i) => i === 0 || isShown(s, shown)) : row.sessions));

/** Whether `session` is the one shown, or a plan whose earlier phase is. */
export const isShown = (session: SessionEntry, shown: string | null): boolean =>
  session.id === shown || session.earlierPhases?.some((e) => e.id === shown) === true;
