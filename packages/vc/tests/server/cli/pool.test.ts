import type { PoolHostMsg } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPoolPort, POOL_STOP_MS, type PoolParentPort, type SessionRunOpts } from "../../../src/server/cli/main.js";
import type { HostPort } from "../../../src/server/host-port.js";

function makeParentPort() {
  const sent: PoolHostMsg[] = [];
  let listener: ((e: { data: unknown; ports?: HostPort[] }) => void) | undefined;
  const port: PoolParentPort = {
    postMessage: (msg) => void sent.push(msg),
    on: (_event, fn) => {
      listener = fn;
    },
  };
  return {
    port,
    sent,
    send: (data: unknown, ports?: HostPort[]) => listener?.(ports ? { data, ports } : { data }),
  };
}

function makeHostPort() {
  let started = false;
  let closed = false;
  const port: HostPort = {
    postMessage: () => {},
    on: () => {},
    start: () => {
      started = true;
    },
    close: () => {
      closed = true;
    },
  };
  return { port, get started() { return started; }, get closed() { return closed; } };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("vc cli/main.ts attachPoolPort", () => {
  it("force-finishes and closes the port after POOL_STOP_MS when runSession hangs before onStopReady", async () => {
    vi.useFakeTimers();
    const parent = makeParentPort();
    const sessionPort = makeHostPort();
    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: () => new Promise(() => {}),
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [sessionPort.port]);
    expect(sessionPort.started).toBe(true);
    parent.send({ type: "stop", id: "1" });
    await vi.advanceTimersByTimeAsync(POOL_STOP_MS - 1);
    expect(parent.sent).toEqual([]);
    expect(sessionPort.closed).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(sessionPort.closed).toBe(true);
    expect(parent.sent).toEqual([{ type: "exit", id: "1", code: 0 }]);
  });

  it("force-finishes after POOL_STOP_MS when shutdown stalls, and clears the timer on normal exit", async () => {
    vi.useFakeTimers();
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    const runs = new Map<string, SessionRunOpts>();
    const stops: string[] = [];
    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        runs.set(opts.cwd, opts);
        opts.onStopReady?.((reason) => {
          stops.push(`${opts.cwd}:${reason}`);
          if (opts.cwd === "/fast") opts.onExit(0);
        });
      },
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "1", cwd: "/fast", args: [], trusted: "{}" }, [p1.port]);
    parent.send({ type: "spawn", id: "2", cwd: "/stalled", args: [], trusted: "{}" }, [p2.port]);
    parent.send({ type: "stop", id: "1" });
    expect(p1.closed).toBe(true);
    expect(parent.sent).toEqual([{ type: "exit", id: "1", code: 0 }]);

    parent.send({ type: "stop", id: "2" });
    parent.send({ type: "stop", id: "2" });
    expect(stops).toEqual(["/fast:stopped", "/stalled:stopped"]);
    await vi.advanceTimersByTimeAsync(POOL_STOP_MS);
    expect(p2.closed).toBe(true);
    expect(parent.sent).toEqual([
      { type: "exit", id: "1", code: 0 },
      { type: "exit", id: "2", code: 0 },
    ]);
  });

  it("ignores malformed control messages and drains active sessions on pool shutdown", async () => {
    vi.useFakeTimers();
    const parent = makeParentPort();
    const p1 = makeHostPort();
    let drained = 0;
    const drain = attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        opts.onStopReady?.(() => opts.onExit(0));
      },
      onDrainExit: () => {
        drained++;
      },
    });

    parent.send("bad");
    parent.send({ type: "spawn", id: 1, cwd: "/repo", args: [], trusted: "{}" }, [p1.port]);
    expect(p1.started).toBe(false);

    parent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [p1.port]);
    drain("SIGTERM");
    expect(parent.sent).toEqual([{ type: "exit", id: "1", code: 0 }]);
    expect(drained).toBe(1);
  });
});
