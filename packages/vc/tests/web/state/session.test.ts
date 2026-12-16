// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Session } from "../../../src/web/state/session";

class FakeWS {
  static OPEN = 1;
  static all: FakeWS[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor() {
    FakeWS.all.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = FakeWS.OPEN;
    this.onopen?.();
  }
  receive(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

const hello = (threadId: string) => ({ type: "hello", threadId, messages: [], cards: [] });

beforeEach(() => {
  FakeWS.all = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("src/web/state/session.ts", () => {
  it("reduces what the session sends into a new snapshot and tells its subscribers", () => {
    const s = new Session(() => new FakeWS());
    const seen = vi.fn();
    s.subscribe(seen);
    s.open();
    const ws = FakeWS.all[0];
    if (!ws) throw new Error("no socket");
    ws.open();
    const before = s.getSnapshot();
    ws.receive(hello("t1"));
    expect(s.getSnapshot()).not.toBe(before);
    expect(s.getSnapshot().state.threadId).toBe("t1");
    expect(s.getSnapshot().state.connected).toBe(true);
    expect(seen).toHaveBeenCalled();
    s.close();
  });

  it("gives each thread its own chat stream, so a switched session never feeds the old chat", () => {
    const s = new Session(() => new FakeWS());
    s.open();
    const ws = FakeWS.all[0];
    if (!ws) throw new Error("no socket");
    ws.open();
    ws.receive(hello("t1"));
    const first = s.getSnapshot().chat;
    ws.receive(hello("t1"));
    expect(s.getSnapshot().chat).toBe(first);
    ws.receive(hello("t2"));
    expect(s.getSnapshot().chat).not.toBe(first);
    s.close();
  });

  it("sends over its connection, and connects again after close and open (a StrictMode remount)", () => {
    const s = new Session(() => new FakeWS());
    s.open();
    s.close();
    s.open();
    expect(FakeWS.all).toHaveLength(2);
    const ws = FakeWS.all[1];
    if (!ws) throw new Error("no socket");
    ws.open();
    ws.receive(hello("t1"));
    s.send({ type: "send", text: "hi" });
    expect(ws.sent).toEqual([{ type: "send", text: "hi" }]);
    s.close();
  });
});
