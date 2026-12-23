import type { PlanDraft } from "@moonvane/core/plan";
import { describe, expect, it } from "vitest";
import {
  addPhase,
  blankPlan,
  counted,
  enter,
  missing,
  movePhase,
  removePhase,
  removeStep,
  write,
  written,
} from "../../../src/renderer/new-plan/plan-draft.js";

const plan = (...phases: [name: string, ...steps: string[]][]): PlanDraft => ({
  ...{ name: "Checkout", goal: null },
  phases: phases.map(([name, ...steps]) => ({ name, steps })),
});
const steps = (draft: PlanDraft) => draft.phases.map((p) => p.steps);
const names = (draft: PlanDraft) => draft.phases.map((p) => p.name);

describe("a plan in the editor", () => {
  it("writes on any line, adds a step written past the last one, and keeps a line one line", () => {
    const named = write(blankPlan(), { phase: null, step: null }, "Checkout");
    const phase = write(named, { phase: 0, step: null }, "Map\r\n  the cart");
    const first = write(phase, { phase: 0, step: 0 }, "List");
    expect(first).toEqual(plan(["Map the cart", "List"]));
    expect(write(first, { phase: 0, step: 0 }, "Write")).toEqual(plan(["Map the cart", "Write"]));
  });

  it("goes on from a line with ↵: a new step between two, the row after the last, an empty one that is there", () => {
    const draft = plan(["Map", "List", "Write"]);
    expect(enter(draft, { phase: 0, step: 0 })).toEqual({
      draft: plan(["Map", "List", "", "Write"]),
      at: { phase: 0, step: 1 },
    });
    expect(enter(draft, { phase: 0, step: null }).at).toEqual({ phase: 0, step: 0 });
    expect(steps(enter(draft, { phase: 0, step: null }).draft)).toEqual([["", "List", "Write"]]);
    expect(enter(draft, { phase: 0, step: 1 })).toEqual({ draft, at: { phase: 0, step: 2 } });
    // The row after the last step is no step yet, so it has none to go on from.
    expect(enter(draft, { phase: 0, step: 2 })).toEqual({ draft, at: { phase: 0, step: 2 } });
    const gap = plan(["Map", "List", "", "Write"]);
    expect(enter(gap, { phase: 0, step: 0 })).toEqual({ draft: gap, at: { phase: 0, step: 1 } });
    expect(enter(draft, { phase: null, step: null })).toEqual({ draft, at: { phase: 0, step: null } });
  });

  it("takes an empty step out and goes to the line before it", () => {
    expect(removeStep(plan(["Map", "List", ""]), 0, 1)).toEqual({
      draft: plan(["Map", "List"]),
      at: { phase: 0, step: 0 },
    });
    expect(removeStep(plan(["Map", ""]), 0, 0)).toEqual({ draft: plan(["Map"]), at: { phase: 0, step: null } });
  });

  it("adds a phase at the end, moves one with the caret in it, and stops at either end", () => {
    const draft = plan(["Map"], ["Pay", "Retry"]);
    expect(addPhase(draft)).toEqual({ draft: plan(["Map"], ["Pay", "Retry"], [""]), at: { phase: 2, step: null } });
    expect(movePhase(draft, 1, -1, 0)).toEqual({ draft: plan(["Pay", "Retry"], ["Map"]), at: { phase: 0, step: 0 } });
    expect(movePhase(draft, 0, -1, null)).toBeNull();
    expect(movePhase(draft, 1, 1, null)).toBeNull();
  });

  it("removes a phase and goes to the one that takes its place, else the last", () => {
    const draft = plan(["Map"], ["Pay"], ["Ship"]);
    expect(names(removePhase(draft, 1).draft)).toEqual(["Map", "Ship"]);
    expect(removePhase(draft, 1).at).toEqual({ phase: 1, step: null });
    expect(removePhase(draft, 2).at).toEqual({ phase: 1, step: null });
  });

  it("says what a plan lacks, and whether there is anything in it to lose", () => {
    expect(missing(blankPlan())).toBe("Name the plan and one phase to start.");
    expect(missing({ ...plan(["Map"]), name: " " })).toBe("Name the plan and one phase to start.");
    expect(missing(plan(["Map"], ["", "Retry"]))).toBe("Name phase 2 to start, or remove it.");
    expect(missing(plan(["Map"], [""]))).toBeNull();
    expect(written(blankPlan())).toBe(false);
    expect(written(write(blankPlan(), { phase: 0, step: 0 }, "List"))).toBe(true);
  });

  it("counts phases and written steps", () => {
    expect(counted(blankPlan())).toBe("1 phase");
    expect(counted(plan(["Map", "List", ""], ["Pay"]))).toBe("2 phases · 1 step");
  });
});
