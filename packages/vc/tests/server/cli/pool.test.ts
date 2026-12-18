import type { PoolHostMsg } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPoolPort, POOL_STOP_MS, type PoolParentPort, type SessionRunOpts } from "../../../src/server/cli/main.js";
import type { HostPort, TabPort } from "../../../src/server/host-port.js";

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
  let listener: ((e: { data: unknown; ports?: (TabPort & { close?: () => void })[] }) => void) | undefined;
  const port: HostPort = {
    postMessage: () => {},
    on: (_event, fn) => {
      listener = fn;
    },
    start: () => {
      started = true;
    },
    close: () => {
      closed = true;
    },
  };
  return {
    port,
    get started() { return started; },
    get closed() { return closed; },
    receive: (data: unknown, ports?: (TabPort & { close?: () => void })[]) => listener?.(ports ? { data, ports } : { data }),
  };
}

function makeTabPort() {
  let closed = false;
  let closeCb: (() => void) | undefined;
  const tab: TabPort & { close: () => void } = {
    postMessage: () => {},
    on: ((event: "message" | "close", fn: () => void) => {
      if (event === "close") closeCb = fn;
    }) as TabPort["on"],
    start: () => {},
    close: () => {
      closed = true;
    },
  };
  return { tab, get closed() { return closed; }, emitClose: () => closeCb?.() };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("vc cli/main.ts attachPoolPort", () => {
  it("waits past SessionPool's 5 s KILL_MS before force-finishing a hung stop with non-zero exit code and aborting cleanup", async () => {
    expect(POOL_STOP_MS).toBeGreaterThan(5_000);
    vi.useFakeTimers();
    const parent = makeParentPort();
    const sessionPort = makeHostPort();
    let aborted = false;
    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: (opts) => {
        opts.signal?.addEventListener("abort", () => {
          aborted = true;
        });
        return new Promise(() => {});
      },
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [sessionPort.port]);
    expect(sessionPort.started).toBe(true);
    parent.send({ type: "stop", id: "1" });
    await vi.advanceTimersByTimeAsync(POOL_STOP_MS - 1);
    expect(parent.sent).toEqual([]);
    expect(sessionPort.closed).toBe(false);
    expect(aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(aborted).toBe(true);
    expect(sessionPort.closed).toBe(true);
    expect(parent.sent).toEqual([
      { type: "log", id: "1", stream: "stderr", text: "vc: session timed out while stopping\n" },
      { type: "exit", id: "1", code: 1 },
    ]);
  });

  it("reports non-zero exit after POOL_STOP_MS when shutdown stalls, while clean exits still report code 0", async () => {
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
      { type: "log", id: "2", stream: "stderr", text: "vc: session timed out while stopping\n" },
      { type: "exit", id: "2", code: 1 },
    ]);
  });

  it("tracks TabPorts per session, closes open tabs on session stop, and immediately closes late tabs", async () => {
    const parent = makeParentPort();
    const sessionPort = makeHostPort();
    const openTab = makeTabPort();
    const closedByWindow = makeTabPort();
    const lateTab = makeTabPort();
    let stopFn: ((reason: string) => void) | undefined;
    let disconnectCalls = 0;

    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        opts.host.on("message", (e) => {
          for (const tab of e.ports ?? []) {
            tab.on("close", () => {
              disconnectCalls++;
            });
            tab.start();
          }
        });
        stopFn = () => opts.onExit(0);
        opts.onStopReady?.(stopFn);
      },
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [sessionPort.port]);
    sessionPort.receive({ type: "tab" }, [openTab.tab]);
    sessionPort.receive({ type: "tab" }, [closedByWindow.tab]);

    // Window closes its own tab: pool stops tracking it and notifies the session.
    closedByWindow.emitClose();
    expect(disconnectCalls).toBe(1);
    expect(closedByWindow.closed).toBe(false);

    // Stopping the session closes every still-open TabPort deterministically.
    parent.send({ type: "stop", id: "1" });
    expect(openTab.closed).toBe(true);
    expect(closedByWindow.closed).toBe(false);

    // Any late TabPort arriving after teardown is closed immediately instead of leaking.
    sessionPort.receive({ type: "tab" }, [lateTab.tab]);
    expect(lateTab.closed).toBe(true);
  });

  it("ignores malformed control messages and drains active sessions on pool shutdown (non-zero when hung)", async () => {
    vi.useFakeTimers();
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const drainCodes: (number | undefined)[] = [];
    const drain = attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        opts.onStopReady?.(() => opts.onExit(0));
      },
      onDrainExit: (code) => {
        drainCodes.push(code);
      },
    });

    parent.send("bad");
    parent.send({ type: "spawn", id: 1, cwd: "/repo", args: [], trusted: "{}" }, [p1.port]);
    expect(p1.started).toBe(false);

    parent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [p1.port]);
    drain("SIGTERM");
    expect(parent.sent).toEqual([{ type: "exit", id: "1", code: 0 }]);
    expect(drainCodes).toEqual([0]);

    // A hung session during drain exits the pool non-zero after POOL_STOP_MS.
    const hungParent = makeParentPort();
    const hungPort = makeHostPort();
    const hungCodes: (number | undefined)[] = [];
    const hungDrain = attachPoolPort(hungParent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: () => new Promise(() => {}),
      onDrainExit: (code) => {
        hungCodes.push(code);
      },
    });
    hungParent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [hungPort.port]);
    hungDrain("SIGTERM");
    await vi.advanceTimersByTimeAsync(POOL_STOP_MS);
    expect(hungPort.closed).toBe(true);
    expect(hungCodes).toEqual([1]);
  });
});
