import { describe, expect, it } from "vitest";
import { neighbour, paneKeys, placeKey } from "../../../src/renderer/window/pane-keys.js";
import { workspaceRows } from "../../../src/renderer/window/sessions.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import { counter, move, panes, sync, type Workspace } from "../../../src/shared/workspaces.js";

const entry = (id: string): SessionEntry => ({
  id,
  name: `s${id}`,
  ring: "idle",
  status: "Idle",
  age: "now",
  path: `~/Projects/${id}`,
});

/** a and d stacked on the left, b above c on the right; e in a row of its own. Built by main's own moves. */
function rows() {
  const newId = counter();
  const paneOf = (all: readonly Workspace[], s: string) =>
    all.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(s))?.id as string;
  let w = sync([], ["a", "b", "c", "d", "e"], newId);
  w = move(w, "b", { pane: paneOf(w, "a"), zone: "right" }, newId);
  w = move(w, "c", { pane: paneOf(w, "b"), zone: "bottom" }, newId);
  w = move(w, "d", { pane: paneOf(w, "a"), zone: "centre" }, newId);
  const all = workspaceRows(w, ["a", "b", "c", "d", "e"].map(entry));
  const split = all[0];
  if (!split) throw new Error("No split row");
  const pane = (s: string) => split.panes.find((p) => p.tabs.some((t) => t.id === s))?.id as string;
  return { all, split, pane };
}

describe("the pane keys", () => {
  it("finds the pane that way, the nearest on that side that overlaps along the other axis", () => {
    const { split, pane } = rows();
    const of = (s: string) => split.panes.find((p) => p.id === pane(s)) as (typeof split.panes)[number];
    expect(neighbour(split.panes, of("c"), "k")?.id).toBe(pane("b"));
    expect(neighbour(split.panes, of("c"), "h")?.id).toBe(pane("a"));
    expect(neighbour(split.panes, of("b"), "j")?.id).toBe(pane("c"));
    expect(neighbour(split.panes, of("a"), "l")?.id).toBe(pane("b"));
    expect(neighbour(split.panes, of("a"), "h")).toBeUndefined();
    expect(neighbour(split.panes, of("b"), "k")).toBeUndefined();
  });

  it("focuses the pane that way with h, j, k and l by showing its session, and says when there is none", () => {
    const { all } = rows();
    expect(paneKeys("h", all, "c")).toEqual({ show: "d" });
    expect(paneKeys("k", all, "c")).toEqual({ show: "b" });
    expect(paneKeys("h", all, "d")).toEqual({ say: "No pane that way" });
  });

  it("moves the session to a side of the whole layout with H, J, K and L, unless it is alone", () => {
    const { all, split } = rows();
    expect(paneKeys("H", all, "c")).toEqual({ move: "c", to: { row: split.id, side: "left" } });
    expect(paneKeys("J", all, "b")).toEqual({ move: "b", to: { row: split.id, side: "bottom" } });
    expect(paneKeys("L", all, "e")).toEqual({ say: "Only one session here, so there is nothing to move" });
  });

  it("moves the session into the pane that way as a tab with m and a direction", () => {
    const { all, pane } = rows();
    expect(paneKeys("mh", all, "c")).toEqual({ move: "c", to: { pane: pane("a"), zone: "centre" } });
    expect(paneKeys("mj", all, "c")).toEqual({ say: "No pane that way" });
  });

  it("splits the shown tab out right with v and below with s, only from a pane with more than one", () => {
    const { all, pane } = rows();
    expect(paneKeys("v", all, "d")).toEqual({ move: "d", to: { pane: pane("a"), zone: "right" } });
    expect(paneKeys("s", all, "a")).toEqual({ move: "a", to: { pane: pane("a"), zone: "bottom" } });
    expect(paneKeys("s", all, "b")).toEqual({
      say: "This pane has one session: add a tab first, or place one from the list",
    });
  });

  it("moves the session to a row of its own with x, evens the dividers with =, and ignores other keys", () => {
    const { all, split } = rows();
    expect(paneKeys("x", all, "b")).toEqual({ move: "b", to: "own" });
    expect(paneKeys("x", all, "e")).toEqual({ say: "It has a row of its own already" });
    expect(paneKeys("=", all, "b")).toEqual({ even: split.id });
    expect(paneKeys("q", all, "b")).toBeNull();
    expect(paneKeys("h", all, "z")).toEqual({ say: "This session has no panes to work with" });
  });

  it("places the sidebar's session beside, below or as a tab of the shown session's pane", () => {
    const { all, pane } = rows();
    expect(placeKey("v", "e", all, "c")).toEqual({ move: "e", to: { pane: pane("c"), zone: "right" } });
    expect(placeKey("s", "e", all, "c")).toEqual({ move: "e", to: { pane: pane("c"), zone: "bottom" } });
    expect(placeKey("t", "e", all, "c")).toEqual({ move: "e", to: { pane: pane("c"), zone: "centre" } });
  });

  it("says why it can't place: a row of several, no session shown, or the shown session itself", () => {
    const { all } = rows();
    expect(placeKey("v", null, all, "c")).toEqual({
      say: "This row has several sessions: step in with l and pick one",
    });
    expect(placeKey("v", "e", all, null)).toEqual({ say: "Show a session first, then place another beside it" });
    expect(placeKey("t", "c", all, "c")).toEqual({ say: "That is the session shown: pick another to place beside it" });
  });

  it("keeps a coordinator and the sessions it started in one row, which others leave but don't join", () => {
    const { all: made, pane } = rows();
    const led = (startedBy: string) => (s: SessionEntry) => ({
      ...s,
      ...(s.id === "a" && { coordinator: true }),
      ...("bc".includes(s.id) && { startedBy }),
    });
    const all = made.map((r) => ({
      ...{ ...r, sessions: r.sessions.map(led("a")) },
      panes: r.panes.map((p) => ({ ...p, tabs: p.tabs.map(led("a")) })),
    }));
    const stays = { say: "It stays with its coordinator" };
    expect(paneKeys("x", all, "b")).toEqual(stays);
    expect(placeKey("v", "b", all, "e")).toEqual(stays);
    expect(placeKey("v", "b", all, "a")).toEqual({ move: "b", to: { pane: pane("a"), zone: "right" } });
    const only = { say: "Only sessions a coordinator started go beside it" };
    expect(placeKey("t", "e", all, "a")).toEqual(only);
    expect(placeKey("t", "e", all, "b")).toEqual(only);
    expect(placeKey("v", "a", all, "e")).toEqual(only);
    expect(paneKeys("x", all, "d")).toEqual({ move: "d", to: "own" });
    // The coordinator leaves one it didn't start, and has nobody to leave among its own.
    expect(paneKeys("x", all, "a")).toEqual({ move: "a", to: "own" });
    const own = all.map((r) => ({ ...r, sessions: r.sessions.filter((s) => s.id !== "d") }));
    expect(paneKeys("x", own, "a")).toEqual({ say: "It has a row of its own already" });
  });

  it("keeps a session and those under it in one row, which others join too when it is no coordinator", () => {
    const { all: made, pane } = rows();
    const under = (s: SessionEntry) => ({ ...s, ...(s.id === "b" && { startedBy: "a" }) });
    const all = made.map((r) => ({
      ...{ ...r, sessions: r.sessions.map(under) },
      panes: r.panes.map((p) => ({ ...p, tabs: p.tabs.map(under) })),
    }));
    const stays = { say: "It stays with the session that started it" };
    expect(paneKeys("x", all, "b")).toEqual(stays);
    expect(placeKey("v", "b", all, "e")).toEqual(stays);
    expect(placeKey("t", "e", all, "a")).toEqual({ move: "e", to: { pane: pane("a"), zone: "centre" } });
  });

  it("handles Space w and place keys when the shown session is an earlier phase of a plan", () => {
    const { all, split, pane } = rows();
    const withEarlier = all.map((r) =>
      r.id !== split.id
        ? r
        : {
            ...r,
            sessions: r.sessions.map((s) => (s.id === "a" ? { ...s, earlierPhases: [entry("a0")] } : s)),
            panes: r.panes.map((p) => ({
              ...p,
              tabs: p.tabs.map((t) => (t.id === "a" ? { ...t, earlierPhases: [entry("a0")] } : t)),
              active: p.active.id === "a" ? { ...p.active, earlierPhases: [entry("a0")] } : p.active,
            })),
          },
    );
    expect(paneKeys("l", withEarlier, "a0")).toEqual({ show: "b" });
    expect(paneKeys("H", withEarlier, "a0")).toEqual({ move: "a", to: { row: split.id, side: "left" } });
    expect(paneKeys("ml", withEarlier, "a0")).toEqual({ move: "a", to: { pane: pane("b"), zone: "centre" } });
    expect(paneKeys("v", withEarlier, "a0")).toEqual({ move: "a", to: { pane: pane("a"), zone: "right" } });
    expect(paneKeys("x", withEarlier, "a0")).toEqual({ move: "a", to: "own" });
    expect(paneKeys("=", withEarlier, "a0")).toEqual({ even: split.id });
    expect(placeKey("v", "e", withEarlier, "a0")).toEqual({ move: "e", to: { pane: pane("a"), zone: "right" } });
    expect(placeKey("v", "a", withEarlier, "a0")).toEqual({
      say: "That is the session shown: pick another to place beside it",
    });
  });

  it("maximizes the pane with z where there are several, and what stands beside the chat with f anywhere", () => {
    const { all } = rows();
    expect(paneKeys("z", all, "c")).toEqual({ maximize: "pane" });
    expect(paneKeys("z", all, "e")).toEqual({ say: "This pane fills the window already" });
    expect(paneKeys("f", all, "e")).toEqual({ maximize: "beside" });
  });
});
