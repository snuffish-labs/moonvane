import { describe, expect, it } from "vitest";
import { parentsOf, topOf } from "../../src/shared/parents.js";

/** The plan's phases before the one each session runs. */
const runs = (before: Record<string, string[]>) => (session: string) => before[session] ?? [];

describe("the session another stands under", () => {
  it("is its coordinator, or else the one it was started from, and the top is the one over them all", () => {
    const sessions = [{ id: "1" }, { id: "2", startedBy: "1" }, { id: "3", childOf: "2" }, { id: "4" }];
    const parents = parentsOf(sessions, runs({}));
    expect([...parents]).toEqual([
      ["2", "1"],
      ["3", "2"],
    ]);
    expect(sessions.map((s) => topOf(s.id, parents))).toEqual(["1", "1", "1", "4"]);
  });

  it("is the plan's newest phase for what an earlier one started, and that phase keeps the one its plan began under", () => {
    const sessions = [{ id: "1" }, { id: "2", childOf: "1" }, { id: "3", childOf: "2" }, { id: "4" }];
    const parents = parentsOf(sessions, runs({ "4": ["2"] }));
    expect([parents.get("3"), parents.get("4")]).toEqual(["4", "1"]);
  });

  it("is never one that stands under it: a session started under a plan's first phase that runs the next is on its own", () => {
    const sessions = [{ id: "1" }, { id: "2", childOf: "1" }, { id: "3", childOf: "2" }];
    const parents = parentsOf(sessions, runs({ "3": ["1"] }));
    expect(sessions.slice(1).map((s) => topOf(s.id, parents))).toEqual(["3", "3"]);
  });
});
