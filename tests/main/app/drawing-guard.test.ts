import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrawingGuard, type RunningDrawing } from "../../../src/main/app/drawing-guard.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Drawings whose processes the test sets: how busy each keeps a core, from 0 to 1, and what it holds. */
function guarded() {
  const running = new Map<string, { pid: number; load: number; megabytes: number }>();
  const cpu = new Map<string, number>();
  const reads = vi.fn((): RunningDrawing[] =>
    [...running].map(([host, { pid, load, megabytes }]) => {
      cpu.set(host, (cpu.get(host) ?? 0) + load);
      return { host, pid, megabytes, cpuSeconds: cpu.get(host) ?? 0 };
    }),
  );
  const end = vi.fn((pid: number) => {
    for (const [host, drawing] of running) if (drawing.pid === pid) running.delete(host);
  });
  const onEnd = vi.fn();
  const guard = new DrawingGuard({ running: reads, end, onEnd });
  guard.watch();
  return { running, reads, end, onEnd, guard };
}
const seconds = (count: number) => vi.advanceTimersByTime(count * 1000);

describe("the guard on drawings with code", () => {
  it("ends one that keeps a core busy for 10 seconds on end, and lets one that rests go on", () => {
    const { running, end, onEnd } = guarded();
    running.set("loop", { pid: 11, load: 1, megabytes: 110 });
    running.set("calm", { pid: 12, load: 0.5, megabytes: 110 });
    seconds(10);
    expect(end).not.toHaveBeenCalled();
    seconds(1);
    expect(end.mock.calls).toEqual([[11]]);
    expect(onEnd.mock.calls).toEqual([["loop", "busy"]]);
    seconds(20);
    expect(end).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("starts counting again after a rest", () => {
    const { running, end } = guarded();
    const drawing = { pid: 11, load: 1, megabytes: 110 };
    running.set("sum", drawing);
    seconds(9);
    drawing.load = 0;
    seconds(1);
    drawing.load = 1;
    seconds(9);
    expect(end).not.toHaveBeenCalled();
  });

  it("ends one that holds more than 400 MB at once", () => {
    const { running, end, onEnd } = guarded();
    running.set("hog", { pid: 13, load: 0, megabytes: 401 });
    running.set("big", { pid: 14, load: 0, megabytes: 400 });
    seconds(1);
    expect(end.mock.calls).toEqual([[13]]);
    expect(onEnd.mock.calls).toEqual([["hog", "memory"]]);
  });

  it("says when one crashed, and stops looking when none is left", () => {
    const { running, reads, end, onEnd, guard } = guarded();
    running.set("one", { pid: 11, load: 0, megabytes: 110 });
    seconds(2);
    running.clear();
    seconds(1);
    expect(end).not.toHaveBeenCalled();
    expect(onEnd.mock.calls).toEqual([["one", "crashed"]]);
    seconds(10);
    const looked = reads.mock.calls.length;
    seconds(10);
    expect(reads).toHaveBeenCalledTimes(looked);
    guard.watch();
    seconds(1);
    expect(reads).toHaveBeenCalledTimes(looked + 1);
  });
});
