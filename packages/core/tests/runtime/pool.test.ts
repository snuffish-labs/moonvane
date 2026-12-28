import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PoolHostMsg } from "../../src/protocol.js";
import {
  currentSessionContext,
  installStopHandlers,
  type SessionContext,
  writeStderr,
} from "../../src/runtime/lifecycle.js";
import { lockFork } from "../../src/runtime/lock.js";
import {
  attachPoolPort,
  createLockTracker,
  type HostPort,
  invokeInContext,
  POOL_STOP_MS,
  type PoolParentPort,
  type PoolProcess,
  runPool,
  type SessionRunOpts,
  type TabPort,
  trackTabPorts,
} from "../../src/runtime/pool.js";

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
  let closeCalls = 0;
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
      closeCalls++;
    },
  };
  return {
    tab,
    get closed() {
      return closed;
    },
    get closeCalls() {
      return closeCalls;
    },
    emitClose: () => closeCb?.(),
    emitMessage: (data: unknown) => messageCb?.({ data }),
  };
}

function makeFakeProcess(env: Record<string, string | undefined>, parentPort?: PoolParentPort) {
  const handlers: Record<string, (...a: unknown[]) => void> = {};
  const stderrLines: string[] = [];
  const exits: (number | string | null | undefined)[] = [];
  const proc: PoolProcess = {
    once(ev: string, fn: (...a: unknown[]) => void) {
      handlers[ev] = fn;
      return proc as unknown as NodeJS.Process;
    },
    on(ev: string, fn: (...a: unknown[]) => void) {
      handlers[ev] = fn;
      return proc as unknown as NodeJS.Process;
    },
    exitCode: undefined,
    parentPort,
    env,
    stderr: {
      write: (text: string) => {
        stderrLines.push(text);
        return true;
      },
    },
    exit: (code) => {
      exits.push(code);
    },
  };
  return { proc, handlers, stderrLines, exits };
}

const tempDirs: string[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("@moonvane/core/pool invokeInContext", () => {
  it("runs directly when ctx is undefined and scopes ALS when ctx is given", () => {
    let ran = false;
    invokeInContext(undefined, () => {
      expect(currentSessionContext()).toBeUndefined();
      ran = true;
    });
    expect(ran).toBe(true);

    const out: string[] = [];
    const ctx: SessionContext = { stderr: (t) => void out.push(t) };
    invokeInContext(ctx, () => {
      expect(currentSessionContext()).toBe(ctx);
      writeStderr("scoped\n");
    });
    expect(currentSessionContext()).toBeUndefined();
    expect(out).toEqual(["scoped\n"]);
  });

  it("isolates synchronous throws when ctx.onError accepts them and rethrows otherwise", () => {
    const seen: string[] = [];
    const isolating: SessionContext = {
      stderr: () => {},
      onError: (err) => {
        seen.push(err.message);
        return true;
      },
    };
    invokeInContext(isolating, () => {
      throw new Error("contained");
    });
    invokeInContext(isolating, () => {
      throw "string-boom";
    });
    expect(seen).toEqual(["contained", "string-boom"]);

    const declining: SessionContext = { stderr: () => {}, onError: () => false };
    expect(() =>
      invokeInContext(declining, () => {
        throw new Error("not-handled");
      }),
    ).toThrow("not-handled");
  });
});

describe("@moonvane/core/pool trackTabPorts", () => {
  it("tracks transferred tabs, routes callbacks through SessionContext, closes open tabs, and closes late tabs", () => {
    const raw = makeHostPort();
    const openTab = makeTabPort();
    const windowClosedTab = makeTabPort();
    const lateTab = makeTabPort();
    const errors: string[] = [];
    const stderr: string[] = [];
    const ctx: SessionContext = {
      stderr: (text) => void stderr.push(text),
      onError: (err) => {
        errors.push(err.message);
        return true;
      },
    };

    const { host, closeTabs } = trackTabPorts(raw.port, ctx);
    let closeCount = 0;
    host.on("message", (e) => {
      for (const tab of e.ports ?? []) {
        tab.on("message", (m) => {
          writeStderr(`msg:${String(m.data)}\n`);
          if (m.data === "explode") throw new Error("tab-msg-boom");
        });
        tab.on("close", () => {
          closeCount++;
          writeStderr("tab-closed\n");
        });
        tab.start();
      }
    });

    raw.receive({ type: "tab" }, [openTab.tab]);
    raw.receive({ type: "tab" }, [windowClosedTab.tab]);
    openTab.emitMessage("hello");
    openTab.emitMessage("explode");
    expect(stderr).toEqual(["msg:hello\n", "msg:explode\n"]);
    expect(errors).toEqual(["tab-msg-boom"]);

    windowClosedTab.emitClose();
    expect(closeCount).toBe(1);
    expect(windowClosedTab.closed).toBe(false);

    closeTabs();
    closeTabs();
    expect(openTab.closed).toBe(true);
    expect(openTab.closeCalls).toBe(1);
    expect(windowClosedTab.closed).toBe(false);

    raw.receive({ type: "tab" }, [lateTab.tab]);
    expect(lateTab.closed).toBe(true);
  });
});

describe("@moonvane/core/pool createLockTracker", () => {
  it("tracks acquired fork locks and releases individual and remaining locks cleanly", () => {
    const root = mkdtempSync(join(tmpdir(), "core-pool-lock-"));
    tempDirs.push(root);
    const tracker = createLockTracker();

    const releaseA = tracker.acquire(root, "session-a");
    tracker.acquire(root, "session-b");
    expect(() => lockFork(root, "session-a")).toThrow(/already open/);
    expect(() => lockFork(root, "session-b")).toThrow(/already open/);

    releaseA();
    releaseA();
    const relockA = lockFork(root, "session-a");
    relockA();
    expect(() => lockFork(root, "session-b")).toThrow(/already open/);

    tracker.releaseAll();
    const relockB = lockFork(root, "session-b");
    relockB();
  });
});

describe("@moonvane/core/pool attachPoolPort", () => {
  it("waits past SessionPool's 5 s KILL_MS before force-finishing a hung stop and aborting cleanup", async () => {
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
      { type: "log", id: "1", stream: "stderr", text: "moonvane: session timed out while stopping\n" },
      { type: "exit", id: "1", code: 1 },
    ]);
  });

  it("handles missing session port, early stop before onStopReady, and session run rejections", async () => {
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    let registerStop: ((stop: (reason: string, exitCode?: number) => void) => void) | undefined;
    const stopReasons: string[] = [];

    attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        if (opts.cwd === "/early-stop") {
          registerStop = opts.onStopReady;
          return;
        }
        throw new Error("startup exploded");
      },
      onDrainExit: () => {},
    });

    parent.send({ type: "spawn", id: "missing", cwd: "/none", args: [], trusted: "{}" });
    expect(parent.sent).toEqual([
      { type: "log", id: "missing", stream: "stderr", text: "moonvane: spawn missing session port\n" },
      { type: "exit", id: "missing", code: 1 },
    ]);

    parent.send({ type: "spawn", id: "1", cwd: "/early-stop", args: [], trusted: "{}" }, [p1.port]);
    parent.send({ type: "stop", id: "1" });
    registerStop?.((reason) => {
      stopReasons.push(reason);
      parent.send({ type: "stop", id: "1" });
    });
    expect(stopReasons).toEqual(["stopped"]);

    parent.send({ type: "spawn", id: "2", cwd: "/fail", args: [], trusted: "{}" }, [p2.port]);
    await vi.waitFor(() => expect(p2.closed).toBe(true));
    expect(
      parent.sent.some(
        (m) => m.type === "log" && m.id === "2" && m.stream === "stderr" && m.text.includes("startup exploded"),
      ),
    ).toBe(true);
    expect(parent.sent).toContainEqual({ type: "exit", id: "2", code: 1 });
  });

  it("shares sibling reservedPorts via allPoolPorts and removes them when a sibling exits", () => {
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
    runs.get("/one")!.onPortsChanged?.([0, 4101, 4102]);
    runs.get("/two")!.onPortsChanged?.([4201, -1, 4202]);

    expect(runs.get("/one")!.reservedPorts?.()).toEqual([4101, 4102, 4201, 4202]);
    expect(runs.get("/two")!.reservedPorts?.()).toEqual([4101, 4102, 4201, 4202]);

    parent.send({ type: "stop", id: "1" });
    expect(runs.get("/two")!.reservedPorts?.()).toEqual([4201, 4202]);
  });

  it("isolates per-session ALS errors and routes stdout/stderr per session while siblings keep running", async () => {
    const { proc, handlers } = makeFakeProcess({});
    const parent = makeParentPort();
    const p1 = makeHostPort();
    const p2 = makeHostPort();
    const p3 = makeHostPort();
    const drainCodes: (number | undefined)[] = [];
    let fireAsyncCrash: (() => void) | undefined;

    const drain = attachPoolPort(parent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async (opts) => {
        opts.stdout?.(`hello ${opts.cwd}\n`);
        opts.onStopReady?.((_reason, code = 0) => opts.onExit(code));
        if (opts.cwd === "/one") {
          const ready = new Promise<void>((resolve) => {
            fireAsyncCrash = resolve;
          });
          void ready.then(() => {
            setTimeout(() => handlers.uncaughtException!(new Error("session 1 async boom")), 0);
          });
        }
        if (opts.cwd === "/two") {
          opts.host.on("message", () => {
            throw new Error("session 2 sync boom");
          });
        }
      },
      onDrainExit: (code) => {
        drainCodes.push(code);
      },
    });
    installStopHandlers(proc, drain);

    parent.send({ type: "spawn", id: "1", cwd: "/one", args: [], trusted: "{}" }, [p1.port]);
    parent.send({ type: "spawn", id: "2", cwd: "/two", args: [], trusted: "{}" }, [p2.port]);
    parent.send({ type: "spawn", id: "3", cwd: "/three", args: [], trusted: "{}" }, [p3.port]);

    expect(parent.sent).toContainEqual({ type: "log", id: "1", stream: "stdout", text: "hello /one\n" });

    fireAsyncCrash!();
    await vi.waitFor(() => expect(p1.closed).toBe(true));
    expect(p2.closed).toBe(false);
    expect(p3.closed).toBe(false);
    expect(drainCodes).toEqual([]);
    expect(proc.exitCode).toBeUndefined();
    expect(parent.sent).toContainEqual({ type: "exit", id: "1", code: 1 });

    p2.receive({ type: "bad" });
    expect(p2.closed).toBe(true);
    expect(p3.closed).toBe(false);
    expect(drainCodes).toEqual([]);
    expect(parent.sent).toContainEqual({ type: "exit", id: "2", code: 1 });

    handlers.uncaughtException!(new Error("unattributed fatal"));
    expect(p3.closed).toBe(true);
    expect(proc.exitCode).toBe(1);
    expect(drainCodes).toEqual([0]);
  });

  it("drains cleanly when idle or active and exits non-zero when a session hangs during drain", async () => {
    vi.useFakeTimers();
    const idleParent = makeParentPort();
    const idleCodes: (number | undefined)[] = [];
    const idleDrain = attachPoolPort(idleParent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: async () => {},
      onDrainExit: (code) => void idleCodes.push(code),
    });
    idleDrain("SIGTERM");
    idleDrain("SIGINT");
    expect(idleCodes).toEqual([0]);

    const hungParent = makeParentPort();
    const hungPort = makeHostPort();
    const hungCodes: (number | undefined)[] = [];
    const hungDrain = attachPoolPort(hungParent.port, {
      pageOrigin: "app://kladler",
      liveKey: "k",
      runSession: () => new Promise(() => {}),
      onDrainExit: (code) => void hungCodes.push(code),
    });
    hungParent.send({ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }, [hungPort.port]);
    hungDrain("SIGTERM");
    await vi.advanceTimersByTimeAsync(POOL_STOP_MS);
    expect(hungPort.closed).toBe(true);
    expect(hungCodes).toEqual([1]);
  });
});

describe("@moonvane/core/pool runPool", () => {
  it("exits 1 when parentPort or required env auth variables are missing", () => {
    const missingEnv = makeFakeProcess({}, makeParentPort().port);
    runPool({ runSession: async () => {}, proc: missingEnv.proc });
    expect(missingEnv.stderrLines).toEqual(["moonvane: the session pool runs only inside MoonVane.\n"]);
    expect(missingEnv.exits).toEqual([1]);

    const missingPort = makeFakeProcess({ MOONVANE_PAGE_ORIGIN: "app://kladler", MOONVANE_LIVE_KEY: "secret" });
    runPool({ runSession: async () => {}, proc: missingPort.proc });
    expect(missingPort.stderrLines).toEqual(["moonvane: the session pool runs only inside MoonVane.\n"]);
    expect(missingPort.exits).toEqual([1]);
  });

  it("exits 1 when preflight reports a startup error", () => {
    const parent = makeParentPort();
    const fake = makeFakeProcess({ MOONVANE_PAGE_ORIGIN: "app://kladler", MOONVANE_LIVE_KEY: "secret" }, parent.port);
    runPool({
      runSession: async () => {},
      preflight: () => "missing dist/runtime",
      proc: fake.proc,
    });
    expect(fake.stderrLines).toEqual(["missing dist/runtime\n"]);
    expect(fake.exits).toEqual([1]);
    expect(fake.proc.env.MOONVANE_LIVE_KEY).toBe("secret");
  });

  it("strips secret env vars, attaches parentPort, and wires stop handlers for clean and crash drain", () => {
    const parent = makeParentPort();
    const sessionPort = makeHostPort();
    const fake = makeFakeProcess(
      {
        MOONVANE_PAGE_ORIGIN: "app://kladler",
        MOONVANE_LIVE_KEY: "secret-key",
        MOONVANE_TRUSTED: '{"/repo":"fp"}',
      },
      parent.port,
    );
    const seen: { pageOrigin: string; liveKey: string }[] = [];

    runPool({
      runSession: async (opts) => {
        seen.push({ pageOrigin: opts.pageOrigin, liveKey: opts.liveKey });
        opts.onStopReady?.(() => opts.onExit(0));
      },
      preflight: () => null,
      proc: fake.proc,
    });

    expect(fake.proc.env.MOONVANE_LIVE_KEY).toBeUndefined();
    expect(fake.proc.env.MOONVANE_TRUSTED).toBeUndefined();

    parent.send({ type: "spawn", id: "s1", cwd: "/repo", args: [], trusted: "" }, [sessionPort.port]);
    expect(seen).toEqual([{ pageOrigin: "app://kladler", liveKey: "secret-key" }]);

    fake.handlers.SIGTERM!();
    expect(parent.sent).toEqual([{ type: "exit", id: "s1", code: 0 }]);
    expect(fake.exits).toEqual([0]);
  });
});
