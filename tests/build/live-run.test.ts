import { expect, it } from "vitest";
import { type Note, table, turnsOf } from "../../scripts/live-run.ts";

const usage = (inputTokens: number, cacheReadInputTokens: number) => ({
  sonnet: { inputTokens, cacheCreationInputTokens: 0, cacheReadInputTokens, outputTokens: inputTokens },
});
const NOTES: Note[] = [
  { at: 0, kind: "start" },
  { at: 1000, kind: "said" },
  { at: 3500, kind: "text" },
  { at: 3600, kind: "tool", id: "a", name: "Read", input: {} },
  { at: 3700, kind: "tool", id: "b", name: "Edit", input: {} },
  { at: 3800, kind: "failed", id: "b" },
  { at: 4000, kind: "result", error: false, words: "ok", turns: 2, usd: 0.25, modelUsage: usage(2, 1000) },
  { at: 5000, kind: "said" },
  { at: 6000, kind: "text" },
  { at: 6100, kind: "result", error: false, words: "done", turns: 1, usd: 0.35, modelUsage: usage(5, 3000) },
];

it("counts what each message cost on top of the ones before, and only the tools that worked", () => {
  const [first, second] = turnsOf(NOTES);
  expect(first).toMatchObject({ inputTokens: 2, cacheReadInputTokens: 1000, turns: 2, firstTextMs: 2500, words: "ok" });
  expect(first?.tools.map(({ name }) => name)).toEqual(["Read"]);
  expect(second).toMatchObject({ inputTokens: 3, cacheReadInputTokens: 2000, turns: 1, firstTextMs: 1000 });
  expect(second?.usd).toBeCloseTo(0.1);
});

it("says why Claude Code stopped, and doesn't count it as an answer", () => {
  const stopped: Note = {
    at: 1,
    kind: "result",
    error: true,
    words: "Not logged in",
    turns: 1,
    usd: 0,
    modelUsage: {},
  };
  expect(() => turnsOf([stopped])).toThrow("Claude Code stopped: Not logged in");
});

it("has a message's plain runs above those through the app", () => {
  const [turn] = turnsOf(NOTES);
  if (!turn) throw new Error("The notes hold a turn");
  const rows = table([
    { row: "One word", way: "app", run: 1, turn, right: false },
    { row: "One word", way: "plain", run: 1, turn, right: true },
  ]).split("\n");
  expect(rows.map((line) => line.trim().split(/ {2,}/))).toEqual([
    ["Input", "Written", "Read", "Output", "Turns", "Cost", "First words", "Right"],
    ["One word, 1", "Plain", "2", "0", "1,000", "2", "2", "$0.2500", "2.5 s", "Yes"],
    ["One word, 1", "MoonVane", "2", "0", "1,000", "2", "2", "$0.2500", "2.5 s", "No"],
  ]);
});
