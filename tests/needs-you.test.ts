import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type AnswerMsg, type Card, type HostMsg, hostMsgOf, type WaitingScreen } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerFor } from "../src/cards.js";
import { type Ask, type Closing, NeedsYou, type QueueRules, type Waiting } from "../src/needs-you.js";

const OUTBOX_MS = 8000;

/** vc's source in this workspace (or the copy VC_HOME names): the integration tests run its real Hub. */
const VC_HOME = process.env.VC_HOME
  ? resolve(process.env.VC_HOME)
  : resolve(import.meta.dirname, "..", "packages", "vc");
const vcModule = (path: string) => import(pathToFileURL(join(VC_HOME, path)).href);

const card = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: null });
const screen = (id: string, confidence: WaitingScreen["confidence"] = null, openedAt = 1): WaitingScreen => ({
  id,
  file: `${id}.html`,
  asker: "Main",
  confidence,
  openedAt,
});
const ids = (q: readonly Waiting[]) => q.map((w) => `${w.sessionId}/${w.card.id}`);

function needsYou(
  outboxMs = OUTBOX_MS,
  rules: Partial<QueueRules> = {},
  sendAnswer?: (sessionId: string, msg: AnswerMsg) => boolean,
) {
  const now: QueueRules = { outboxMs, screens: true, order: "least-sure", ...rules };
  const log: string[] = [];
  const left: [string, Closing][] = [];
  const sent: [string, AnswerMsg][] = [];
  let queue: readonly Waiting[] = [];
  let sending: readonly Waiting[] = [];
  const q = new NeedsYou(
    {
      opened: (w, first) => log.push(`+${w.sessionId}/${w.card.id}${first ? " first" : ""}`),
      closed: (w) => log.push(`-${w.sessionId}/${w.card.id}`),
      left: (w, how) => left.push([`${w.sessionId}/${w.card.id}`, how]),
      changed: (waiting, held) => {
        queue = waiting;
        sending = held;
      },
    },
    sendAnswer ??
      ((sessionId, msg) => {
        sent.push([sessionId, msg]);
        return true;
      }),
    () => now,
  );
  const openCard = (sessionId: string, id: string) => q.onHostMessage(sessionId, { type: "card", card: card(id) });
  const closeCard = (sessionId: string, id: string) => q.onHostMessage(sessionId, { type: "card-closed", id });
  return { q, log, left, sent, now, openCard, closeCard, queue: () => ids(queue), sending: () => ids(sending) };
}

describe("needs-you.ts", () => {
  it("keeps every session's cards in one queue, oldest first, and marks only the card that fills an empty queue", () => {
    const { log, queue, openCard, closeCard } = needsYou();
    openCard("s1", "x");
    openCard("s2", "y");
    openCard("s1", "z");
    expect(queue()).toEqual(["s1/x", "s2/y", "s1/z"]);
    closeCard("s1", "x");
    closeCard("s2", "y");
    closeCard("s1", "z");
    openCard("s2", "w");
    expect(log).toEqual(["+s1/x first", "+s2/y", "+s1/z", "-s1/x", "-s2/y", "-s1/z", "+s2/w first"]);
    expect(queue()).toEqual(["s2/w"]);
  });

  it("follows cards and screens full-set resets, duplicate-id idempotency, and ignores other host messages", () => {
    const { q, log, left, queue } = needsYou();
    q.onHostMessage("s1", { type: "cards", cards: [card("a")] });
    q.onHostMessage("s1", { type: "card", card: card("b") });
    // Duplicate card id in the same session is ignored.
    q.onHostMessage("s1", { type: "card", card: card("b") });
    q.onHostMessage("s1", { type: "screens", screens: [screen("s1", "low", 1)] });
    q.onHostMessage("s1", { type: "screen", screen: screen("s2", "low", 2) });
    // A screen updated in place comes again under its id: the first stays.
    q.onHostMessage("s1", { type: "screen", screen: { ...screen("s2", "low", 2), file: "renamed.html" } });
    // Cards reset drops missing cards without touching screens.
    q.onHostMessage("s1", { type: "cards", cards: [card("c")] });
    // Screens reset drops missing screens without touching cards.
    q.onHostMessage("s1", { type: "screens", screens: [screen("s2", "low", 2)] });
    // Non-card/screen host messages are ignored cleanly.
    q.onHostMessage("s1", { type: "ready" });
    q.onHostMessage("s1", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    q.onHostMessage("s1", { type: "turn" });
    q.onHostMessage("s1", { type: "idle" });
    q.onHostMessage("s1", { type: "spent", usd: 0.5 });
    q.onHostMessage("s1", { type: "phase-done" });
    q.onHostMessage("s1", { type: "trust", cwd: "/repo", fingerprint: "fp" });

    expect(queue()).toEqual(["s1/s2", "s1/c"]);
    expect(q.waiting.find((w) => w.card.id === "s2")?.card).toMatchObject({ kind: "screen", file: "s2.html" });
    expect(log).toEqual(["+s1/a first", "+s1/b", "+s1/s1", "+s1/s2", "-s1/a", "-s1/b", "+s1/c", "-s1/s1"]);
    expect(left).toEqual([
      ["s1/a", undefined],
      ["s1/b", undefined],
      ["s1/s1", undefined],
    ]);
  });

  it("puts the least sure first, then the oldest; a card that says nothing counts as medium", () => {
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue, openCard } = needsYou();
    const openScreen = (id: string, confidence: WaitingScreen["confidence"], openedAt: number) =>
      q.onHostMessage("s1", { type: "screen", screen: screen(id, confidence, openedAt) });
    openScreen("sure", "high", 1000);
    openCard("s1", "ask");
    openScreen("unsure", "low", 4000);
    openScreen("middle", "medium", 2000);
    openScreen("silent", null, 3000);
    expect(queue()).toEqual(["s1/unsure", "s1/middle", "s1/silent", "s1/ask", "s1/sure"]);
    vi.useRealTimers();
  });

  it("sorts oldest first, or leaves screens out of the queue and its alerts, as the settings say", () => {
    // Screens that stop counting close their alerts; screens that count again alert as they rejoin.
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue, log, now, openCard } = needsYou();
    const openScreen = (id: string, confidence: WaitingScreen["confidence"], openedAt: number) =>
      q.onHostMessage("s1", { type: "screen", screen: screen(id, confidence, openedAt) });
    openScreen("sure", "high", 1000);
    openCard("s1", "ask");
    openScreen("unsure", "low", 4000);
    now.order = "oldest";
    q.recount();
    expect(queue()).toEqual(["s1/sure", "s1/unsure", "s1/ask"]);
    now.screens = false;
    q.recount();
    expect(queue()).toEqual(["s1/ask"]);
    openScreen("later", "low", 6000);
    expect(log).toEqual(["+s1/sure first", "+s1/ask", "+s1/unsure", "-s1/sure", "-s1/unsure"]);
    now.screens = true;
    q.recount();
    expect(queue()).toEqual(["s1/sure", "s1/unsure", "s1/ask", "s1/later"]);
    expect(log.slice(5)).toEqual(["+s1/sure", "+s1/unsure", "+s1/later"]);
    vi.useRealTimers();
  });

  it("stamps each card with when it joined the queue", () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 16, 12) });
    try {
      const { q, openCard } = needsYou();
      openCard("s1", "x");
      vi.advanceTimersByTime(60_000);
      openCard("s1", "y");
      expect(q.waiting.map((w) => w.since)).toEqual([Date.UTC(2026, 11, 16, 12), Date.UTC(2026, 11, 16, 12, 1)]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says how each card and screen left: its answer, its cancelling, or that its session ended", () => {
    const { q, left, openCard } = needsYou();
    openCard("s1", "x");
    openCard("s1", "y");
    openCard("s1", "z");
    q.onHostMessage("s1", { type: "screen", screen: screen("scr") });
    q.onHostMessage("s1", { type: "card-closed", id: "x", outcome: { answer: { decision: "allow" } } });
    q.onHostMessage("s1", { type: "card-closed", id: "y", outcome: { cancelled: "The session was stopped." } });
    q.onSessionEnded("s1");
    expect(left).toEqual([
      ["s1/x", { answer: { decision: "allow" } }],
      ["s1/y", { cancelled: "The session was stopped." }],
      ["s1/z", "ended"],
      ["s1/scr", "ended"],
    ]);
  });

  it("keeps out of Earlier a screen that only stopped counting, or that never counted", () => {
    const { q, left, now } = needsYou();
    const openScreen = (id: string) => q.onHostMessage("s1", { type: "screen", screen: screen(id) });
    openScreen("s");
    now.screens = false;
    q.recount();
    q.onHostMessage("s1", { type: "screen-closed", id: "s", outcome: { status: "sent", choices: ["A"] } });
    now.screens = true;
    openScreen("t");
    q.onHostMessage("s1", { type: "screen-closed", id: "t", outcome: { status: "sent", choices: ["B"] } });
    expect(left).toEqual([["s1/t", { status: "sent", choices: ["B"] }]]);
  });

  it("drops a session's cards and screens when its session ends, and keeps the others", () => {
    const { q, queue, openCard } = needsYou();
    openCard("s1", "x");
    q.onHostMessage("s1", { type: "screen", screen: screen("scr") });
    openCard("s2", "y");
    q.onSessionEnded("s1");
    expect(queue()).toEqual(["s2/y"]);
    // Calling onSessionEnded again on an already-cleared session is a no-op.
    q.onSessionEnded("s1");
    expect(queue()).toEqual(["s2/y"]);
  });

  it("⌘J walks the queue from the given card, round to the oldest", () => {
    const { q, openCard } = needsYou();
    expect(q.next()).toBeUndefined();
    openCard("s1", "x");
    openCard("s2", "y");
    expect(q.next()?.card.id).toBe("x");
    expect(q.next("x")?.card.id).toBe("y");
    expect(q.next("y")?.card.id).toBe("x");
    expect(q.next("gone")?.card.id).toBe("x");
  });

  it("answers go to the card's own session, only while the card is open, and never for screens", () => {
    const { q, sent, openCard, closeCard } = needsYou();
    openCard("s2", "y");
    q.onHostMessage("s2", { type: "screen", screen: screen("scr") });
    const msg: AnswerMsg = { type: "answer", id: "y", answer: { decision: "allow" } };
    expect(q.answer("s1", msg)).toBe(false);
    expect(q.answer("s2", { type: "answer", id: "scr", answer: { decision: "allow" } })).toBe(false);
    expect(q.card("s2", "scr")).toBeUndefined();
    expect(q.answer("s2", msg)).toBe(true);
    expect(sent).toEqual([["s2", msg]]);
    expect(q.card("s2", "y")?.id).toBe("y");
    closeCard("s2", "y");
    expect(q.answer("s2", msg)).toBe(false);
  });

  it("returns false from answer when the session sender refuses the message", () => {
    const { q, openCard } = needsYou(OUTBOX_MS, {}, () => false);
    openCard("s1", "y");
    expect(q.answer("s1", { type: "answer", id: "y", answer: { decision: "allow" } })).toBe(false);
  });
});

describe("the outbox", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const msg = (id: string): AnswerMsg => ({ type: "answer", id, answer: { decision: "allow" } });
  function held(outboxMs = OUTBOX_MS) {
    vi.useFakeTimers();
    const n = needsYou(outboxMs);
    n.openCard("s1", "x");
    n.openCard("s1", "y");
    return n;
  }

  it("holds an answer 8s with its card out of the waiting list, then sends it", () => {
    const { q, sent, queue, sending } = held();
    expect(q.hold("s1", msg("x"))).toBe(OUTBOX_MS);
    expect([queue(), sending()]).toEqual([["s1/y"], ["s1/x"]]);
    expect(q.next()?.card.id).toBe("y");
    vi.advanceTimersByTime(OUTBOX_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([["s1", msg("x")]]);
    expect(sending()).toEqual([]);
  });

  it("sends at once, with no undo, when the undo window is off", () => {
    const { q, sent, sending } = held(0);
    expect(q.hold("s1", msg("x"))).toBe(0);
    expect(q.hold("s1", msg("x"))).toBeNull();
    vi.advanceTimersByTime(0);
    expect(sent).toEqual([["s1", msg("x")]]);
    expect(sending()).toEqual([]);
    expect(q.undo("x")).toBe(false);
  });

  it("takes an answer back before it leaves, and not after", () => {
    const { q, sent, queue } = held();
    q.hold("s1", msg("x"));
    expect(q.undo("x")).toBe(true);
    expect(queue()).toEqual(["s1/x", "s1/y"]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(sent).toEqual([]);
    q.hold("s1", msg("x"));
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(q.undo("x")).toBe(false);
  });

  it("refuses a card that no longer waits or a screen, and drops a held answer whose card closes", () => {
    const { q, sent, sending, closeCard } = held();
    q.onHostMessage("s1", { type: "screen", screen: screen("scr") });
    expect(q.hold("s1", msg("gone"))).toBeNull();
    expect(q.hold("s2", msg("x"))).toBeNull();
    expect(q.hold("s1", msg("scr"))).toBeNull();
    q.hold("s1", msg("x"));
    closeCard("s1", "x");
    expect(sending()).toEqual([]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(sent).toEqual([]);
  });

  it("sends what is held at once for quitting, and waits until the sessions have closed those cards", async () => {
    const { q, sent, closeCard } = held();
    q.hold("s1", msg("x"));
    let done = false;
    const flushed = q.flush(3000).then(() => {
      done = true;
    });
    expect(sent).toEqual([["s1", msg("x")]]);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(false);
    closeCard("s1", "x");
    await vi.advanceTimersByTimeAsync(100);
    await flushed;
    expect(done).toBe(true);
  });

  it("sends one session's held answers at once for archiving it, and holds the others'", async () => {
    const { q, sent, openCard, closeCard } = held();
    openCard("s2", "z");
    q.hold("s1", msg("x"));
    q.hold("s2", msg("z"));
    const flushed = q.flush(3000, "s1");
    expect(sent).toEqual([["s1", msg("x")]]);
    closeCard("s1", "x");
    await vi.advanceTimersByTimeAsync(100);
    await flushed;
    expect(q.sending.map((w) => w.card.id)).toEqual(["z"]);
  });

  it("gives up waiting on a session that doesn't close the card", async () => {
    const { q } = held();
    q.hold("s1", msg("x"));
    const flushed = q.flush(3000);
    await vi.advanceTimersByTimeAsync(3100);
    await expect(flushed).resolves.toBeUndefined();
  });
});

// vc's own types are not visible from here; the shapes used are the few calls below.
type VcHub = {
  cards: { cards(): Card[]; canUseTool(tool: string, input: unknown, opts: unknown): Promise<unknown> };
  connect(client: { send(m: unknown): void }): void;
  disconnect(client: { send(m: unknown): void }): void;
};

describe("needs-you.ts against vc's real Hub over its host port", () => {
  async function session() {
    const { Hub } = await vcModule("src/server/session/hub.ts");
    const { SessionFiles } = await vcModule("src/server/session/session-files.ts");
    const { connectHostPort } = await vcModule("src/server/host-port.ts");
    const root = mkdtempSync(join(tmpdir(), "kladler-test-"));
    const hub: VcHub = new Hub({
      files: new SessionFiles(root, "app-session"),
      context: { cwd: "/repo", forkOf: null, sessionId: null },
      screenUrl: (id: string) => id,
      graceMs: 30,
    });
    const opened: Ask[] = [];
    const left: [string, Closing][] = [];
    let toHost: ((e: { data: unknown }) => void) | undefined;
    const queue = new NeedsYou(
      {
        opened: (w) => opened.push(w.card),
        closed: () => {},
        left: (w, how) => left.push([w.card.id, how]),
        changed: () => {},
      },
      (_sessionId, msg) => {
        if (!toHost) return false;
        toHost({ data: structuredClone(msg) });
        return true;
      },
      () => ({ outboxMs: OUTBOX_MS, screens: true, order: "least-sure" }),
    );
    connectHostPort(
      hub,
      {
        postMessage: (raw: HostMsg) => {
          const parsed = hostMsgOf(structuredClone(raw));
          if (parsed) queue.onHostMessage("s1", parsed);
        },
        on: (_event: "message", fn: (e: { data: unknown }) => void) => {
          toHost = fn;
        },
      },
      () => {},
    );
    return { hub, queue, opened, left };
  }

  const ask = (hub: VcHub) =>
    hub.cards.canUseTool(
      "AskUserQuestion",
      {
        questions: [
          {
            question: "Which layout?",
            header: "Layout",
            multiSelect: false,
            options: [
              { label: "Rail left", description: "" },
              { label: "Rail right", description: "" },
            ],
          },
        ],
      },
      { signal: new AbortController().signal, toolUseID: "t" },
    );

  it("answers a question card from the main process, and hears the answer the session took", async () => {
    const s = await session();
    const result = ask(s.hub);
    await expect.poll(() => s.opened.length).toBe(1);
    const first = s.opened[0];
    const msg = first ? answerFor(first, 1) : null;
    expect(msg && s.queue.answer("s1", msg)).toBe(true);
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail right" } },
    });
    await expect.poll(() => s.left).toEqual([[first?.id, { answer: { answers: { "Which layout?": "Rail right" } } }]]);
  });

  it("keeps a card open while only the main process is connected (window closed or hidden)", async () => {
    const s = await session();
    const tab = { send: () => {} };
    s.hub.connect(tab);
    let settled = false;
    const result = ask(s.hub).then((r) => {
      settled = true;
      return r;
    });
    await expect.poll(() => s.queue.waiting.length).toBe(1);
    s.hub.disconnect(tab);
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
    const open = s.queue.waiting[0]?.card;
    const msg = open ? answerFor(open, 0) : null;
    if (msg) s.queue.answer("s1", msg);
    expect(await result).toMatchObject({ behavior: "allow" });
  });
});
