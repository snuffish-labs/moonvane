// What each key does in the full-screen view.
import { expect, it } from "vitest";
import { press } from "../../src/server/view/keys.js";
import { type Data, type Model, type State, settled } from "../../src/server/view/model.js";
import type { Key } from "../../src/server/view/terminal.js";
import { DATA, modelOf, statusOf } from "./view-example.js";

const NAMED: Record<string, Key> = {
  "↵": { name: "return", sequence: "\r" },
  // As Node tells it: as if alt were down.
  esc: { name: "escape", sequence: "\x1b", meta: true },
  "⇥": { name: "tab" },
  "↑": { name: "up" },
  "↓": { name: "down" },
  "←": { name: "left" },
  "→": { name: "right" },
  "⌫": { name: "backspace" },
};

/** Presses `keys` one after another, a string as its letters. Gives the last act and what is chosen then. */
function pressed(keys: string[], state: Partial<State> = {}, data: Partial<Data> = {}, columns = 100) {
  let model: Model = modelOf(state, data, columns);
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
  expect(pressed(["j", "↓", "k"]).state.item).toBe("Devices");
  expect(pressed(["k"]).state.item).toBe("Sessions");
  expect(pressed(["↵", "j"]).state).toMatchObject({ inside: true, session: "2" });
  expect(pressed(["↵", "j", "esc"]).state).toMatchObject({ inside: false, session: "2" });
  expect(pressed(["v"]).state).toMatchObject({ inside: true, reading: 0 });
  expect(pressed(["v", "j", "esc"]).state).toMatchObject({ inside: true, reading: null });
  // An item with nothing in it can't be gone into.
  expect(pressed(["↵"], { item: "Update" }, { versions: null }).state.inside).toBe(false);
});

it("takes a phone off only once its word has stood on the command line", () => {
  const phone = pressed(["j", "↵", "j", "↵"]);
  expect(phone).toMatchObject({ act: undefined, state: { command: { before: "unpair 71e8" } } });
  expect(pressed(["j", "↵", "j", "↵", "↵"]).act).toEqual({ does: "run", words: ["unpair", "71e8"] });
  expect(pressed(["j", "↵", "j", "j", "j", "↵"]).act).toEqual({ does: "run", words: ["pair"] });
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

it("answers only what shows: not from the menu of a narrow terminal", () => {
  expect(pressed(["1"], {}, {}, 48).act).toBeUndefined();
  expect(pressed(["↵", "1"], {}, {}, 48).act).toMatchObject({ does: "answer" });
});

it("keeps what you write for the card you opened it for", () => {
  const { state } = pressed(["3", "Not x"], { session: "1" });
  const waits = { kind: "approval" as const, id: "newer", tool: "Bash", lines: [] };
  const data = { ...DATA, open: { id: "1", latest: null, waits } };
  expect(press({ ...modelOf(), data, state }, { name: "return" })).toEqual({ state });
  expect(settled({ data, state })).toMatchObject({
    words: null,
    note: { text: expect.stringMatching(/sent: Not x$/) },
  });
  expect(settled({ data: DATA, state })).toEqual(state);
  // While the chosen session's card isn't heard of yet, nothing says that it is gone.
  expect(settled({ data: { ...DATA, open: null }, state })).toEqual(state);
});

it("chooses one that waits for you from the menu, and leaves you where you are inside", () => {
  expect(settled(modelOf({ session: "2" })).session).toBe("1");
  expect(settled(modelOf({ session: "2", inside: true })).session).toBe("2");
  expect(settled(modelOf({ session: "gone", inside: true })).session).toBe("1");
});

it("writes only letters, and scrolls no further than the end", () => {
  const typed = pressed(["3", "ab"]).state;
  for (const key of [
    { name: "up", sequence: "\x1b[A" },
    { name: "f5", sequence: "\x1b[15~" },
  ])
    expect(press({ ...modelOf(), state: typed }, key).state.words).toMatchObject({ before: "ab", after: "" });
  const lines = Array.from({ length: 20 }, (_, i) => `step ${i}`);
  const open = { id: "1", latest: null, waits: { kind: "approval" as const, id: "a", tool: "Bash", lines } };
  const down = pressed(["v", "j".repeat(40)], {}, { open }).state.reading ?? 0;
  expect(down).toBeGreaterThan(0);
  expect(down).toBeLessThan(20);
  expect(pressed(["v", "j".repeat(40), "k"], {}, { open }).state.reading).toBe(down - 1);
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

it("gives a limit less or more with h and l, as far as there is", () => {
  const limited = (atOnce: number | null) => ({
    status: statusOf({ limits: { atOnce, hours: null, plan: 60 } }),
  });
  const at = (keys: string[], atOnce: number | null) => pressed(["↵", ...keys], { item: "Settings" }, limited(atOnce));
  expect(at(["l"], 3).act).toEqual(run("limits", "at-once", "4"));
  expect(at(["←"], 3).act).toEqual(run("limits", "at-once", "2"));
  // One that was typed, and isn't among the choices.
  expect(at(["h"], 5).act).toEqual(run("limits", "at-once", "4"));
  expect(at(["→"], 9).act).toEqual(run("limits", "at-once", "none"));
  expect(at(["l"], null)).toMatchObject({ act: undefined, state: { inside: true } });
  expect(at(["j", "h"], 3).act).toEqual(run("limits", "hours", "24"));
  expect(at(["j", "j", "h"], 3)).toMatchObject({ act: undefined, state: { inside: true } });
  expect(at(["j", "j", "l"], 3).act).toEqual(run("limits", "plan", "80"));
  expect(at(["esc"], 3).state.inside).toBe(false);
});

it("turns phone alerts on and off with h and l", () => {
  const withAlerts = (sessions: boolean, server: boolean) => ({
    status: statusOf({ alerts: { sessions, server } }),
  });
  const at = (keys: string[], sessions: boolean, server: boolean) =>
    pressed(["↵", "j", "j", "j", ...keys], { item: "Settings" }, withAlerts(sessions, server));
  expect(at(["h"], true, true).act).toEqual(run("alerts", "sessions", "off"));
  expect(at(["l"], true, true)).toMatchObject({ act: undefined, state: { inside: true } });
  expect(at(["l"], false, true).act).toEqual(run("alerts", "sessions", "on"));
  expect(at(["j", "h"], true, true).act).toEqual(run("alerts", "server", "off"));
  expect(at(["j", "l"], true, false).act).toEqual(run("alerts", "server", "on"));
});

it("writes a forget for a repository that is trusted, and for no other", () => {
  const data = { status: statusOf({ trusted: ["acme/shop-web"] }) };
  const at = (keys: string[]) => pressed(["↵", ...keys], { item: "Repositories" }, data).state.command;
  expect(at(["j", "f"])).toMatchObject({ before: "forget acme/shop-web" });
  expect(at(["f"])).toBeNull();
});

it("switches the default AI provider in Accounts with h and l", () => {
  const claudeDefault = { status: statusOf({ defaultProvider: "claude" }) };
  expect(pressed(["↵", "l"], { item: "Accounts" }, claudeDefault).act).toEqual(run("provider", "antigravity"));
  expect(pressed(["↵", "h"], { item: "Accounts" }, claudeDefault)).toMatchObject({
    act: undefined,
    state: { inside: true },
  });
  const agyDefault = { status: statusOf({ defaultProvider: "antigravity" }) };
  expect(pressed(["↵", "h"], { item: "Accounts" }, agyDefault).act).toEqual(run("provider", "claude"));
  expect(pressed(["↵", "l"], { item: "Accounts" }, agyDefault)).toMatchObject({
    act: undefined,
    state: { inside: true },
  });
});

it("does what a row says, or starts to write it", () => {
  expect(pressed(["↵", "j", "↵"], { item: "Accounts" }).act).toEqual(run("sign-in", "claude"));
  expect(pressed(["↵", "j", "j", "j", "j", "↵"], { item: "Accounts" }).state.command).toMatchObject({
    before: "commits-as ",
  });
  expect(pressed(["↵", "↵"], { item: "Repositories" }).state.command).toMatchObject({ before: "start acme/api " });
  expect(pressed(["↵", "j", "j", "↵"], { item: "Repositories" }).state.command).toMatchObject({ before: "clone " });
  expect(pressed(["↵", "j", "↵"], { item: "Stop or remove" }).act).toEqual(run("remove"));
  // Nothing mends a server that is right.
  expect(pressed(["↵", "↵"], { item: "Check" }).act).toBeUndefined();
});
