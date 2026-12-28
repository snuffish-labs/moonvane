import { describe, expect, it, vi } from "vitest";
import { type Clock, runInSessionContext } from "../../src/runtime/lifecycle.js";
import { DISCONNECT_GRACE_MS, type TabClient, Tabs } from "../../src/runtime/tabs.js";

class FakeClock implements Clock {
  private t = 0;
  private nextId = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();

  now(): number {
    return this.t;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.set(id, { at: this.t + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  advance(ms: number): void {
    const target = this.t + ms;
    while (true) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of this.timers) {
        if (entry[1].at <= target && (next === null || entry[1].at < next[1].at)) next = entry;
      }
      if (next === null) break;
      this.timers.delete(next[0]);
      this.t = next[1].at;
      next[1].fn();
    }
    this.t = target;
  }
}

type TestMsg = { type: "hello" } | { type: "busy"; busy: boolean };

describe("Tabs", () => {
  it("sends hello on connect, broadcasts to all tabs, and drops a tab whose send fails", () => {
    const stderr: string[] = [];
    runInSessionContext({ stderr: (text) => void stderr.push(text) }, () => {
      const tabs = new Tabs<TestMsg>(new FakeClock(), { onLost: () => {} });
      const got: TestMsg[] = [];
      const broken: TabClient<TestMsg> = {
        send: (m) => {
          if (m.type === "busy" && m.busy) throw new Error("could not be cloned");
        },
      };

      tabs.connect(broken, { type: "hello" });
      tabs.connect({ send: (m) => void got.push(m) }, { type: "hello" });
      expect(tabs.size).toBe(2);
      expect(got).toEqual([{ type: "hello" }]);

      tabs.broadcast({ type: "busy", busy: true });
      expect(tabs.size).toBe(1);
      expect(got.at(-1)).toEqual({ type: "busy", busy: true });
      expect(stderr).toEqual(["moonvane: dropped a tab whose busy message failed: could not be cloned\n"]);
    });
  });

  it("supports arbitrary non-typed generic message payloads", () => {
    const stderr: string[] = [];
    runInSessionContext({ stderr: (text) => void stderr.push(text) }, () => {
      const tabs = new Tabs<string>(new FakeClock(), { onLost: () => {} });
      const got: string[] = [];
      tabs.connect(
        {
          send: (m) => {
            if (m === "boom") throw new Error("closed");
          },
        },
        "init",
      );
      tabs.connect({ send: (m) => void got.push(m) }, "init");
      tabs.broadcast("boom");
      expect(tabs.size).toBe(1);
      expect(got).toEqual(["init", "boom"]);
      expect(stderr).toEqual(["moonvane: dropped a tab whose unknown message failed: closed\n"]);
    });
  });

  it("runs onLost after the grace period when the last tab disconnects, unless a tab reconnects first", () => {
    const clock = new FakeClock();
    const counts: number[] = [];
    const onLost = vi.fn();
    const tabs = new Tabs<TestMsg>(clock, {
      onChanged: (n) => void counts.push(n),
      onLost,
    });

    const a: TabClient<TestMsg> = { send: () => {} };
    const b: TabClient<TestMsg> = { send: () => {} };
    tabs.connect(a, { type: "hello" });
    tabs.connect(b, { type: "hello" });
    tabs.disconnect({ send: () => {} }); // unknown client: ignored
    tabs.disconnect(a);
    clock.advance(DISCONNECT_GRACE_MS * 2);
    expect(onLost).not.toHaveBeenCalled();

    tabs.disconnect(b);
    clock.advance(DISCONNECT_GRACE_MS - 1);
    expect(onLost).not.toHaveBeenCalled();

    // Reconnecting before grace expires cancels onLost.
    tabs.connect(a, { type: "hello" });
    clock.advance(DISCONNECT_GRACE_MS * 2);
    expect(onLost).not.toHaveBeenCalled();

    // Disconnecting the last tab and letting grace expire fires onLost.
    tabs.disconnect(a);
    clock.advance(DISCONNECT_GRACE_MS);
    expect(onLost).toHaveBeenCalledOnce();
    expect(counts).toEqual([1, 2, 1, 0, 1, 0]);
  });
});
