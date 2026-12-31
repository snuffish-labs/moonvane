// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import { type DragEvent, type FocusEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { isIn } from "../../shared/place.js";
import { useNarrowedPlace } from "../places/narrowed.js";
import { alone, type Block, belongs, byProject, IDLE, listed, some, withIdle } from "./blocks.js";
import type { SessionDrag } from "./drag.js";
import { isShown } from "./folded.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

export type Sort = "own" | "recent";
export type Grouping = "none" | "project";
export type Show = "all" | "waiting" | "working" | "unsent";

/** Kept on this computer, as the sidebar's width is. */
const SORT = "moonvane.workspaceSort";
const GROUPING = "moonvane.workspaceGrouping";
const FOLDED = "moonvane.workspacesFolded";
const SHOW = "moonvane.workspacesShow";
/** "false" while the idle ones stay in the list. */
const FOLD_IDLE = "moonvane.workspacesFoldIdle";
/** How long a workspace has been idle when it is folded away. */
const IDLE_MS = 24 * 60 * 60 * 1000;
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
const onShow = (show: Show) => keep(SHOW, show);
const onFoldIdle = (on: boolean) => keep(FOLD_IDLE, String(on));
/** The headings that are folded, by their blocks' ids. */
const foldedIn = (text: string | null): ReadonlySet<string> => {
  const kept: unknown = text === null ? [] : JSON.parse(text);
  return new Set(Array.isArray(kept) ? kept.map(String) : []);
};
const keepFold = (id: string, folded: boolean) => {
  const others = [...foldedIn(localStorage.getItem(FOLDED))].filter((f) => f !== id);
  keep(FOLDED, JSON.stringify(folded ? [...others, id] : others));
};

const showIn = (text: string | null): Show =>
  text === "waiting" || text === "working" || text === "unsent" ? text : "all";

/** A session with the earlier phases of its plan, which have no row. */
const phasesOf = (s: SessionEntry) => [s, ...(s.earlierPhases ?? [])];

const allIn = (row: WorkspaceEntry) => row.sessions.flatMap(phasesOf);

const activeAt = (row: WorkspaceEntry) => Math.max(...allIn(row).map((s) => s.activeAt ?? 0));

const asksYou = (session: SessionEntry) => phasesOf(session).some((s) => s.ring === "waiting" || s.asks);

const waits = (row: WorkspaceEntry) => row.sessions.some(asksYou);

/** Which sessions each choice of Show is for. Work that couldn't be read may be unsent. */
const SHOWS: Record<Show, (session: SessionEntry) => boolean> = {
  all: () => true,
  waiting: asksYou,
  working: (s) => s.ring === "working",
  unsent: ({ workLeft: left, unsent }) => unsent || left === null || (left && left.files + left.commits > 0) === true,
};

/**
 * Whether nothing has happened in a workspace for a day, and it holds nothing that is only there. One that starts again
 * with MoonVane counts too, or each launch would list them all for a moment.
 */
function isIdle(row: WorkspaceEntry, now: number): boolean {
  const at = activeAt(row);
  const quiet = row.sessions.every((s) => (s.ring === "idle" || s.ring === "done") && !s.queued && !s.failed);
  return (
    quiet && at > 0 && now - at > IDLE_MS && row.pinned === undefined && !waits(row) && !row.sessions.some(SHOWS.unsent)
  );
}

/**
 * Pinned rows, then those with a session that waits for you, then the rest. A question in a review's chat keeps its row in
 * place: the review is yours to go on with, and the row doesn't say that Claude asked (decision 2715).
 */
function groupOf(row: WorkspaceEntry): number {
  if (row.pinned !== undefined) return 0;
  return row.sessions.some((s) => asksYou(s.pull ? { ...s, asks: false } : s)) ? 1 : 2;
}

/** The group a workspace stands in, with the one under it: a drag moves it within that one, since the list sorts the groups. */
const rank = (block: Block) => Math.min(...block.rows.map(groupOf));

const inCloud = (block: Block) => block.rows[0]?.focus.cloud === true;

/** How the list is made of rows: under headings or not, which stand over those, and which are folded away. */
interface How {
  grouping: Grouping;
  lifted?: (block: Block) => boolean;
  idle: (block: Block) => boolean;
}
function arranged(blocks: readonly Block[], { grouping, lifted = (b) => rank(b) < 2, idle }: How) {
  const rest = blocks.filter((b) => !idle(b));
  return withIdle(grouping === "project" ? byProject(rest, lifted) : rest, blocks.filter(idle));
}

/**
 * The rows as `sort` has them, the pinned ones first as you pinned them, so their ⌘ numbers hold, then those that need
 * you. Rows that tie keep your order.
 */
function sorted(rows: readonly WorkspaceEntry[], sort: Sort, how: How): readonly Block[] {
  const pin = (block: Block) => block.rows.find((r) => r.pinned !== undefined)?.pinned;
  const active = (block: Block) => Math.max(...block.rows.map(activeAt));
  // Main keeps no place for a cloud session. First, as when nothing is grouped, it would hold its project at the top.
  const last = (block: Block) => Number(sort === "own" && how.grouping === "project" && inCloud(block));
  const blocks = alone(rows).sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (pin(a) ?? 0) - (pin(b) ?? 0) ||
      (sort === "recent" && pin(a) === undefined ? active(b) - active(a) : last(a) - last(b)),
  );
  return arranged(blocks, how);
}

/** What the list showed last: its rows' ids in order, and which of them stood over the headings or were folded away. */
type Shown = { ids: readonly string[]; over: ReadonlySet<string>; idle: ReadonlySet<string> };

const flat = (blocks: readonly Block[]) => blocks.flatMap((b) => b.rows);
const shownAs = (blocks: readonly Block[]): Shown => ({
  ids: flat(blocks).map((r) => r.id),
  over: new Set(blocks.flatMap((b) => (b.heading ? [] : [b.id]))),
  idle: new Set(blocks.flatMap((b) => (b.id === IDLE ? (b.parts ?? []).map((p) => p.id) : []))),
});

/** The rows in the order last shown; one that wasn't there yet comes last. */
function asShown(rows: readonly WorkspaceEntry[], { ids, over, idle }: Shown, how: How): readonly Block[] {
  const place = ({ id }: Block) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  return arranged(
    alone(rows).sort((a, b) => place(a) - place(b)),
    {
      ...how,
      lifted: (b) => (ids.includes(b.id) ? over.has(b.id) : rank(b) < 2),
      idle: (b) => (ids.includes(b.id) ? idle.has(b.id) : how.idle(b)),
    },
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
  const kind = (b: Block) => under || (b.heading?.kind ?? rank(b));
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

/** The list with every workspace in it, what it shows of that, and the rows as they are in your order. */
interface Lists {
  every: readonly Block[];
  blocks: readonly Block[];
  kept: readonly WorkspaceEntry[];
}

/**
 * Where the block `moved` lands with `count` of the others shown in its group above it: the ids of all rows as they then
 * show, and of its group as `kept`, the rows in your order, then has it. The two differ while the list holds still a row
 * that needed you a moment ago, which goes back to its place later. Those left out keep their places around it, and a
 * heading takes its own along. Null for one that doesn't move.
 */
function landingAt({ every, blocks, kept }: Lists, moved: string, count: (others: readonly Block[]) => number) {
  const seen = siblings(blocks, moved);
  const group = siblings(every, moved);
  const block = group?.find((b) => b.id === moved);
  if (!seen || !group || !block) return null;
  const others = group.filter((b) => b !== block);
  const next = seen.filter((b) => b.id !== moved);
  const now = seen.findIndex((b) => b.id === moved);
  const placeOf = (b: Block | undefined) => others.findIndex(({ id }) => id === b?.id);
  const then = count(next);
  const stays = then === now;
  const place = then < now ? placeOf(next[then]) : placeOf(next[then - 1]) + 1;
  const above = others.slice(0, stays ? group.indexOf(block) : place);
  const below = others.slice(above.length);
  const away = every.find((b) => b.id === IDLE)?.parts ?? [];
  // A heading with its idle ones, so that it stays where it is put when one of them comes back.
  const whole = (b: Block) => {
    const ids = new Set([b, ...away.filter((a) => belongs(a, b))].flatMap(placed));
    return kept.filter((r) => ids.has(r.id)).map((r) => r.id);
  };
  const keptAt = (b: Block) => kept.findIndex((r) => placed(b).includes(r.id));
  const inGroup = [...others].sort((a, b) => keptAt(a) - keptAt(b));
  const [before] = below;
  const after = above.at(-1);
  inGroup.splice(before ? inGroup.indexOf(before) : after ? inGroup.indexOf(after) + 1 : 0, 0, block);
  return { group: inGroup.flatMap(whole), all: reordered(every, group, [...above, block, ...below]) };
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
 * Which headings are folded: yours, as kept, and the line of the idle ones until you open it. While the title bar's
 * switch picks one place (decision 2218), the projects elsewhere are folded and its own are open, until you turn one;
 * your folds come back with *Everywhere*.
 */
function useFolds() {
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(FOLDED));
  const [idleOpen, setIdleOpen] = useState(false);
  const place = useNarrowedPlace();
  // The projects you folded or opened since `place` was picked.
  const [turned, setTurned] = useState({ place: place?.id, folds: new Map<string, boolean>() });
  if (turned.place !== place?.id) setTurned({ place: place?.id, folds: new Map() });
  const foldsOf = (blocks: readonly Block[]) => {
    const folded = new Set([...foldedIn(kept), ...(idleOpen ? [] : [IDLE])]);
    const projects = place ? blocks.filter((b) => b.heading?.kind === "project").map((b) => b.id) : [];
    for (const id of projects) {
      if (place && (turned.folds.get(id) ?? !isIn(id, place))) folded.add(id);
      else folded.delete(id);
    }
    const onFold = (id: string, on: boolean) => {
      if (id === IDLE) setIdleOpen(!on);
      else if (projects.includes(id)) setTurned({ ...turned, folds: new Map([...turned.folds, [id, on]]) });
      else keepFold(id, on);
    };
    return { folded, onFold };
  };
  return { idleOpen, foldsOf };
}

/**
 * The rows in the order picked at the list's heading. They don't move while you reach for one: while the pointer moves
 * over the list, the keyboard walks it, hints label it or something is dragged. A dragged row makes room for itself where
 * it would land, and a drop asks `placeAt` to put the rows with these ids in that order.
 *
 * With only some picked to show, a workspace that needs you is listed too, and the one with the session `open`; under a
 * coordinator the same goes for each of its sessions. Those idle for a day are folded away under one line at the end,
 * which starts folded each time.
 */
export function useRowOrder(
  all: readonly WorkspaceEntry[],
  drag: Pick<SessionDrag, "on" | "row">,
  placeAt: (ids: string[]) => Promise<boolean>,
  open: string | null,
) {
  const sort = useSyncExternalStore<Sort>(subscribe, () =>
    localStorage.getItem(SORT) === "recent" ? "recent" : "own",
  );
  const grouping = useSyncExternalStore<Grouping>(subscribe, () =>
    localStorage.getItem(GROUPING) === "project" ? "project" : "none",
  );
  const { idleOpen, foldsOf } = useFolds();
  const { atWork, hold, stir } = useAtWork();
  const [hinted, onHints] = useState(false);
  const show = useSyncExternalStore<Show>(subscribe, () => showIn(localStorage.getItem(SHOW)));
  const foldIdle = useSyncExternalStore(subscribe, () => localStorage.getItem(FOLD_IDLE) !== "false");
  const shown = useRef<{
    sort: Sort;
    grouping: Grouping;
    show: Show;
    foldIdle: boolean;
    blocks: readonly Block[];
    were: ReadonlySet<string>;
  }>({
    ...{ sort, grouping, show, foldIdle, blocks: [] },
    // The sessions that were listed, of all in `blocks`.
    were: new Set(),
  });
  const pinning = useRef(false);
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
    shown.current.show !== show ||
    shown.current.foldIdle !== foldIdle ||
    (pinning.current &&
      flat(shown.current.blocks).some((was) => all.some((r) => r.id === was.id && r.pinned !== was.pinned)));
  if (picked) pinning.current = false;
  const still = (atWork || hinted || drag.on) && !picked;
  const were = still ? shown.current.were : new Set<string>();
  const isOpen = (r: WorkspaceEntry) => r.sessions.some((s) => isShown(s, open));
  const shows = (s: SessionEntry) =>
    SHOWS[show](s) || asksYou(s) || phasesOf(s).some(({ id }) => were.has(id)) || isShown(s, open);
  const now = Date.now();
  const how: How = {
    grouping,
    // The open one is out where you see it, unless the line of the idle ones is open and so shows it.
    idle: ({ rows }) => foldIdle && rows.every((r) => isIdle(r, now) && (idleOpen || !isOpen(r))),
  };
  const wanted = sorted(all, sort, how);
  const every = still ? asShown(flat(wanted), shownAs(shown.current.blocks), how) : wanted;
  const base = some(every, shows);
  shown.current = {
    sort,
    grouping,
    show,
    foldIdle,
    blocks: every,
    were: new Set(flat(base).flatMap((r) => r.sessions.map((s) => s.id))),
  };
  const blocks = landing ? some(asShown(flat(every), { ...shownAs(every), ids: landing.all }, how), shows) : base;
  // From where the rows stood before the drag, so that one put back where it was has not moved.
  const lists: Lists = { every, blocks: base, kept: flat(wanted) };
  /** Tells of a pin you put on or take off, and `false` when it failed. */
  const onPin = (asked: boolean) => {
    pinning.current = asked;
  };
  const land = async ({ group, all: ids }: NonNullable<ReturnType<typeof landingAt>>) => {
    // In your order the other groups' places are kept. From recent activity, your order starts as what you see.
    if (await placeAt(sort === "own" ? group : ids)) {
      const { blocks } = shown.current;
      const landed = asShown(flat(blocks), { ...shownAs(blocks), ids }, how);
      shown.current = { ...shown.current, sort: "own", blocks: landed };
      onSort("own");
    }
    setLanding(null);
  };
  /** One place up or down, with ⌥↑, ⌥↓ or the row's menu; undefined for a row that doesn't move. */
  const nudge = (id: string): Nudge | undefined => {
    const group = siblings(blocks, id);
    if (!group) return undefined;
    const at = group.findIndex((b) => b.id === id);
    const to = (spot: number) => () => {
      // A held key waits until main has put the row where the press before it did.
      const next = landing ? null : landingAt(lists, id, () => spot);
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
      const at = e.defaultPrevented ? null : landingAt(lists, drag.row, above(e.currentTarget, e.clientY));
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
      if (landing.all.join() === shownAs(every).ids.join()) return setLanding(null);
      setLanding({ ...landing, dropped: true });
      void land(landing);
    },
  };
  const { folded, onFold } = foldsOf(every);
  const there = flat(blocks).flatMap(({ id }) => all.find((r) => r.id === id) ?? []);
  const countOf = (choice: Show) => all.filter((r) => r.sessions.some(SHOWS[choice])).length;
  return {
    // Whole, and the ones left out come last: the window knows them all, and only the list leaves some out.
    rows: [...there, ...all.filter((r) => !there.includes(r))],
    blocks,
    listed: listed(blocks, folded),
    ...{ sort, onSort, grouping, onGrouping, show, onShow, foldIdle, onFoldIdle, folded },
    onFold,
    /** How many workspaces each choice of Show is for. */
    counts: {
      ...{ all: all.length, waiting: countOf("waiting") },
      ...{ working: countOf("working"), unsent: countOf("unsent") },
    },
    onPin,
    nudge,
    hold: { ...hold, ...takes },
    onHints,
    onStep: stir,
    lands: landing !== null,
  };
}

export type RowOrder = ReturnType<typeof useRowOrder>;
