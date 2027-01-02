import { expect, it } from "vitest";
import { costs, type Limits, waitsFor } from "../../src/shared/limits.js";

const at = (cwd: string, more: object = {}) => ({ cwd, state: "running", ...more });
const co = { id: "co", link: "c0", coordinator: {}, ...at("/work/shop-web") };
const a = { id: "a", startedBy: "co", ...at("/trees/a") };
const waits = (id: string) => ({ id, startedBy: "co", ...at("/work/shop-web", { state: "queued" }) });

it.each([
  ["a coordinator, itself", "co", "co"],
  ["a session, the coordinator that started it", "a", "co"],
  ["one that goes on in that session's worktree, the same", "next", "co"],
  ["one of yours, none", "yours", undefined],
  // A queued one has its coordinator's folder for now, which is yours too.
  ["one of yours in the repository's own folder, none", "home", undefined],
])("counts the dollars of %s", (_, id, by) => {
  const next = { id: "next", ...at("/trees/a", { handoff: { at: 2 } }) };
  const list = [
    co,
    a,
    waits("q"),
    next,
    { id: "yours", ...at("/work/shop-api") },
    { id: "home", ...at("/work/shop-web") },
  ];
  expect(costs(list, id)?.id).toBe(by);
});

it("has one order for what a queued session waits for: a place, the day's dollars, the window", () => {
  const window = { used: 80, resetsAt: 1 };
  const limits: Limits = {
    ...{ sessions: 2, turns: 40, dollars: 30, spentUp: { c0: 30 }, share: 80, raisedAt: null, window },
  };
  const list = [co, a, waits("q"), waits("r")];
  const kinds = (id: string, held: Limits) => waitsFor(list, "co", id, held).map((w) => w.for);
  expect(kinds("r", limits)).toEqual(["place", "day", "window"]);
  expect(kinds("q", limits)).toEqual(["day", "window"]);
  expect(kinds("q", { ...limits, spentUp: { other: 99 } })).toEqual(["window"]);
  expect(kinds("q", { ...limits, spentUp: {}, raisedAt: 1 })).toEqual([]);

  const agyList = [{ ...co, provider: "antigravity" as const }, a, waits("q")];
  expect(waitsFor(agyList, "co", "q", { ...limits, spentUp: {} })).toEqual([]);
});
