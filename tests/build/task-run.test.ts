import { expect, it } from "vitest";
import { type Timed, table } from "../../scripts/task-run.ts";

const run = (start: number, show: number): Timed[] => [
  { task: "Start a session", actions: 2, writes: true, ms: start },
  { task: "Show another session", actions: 1, writes: false, ms: show },
];

it("has each task's presses and clicks, and the middle, fastest and slowest of its times", () => {
  const rows = table([run(480, 40), run(430, 95), run(455, 35)]).split("\n");
  expect(rows.map((row) => row.trim().split(/ {2,}/))).toEqual([
    ["Presses and clicks", "Middle", "Fastest", "Slowest"],
    ["Start a session", "2 and what you write", "455 ms", "430 ms", "480 ms"],
    ["Show another session", "1", "40 ms", "35 ms", "95 ms"],
  ]);
});
