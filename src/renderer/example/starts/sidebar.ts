// What the demonstrations of the group Sidebar and workspaces start from.

import type { MoonVaneBridge } from "../../../shared/ipc.js";
import { activate, even, move, pin, resize, type Workspace } from "../../../shared/workspaces.js";
import type { BridgeData } from "../bridge.js";
import { MIN, six, three, total } from "../sidebar-data.js";
import { arrange, list, type Start } from "../start.js";

/** The sidebar's workspaces kept as main keeps them, from the first rows of `data`. */
function keepsRows({ workspaces = [] }: BridgeData) {
  let rows = workspaces;
  let made = 0;
  const now = (next: Workspace[]) => {
    rows = next;
    arrange(rows);
  };
  return ({ workspaces: asked }: MoonVaneBridge) => {
    asked.move = async (session, to) => now(move(rows, session, to, (kind) => `new-${kind}${++made}`));
    asked.activate = async (session) => now(activate(rows, session));
    asked.pin = async (session, on) => now(pin(rows, session, on, () => []));
    asked.resize = async (split, ratio) => now(resize(rows, split, ratio));
    asked.even = async (row) => now(even(rows, row));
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
