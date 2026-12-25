// What the demonstrations of the group Sidebar and workspaces start from.

import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { Layout, Pane, Target, Workspace } from "../../../shared/workspaces.js";
import type { BridgeData } from "../bridge.js";
import { MIN, six, three, total } from "../sidebar-data.js";
import { arrange, list, type Start } from "../start.js";

// What main does to the rows, as far as these demonstrations go. Importing it from `workspaces.ts` would put all of that
// file in what the window loads first, which has only the few parts it draws with.

/** The layout with `fn` done to each pane; one it gives nothing for goes, and its split with it. */
function mapPanes(layout: Layout, fn: (pane: Pane) => Layout | null): Layout | null {
  if (layout.kind === "pane") return fn(layout);
  const a = mapPanes(layout.a, fn);
  const b = mapPanes(layout.b, fn);
  return a && b ? { ...layout, a, b } : (a ?? b);
}

/** The row with `fn` done to its panes, focused on `focus` or else on what it was; none without a pane left. */
function redone(row: Workspace, fn: (pane: Pane) => Layout | null, focus?: string): Workspace[] {
  const root = mapPanes(row.root, fn);
  return root ? [{ ...row, root, focus: focus ?? row.focus }] : [];
}

const paneWith = (row: Workspace, is: (pane: Pane) => boolean): Pane | undefined => {
  let found: Pane | undefined;
  mapPanes(row.root, (pane) => {
    if (is(pane)) found ??= pane;
    return pane;
  });
  return found;
};
const holding = (session: string) => (pane: Pane) => pane.tabs.includes(session);

/** The rows with `session` on a side of a pane, in it as a tab or in a row of its own, and the row it left focused on what is still there. */
function moved(rows: Workspace[], session: string, to: Target, id: string): Workspace[] {
  const into = rows.find((row) => to !== "own" && "row" in to && row.id === to.row);
  const target = into ? paneWith(into, holding(into.focus))?.id : to !== "own" && "pane" in to ? to.pane : undefined;
  const zone = to !== "own" && "zone" in to ? to.zone : "centre";
  if (!target && to !== "own") throw new Error("This example moves a session only to a pane or a row of its own.");
  const alone: Pane = { kind: "pane", id: `p-${id}`, tabs: [session], active: session };
  const split = { kind: "split", id: `s-${id}`, dir: zone === "left" || zone === "right" ? "row" : "col" } as const;
  const first = zone === "left" || zone === "top";
  const left = rows
    .flatMap((row) =>
      redone(row, (pane) => {
        const tabs = pane.tabs.filter((tab) => tab !== session);
        const [next] = tabs;
        return next ? { ...pane, tabs, active: pane.active === session ? next : pane.active } : null;
      }),
    )
    .map((row) => (row.focus === session ? { ...row, focus: paneWith(row, () => true)?.active ?? row.focus } : row));
  if (!target) return [...left, { id: `w-${id}`, root: alone, focus: session }];
  return left.flatMap((row) => {
    if (!paneWith(row, (pane) => pane.id === target)) return [row];
    const land = (pane: Pane): Layout => {
      if (pane.id !== target) return pane;
      if (zone === "centre") return { ...pane, tabs: [...pane.tabs, session], active: session };
      return { ...split, ratio: 0.5, a: first ? alone : pane, b: first ? pane : alone };
    };
    return redone(row, land, session);
  });
}

/** The sidebar's workspaces kept as main keeps them, from the first rows of `data`. */
function keepsRows({ workspaces = [] }: BridgeData) {
  let rows = workspaces;
  let made = 0;
  const now = (next: Workspace[]) => {
    rows = next;
    arrange(rows);
  };
  return ({ workspaces: asked }: MoonVaneBridge) => {
    asked.move = async (session, to) => now(moved(rows, session, to, `new-${++made}`));
    asked.activate = async (session) =>
      now(
        rows.flatMap((row) =>
          paneWith(row, holding(session))
            ? redone(row, (pane) => (holding(session)(pane) ? { ...pane, active: session } : pane), session)
            : [row],
        ),
      );
    asked.pin = async (session, on) =>
      now(
        rows.map((row) => {
          if (!paneWith(row, holding(session))) return row;
          const { pinned: _, ...rest } = row;
          return on ? { ...rest, pinned: 1 } : rest;
        }),
      );
  };
}

const start = (data: BridgeData): Start => ({ data, answers: keepsRows(data) });
const FILES = ["src/cart/total.ts"];

export const starts: Record<string, () => Start> = {
  "three sessions": () => start(three()),
  "several workspaces": () => start(six()),
  "sessions at different times": () =>
    start(three([50, 20, 2].map((minutes) => ({ activeAt: Date.now() - minutes * MIN })))),
  "work not committed": () => {
    const data = three([{ workLeft: { files: 3, commits: 2 } }, { workLeft: { files: 0, commits: 1 } }]);
    const commits = () =>
      list(data.sessions.map((s) => (s.id === "1" ? { ...s, workLeft: { files: 0, commits: 4 } } : s)));
    return { ...start(data), happens: { "Claude commits": commits } };
  },
  "changes since you looked": () =>
    start(
      three([
        {},
        { sinceLooked: { added: 42, removed: 7, turns: 2, at: Date.now() - 24 * MIN } },
        { sinceLooked: { added: 5, removed: 5, turns: 1, at: Date.now() - 9 * MIN } },
      ]),
    ),
  "two sessions on one file": () =>
    start({
      ...three([
        { branch: { name: "refund-emails", pushed: false }, wouldConflict: [{ session: "3", files: FILES }] },
        {},
        { branch: { name: "cart-totals", pushed: false }, wouldConflict: [{ session: "1", files: FILES }] },
      ]),
      diffs: [total],
    }),
};
