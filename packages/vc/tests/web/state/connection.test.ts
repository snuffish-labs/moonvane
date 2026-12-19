// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSettings } from "../../../src/shared/protocol";
import { Connection, type Dropped, OUTBOX_MAX } from "../../../src/web/state/connection";
import { type Action, initialState, reduce, UNREACHABLE_AFTER } from "../../../src/web/state/state";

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
  accept() {
    this.readyState = FakeWS.OPEN;
    this.onopen?.();
  }
  hello(threadId: string) {
    this.onmessage?.({ data: JSON.stringify({ type: "hello", threadId }) });
  }
}

const last = () => FakeWS.all[FakeWS.all.length - 1]!;
const msg = (text: string) => ({ type: "send" as const, text });

beforeEach(() => {
  FakeWS.all = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const states: [boolean, number][] = [];
  const dropped: Dropped[] = [];
  const c = new Connection(
    () => {},
    (ok, n) => states.push([ok, n]),
    (d) => dropped.push(d),
    () => 0.5,
    () => new FakeWS(),
  );
  c.open();
  return { c, states, dropped };
}

describe("src/web/state/connection.ts", () => {
  it("holds sends until the hello, then flushes them in order", () => {
    const { c } = setup();
    c.send(msg("one"));
    last().accept();
    c.send(msg("two"));
    expect(last().sent).toEqual([]);
    last().hello("t1");
    expect(last().sent).toEqual([msg("one"), msg("two")]);
    c.send(msg("three"));
    expect(last().sent).toHaveLength(3);
  });

  it("drops messages typed offline when the reconnect lands in another session", () => {
    const { c, dropped } = setup();
    last().accept();
    last().hello("t1");
    last().close();
    c.send(msg("for t1"));
    vi.advanceTimersByTime(1000);
    last().accept();
    last().hello("t2");
    expect(last().sent).toEqual([]);
    expect(dropped).toEqual([{ reason: "session-changed", count: 1 }]);
  });

  it("refuses sends past the outbox cap", () => {
    const { c, dropped } = setup();
    for (let i = 0; i < OUTBOX_MAX + 2; i++) c.send(msg(String(i)));
    expect(dropped).toEqual([
      { reason: "outbox-full", count: 1 },
      { reason: "outbox-full", count: 1 },
    ]);
    last().accept();
    last().hello("t1");
    expect(last().sent).toHaveLength(OUTBOX_MAX);
  });

  it("counts failed reconnects and resets the count once one opens", () => {
    const { states } = setup();
    for (let i = 0; i < 3; i++) {
      last().close();
      vi.advanceTimersByTime(60_000);
    }
    expect(states.map((s) => s[1])).toEqual([1, 2, 3]);
    last().accept();
    expect(states[states.length - 1]).toEqual([true, 0]);
  });

  it("the bar turns to 'unreachable' after enough failures in a row", () => {
    let s = reduce(initialState, { type: "connected", connected: false, failures: UNREACHABLE_AFTER - 1 });
    expect(s.unreachable).toBe(false);
    s = reduce(s, { type: "connected", connected: false, failures: UNREACHABLE_AFTER });
    expect(s.unreachable).toBe(true);
    s = reduce(s, { type: "connected", connected: true, failures: 0 });
    expect(s.unreachable).toBe(false);
  });

  it("stops reconnecting after server-stopped, and starts again once a hello says the session runs (Resume)", () => {
    setup();
    const ws = last();
    ws.accept();
    ws.hello("t1");
    ws.onmessage?.({ data: JSON.stringify({ type: "server-stopped", resumable: true }) });
    ws.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(1);

    setup();
    const again = last();
    again.accept();
    again.onmessage?.({ data: JSON.stringify({ type: "server-stopped", resumable: true }) });
    again.onmessage?.({ data: JSON.stringify({ type: "hello", threadId: "t2", stopped: false }) });
    again.close();
    vi.advanceTimersByTime(1_000);
    expect(FakeWS.all).toHaveLength(3);
  });
});

// Moved from the session menu's tests when vc's own session menu went: the phone's ⋯ menu shows these settings.
describe("session settings in the reducer", () => {
  const settings = (model: string | null): SessionSettings => ({ model, effort: null, mode: "default", models: [] });

  it("takes settings from hello and from session-settings", () => {
    const hello = {
      type: "hello",
      context: { cwd: "/r", forkOf: null, sessionId: null },
      auth: "subscription",
      threadId: "t",
      messages: [],
      cards: [],
      openScreens: [],
      busy: false,
      handover: null,
      stopped: false,
      settings: settings(null),
    } as unknown as Action;
    let s = reduce(initialState, hello);
    expect(s.settings?.mode).toBe("default");
    s = reduce(s, { type: "session-settings", settings: settings("sonnet") });
    expect(s.settings?.model).toBe("sonnet");
  });
});
