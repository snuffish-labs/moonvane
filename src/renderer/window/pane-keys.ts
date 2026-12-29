// The pane keys (plan M8 WS5, board *Workspace · A*): Space w and a key acts on the shown session's workspace, and v,
// s and t in the sidebar place a session beside the shown one. Each key becomes what to ask main for, or why not.
import type { Side, Target } from "../../shared/workspaces.js";
import { canLeave, STAYS_LED, whyNotIn } from "./sessions.js";
import type { PaneEntry, SessionEntry, WorkspaceEntry } from "./Window.js";

/** What Maximize fills (TL14): the workspace with the shown session's pane, or the session with what is by its chat. */
export type Maximize = "pane" | "beside";

/** What a pane key asks for: show or move a session, even a row's dividers, maximize or restore, or say why it can't. */
export type PaneIntent =
  { show: string } | { move: string; to: Target } | { even: string } | { maximize: Maximize } | { say: string };

/** A direction as Vim's window keys name it: h left, j down, k up, l right. */
type Way = "h" | "j" | "k" | "l";

const WAYS: Record<string, Way> = { h: "h", j: "j", k: "k", l: "l" };
const SIDES: Record<string, Side> = { H: "left", J: "bottom", K: "top", L: "right" };

/** Shares closer than this are the same edge: the layout's sums of ratios aren't exact. */
const EPSILON = 1e-6;

/**
 * The pane next to `from` on that side: of those whose edge faces it and that overlap it along the other axis, the
 * nearest, then the one that overlaps most, as Vim's Ctrl-W h, j, k and l.
 */
export function neighbour(panes: readonly PaneEntry[], from: PaneEntry, way: Way): PaneEntry | undefined {
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
  const across = (p: PaneEntry) =>
    way === "h" || way === "l"
      ? overlap(from.y, from.y + from.h, p.y, p.y + p.h)
      : overlap(from.x, from.x + from.w, p.x, p.x + p.w);
  const gap = (p: PaneEntry) => {
    if (way === "h") return from.x - (p.x + p.w);
    if (way === "l") return p.x - (from.x + from.w);
    if (way === "k") return from.y - (p.y + p.h);
    return p.y - (from.y + from.h);
  };
  return panes
    .filter((p) => p !== from && gap(p) > -EPSILON && across(p) > EPSILON)
    .sort((a, b) => gap(a) - gap(b) || across(b) - across(a))[0];
}

/** Whether `entry` is `session` or holds it as an earlier phase of its plan. */
const holds = (entry: SessionEntry, session: string) =>
  entry.id === session || entry.earlierPhases?.some((e) => e.id === session) === true;

/** The row, pane and tab holding `session` (including a plan's earlier phase, whose tab is its newest phase). */
function placeOf(rows: readonly WorkspaceEntry[], session: string) {
  const row = rows.find((r) => r.sessions.some((s) => holds(s, session)));
  const pane = row?.panes.find((p) => p.tabs.some((t) => holds(t, session)));
  const tab = pane?.tabs.find((t) => holds(t, session));
  return row && pane && tab ? { row, pane, tab } : undefined;
}

const NO_WAY = { say: "No pane that way" };
const FILLS = { say: "This pane fills the window already" };

/**
 * What the keys after Space w do to the shown session's workspace: h/j/k/l focus the pane that way, H/J/K/L move the
 * session to that side of the whole layout, m and h/j/k/l into the pane that way as a tab, v and s split its tab out
 * right or below, x moves it to a row of its own, = evens the dividers, z maximizes the pane or restores it, and f
 * what stands beside the chat. Null for keys that mean nothing here.
 */
export function paneKeys(keys: string, rows: readonly WorkspaceEntry[], shown: string): PaneIntent | null {
  if (keys === "f") return { maximize: "beside" };
  const at = placeOf(rows, shown);
  if (!at) return { say: "This session has no panes to work with" };
  const way = WAYS[keys.length === 2 && keys[0] === "m" ? keys.slice(1) : keys];
  if (way) {
    const next = neighbour(at.row.panes, at.pane, way);
    if (!next) return NO_WAY;
    return keys.length === 2 ? { move: at.tab.id, to: { pane: next.id, zone: "centre" } } : { show: next.active.id };
  }
  if (keys === "z") return at.row.panes.length < 2 ? FILLS : { maximize: "pane" };
  return layoutKey(keys, at.row, at.pane, at.tab.id);
}

/** The keys after Space w that reshape the layout around the shown session: H/J/K/L, v, s, x and =. */
function layoutKey(keys: string, row: WorkspaceEntry, pane: PaneEntry, shown: string): PaneIntent | null {
  const side = SIDES[keys];
  const alone = row.sessions.length === 1;
  if (side)
    return alone
      ? { say: "Only one session here, so there is nothing to move" }
      : { move: shown, to: { row: row.id, side } };
  if (keys === "v" || keys === "s") {
    if (pane.tabs.length < 2) return { say: "This pane has one session: add a tab first, or place one from the list" };
    return { move: shown, to: { pane: pane.id, zone: keys === "v" ? "right" : "bottom" } };
  }
  if (keys === "x") {
    if (canLeave(row, shown)) return { move: shown, to: "own" };
    const led = row.sessions.some((s) => s.id === shown && s.startedBy !== undefined);
    return { say: led ? STAYS_LED : "It has a row of its own already" };
  }
  if (keys === "=") return { even: row.id };
  return null;
}

const PLACES = { v: "right", s: "bottom", t: "centre" } as const;

/**
 * v, s or t on a sidebar row: the session the focus is on (null on a row of several, where l picks one first) beside,
 * below or as a tab of the shown session's pane.
 */
export function placeKey(
  key: keyof typeof PLACES,
  session: string | null,
  rows: readonly WorkspaceEntry[],
  shown: string | null,
): PaneIntent {
  if (session === null) return { say: "This row has several sessions: step in with l and pick one" };
  const at = shown === null ? undefined : placeOf(rows, shown);
  if (!at) return { say: "Show a session first, then place another beside it" };
  if (session === shown || holds(at.tab, session))
    return { say: "That is the session shown: pick another to place beside it" };
  const why = whyNotIn(at.row, rows, session);
  if (why !== null) return { say: why };
  return { move: session, to: { pane: at.pane.id, zone: PLACES[key] } };
}
