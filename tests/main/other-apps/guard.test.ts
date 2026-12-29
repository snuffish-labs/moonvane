import { describe, expect, it } from "vitest";
import { AppGuard, runsCommands } from "../../../src/main/other-apps/guard.js";

const STOP = "Control+Alt+Escape";
const calculator = { id: "com.apple.calculator", name: "Calculator" };
const notes = { id: "com.apple.Notes", name: "Notes" };

/** The system's keys, with the ones that another app holds. */
function systemKeys(taken: string[] = []) {
  const held = new Map<string, () => void>();
  return {
    held,
    register: (key: string, pressed: () => void) => {
      if (taken.includes(key) || held.has(key)) return false;
      held.set(key, pressed);
      return true;
    },
    unregister: (key: string) => void held.delete(key),
  };
}

function guarded(taken?: string[]) {
  const keys = systemKeys(taken);
  return { keys, guard: new AppGuard(keys, "dev.example.moonvane") };
}

/** Takes three steps, each once `next` is called, and stops as the helper does. */
function threeSteps() {
  const done: number[] = [];
  const waiting: (() => void)[] = [];
  const act = async (signal: AbortSignal) => {
    for (const step of [1, 2, 3]) {
      await new Promise<void>((go) => waiting.push(go));
      signal.throwIfAborted();
      done.push(step);
    }
  };
  const next = async () => {
    waiting.shift()?.();
    await new Promise((later) => setImmediate(later));
  };
  return { act, done, next };
}

describe("an app the user didn't allow", () => {
  it("is never reached", async () => {
    const { guard } = guarded();
    guard.allow("1", notes);
    let reached = false;
    const use = guard.use("1", calculator, async () => {
      reached = true;
    });
    await expect(use).rejects.toThrow("hasn't allowed Calculator");
    expect(reached).toBe(false);
  });

  it("isn't reached by another session, or once the session is closed", async () => {
    const { guard } = guarded();
    guard.allow("1", calculator);
    await expect(guard.use("2", calculator, async () => "seen")).rejects.toThrow("hasn't allowed");
    await expect(guard.use("1", calculator, async () => "seen")).resolves.toBe("seen");
    guard.forget("1");
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("hasn't allowed");
  });
});

it.each([
  ["1Password", "com.1password.1password"],
  ["Passwords", "com.apple.Passwords"],
  ["System Settings", "com.apple.systempreferences"],
  ["macOS's own password question", "com.apple.SecurityAgent"],
  ["MoonVane", "dev.example.MoonVane"],
])("%s can't be allowed", async (name, id) => {
  const { guard } = guarded();
  expect(() => guard.allow("1", { id, name })).toThrow(`never lets Claude use ${name}`);
  await expect(guard.use("1", { id, name }, async () => "seen")).rejects.toThrow("never lets Claude");
});

it("tells the apps that can run any command", () => {
  expect(runsCommands({ id: "com.apple.Terminal", name: "Terminal" })).toBe(true);
  expect(runsCommands({ id: "com.jetbrains.WebStorm", name: "WebStorm" })).toBe(true);
  expect(runsCommands(calculator)).toBe(false);
});

describe("the stop key", () => {
  it("ends what is left of every session's call", async () => {
    const { guard, keys } = guarded();
    const [one, two] = [threeSteps(), threeSteps()];
    guard.allow("1", calculator);
    guard.allow("2", notes);
    const first = expect(guard.use("1", calculator, one.act)).rejects.toThrow("The user stopped this");
    const second = expect(guard.use("2", notes, two.act)).rejects.toThrow("The user stopped this");
    await one.next();
    keys.held.get(STOP)?.();
    await one.next();
    await two.next();
    await Promise.all([first, second]);
    expect([one.done, two.done]).toEqual([[1], []]);
  });

  it("is said to have stopped a call that had no step left", async () => {
    const { guard, keys } = guarded();
    guard.allow("1", calculator);
    const use = guard.use("1", calculator, async () => keys.held.get(STOP)?.());
    await expect(use).rejects.toThrow("The user stopped this");
  });

  it("is left to other apps while Claude uses none", async () => {
    const { guard, keys } = guarded();
    guard.allow("1", calculator);
    const { act, next } = threeSteps();
    const use = guard.use("1", calculator, act);
    await guard.use("1", calculator, async () => "seen");
    expect(keys.held.has(STOP)).toBe(true);
    for (const _ of [1, 2, 3]) await next();
    await use;
    expect(keys.held.has(STOP)).toBe(false);
  });

  it("has to work before Claude does anything", async () => {
    const { guard } = guarded([STOP]);
    guard.allow("1", calculator);
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("Another app holds ⌃⌥⎋");
  });
});

it("a session's own Stop leaves the others going", async () => {
  const { guard } = guarded();
  const [one, two] = [threeSteps(), threeSteps()];
  guard.allow("1", calculator);
  guard.allow("2", notes);
  const first = expect(guard.use("1", calculator, one.act)).rejects.toThrow("The user stopped this");
  const second = guard.use("2", notes, two.act);
  guard.stop("1");
  await one.next();
  for (const _ of [1, 2, 3]) await two.next();
  await Promise.all([first, second]);
  expect([one.done, two.done]).toEqual([[], [1, 2, 3]]);
});
