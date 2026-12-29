import { expect, it } from "vitest";
import { performanceDay } from "../../../src/renderer/example/performance-data.js";
import { rowsOf, slowBeside, slowWords } from "../../../src/renderer/performance/rows.js";
import type { SlowMoment } from "../../../src/shared/performance.js";

const NOW = Date.parse("2026-12-29T14:31:00Z");
const { day, usedNow } = performanceDay(NOW);
const runs = [
  { id: "1", link: "docs", name: "Docs screenshots" },
  { id: "2", link: "cart", name: "Cart total rounding" },
];
const moment = (more: Partial<SlowMoment>): SlowMoment => ({
  ...{ at: NOW, where: "main", ms: 400, busyMs: 400, doing: null },
  ...more,
});

it("has the sessions by how much they used, and those that closed since in one row without a name", () => {
  const { sessions, parts } = rowsOf(day, usedNow, null, runs);
  expect(sessions.map(({ name, session }) => [name, session])).toEqual([
    ["Cart total rounding", "2"],
    ["Docs screenshots", "1"],
    ["2 sessions closed since", null],
  ]);
  expect(parts.map(({ name }) => name)).toEqual(["Window", "Main", "Session host", "Graphics"]);
});

it("reads the numbers at the line, or now", () => {
  const cart = (at: number | null) => rowsOf(day, usedNow, at, runs).sessions[0];
  expect(cart(null)?.used?.cpu).toBeCloseTo(1.87, 0);
  expect(cart(null)?.processes.map(({ name, used }) => [name, used?.mb])).toEqual([
    ["vitest", 1490],
    ["Claude Code", 412],
  ]);
  // Before its tests ran.
  const quiet = cart(day.from + day.step);
  expect(quiet?.used?.cpu).toBeCloseTo(0.22, 1);
  expect(quiet?.processes.find(({ name }) => name === "vitest")?.used).toBeNull();
});

it("says what stood still and what is known of why", () => {
  expect(slowWords(moment({ doing: "history:search" }))).toEqual({
    what: "MoonVane stood still for 400 ms",
    why: "while it answered history:search",
  });
  expect(slowWords(moment({ busyMs: 20 })).why).toBe("it mostly waited for something else");
  expect(slowWords(moment({ where: "window", doing: "view pulls, after a key or a press, layout 90 ms" }))).toEqual({
    what: "The window stood still for 400 ms",
    why: "while it showed Pull requests, after a key or a press",
  });
  expect(slowWords(moment({ where: "window", doing: null })).why).toBe("");
  expect(slowWords(moment({ where: "window", busyMs: 0, doing: "view performance, style and layout 0 ms" })).why).toBe(
    "while it showed Performance; it mostly waited for something else",
  );
});

it("steps from now to the last slow moment, and no further than the ends", () => {
  const slow = [1, 5, 9].map((at) => moment({ at }));
  expect(slowBeside(slow, null, -1)?.at).toBe(9);
  expect(slowBeside(slow, 5, -1)?.at).toBe(1);
  expect(slowBeside(slow, 5, 1)?.at).toBe(9);
  expect(slowBeside(slow, 1, -1)).toBeUndefined();
  expect(slowBeside(slow, null, 1)).toBeUndefined();
});
