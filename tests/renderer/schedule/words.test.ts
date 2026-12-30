import { describe, expect, it } from "vitest";
import { saysNext, saysWhen } from "../../../src/renderer/schedule/words.js";

// A Tuesday.
const NOW = new Date(2026, 11, 29, 15).getTime();
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe("when a scheduled session runs, in words", () => {
  it.each([
    [{ days: [0, 1, 2, 3, 4, 5, 6], time: "07:30" }, /^every day at 0?7[:.]30/],
    [{ days: [1, 2, 3, 4, 5], time: "08:00" }, /^weekdays at 0?8[:.]00/],
    [{ days: [5], time: "08:00" }, /^every Friday at 0?8[:.]00/],
    [{ at: at(29, 18) }, /^once, today at 0?6|^once, today at 18/],
    [{ at: at(30, 8) }, /^once, tomorrow at 0?8[:.]00/],
  ])("says %j", (when, words) => {
    expect(saysWhen(when, NOW)).toMatch(words);
  });

  it.each([
    [at(30, 7, 30), /^Tomorrow 0?7[:.]30/],
    [at(34, 7, 30), /^Sunday 0?7[:.]30/],
    // The same weekday a week on would read as today's.
    [at(36, 7, 30), /^5 January 0?7[:.]30/],
  ])("says the next one's day", (next, words) => {
    expect(saysNext(next, NOW)).toMatch(words);
  });
});
