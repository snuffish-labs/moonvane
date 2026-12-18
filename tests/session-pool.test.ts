import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { type PoolPort, type PoolProcess, SessionPool } from "../src/session-pool.js";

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
  sent: { msg: unknown; ports: FakePort[] }[] = [];
  killed = false;

  postMessage(msg: unknown, transfer: unknown[] = []): void {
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

    const s1 = pool.spawn("/repo-a", ["--mode=plan"], "{}");
    const s2 = pool.spawn("/repo-b", ["--mode=default"], '{"/repo-b":"abc"}');
    expect(procs).toHaveLength(1);
    const proc = procs[0] as FakePoolProcess;
    expect(proc.sent).toHaveLength(2);
    expect(proc.sent[0]?.msg).toEqual({ type: "spawn", id: "1", cwd: "/repo-a", args: ["--mode=plan"], trusted: "{}" });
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
    proc.emit("message", { type: "log", id: "1", stream: "stdout", text: "hello one\n" });
    proc.emit("message", { type: "log", id: "2", stream: "stdout", text: "hello two\n" });
    proc.emit("message", { type: "exit", id: "1", code: 0 });
    proc.emit("message", { type: "exit", id: "2", code: 0 });

    expect(await out1).toBe("hello one\n");
    expect(await out2).toBe("hello two\n");
  });

  it("stops a single session without killing the shared process or sibling sessions", async () => {
    const proc = new FakePoolProcess();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair });

    const s1 = pool.spawn("/a", [], "{}");
    const s2 = pool.spawn("/b", [], "{}");
    let s1Exited = false;
    let s2ExitCode: number | null = null;
    s1.on("exit", () => {
      s1Exited = true;
    });
    s2.on("exit", (code) => {
      s2ExitCode = code;
    });

    expect(s2.kill()).toBe(true);
    expect(proc.killed).toBe(false);
    expect(proc.sent.at(-1)?.msg).toEqual({ type: "stop", id: "2" });

    proc.emit("message", { type: "exit", id: "2", code: 0 });
    expect(s2ExitCode).toBe(0);
    expect(s1Exited).toBe(false);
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

    const s1 = pool.spawn("/a", [], "{}");
    const s2 = pool.spawn("/b", [], "{}");
    const codes: number[] = [];
    s1.on("exit", (c) => codes.push(c));
    s2.on("exit", (c) => codes.push(c));

    procs[0]?.crash(137);
    expect(codes).toEqual([137, 137]);

    pool.spawn("/c", [], "{}");
    expect(procs).toHaveLength(2);
  });

  it("kills the shared pool process on dispose", () => {
    const proc = new FakePoolProcess();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair });
    pool.spawn("/a", [], "{}");
    pool.dispose();
    expect(proc.killed).toBe(true);
  });
});
