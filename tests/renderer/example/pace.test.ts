// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginStep, glide, keepPace, rest } from "../../../src/renderer/example/pace.js";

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
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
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
