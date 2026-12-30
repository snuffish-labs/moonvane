import { expect, it } from "vitest";
import type { RecordLine } from "../../../src/main/performance/record.js";
import { servePerformance } from "../../../src/main/performance/serve-performance.js";
import { HOUR, spanMs, timelineOf } from "../../../src/main/performance/timeline.js";
import type { Reading, Timeline } from "../../../src/shared/performance.js";

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-29T12:00:00Z");
const line = (at: number, cpu: number, more: Partial<RecordLine> = {}): RecordLine => ({
  ...{ at: new Date(at).toISOString(), build: "0.1.0 abc1234", seconds: 30, inFront: true },
  ...{ parts: { main: { cpu, mb: 100 } }, sessions: {}, processes: [], slow: { times: 0, longest: [] } },
  ...more,
});

it("has the most of each step, so a short burst shows in a week", () => {
  const lines = Array.from({ length: 7 * 24 * 120 }, (_, i) => line(NOW - i * 30_000, i === 5000 ? 1.8 : 0.01));
  const { from, step, steps, parts } = timelineOf(lines.reverse(), NOW, 7 * 24 * HOUR);
  expect(steps).toBeLessThanOrEqual(160);
  expect(from + step * steps).toBeGreaterThanOrEqual(NOW);
  const burst = Math.floor((NOW - 5000 * 30_000 - from) / step);
  expect(parts.main?.map((its) => its?.cpu)).toEqual(parts.main?.map((_, i) => (i === burst ? 1.8 : 0.01)));
});

it("leaves a gap where nothing was read, and begins with the first reading", () => {
  const lines = [line(NOW - 40 * MINUTE, 0.1), line(NOW - 39.5 * MINUTE, 0.2), line(NOW, 0.3)];
  const { from, step, steps, parts } = timelineOf(lines, NOW, 24 * HOUR);
  expect({ from, step, steps }).toEqual({ from: NOW - 40.5 * MINUTE, step: 30_000, steps: 81 });
  expect(parts.main?.flatMap((its, i) => (its ? [[i, its.cpu]] : []))).toEqual([
    [0, 0.1],
    [1, 0.2],
    [80, 0.3],
  ]);
  // Ten minutes at least: a lane that starts a moment ago would be one step wide.
  expect(timelineOf([line(NOW, 0.3)], NOW, HOUR)).toMatchObject({ from: NOW - 10 * MINUTE, steps: 20 });
});

it("has no gap between readings that are a little over 30 seconds apart, and one where the computer slept", () => {
  const apart = 31_700;
  const lines = Array.from({ length: 19 }, (_, i) => line(NOW - 20_000 - i * apart, 0.1, { seconds: 32 })).reverse();
  const filled = (all: RecordLine[]) => timelineOf(all, NOW, 10 * MINUTE).parts.main?.map((its) => its !== null);
  expect(filled(lines)).toEqual(new Array(20).fill(true));
  // Asleep for the time of four of them.
  expect(filled(lines.filter((_, i) => i < 8 || i > 11))?.filter((has) => !has)).toHaveLength(4);
});

it("adds up the processes of one name, and has the slow moments in order", () => {
  const moment = (at: number) => ({ at: new Date(at).toISOString(), where: "main", ms: 300, busyMs: 300, doing: null });
  const worker = { of: "34db4cb9", name: "node", cpu: 0.5, mb: 80 };
  const { processes, slow } = timelineOf(
    [
      line(NOW, 0, {
        processes: [worker, worker, { ...worker, of: "main" }],
        slow: { times: 2, longest: [moment(NOW - 5_000), moment(NOW - 20_000)] as RecordLine["slow"]["longest"] },
      }),
    ],
    NOW,
    HOUR,
  );
  expect(processes["34db4cb9"]?.node?.at(-1)).toEqual({ cpu: 1, mb: 160 });
  expect(processes.main?.node?.at(-1)).toEqual({ cpu: 0.5, mb: 80 });
  expect(slow.map(({ at }) => at)).toEqual([NOW - 20_000, NOW - 5_000]);
});

it("leaves out a slow moment from before the time it covers", () => {
  const moment = (at: number) => ({ at: new Date(at).toISOString(), where: "main", ms: 300, busyMs: 300, doing: null });
  const from = NOW - 10 * MINUTE;
  const slow = { times: 2, longest: [moment(from - 5_000), moment(from + 5_000)] as RecordLine["slow"]["longest"] };
  const all = timelineOf([line(from + 10_000, 0, { slow }), line(NOW, 0)], NOW, 10 * MINUTE);
  expect(all.slow.map(({ at }) => at)).toEqual([from + 5_000]);
});

it("takes today from midnight, and ten minutes just after it", () => {
  const morning = new Date(2026, 11, 29, 9).getTime();
  expect(spanMs("Today", morning)).toBe(9 * HOUR);
  expect(spanMs("Today", new Date(2026, 11, 29, 0, 1).getTime())).toBe(10 * MINUTE);
});

/** The window's end of what main serves. */
function served(readings: Reading[], since: () => Promise<RecordLine[]>, checkout: string | null = null) {
  const answers = new Map<string, (...args: unknown[]) => unknown>();
  const sent: Timeline[] = [];
  let asked = 0;
  const { recorded } = servePerformance({
    handle: (channel, answer) => void answers.set(channel, answer),
    changed: (hour) => sent.push(hour),
    read: async () => readings[Math.min(asked++, readings.length - 1)] as Reading,
    record: { since, takeOut: async (from, to) => `/profile/performance/readings-${from}-${to}.jsonl` },
    checkout: async () => checkout,
  });
  return { recorded, sent, ask: async (channel: string, ...args: unknown[]) => answers.get(channel)?.(...args) };
}

const reading = (seconds: number | null, cpu: number): Reading => ({
  ...{ at: NOW, seconds, sessions: [] },
  parts: [{ part: "main", cpu, memory: 1_000_000, processes: [] }],
});

it("keeps the last hour without reading its file again, and sends each new line", async () => {
  let reads = 0;
  const { recorded, sent, ask } = served([], async () => {
    reads++;
    return [line(Date.now() - 2 * MINUTE, 0.1)];
  });
  // Nobody has asked, so nothing is read or sent.
  recorded(line(Date.now() - MINUTE, 0.2));
  await ask("performance:hour");
  recorded(line(Date.now(), 0.4));
  const cpu = (hour: Timeline | undefined) => hour?.parts.main?.flatMap((its) => (its ? [its.cpu] : []));
  await expect.poll(() => cpu(sent.at(-1))).toEqual([0.1, 0.4]);
  expect(cpu((await ask("performance:hour")) as Timeline)).toEqual([0.1, 0.4]);
  expect({ reads, sent: sent.length }).toEqual({ reads: 1, sent: 1 });
});

it("reads the hour again after a read that failed", async () => {
  let fails = true;
  const { ask, recorded, sent } = served([], async () => {
    if (fails) throw new Error("disk full");
    return [line(Date.now() - MINUTE, 0.1)];
  });
  await expect(ask("performance:hour")).rejects.toThrow("disk full");
  fails = false;
  // The window asks once, so the next reading brings it what it missed.
  recorded(line(Date.now(), 0.2));
  await expect.poll(() => sent.at(-1)?.parts.main?.flatMap((its) => (its ? [its.cpu] : []))).toEqual([0.1, 0.2]);
  await expect(ask("performance:hour")).resolves.toMatchObject({ steps: 20 });
});

it("says what is used now over a second when it was last asked long ago", async () => {
  const lately = served([reading(2, 0.5)], async () => []);
  expect(await lately.ask("performance:now")).toMatchObject({ parts: { main: { cpu: 0.5, mb: 1 } } });
  for (const before of [null, 600]) {
    const { ask } = served([reading(before, 0.01), reading(1, 0.7)], async () => []);
    expect(await ask("performance:now")).toMatchObject({ parts: { main: { cpu: 0.7 } } });
  }
});

it("has no other spans than the view's", async () => {
  await expect(served([], async () => []).ask("performance:timeline", "7 years")).rejects.toThrow("No such span");
});

it("hands out the readings only where there is a checkout to use them in", async () => {
  await expect(served([], async () => []).ask("performance:improve", 1, 2)).rejects.toThrow(
    "None of the folders you have worked in is a checkout of snuffish-labs/moonvane.",
  );
  const { ask } = served([], async () => [], "/Users/me/moonvane");
  expect(await ask("performance:improve", 1, 2)).toEqual({
    checkout: "/Users/me/moonvane",
    readings: "/profile/performance/readings-1-2.jsonl",
    folder: "/profile/performance",
  });
  await expect(ask("performance:improve", "yesterday", 2)).rejects.toThrow("between two times");
});
