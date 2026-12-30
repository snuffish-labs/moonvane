// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keyEvent, keysFor, play as playStep } from "../../../src/renderer/example/play.js";
import { isMac } from "../../../src/renderer/keys.js";
import { usePlay } from "../../../src/renderer/tour/play.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { keyOf } from "../../../src/shared/key-map.js";

const SAYS = ["One.", "Two.", "Three."];

/** Says which example it is at, in a view another can stand over, as the window has it. */
function Shown() {
  const { run, onReached } = usePlay(SAYS);
  return (
    <button type="button" onClick={onReached}>
      {run}
    </button>
  );
}
const Covered = ({ mode }: { mode: "hidden" | "visible" }) => (
  <Activity mode={mode}>
    <Shown />
  </Activity>
);

/** A demonstration of three steps, whose example gets to each step at once when `arrive` says so. */
function play(reduced = false) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  const { result } = renderHook(() => usePlay(SAYS));
  const at = () => [result.current.step, result.current.run];
  const does = (what: "again" | "back" | "next" | "onTaken" | "pause" | "goOn") => act(() => result.current[what]());
  const arrive = () => act(() => result.current.onReached());
  const wait = () => act(() => void vi.advanceTimersByTime(60_000));
  const how = () => [result.current.state, result.current.pace, result.current.asks];
  return { at, how, does, arrive, wait, result };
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
    arrive();
    does("next");
    arrive();
    does("next");
    expect(at()).toEqual([3, 0]);
    does("back");
    arrive();
    wait();
    expect(at()).toEqual([2, 1]);
  });

  it("holds a step where it is while it asks, and then goes on by itself", () => {
    const { at, how, does, arrive, wait } = play();
    arrive();
    wait();
    does("pause");
    expect(how()).toEqual(["paused", "hold", true]);
    does("goOn");
    expect(how()).toEqual(["playing", "act", false]);
    arrive();
    does("pause");
    wait();
    expect(at()).toEqual([2, 0]);
    does("goOn");
    wait();
    expect(at()).toEqual([3, 0]);
    arrive();
    expect(how()).toEqual(["played", "act", false]);
  });

  it("goes a step on when you go on with less motion", () => {
    const { at, how, does, arrive } = play(true);
    arrive();
    does("pause");
    does("goOn");
    expect(at()).toEqual([2, 0]);
    expect(how()).toEqual(["playing", "act", false]);
  });

  it("does the rest of a step at once on Next, also on the last", () => {
    const { at, how, does, arrive, wait, result } = play();
    arrive();
    does("next");
    does("next");
    expect(at()).toEqual([2, 0]);
    expect(how()).toEqual(["playing", "skip", false]);
    arrive();
    wait();
    expect(at()).toEqual([2, 0]);
    does("next");
    expect(result.current.hasNext).toBe(true);
    does("next");
    expect(how()[1]).toBe("skip");
    expect(result.current.hasNext).toBe(false);
  });

  it("stops when the example is yours, and takes a new one for the next step", () => {
    const { at, does, arrive, wait } = play();
    arrive();
    does("onTaken");
    wait();
    expect(at()).toEqual([1, 0]);
    does("next");
    expect(at()).toEqual([2, 1]);
  });

  it("has nothing more to do on the last step once it failed there or the example is yours", () => {
    const { does, arrive, result } = play();
    arrive();
    does("next");
    arrive();
    does("next");
    expect(result.current.hasNext).toBe(true);
    does("onTaken");
    expect(result.current.hasNext).toBe(false);
  });

  it("stops where it is once Reduce motion is turned on", () => {
    const { at, arrive, wait } = play();
    arrive();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    wait();
    expect(at()).toEqual([1, 0]);
  });

  it("takes a new example for a step that another view covered before it was done", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender, getByRole } = render(<Covered mode="visible" />);
    const run = () => getByRole("button", { hidden: true }).textContent;
    const goAway = () => {
      rerender(<Covered mode="hidden" />);
      rerender(<Covered mode="visible" />);
    };
    goAway();
    expect(run()).toBe("1");
    act(() => getByRole("button").click());
    goAway();
    expect(run()).toBe("1");
  });
});

describe("a step that takes something away", () => {
  const LAUNCH = "Open at launch";
  const row = () => document.body.append(Object.assign(document.createElement("p"), { textContent: LAUNCH }));
  const happens = { search: () => document.body.replaceChildren() };
  const step = { says: "A word.", does: [{ happens: "search" }], shows: { gone: LAUNCH } };
  beforeEach(() => {
    // jsdom lays nothing out, so everything in the page counts as drawn.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 20));
    Object.assign(Element.prototype, { checkVisibility: () => true, scrollIntoView: () => undefined });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of ["checkVisibility", "scrollIntoView"]) Reflect.deleteProperty(Element.prototype, name);
    document.body.replaceChildren();
  });

  it("waits for that to be drawn first", async () => {
    const played = playStep(step, { keys: DEFAULT_KEYS, happens });
    setTimeout(row, 1000);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(played).resolves.toBeUndefined();
  });

  it("fails when it never was there", async () => {
    const played = expect(playStep(step, { keys: DEFAULT_KEYS, happens })).rejects.toThrow("was there before it");
    await vi.advanceTimersByTimeAsync(5000);
    await played;
  });
});

describe("the keys a demonstration presses", () => {
  it("are the ones you gave each shortcut, whatever they are", () => {
    for (const id of ["leader", "window.needsYou", "queue.skip"] as const)
      for (const key of ["Space", ",", "F2", "Backspace", "Mod+Shift+U", "Mod+Alt+J", "-", "%"]) {
        const press = new KeyboardEvent("keydown", keyEvent(`{${id}}`, { ...DEFAULT_KEYS, [id]: key }));
        expect(keyOf(press, isMac())).toBe(key);
      }
  });

  it("have the leader, hint or command line key as it was where that one would take a press meant for another", () => {
    const steps = (...presses: string[]) => presses.map((press) => ({ says: "", does: [{ press }], shows: "" }));
    // An older keys.json may have it on another shortcut's key.
    const old = { ...DEFAULT_KEYS, hints: "T", leader: "," };
    expect(keysFor(steps("{window.devops}", "{devops.tasks}"), old)).toEqual({ ...old, hints: DEFAULT_KEYS.hints });
    expect(keysFor(steps("{hints}", "{devops.board}"), old)).toEqual(old);
    // After the leader a key is no longer the leader, nor the hints.
    expect(keysFor(steps("{leader} {space.settings}", "{leader}", "{space.theme}"), old)).toEqual(old);
  });
});

it("has no class in its style sheet that a pull request's walkthrough has too", () => {
  const classes = (path: string) => new Set(readFileSync(path, "utf8").match(/\.kd-tour-[a-z-]+/g));
  const theirs = readdirSync("src/renderer/pulls").filter((name) => name.endsWith(".css"));
  const both = theirs.flatMap((name) => [...classes(`src/renderer/pulls/${name}`)]);
  expect([...classes("src/renderer/tour/tour.css")].filter((one) => both.includes(one))).toEqual([]);
});
