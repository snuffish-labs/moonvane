import { EMPTY_USAGE, type RateLimit, type UsageInfo } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import { limitReached, meterStatus, planReading, resetsIn, tokenCount } from "../../../src/renderer/usage/usage.js";

const NOW = 1_800_000_000_000;
const at = (hours: number) => NOW / 1000 + hours * 3600;
const reading = (window: string, utilization: number | null, resetsAt: number | null): RateLimit => ({
  window,
  utilization,
  resetsAt,
  status: "allowed",
});
const using = (...rateLimits: RateLimit[]): UsageInfo => ({ ...EMPTY_USAGE, rateLimits });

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

describe("resetsIn", () => {
  it("says days and hours, hours and minutes, or minutes", () => {
    expect(resetsIn(at(76), NOW)).toBe("in 3d 4h");
    expect(resetsIn(at(2 + 10 / 60), NOW)).toBe("in 2h 10m");
    expect(resetsIn(at(12 / 60), NOW)).toBe("in 12m");
    expect(resetsIn(at(-1), NOW)).toBe("in 1m");
  });
});

describe("tokenCount", () => {
  it("counts every kind of token, shortened", () => {
    const tokens = { input: 200, output: 300, cacheRead: 11_000, cacheWrite: 800 };
    expect(tokenCount({ ...EMPTY_USAGE, tokens })).toBe("12.3k");
    expect(tokenCount(EMPTY_USAGE)).toBe("0");
    expect(tokenCount({ ...EMPTY_USAGE, tokens: { ...tokens, cacheRead: 2_500_000 } })).toBe("2.5M");
  });
});

describe("limitReached", () => {
  const refused = (window: string, resetsAt: number | null): RateLimit => ({
    ...reading(window, 100, resetsAt),
    status: "rejected",
  });

  it("names the refused window that resets last, since sessions pause until then", () => {
    const a = using(refused("five_hour", at(2)), reading("seven_day", 60, at(50)));
    const b = using(refused("seven_day_opus", at(30)));
    expect(limitReached([a, b], NOW)).toEqual({ name: "weekly Opus limit", resetsAt: at(30) });
    expect(limitReached([a], NOW)).toEqual({ name: "5-hour limit", resetsAt: at(2) });
  });

  it("is nothing while the plan allows, or once the refused window has reset", () => {
    expect(limitReached([using(reading("five_hour", 99, at(1)))], NOW)).toBeNull();
    expect(limitReached([using(refused("five_hour", at(-0.1)))], NOW)).toBeNull();
    expect(limitReached([using(refused("overage", null))], NOW)).toEqual({ name: "usage limit", resetsAt: null });
  });
});

describe("meterStatus", () => {
  it("warns once use reaches the user's level, and otherwise reads as the plan says", () => {
    expect(meterStatus(reading("five_hour", 80, at(1)), 80)).toBe("allowed_warning");
    expect(meterStatus(reading("five_hour", 79, at(1)), 80)).toBe("allowed");
    expect(meterStatus(reading("five_hour", 95, at(1)), null)).toBe("allowed");
    expect(meterStatus({ ...reading("five_hour", 30, at(1)), status: "allowed_warning" }, 90)).toBe("allowed_warning");
    expect(meterStatus({ ...reading("five_hour", 100, at(1)), status: "rejected" }, 50)).toBe("rejected");
    expect(meterStatus(null, 50)).toBeUndefined();
  });
});
