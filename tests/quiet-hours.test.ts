import { describe, expect, it } from "vitest";
import { inQuietHours } from "../src/quiet-hours.js";

const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m);

describe("quiet hours", () => {
  it("cover the night across midnight, from the start up to the end", () => {
    expect(inQuietHours("22:00-08:00", at(21, 59))).toBe(false);
    expect(inQuietHours("22:00-08:00", at(22))).toBe(true);
    expect(inQuietHours("22:00-08:00", at(3, 30))).toBe(true);
    expect(inQuietHours("22:00-08:00", at(7, 59))).toBe(true);
    expect(inQuietHours("22:00-08:00", at(8))).toBe(false);
  });

  it("are never on when off", () => {
    expect(inQuietHours("off", at(3))).toBe(false);
  });
});
