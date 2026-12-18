import { describe, expect, it, vi } from "vitest";
import { IdleWatch, installStopHandlers, runInSessionContext, writeStderr } from "../../../src/server/cli/lifecycle.js";
import { FakeClock } from "../helpers.js";

describe("server/lifecycle.ts IdleWatch", () => {
  it("stops after 4 h with no tab and no agent activity", () => {
    const clock = new FakeClock();
    const onIdle = vi.fn();
    const w = new IdleWatch(onIdle, 4 * 3600_000, clock);
    clock.advance(3 * 3600_000);
    w.touch();
    clock.advance(3 * 3600_000);
    expect(onIdle).not.toHaveBeenCalled();
    clock.advance(3600_000);
    expect(onIdle).toHaveBeenCalledOnce();
  });
  it("a connected tab or a running turn keeps it alive", () => {
    const clock = new FakeClock();
    const onIdle = vi.fn();
    const w = new IdleWatch(onIdle, 1000, clock);
    w.setClients(1);
    clock.advance(10_000);
    w.setClients(0);
    w.setBusy(true);
    clock.advance(10_000);
    expect(onIdle).not.toHaveBeenCalled();
    w.setBusy(false);
    clock.advance(1000);
    expect(onIdle).toHaveBeenCalledOnce();
  });
});

describe("server/lifecycle.ts installStopHandlers", () => {
  it("SIGTERM, SIGINT and a crash call stop (which kills the child) once", () => {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    const proc = {
      once: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      on: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      exitCode: undefined as unknown,
    };
    const stop = vi.fn();
    installStopHandlers(proc as never, stop);
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    handlers.unhandledRejection!(new Error("nope"));
    expect(write).toHaveBeenCalledWith("vc: unhandled rejection: nope\n");
    write.mockRestore();
    expect(stop).not.toHaveBeenCalled();
    handlers.SIGTERM!();
    handlers.SIGINT!();
    handlers.uncaughtException!(new Error("boom"));
    expect(stop).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledWith("SIGTERM");
  });

  it("isolates session-attributed uncaughtException and unhandledRejection without stopping the pool, while unattributed crashes still stop it", () => {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    const proc = {
      once: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      on: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      exitCode: undefined as unknown,
    };
    const stop = vi.fn();
    installStopHandlers(proc as never, stop);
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
          writeStderr("vc: scoped warning\n");
          handlers.unhandledRejection!(new Error("scoped rej"));
          handlers.uncaughtException!(new Error("session boom"));
        },
      );

      expect(sessionStderr).toEqual(["vc: scoped warning\n", "vc: unhandled rejection: scoped rej\n"]);
      expect(sessionErrors).toEqual(["session boom"]);
      expect(rawStderr).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();
      expect(proc.exitCode).toBeUndefined();

      // Handler stays registered for a subsequent unattributed fatal crash.
      handlers.uncaughtException!(new Error("pool fatal"));
      expect(stop).toHaveBeenCalledOnce();
      expect(stop).toHaveBeenCalledWith("crash: pool fatal");
      expect(proc.exitCode).toBe(1);
    } finally {
      rawStderr.mockRestore();
    }
  });
});
