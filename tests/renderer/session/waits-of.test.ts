// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { waitsOf } from "../../../src/renderer/session/waits-of.js";
import type { Entry, Sending, Waiting } from "../../../src/shared/cards.js";
import { sending } from "../../helpers/held.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function watch() {
  vi.useFakeTimers();
  let push: (waiting: Entry[], sending: Sending[]) => void = () => undefined;
  const onQueue = (fn: typeof push) => {
    push = fn;
    return () => undefined;
  };
  vi.stubGlobal("moonvane", { needsYou: { onQueue } });
  let held: string[] = [];
  waitsOf("s1")((_since, now) => {
    held = [...now.keys()];
  });
  return { push: (waiting: Entry[], out: Sending[]) => push(waiting, out), held: () => held };
}

const card = { id: "q", kind: "compact" as const };
const waiting: Waiting = { sessionId: "s1", card, since: 0 };

it("holds an answer that has left until its session has read it, and opens one you took back at once", () => {
  const { push, held } = watch();
  const answer = sending(card);
  push([], [answer, sending({ ...card, id: "other" }, { sessionId: "s2" })]);
  expect(held()).toEqual(["q"]);
  push([waiting], []);
  expect(held()).toEqual([]);
  push([], [answer]);
  vi.advanceTimersByTime(8000);
  push([waiting], []);
  expect(held()).toEqual(["q"]);
  push([], []);
  expect(held()).toEqual([]);
});

it("opens a card again when its session didn't take the answer that left", () => {
  const { push, held } = watch();
  push([], [sending(card)]);
  vi.advanceTimersByTime(8000);
  push([waiting], []);
  push([waiting], []);
  expect(held()).toEqual(["q"]);
  vi.advanceTimersByTime(1000);
  expect(held()).toEqual([]);
});

it("lets go of a proposal once its Start has left, so one that failed can be started again", () => {
  const { push, held } = watch();
  const proposal = { id: "p", kind: "proposal" as const, folder: "/r", mode: null, model: null, sessions: [] };
  push([], [sending(proposal, { until: Date.now() })]);
  expect(held()).toEqual(["p"]);
  push([{ sessionId: "s1", card: proposal, since: 0 }], []);
  expect(held()).toEqual([]);
});
