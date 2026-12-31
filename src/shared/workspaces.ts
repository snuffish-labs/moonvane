// The sidebar's workspaces (plan M8, decision 0026): each row a layout of the window's sessions. A layout is a tree
// of splits whose leaves are panes, each pane a stack of session tabs. Main owns them, the window sends what to move
// where, and the open-sessions file keeps them across launches. No Electron import, so tests run the real thing.

import { topOf } from "./parents.js";

/** Where a session dropped on a pane goes: beside it on one side, or in it as a tab. */
export type Zone = "left" | "right" | "top" | "bottom" | "centre";

export type Pane = { kind: "pane"; id: string; tabs: string[]; active: string };
/** `row` puts `a` left of `b`; `col` puts `a` above `b`. `ratio` is `a`'s share, 0.15 to 0.85. */
export type Split = { kind: "split"; id: string; dir: "row" | "col"; ratio: number; a: Layout; b: Layout };
export type Layout = Pane | Split;

/**
 * One sidebar row: its layout, the session focus goes back to when the row is picked and, while it is pinned, its
 * place among the pinned ones, lowest first. `group` is the id of the group you put it in.
 */
export type Workspace = { id: string; root: Layout; focus: string; pinned?: number; group?: string };

/** A heading you made over workspaces you put under it. Its id stays the same across launches. */
export type Group = { id: string; name: string };

/** A side of a pane, or of a whole layout. */
export type Side = Exclude<Zone, "centre">;

/**
 * Where `move` puts a session: a pane's side or middle, a whole side of a row's layout, or a row of its own.
 */
export type Target = { pane: string; zone: Zone } | { row: string; side: Side } | "own";

const SIDES: readonly Side[] = ["left", "right", "top", "bottom"];
const ZONES: readonly Zone[] = [...SIDES, "centre"];

/** Where the window asks to move a session, checked as it arrives: "own", a pane's side or middle, or a row's side. */
export function targetOf(to: unknown): Target {
  if (to === "own") return to;
  const { pane, zone, row, side } = typeof to === "object" && to !== null ? (to as Record<string, unknown>) : {};
  if (typeof pane === "string" && ZONES.includes(zone as Zone)) return { pane, zone: zone as Zone };
  if (typeof row === "string" && SIDES.includes(side as Side)) return { row, side: side as Side };
  throw new Error("A move goes to a pane's side or middle, a workspace's side, or a row of its own");
}

/** Makes a fresh id for a row (`w`), a pane (`p`) or a split (`s`). */
export type NewId = (kind: "w" | "p" | "s") => string;

/** Counts ids up from 1 for this run; nothing outside main keeps them, so a launch starts again. */
export function counter(): NewId {
  let n = 0;
  return (kind) => `${kind}${++n}`;
}

const MIN = 0.15;
const MAX = 0.85;

const pane = (id: string, tabs: string[], active: string): Pane => ({ kind: "pane", id, tabs, active });
const single = (session: string, newId: NewId): Workspace => ({
  id: newId("w"),
  root: pane(newId("p"), [session], session),
  focus: session,
});

/** Every pane of a layout, left to right and top to bottom. */
export function panes(layout: Layout): Pane[] {
  return layout.kind === "pane" ? [layout] : [...panes(layout.a), ...panes(layout.b)];
}

/** A pane's place in its layout, each side a share of 0 to 1 of the whole. */
export type Box = { pane: Pane; x: number; y: number; w: number; h: number };

/** Where each pane of a layout goes, left to right and top to bottom. */
export function boxes(layout: Layout, x = 0, y = 0, w = 1, h = 1): Box[] {
  if (layout.kind === "pane") return [{ pane: layout, x, y, w, h }];
  if (layout.dir === "row") {
    const aw = w * layout.ratio;
    return [...boxes(layout.a, x, y, aw, h), ...boxes(layout.b, x + aw, y, w - aw, h)];
  }
  const ah = h * layout.ratio;
  return [...boxes(layout.a, x, y, w, ah), ...boxes(layout.b, x, y + ah, w, h - ah)];
}

/** A split's divider: the split, and the space its two sides share, each side a share of 0 to 1 of the whole. */
export type Divider = { split: Split; x: number; y: number; w: number; h: number };

/** Every divider of a layout, outermost first. */
export function dividers(layout: Layout, x = 0, y = 0, w = 1, h = 1): Divider[] {
  if (layout.kind === "pane") return [];
  const here = { split: layout, x, y, w, h };
  if (layout.dir === "row") {
    const aw = w * layout.ratio;
    return [here, ...dividers(layout.a, x, y, aw, h), ...dividers(layout.b, x + aw, y, w - aw, h)];
  }
  const ah = h * layout.ratio;
  return [here, ...dividers(layout.a, x, y, w, ah), ...dividers(layout.b, x, y + ah, w, h - ah)];
}

/** Every session in a layout, pane by pane. */
export function sessionsOf(layout: Layout): string[] {
  return panes(layout).flatMap((p) => p.tabs);
}

/** The layout without `session`; a pane it leaves empty goes, and its split gives way to the other side. */
function without(layout: Layout, session: string): Layout | null {
  if (layout.kind === "pane") {
    const tabs = layout.tabs.filter((t) => t !== session);
    if (tabs.length === 0) return null;
    const active = tabs.includes(layout.active) ? layout.active : (tabs[0] as string);
    return tabs.length === layout.tabs.length ? layout : pane(layout.id, tabs, active);
  }
  const a = without(layout.a, session);
  const b = without(layout.b, session);
  if (!a) return b;
  if (!b) return a;
  return a === layout.a && b === layout.b ? layout : { ...layout, a, b };
}

/** A row without `session`, or null when that empties it; focus moves to what is active where it was. */
function rowWithout(row: Workspace, session: string): Workspace | null {
  const root = without(row.root, session);
  if (!root) return null;
  if (root === row.root) return row;
  const focus = row.focus === session ? (panes(root)[0] as Pane).active : row.focus;
  return { ...row, root, focus };
}

/** The layout with `fn` applied to the pane `id`. */
function mapPane(layout: Layout, id: string, fn: (p: Pane) => Layout): Layout {
  if (layout.kind === "pane") return layout.id === id ? fn(layout) : layout;
  return { ...layout, a: mapPane(layout.a, id, fn), b: mapPane(layout.b, id, fn) };
}

/** `session` put on `zone` of pane `p`: a tab in it, or a new pane beside it in a split. */
function dropOn(p: Pane, session: string, zone: Zone, newId: NewId): Layout {
  if (zone === "centre") return pane(p.id, [...p.tabs, session], session);
  const added = pane(newId("p"), [session], session);
  const first = zone === "left" || zone === "top";
  const dir = zone === "left" || zone === "right" ? "row" : "col";
  return { kind: "split", id: newId("s"), dir, ratio: 0.5, a: first ? added : p, b: first ? p : added };
}

/** How much of the layout a session moved to one of its sides takes, as the board draws Space w H. */
const EDGE = 0.35;

/** `session` in a pane of its own along `side` of the whole layout, as Vim's Ctrl-W H, J, K and L. */
function toSide(root: Layout, session: string, side: Side, newId: NewId): Layout {
  const added = pane(newId("p"), [session], session);
  const first = side === "left" || side === "top";
  const dir = side === "left" || side === "right" ? "row" : "col";
  return {
    kind: "split",
    id: newId("s"),
    dir,
    ratio: first ? EDGE : 1 - EDGE,
    a: first ? added : root,
    b: first ? root : added,
  };
}

/**
 * The rows following main's sessions: a session that left goes from its row, and a new one gets a row of its own at
 * the end. Rows keep their order.
 */
export function sync(rows: readonly Workspace[], sessions: readonly string[], newId: NewId): Workspace[] {
  const open = new Set(sessions);
  const kept = rows.flatMap((row) => {
    let r: Workspace | null = row;
    for (const s of sessionsOf(row.root)) if (r && !open.has(s)) r = rowWithout(r, s);
    return r ? [r] : [];
  });
  const placed = new Set(kept.flatMap((r) => sessionsOf(r.root)));
  return [...kept, ...sessions.filter((s) => !placed.has(s)).map((s) => single(s, newId))];
}

/** The pane holding `session`, with its row. */
function find(rows: readonly Workspace[], session: string): { row: Workspace; pane: Pane } | undefined {
  for (const row of rows) {
    const p = panes(row.root).find((x) => x.tabs.includes(session));
    if (p) return { row, pane: p };
  }
  return undefined;
}

/**
 * The sessions on screen while `session` is shown: it, and the active tab of every other pane of its row. Itself alone
 * when no row has it.
 */
export function onScreenWith(rows: readonly Workspace[], session: string): string[] {
  const at = find(rows, session);
  if (!at) return [session];
  return panes(at.row.root).map((p) => (p === at.pane ? session : p.active));
}

/** Whether moving `session` to `to` would leave the rows as they are, as dropping a pane's only tab on itself. */
function stays(rows: readonly Workspace[], session: string, to: Target): boolean {
  const at = find(rows, session);
  if (!at) return true;
  if (to === "own") return sessionsOf(at.row.root).length === 1;
  if ("side" in to) return to.row === at.row.id && sessionsOf(at.row.root).length === 1;
  return to.pane === at.pane.id && (to.zone === "centre" || at.pane.tabs.length === 1);
}

/**
 * Moves a session: out of where it is, then onto a pane's side or middle, along a whole side of a row, or into a row of
 * its own, in the group it was in. The session it lands as is focused in its row. A target that is gone is an error.
 */
export function move(rows: readonly Workspace[], session: string, to: Target, newId: NewId): Workspace[] {
  const from = find(rows, session)?.row;
  if (!from) throw new Error(`No session ${session} in a workspace`);
  if (stays(rows, session, to)) return [...rows];
  if (to !== "own" && "pane" in to && !rows.some((r) => panes(r.root).some((p) => p.id === to.pane))) {
    throw new Error(`No pane ${to.pane}`);
  }
  if (to !== "own" && "row" in to && !rows.some((r) => r.id === to.row)) throw new Error(`No workspace ${to.row}`);
  const left = rows.flatMap((r) => rowWithout(r, session) ?? []);
  if (to === "own") return [...left, { ...single(session, newId), ...groupAs(from.group) }];
  return left.map((row) => {
    if ("side" in to)
      return row.id === to.row ? { ...row, root: toSide(row.root, session, to.side, newId), focus: session } : row;
    if (!panes(row.root).some((p) => p.id === to.pane)) return row;
    return {
      ...row,
      root: mapPane(row.root, to.pane, (p) => dropOn(p, session, to.zone, newId)),
      focus: session,
    };
  });
}

/**
 * Puts `session` in the pane that holds `beside`, as a tab, and leaves that pane and its row on what they show. The
 * rows stay as they are when `beside` is in none.
 */
export function join(rows: readonly Workspace[], session: string, beside: string, newId: NewId): Workspace[] {
  const at = find(rows, beside);
  if (!at) return [...rows];
  const joined = move(rows, session, { pane: at.pane.id, zone: "centre" }, newId);
  return activate(activate(joined, at.pane.active), at.row.focus);
}

/** The session each one stands under, as `parentsOf` has them. */
type Parents = ReadonlyMap<string, string>;
type Led = { id: string; coordinator?: unknown };

/** The layout with ids of its own, for a second row made from the same one. */
function renewed(layout: Layout, newId: NewId): Layout {
  if (layout.kind === "pane") return { ...layout, id: newId("p") };
  return { ...layout, id: newId("s"), a: renewed(layout.a, newId), b: renewed(layout.b, newId) };
}

/**
 * The rows with each that a coordinator shares with sessions that don't stand under it as two: its own, and right under
 * it one of the others. Both keep their part of the layout and stay pinned, since either may have been there first. The second has
 * the next pin, as rows that share one can't be ordered apart.
 */
function apart(rows: readonly Workspace[], sessions: readonly Led[], parents: Parents, newId: NewId): Workspace[] {
  let next = [...rows];
  for (const { id } of sessions.filter((s) => s.coordinator !== undefined)) {
    const its = new Set(sessions.flatMap((s) => (topOf(s.id, parents) === id ? [s.id] : [])));
    const only = (row: Workspace, keep: (session: string) => boolean) =>
      sessionsOf(row.root).reduce<Workspace | null>((r, s) => (r && !keep(s) ? rowWithout(r, s) : r), row);
    const mixed = next.find((row) => {
      const held = sessionsOf(row.root);
      return held.includes(id) && !held.every((s) => its.has(s));
    });
    if (!mixed) continue;
    const { pinned = Number.POSITIVE_INFINITY } = mixed;
    const others = only(mixed, (s) => !its.has(s));
    const second = others && {
      ...{ ...others, id: newId("w"), root: renewed(others.root, newId) },
      ...pinnedAs(mixed.pinned === undefined ? undefined : pinned + 1),
    };
    next = next.flatMap((row) => {
      if (row === mixed) return [only(row, (s) => its.has(s)), second].filter((r) => r !== null);
      return row.pinned !== undefined && row.pinned > pinned ? { ...row, pinned: row.pinned + 1 } : row;
    });
  }
  return next;
}

/**
 * The rows with each session in that of the one it stands under, by their `parents`. One that stands elsewhere joins
 * that one's pane as a tab, which leaves what the row shows. A coordinator's row holds no session but those under it.
 */
export function gather(
  rows: readonly Workspace[],
  sessions: readonly Led[],
  parents: Parents,
  newId: NewId,
): Workspace[] {
  let next = apart(rows, sessions, parents, newId);
  for (const { id } of sessions) {
    const top = topOf(id, parents);
    if (find(next, id)?.row !== find(next, top)?.row) next = join(next, id, top, newId);
  }
  return next;
}

/**
 * The rows with each of `sessions` that is a tab in the pane of `top`, the session it stood under until now, in a row of
 * its own: nobody picked those tabs to stand together. The first keeps the row where none of `others` is in it.
 */
export function release(
  rows: readonly Workspace[],
  sessions: readonly string[],
  top: string,
  others: readonly string[],
  newId: NewId,
): Workspace[] {
  const at = find(rows, top);
  if (!at) return [...rows];
  const tabs = at.pane.tabs.filter((t) => sessions.includes(t));
  const isLeft = sessionsOf(at.row.root).some((s) => others.includes(s));
  return tabs.slice(isLeft ? 0 : 1).reduce((next, s) => move(next, s, "own", newId), [...rows]);
}

/** Shows `session` in its pane and makes it the one its row focuses. */
export function activate(rows: readonly Workspace[], session: string): Workspace[] {
  const at = find(rows, session);
  if (!at) throw new Error(`No session ${session} in a workspace`);
  return rows.map((row) =>
    row === at.row
      ? { ...row, focus: session, root: mapPane(row.root, at.pane.id, (p) => pane(p.id, p.tabs, session)) }
      : row,
  );
}

/**
 * The rows with `change` made to the row of `session`. A plan's earlier phases, which `phasesBefore` lists for its newest,
 * share it where they have a row to themselves, hidden behind the plan's. The rows keep their order.
 */
function change(
  rows: readonly Workspace[],
  session: string,
  phasesBefore: (session: string) => readonly string[],
  to: (row: Workspace) => Workspace,
): Workspace[] {
  const at = find(rows, session)?.row;
  if (!at) throw new Error(`No session ${session} in a workspace`);
  const phases = sessionsOf(at.root).flatMap(phasesBefore);
  return rows.map((row) => (row === at || sessionsOf(row.root).every((s) => phases.includes(s)) ? to(row) : row));
}

/** Pins the row of `session`, after those pinned before it, or takes its pin off. */
export function pin(
  rows: readonly Workspace[],
  session: string,
  on: boolean,
  phasesBefore: (session: string) => readonly string[],
): Workspace[] {
  const place = find(rows, session)?.row.pinned ?? Math.max(0, ...rows.map((r) => r.pinned ?? 0)) + 1;
  return change(rows, session, phasesBefore, ({ pinned: _, ...row }) => (on ? { ...row, pinned: place } : row));
}

/** Puts the row of `session` in the group with the id `group`, or takes it out of the one it is in. */
export function putIn(
  rows: readonly Workspace[],
  session: string,
  group: string | null,
  phasesBefore: (session: string) => readonly string[],
): Workspace[] {
  return change(rows, session, phasesBefore, (row) => ({ ...ungrouped(row), ...groupAs(group ?? undefined) }));
}

/** A row in no group. */
export const ungrouped = ({ group: _, ...row }: Workspace): Workspace => row;

/**
 * Gives the row of `session`, a phase of a plan, the pin and the group of the phase `before` it (the latest last), whose
 * row stood for the plan until now, when that row holds only the plan's phases. It leaves the sidebar but keeps both, for
 * when it is back because this phase was stopped.
 */
export function takeOver(rows: readonly Workspace[], before: readonly string[], session: string): Workspace[] {
  const from = rows.find((r) => {
    const held = sessionsOf(r.root);
    return held.includes(before.at(-1) ?? "") && held.every((s) => before.includes(s));
  });
  const to = find(rows, session)?.row;
  if (!from) return [...rows];
  return rows.map((r) => (r === to ? { ...pinnedAs(from.pinned), ...groupAs(from.group), ...r } : r));
}

/**
 * Puts the rows in the order of `ids`, and their pins too. A row `ids` leaves out, as a plan's earlier phase that the
 * sidebar doesn't show, keeps its place, and an id whose row has gone since counts for nothing.
 */
export function order(rows: readonly Workspace[], ids: readonly string[]): Workspace[] {
  const asked = new Set(ids);
  const named = [...asked].flatMap((id) => rows.find((r) => r.id === id) ?? []);
  // Pins that rows share, as a plan's phases do, stay shared: each number is given a new one, wherever it stands.
  const pins = [...new Set(named.flatMap((r) => r.pinned ?? []))];
  const inOrder = [...pins].sort((a, b) => a - b);
  const pinOf = new Map(pins.map((was, i) => [was, inOrder[i]]));
  const next = named.values();
  return rows.map((row) => {
    const { pinned, ...rest } = asked.has(row.id) ? (next.next().value ?? row) : row;
    return { ...rest, ...pinnedAs(pinned === undefined ? undefined : (pinOf.get(pinned) ?? pinned)) };
  });
}

function mapSplits(layout: Layout, fn: (s: Split) => Split): Layout {
  if (layout.kind === "pane") return layout;
  return fn({ ...layout, a: mapSplits(layout.a, fn), b: mapSplits(layout.b, fn) });
}

/** Sets a divider: split `id`'s first side takes `ratio` of the space, kept between 0.15 and 0.85. */
export function resize(rows: readonly Workspace[], id: string, ratio: number): Workspace[] {
  if (!Number.isFinite(ratio)) throw new Error("A divider's place must be a number");
  const holds = (l: Layout): boolean => l.kind === "split" && (l.id === id || holds(l.a) || holds(l.b));
  if (!rows.some((row) => holds(row.root))) throw new Error(`No split ${id}`);
  const r = Math.min(MAX, Math.max(MIN, ratio));
  return rows.map((row) => ({ ...row, root: mapSplits(row.root, (s) => (s.id === id ? { ...s, ratio: r } : s)) }));
}

/** Gives every split in row `id` an even share. */
export function even(rows: readonly Workspace[], id: string): Workspace[] {
  if (!rows.some((row) => row.id === id)) throw new Error(`No workspace ${id}`);
  return rows.map((row) =>
    row.id === id ? { ...row, root: mapSplits(row.root, (s) => ({ ...s, ratio: 0.5 })) } : row,
  );
}

/** A layout as the open-sessions file keeps it: sessions by their place in the file's list, ids left out. */
export type SavedLayout =
  { tabs: number[]; active: number } | { dir: "row" | "col"; ratio: number; a: SavedLayout; b: SavedLayout };
export type SavedWorkspace = { root: SavedLayout; focus: number; pinned?: number; group?: string };

/** A row's `pinned` field: none while it isn't. */
const pinnedAs = (pinned: number | undefined) => (pinned === undefined ? {} : { pinned });
/** A row's `group` field: none while it is in none. */
const groupAs = (group: string | undefined) => (group === undefined ? {} : { group });

/** The rows to save, naming each session by its place in `order`, the file's list; one not in it is left out. */
export function toSaved(rows: readonly Workspace[], order: readonly string[]): SavedWorkspace[] {
  const index = new Map(order.map((s, i) => [s, i]));
  const save = (layout: Layout): SavedLayout =>
    layout.kind === "pane"
      ? { tabs: layout.tabs.map((t) => index.get(t) as number), active: index.get(layout.active) as number }
      : { dir: layout.dir, ratio: layout.ratio, a: save(layout.a), b: save(layout.b) };
  return sync(rows, order, counter()).flatMap((row) => {
    const focus = index.get(row.focus);
    return focus === undefined ? [] : [{ root: save(row.root), focus, ...pinnedAs(row.pinned), ...groupAs(row.group) }];
  });
}

/** The saved rows with the sessions launch brought back, `ids[i]` for the file's `i`th session. */
export function fromSaved(saved: readonly SavedWorkspace[], ids: readonly string[], newId: NewId): Workspace[] {
  const load = (layout: SavedLayout): Layout =>
    "tabs" in layout
      ? pane(
          newId("p"),
          layout.tabs.map((i) => ids[i] as string),
          ids[layout.active] as string,
        )
      : { kind: "split", id: newId("s"), dir: layout.dir, ratio: layout.ratio, a: load(layout.a), b: load(layout.b) };
  return saved.map((w) => ({
    id: newId("w"),
    root: load(w.root),
    focus: ids[w.focus] as string,
    ...pinnedAs(w.pinned),
    ...groupAs(w.group),
  }));
}

/** Checks the file's groups. Files written before there were groups have none. */
export function groupsOf(value: unknown, file: string): Group[] {
  if (!Array.isArray(value)) throw new Error(`${file}: groups is not a list`);
  const groups = value.map((item: unknown) => {
    const { id, name } = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
    if (typeof id !== "string" || typeof name !== "string") throw new Error(`${file}: a group has no id or no name`);
    return { id, name };
  });
  if (new Set(groups.map((g) => g.id)).size < groups.length) throw new Error(`${file}: two groups share an id`);
  return groups;
}

/** Checks the file's rows against its `count` sessions, each named once by a place the list has, and its `groups`. */
export function savedWorkspacesOf(
  value: unknown,
  count: number,
  groups: readonly Group[],
  file: string,
): SavedWorkspace[] {
  if (!Array.isArray(value)) throw new Error(`${file}: workspaces is not a list`);
  const seen = new Set<number>();
  const at = (n: unknown): number => {
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) >= count) {
      throw new Error(`${file}: a workspace names a session that isn't in the list`);
    }
    return n as number;
  };
  const paneOf = (list: unknown[], shown: unknown): SavedLayout => {
    const tabs = list.map(at);
    for (const t of tabs) {
      if (seen.has(t)) throw new Error(`${file}: a session is in two places in the workspaces`);
      seen.add(t);
    }
    const active = at(shown);
    if (!tabs.includes(active)) throw new Error(`${file}: a pane shows a session it doesn't hold`);
    return { tabs, active };
  };
  const layout = (v: unknown): SavedLayout => {
    const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
    if (Array.isArray(o.tabs)) return paneOf(o.tabs, o.active);
    const { dir, ratio } = o;
    if ((dir !== "row" && dir !== "col") || typeof ratio !== "number" || ratio < MIN || ratio > MAX) {
      throw new Error(`${file}: a workspace's split is not one`);
    }
    return { dir, ratio, a: layout(o.a), b: layout(o.b) };
  };
  return value.map((w) => {
    const o = typeof w === "object" && w !== null ? (w as Record<string, unknown>) : {};
    const root = layout(o.root);
    const focus = at(o.focus);
    if (!sessionsOfSaved(root).includes(focus))
      throw new Error(`${file}: a workspace focuses a session it doesn't hold`);
    const { pinned, group } = o;
    if (pinned !== undefined && typeof pinned !== "number")
      throw new Error(`${file}: a workspace's pinned is not a place`);
    const its = groups.find((g) => g.id === group)?.id;
    if (its !== group) throw new Error(`${file}: a workspace is in a group that isn't there`);
    return { root, focus, ...pinnedAs(pinned), ...groupAs(its) };
  });
}

function sessionsOfSaved(layout: SavedLayout): number[] {
  return "tabs" in layout ? layout.tabs : [...sessionsOfSaved(layout.a), ...sessionsOfSaved(layout.b)];
}
