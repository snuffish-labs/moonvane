import { expect, it } from "vitest";
import type { Card, HostMsg, WaitingSurface } from "../../src/protocol.js";
import { SoFar } from "../../src/runtime/so-far.js";

const saidAfter = (...msgs: HostMsg[]): HostMsg[] => {
  const soFar = new SoFar();
  for (const msg of msgs) soFar.heard(msg);
  return soFar.said();
};
const card = (id: string): Card => ({ id, kind: "compact" });
const surface = (id: string): WaitingSurface => ({
  ...{ id, title: id, slot: "stage", asker: "Claude", confidence: null, recommended: null },
  ...{ choices: [], multi: false, openedAt: 1 },
});
const NOTHING: HostMsg[] = [{ type: "cards", cards: [] }, { type: "surfaces", surfaces: [] }, { type: "ready" }];

it("says nothing of a session that hasn't started: that one still gets all that a start tells it", () => {
  expect(saidAfter({ type: "cards", cards: [card("a")] })).toEqual([]);
});

it("has the last word of each kind, and what still waits for an answer", () => {
  const said = saidAfter(
    { type: "cards", cards: [card("a"), card("b")] },
    { type: "surfaces", surfaces: [surface("s")] },
    { type: "ready" },
    { type: "session", id: "one" },
    { type: "queued", count: 2 },
    { type: "card-closed", id: "a" },
    { type: "card", card: card("c") },
    { type: "surface", surface: surface("t") },
    { type: "surface-closed", id: "s" },
    { type: "session", id: "two" },
    { type: "queued", count: 0 },
    { type: "spent", usd: 1, tokens: 1 },
  );
  expect(said).toEqual([
    { type: "cards", cards: [card("b"), card("c")] },
    { type: "surfaces", surfaces: [surface("t")] },
    { type: "ready" },
    { type: "session", id: "two" },
    { type: "queued", count: 0 },
  ]);
});

it("knows whether a turn runs, whose it is and what Claude said of the work", () => {
  const ready: HostMsg = { type: "ready" };
  const [turn, work, idle, done]: HostMsg[] = [
    { type: "turn" },
    { type: "work" },
    { type: "idle" },
    { type: "work-done" },
  ];
  if (!turn || !work || !idle || !done) throw new Error("There are four.");
  expect(saidAfter(ready, turn, work, work)).toEqual([...NOTHING, turn, work]);
  expect(saidAfter(ready, turn)).toEqual([...NOTHING, turn]);
  expect(saidAfter(ready, turn, work, done, idle)).toEqual([...NOTHING, done]);
  expect(saidAfter(ready, turn, work, done, idle, turn, work)).toEqual([...NOTHING, turn, work]);
});

it("knows that Claude Code ended, not that a turn did", () => {
  const failed = (gone: boolean): HostMsg => ({ type: "failed", error: "no", tries: 1, gone });
  expect(saidAfter({ type: "ready" }, failed(false))).toEqual(NOTHING);
  expect(saidAfter({ type: "ready" }, failed(true))).toEqual([...NOTHING, failed(true)]);
});
