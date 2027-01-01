import { describe, expect, it, vi } from "vitest";
import { stopSessionProcess, UsageGuard, warningSummary } from "../../../src/main/performance/guard.js";
import { servePerformance } from "../../../src/main/performance/serve-performance.js";
import type { PerformanceWarning, ProcessUse, Reading } from "../../../src/shared/performance.js";

const MB = 1_000_000;

const proc = (pid: number, name: string, cpu: number, mb: number, parent: number | null = 100): ProcessUse => ({
  pid,
  parent,
  name,
  cpu,
  memory: mb * MB,
});

const reading = (at: number, sessions: { session: string; processes: ProcessUse[] }[]): Reading => ({
  at,
  seconds: 30,
  parts: [{ part: "main", cpu: 0.05, memory: 200 * MB, processes: [proc(1, "Main process", 0.05, 200, null)] }],
  sessions: sessions.map((s) => ({
    session: s.session,
    cpu: s.processes.reduce((acc, p) => acc + (p.cpu ?? 0), 0),
    memory: s.processes.reduce((acc, p) => acc + p.memory, 0),
    processes: s.processes,
  })),
});

describe("UsageGuard", () => {
  it("warns after sustained high CPU on a stoppable session child and deduplicates fresh notices", () => {
    const guard = new UsageGuard({ cpuThreshold: 0.85, cpuWindowMs: 60_000 });
    const allow = (_session: string, pid: number) => pid !== 100;

    const r1 = guard.observe(
      reading(0, [
        { session: "s1", processes: [proc(100, "Claude Code", 1.5, 400, null), proc(201, "vitest", 1.2, 300)] },
      ]),
      allow,
    );
    expect(r1.warnings).toEqual([]);
    expect(r1.fresh).toEqual([]);

    const r2 = guard.observe(
      reading(30_000, [
        { session: "s1", processes: [proc(100, "Claude Code", 1.5, 400, null), proc(201, "vitest", 1.1, 310)] },
      ]),
      allow,
    );
    expect(r2.warnings).toEqual([]);

    // At 60s sustained >= 85% CPU, vitest triggers once; Claude Code (pid 100) is never warned.
    const r3 = guard.observe(
      reading(60_000, [
        { session: "s1", processes: [proc(100, "Claude Code", 1.5, 400, null), proc(201, "vitest", 0.95, 320)] },
      ]),
      allow,
    );
    expect(r3.warnings).toEqual([
      { session: "s1", pid: 201, name: "vitest", kind: "cpu", cpu: 0.95, mb: 320, forMs: 60_000 },
    ]);
    expect(r3.changed).toBe(true);
    expect(r3.fresh).toHaveLength(1);

    // Next reading still warns, but fresh is empty (deduplicated per pid+kind).
    const r4 = guard.observe(reading(90_000, [{ session: "s1", processes: [proc(201, "vitest", 0.95, 320)] }]), allow);
    expect(r4.warnings).toHaveLength(1);
    expect(r4.fresh).toEqual([]);

    // Drops below threshold: clears active warnings.
    const r5 = guard.observe(reading(120_000, [{ session: "s1", processes: [proc(201, "vitest", 0.1, 320)] }]), allow);
    expect(r5.warnings).toEqual([]);
    expect(r5.changed).toBe(true);
  });

  it("warns when a session child's memory grows steadily past floor and growth threshold", () => {
    const guard = new UsageGuard({ memoryFloorMb: 500, memoryGrowthSamples: 4, memoryGrowthMb: 200 });
    const allow = () => true;
    const mbs = [400, 480, 560, 650];
    let last = guard.observe(
      reading(0, [{ session: "s1", processes: [proc(305, "node", 0.1, mbs[0] ?? 400)] }]),
      allow,
    );
    expect(last.warnings).toEqual([]);
    for (let i = 1; i < mbs.length; i++) {
      last = guard.observe(
        reading(i * 30_000, [{ session: "s1", processes: [proc(305, "node", 0.1, mbs[i] ?? 0)] }]),
        allow,
      );
    }
    expect(last.warnings).toEqual([
      { session: "s1", pid: 305, name: "node", kind: "memory", cpu: 0.1, mb: 650, forMs: 90_000 },
    ]);
    expect(last.fresh).toHaveLength(1);

    // Once the process exits, warnings clear cleanly.
    const gone = guard.observe(reading(150_000, [{ session: "s1", processes: [] }]), allow);
    expect(gone.warnings).toEqual([]);
  });

  it("formats plain-language summaries for OS notifications", () => {
    const w: PerformanceWarning = {
      session: "s1",
      pid: 412,
      name: "vitest",
      kind: "cpu",
      cpu: 1.82,
      mb: 640,
      forMs: 180_000,
    };
    expect(warningSummary(w, "Fix tests")).toEqual({
      title: "High CPU in Fix tests",
      body: "vitest (PID 412) is using 182 % CPU for 3 min. Click to inspect in Performance.",
    });
  });
});

describe("stopSessionProcess and servePerformance", () => {
  it("terminates only a verified stoppable child of the named session and refuses anything else", async () => {
    const kill = vi.fn();
    const live = reading(1000, [
      { session: "s1", processes: [proc(100, "Claude Code", 0.5, 400, null), proc(201, "vitest", 1.2, 500)] },
    ]);
    const isStoppable = (_session: string, pid: number) => pid === 201;

    await expect(stopSessionProcess("", 201, { read: async () => live, isStoppable, kill })).rejects.toThrow(
      "No session",
    );
    await expect(stopSessionProcess("s1", -5, { read: async () => live, isStoppable, kill })).rejects.toThrow(
      "No process",
    );
    await expect(stopSessionProcess("s1", 1, { read: async () => live, isStoppable, kill })).rejects.toThrow(
      "not a stoppable child",
    );
    await expect(stopSessionProcess("s1", 100, { read: async () => live, isStoppable, kill })).rejects.toThrow(
      "not a stoppable child",
    );
    await expect(stopSessionProcess("s2", 201, { read: async () => live, isStoppable, kill })).rejects.toThrow(
      "not a stoppable child",
    );
    expect(kill).not.toHaveBeenCalled();

    await stopSessionProcess("s1", 201, { read: async () => live, isStoppable, kill });
    expect(kill).toHaveBeenCalledExactlyOnceWith(201, "SIGTERM");
  });

  it("reports clearly when the process already exited (ESRCH)", async () => {
    const live = reading(1000, [{ session: "s1", processes: [proc(201, "vitest", 1.2, 500)] }]);
    const err = Object.assign(new Error("no such process"), { code: "ESRCH" });
    await expect(
      stopSessionProcess("s1", 201, {
        read: async () => live,
        isStoppable: () => true,
        kill: () => {
          throw err;
        },
      }),
    ).rejects.toThrow("already ended");
  });

  it("exposes performance:warnings and clears stopped warnings via performance:stop-process", async () => {
    const answers = new Map<string, (...args: unknown[]) => unknown>();
    const pushed: PerformanceWarning[][] = [];
    const kill = vi.fn();
    const live = reading(1000, [{ session: "s1", processes: [proc(201, "vitest", 1.2, 500)] }]);
    const served = servePerformance({
      handle: (channel, fn) => void answers.set(channel, fn),
      changed: () => undefined,
      warningsChanged: (w) => pushed.push(w),
      read: async () => live,
      record: { since: async () => [], takeOut: async () => "" },
      checkout: async () => null,
      isStoppable: (_s, pid) => pid === 201,
      kill,
    });
    const w: PerformanceWarning = {
      session: "s1",
      pid: 201,
      name: "vitest",
      kind: "cpu",
      cpu: 1.2,
      mb: 500,
      forMs: 120_000,
    };
    served.setWarnings([w]);
    expect(await answers.get("performance:warnings")?.()).toEqual([w]);
    expect(pushed).toEqual([[w]]);

    await answers.get("performance:stop-process")?.("s1", 201);
    expect(kill).toHaveBeenCalledWith(201, "SIGTERM");
    expect(await answers.get("performance:warnings")?.()).toEqual([]);
    expect(pushed.at(-1)).toEqual([]);
  });
});
