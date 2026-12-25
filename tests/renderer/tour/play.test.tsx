// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlay } from "../../../src/renderer/tour/play.js";

const SAYS = ["One.", "Two.", "Three."];

/** A demonstration of three steps, whose example gets to each step at once when `arrive` says so. */
function play(reduced = false) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  const { result } = renderHook(() => usePlay(SAYS));
  const at = () => [result.current.step, result.current.run];
  const does = (what: "again" | "back" | "next" | "onTaken") => act(() => result.current[what]());
  const arrive = () => act(() => result.current.onReached());
  const wait = () => act(() => void vi.advanceTimersByTime(60_000));
  return { at, does, arrive, wait };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a demonstration", () => {
  it("goes on to the next step once the example is at one, and stops on the last", () => {
    const { at, arrive, wait } = play();
    wait();
    expect(at()).toEqual([1, 0]);
    for (const step of [2, 3, 3]) {
      arrive();
      wait();
      expect(at()).toEqual([step, 0]);
    }
  });

  it("goes nowhere by itself with less motion, also when it is played again", () => {
    const { at, does, arrive, wait } = play(true);
    arrive();
    wait();
    expect(at()).toEqual([1, 0]);
    does("next");
    expect(at()).toEqual([2, 0]);
    does("again");
    arrive();
    wait();
    expect(at()).toEqual([1, 1]);
  });

  it("starts over to go back, and then waits for you", () => {
    const { at, does, arrive, wait } = play();
    does("back");
    expect(at()).toEqual([1, 0]);
    does("next");
    does("next");
    does("next");
    expect(at()).toEqual([3, 0]);
    does("back");
    arrive();
    wait();
    expect(at()).toEqual([2, 1]);
  });

  it("stops when you go into the example, and takes a new one for the next step", () => {
    const { at, does, arrive, wait } = play();
    arrive();
    does("onTaken");
    wait();
    expect(at()).toEqual([1, 0]);
    does("next");
    expect(at()).toEqual([2, 1]);
  });
});
