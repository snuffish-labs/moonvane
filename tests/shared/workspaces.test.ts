import { describe, expect, it } from "vitest";
import {
  activate,
  counter,
  dividers,
  even,
  fromSaved,
  gather,
  groupsOf,
  join,
  type Layout,
  move,
  onScreenWith,
  order,
  panes,
  pin,
  putIn,
  resize,
  savedWorkspacesOf,
  sessionsOf,
  sync,
  takeOver,
  targetOf,
  toSaved,
  type Workspace,
} from "../../src/shared/workspaces.js";

/** The rows as text: `[a b]` a pane (active marked `*`), `(x | y)` side by side, `(x / y)` one above the other. */
function draw(rows: readonly Workspace[]): string[] {
  const one = (l: Layout): string =>
    l.kind === "pane"
      ? `[${l.tabs.map((t) => (t === l.active ? `${t}*` : t)).join(" ")}]`
      : `(${one(l.a)} ${l.dir === "row" ? "|" : "/"} ${one(l.b)})`;
  return rows.map((r) => `${one(r.root)} @${r.focus}`);
}

const paneOf = (rows: readonly Workspace[], session: string) =>
  rows.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(session))?.id as string;

/** Rows for sessions a–d, each in a row of its own. */
function start(...ids: string[]) {
  const newId = counter();
  return { newId, rows: sync([], ids, newId) };
}

/** No session runs a plan. */
const alone = () => [];

describe("workspaces", () => {
  it("gives each new session a row of its own, after the rows there are", () => {
    const { newId, rows } = start("a", "b");
    expect(draw(sync(rows, ["a", "b", "c"], newId))).toEqual(["[a*] @a", "[b*] @b", "[c*] @c"]);
  });

  it("splits a pane when a session is dropped on its side, and stacks a tab when dropped in its middle", () => {
    const { newId, rows } = start("a", "b", "c");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    expect(draw(split)).toEqual(["([a*] | [b*]) @b", "[c*] @c"]);
    const below = move(split, "c", { pane: paneOf(split, "b"), zone: "bottom" }, newId);
    expect(draw(below)).toEqual(["([a*] | ([b*] / [c*])) @c"]);
    const tab = move(rows, "c", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    expect(draw(tab)).toEqual(["[a c*] @c", "[b*] @b"]);
  });

  it("puts a session beside another as a tab, and the row goes on showing what it did", () => {
    const { newId, rows } = start("a", "b", "c", "d");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    expect(draw(split)).toEqual(["([a*] | [b*]) @b", "[c*] @c", "[d*] @d"]);
    const joined = join(split, "c", "a", newId);
    expect(draw(joined)).toEqual(["([a* c] | [b*]) @b", "[d*] @d"]);
    expect(join(joined, "d", "gone", newId)).toEqual(joined);
  });

  it("parts a coordinator from sessions it didn't start, and both keep their layout, sizes and pin", () => {
    const { newId, rows } = start("a", "b", "lead", "its", "z");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const sized = resize(split, split[0]?.root.id as string, 0.3);
    const tab = move(sized, "lead", { pane: paneOf(sized, "a"), zone: "centre" }, newId);
    const placed = move(tab, "its", { pane: paneOf(tab, "b"), zone: "bottom" }, newId);
    const mixed = pin(pin(placed, "a", true, alone), "z", true, alone);
    expect(draw(mixed)).toEqual(["([a lead*] | ([b*] / [its*])) @its", "[z*] @z"]);
    const sessions = [{ id: "a" }, { id: "b" }, { id: "lead", coordinator: {} }, { id: "its" }];
    const parents = new Map([["its", "lead"]]);
    const parted = gather(mixed, sessions, parents, newId);
    expect(draw(parted)).toEqual(["([lead*] | [its*]) @its", "([a*] | [b*]) @a", "[z*] @z"]);
    // Each has a pin of its own, so they can be ordered apart.
    expect(parted.map((r) => r.pinned)).toEqual([1, 2, 3]);
    expect(parted[1]?.root).toMatchObject({ ratio: 0.3 });
    const ids = parted.flatMap((r) => [r.id, r.root.id, ...panes(r.root).map((p) => p.id)]);
    // A pane alone in its row is the row's root too.
    expect(new Set(ids).size).toBe(ids.length - 1);
    expect(gather(parted, sessions, parents, newId)).toEqual(parted);
  });

  it("puts each session in the row of the one over it, which others may share when that is no coordinator", () => {
    const { newId, rows } = start("a", "b", "its", "deeper");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const sessions = ["a", "b", "its", "deeper"].map((id) => ({ id }));
    const parents = new Map([
      ["its", "a"],
      ["deeper", "its"],
    ]);
    const gathered = gather(split, sessions, parents, newId);
    expect(draw(gathered)).toEqual(["([a* its deeper] | [b*]) @b"]);
    const beside = move(gathered, "deeper", { pane: paneOf(gathered, "b"), zone: "bottom" }, newId);
    expect(gather(beside, sessions, parents, newId)).toEqual(beside);
  });

  it("closes the pane a session leaves empty, and the split gives way to the other side", () => {
    const { newId, rows } = start("a", "b", "c");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const both = move(split, "c", { pane: paneOf(split, "b"), zone: "bottom" }, newId);
    expect(draw(move(both, "b", "own", newId))).toEqual(["([a*] | [c*]) @c", "[b*] @b"]);
  });

  it("leaves the rows as they are for a drop that changes nothing", () => {
    const { newId, rows } = start("a", "b");
    expect(draw(move(rows, "a", { pane: paneOf(rows, "a"), zone: "right" }, newId))).toEqual(draw(rows));
    expect(draw(move(rows, "a", "own", newId))).toEqual(draw(rows));
  });

  it("splits a tab out of its own pane", () => {
    const { newId, rows } = start("a", "b");
    const tab = move(rows, "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    expect(draw(move(tab, "b", { pane: paneOf(tab, "a"), zone: "bottom" }, newId))).toEqual(["([a*] / [b*]) @b"]);
  });

  it("moves a session to a whole side of its layout, in a pane of its own that takes 35%", () => {
    const { newId, rows } = start("a", "b", "c");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const both = move(split, "c", { pane: paneOf(split, "b"), zone: "bottom" }, newId);
    const row = both[0]?.id as string;
    const left = move(both, "c", { row, side: "left" }, newId);
    expect(draw(left)).toEqual(["([c*] | ([a*] | [b*])) @c"]);
    expect(left[0]?.root.kind === "split" && left[0].root.ratio).toBe(0.35);
    const bottom = move(both, "a", { row, side: "bottom" }, newId);
    expect(draw(bottom)).toEqual(["(([b*] / [c*]) / [a*]) @a"]);
    expect(bottom[0]?.root.kind === "split" && bottom[0].root.ratio).toBeCloseTo(0.65);
  });

  it("leaves a session alone in its row where it is when it moves to a side of that row", () => {
    const { newId, rows } = start("a", "b");
    expect(draw(move(rows, "a", { row: rows[0]?.id as string, side: "top" }, newId))).toEqual(draw(rows));
  });

  it("refuses a pane or workspace that is gone", () => {
    const { newId, rows } = start("a", "b");
    expect(() => move(rows, "a", { pane: "p99", zone: "left" }, newId)).toThrow(/No pane p99/);
    expect(() => move(rows, "a", { row: "w99", side: "left" }, newId)).toThrow(/No workspace w99/);
    expect(() => move(rows, "z", "own", newId)).toThrow(/No session z/);
  });

  it("takes an archived session out, and focus goes to what is left", () => {
    const { newId, rows } = start("a", "b", "c");
    const tab = move(rows, "c", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    expect(draw(sync(tab, ["a", "b"], newId))).toEqual(["[a*] @a", "[b*] @b"]);
  });

  it("says which sessions are on screen with one: the active tab of each pane of its row", () => {
    const { newId, rows } = start("a", "b", "c", "d");
    const tab = move(rows, "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    const split = move(tab, "c", { pane: paneOf(tab, "a"), zone: "right" }, newId);
    expect(draw(split)).toEqual(["([a b*] | [c*]) @c", "[d*] @d"]);
    expect(onScreenWith(split, "c")).toEqual(["b", "c"]);
    // A tab that is being shown counts before main has heard that it is the active one.
    expect(onScreenWith(split, "a")).toEqual(["a", "c"]);
    expect(onScreenWith(split, "d")).toEqual(["d"]);
    expect(onScreenWith(split, "gone")).toEqual(["gone"]);
  });

  it("shows a tab and focuses it", () => {
    const { newId, rows } = start("a", "b");
    const tab = move(rows, "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    expect(draw(activate(tab, "a"))).toEqual(["[a* b] @a"]);
  });

  it("keeps a divider between 15% and 85%, and evens a row out", () => {
    const { newId, rows } = start("a", "b");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const root = split[0]?.root;
    const id = root?.kind === "split" ? root.id : "";
    const ratio = (r: readonly Workspace[]) => (r[0]?.root.kind === "split" ? r[0].root.ratio : null);
    expect(ratio(resize(split, id, 0.95))).toBe(0.85);
    expect(ratio(resize(split, id, 0.3))).toBe(0.3);
    expect(ratio(even(resize(split, id, 0.3), split[0]?.id as string))).toBe(0.5);
  });

  it("places each divider across the space its split's two sides share", () => {
    const { newId, rows } = start("a", "b", "c");
    const split = move(rows, "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    const both = move(split, "c", { pane: paneOf(split, "b"), zone: "bottom" }, newId);
    const root = both[0]?.root as Layout;
    const outer = root.kind === "split" ? root.id : "";
    const shaped = resize(both, outer, 0.25)[0]?.root as Layout;
    expect(dividers(shaped).map(({ split: s, x, y, w, h }) => [s.dir, s.ratio, x, y, w, h])).toEqual([
      ["row", 0.25, 0, 0, 1, 1],
      ["col", 0.5, 0.25, 0, 0.75, 1],
    ]);
    expect(dividers(start("a").rows[0]?.root as Layout)).toEqual([]);
  });

  it("refuses a divider or a row that is gone", () => {
    const { rows } = start("a");
    expect(() => resize(rows, "s99", 0.5)).toThrow(/No split s99/);
    expect(() => even(rows, "w99")).toThrow(/No workspace w99/);
  });

  it("pins a session's row after those pinned before it, and keeps the pins for the next launch", () => {
    const { rows } = start("a", "b", "c");
    const pins = (all: readonly Workspace[]) => all.map((r) => r.pinned);
    const two = pin(pin(rows, "c", true, alone), "a", true, alone);
    expect(pins(two)).toEqual([2, undefined, 1]);
    // Pinned again, it stays where it is.
    expect(pins(pin(two, "c", true, alone))).toEqual([2, undefined, 1]);
    expect(pins(pin(two, "c", false, alone))).toEqual([2, undefined, undefined]);
    expect(() => pin(rows, "z", true, alone)).toThrow(/No session z/);
    const saved = savedWorkspacesOf(JSON.parse(JSON.stringify(toSaved(two, ["a", "b", "c"]))), 3, [], "open.json");
    expect(pins(fromSaved(saved, ["7", "8", "9"], counter()))).toEqual([2, undefined, 1]);
    const wrong = [{ root: { tabs: [0], active: 0 }, focus: 0, pinned: "first" }];
    expect(() => savedWorkspacesOf(wrong, 1, [], "open.json")).toThrow(/pinned is not a place/);
  });

  it("puts the rows in the order asked for, also for the next launch", () => {
    const { rows, newId } = start("a", "b", "c", "d");
    const [a, b, c, d] = rows.map((r) => r.id) as [string, string, string, string];
    expect(draw(order(rows, [d, a, b, c]))).toEqual(["[d*] @d", "[a*] @a", "[b*] @b", "[c*] @c"]);
    // One left out keeps its place, and one that has gone counts for nothing.
    expect(draw(order(rows, [d, "w99", c, a, d]))).toEqual(["[d*] @d", "[b*] @b", "[c*] @c", "[a*] @a"]);
    const saved = JSON.parse(JSON.stringify(toSaved(order(rows, [d, c, b, a]), ["a", "b", "c", "d"])));
    const back = fromSaved(savedWorkspacesOf(saved, 4, [], "open.json"), ["a", "b", "c", "d"], newId);
    expect(back.map((r) => r.focus)).toEqual(["d", "c", "b", "a"]);
  });

  it("gives the pins the order asked for too, and keeps one that a plan's phases share", () => {
    const { rows } = start("a", "b", "c", "d");
    const pinned = takeOver(pin(pin(rows, "a", true, alone), "b", true, alone), ["a"], "d");
    const [, b, c, d] = pinned.map((r) => r.id) as [string, string, string, string];
    // The sidebar shows the plan's newest phase, d, and not a.
    const next = order(pinned, [b, d, c]);
    expect(next.map((r) => [r.focus, r.pinned])).toEqual([
      ["a", 2],
      ["b", 1],
      ["d", 2],
      ["c", undefined],
    ]);
  });

  it("shares a pin with a plan's next phase, and takes it off both", () => {
    const { rows, newId } = start("a", "b", "c");
    const pins = (all: readonly Workspace[]) => all.map((r) => r.pinned);
    const two = takeOver(pin(rows, "a", true, alone), ["a"], "c");
    expect(pins(two)).toEqual([1, undefined, 1]);
    const phases = (s: string) => (s === "c" ? ["a"] : []);
    expect(pins(pin(two, "c", false, phases))).toEqual([undefined, undefined, undefined]);
    // Pinned at a later phase, or with a pin each, the phases have one from then on.
    expect(pins(pin(rows, "c", true, phases))).toEqual([1, undefined, 1]);
    const each = pin(pin(rows, "a", true, alone), "c", true, alone);
    expect(pins(pin(each, "c", false, phases))).toEqual([undefined, undefined, undefined]);
    // A row that holds another session too stays in the sidebar, with its pin.
    const group = move(pin(rows, "a", true, alone), "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
    expect(pins(takeOver(group, ["a"], "c"))).toEqual([1, undefined]);
    // The latest phase's row stands for the plan, so an older one's pin, which nobody sees, isn't given on.
    expect(pins(takeOver(pin(rows, "a", true, alone), ["a", "b"], "c"))).toEqual([1, undefined, undefined]);
  });

  it("puts a workspace in a group whole, with a plan's earlier phases, and a session that leaves it stays in the group", () => {
    const { rows, newId } = start("a", "b", "c", "d");
    const groups = (all: readonly Workspace[]) => all.map((r) => `${r.focus}:${r.group ?? "-"}`).join(" ");
    const phases = (s: string) => (s === "c" ? ["a"] : []);
    expect(groups(putIn(rows, "c", "g1", phases))).toBe("a:g1 b:- c:g1 d:-");
    expect(groups(putIn(putIn(rows, "c", "g1", phases), "c", null, phases))).toBe("a:- b:- c:- d:-");
    expect(groups(takeOver(putIn(rows, "a", "g1", alone), ["a"], "c"))).toBe("a:g1 b:- c:g1 d:-");
    const both = move(putIn(rows, "a", "g1", alone), "b", { pane: paneOf(rows, "a"), zone: "right" }, newId);
    expect(groups(both)).toBe("b:g1 c:- d:-");
    expect(groups(move(both, "b", "own", newId))).toBe("a:g1 c:- d:- b:g1");
    expect(() => putIn(rows, "z", "g1", alone)).toThrow(/No session z/);
  });

  it("reads your groups as the file has them, and says what is wrong with one that isn't", () => {
    const release = { id: "g1", name: "Release 4.2" };
    expect(groupsOf([release], "open.json")).toEqual([release]);
    expect(() => groupsOf({}, "open.json")).toThrow(/groups is not a list/);
    expect(() => groupsOf([{ id: "g1" }], "open.json")).toThrow(/no id or no name/);
    expect(() => groupsOf([release, release], "open.json")).toThrow(/two groups share an id/);
  });

  it("checks where the window asks to move a session", () => {
    expect(targetOf("own")).toBe("own");
    expect(targetOf({ pane: "p1", zone: "top" })).toEqual({ pane: "p1", zone: "top" });
    expect(targetOf({ row: "w1", side: "right" })).toEqual({ row: "w1", side: "right" });
    const wrong = [
      undefined,
      "w1",
      { pane: "p1" },
      { pane: "p1", zone: "middle" },
      { row: "w1" },
      { row: "w1", side: "centre" },
    ];
    for (const to of wrong) {
      expect(() => targetOf(to)).toThrow(/A move goes to/);
    }
  });

  it("comes back after a launch with the sessions' new ids, and leaves out a session that didn't", () => {
    const { newId, rows } = start("1", "2", "3");
    const split = move(rows, "2", { pane: paneOf(rows, "1"), zone: "right" }, newId);
    const tabbed = move(split, "3", { pane: paneOf(split, "1"), zone: "centre" }, newId);
    // Session 2 stopped: it isn't in the file's list, so it leaves its pane.
    const saved = toSaved(tabbed, ["3", "1"]);
    const back = fromSaved(saved, ["7", "8"], counter());
    expect(draw(back)).toEqual(["[8 7*] @7"]);
    expect(sessionsOf(back[0]?.root as Layout)).toEqual(["8", "7"]);
  });
});
