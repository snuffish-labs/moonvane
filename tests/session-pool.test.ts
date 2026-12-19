import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { PoolMainMsg } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KILL_MS, type PoolPort, type PoolProcess, SessionPool } from "../src/session-pool.js";

class FakePort extends EventEmitter implements PoolPort {
  started = false;
  closed = false;
  peer: FakePort | null = null;
  received: { data: unknown; ports?: unknown[] }[] = [];

  postMessage(...args: unknown[]): void {
    if (args.length > 1 && !Array.isArray(args[1])) {
      throw new TypeError("transfer must be an array");
    }
    const event = { data: args[0], ...(Array.isArray(args[1]) ? { ports: args[1] } : {}) };
    this.peer?.received.push(event);
    this.peer?.emit("message", event);
  }
  start(): void {
    this.started = true;
  }
  close(): void {
    this.closed = true;
  }
}

function makePair() {
  const port1 = new FakePort();
  const port2 = new FakePort();
  port1.peer = port2;
  port2.peer = port1;
  return { port1, port2 };
}

class FakePoolProcess extends EventEmitter implements PoolProcess {
  pid = 4242;
  stdout = new PassThrough();
  stderr = new PassThrough();
  sent: { msg: PoolMainMsg; ports: FakePort[] }[] = [];
  killed = false;

  postMessage(msg: PoolMainMsg, transfer: unknown[] = []): void {
    this.sent.push({ msg, ports: transfer as FakePort[] });
  }

  kill(): boolean {
    this.killed = true;
    return true;
  }

  crash(code: number): void {
    this.emit("exit", code);
  }
}

function readAll(stream: NodeJS.ReadableStream | null): Promise<string> {
  return new Promise((resolve) => {
    if (!stream) return resolve("");
    let text = "";
    stream.on("data", (d: Buffer | string) => {
      text += d.toString();
    });
    stream.on("end", () => resolve(text));
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SessionPool", () => {
  it("runs multiple sessions inside one shared process with isolated ports and logs", async () => {
    const procs: FakePoolProcess[] = [];
    const pool = new SessionPool({
      fork: () => {
        const proc = new FakePoolProcess();
        procs.push(proc);
        return proc;
      },
      makeChannel: makePair,
    });

    const s1 = pool.spawn("1", "/repo-a", ["--mode=plan"], "{}", "tok-a");
    const s2 = pool.spawn("2", "/repo-b", ["--mode=default"], '{"/repo-b":"abc"}');
    expect(procs).toHaveLength(1);
    const proc = procs[0] as FakePoolProcess;
    expect(proc.sent).toHaveLength(2);
    expect(proc.sent[0]?.msg).toEqual({
      type: "spawn",
      id: "1",
      cwd: "/repo-a",
      args: ["--mode=plan"],
      trusted: "{}",
      token: "tok-a",
    });
    expect(proc.sent[1]?.msg).toEqual({
      type: "spawn",
      id: "2",
      cwd: "/repo-b",
      args: ["--mode=default"],
      trusted: '{"/repo-b":"abc"}',
    });

    const msgs1: unknown[] = [];
    const msgs2: unknown[] = [];
    s1.on("message", (m) => msgs1.push(m));
    s2.on("message", (m) => msgs2.push(m));

    const p1Host = proc.sent[0]?.ports[0] as FakePort;
    const p2Host = proc.sent[1]?.ports[0] as FakePort;
    p1Host.postMessage({ type: "ready" });
    p2Host.postMessage({ type: "ready" });
    p2Host.postMessage({ type: "turn" });
    expect(msgs1).toEqual([{ type: "ready" }]);
    expect(msgs2).toEqual([{ type: "ready" }, { type: "turn" }]);

    const tabPort = new FakePort();
    s1.postMessage({ type: "plan" });
    s1.postMessage({ type: "tab" }, [tabPort]);
    expect(p1Host.received).toEqual([{ data: { type: "plan" } }, { data: { type: "tab" }, ports: [tabPort] }]);

    const out1 = readAll(s1.stdout);
    const out2 = readAll(s2.stdout);
    // Malformed pool control messages are ignored cleanly.
    proc.emit("message", { type: "log", id: "1", stream: "other", text: "ignored\n" });
    proc.emit("message", { type: "exit", id: "1", code: "bad" });
    proc.emit("message", { type: "log", id: "1", stream: "stdout", text: "hello one\n" });
    proc.emit("message", { type: "log", id: "2", stream: "stdout", text: "hello two\n" });
    proc.emit("message", { type: "exit", id: "1", code: 0 });
    proc.emit("message", { type: "exit", id: "2", code: 0 });

    expect(await out1).toBe("hello one\n");
    expect(await out2).toBe("hello two\n");
  });

  it("uses monotonic run ids so a restarted session's late log or exit never collides with the new run", async () => {
    const proc = new FakePoolProcess();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair });

    const first = pool.spawn("1", "/a", [], "{}");
    proc.emit("message", { type: "exit", id: "1", code: 0 });

    const second = pool.spawn("1", "/a", [], "{}");
    expect(proc.sent.at(-1)?.msg).toMatchObject({ type: "spawn", id: "2" });

    let secondExited = false;
    second.on("exit", () => {
      secondExited = true;
    });
    const out2 = readAll(second.stdout);
    // Late messages from run 1 must not reach run 2.
    proc.emit("message", { type: "log", id: "1", stream: "stdout", text: "stale\n" });
    proc.emit("message", { type: "exit", id: "1", code: 1 });
    expect(secondExited).toBe(false);

    proc.emit("message", { type: "log", id: "2", stream: "stdout", text: "fresh\n" });
    proc.emit("message", { type: "exit", id: "2", code: 0 });
    expect(secondExited).toBe(true);
    expect(await out2).toBe("fresh\n");
    expect(first.pid).toBe(proc.pid);
  });

  it("stops a single session without killing the shared process or sibling sessions", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const killTree = vi.fn();
    const onKilled = vi.fn();
    const onHung = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onKilled, onHung });

    const s1 = pool.spawn("1", "/a", [], "{}");
    const s2 = pool.spawn("2", "/b", [], "{}");
    let s1Exited = false;
    let s2ExitCode: number | null = null;
    s1.on("exit", () => {
      s1Exited = true;
    });
    s2.on("exit", (code) => {
      s2ExitCode = code;
    });

    expect(s2.kill()).toBe(true);
    // A second kill while already stopping sends no duplicate stop control message.
    expect(s2.kill()).toBe(true);
    expect(proc.killed).toBe(false);
    expect(proc.sent.filter((s) => s.msg.type === "stop")).toEqual([{ msg: { type: "stop", id: "2" }, ports: [] }]);

    proc.emit("message", { type: "exit", id: "2", code: 0 });
    expect(s2ExitCode).toBe(0);
    expect(s1Exited).toBe(false);

    await vi.advanceTimersByTimeAsync(KILL_MS + 100);
    expect(killTree).not.toHaveBeenCalled();
    expect(onKilled).not.toHaveBeenCalled();
    expect(onHung).not.toHaveBeenCalled();
  });

  it("detaches a hung session without SIGKILLing the shared pool while a sibling is active", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const killTree = vi.fn();
    const onKilled = vi.fn();
    const onHung = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onKilled, onHung });

    const s1 = pool.spawn("1", "/a", [], "{}");
    const s2 = pool.spawn("2", "/b", [], "{}");
    let s1ExitCode: number | null = null;
    let s2Exited = false;
    const s2Msgs: unknown[] = [];
    s1.on("exit", (code) => {
      s1ExitCode = code;
    });
    s2.on("exit", () => {
      s2Exited = true;
    });
    s2.on("message", (m) => s2Msgs.push(m));

    s1.kill();
    await vi.advanceTimersByTimeAsync(KILL_MS);

    expect(s1ExitCode).toBe(1);
    expect(s2Exited).toBe(false);
    expect(proc.killed).toBe(false);
    expect(killTree).not.toHaveBeenCalled();
    expect(onKilled).not.toHaveBeenCalled();
    expect(onHung).toHaveBeenCalledWith("1");

    // Sibling keeps working normally on the shared pool.
    const p2Host = proc.sent[1]?.ports[0] as FakePort;
    p2Host.postMessage({ type: "turn" });
    expect(s2Msgs).toEqual([{ type: "turn" }]);
  });

  it("escalates to SIGKILL when the sole active session in the pool hangs past KILL_MS, and retires the pool", async () => {
    vi.useFakeTimers();
    const procs: FakePoolProcess[] = [];
    const onKilled = vi.fn();
    const onHung = vi.fn();
    const killTree = vi.fn(async (_pid: number) => {
      queueMicrotask(() => procs[0]?.crash(137));
      return { killed: true, also: [9001] };
    });
    const pool = new SessionPool({
      fork: () => {
        const proc = new FakePoolProcess();
        procs.push(proc);
        return proc;
      },
      makeChannel: makePair,
      killTree,
      onKilled,
      onHung,
    });

    const s1 = pool.spawn("1", "/a", [], "{}");
    const exited = new Promise<number>((resolve) => s1.on("exit", resolve));
    s1.kill();
    await vi.advanceTimersByTimeAsync(KILL_MS);

    expect(await exited).toBe(137);
    expect(killTree).toHaveBeenCalledTimes(1);
    expect(killTree).toHaveBeenCalledWith(4242, expect.any(Function));
    expect(onKilled).toHaveBeenCalledWith("1", 4242, [9001]);
    expect(onHung).not.toHaveBeenCalled();

    // A new session forks a fresh pool process.
    pool.spawn("2", "/b", [], "{}");
    expect(procs).toHaveLength(2);
  });

  it("exits all active sessions on pool crash and forks a fresh pool for new sessions", () => {
    const procs: FakePoolProcess[] = [];
    const pool = new SessionPool({
      fork: () => {
        const proc = new FakePoolProcess();
        procs.push(proc);
        return proc;
      },
      makeChannel: makePair,
    });

    const s1 = pool.spawn("1", "/a", [], "{}");
    const s2 = pool.spawn("2", "/b", [], "{}");
    const codes: number[] = [];
    s1.on("exit", (c) => codes.push(c));
    s2.on("exit", (c) => codes.push(c));

    procs[0]?.crash(137);
    expect(codes).toEqual([137, 137]);

    pool.spawn("3", "/c", [], "{}");
    expect(procs).toHaveLength(2);
  });

  it("kills the shared pool process and clears escalation timers on dispose", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const killTree = vi.fn();
    const onHung = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onHung });
    const s1 = pool.spawn("1", "/a", [], "{}");
    s1.kill();
    pool.dispose();
    expect(proc.killed).toBe(true);

    await vi.advanceTimersByTimeAsync(KILL_MS + 100);
    expect(killTree).not.toHaveBeenCalled();
    expect(onHung).not.toHaveBeenCalled();
  });

  it("closes transferred tab ports posted to an already-ended session handle", () => {
    const proc = new FakePoolProcess();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair });
    const s1 = pool.spawn("1", "/a", [], "{}");
    proc.emit("message", { type: "exit", id: "1", code: 0 });

    const lateTab = new FakePort();
    s1.postMessage({ type: "tab" }, [lateTab]);
    expect(lateTab.closed).toBe(true);
  });

  it("reports non-zero exit code when hung escalation cannot SIGKILL (missing pid or killTree error)", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const killTree = vi.fn(async () => {
      throw new Error("ps unavailable");
    });
    const onKilled = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onKilled });
    const s1 = pool.spawn("1", "/a", [], "{}");
    let exitCode: number | null = null;
    s1.on("exit", (code) => {
      exitCode = code;
    });

    s1.kill();
    await vi.advanceTimersByTimeAsync(KILL_MS);
    expect(exitCode).toBe(1);
    expect(onKilled).toHaveBeenCalledWith("1", 4242, expect.any(Error));
  });
});
