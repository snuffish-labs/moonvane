// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import { type DragEvent, type FocusEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { isIn, type Place } from "../../shared/place.js";
import type { Group } from "../../shared/workspaces.js";
import { useNarrowedPlace } from "../places/narrowed.js";
import { alone, type Block, belongs, byProject, groupIn, IDLE, inGroups, listed, some, withIdle } from "./blocks.js";
import type { SessionDrag } from "./drag.js";
import { isShown } from "./folded.js";
import type { Groups } from "./groups.js";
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
 * with MoonVane counts too, or each launch would list them all for a moment. One you put in a group stays there.
 */
function isIdle(row: WorkspaceEntry, now: number): boolean {
  const at = activeAt(row);
  const quiet = row.sessions.every((s) => (s.ring === "idle" || s.ring === "done") && !s.queued && !s.failed);
  return (
    quiet &&
    at > 0 &&
    now - at > IDLE_MS &&
    row.pinned === undefined &&
    row.group === undefined &&
    !waits(row) &&
    !row.sessions.some(SHOWS.unsent)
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
  groups: readonly Group[];
  lifted?: (block: Block) => boolean;
  idle: (block: Block) => boolean;
}
function arranged(blocks: readonly Block[], { grouping, groups, lifted = (b) => rank(b) < 2, idle }: How) {
  const { grouped, rest } = inGroups(
    blocks.filter((b) => !idle(b)),
    groups,
    lifted,
  );
  const list = grouping === "project" ? byProject(rest, lifted) : rest;
  // Under what stands over all headings, and over the rest.
  const first = list.findIndex((b) => (grouping === "project" ? b.heading : !lifted(b)));
  const at = first < 0 ? list.length : first;
  return withIdle([...list.slice(0, at), ...grouped, ...list.slice(at)], blocks.filter(idle));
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
const beforeHeadings = (blocks: readonly Block[]) => {
  const first = blocks.findIndex((b) => b.heading);
  return first < 0 ? blocks : blocks.slice(0, first);
};
const shownAs = (blocks: readonly Block[]): Shown => ({
  ids: flat(blocks).map((r) => r.id),
  over: new Set(beforeHeadings(blocks).map((b) => b.id)),
  idle: new Set(blocks.flatMap((b) => (b.id === IDLE ? (b.parts ?? []).map((p) => p.id) : []))),
});

/** The rows in the order last shown; one that wasn't there yet comes last. The block `moved` goes where it now belongs. */
function asShown(
  rows: readonly WorkspaceEntry[],
  { ids, over, idle }: Shown,
  how: How,
  moved?: string,
): readonly Block[] {
  const stays = ({ id }: Block) => id !== moved && ids.includes(id);
  const place = ({ id }: Block) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  return arranged(
    alone(rows).sort((a, b) => place(a) - place(b)),
    {
      ...how,
      lifted: (b) => (stays(b) ? over.has(b.id) : rank(b) < 2),
      idle: (b) => (stays(b) ? idle.has(b.id) : how.idle(b)),
    },
  );
}

/** The ids main has a place for in a block: a workspace's own, or those of all that a heading heads. */
const placed = (block: Block): string[] => {
  if (block.parts) return block.parts.flatMap(placed);
  return inCloud(block) ? [] : [block.id];
};

/** The block with this id, under whichever heading it stands. */
const find = (blocks: readonly Block[], id: string): Block | undefined =>
  blocks.find((b) => b.id === id) ?? blocks.map((b) => find(b.parts ?? [], id)).find(Boolean);

const isGroup = (block: Block) => block.heading?.kind === "group";

/**
 * The blocks that `id`'s can change places with, its own too: the headings of a kind with each other, and all that stands
 * under one. Null for one that doesn't move: a cloud session's, which main has no place for, and the one under it.
 */
function siblings(blocks: readonly Block[], id: string, under = false): readonly Block[] | null {
  const block = blocks.find((b) => b.id === id);
  if (!block) return blocks.map((b) => siblings(b.parts ?? [], id, true)).find(Boolean) ?? null;
  const moves = (b: Block) => isGroup(b) || placed(b).length > 0;
  if (!moves(block)) return null;
  const kind = (b: Block) => under || (b.heading?.kind ?? rank(b));
  return blocks.filter((b) => kind(b) === kind(block) && moves(b));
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

/** Where a drag, or a press of ⌥↑ or ⌥↓, puts what it moves. */
interface Landing {
  /** The ids of all rows as they then show. */
  all: string[];
  /** Those of the rows it is put among, in your order. */
  group: string[];
  /** Your groups in their new order, when one of them moves. */
  groups?: string[];
  /** The group that the block `moved` goes into, or null for none, when that changes. */
  into?: { moved: string; group: string | null };
}

/**
 * Where the block `moved` lands with `count` of the others shown in its group above it: the ids of all rows as they then
 * show, and of its group as `kept`, the rows in your order, then has it. The two differ while the list holds still a row
 * that needed you a moment ago, which goes back to its place later. Those left out keep their places around it, and a
 * heading takes its own along. Null for one that doesn't move.
 */
function landingAt(
  { every, blocks, kept }: Lists,
  moved: string,
  count: (others: readonly Block[]) => number,
): Landing | null {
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
  if (isGroup(block))
    return { all: flat(every).map((r) => r.id), group: [], groups: [...above, block, ...below].map((b) => b.id) };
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

/** The group of yours that is drawn at height `y` in `list`; null where there is none. */
const groupAt = (list: Element, y: number): string | null => {
  const at = [...list.querySelectorAll('[data-kind="group"]')].find((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    return top <= y && y < bottom;
  });
  return at?.getAttribute("data-row") ?? null;
};

/** The rows with those of the block `moved` in `group`, or in none. */
const regrouped = (rows: readonly WorkspaceEntry[], into: Landing["into"], blocks: readonly Block[]) => {
  if (!into) return rows;
  const its = new Set(find(blocks, into.moved)?.rows.map((r) => r.id));
  return rows.map((row): WorkspaceEntry => {
    if (!its.has(row.id)) return row;
    const { group: _, ...rest } = row;
    return into.group === null ? rest : { ...rest, group: into.group };
  });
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

/** Whether all under a heading is in other places than `place`. One whose repository isn't known may be there. */
const isElsewhere = (block: Block, place: Place) =>
  block.rows.every(({ sessions: [first] }) => first?.at && !isIn(first.at.repository.id, place));

/**
 * Which headings are folded: yours, as kept, and the line of the idle ones until you open it. While the title bar's
 * switch picks one place (decision 2218), the projects elsewhere are folded and its own are open, until you turn one;
 * your folds come back with *Everywhere*. A group is elsewhere when all in it is.
 */
function useFolds() {
  const kept = useSyncExternalStore(subscribe, () => localStorage.getItem(FOLDED));
  const [idleOpen, setIdleOpen] = useState(false);
  const place = useNarrowedPlace();
  // The headings you folded or opened since `place` was picked.
  const [turned, setTurned] = useState({ place: place?.id, folds: new Map<string, boolean>() });
  if (turned.place !== place?.id) setTurned({ place: place?.id, folds: new Map() });
  const foldsOf = (blocks: readonly Block[]) => {
    const folded = new Set([...foldedIn(kept), ...(idleOpen ? [] : [IDLE])]);
    const heads = place ? blocks.filter((b) => b.heading?.kind === "project" || (isGroup(b) && b.rows.length > 0)) : [];
    for (const block of heads) {
      if (place && (turned.folds.get(block.id) ?? isElsewhere(block, place))) folded.add(block.id);
      else folded.delete(block.id);
    }
    const onFold = (id: string, on: boolean) => {
      if (id === IDLE) setIdleOpen(!on);
      else if (heads.some((b) => b.id === id)) setTurned({ ...turned, folds: new Map([...turned.folds, [id, on]]) });
      else keepFold(id, on);
    };
    return { folded, onFold };
  };
  return { idleOpen, foldsOf };
}

/**
 * The rows in the order picked at the list's heading. They don't move while you reach for one: while the pointer moves
 * over the list, the keyboard walks it, hints label it or something is dragged. A dragged row makes room for itself where
 * it would land, and a drop asks `placeAt` to put the rows with these ids in that order. Over one of your groups in `own`
 * it lands in that one, and a row of a group that is dragged off it leaves it.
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
  own: Pick<Groups, "list" | "naming" | "asked" | "order" | "put">,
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
    groups: Groups["list"];
    blocks: readonly Block[];
    were: ReadonlySet<string>;
  }>({
    ...{ sort, grouping, show, foldIdle, groups: own.list, blocks: [] },
    // The sessions that were listed, of all in `blocks`.
    were: new Set(),
  });
  const pinning = useRef(false);
  // Where the dragged row would land; once dropped, until main has put it there.
  const [lastLanding, setLanding] = useState<(Landing & { dropped: boolean }) | null>(null);
  // A drag that Esc ended, or that was let go elsewhere, leaves the rows as they were, in the same frame.
  const landing = lastLanding?.dropped || drag.row !== null ? lastLanding : null;
  useEffect(() => {
    if (drag.row === null) setLanding((l) => (l?.dropped ? l : null));
  }, [drag.row]);
  const wasIn = new Map(flat(shown.current.blocks).map((r) => [r.id, r.group]));
  const regroups = own.asked.current && all.some((r) => wasIn.has(r.id) && wasIn.get(r.id) !== r.group);
  if (regroups) own.asked.current = false;
  // Another order, a new group or a pin of yours shows at once. A plan's next phase gets both by itself, so that waits.
  const picked =
    shown.current.sort !== sort ||
    shown.current.grouping !== grouping ||
    shown.current.show !== show ||
    shown.current.foldIdle !== foldIdle ||
    own.list.some(({ id }) => !shown.current.groups.some((g) => g.id === id)) ||
    regroups ||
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
    groups: own.list,
    // The open one is out where you see it, unless the line of the idle ones is open and so shows it.
    idle: ({ rows }) => foldIdle && rows.every((r) => isIdle(r, now) && (idleOpen || !isOpen(r))),
  };
  const wanted = sorted(all, sort, how);
  const every = still ? asShown(flat(wanted), shownAs(shown.current.blocks), how) : wanted;
  const listing = (blocks: readonly Block[]) => some(blocks, shows, (b) => show === "all" || b.id === own.naming);
  const base = listing(every);
  shown.current = {
    sort,
    grouping,
    show,
    foldIdle,
    groups: own.list,
    blocks: every,
    were: new Set(flat(base).flatMap((r) => r.sessions.map((s) => s.id))),
  };
  /** `from` as it is once something has landed. */
  const landed = (from: readonly Block[], { all: ids, groups: to, into }: Landing) => {
    const groups = to ? to.flatMap((id) => own.list.find((g) => g.id === id) ?? []) : own.list;
    return asShown(regrouped(flat(from), into, from), { ...shownAs(from), ids }, { ...how, groups }, into?.moved);
  };
  const blocks = landing ? listing(landed(every, landing)) : base;
  // From where the rows stood before the drag, so that one put back where it was has not moved.
  const lists: Lists = { every, blocks: base, kept: flat(wanted) };
  /** Tells of a pin you put on or take off, and `false` when it failed. */
  const onPin = (asked: boolean) => {
    pinning.current = asked;
  };
  const land = async (to: Landing) => {
    const { group, all: ids, groups, into } = to;
    const session = into && find(every, into.moved)?.rows[0]?.focus.id;
    const put = !into || !session || (await own.put(session, into.group));
    if (groups) await own.order(groups);
    // By recent activity a group's rows stand by that too, so one that is put in it doesn't pick another order.
    else if (put && !(into && sort === "recent")) {
      // In your order the other groups' places are kept. From recent activity, your order starts as what you see.
      if (await placeAt(sort === "own" ? group : ids)) {
        shown.current = { ...shown.current, sort: "own", blocks: landed(shown.current.blocks, to) };
        onSort("own");
      }
    }
    setLanding(null);
  };
  /** Where the dragged row `moved` lands at height `y` of `list`. */
  const landingOver = (list: Element, y: number, moved: string): Landing | null => {
    const block = find(every, moved);
    if (!block) return null;
    const from = groupIn(block, own.list);
    const group = groupAt(list, y);
    // What stands over all headings, also one the list still holds there, keeps its group while it is dragged.
    const over = rank(block) < 2 || shownAs(every).over.has(moved);
    if (over || block.heading || inCloud(block) || group === (from ?? null))
      return landingAt(lists, moved, above(list, y));
    const into = { moved, group };
    if (sort === "recent") {
      const all = flat(sorted(regrouped(flat(wanted), into, every), sort, how)).map((r) => r.id);
      return { all, group: [], into };
    }
    const then = asShown(regrouped(flat(every), into, every), shownAs(every), how, moved);
    const kept = regrouped(flat(wanted), into, every);
    const at = landingAt({ every: then, blocks: listing(then), kept }, moved, above(list, y));
    return at && { ...at, into };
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
      const at = e.defaultPrevented ? null : landingOver(e.currentTarget, e.clientY, drag.row);
      if (at) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
      const next = at && { ...at, dropped: false };
      if (JSON.stringify(next) !== JSON.stringify(landing)) setLanding(next);
    },
    onDragLeave: (e: DragEvent) => {
      if (drag.row === null || (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) return;
      setLanding(null);
    },
    onDrop: (e: DragEvent) => {
      if (drag.row === null || e.defaultPrevented || !landing) return;
      e.preventDefault();
      const still = landing.all.join() === shownAs(every).ids.join();
      const same = !landing.groups || landing.groups.join() === own.list.map((g) => g.id).join();
      if (still && same && !landing.into) return setLanding(null);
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
