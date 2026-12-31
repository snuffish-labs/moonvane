import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { READS_MS, SETTLE_MS } from "../../../src/main/app/quit-ask.js";
import { Moves } from "../../../src/main/sessions/moves.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function movesOf(...left: string[]) {
  const busy = new Set<string>();
  const moved: string[] = [];
  const hurried: string[] = [];
  const failed: [string, unknown][] = [];
  const moves = new Moves({
    left: () => left.filter((id) => !moved.includes(id)),
    busy: (id) => busy.has(id),
    move: async (id, now) => {
      moved.push(id);
      if (now) hurried.push(id);
      if (id === "broken") throw new Error("It didn't start.");
    },
    onError: (id, err) => failed.push([id, err]),
  });
  return { moves, busy, moved, hurried, failed };
}

it("moves a session once it had nothing to do for a moment, and one at work when that is over", async () => {
  const { moves, busy, moved } = movesOf("a", "b");
  busy.add("b");
  moves.look();
  await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
  expect(moved).toEqual([]);
  // What another one does holds nothing up.
  moves.look("b");
  await vi.advanceTimersByTimeAsync(1);
  expect(moved).toEqual(["a"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(moved).toEqual(["a"]);
  busy.delete("b");
  moves.look("b");
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(moved).toEqual(["a", "b"]);
});

it("gives Claude time to read what a command came to, and starts over when a turn begins", async () => {
  const { moves, busy, moved } = movesOf("a");
  moves.look("a", READS_MS);
  moves.look();
  await vi.advanceTimersByTimeAsync(READS_MS - 1);
  expect(moved).toEqual([]);
  busy.add("a");
  moves.look("a");
  await vi.advanceTimersByTimeAsync(READS_MS);
  expect(moved).toEqual([]);
});

it("goes on with the others when one fails, and moves none once MoonVane quits", async () => {
  const { moves, moved, failed } = movesOf("broken", "b");
  moves.look();
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(failed).toEqual([["broken", expect.any(Error)]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(moved).toEqual(["broken", "b"]);
  const other = movesOf("a");
  other.moves.look();
  void other.moves.stop();
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(other.moved).toEqual([]);
});

it("moves all of them at once when you ask, also those at work", async () => {
  const { moves, busy, moved, hurried } = movesOf("a", "b");
  busy.add("a");
  busy.add("b");
  moves.look();
  const tried = moves.now();
  await vi.advanceTimersByTimeAsync(1);
  await tried;
  expect(moved).toEqual(["a", "b"]);
  expect(hurried).toEqual(["a", "b"]);
});

it("tries one that has to stay only once when you ask, and then waits for it as before", async () => {
  const tries: boolean[] = [];
  let busy = true;
  const moves = new Moves({
    left: () => (busy || tries.length < 2 ? ["a"] : []),
    busy: () => busy,
    move: async (_id, now) => void tries.push(now),
    onError: vi.fn(),
  });
  const tried = moves.now();
  await vi.advanceTimersByTimeAsync(60_000);
  await tried;
  expect(tries).toEqual([true]);
  busy = false;
  moves.look("a");
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  expect(tries).toEqual([true, false]);
});

it("says when the one under way is over as MoonVane quits", async () => {
  let over = () => {};
  const moves = new Moves({
    left: () => ["a"],
    busy: () => false,
    move: () => new Promise((resolve) => (over = resolve)),
    onError: vi.fn(),
  });
  moves.look();
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  let stopped = false;
  void moves.stop().then(() => (stopped = true));
  await vi.advanceTimersByTimeAsync(1);
  expect(stopped).toBe(false);
  over();
  await vi.advanceTimersByTimeAsync(1);
  expect(stopped).toBe(true);
});
