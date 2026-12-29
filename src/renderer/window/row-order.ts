// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import {
  type DragEvent,
  type FocusEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { alone, type Block, byProject, listed } from "./blocks.js";
import type { SessionDrag } from "./drag.js";
import type { WorkspaceEntry } from "./Window.js";

export type Sort = "own" | "recent";
export type Grouping = "none" | "project";

/** Kept on this computer, as the sidebar's width is. */
const SORT = "moonvane.workspaceSort";
const GROUPING = "moonvane.workspaceGrouping";
const FOLDED = "moonvane.workspacesFolded";
/** How long the rows keep still after the pointer last moved over them, or a key last stepped through them. */
export const STILL_MS = 3000;

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const keep = (key: string, value: string) => {
  localStorage.setItem(key, value);
  for (const fn of listeners) fn();
};
const onSort = (sort: Sort) => keep(SORT, sort);
const onGrouping = (grouping: Grouping) => keep(GROUPING, grouping);
/** The headings that are folded, by their blocks' ids. */
const foldedIn = (text: string | null): ReadonlySet<string> => {
  const kept: unknown = text === null ? [] : JSON.parse(text);
  return new Set(Array.isArray(kept) ? kept.map(String) : []);
};
const onFold = (id: string, folded: boolean) => {
  const others = [...foldedIn(localStorage.getItem(FOLDED))].filter((f) => f !== id);
  keep(FOLDED, JSON.stringify(folded ? [...others, id] : others));
};

/** A row's sessions, with the earlier phases of a plan, which have no row. */
const allIn = (row: WorkspaceEntry) => row.sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]);

const activeAt = (row: WorkspaceEntry) => Math.max(...allIn(row).map((s) => s.activeAt ?? 0));

/** Pinned rows, then those with a session that waits for you, then the rest. */
function groupOf(row: WorkspaceEntry): number {
  if (row.pinned !== undefined) return 0;
  return allIn(row).some((s) => s.ring === "waiting" || s.asks) ? 1 : 2;
}

/** The group a workspace stands in, with the one under it: a drag moves it within that one, since the list sorts the groups. */
const rank = (block: Block) => Math.min(...block.rows.map(groupOf));

const inCloud = (block: Block) => block.rows[0]?.focus.cloud === true;

/** The rows as `grouping` has them: under a heading each, but for those that stand over all of them. */
const arranged = (blocks: readonly Block[], grouping: Grouping, lifted = (b: Block) => rank(b) < 2) =>
  grouping === "project" ? byProject(blocks, lifted) : blocks;

/**
 * The rows as `sort` has them, the pinned ones first as you pinned them, so their ⌘ numbers hold, then those that need
 * you. Rows that tie keep your order.
 */
function sorted(rows: readonly WorkspaceEntry[], sort: Sort, grouping: Grouping): readonly Block[] {
  const pin = (block: Block) => block.rows.find((r) => r.pinned !== undefined)?.pinned;
  const active = (block: Block) => Math.max(...block.rows.map(activeAt));
  // Main keeps no place for a cloud session. First, as when nothing is grouped, it would hold its project at the top.
  const last = (block: Block) => Number(sort === "own" && grouping === "project" && inCloud(block));
  const blocks = alone(rows).sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (pin(a) ?? 0) - (pin(b) ?? 0) ||
      (sort === "recent" && pin(a) === undefined ? active(b) - active(a) : last(a) - last(b)),
  );
  return arranged(blocks, grouping);
}

/** What the list showed last: its rows' ids in order, and which of them stood over the headings. */
type Shown = { ids: readonly string[]; over: ReadonlySet<string> };

const flat = (blocks: readonly Block[]) => blocks.flatMap((b) => b.rows);
const shownAs = (blocks: readonly Block[]): Shown => ({
  ids: flat(blocks).map((r) => r.id),
  over: new Set(blocks.flatMap((b) => (b.heading ? [] : [b.id]))),
});

/** The rows in the order last shown; one that wasn't there yet comes last. */
function asShown(rows: readonly WorkspaceEntry[], { ids, over }: Shown, grouping: Grouping): readonly Block[] {
  const place = ({ id }: Block) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  return arranged(
    alone(rows).sort((a, b) => place(a) - place(b)),
    grouping,
    (b) => (ids.includes(b.id) ? over.has(b.id) : rank(b) < 2),
  );
}

/** The ids main has a place for in a block: a workspace's own, or those of all that a heading heads. */
const placed = (block: Block): string[] => {
  if (block.parts) return block.parts.flatMap(placed);
  return inCloud(block) ? [] : [block.id];
};

/**
 * The blocks that `id`'s can change places with, its own too: a project's headings with each other, and all that stands
 * under one. Null for one that doesn't move: a cloud session's, which main has no place for, and the one under it.
 */
function siblings(blocks: readonly Block[], id: string, under = false): readonly Block[] | null {
  const block = blocks.find((b) => b.id === id);
  if (!block) return blocks.map((b) => siblings(b.parts ?? [], id, true)).find(Boolean) ?? null;
  if (placed(block).length === 0) return null;
  const kind = (b: Block) => under || (b.heading ? "project" : rank(b));
  return blocks.filter((b) => kind(b) === kind(block) && placed(b).length > 0);
}

/** The ids of all rows, with those of `from` in the order of `to`. */
function reordered(blocks: readonly Block[], from: readonly Block[], to: readonly Block[]): string[] {
  return blocks.flatMap((b) => {
    const at = from.indexOf(b);
    if (at < 0 && b.parts) return reordered(b.parts, from, to);
    return (to[at] ?? b).rows.map((r) => r.id);
  });
}

/**
 * Where the block `moved` lands with `count` of the others in its group above it: the ids of all rows as they then show,
 * and of its group as `kept`, the rows in your order, then has it. The two differ while the list holds still a row that
 * needed you a moment ago, which goes back to its place later. Null for one that doesn't move.
 */
function landingAt(
  blocks: readonly Block[],
  kept: readonly WorkspaceEntry[],
  moved: string,
  count: (others: readonly Block[]) => number,
) {
  const group = siblings(blocks, moved);
  const block = group?.find((b) => b.id === moved);
  if (!group || !block) return null;
  const others = group.filter((b) => b !== block);
  const above = others.slice(0, count(others));
  const below = others.slice(above.length);
  const ids = new Set(others.flatMap(placed));
  const inGroup = kept.filter((r) => ids.has(r.id)).map((r) => r.id);
  const [before] = below;
  const after = above.at(-1);
  const to = before
    ? inGroup.findIndex((id) => placed(before).includes(id))
    : inGroup.findLastIndex((id) => after !== undefined && placed(after).includes(id)) + 1;
  inGroup.splice(to, 0, ...placed(block));
  return { group: inGroup, all: reordered(blocks, group, [...above, block, ...below]) };
}

/** How many of what is drawn in `list` have their middle above height `y`. */
const above = (list: Element, y: number) => (blocks: readonly Block[]) => {
  const boxes = new Map(
    [...list.querySelectorAll("[data-row]")].map((el) => [el.getAttribute("data-row"), el.getBoundingClientRect()]),
  );
  return blocks.filter(({ id }) => {
    const box = boxes.get(id);
    return box !== undefined && box.top + box.height / 2 < y;
  }).length;
};

/** Moves a row one place up or down; null where it is the first or last of its group. */
export type Nudge = Record<"up" | "down", (() => void) | null>;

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
    localStorage.getItem(SORT) === "recent" ? "recent" : "own",
  );
  const grouping = useSyncExternalStore<Grouping>(subscribe, () =>
    localStorage.getItem(GROUPING) === "project" ? "project" : "none",
  );
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(FOLDED));
  const folded = useMemo(() => foldedIn(kept), [kept]);
  const { atWork, hold, stir } = useAtWork();
  const [hinted, onHints] = useState(false);
  const shown = useRef<{ sort: Sort; grouping: Grouping; blocks: readonly Block[] }>({ sort, grouping, blocks: [] });
  const pinning = useRef(false);
  const wanted = sorted(all, sort, grouping);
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
    shown.current.grouping !== grouping ||
    (pinning.current &&
      flat(shown.current.blocks).some((was) => all.some((r) => r.id === was.id && r.pinned !== was.pinned)));
  if (picked) pinning.current = false;
  const still = (atWork || hinted || drag.on) && !picked;
  const base = still ? asShown(flat(wanted), shownAs(shown.current.blocks), grouping) : wanted;
  shown.current = { sort, grouping, blocks: base };
  const landed = (ids: readonly string[]) => asShown(flat(base), { ...shownAs(base), ids }, grouping);
  const blocks = landing ? landed(landing.all) : base;
  /** Tells of a pin you put on or take off, and `false` when it failed. */
  const onPin = (asked: boolean) => {
    pinning.current = asked;
  };
  const land = async ({ group, all: ids }: NonNullable<ReturnType<typeof landingAt>>) => {
    // In your order the other groups' places are kept. From recent activity, your order starts as what you see.
    if (await place(sort === "own" ? group : ids)) {
      const { blocks } = shown.current;
      shown.current = { sort: "own", grouping, blocks: asShown(flat(blocks), { ...shownAs(blocks), ids }, grouping) };
      onSort("own");
    }
    setLanding(null);
  };
  /** One place up or down, with ⌥↑, ⌥↓ or the row's menu; undefined for a row that doesn't move. */
  const nudge = (id: string): Nudge | undefined => {
    const group = siblings(blocks, id);
    if (!group) return undefined;
    const at = group.findIndex((b) => b.id === id);
    const to = (place: number) => () => {
      // A held key waits until main has put the row where the press before it did.
      const next = landing ? null : landingAt(blocks, flat(wanted), id, () => place);
      if (!next) return;
      flushSync(() => setLanding({ ...next, dropped: true }));
      const drawn = [...document.querySelectorAll(".kd-sidebar-list [data-row]")];
      drawn.find((el) => el.getAttribute("data-row") === id)?.scrollIntoView?.({ block: "nearest" });
      void land(next);
    };
    return { up: at > 0 ? to(at - 1) : null, down: at < group.length - 1 ? to(at + 1) : null };
  };
  const takes = {
    onDragOver: (e: DragEvent) => {
      if (drag.row === null) return;
      // "Its own row" stands in the list, and takes the session itself.
      const at = e.defaultPrevented
        ? null
        : landingAt(blocks, flat(wanted), drag.row, above(e.currentTarget, e.clientY));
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
      if (landing.all.join() === shownAs(base).ids.join()) return setLanding(null);
      setLanding({ ...landing, dropped: true });
      void land(landing);
    },
  };
  return {
    rows: flat(blocks),
    blocks,
    listed: listed(blocks, folded),
    ...{ sort, onSort, grouping, onGrouping, folded, onFold },
    onPin,
    nudge,
    hold: { ...hold, ...takes },
    onHints,
    onStep: stir,
    lands: landing !== null,
  };
}

export type RowOrder = ReturnType<typeof useRowOrder>;
