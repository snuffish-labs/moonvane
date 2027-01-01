import type { Card, WaitingSurface } from "@moonvane/core/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NeedsYou, type QueueReplyMsg } from "../../../src/main/needs-you/needs-you.js";
import { phoneSends } from "../../../src/main/phone/phone-sends.js";

const approval: Card = { id: "c1", kind: "approval", tool: "Bash", detail: "git push", rule: "Bash(git push)" };
const options = [
  { label: "All", description: "As you left it" },
  { label: "None", description: "As today" },
];
const question: Card = {
  id: "c2",
  kind: "question",
  questions: [
    { question: "Which filters stay?", header: "Filters", multiSelect: false, options },
    { question: "Which pages?", header: "Pages", multiSelect: true, options },
  ],
};
const surface: WaitingSurface = {
  ...{ id: "layout", title: "Which layout?", slot: "stage", asker: "Main", confidence: null, recommended: null },
  choices: [{ id: "a", title: "Compact" }],
  multi: false,
  openedAt: 1,
};

/** What each session got, in order. */
let got: [string, QueueReplyMsg | string][];
let queue: NeedsYou;
let sends: ReturnType<typeof phoneSends>;
beforeEach(() => {
  vi.useFakeTimers();
  got = [];
  queue = new NeedsYou(
    { changed: () => undefined, earlierChanged: () => undefined, unsent: () => undefined },
    (session, msg) => {
      got.push([session, msg]);
      queue.onHostMessage(session, { type: msg.type === "answer" ? "card-closed" : "surface-closed", id: msg.id });
      return true;
    },
    () => ({ outboxMs: 8000, screens: true, order: "oldest" }),
    {
      file: "/nowhere/history.json",
      sessionMeta: () => ({ sessionName: "", cwd: "", claudeSession: null }),
      onError: () => undefined,
    },
  );
  sends = phoneSends({
    needsYou: queue,
    sessionOf: (link) => (link === "gone" ? null : link),
    write: (session, text) => {
      if (session === "stopped") return "It doesn't run.";
      got.push([session, text]);
      return null;
    },
  });
});
afterEach(() => vi.useRealTimers());

const answer = (card: string, given: unknown, session = "1") =>
  sends["/api/answer"]({ session, card, answer: given })?.status ?? "done";

it("gives each kind of answer to its session once, after the time to undo it", () => {
  queue.onHostMessage("1", { type: "cards", cards: [approval, question] });
  queue.onHostMessage("1", { type: "surface", surface });
  const answers = { "Which filters stay?": "All", "Which pages?": "All, None" };
  expect(answer("c1", { decision: "deny", note: "Not yet" })).toBe("done");
  expect(answer("c2", { answers: { ...answers, more: "dropped" } })).toBe("done");
  expect(answer("layout", { pick: "a" })).toBe("done");
  expect(answer("c1", { decision: "allow" })).toBe(409);
  expect(got).toEqual([]);
  vi.advanceTimersByTime(8000);
  expect(got).toEqual([
    ["1", { type: "answer", id: "c1", answer: { decision: "deny", note: "Not yet" } }],
    ["1", { type: "answer", id: "c2", answer: { answers } }],
    ["1", { type: "surface-reply", id: "layout", reply: 'reply "layout" { pick "a" }' }],
  ]);
});

it("takes an answer back until it has left, in the session it was for", () => {
  for (const id of ["1", "2"]) queue.onHostMessage(id, { type: "surface", surface });
  answer("layout", { pick: "a" }, "1");
  answer("layout", { pick: "a" }, "2");
  expect(sends["/api/undo"]({ session: "2", card: "layout" })).toBeNull();
  vi.advanceTimersByTime(8000);
  expect(got.map(([session]) => session)).toEqual(["1"]);
  expect(queue.waiting.map((w) => w.sessionId)).toEqual(["2"]);
  expect(sends["/api/undo"]({ session: "1", card: "layout" })?.why).toBe("Too late to undo: that answer has left.");
});

it("refuses an answer to a card that was answered on the computer meanwhile, and says so", () => {
  queue.onHostMessage("1", { type: "card", card: approval });
  queue.answer("1", { type: "answer", id: "c1", answer: { decision: "allow" } });
  const refused = sends["/api/answer"]({ session: "1", card: "c1", answer: { decision: "deny" } });
  expect(refused).toMatchObject({ status: 409, why: expect.stringContaining("This no longer waits") });
  expect(got).toHaveLength(1);
  expect(answer("c1", { decision: "allow" }, "gone")).toBe(409);
  expect(sends["/api/undo"]({ session: "gone", card: "c1" })?.status).toBe(409);
});

it("refuses Always, trust and whatever else a card's page doesn't offer", () => {
  const trust = {
    id: "t",
    kind: "trust",
    cwd: "/w",
    settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
  };
  const compact = { id: "h", kind: "compact" } as Card;
  queue.onHostMessage("1", { type: "cards", cards: [approval, question, trust as Card, compact] });
  queue.onHostMessage("1", { type: "surface", surface });
  queue.onHostMessage("1", { type: "surface", surface: { ...surface, id: "many", multi: true } });
  const refused: [string, unknown][] = [
    ["c1", { decision: "always" }],
    ["c1", { trusted: true }],
    ["c1", { decision: "deny", note: 5 }],
    ["c1", null],
    ["c2", { answers: { "Which filters stay?": "All" } }],
    ["c2", { answers: { "Which filters stay?": "All", "Which pages?": " " } }],
    ["t", { trusted: true }],
    ["t", { trusted: true, remember: true }],
    ["t", { decision: "allow" }],
    ["h", { compact: true }],
    ["layout", { pick: "b" }],
    ["layout", { pick: 'a" } reply "x" { pick "a' }],
    ["many", { pick: "a" }],
  ];
  for (const [card, given] of refused) expect([card, given, answer(card, given)]).toEqual([card, given, 400]);
  for (const sent of [null, "x", { session: 1, card: "c1" }]) expect(sends["/api/answer"](sent)?.status).toBe(400);
  vi.advanceTimersByTime(8000);
  expect(got).toEqual([]);
});

it("gives a session your message as you wrote it, and refuses one it can't take", () => {
  const write = (session: string, text: unknown) => sends["/api/message"]({ session, text });
  expect(write("1", " Then this\n")).toBeNull();
  expect(got).toEqual([["1", " Then this\n"]]);
  expect(write("stopped", "Hi")).toMatchObject({ status: 409, why: expect.stringContaining("doesn't run") });
  expect(write("1", " ")?.status).toBe(400);
  expect(write("1", "x".repeat(20_001))?.status).toBe(400);
  expect(got).toHaveLength(1);
});

it("puts away a server notice, and refuses one that is gone or unreadable", () => {
  const dismissed: string[] = [];
  const withDismiss = phoneSends({
    needsYou: queue,
    sessionOf: () => null,
    write: () => null,
    dismiss: (card) => {
      if (card !== "server-disk") return "This is no longer waiting.";
      dismissed.push(card);
      return null;
    },
  });
  expect(withDismiss["/api/dismiss"]({ card: "server-disk" })).toBeNull();
  expect(dismissed).toEqual(["server-disk"]);
  expect(withDismiss["/api/dismiss"]({ card: "gone" })).toMatchObject({
    status: 409,
    why: "This is no longer waiting.",
  });
  for (const bad of [null, {}, { card: 42 }]) expect(withDismiss["/api/dismiss"](bad)?.status).toBe(400);
  // Without a dismiss handler (Mac's phone page), it refuses cleanly.
  expect(sends["/api/dismiss"]({ card: "server-disk" })?.status).toBe(409);
});
