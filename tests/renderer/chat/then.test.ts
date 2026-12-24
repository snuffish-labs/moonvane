import { SAID_FLAG } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import { thenYou } from "../../../src/renderer/chat/then.js";
import type { Turn } from "../../../src/renderer/chat/turn.js";
import { clockTime } from "../../../src/renderer/clock.js";

const at = (hour: number, minute: number, day = 23) => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(14, 0);
const ANSWERED = `You answered at ${clockTime(at(9, 34), NOW)}`;
const FILTER = "[#4211 \\[beta\\] filter](session:9f2c41d7)";
const REPORT = "[#4215 Report export](session:3b60ae15)";

/** A turn that MoonVane woke at `sent`, with these facts. */
function wake(sent: number, ...facts: string[]): Turn {
  const by = { who: "moonvane", label: "wake", wake: { at: sent, headline: "x", more: 0 } };
  return {
    user: {
      ...{ id: String(sent), role: "user", metadata: { [SAID_FLAG]: by } },
      parts: [{ type: "text", content: facts.join("\n") }],
    },
    rest: [],
    info: { startedAt: sent, endedAt: sent, end: "done" },
  };
}
const card = wake(at(9, 30), `09:30 ${FILTER} put up a question card for the person: “Include it?” Options: “Yes”.`);
const asked = wake(at(12, 40), `12:40 ${REPORT} ended a turn with a question in its chat: “Should I add it?”.`);
const answer = `09:34 ${FILTER} got the person's answer to its card`;

describe("what you did about what a coordinator was woken for", () => {
  it.each([
    [`${answer}: “Include it?” “Yes”`, `${ANSWERED}: Yes`],
    [`${answer}: “Include it?” “Yes”, “And then?” “Stop, please”`, `${ANSWERED}: Yes, Stop, please`],
    [`${answer}: allowed`, `${ANSWERED}: allowed`],
  ])("says when you answered its card, and what: %s", (fact, words) => {
    expect(thenYou(card, [wake(at(9, 36), fact)], NOW)).toBe(words);
  });

  it("says when you replied to its question in the chat, not that you answered a card of it", () => {
    const later = [
      wake(at(12, 42), `12:41 ${REPORT} got the person's answer to its card: allowed`),
      wake(at(12, 50), `12:44 ${REPORT} got a message from the person: “Yes, add it.”`),
    ];
    expect(thenYou(asked, later, NOW)).toBe(`You replied at ${clockTime(at(12, 44), NOW)}`);
  });

  it("reads the day of a fact from before the day it was sent", () => {
    const next = wake(at(0, 5, 24), `2026-12-23 ${answer}: allowed`);
    expect(thenYou(card, [next], NOW)).toBe(`${ANSWERED}: allowed`);
  });

  it.each([
    ["nothing came yet", card, []],
    ["another session was answered", card, [`09:34 ${REPORT} got the person's answer to its card: allowed`]],
    ["the words stand in a quote", card, [`09:34 ${FILTER} ended a turn. Its last answer: “${answer}: allowed”.`]],
    [
      "it asked again first",
      card,
      [`09:33 ${FILTER} put up an approval card for the person: “Bash”`, `${answer}: allowed`],
    ],
    ["nothing waited for you", wake(at(9, 30), `09:30 ${FILTER} ended a turn.`), [`${answer}: allowed`]],
  ])("says nothing where %s", (_, turn, facts) => {
    expect(thenYou(turn, [wake(at(9, 40), ...facts)], NOW)).toBeUndefined();
  });

  it("takes only MoonVane's own message for a wake", () => {
    const next = wake(at(9, 36), `${answer}: allowed`);
    const typed: Turn = { ...next, user: { id: "u", role: "user", parts: next.user?.parts ?? [] } };
    expect(thenYou(card, [typed], NOW)).toBeUndefined();
  });
});
