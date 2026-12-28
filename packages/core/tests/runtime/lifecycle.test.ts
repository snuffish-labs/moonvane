import { describe, expect, it, vi } from "vitest";
import {
  type Clock,
  currentSessionContext,
  IDLE_TIMEOUT_MS,
  IdleWatch,
  installStopHandlers,
  isolateSessionError,
  runInSessionContext,
  type StopProcess,
  writeStderr,
} from "../../src/runtime/lifecycle.js";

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

function fakeProcess(): { proc: StopProcess; handlers: Record<string, (...args: unknown[]) => void> } {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const proc = {
    once(ev: string, fn: (...args: unknown[]) => void) {
      handlers[ev] = fn;
      return proc;
    },
    on(ev: string, fn: (...args: unknown[]) => void) {
      handlers[ev] = fn;
      return proc;
    },
    exitCode: undefined as number | string | null | undefined,
  };
  return { proc: proc as unknown as StopProcess, handlers };
}

describe("lifecycle SessionContext", () => {
  it("scopes currentSessionContext and writeStderr across async boundaries and restores outer context", async () => {
    expect(currentSessionContext()).toBeUndefined();
    const outerOut: string[] = [];
    const innerOut: string[] = [];
    const outerCtx = { stderr: (text: string) => void outerOut.push(text) };
    const innerCtx = { stderr: (text: string) => void innerOut.push(text) };

    await runInSessionContext(outerCtx, async () => {
      expect(currentSessionContext()).toBe(outerCtx);
      writeStderr("outer-before\n");
      await Promise.resolve();
      runInSessionContext(innerCtx, () => {
        expect(currentSessionContext()).toBe(innerCtx);
        writeStderr("inner\n");
      });
      expect(currentSessionContext()).toBe(outerCtx);
      writeStderr("outer-after\n");
    });

    expect(currentSessionContext()).toBeUndefined();
    expect(outerOut).toEqual(["outer-before\n", "outer-after\n"]);
    expect(innerOut).toEqual(["inner\n"]);
  });

  it("falls back to process.stderr outside a session context", () => {
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      writeStderr("unscoped\n");
      expect(spy).toHaveBeenCalledWith("unscoped\n");
    } finally {
      spy.mockRestore();
    }
  });

  it("isolates errors only when the active session context accepts them", () => {
    expect(isolateSessionError(new Error("outside"))).toBe(false);

    runInSessionContext({ stderr: () => {} }, () => {
      expect(isolateSessionError(new Error("no handler"))).toBe(false);
    });

    runInSessionContext({ stderr: () => {}, onError: () => false }, () => {
      expect(isolateSessionError(new Error("declined"))).toBe(false);
    });

    runInSessionContext(
      {
        stderr: () => {},
        onError: () => {
          throw new Error("handler threw");
        },
      },
      () => {
        expect(isolateSessionError(new Error("boom"))).toBe(false);
      },
    );

    const seen: string[] = [];
    runInSessionContext(
      {
        stderr: () => {},
        onError: (err) => {
          seen.push(err.message);
          return true;
        },
      },
      () => {
        expect(isolateSessionError(new Error("contained"))).toBe(true);
      },
    );
    expect(seen).toEqual(["contained"]);
  });
});

describe("lifecycle IdleWatch", () => {
  it("stops after the idle timeout with no tab and no agent activity, and touch resets the deadline", () => {
    const clock = new FakeClock();
    const onIdle = vi.fn();
    const watch = new IdleWatch(onIdle, IDLE_TIMEOUT_MS, clock);
    clock.advance(3 * 3600_000);
    watch.touch();
    clock.advance(3 * 3600_000);
    expect(onIdle).not.toHaveBeenCalled();
    clock.advance(3600_000);
    expect(onIdle).toHaveBeenCalledOnce();
  });

  it("stays alive while a tab is connected or a turn is busy, and stop cancels pending timeout", () => {
    const clock = new FakeClock();
    const onIdle = vi.fn();
    const watch = new IdleWatch(onIdle, 1000, clock);
    watch.setClients(1);
    clock.advance(10_000);
    watch.setClients(0);
    watch.setBusy(true);
    clock.advance(10_000);
    expect(onIdle).not.toHaveBeenCalled();
    watch.setBusy(false);
    watch.stop();
    clock.advance(10_000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe("lifecycle installStopHandlers", () => {
  it("runs stop once across SIGTERM, SIGINT and unattributed crashes while logging unhandled rejections", () => {
    const { proc, handlers } = fakeProcess();
    const stop = vi.fn();
    installStopHandlers(proc, stop);

    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      handlers.unhandledRejection!(new Error("nope"));
      handlers.unhandledRejection!("plain-string");
      expect(write).toHaveBeenCalledWith("moonvane: unhandled rejection: nope\n");
      expect(write).toHaveBeenCalledWith("moonvane: unhandled rejection: plain-string\n");
    } finally {
      write.mockRestore();
    }

    expect(stop).not.toHaveBeenCalled();
    handlers.SIGTERM!();
    handlers.SIGINT!();
    handlers.uncaughtException!(new Error("boom"));
    expect(stop).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledWith("SIGTERM");
  });

  it("isolates session-attributed errors without stopping the host, and keeps listening for fatal crashes", () => {
    const { proc, handlers } = fakeProcess();
    const stop = vi.fn();
    installStopHandlers(proc, stop);

    const rawStderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const sessionStderr: string[] = [];
    const sessionErrors: string[] = [];

    try {
      runInSessionContext(
        {
          stderr: (text) => void sessionStderr.push(text),
          onError: (err) => {
            sessionErrors.push(err.message);
            return true;
          },
        },
        () => {
          writeStderr("moonvane: scoped warning\n");
          handlers.unhandledRejection!(new Error("scoped rej"));
          handlers.uncaughtException!(new Error("session boom"));
        },
      );

      expect(sessionStderr).toEqual(["moonvane: scoped warning\n", "moonvane: unhandled rejection: scoped rej\n"]);
      expect(sessionErrors).toEqual(["session boom"]);
      expect(rawStderr).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();
      expect(proc.exitCode).toBeUndefined();

      handlers.uncaughtException!(new Error("pool fatal"));
      expect(stop).toHaveBeenCalledOnce();
      expect(stop).toHaveBeenCalledWith("crash: pool fatal");
      expect(proc.exitCode).toBe(1);
    } finally {
      rawStderr.mockRestore();
    }
  });
});
