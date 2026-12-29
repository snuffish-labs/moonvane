// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import { type DragEvent, type FocusEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SessionDrag } from "./drag.js";
import type { WorkspaceEntry } from "./Window.js";

export type Sort = "own" | "recent";

/** Kept on this computer, as the sidebar's width is. */
const STORE = "moonvane.workspaceSort";
/** How long the rows keep still after the pointer last moved over them, or a key last stepped through them. */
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

/** A row's sessions, with the earlier phases of a plan, which have no row. */
const allIn = (row: WorkspaceEntry) => row.sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]);

const activeAt = (row: WorkspaceEntry) => Math.max(...allIn(row).map((s) => s.activeAt ?? 0));

/** Pinned rows, then those with a session that waits for you, then the rest. */
function groupOf(row: WorkspaceEntry): number {
  if (row.pinned !== undefined) return 0;
  return allIn(row).some((s) => s.ring === "waiting" || s.asks) ? 1 : 2;
}

/** Each row with the one that stands under it, which moves with it. */
function heads(rows: readonly WorkspaceEntry[]): WorkspaceEntry[][] {
  const under = (row: WorkspaceEntry) => rows.find((r) => r.id === row.under?.row);
  return rows.flatMap((row) => (under(row) ? [] : [[row, ...rows.filter((r) => under(r) === row)]]));
}

/**
 * The rows as `sort` has them, the pinned ones first as you pinned them, so their ⌘ numbers hold, then those that need
 * you. Rows that tie keep your order.
 */
function sorted(rows: readonly WorkspaceEntry[], sort: Sort): readonly WorkspaceEntry[] {
  const pin = (head: WorkspaceEntry[]) => head.find((r) => r.pinned !== undefined)?.pinned;
  const active = (head: WorkspaceEntry[]) => Math.max(...head.map(activeAt));
  return heads(rows)
    .sort(
      (a, b) =>
        headGroup(a) - headGroup(b) ||
        (pin(a) ?? 0) - (pin(b) ?? 0) ||
        (sort === "recent" && pin(a) === undefined ? active(b) - active(a) : 0),
    )
    .flat();
}

/** The rows in the order of `ids`, the last ones shown; one that wasn't there yet comes last. */
function asShown(rows: readonly WorkspaceEntry[], ids: readonly string[]): readonly WorkspaceEntry[] {
  const place = ([row]: WorkspaceEntry[]) => {
    const at = row ? ids.indexOf(row.id) : -1;
    return at < 0 ? ids.length : at;
  };
  return heads(rows)
    .sort((a, b) => place(a) - place(b))
    .flat();
}

/** The group a head stands in: a drag moves it within that one, since the list sorts the groups. */
const headGroup = (head: WorkspaceEntry[]) => Math.min(...head.map(groupOf));

/**
 * Where the row `dragged` lands at height `y` of `list`: the ids of all rows as they then show, and of its group as
 * `kept`, the rows in your order, then has it. The two differ while the list holds still a row that needed you a moment
 * ago, which goes back to its place later. Null for a row that doesn't move: a cloud session's, which main has no place
 * for, and the one under it.
 */
function landingAt(
  rows: readonly WorkspaceEntry[],
  kept: readonly WorkspaceEntry[],
  dragged: string,
  list: Element,
  y: number,
) {
  const all = heads(rows);
  const head = all.find(([row]) => row?.id === dragged);
  if (!head || head[0]?.focus.cloud) return null;
  const group = all.filter((h) => headGroup(h) === headGroup(head) && !h[0]?.focus.cloud);
  const others = group.filter((h) => h !== head);
  const boxes = new Map([...list.children].map((el) => [el.getAttribute("data-row"), el.getBoundingClientRect()]));
  const above = others.filter(([row]) => {
    const box = boxes.get(row?.id ?? null);
    return box !== undefined && box.top + box.height / 2 < y;
  });
  const below = others.filter((h) => !above.includes(h));
  const next = [...above, head, ...below].values();
  const inGroup = kept.filter((r) => others.some(([row]) => row?.id === r.id)).map((r) => r.id);
  const before = below[0]?.[0]?.id;
  const after = above.at(-1)?.[0]?.id;
  inGroup.splice(before === undefined ? inGroup.indexOf(after ?? "") + 1 : inGroup.indexOf(before), 0, dragged);
  return {
    group: inGroup,
    all: all.flatMap((h) => (group.includes(h) ? (next.next().value ?? h) : h)).map((r) => r.id),
  };
}

const rowIds = (rows: readonly WorkspaceEntry[]) => rows.map((r) => r.id).join();

/** Whether the pointer or the keyboard is at work in the list, or steps through its sessions, and what the list spreads on itself to tell. */
function useAtWork() {
  const [pointer, setPointer] = useState(false);
  const [focused, setFocused] = useState<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const leave = () => {
    clearTimeout(timer.current);
    setPointer(false);
  };
  const stir = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPointer(false), STILL_MS);
    setPointer(true);
  }, []);
  return {
    stir,
    // A row that is archived with the focus on it goes without a blur.
    atWork: pointer || focused?.isConnected === true,
    hold: {
      onPointerMove: stir,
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
 * over the list, the keyboard walks it, hints label it or something is dragged. A dragged row makes room for itself where
 * it would land, and a drop asks `place` to put the rows with these ids in that order.
 */
export function useRowOrder(
  all: readonly WorkspaceEntry[],
  drag: Pick<SessionDrag, "on" | "row">,
  place: (ids: string[]) => Promise<boolean>,
) {
  const sort = useSyncExternalStore<Sort>(subscribe, () =>
    localStorage.getItem(STORE) === "recent" ? "recent" : "own",
  );
  const { atWork, hold, stir } = useAtWork();
  const [hinted, onHints] = useState(false);
  const shown = useRef<{ sort: Sort; rows: readonly WorkspaceEntry[] }>({ sort, rows: [] });
  const pinning = useRef(false);
  const wanted = sorted(all, sort);
  // Where the dragged row would land; once dropped, until main has put it there.
  const [lastLanding, setLanding] = useState<(NonNullable<ReturnType<typeof landingAt>> & { dropped: boolean }) | null>(
    null,
  );
  // A drag that Esc ended, or that was let go elsewhere, leaves the rows as they were, in the same frame.
  const landing = lastLanding?.dropped || drag.row !== null ? lastLanding : null;
  useEffect(() => {
    if (drag.row === null) setLanding((l) => (l?.dropped ? l : null));
  }, [drag.row]);
  // Another order or a pin of yours shows at once. A plan's next phase gets a pin by itself, so that one waits.
  const picked =
    shown.current.sort !== sort ||
    (pinning.current && shown.current.rows.some((was) => all.some((r) => r.id === was.id && r.pinned !== was.pinned)));
  if (picked) pinning.current = false;
  const still = (atWork || hinted || drag.on) && !picked;
  const base = still
    ? asShown(
        wanted,
        shown.current.rows.map((r) => r.id),
      )
    : wanted;
  shown.current = { sort, rows: base };
  const rows = landing ? asShown(base, landing.all) : base;
  /** Tells of a pin you put on or take off, and `false` when it failed. */
  const onPin = (asked: boolean) => {
    pinning.current = asked;
  };
  const landed = async ({ group, all: ids }: NonNullable<typeof landing>) => {
    // In your order the other groups' places are kept. From recent activity, your order starts as what you see.
    if (await place(sort === "own" ? group : ids)) {
      shown.current = { sort: "own", rows: asShown(shown.current.rows, ids) };
      onSort("own");
    }
    setLanding(null);
  };
  const takes = {
    onDragOver: (e: DragEvent) => {
      if (drag.row === null) return;
      // "Its own row" stands in the list, and takes the session itself.
      const at = e.defaultPrevented ? null : landingAt(rows, wanted, drag.row, e.currentTarget, e.clientY);
      if (at) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
      if (at?.all.join() !== landing?.all.join()) setLanding(at && { ...at, dropped: false });
    },
    onDragLeave: (e: DragEvent) => {
      if (drag.row === null || (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) return;
      setLanding(null);
    },
    onDrop: (e: DragEvent) => {
      if (drag.row === null || e.defaultPrevented || !landing) return;
      e.preventDefault();
      if (landing.all.join() === rowIds(base)) return setLanding(null);
      setLanding({ ...landing, dropped: true });
      void landed(landing);
    },
  };
  return { rows, sort, onSort, onPin, hold: { ...hold, ...takes }, onHints, onStep: stir, lands: landing !== null };
}

export type RowOrder = ReturnType<typeof useRowOrder>;
