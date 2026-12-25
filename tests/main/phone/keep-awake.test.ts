import { expect, it } from "vitest";
import { KeepAwake } from "../../../src/main/phone/keep-awake.js";

it("holds the computer awake while a session works or waits for you, with both switches on", () => {
  const held = new Set<number>();
  let last = 0;
  const blocker = {
    start: () => {
      last += 1;
      held.add(last);
      return last;
    },
    stop: (id: number) => void held.delete(id),
  };
  const now = {
    phone: true,
    phoneAwake: true,
    state: "running" as "running" | "stopped",
    working: false,
    waiting: false,
  };
  const awake = new KeepAwake(blocker, {
    settings: () => now,
    sessions: () => [{ id: "1", state: now.state }],
    working: () => now.working,
    waiting: () => now.waiting,
  });
  const after = (change: Partial<typeof now>) => {
    Object.assign(now, change);
    awake.look();
    return [...held];
  };
  expect(after({})).toEqual([]);
  expect(after({ working: true })).toEqual([1]);
  // Still the one hold, or the first would never be let go.
  expect(after({ waiting: true })).toEqual([1]);
  expect(after({ working: false })).toEqual([1]);
  expect(after({ waiting: false })).toEqual([]);
  expect(after({ working: true })).toEqual([2]);
  expect(after({ state: "stopped" })).toEqual([]);
  expect(after({ state: "running" })).toEqual([3]);
  expect(after({ phoneAwake: false })).toEqual([]);
  expect(after({ phoneAwake: true, phone: false })).toEqual([]);
});
