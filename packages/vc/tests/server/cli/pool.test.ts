import type { PoolHostMsg } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installStopHandlers } from "../../../src/server/cli/lifecycle.js";
import {
  attachPoolPort,
  POOL_STOP_MS,
  type PoolParentPort,
  type SessionRunOpts,
} from "../../../src/server/cli/main.js";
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
    get started() {
      return started;
    },
    get closed() {
      return closed;
    },
    receive: (data: unknown, ports?: (TabPort & { close?: () => void })[]) =>
      listener?.(ports ? { data, ports } : { data }),
  };
}

function makeTabPort() {
  let closed = false;
  let closeCb: (() => void) | undefined;
  let messageCb: ((e: { data: unknown }) => void) | undefined;
  const tab: TabPort & { close: () => void } = {
    postMessage: () => {},
    on: ((event: "message" | "close", fn: (...args: unknown[]) => void) => {
      if (event === "close") closeCb = fn as () => void;
      else messageCb = fn as (e: { data: unknown }) => void;
    }) as TabPort["on"],
    start: () => {},
    close: () => {
      closed = true;
    },
  };
  return {
    tab,
    get closed() {
      return closed;
    },
    emitClose: () => closeCb?.(),
    emitMessage: (data: unknown) => messageCb?.({ data }),
  };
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

  it("includes sibling sessions' ports in every session's reservedPorts and removes them when a sibling exits", async () => {
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    const runs = new Map<string, SessionRunOpts>();

    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        runs.set(opts.cwd, opts);
        opts.onStopReady?.(() => opts.onExit(0));
      },
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "1", cwd: "/one", args: [], trusted: "{}" }, [p1.port]);
    parent.send({ type: "spawn", id: "2", cwd: "/two", args: [], trusted: "{}" }, [p2.port]);
    const one = runs.get("/one")!;
    const two = runs.get("/two")!;

    one.onPortsChanged?.([4101, 4102]);
    two.onPortsChanged?.([4201, 4202]);

    expect(one.reservedPorts?.()).toEqual([4101, 4102, 4201, 4202]);
    expect(two.reservedPorts?.()).toEqual([4101, 4102, 4201, 4202]);

    parent.send({ type: "stop", id: "1" });
    expect(two.reservedPorts?.()).toEqual([4201, 4202]);
  });

  it("isolates a session's uncaughtException and host-port throw to that session while sibling sessions keep running", async () => {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    const proc = {
      once: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      on: (ev: string, fn: (...a: unknown[]) => void) => ((handlers[ev] = fn), proc),
      exitCode: undefined as unknown,
    };
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    const p3 = makeHostPort();
    const drainCodes: (number | undefined)[] = [];
    const stops: string[] = [];
    let triggerSession1Timer: (() => void) | undefined;

    const drain = attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        opts.onStopReady?.((reason, code = 0) => {
          stops.push(`${opts.cwd}:${reason}:${code}`);
          opts.onExit(code);
        });
        if (opts.cwd === "/one") {
          // Simulate an async callback (timer/event) firing an uncaughtException inside session 1's ALS context.
          const ready = new Promise<void>((resolve) => {
            triggerSession1Timer = resolve;
          });
          void ready.then(() => {
            setTimeout(() => {
              handlers.uncaughtException!(new Error("session 1 async crash"));
            }, 0);
          });
        }
        if (opts.cwd === "/two") {
          opts.host.on("message", () => {
            throw new Error("session 2 sync message crash");
          });
        }
      },
      onDrainExit: (code) => {
        drainCodes.push(code);
      },
    });
    installStopHandlers(proc as never, drain);

    parent.send({ type: "spawn", id: "1", cwd: "/one", args: [], trusted: "{}" }, [p1.port]);
    parent.send({ type: "spawn", id: "2", cwd: "/two", args: [], trusted: "{}" }, [p2.port]);
    parent.send({ type: "spawn", id: "3", cwd: "/three", args: [], trusted: "{}" }, [p3.port]);
    expect(triggerSession1Timer).toBeDefined();

    // Async uncaughtException in session 1 stops only session 1 with code 1; sessions 2 & 3 stay alive.
    triggerSession1Timer!();
    await vi.waitFor(() => expect(p1.closed).toBe(true));
    expect(p2.closed).toBe(false);
    expect(p3.closed).toBe(false);
    expect(drainCodes).toEqual([]);
    expect(proc.exitCode).toBeUndefined();
    expect(
      parent.sent.some(
        (m) => m.type === "log" && m.id === "1" && m.stream === "stderr" && m.text.includes("session 1 async crash"),
      ),
    ).toBe(true);
    expect(parent.sent).toContainEqual({ type: "exit", id: "1", code: 1 });

    // Sync throw in session 2's host-port listener stops only session 2; session 3 stays alive.
    p2.receive({ type: "bad" });
    expect(p2.closed).toBe(true);
    expect(p3.closed).toBe(false);
    expect(drainCodes).toEqual([]);
    expect(
      parent.sent.some(
        (m) =>
          m.type === "log" && m.id === "2" && m.stream === "stderr" && m.text.includes("session 2 sync message crash"),
      ),
    ).toBe(true);
    expect(parent.sent).toContainEqual({ type: "exit", id: "2", code: 1 });

    // True unattributed pool-level fatal crash still drains the remaining session and exits the pool non-zero.
    handlers.uncaughtException!(new Error("pool-wide fatal"));
    expect(p3.closed).toBe(true);
    expect(stops).toContain("/three:crash: pool-wide fatal:0");
    expect(proc.exitCode).toBe(1);
    expect(drainCodes).toEqual([0]);
  });

  it("routes session-scoped writeStderr warnings to that session's stderr stream instead of raw process.stderr", async () => {
    const rawStderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    const tab1 = makeTabPort();

    try {
      attachPoolPort(parent.port, {
        pageOrigin: "app://kladler",
        liveKey: "k",
        runSession: async (opts) => {
          if (opts.cwd === "/one") {
            const { writeStderr } = await import("../../../src/server/cli/lifecycle.js");
            const { connectHostPort } = await import("../../../src/server/host-port.js");
            const fakeHub = {
              connect: () => {},
              disconnect: () => {},
              handle: () => {},
            };
            connectHostPort(fakeHub as never, opts.host, () => {});
            writeStderr("vc: session 1 startup warning\n");
          }
        },
        onDrainExit: () => {},
      });

      parent.send({ type: "spawn", id: "1", cwd: "/one", args: [], trusted: "{}" }, [p1.port]);
      parent.send({ type: "spawn", id: "2", cwd: "/two", args: [], trusted: "{}" }, [p2.port]);
      await vi.waitFor(() =>
        expect(parent.sent).toContainEqual({
          type: "log",
          id: "1",
          stream: "stderr",
          text: "vc: session 1 startup warning\n",
        }),
      );

      // Host-port malformed message and tab non-JSON message inside session 1 both route to session 1's stderr.
      p1.receive({ bogus: true });
      p1.receive({ type: "tab" }, [tab1.tab]);
      tab1.emitMessage("{not-json");
      expect(
        parent.sent.some(
          (m) =>
            m.type === "log" &&
            m.id === "1" &&
            m.stream === "stderr" &&
            m.text.includes("ignored a message from Klådler that is not an answer or a tab"),
        ),
      ).toBe(true);
      expect(
        parent.sent.some(
          (m) =>
            m.type === "log" &&
            m.id === "1" &&
            m.stream === "stderr" &&
            m.text.includes("ignored a message from Klådler's window that is not JSON"),
        ),
      ).toBe(true);
      expect(parent.sent.some((m) => m.type === "log" && m.id === "2")).toBe(false);
      expect(rawStderr).not.toHaveBeenCalled();
    } finally {
      rawStderr.mockRestore();
    }
  });
});
