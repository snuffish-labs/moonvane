// What a server takes as its limits, and when the plan counts as used up.
import { expect, it } from "vitest";
import { alertsIn, limitsIn, planFullUntil } from "../../src/runtime/server-limits.js";

it("takes some of the limits, and none at all when one of them can't be one", () => {
  expect(limitsIn({ atOnce: 2 })).toEqual({ atOnce: 2 });
  expect(limitsIn({ atOnce: null, hours: null, plan: 100 })).toEqual({ atOnce: null, hours: null, plan: 100 });
  for (const one of [{ atOnce: 0 }, { atOnce: 1.5 }, { hours: "8" }, { plan: 101 }, { plan: null }])
    expect(limitsIn({ hours: 2, ...one })).toBeNull();
  expect(limitsIn("3")).toBeNull();
});

it("counts the plan as used up from its share on, until its 5 hours are over", () => {
  const reading = { window: "five_hour", utilization: 80, resetsAt: 2, status: "allowed" } as const;
  expect(planFullUntil([reading], 80, 1000)).toBe(2000);
  expect(planFullUntil([reading], 81, 1000)).toBeNull();
  expect(planFullUntil([reading], 80, 2000)).toBeNull();
  // Refused, it is used up whatever it says, or doesn't.
  expect(planFullUntil([{ ...reading, utilization: null, status: "rejected" }], 100, 1000)).toBe(2000);
  // Nothing would say when it is over.
  expect(planFullUntil([{ ...reading, resetsAt: null }], 80, 1000)).toBeNull();
  expect(planFullUntil([{ ...reading, window: "seven_day" }], 80, 1000)).toBeNull();
});

it("takes phone alert switches, and none at all when one isn't a boolean", () => {
  expect(alertsIn({})).toEqual({});
  expect(alertsIn({ sessions: false })).toEqual({ sessions: false });
  expect(alertsIn({ sessions: true, server: false })).toEqual({ sessions: true, server: false });
  for (const bad of ["on", null, { sessions: "off" }, { server: 1 }, { sessions: true, server: null }])
    expect(alertsIn(bad)).toBeNull();
});
