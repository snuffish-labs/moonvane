import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { lineOf, PerformanceRecord, type RecordLine } from "../../../src/main/performance/record.js";
import { Recorder } from "../../../src/main/performance/recorder.js";
import { MainWatch, slowMomentOf } from "../../../src/main/performance/slow-moments.js";
import { summary } from "../../../src/main/performance/summary.js";
import type { ProcessUse, Reading, SlowMoment } from "../../../src/shared/performance.js";

const folder = () => join(mkdtempSync(join(tmpdir(), "moonvane-record-")), "performance");
const at = (text: string) => Date.parse(text);
const process_ = (name: string, cpu: number, mb: number): ProcessUse => ({
  ...{ pid: 1, parent: null, name, cpu, memory: mb * 1_000_000 },
});
const use = (...processes: ProcessUse[]) => ({
  cpu: processes.reduce((sum, { cpu }) => sum + (cpu ?? 0), 0),
  memory: processes.reduce((sum, { memory }) => sum + memory, 0),
  processes,
});
const reading = (now: string): Reading & { seconds: number } => ({
  at: at(now),
  seconds: 30,
  parts: [{ part: "main", ...use(process_("Main process", 0.01, 180)) }],
  sessions: [
    { session: "34db4cb9", ...use(process_("Claude Code", 0.02, 90), process_("node secret-app.js", 1.5, 400)) },
  ],
});
const moment = (ms: number): SlowMoment => ({
  ...{ at: at("2026-12-29T10:00:00Z"), where: "main", ms, busyMs: ms, doing: "pulls:diff" },
});
const line = (now: string, moments: SlowMoment[] = []): RecordLine =>
  lineOf(reading(now), moments, { build: "0.1.0 abc1234", inFront: true });

it("keeps each part and session, the processes that use something, and the longest moments", () => {
  const kept = line("2026-12-29T10:00:00Z", [300, 900, 400, 500, 600, 700].map(moment));
  expect(kept).toMatchObject({
    ...{ at: "2026-12-29T10:00:00.000Z", build: "0.1.0 abc1234", seconds: 30, inFront: true },
    parts: { main: { cpu: 0.01, mb: 180 } },
    sessions: { "34db4cb9": { cpu: 1.52, mb: 490 } },
    processes: [
      { of: "34db4cb9", name: "node secret-app.js", cpu: 1.5, mb: 400 },
      { of: "main", mb: 180 },
    ],
  });
  expect(kept.slow.times).toBe(6);
  expect(kept.slow.longest.map(({ ms }) => ms)).toEqual([900, 700, 600, 500, 400]);
});

it("gives back the lines of the time asked for, over midnight and past a line that was cut short", async () => {
  const dir = folder();
  const record = new PerformanceRecord(dir);
  for (const now of ["2026-12-28T09:00:00Z", "2026-12-28T20:00:00Z", "2026-12-29T09:00:00Z"])
    await record.add(line(now));
  const today = join(dir, "2026-12-29.jsonl");
  writeFileSync(today, `${readFileSync(today, "utf8")}{"at":"2026-12-29T09:0`);
  // The next launch goes on in the same file.
  await new PerformanceRecord(dir).add(line("2026-12-29T09:30:00Z"));
  const lines = await record.since(24 * 3_600_000, at("2026-12-29T10:00:00Z"));
  expect(lines.map((its) => its.at.slice(0, 16))).toEqual(["2026-12-28T20:00", "2026-12-29T09:00", "2026-12-29T09:30"]);
});

it("drops days past the week, and the oldest while they take too much", async () => {
  const dir = folder();
  await new PerformanceRecord(dir).add(line("2026-12-20T12:00:00Z"));
  for (const day of ["2026-12-24", "2026-12-26", "2026-12-28"])
    writeFileSync(join(dir, `${day}.jsonl`), "x".repeat(12_000_000));
  await new PerformanceRecord(dir).add(line("2026-12-29T12:00:00Z"));
  expect(readdirSync(dir).sort()).toEqual(["2026-12-26.jsonl", "2026-12-28.jsonl", "2026-12-29.jsonl"]);
});

it("stays small enough for a week in a busy app", async () => {
  const many = Array.from({ length: 60 }, (_, i) => process_(`node a-program-with-a-name-${i}.js`, 1, 300));
  const busy = {
    ...reading("2026-12-29T12:00:00Z"),
    sessions: Array.from({ length: 30 }, (_, i) => ({ session: `34db4c${i + 10}`, ...use(...many) })),
  };
  const dir = folder();
  await new PerformanceRecord(dir).add(
    lineOf(busy, Array(50).fill(moment(400)), { build: "0.1.0 abc1234", inFront: true }),
  );
  const [file = ""] = readdirSync(dir);
  // A day has 2880 readings.
  expect(statSync(join(dir, file)).size * 2880).toBeLessThan(15_000_000);
});

it("has main's standing still in the record, with what it did", async () => {
  const dir = folder();
  const record = new PerformanceRecord(dir);
  const recorder = new Recorder(
    {
      read: async () => reading(new Date().toISOString()),
      record,
      build: async () => "b",
      inFront: () => false,
      recorded: () => undefined,
      failed: vi.fn(),
    },
    400,
  );
  const watch = new MainWatch({ onSlow: (its) => recorder.slow(its), inFront: () => true });
  watch.start();
  await new Promise((resolve) => setTimeout(resolve, 150));
  watch.during("pulls:diff", () => {
    for (const until = Date.now() + 700; Date.now() < until; );
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  recorder.start();
  const lines = () => record.since(60_000, Date.now());
  const moments = async () => (await lines()).flatMap(({ slow }) => slow.longest);
  await vi.waitFor(async () => expect(await moments()).toHaveLength(1), { timeout: 5_000 });
  expect((await lines())[0]?.inFront).toBe(false);
  const [its] = await moments();
  expect(its).toMatchObject({ where: "main", doing: "pulls:diff" });
  expect(its?.ms).toBeGreaterThan(550);
  expect(its?.ms).toBeLessThan(1_100);
}, 15_000);

it("takes neither a nap in the background nor the computer's sleep for a slow moment", async () => {
  const onSlow = vi.fn();
  let front = false;
  const watch = new MainWatch({ onSlow, inFront: () => front });
  watch.start();
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Main stands still without working. */
  const rest = () => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  rest();
  await wait(150);
  front = true;
  watch.sleeps(true);
  rest();
  await wait(150);
  watch.sleeps(false);
  await wait(150);
  expect(onSlow).not.toHaveBeenCalled();
  rest();
  await wait(150);
  expect(onSlow).toHaveBeenCalledOnce();
});

it("passes a line on once it can be read", async () => {
  const dir = folder();
  const record = new PerformanceRecord(dir);
  const found: Promise<number>[] = [];
  const recorded = () => found.push(record.since(60_000, Date.now()).then((lines) => lines.length));
  const read = async () => reading(new Date().toISOString());
  new Recorder(
    { read, record, build: async () => "b", inFront: () => false, recorded, failed: () => undefined },
    1e6,
  ).start();
  await vi.waitFor(() => expect(found).toHaveLength(1));
  expect(await found[0]).toBe(1);
});

it("passes a line on that it can't write, so the window doesn't show the one before as now", async () => {
  const recorded = vi.fn();
  const record = new PerformanceRecord(folder());
  record.add = async () => {
    throw new Error("disk full");
  };
  const read = async () => reading(new Date().toISOString());
  new Recorder(
    { read, record, build: async () => "b", inFront: () => false, recorded, failed: () => undefined },
    20,
  ).start();
  await vi.waitFor(() => expect(recorded.mock.calls.length).toBeGreaterThan(1));
});

it("tells why it can't record once, until that changes", async () => {
  const failed = vi.fn();
  const read = vi.fn(async (): Promise<Reading> => {
    throw new Error("no table");
  });
  new Recorder(
    {
      read,
      record: new PerformanceRecord(folder()),
      build: async () => "b",
      inFront: () => false,
      recorded: () => undefined,
      failed,
    },
    20,
  ).start();
  await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(3));
  expect(failed).toHaveBeenCalledTimes(1);
});

it("takes only what can be a slow moment from the window", () => {
  expect(slowMomentOf(400.4, 380, "x".repeat(300))).toMatchObject({ where: "window", ms: 400, doing: "x".repeat(200) });
  for (const wrong of [
    ["400", 1, null],
    [Number.NaN, 1, null],
    [-1, 1, null],
    [400, 1, {}],
  ] as const)
    expect(slowMomentOf(...(wrong as unknown as [unknown, unknown, unknown]))).toBeNull();
});

it("sums a day up for a public report without a name in it", () => {
  const text = summary([line("2026-12-29T09:00:00Z", [moment(300)]), line("2026-12-29T10:00:00Z", [moment(900)])]).join(
    "\n",
  );
  expect(text).toContain("main: 1 % of a core, 180 MB");
  expect(text).toContain("1 sessions: 152 % of a core, 490 MB");
  expect(text).toContain("stood still 2 times: main 900 ms at most");
  expect(text).not.toMatch(/secret|34db4cb9|pulls:diff/);
  expect(summary([])).toEqual(["  no readings yet"]);
});

it("takes the readings of a time out to a file of their own, and keeps the last three such", async () => {
  const dir = folder();
  const record = new PerformanceRecord(dir);
  for (const minute of ["01", "02", "03", "04"]) await record.add(line(`2026-12-29T10:${minute}:00Z`));
  const [from, to] = [at("2026-12-29T10:02:00Z"), at("2026-12-29T10:03:00Z")];
  const files: string[] = [];
  for (let second = 0; second < 4; second++)
    files.push(await record.takeOut(from, to, at("2026-12-29T10:05:00Z") + second * 1000));
  const lines = readFileSync(files[3] ?? "", "utf8")
    .trim()
    .split("\n");
  expect(lines.map((one) => JSON.parse(one).at)).toEqual(["2026-12-29T10:02:00.000Z", "2026-12-29T10:03:00.000Z"]);
  expect(readdirSync(dir).filter((file) => file.startsWith("readings-"))).toHaveLength(3);
  // They are no days of the record.
  expect(await record.since(3_600_000, at("2026-12-29T10:05:00Z"))).toHaveLength(4);
  await expect(record.takeOut(from - 3_600_000, from - 1_800_000, to)).rejects.toThrow("no readings of that time");
});
