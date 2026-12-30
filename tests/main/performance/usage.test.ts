import { expect, it } from "vitest";
import { type Owner, type SystemProcess, Usage } from "../../../src/main/performance/usage.js";
import type { Reading } from "../../../src/shared/performance.js";

type Reads = Omit<Reading, "at">;
const MAIN = 10;
const HOST = 20;
const CLAUDE = 30;
const owners = new Map<number, Owner>([
  [HOST, { part: "sessions" }],
  [CLAUDE, { session: "a" }],
]);

const made = (pid: number, ppid: number, cpuSeconds: number, start = `${pid}`, endedSeconds = 0): SystemProcess => ({
  ...{ pid, ppid, cpuSeconds, endedSeconds, start, file: `p${pid}` },
});

/** Reads one table after another, two seconds apart. */
function readings(...tables: SystemProcess[][]): Reads[] {
  const usage = new Usage(MAIN);
  return tables.map((table, i) => {
    const placed = usage.place(table, owners);
    const looked = new Map(table.map(({ pid, file }) => [pid, { name: file, memory: pid * 100 }]));
    return usage.read(i * 2, placed, looked, []);
  });
}
const cpuOf = (reading: Reads | undefined, session: string) =>
  reading?.sessions.find((its) => its.session === session)?.cpu;
const partOf = (reading: Reads | undefined, part: string) => reading?.parts.find((its) => its.part === part);
const base = [made(1, 0, 900), made(MAIN, 1, 5), made(HOST, MAIN, 3), made(CLAUDE, HOST, 2), made(99, 1, 50)];

it("gives a session what its Claude Code started, and leaves out what isn't MoonVane's", () => {
  const [first, second] = readings(
    [...base, made(40, CLAUDE, 1), made(41, 40, 1)],
    [...base, made(40, CLAUDE, 1), made(41, 40, 2)],
  );
  expect(first?.sessions).toMatchObject([{ session: "a", cpu: null, memory: 3000 + 4000 + 4100 }]);
  expect(second?.sessions[0]?.processes).toEqual([
    { pid: CLAUDE, parent: null, name: "p30", cpu: 0, memory: 3000 },
    { pid: 40, parent: CLAUDE, name: "p40", cpu: 0, memory: 4000 },
    { pid: 41, parent: 40, name: "p41", cpu: 0.5, memory: 4100 },
  ]);
  expect(second?.parts.flatMap(({ processes }) => processes.map(({ pid }) => pid))).toEqual([MAIN, HOST]);
});

it("keeps the commands main starts apart from main", () => {
  const [, second] = readings(base, [...base, made(50, MAIN, 1)]);
  expect(partOf(second, "main")).toMatchObject({ cpu: 0, processes: [{ pid: MAIN }] });
  expect(partOf(second, "other")).toMatchObject({ cpu: 0.5, processes: [{ pid: 50, parent: null }] });
});

it("gives what main's ended commands used to them, not to main", () => {
  const [, second] = readings(
    [...base, made(50, MAIN, 1)],
    base.map((p) => (p.pid === MAIN ? made(MAIN, 1, 5.5, undefined, 4) : p)),
  );
  expect(partOf(second, "main")).toMatchObject({ cpu: 0.25, processes: [{ pid: MAIN }] });
  // One of them had used a second already when last seen.
  expect(partOf(second, "other")).toMatchObject({ cpu: 1.5, processes: [{ name: "Ended commands", memory: 0 }] });
});

it("gives what a session's ended commands used to that session, not to the session host", () => {
  const usage = new Usage(MAIN);
  const read = (at: number, table: SystemProcess[], endedIn: string[]) =>
    usage.read(at, usage.place(table, owners), new Map(), endedIn);
  read(0, base, []);
  const four = base.map((p) => (p.pid === HOST ? made(HOST, MAIN, 3.5, undefined, 4) : p));
  const reading = read(2, four, ["b", "a", "b", "b"]);
  expect(partOf(reading, "sessions")?.cpu).toBe(0.25);
  expect([cpuOf(reading, "a"), cpuOf(reading, "b")]).toEqual([0.5, 1.5]);
});

it("gives what a command of Claude's used that ended to a row of its own, not to Claude Code", () => {
  const [, second] = readings(
    [...base, made(40, CLAUDE, 6)],
    base.map((p) => (p.pid === CLAUDE ? made(CLAUDE, HOST, 2.5, undefined, 7) : p)),
  );
  const its = second?.sessions[0]?.processes.map(({ name, cpu }) => [name, cpu]);
  expect(its).toEqual([
    [`p${CLAUDE}`, 0.25],
    ["Ended commands", 0.5],
  ]);
});

it("counts what one process's commands used, also when another didn't ask how its own ended", () => {
  const [, second] = readings(
    [...base, made(40, CLAUDE, 1), made(41, 40, 6)],
    [...base.map((p) => (p.pid === CLAUDE ? made(CLAUDE, HOST, 2, undefined, 5) : p)), made(40, CLAUDE, 1)],
  );
  expect(cpuOf(second, "a")).toBe(2.5);
});

it("counts what an ended process used once, and only what is new of it", () => {
  // It had used 6 seconds when last seen and ended after 7, which the system adds to who started it all at once.
  const [, second] = readings(
    [...base, made(40, CLAUDE, 6)],
    base.map((p) => (p.pid === CLAUDE ? made(CLAUDE, HOST, 2, undefined, 7) : p)),
  );
  expect(cpuOf(second, "a")).toBe(0.5);
});

it("never says less than nothing was used, when who started a process didn't ask how it ended", () => {
  const [, second] = readings([...base, made(40, CLAUDE, 6)], base);
  expect(cpuOf(second, "a")).toBe(0);
});

it("takes a pid that was given out again for another process", () => {
  const [, second] = readings([...base, made(40, CLAUDE, 6, "old")], [...base, made(40, CLAUDE, 1, "new")]);
  expect(second?.sessions[0]?.processes.find(({ pid }) => pid === 40)?.cpu).toBe(0.5);
});

it("leaves a process with its session once who started it has gone", () => {
  const [, second, third] = readings(
    [...base, made(40, CLAUDE, 1), made(41, 40, 1)],
    [...base, made(41, 1, 2)],
    [...base, made(41, 1, 4)],
  );
  expect([cpuOf(second, "a"), cpuOf(third, "a")]).toEqual([0.5, 1]);
});

it("gives no numbers for a process that ended before it was looked at", () => {
  const usage = new Usage(MAIN);
  const reading = usage.read(0, usage.place(base, owners), new Map(), []);
  expect(partOf(reading, "sessions")).toMatchObject({ memory: 0, processes: [{ name: "p20" }] });
});
