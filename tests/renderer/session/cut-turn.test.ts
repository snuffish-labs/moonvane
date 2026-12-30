import { COMPACT_FLAG, REMOVED_FLAG, TURN_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { expect, it } from "vitest";
import { gotToItsEnd } from "../../../src/renderer/session/cut-turn.js";

const text = (content: string) => [{ type: "text" as const, content }];
const turn: UIMessage[] = [
  {
    id: "u",
    role: "user",
    parts: text("Fix it"),
    metadata: { [TURN_FLAG]: { startedAt: 1, endedAt: 2, end: "done" } },
  },
  { id: "a", role: "assistant", parts: text("Fixed.") },
];

it("takes a turn that was compacted once it was over as one that got to its end", () => {
  const compact: UIMessage = {
    id: "c",
    role: "system",
    parts: text("What was said"),
    metadata: { [COMPACT_FLAG]: {} },
  };
  expect(gotToItsEnd([...turn, compact])).toBe(true);
  expect(gotToItsEnd([turn[0] as UIMessage, compact])).toBe(false);
});

it("takes a turn as cut off when a call in it waited for your yes as MoonVane closed", () => {
  const [asked, said] = turn as [UIMessage, UIMessage];
  // As Claude Code 2.1.358 stores it.
  const content = "Tool permission request failed: AbortError: Tool permission stream closed before response received";
  const refused = { type: "tool-result" as const, toolCallId: "c", content, state: "error" as const };
  const waited: UIMessage = { ...said, parts: [refused, ...text("The connection was closed.")] };
  expect(gotToItsEnd([asked, waited])).toBe(false);
  // The turn after it is over like any other.
  expect(gotToItsEnd([asked, waited, { ...asked, id: "u2" }, { ...said, id: "a2" }])).toBe(true);
});

it("takes a turn as one that got to its end when the turn after it was removed", () => {
  const removed: UIMessage = {
    ...{ id: "r", role: "system", parts: text("Turn removed") },
    metadata: { [REMOVED_FLAG]: true },
  };
  expect(gotToItsEnd([...turn, removed])).toBe(true);
});
