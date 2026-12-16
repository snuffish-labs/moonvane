import type { Card, MainMsg } from "@kladler/core/protocol";
import { describe, expect, it } from "vitest";
import type { CardPort } from "../src/card-watcher.js";
import { NeedsYou, type Waiting } from "../src/needs-you.js";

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

function needsYou() {
  const log: string[] = [];
  const bad: string[] = [];
  let queue: readonly Waiting[] = [];
  const q = new NeedsYou(
    {
      opened: (w, first) => log.push(`+${w.sessionId}/${w.card.id}${first ? " first" : ""}`),
      closed: (w) => log.push(`-${w.sessionId}/${w.card.id}`),
      changed: (next) => {
        queue = next;
      },
    },
    (sessionId) => bad.push(sessionId),
  );
  return { q, log, bad, queue: () => ids(queue) };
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
