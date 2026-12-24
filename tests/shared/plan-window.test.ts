import type { RateLimit } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import { planReading } from "../../src/shared/plan-window.js";

const NOW = 1_800_000_000_000;
const at = (hours: number) => NOW / 1000 + hours * 3600;
const reading = (window: string, utilization: number | null, resetsAt: number | null): RateLimit => ({
  ...{ window, utilization, resetsAt },
  status: "allowed",
});
const using = (...rateLimits: RateLimit[]) => ({ rateLimits });

describe("planReading", () => {
  it("takes the latest window across sessions, and the highest use within one", () => {
    const a = using(reading("five_hour", 80, at(-1)), reading("seven_day", 30, at(48)));
    const b = using(reading("five_hour", 12, at(4)));
    const c = using(reading("five_hour", 20, at(4)));
    expect(planReading([a, b, c], "five_hour", NOW)).toEqual(reading("five_hour", 20, at(4)));
    expect(planReading([a, b, c], "seven_day", NOW)?.utilization).toBe(30);
  });

  it("has no reading before any session reports one, or once its window has reset", () => {
    expect(planReading([using()], "five_hour", NOW)).toBeNull();
    expect(planReading([using(reading("five_hour", 90, at(-0.5)))], "five_hour", NOW)).toBeNull();
    expect(planReading([using(reading("five_hour", 90, null))], "five_hour", NOW)?.utilization).toBe(90);
  });
});
