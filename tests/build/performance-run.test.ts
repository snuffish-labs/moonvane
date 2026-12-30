import { expect, it } from "vitest";
import { table } from "../../scripts/performance-run.ts";
import type { RecordLine } from "../../src/main/performance/record.js";

const line = (main: number, sessions: number[], times = 0): RecordLine => ({
  ...{ at: "2026-12-29T10:00:00.000Z", build: "0.1.0 abc1234", seconds: 30, inFront: true, processes: [] },
  parts: { main: { cpu: main, mb: 50 }, ...(times > 0 && { graphics: { cpu: 0.1, mb: 15 } }) },
  sessions: Object.fromEntries(sessions.map((cpu, i) => [`s${i}`, { cpu, mb: 20 }])),
  slow: { times, longest: [] },
});

it("has the mean of each part, and of the sessions together, idle beside answering", () => {
  const rows = table([line(0.01, [0, 0])], [line(0.02, [0.5, 0.1], 1), line(0.04, [0.3, 0.1], 2)]).split("\n");
  expect(rows.map((row) => row.trim().split(/ {2,}/))).toEqual([
    ["CPU, idle", "Memory, idle", "CPU, answering", "Memory, answering"],
    ["main", "1.0 %", "50 MB", "3.0 %", "50 MB"],
    // It wasn't there while they were idle.
    ["graphics", "0.0 %", "0 MB", "10.0 %", "15 MB"],
    ["all sessions", "0.0 %", "40 MB", "50.0 %", "40 MB"],
    ["Slow moments while they answered: 3"],
  ]);
});
