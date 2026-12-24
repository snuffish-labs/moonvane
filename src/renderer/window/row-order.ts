// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import { type FocusEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { WorkspaceEntry } from "./Window.js";

export type Sort = "own" | "recent";

/** Kept on this computer, as the sidebar's width is. */
const STORE = "moonvane.workspaceSort";
/** How long the rows keep still after the pointer last moved over them. */
export const STILL_MS = 3000;

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const onSort = (sort: Sort) => {
  localStorage.setItem(STORE, sort);
  for (const fn of listeners) fn();
};

const activeAt = (row: WorkspaceEntry) =>
  Math.max(...row.sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]).map((s) => s.activeAt ?? 0));

/** The rows as `sort` has them; rows that tie keep your order. */
export function sorted(rows: readonly WorkspaceEntry[], sort: Sort): readonly WorkspaceEntry[] {
  return sort === "own" ? rows : [...rows].sort((a, b) => activeAt(b) - activeAt(a));
}

/** The rows in the order of `ids`, the last ones shown; one that wasn't there yet comes last. */
function asShown(rows: readonly WorkspaceEntry[], ids: readonly string[]): readonly WorkspaceEntry[] {
  const place = (row: WorkspaceEntry) => {
    const at = ids.indexOf(row.id);
    return at < 0 ? ids.length : at;
  };
  return [...rows].sort((a, b) => place(a) - place(b));
}

/** Whether the pointer or the keyboard is at work in the list, and what the list spreads on itself to tell. */
function useAtWork() {
  const [pointer, setPointer] = useState(false);
  const [focused, setFocused] = useState<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const leave = () => {
    clearTimeout(timer.current);
    setPointer(false);
  };
  return {
    // A row that is archived with the focus on it goes without a blur.
    atWork: pointer || focused?.isConnected === true,
    hold: {
      onPointerMove: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(leave, STILL_MS);
        setPointer(true);
      },
      onPointerLeave: leave,
      // A click leaves focus on its row too, but then nothing walks the list.
      onFocus: (e: FocusEvent) => setFocused(e.target.matches(":focus-visible") ? e.target : null),
      onBlur: (e: FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null);
      },
    },
  };
}

/**
 * The rows in the order picked at the list's heading. They don't move while you reach for one: while the pointer moves
 * over the list, the keyboard walks it, hints label it or a session is `dragged`.
 */
export function useRowOrder(all: readonly WorkspaceEntry[], dragged: boolean) {
  const sort = useSyncExternalStore<Sort>(subscribe, () =>
    localStorage.getItem(STORE) === "recent" ? "recent" : "own",
  );
  const { atWork, hold } = useAtWork();
  const [hinted, onHints] = useState(false);
  const shown = useRef<{ sort: Sort; ids: string[] }>({ sort, ids: [] });
  const wanted = sorted(all, sort);
  // Picking another order shows at once.
  const rows =
    (atWork || hinted || dragged) && shown.current.sort === sort ? asShown(wanted, shown.current.ids) : wanted;
  shown.current = { sort, ids: rows.map((r) => r.id) };
  return { rows, sort, onSort, hold, onHints };
}

export type RowOrder = ReturnType<typeof useRowOrder>;
