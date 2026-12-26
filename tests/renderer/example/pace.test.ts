// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginStep, glide, keepPace, rest, restOnHoldToo } from "../../../src/renderer/example/pace.js";

/** Whether `done` has come to its end by now. */
function ended(done: Promise<void>) {
  let is = false;
  void done.then(() => {
    is = true;
  });
  return async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return is;
  };
}
const reduced = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  reduced(false);
  beginStep(2);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the pace of a demonstration", () => {
  it("takes its time for the step that is shown, and none for those before it", async () => {
    keepPace("act", 2);
    const passed = ended(rest(500));
    expect(await passed(400)).toBe(false);
    expect(await passed(200)).toBe(true);
    keepPace("act", 3);
    expect(await ended(rest(500))(0)).toBe(true);
  });

  it("stands still on hold, and goes on from there", async () => {
    keepPace("act", 2);
    const parts: number[] = [];
    const passed = ended(glide(500, (part) => parts.push(part)));
    await passed(250);
    keepPace("hold", 2);
    await passed(32);
    const at = parts.at(-1);
    expect(await passed(60_000)).toBe(false);
    expect(parts.at(-1)).toBe(at);
    keepPace("act", 2);
    expect(await passed(300)).toBe(true);
    expect(parts.at(-1)).toBe(1);
  });

  it.each(["skip", "yours"] as const)("does the rest at once on %s", async (pace) => {
    keepPace("act", 2);
    const passed = ended(rest(60_000));
    await passed(100);
    keepPace(pace, 2);
    expect(await passed(20)).toBe(true);
  });

  it("goes on between two keys that belong together, also on hold", async () => {
    keepPace("hold", 2);
    expect(await ended(restOnHoldToo(200))(240)).toBe(true);
  });

  it("holds the app's own timers and time for the step that is shown", async () => {
    const real = { setTimeout: window.setTimeout, clearTimeout: window.clearTimeout };
    // Of its own, since it keeps the timers it found.
    vi.resetModules();
    const { beginStep, holdTimers, keepPace, time } = await import("../../../src/renderer/example/pace.js");
    beginStep(2);
    try {
      holdTimers();
      keepPace("act", 2);
      const left = vi.fn();
      const cleared = vi.fn();
      const set = vi.fn();
      setTimeout(left, 8000, "sent");
      const id = setTimeout(cleared, 8000);
      await vi.advanceTimersByTimeAsync(5000);
      keepPace("hold", 2);
      const at = time();
      setTimeout(set, 100);
      clearTimeout(id);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(left).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(time()).toBe(at);
      keepPace("act", 2);
      await vi.advanceTimersByTimeAsync(2900);
      expect(set).toHaveBeenCalled();
      expect(left).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(left).toHaveBeenCalledWith("sent");
      expect(cleared).not.toHaveBeenCalled();
      // The steps before the one that is shown are done also when you paused.
      keepPace("hold", 3);
      setTimeout(cleared, 100);
      await vi.advanceTimersByTimeAsync(100);
      expect(cleared).toHaveBeenCalled();
    } finally {
      Object.assign(window, real);
    }
  });

  it("puts what moves where it goes at once with less motion", async () => {
    reduced(true);
    keepPace("act", 2);
    const parts: number[] = [];
    const passed = ended(glide(900, (part) => parts.push(part)));
    expect(new Set(parts)).toEqual(new Set([1]));
    expect(await passed(300)).toBe(true);
    expect(new Set(parts)).toEqual(new Set([1]));
  });
});
