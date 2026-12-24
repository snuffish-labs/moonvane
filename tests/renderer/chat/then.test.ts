import { SAID_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { thenStarted, thenYou } from "../../../src/renderer/chat/then.js";
import type { Turn } from "../../../src/renderer/chat/turn.js";
import { textOf } from "../../../src/renderer/chat/UserMessage.js";
import { clockTime } from "../../../src/renderer/clock.js";

const at = (hour: number, minute: number, day = 23) => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(14, 0);
const ANSWERED = `You answered at ${clockTime(at(9, 34), NOW)}`;
const FILTER = "[#4211 \\[beta\\] filter](session:9f2c41d7)";
const REPORT = "[#4215 Report export](session:3b60ae15)";

/** A turn that MoonVane woke at `sent`, with these facts. */
function wake(sent: number, ...facts: string[]): Turn {
  const by = { who: "moonvane", label: "wake", wake: { at: sent, headline: "x", more: 0, sent } };
  return {
    user: {
      ...{ id: String(sent), role: "user", metadata: { [SAID_FLAG]: by } },
      parts: [{ type: "text", content: facts.join("\n") }],
    },
    rest: [],
    info: null,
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

  it("dates a fact by when its wake was sent, also when Claude Code went on in that turn the day after", () => {
    const next = wake(at(9, 36), `${answer}: allowed`);
    const wentOn = { startedAt: at(0, 28, 24), endedAt: at(0, 30, 24), end: "done" as const };
    const words = `You answered at ${clockTime(at(9, 34), at(9, 0, 24))}: allowed`;
    expect(thenYou(card, [{ ...next, info: wentOn }], at(9, 0, 24))).toBe(words);
  });

  it("says what came of the one that still waited, where the same wake says you did the other", () => {
    const both = wake(
      at(12, 41),
      `12:39 ${FILTER} put up an approval card for the person: “Bash”`,
      `12:39 ${FILTER} got the person's answer to its card: allowed`,
      `12:40 ${REPORT} ended a turn with a question in its chat: “Should I add it?”.`,
    );
    const later = [
      wake(at(12, 50), `12:44 ${REPORT} got a message from the person: “Yes.”`),
      wake(at(15, 1), `15:00 ${REPORT} got a message from the person: “And bump the version.”`),
    ];
    const words = `You replied at ${clockTime(at(12, 44), NOW)}`;
    expect(thenYou(both, later, NOW)).toBe(words);
    const all = wake(at(12, 45), ...[both, later[0]].map((t) => (t ? textOf(t.user as UIMessage) : "")));
    expect(thenYou(all, later.slice(1), NOW)).toBeUndefined();
  });

  it.each(["ended a turn.", "reported that it is done.", "stopped: its process ended.", "put up a question card"])(
    "takes no later message for the reply once its session %s",
    (went) => {
      const later = wake(at(15, 1), `12:55 ${REPORT} ${went}`, `15:00 ${REPORT} got a message from the person: “Hi”`);
      expect(thenYou(asked, [later], NOW)).toBeUndefined();
    },
  );

  it.each(["ended a turn.", "stopped: its process ended."])(
    "goes past a card that closed without you, as its session %s",
    (went) => {
      const both = wake(
        at(12, 41),
        `12:38 ${FILTER} put up an approval card for the person: “Bash”`,
        `12:39 ${FILTER} ${went}`,
        `12:40 ${REPORT} ended a turn with a question in its chat: “Should I add it?”.`,
      );
      const later = wake(at(12, 50), `12:44 ${REPORT} got a message from the person: “Yes.”`);
      expect(thenYou(both, [later], NOW)).toBe(`You replied at ${clockTime(at(12, 44), NOW)}`);
    },
  );

  it("says what you picked on a screen that stayed after its turn", () => {
    const screen = wake(at(9, 30), `09:30 ${FILTER} put up a screen for the person: “Which?”`);
    const next = wake(at(9, 36), `09:31 ${FILTER} ended a turn.`, `${answer}: “The left one”`);
    expect(thenYou(screen, [next], NOW)).toBe(`${ANSWERED}: The left one`);
  });

  const stopped = wake(at(13, 45), `13:45 ${REPORT} stopped: its process ended. “exit code 1” It was 14 turns in.`);
  const runs = `13:47 ${REPORT} runs again: the person started it.`;

  it("says when you started one that stopped again, unless something in the same wake asked you", () => {
    const next = wake(at(14, 17), runs, `14:16 ${REPORT} ended a turn.`);
    const words = `You started it again at ${clockTime(at(13, 47), NOW)}`;
    expect(thenYou(stopped, [next], NOW)).toBe(words);
    const both = wake(at(13, 45), ...[stopped, card].map((t) => (t.user ? textOf(t.user) : "")));
    expect(thenYou(both, [wake(at(14, 17), runs, `${answer}: allowed`)], NOW)).toBe(`${ANSWERED}: allowed`);
  });

  it.each([
    ["nothing came yet", []],
    [
      "a wake from before that was told has what it did next",
      [`14:16 ${REPORT} ended a turn.`, `15:00 ${REPORT} runs again`],
    ],
  ])("says nothing of one that stopped where %s", (_, facts) => {
    expect(thenYou(stopped, [wake(at(15, 1), ...facts)], NOW)).toBeUndefined();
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

describe("when the session you started in a turn left the queue", () => {
  /** You start `sessions` in a turn that ended at 14:08, and one of them has to wait. */
  function starting(...sessions: string[]): Turn {
    const said = sessions.map((name) => ({ name, id: "9f2c41d7", queued: "It starts once …" }));
    const call = { id: "s", name: "mcp__moonvane-coordinator__start_sessions", arguments: "", input: { sessions } };
    return {
      user: { id: "u", role: "user", parts: [{ type: "text", content: "Fix the build." }] },
      rest: [
        {
          ...{ id: "a", role: "assistant" },
          parts: [
            { type: "tool-call", state: "input-complete", ...call },
            { type: "tool-result", toolCallId: "s", state: "complete", content: JSON.stringify({ sessions: said }) },
          ],
        },
      ],
      info: { startedAt: at(14, 7), endedAt: at(14, 8), end: "done" },
    };
  }
  const left = `${FILTER} started: it was its turn in the queue.`;
  const next = at(8, 5, 24);

  it("says only the time where that was on the turn's own day, which its row has", () => {
    const later = [wake(at(14, 9), `14:09 ${FILTER} ended a turn.`), wake(next, `2026-12-23 14:11 ${left}`)];
    expect(thenStarted(starting("a"), later, next)).toBe(`started at ${clockTime(at(14, 11), at(14, 11))}`);
  });

  it("says the day where it was another", () => {
    const now = at(9, 0, 25);
    expect(thenStarted(starting("a"), [wake(next, `08:05 ${left}`)], now)).toBe(`started at ${clockTime(next, now)}`);
  });

  it("says nothing while it waits, and nothing of more than one", () => {
    expect(thenStarted(starting("a"), [wake(next, `08:05 ${REPORT} started: it was its turn`)], next)).toBeUndefined();
    expect(thenStarted(starting("a", "b"), [wake(next, `08:05 ${left}`)], next)).toBeUndefined();
  });
});
