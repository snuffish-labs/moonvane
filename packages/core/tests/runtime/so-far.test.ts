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

it("has what Claude last drew of a template and the data to try it with, for a MoonVane that wasn't there", () => {
  const dsl = 'surface "late" { text $data.week }';
  const draft = (week: number): HostMsg => ({ type: "template-draft", dsl, data: { week } });
  const sets: HostMsg = { type: "template-examples", examples: [{ name: "Last week", data: { late: 5 } }] };
  expect(saidAfter({ type: "ready" }, draft(12), sets, draft(13))).toEqual([...NOTHING, draft(13), sets]);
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
  // As once you rewound it.
  const started: HostMsg = { type: "started", pid: 7, claude: true };
  expect(saidAfter({ type: "ready" }, failed(true), started)).toEqual([...NOTHING, started]);
});

it("asks the next MoonVane again what nothing came of, and breaks off what may be done", () => {
  const soFar = new SoFar();
  const phase: HostMsg = { type: "phase-done", ask: 1 };
  const propose: HostMsg = { type: "coordinate", ask: 1, call: { tool: "start_sessions", sessions: [] } };
  soFar.heard({ type: "ready" });
  soFar.heard(phase);
  soFar.heard({ type: "phase-done", ask: 2 });
  soFar.heard(propose);
  soFar.heard({ type: "coordinate", ask: 2, call: { tool: "list_sessions" } });
  soFar.heard({ type: "coordinate", ask: 3, call: { tool: "list_words" } });
  soFar.heard({ type: "app", ask: "a", call: { tool: "stop_app", server: "web" } });
  soFar.told({ type: "phase-done-reply", ask: 2, ok: true });
  soFar.told({ type: "coordinated", ask: 2, value: {} });
  const error = expect.stringContaining("MoonVane closed while");
  expect(soFar.leaves()).toEqual({
    again: [phase, propose],
    broken: [
      { type: "coordinated", ask: 3, error },
      { type: "app-answered", ask: "a", error },
    ],
  });
  // The one after that is asked again too, and hears nothing of the calls that were broken off.
  expect(soFar.leaves()).toEqual({ again: [phase, propose], broken: [] });
  // You pressed Start, and MoonVane crashed before all of its sessions ran.
  soFar.told({ type: "started", id: "card", start: ["Add the export"] });
  expect(soFar.leaves()).toEqual({ again: [phase], broken: [{ type: "coordinated", ask: 1, error }] });
});

it("breaks off no call for the app that the user stopped", () => {
  const soFar = new SoFar();
  soFar.heard({ type: "app", ask: "a", call: { tool: "stop_app", server: "web" } });
  soFar.heard({ type: "app-stop" });
  expect(soFar.leaves()).toEqual({ again: [], broken: [] });
});
