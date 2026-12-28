import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askHost, type HostProcess, STOP, STOP_GRACE_MS, WATCHDOG_GRACE_MS } from "../../src/read-only/host-ask.js";

/** A host's utilityProcess: what crosses the process boundary is faked, nothing else. */
class FakeHost extends EventEmitter implements HostProcess {
  pid = 4242;
  stdout = new PassThrough();
  stderr = new PassThrough();
  sent: unknown[] = [];
  killed = false;
  up = true;
  postMessage(msg: unknown): void {
    this.sent.push(msg);
  }
  /** As Electron's: nothing, before the process is up. */
  kill(): boolean {
    this.killed = this.up;
    return this.up;
  }
}

function setup(timeoutMs?: number) {
  const child = new FakeHost();
  const forkedIn: string[] = [];
  const lines: string[] = [];
  const log = { info: (t: string) => lines.push(`info ${t}`), warn: (t: string) => lines.push(`warn ${t}`) };
  const host = {
    name: "Claude's handoff",
    fork: (cwd: string) => {
      forkedIn.push(cwd);
      return child;
    },
    log,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
  return { child, forkedIn, lines, host };
}

const text = (value: unknown) => {
  if (typeof value !== "string") throw new Error("not text");
  return value;
};

describe("askHost", () => {
  it("forks the host in the request's folder, sends the request and resolves with its parsed answer", async () => {
    const { child, forkedIn, host, lines } = setup();
    const answer = askHost(host, { cwd: "/work/a", sessionId: "s1" }, text);
    expect(forkedIn).toEqual(["/work/a"]);
    expect(child.sent).toEqual([{ cwd: "/work/a", sessionId: "s1" }]);
    child.stderr.write("thinking\n");
    await new Promise((r) => setImmediate(r));
    child.emit("message", "the outline");
    expect(await answer).toBe("the outline");
    expect(lines).toContain("info Claude's handoff started in /work/a (pid 4242)");
    expect(lines).toContain("warn Claude's handoff: thinking");
  });

  it("rejects an answer that doesn't parse", async () => {
    const { child, host } = setup();
    const answer = askHost(host, { cwd: "/work/a" }, text);
    child.emit("message", 42);
    await expect(answer).rejects.toThrow("not text");
  });

  it("rejects when the process ends before it answers", async () => {
    const { child, host } = setup();
    const answer = askHost(host, { cwd: "/work/a" }, text);
    child.emit("exit", 1);
    await expect(answer).rejects.toThrow("Claude's handoff ended (code 1) before it answered");
  });

  it("stops a host that runs out of time, and says so", async () => {
    vi.useFakeTimers();
    try {
      const { child, host } = setup(10 * 60_000);
      const answer = askHost(host, { cwd: "/work/a" }, text);
      const failed = expect(answer).rejects.toThrow("Claude's handoff took longer than 10 minutes and was stopped");
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await failed;
      expect(child.sent.at(-1)).toBe(STOP);
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("kills a wedged child after request.timeoutMs plus the grace window when host.timeoutMs is unset", async () => {
    vi.useFakeTimers();
    try {
      const { child, host } = setup();
      const answer = askHost(host, { cwd: "/work/a", timeoutMs: 5 * 60_000 }, text);
      const failed = expect(answer).rejects.toThrow("Claude's handoff took longer than 5 minutes and was stopped");
      // Still alive at request.timeoutMs so the child can abort cleanly on its own.
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(child.killed).toBe(false);
      await vi.advanceTimersByTimeAsync(WATCHDOG_GRACE_MS);
      await failed;
      expect(child.sent.at(-1)).toBe(STOP);
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("honours an explicitly lower host.timeoutMs over request.timeoutMs plus grace", async () => {
    vi.useFakeTimers();
    try {
      const { child, host } = setup(60_000);
      const answer = askHost(host, { cwd: "/work/a", timeoutMs: 5 * 60_000 }, text);
      const failed = expect(answer).rejects.toThrow("Claude's handoff took longer than 1 minutes and was stopped");
      await vi.advanceTimersByTimeAsync(60_000);
      await failed;
      expect(child.sent.at(-1)).toBe(STOP);
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("cancelled", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    async function cancelled(up = true) {
      const { child, host } = setup();
      child.up = up;
      const cancel = new AbortController();
      const answer = askHost(host, { cwd: "/work/a" }, text, cancel.signal);
      cancel.abort();
      await expect(answer).rejects.toThrow("Claude's handoff was cancelled");
      expect(child.sent).toEqual([{ cwd: "/work/a" }, STOP]);
      return child;
    }

    it("tells the host to stop, and leaves one that does to end by itself", async () => {
      const child = await cancelled();
      child.emit("exit", 0);
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
      expect(child.killed).toBe(false);
    });

    it("kills a host that doesn't stop in time", async () => {
      const child = await cancelled();
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS - 1);
      expect(child.killed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(child.killed).toBe(true);
    });

    it("kills one that comes up only after that, as it does", async () => {
      const child = await cancelled(false);
      await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
      expect(child.killed).toBe(false);
      child.up = true;
      child.emit("spawn");
      expect(child.killed).toBe(true);
    });
  });

  it("forks no host for an ask that is cancelled already", async () => {
    const { host } = setup();
    const fork = vi.spyOn(host, "fork");
    await expect(askHost(host, { cwd: "/work/a" }, text, AbortSignal.abort())).rejects.toThrow("was cancelled");
    expect(fork).not.toHaveBeenCalled();
  });

  it("leaves a host that answered alone when its ask is cancelled later", async () => {
    const answered = setup();
    const later = new AbortController();
    const done = askHost(answered.host, { cwd: "/work/a" }, text, later.signal);
    answered.child.emit("message", "done");
    later.abort();
    expect(await done).toBe("done");
    expect(answered.child.sent).toHaveLength(1);
  });

  it("ignores a late exit after the host already answered", async () => {
    const { child, host } = setup();
    const answer = askHost(host, { cwd: "/work/a" }, text);
    child.emit("message", "done");
    child.emit("exit", 0);
    expect(await answer).toBe("done");
  });
});
