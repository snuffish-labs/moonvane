// What each key does in the full-screen view.
import { expect, it } from "vitest";
import { type Key, press } from "../../src/server/view/keys.js";
import type { Data, Model, State } from "../../src/server/view/model.js";
import { DATA, modelOf } from "./view-example.js";

const NAMED: Record<string, Key> = {
  "↵": { name: "return", sequence: "\r" },
  // As Node tells it: as if alt were down.
  esc: { name: "escape", sequence: "\x1b", meta: true },
  "⇥": { name: "tab" },
  "↑": { name: "up" },
  "↓": { name: "down" },
  "←": { name: "left" },
  "⌫": { name: "backspace" },
};

/** Presses `keys` one after another, a string as its letters. Gives the last act and what is chosen then. */
function pressed(keys: string[], state: Partial<State> = {}, data: Partial<Data> = {}) {
  let model: Model = modelOf(state, data);
  let act: ReturnType<typeof press>["act"];
  for (const key of keys.flatMap((one) =>
    NAMED[one] ? [NAMED[one]] : [...one].map((sequence) => ({ sequence, name: sequence })),
  )) {
    const next = press(model, key);
    model = { ...model, state: next.state };
    act = next.act;
  }
  return { act, state: model.state };
}

const run = (...words: string[]) => ({ does: "run", words });
const answer = (given: object, asked = "card-1") => ({ does: "answer", session: "1", asked, given });

it("goes through the menu, into an item and back", () => {
  expect(pressed(["j", "↓", "k"]).state.item).toBe("Accounts");
  expect(pressed(["k"]).state.item).toBe("Sessions");
  expect(pressed(["↵", "j"]).state).toMatchObject({ inside: true, session: "2" });
  expect(pressed(["↵", "j", "esc"]).state).toMatchObject({ inside: false, session: "2" });
  expect(pressed(["v"]).state).toMatchObject({ inside: true, reading: 0 });
  expect(pressed(["v", "j", "esc"]).state).toMatchObject({ inside: true, reading: null });
  // An item with nothing in it can't be gone into.
  expect(pressed(["↵"], { item: "Update" }, { versions: null }).state.inside).toBe(false);
});

it("answers with a digit, also from the menu", () => {
  const question = "Should old carts be put right too?";
  expect(pressed(["2"]).act).toEqual(answer({ answers: { [question]: "Only new carts" } }));
  expect(pressed(["4"]).act).toBeUndefined();
  const written = pressed(["3", "No, qp", "⌫", "↵"]);
  expect(written.act).toEqual(answer({ answers: { [question]: "No, q" } }));
  expect(written.state.words).toBeNull();
  // With nothing written there is no answer yet.
  expect(pressed(["3", "↵"])).toMatchObject({ act: undefined, state: { words: { deny: false } } });
});

it("allows and denies, and says why", () => {
  const open = { id: "1", latest: null, waits: { kind: "approval" as const, id: "a", tool: "Bash", lines: ["rm x"] } };
  expect(pressed(["1"], {}, { open }).act).toEqual(answer({ allow: true }, "a"));
  expect(pressed(["2"], {}, { open }).act).toEqual(answer({ deny: "" }, "a"));
  expect(pressed(["3", "Not x", "↵"], {}, { open }).act).toEqual(answer({ deny: "Not x" }, "a"));
  expect(pressed(["3", "Not x", "esc"], {}, { open })).toMatchObject({ act: undefined, state: { words: null } });
  // What was heard of another session isn't answered from here.
  expect(pressed(["1"], { session: "2" }, { open }).act).toBeUndefined();
  expect(pressed(["v", "1"], {}, { open }).act).toBeUndefined();
});

it("answers a card's questions together, after the last", () => {
  const options = ["A", "B"].map((label) => ({ label, description: "" }));
  const questions = [
    { question: "One?", header: "", multiSelect: false, options },
    { question: "More?", header: "", multiSelect: true, options },
  ];
  const open = { id: "1", latest: null, waits: { kind: "question" as const, id: "q", questions } };
  expect(pressed(["1"], {}, { open }).act).toBeUndefined();
  expect(pressed(["1", "2", "1", "4"], {}, { open }).act).toEqual(
    answer({ answers: { "One?": "A", "More?": "B, A" } }, "q"),
  );
  expect(pressed(["1", "2", "2"], {}, { open }).state.given?.marked).toEqual([]);
});

it("runs what is typed after a colon, and completes what isn't whole", () => {
  expect(pressed([":", "stop 3", "↵"]).act).toEqual(run("stop", "3"));
  expect(pressed([':commits-as "Sam Lee" sam@example.com', "↵"]).act).toEqual(
    run("commits-as", "Sam Lee", "sam@example.com"),
  );
  expect(pressed([":", "sta", "⇥"]).state.command).toMatchObject({ before: "start ", after: "" });
  expect(pressed([":", "sta", "↵"])).toMatchObject({ act: undefined, state: { command: { before: "start " } } });
  expect(pressed([":", "pau", "↵"]).act).toEqual(run("pause"));
  expect(pressed([":", "st", "↓", "↵"]).state.command).toMatchObject({ before: "stop " });
  // One it doesn't know runs too, and is told so.
  expect(pressed([":", "dance", "↵"]).act).toEqual(run("dance"));
  expect(pressed([":", "q", "esc"])).toMatchObject({ act: undefined, state: { command: null } });
  expect(pressed([":", "ab", "←", "c"]).state.command).toMatchObject({ before: "ac", after: "b" });
});

it("pauses and goes on, stops and starts, and leaves", () => {
  expect(pressed(["p"]).act).toEqual(run("pause"));
  const { status } = DATA;
  expect(pressed(["p"], {}, { status: status && { ...status, paused: true } }).act).toEqual(run("resume"));
  // A second stop ends a session at once, so a key that repeats must not be one.
  expect(pressed(["s"])).toMatchObject({ act: undefined, state: { command: { before: "stop 1" } } });
  expect(pressed(["n"]).state.command).toMatchObject({ before: "start " });
  expect(pressed(["q"]).act).toEqual({ does: "leave" });
  const typing = modelOf({ command: { before: "", after: "", pick: 0 } });
  expect(press(typing, { name: "c", ctrl: true }).act).toEqual({ does: "leave" });
});

it("does what a row says, or starts to write it", () => {
  expect(pressed(["↵", "↵"], { item: "Accounts" }).act).toEqual(run("sign-in", "claude"));
  expect(pressed(["↵", "j", "j", "↵"], { item: "Accounts" }).state.command).toMatchObject({ before: "commits-as " });
  expect(pressed(["↵", "↵"], { item: "Repositories" }).state.command).toMatchObject({ before: "start acme/api " });
  expect(pressed(["↵", "j", "↵"], { item: "Stop or remove" }).act).toEqual(run("remove"));
  // Nothing mends a server that is right.
  expect(pressed(["↵", "↵"], { item: "Check" }).act).toBeUndefined();
});
