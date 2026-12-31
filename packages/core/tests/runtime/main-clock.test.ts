import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MainClock } from "../../src/runtime/main-clock.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("counts no time while MoonVane is away, and gives the next one the whole of it", () => {
  const clock = new MainClock();
  const [before, during, cleared] = [vi.fn(), vi.fn(), vi.fn()];
  clock.setTimeout(before, 100);
  const handle = clock.setTimeout(cleared, 100);
  vi.advanceTimersByTime(60);
  clock.leaves();
  clock.setTimeout(during, 50);
  vi.advanceTimersByTime(10_000);
  clock.clearTimeout(handle);
  expect(before).not.toHaveBeenCalled();
  expect(during).not.toHaveBeenCalled();
  clock.comes();
  vi.advanceTimersByTime(99);
  expect(before).not.toHaveBeenCalled();
  expect(during).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1);
  expect(before).toHaveBeenCalledOnce();
  expect(cleared).not.toHaveBeenCalled();
});
