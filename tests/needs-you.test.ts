import type { Card, MainMsg } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardPort, Closing } from "../src/card-watcher.js";
import { NeedsYou, type QueueRules, type Waiting } from "../src/needs-you.js";

const OUTBOX_MS = 8000;

/** A session's utilityProcess, driven by hand. */
class FakePort implements CardPort {
  sent: MainMsg[] = [];
  private handlers: Record<string, ((d?: unknown) => void)[]> = {};
  postMessage(msg: MainMsg) {
    this.sent.push(msg);
  }
  on(event: string, fn: (d?: unknown) => void) {
    const list = this.handlers[event] ?? [];
    list.push(fn);
    this.handlers[event] = list;
  }
  emit(event: string, d?: unknown) {
    for (const fn of this.handlers[event] ?? []) fn(d);
  }
  card(id: string) {
    this.emit("message", { type: "card", card: card(id) });
  }
  closed(id: string) {
    this.emit("message", { type: "card-closed", id });
  }
}

const card = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: null });
const ids = (q: readonly Waiting[]) => q.map((w) => `${w.sessionId}/${w.card.id}`);

function needsYou(outboxMs = OUTBOX_MS, rules: Partial<QueueRules> = {}) {
  const now: QueueRules = { outboxMs, screens: true, order: "least-sure", ...rules };
  const log: string[] = [];
  const bad: string[] = [];
  const left: [string, Closing][] = [];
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
    (sessionId) => bad.push(sessionId),
    () => now,
  );
  return { q, log, left, now, bad, queue: () => ids(queue), sending: () => ids(sending) };
}

describe("needs-you.ts", () => {
  it("keeps every session's cards in one queue, oldest first, and marks only the card that fills an empty queue", () => {
    const { q, log, queue } = needsYou();
    const a = new FakePort();
    const b = new FakePort();
    q.watch("s1", a);
    q.watch("s2", b);
    a.card("x");
    b.card("y");
    a.card("z");
    expect(queue()).toEqual(["s1/x", "s2/y", "s1/z"]);
    a.closed("x");
    b.closed("y");
    a.closed("z");
    b.card("w");
    expect(log).toEqual(["+s1/x first", "+s2/y", "+s1/z", "-s1/x", "-s2/y", "-s1/z", "+s2/w first"]);
    expect(queue()).toEqual(["s2/w"]);
  });

  it("puts the least sure first, then the oldest; a card that says nothing counts as medium", () => {
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue } = needsYou();
    const a = new FakePort();
    q.watch("s1", a);
    const screen = (id: string, confidence: string | null, openedAt: number) =>
      a.emit("message", { type: "screen", screen: { id, file: `${id}.html`, asker: "Main", confidence, openedAt } });
    screen("sure", "high", 1000);
    a.card("ask");
    screen("unsure", "low", 4000);
    screen("middle", "medium", 2000);
    screen("silent", null, 3000);
    expect(queue()).toEqual(["s1/unsure", "s1/middle", "s1/silent", "s1/ask", "s1/sure"]);
    vi.useRealTimers();
  });

  it("sorts oldest first, or leaves screens out of the queue and its alerts, as the settings say", () => {
    // Screens that stop counting close their alerts; screens that count again alert as they rejoin.
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue, log, now } = needsYou();
    const a = new FakePort();
    q.watch("s1", a);
    const screen = (id: string, confidence: string, openedAt: number) =>
      a.emit("message", { type: "screen", screen: { id, file: `${id}.html`, asker: "Main", confidence, openedAt } });
    screen("sure", "high", 1000);
    a.card("ask");
    screen("unsure", "low", 4000);
    now.order = "oldest";
    q.recount();
    expect(queue()).toEqual(["s1/sure", "s1/unsure", "s1/ask"]);
    now.screens = false;
    q.recount();
    expect(queue()).toEqual(["s1/ask"]);
    screen("later", "low", 6000);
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
      const { q } = needsYou();
      const a = new FakePort();
      q.watch("s1", a);
      a.card("x");
      vi.advanceTimersByTime(60_000);
      a.card("y");
      expect(q.waiting.map((w) => w.since)).toEqual([Date.UTC(2026, 11, 16, 12), Date.UTC(2026, 11, 16, 12, 1)]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says how each card left: its answer, its cancelling, or nothing when its session ended", () => {
    const { q, left } = needsYou();
    const a = new FakePort();
    q.watch("s1", a);
    a.card("x");
    a.card("y");
    a.card("z");
    a.emit("message", { type: "card-closed", id: "x", outcome: { answer: { decision: "allow" } } });
    a.emit("message", { type: "card-closed", id: "y", outcome: { cancelled: "The session was stopped." } });
    a.emit("exit");
    expect(left).toEqual([
      ["s1/x", { answer: { decision: "allow" } }],
      ["s1/y", { cancelled: "The session was stopped." }],
      ["s1/z", undefined],
    ]);
  });

  it("keeps out of Earlier a screen that only stopped counting, or that never counted", () => {
    const { q, left, now } = needsYou();
    const a = new FakePort();
    q.watch("s1", a);
    const screen = (id: string) =>
      a.emit("message", {
        type: "screen",
        screen: { id, file: `${id}.html`, asker: "Main", confidence: null, openedAt: 1 },
      });
    screen("s");
    now.screens = false;
    q.recount();
    a.emit("message", { type: "screen-closed", id: "s", outcome: { status: "sent", choices: ["A"] } });
    now.screens = true;
    screen("t");
    a.emit("message", { type: "screen-closed", id: "t", outcome: { status: "sent", choices: ["B"] } });
    expect(left).toEqual([["s1/t", { status: "sent", choices: ["B"] }]]);
  });

  it("drops a session's cards when its process exits, and keeps the others", () => {
    const { q, queue } = needsYou();
    const a = new FakePort();
    const b = new FakePort();
    q.watch("s1", a);
    q.watch("s2", b);
    a.card("x");
    b.card("y");
    a.emit("exit");
    expect(queue()).toEqual(["s2/y"]);
  });

  it("a restart under the same id replaces the old process: its cards leave, and its later messages count for nothing", () => {
    const { q, queue, bad } = needsYou();
    const old = new FakePort();
    q.watch("s1", old);
    old.card("x");
    const fresh = new FakePort();
    q.watch("s1", fresh);
    expect(queue()).toEqual([]);
    old.card("stale");
    old.emit("message", "not a message");
    fresh.card("y");
    expect(queue()).toEqual(["s1/y"]);
    expect(bad).toEqual([]);
    fresh.emit("message", "not a message");
    expect(bad).toEqual(["s1"]);
  });

  it("⌘J walks the queue from the given card, round to the oldest", () => {
    const { q } = needsYou();
    const a = new FakePort();
    const b = new FakePort();
    q.watch("s1", a);
    q.watch("s2", b);
    expect(q.next()).toBeUndefined();
    a.card("x");
    b.card("y");
    expect(q.next()?.card.id).toBe("x");
    expect(q.next("x")?.card.id).toBe("y");
    expect(q.next("y")?.card.id).toBe("x");
    expect(q.next("gone")?.card.id).toBe("x");
  });

  it("answers go to the card's own session, and only while the card is open", () => {
    const { q } = needsYou();
    const a = new FakePort();
    const b = new FakePort();
    q.watch("s1", a);
    q.watch("s2", b);
    b.card("y");
    const msg = { type: "answer" as const, id: "y", answer: { decision: "allow" as const } };
    expect(q.answer("s1", msg)).toBe(false);
    expect(q.answer("s2", msg)).toBe(true);
    expect(b.sent).toEqual([msg]);
    expect(a.sent).toEqual([]);
    expect(q.card("s2", "y")?.id).toBe("y");
    b.closed("y");
    expect(q.answer("s2", msg)).toBe(false);
  });
});

describe("the outbox", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const msg = (id: string) => ({ type: "answer" as const, id, answer: { decision: "allow" as const } });
  function held(outboxMs = OUTBOX_MS) {
    vi.useFakeTimers();
    const n = needsYou(outboxMs);
    const port = new FakePort();
    n.q.watch("s1", port);
    port.card("x");
    port.card("y");
    return { ...n, port };
  }

  it("holds an answer 8s with its card out of the waiting list, then sends it", () => {
    const { q, port, queue, sending } = held();
    expect(q.hold("s1", msg("x"))).toBe(OUTBOX_MS);
    expect([queue(), sending()]).toEqual([["s1/y"], ["s1/x"]]);
    expect(q.next()?.card.id).toBe("y");
    vi.advanceTimersByTime(OUTBOX_MS - 1);
    expect(port.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(port.sent).toEqual([msg("x")]);
    expect(sending()).toEqual([]);
  });

  it("sends at once, with no undo, when the undo window is off", () => {
    const { q, port, sending } = held(0);
    expect(q.hold("s1", msg("x"))).toBe(0);
    expect(q.hold("s1", msg("x"))).toBeNull();
    vi.advanceTimersByTime(0);
    expect(port.sent).toEqual([msg("x")]);
    expect(sending()).toEqual([]);
    expect(q.undo("x")).toBe(false);
  });

  it("takes an answer back before it leaves, and not after", () => {
    const { q, port, queue } = held();
    q.hold("s1", msg("x"));
    expect(q.undo("x")).toBe(true);
    expect(queue()).toEqual(["s1/x", "s1/y"]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(port.sent).toEqual([]);
    q.hold("s1", msg("x"));
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(q.undo("x")).toBe(false);
  });

  it("refuses a card that no longer waits, and drops a held answer whose card closes", () => {
    const { q, port, sending } = held();
    expect(q.hold("s1", msg("gone"))).toBeNull();
    expect(q.hold("s2", msg("x"))).toBeNull();
    q.hold("s1", msg("x"));
    port.closed("x");
    expect(sending()).toEqual([]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(port.sent).toEqual([]);
  });

  it("sends what is held at once for quitting, and waits until the sessions have closed those cards", async () => {
    const { q, port } = held();
    q.hold("s1", msg("x"));
    let done = false;
    const flushed = q.flush(3000).then(() => {
      done = true;
    });
    expect(port.sent).toEqual([msg("x")]);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(false);
    port.closed("x");
    await vi.advanceTimersByTimeAsync(100);
    await flushed;
    expect(done).toBe(true);
  });

  it("sends one session's held answers at once for archiving it, and holds the others'", async () => {
    const { q, port } = held();
    const other = new FakePort();
    q.watch("s2", other);
    other.card("z");
    q.hold("s1", msg("x"));
    q.hold("s2", msg("z"));
    const flushed = q.flush(3000, "s1");
    expect([port.sent, other.sent]).toEqual([[msg("x")], []]);
    port.closed("x");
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
