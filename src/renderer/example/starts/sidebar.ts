// What the demonstrations of the group Sidebar and workspaces start from.

import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { Layout, Pane, Side, Target, Workspace } from "../../../shared/workspaces.js";
import type { BridgeData } from "../bridge.js";
import { doneWith, MIN, six, started, three, total } from "../sidebar-data.js";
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

const isAlone = (row: Workspace, session: string) => !paneWith(row, (pane) => pane.tabs.some((tab) => tab !== session));

/** Whether `session` is where it is to go already. */
function stays(rows: Workspace[], session: string, to: Target): boolean {
  const row = rows.find((r) => paneWith(r, holding(session)));
  if (!row) return true;
  if (to === "own") return isAlone(row, session);
  if ("row" in to) return to.row === row.id && (!("side" in to) || isAlone(row, session));
  const pane = paneWith(row, holding(session));
  return to.pane === pane?.id && (to.zone === "centre" || pane.tabs.length === 1);
}

/** `alone` beside all of `root`, on `side` of it. */
function beside(root: Layout, alone: Pane, side: Side, id: string): Layout {
  const first = side === "left" || side === "top";
  const dir = side === "left" || side === "right" ? "row" : "col";
  const [a, b] = first ? [alone, root] : [root, alone];
  return { kind: "split", id: `s-${id}`, dir, ratio: first ? 0.35 : 0.65, a, b };
}

/** The rows with `session` on a side of a pane or of a row, in it as a tab or in a row of its own, and the row it left focused on what is still there. */
function moved(rows: Workspace[], session: string, to: Target, id: string): Workspace[] {
  if (stays(rows, session, to)) return rows;
  const into = rows.find((row) => to !== "own" && "row" in to && row.id === to.row);
  const target = into ? paneWith(into, holding(into.focus))?.id : to !== "own" && "pane" in to ? to.pane : undefined;
  const zone = to !== "own" && "zone" in to ? to.zone : "centre";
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
  if (to !== "own" && "side" in to)
    return left.map((row) =>
      row.id === to.row ? { ...row, root: beside(row.root, alone, to.side, id), focus: session } : row,
    );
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
function keepsRows(data: BridgeData) {
  let made = 0;
  // The bridge puts rows in groups itself, so both go by the same ones.
  const now = (change: (rows: Workspace[]) => Workspace[]) => {
    data.workspaces = change(data.workspaces ?? []);
    arrange(data.workspaces);
  };
  return ({ workspaces: asked }: MoonVaneBridge) => {
    asked.move = async (session, to) => now((rows) => moved(rows, session, to, `new-${++made}`));
    asked.activate = async (session) =>
      now((rows) =>
        rows.flatMap((row) =>
          paneWith(row, holding(session))
            ? redone(row, (pane) => (holding(session)(pane) ? { ...pane, active: session } : pane), session)
            : [row],
        ),
      );
    asked.order = async (ids) => {
      const next = ids.values();
      now((rows) => {
        const row = (id: string | undefined) => rows.find((r) => r.id === id);
        return rows.map((was) => (ids.includes(was.id) ? (row(next.next().value) ?? was) : was));
      });
    };
    asked.pin = async (session, on) =>
      now((rows) =>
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
const PARTED = "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81";

export const starts: Record<string, () => Start> = {
  "three sessions": () => start(three()),
  "several workspaces": () => start(six()),
  "what a session started": () => start(started()),
  "sessions at different times": () =>
    start(three([50, 20, 2].map((minutes) => ({ activeAt: Date.now() - minutes * MIN })))),
  "sessions in two projects": () => {
    const at = (name: string) => ({ repository: { id: `github.com/harbor/${name}`, name } });
    const shared = { ...at("shop-web"), workBranch: "refund-emails" };
    return start(three([shared, shared, at("shop-api")]));
  },
  "a session idle for days": () => {
    const now = { activeAt: Date.now() };
    return start(three([now, now, { activeAt: Date.now() - 4 * 24 * 60 * MIN }]));
  },
  "sessions you are done with": () => {
    const data = doneWith();
    return {
      data,
      answers: (bridge) => {
        bridge.archive = async (id) => {
          data.sessions = data.sessions.filter((s) => s.id !== id);
          list(data.sessions);
          return null;
        };
      },
    };
  },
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
        {
          branch: { name: "refund-emails", pushed: false },
          wouldConflict: [{ session: "3", files: FILES, parted: PARTED }],
        },
        {},
        {
          branch: { name: "cart-totals", pushed: false },
          wouldConflict: [{ session: "1", files: FILES, parted: PARTED }],
        },
      ]),
      diffs: [total],
    }),
  "a fix for a release": () => {
    const landsOn = { branch: "refund-emails", main: "main", to: "main", likely: ["release/2.4"] };
    const row: Partial<SessionInfo> = { branch: { name: "refund-emails", pushed: false } };
    const data = three([
      { ...row, landsOn, wouldConflict: [{ branch: "main", pull: 214, files: FILES, parted: PARTED }] },
    ]);
    return {
      data,
      answers: (bridge) => {
        bridge.landOn = async (id, _branch, to) =>
          list(
            data.sessions.map(({ wouldConflict: _, ...s }) =>
              s.id === id ? { ...s, landsOn: { ...landsOn, to } } : s,
            ),
          );
      },
    };
  },
};
