import { execFile, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { PoolMainMsg } from "@moonvane/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KILL_MS,
  type KillTree,
  type PoolPort,
  type PoolProcess,
  SessionPool,
} from "../../../src/main/sessions/session-pool.js";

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
  socket = "/host/s";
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

  takes = vi.fn();
  holds = vi.fn(() => ({ texts: () => [], letGo: () => undefined }));
  hears = vi.fn();
  leave = vi.fn(async () => ({ socket: this.socket, pid: this.pid }));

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

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SessionPool", () => {
  it("starts the first session at once and the others once they may, but not one stopped meanwhile", async () => {
    const proc = new FakePoolProcess();
    const { promise, resolve } = deferred();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, othersWait: promise });
    const started = () => proc.sent.map(({ msg }) => [msg.type, msg.id]);

    pool.spawn("1", "/repo-a", [], "{}");
    const stopped = pool.spawn("2", "/repo-b", [], "{}");
    pool.spawn("3", "/repo-c", [], "{}");
    expect(started()).toEqual([["spawn", "1"]]);

    const exited = new Promise((done) => stopped.on("exit", done));
    stopped.kill();
    expect(await exited).toBe(0);
    resolve();
    await promise;
    expect(started()).toEqual([
      ["spawn", "1"],
      ["spawn", "3"],
    ]);
    pool.spawn("4", "/repo-d", [], "{}");
    await promise;
    expect(started().at(-1)).toEqual(["spawn", "4"]);
  });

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

    const s1 = pool.spawn("1", "/repo-a", ["--mode=plan"], "{}", { token: "tok-a" });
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
      signIn: { token: "tok-a" },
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

  it("lets go of the host on dispose, and kills it with all it runs only while a session is left in it", async () => {
    vi.useFakeTimers();
    const [quiet, stuck] = [new FakePoolProcess(), new FakePoolProcess()];
    const killTree = vi.fn(async () => ({ killed: true, also: [] }));
    const onHung = vi.fn();
    const poolOf = (proc: FakePoolProcess) =>
      new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onHung });

    const done = poolOf(quiet);
    done.spawn("1", "/a", [], "{}");
    quiet.emit("message", { type: "exit", id: "1", code: 0 });
    await done.dispose();
    expect(quiet.killed).toBe(true);
    expect(killTree).not.toHaveBeenCalled();

    const left = poolOf(stuck);
    left.spawn("1", "/a", [], "{}").kill();
    await left.dispose();
    expect(stuck.killed).toBe(true);
    expect(killTree).toHaveBeenCalledExactlyOnceWith(stuck.pid, expect.any(Function));

    // Its own stop doesn't go on to end it once more.
    await vi.advanceTimersByTimeAsync(KILL_MS + 100);
    expect(killTree).toHaveBeenCalledOnce();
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

/** A pool whose one session ignored stop; `hang()` lets the kill timer run out. */
function hungSession(opts: { pid?: number | undefined; killTree?: KillTree } = {}) {
  vi.useFakeTimers();
  const proc = new FakePoolProcess();
  if ("pid" in opts) (proc as { pid: number | undefined }).pid = opts.pid;
  const onKilled = vi.fn();
  const onHung = vi.fn();
  const pool = new SessionPool({
    fork: () => proc,
    makeChannel: makePair,
    onKilled,
    onHung,
    ...(opts.killTree ? { killTree: opts.killTree } : {}),
  });
  const session = pool.spawn("1", "/a", [], "{}");
  const codes: number[] = [];
  session.on("exit", (code) => codes.push(code));
  const hang = async () => {
    session.kill();
    await vi.advanceTimersByTimeAsync(KILL_MS);
  };
  return { proc, onKilled, onHung, codes, hang };
}

describe("SessionPool escalation", () => {
  it("detaches a hung session whose pool has no pid, without trying to kill anything", async () => {
    const killTree = vi.fn();
    const { proc, onKilled, onHung, codes, hang } = hungSession({ pid: undefined, killTree });
    await hang();

    expect(codes).toEqual([1]);
    expect(onHung).toHaveBeenCalledWith("1");
    expect(killTree).not.toHaveBeenCalled();
    expect(onKilled).not.toHaveBeenCalled();
    expect(proc.killed).toBe(false);
  });

  it("ends the retired pool, and reports no kill, when the session exits while the tree is being listed", async () => {
    const seen: boolean[] = [];
    const ctx: { proc?: FakePoolProcess } = {};
    const killTree: KillTree = async (_pid, cancelled) => {
      seen.push(cancelled());
      ctx.proc?.emit("message", { type: "exit", id: "1", code: 0 });
      seen.push(cancelled());
      return { killed: false, also: [] };
    };
    const { proc, onKilled, onHung, codes, hang } = hungSession({ killTree });
    ctx.proc = proc;
    await hang();

    expect(seen).toEqual([false, true]);
    expect(codes).toEqual([0]);
    expect(proc.killed).toBe(true);
    expect(onKilled).not.toHaveBeenCalled();
    expect(onHung).not.toHaveBeenCalled();
  });

  it("ends the session with 1 and reports no kill when the pool was already gone", async () => {
    const killTree: KillTree = async () => ({ killed: false, also: [] });
    const { proc, onKilled, onHung, codes, hang } = hungSession({ killTree });
    await hang();

    expect(codes).toEqual([1]);
    expect(onKilled).not.toHaveBeenCalled();
    expect(onHung).not.toHaveBeenCalled();
    expect(proc.killed).toBe(false);
  });
});

/** Every process under `pid`, from ps, as the test sees it. */
async function childrenOf(pid: number): Promise<number[]> {
  const table = await new Promise<string>((resolve, reject) =>
    execFile("ps", ["-A", "-o", "pid=,ppid="], (err, out) => (err ? reject(err) : resolve(out))),
  );
  return table
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number))
    .filter(([, parent]) => parent === pid)
    .map(([child]) => child as number);
}

/** Running: listed by ps and not a zombie waiting for its parent to reap it. */
function running(pid: number): Promise<boolean> {
  return new Promise((resolve) =>
    execFile("ps", ["-o", "stat=", "-p", String(pid)], (err, out) => resolve(!err && !out.trim().startsWith("Z"))),
  );
}

describe.skipIf(process.platform === "win32")("SessionPool's real kill of a hung pool", () => {
  const spared: number[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const pid of spared.splice(0)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
  });

  /** A sleeping host with a sleeping child and a sleeper with one of its own: a wedged pool host and what it started. */
  async function wedgedHost() {
    // exec, not wait: a shell waiting on its children exits by itself once they die, so a host the load delays
    // between the children's SIGKILL and its own would end with a code (#853). A wedged host never ends by itself.
    const sh = spawn("sh", ["-c", 'sleep 60 & sh -c "sleep 60 & exec sleep 60" & exec sleep 60'], { stdio: "ignore" });
    const pid = sh.pid as number;
    spared.push(pid);
    const exited = new Promise<NodeJS.Signals | null>((resolve) => sh.on("exit", (_code, signal) => resolve(signal)));
    const tree = async () => {
      const found: number[] = [];
      for (let level = [pid]; level.length > 0; ) {
        level = (await Promise.all(level.map(childrenOf))).flat();
        found.push(...level);
      }
      return found;
    };
    await vi.waitFor(async () => expect(await tree()).toHaveLength(3), { timeout: 5_000 });
    const kids = await tree();
    spared.push(...kids);
    return { pid, kids, exited };
  }

  function hungPool(pid: number) {
    const proc = new FakePoolProcess();
    proc.pid = pid;
    const onKilled = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, onKilled });
    const session = pool.spawn("1", "/a", [], "{}");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    session.kill();
    return { proc, session, onKilled };
  }

  it("SIGKILLs the pool host and every process under it", async () => {
    const { pid, kids, exited } = await wedgedHost();
    const { onKilled } = hungPool(pid);
    await vi.advanceTimersByTimeAsync(KILL_MS);
    vi.useRealTimers();

    await vi.waitFor(() => expect(onKilled).toHaveBeenCalled(), { timeout: 5_000 });
    const [, killedPid, also] = onKilled.mock.calls[0] as [string, number, number[]];
    expect(killedPid).toBe(pid);
    expect([...also].sort()).toEqual([...kids].sort());
    expect(await exited).toBe("SIGKILL");
    for (const kid of kids) await vi.waitFor(async () => expect(await running(kid)).toBe(false), { timeout: 5_000 });
  });

  it("goes on to the rest of the tree past a process it can't signal, and says which", async () => {
    const { pid, kids, exited } = await wedgedHost();
    const [stuck, ...others] = kids as [number, ...number[]];
    const kill = process.kill.bind(process);
    vi.spyOn(process, "kill").mockImplementation((target, signal) => {
      if (target === stuck) throw Object.assign(new Error("Operation not permitted"), { code: "EPERM" });
      return kill(target, signal);
    });
    const { onKilled } = hungPool(pid);
    await vi.advanceTimersByTimeAsync(KILL_MS);
    vi.useRealTimers();

    await vi.waitFor(() => expect(onKilled).toHaveBeenCalled(), { timeout: 5_000 });
    const [, , also] = onKilled.mock.calls[0] as [string, number, Error];
    expect(also).toBeInstanceOf(Error);
    expect(also.message).toBe(`couldn't signal ${stuck} (Operation not permitted)`);
    expect(await exited).toBe("SIGKILL");
    for (const other of others) {
      await vi.waitFor(async () => expect(await running(other)).toBe(false), { timeout: 5_000 });
    }
    expect(await running(stuck)).toBe(true);
  });

  it("kills nothing when the session exits while ps lists the tree, and ends the retired pool instead", async () => {
    const { pid, kids } = await wedgedHost();
    const { proc, session, onKilled } = hungPool(pid);
    const exited = new Promise<number>((resolve) => session.on("exit", resolve));
    // Due with the escalation and set after it, so it fires straight after escalation has started ps.
    setTimeout(() => proc.emit("message", { type: "exit", id: "1", code: 0 }), KILL_MS);
    await vi.advanceTimersByTimeAsync(KILL_MS);
    vi.useRealTimers();

    expect(await exited).toBe(0);
    await vi.waitFor(() => expect(proc.killed).toBe(true), { timeout: 5_000 });
    expect(onKilled).not.toHaveBeenCalled();
    for (const p of [pid, ...kids]) expect(await running(p)).toBe(true);
  });

  it("treats a pool host that already exited as not killed, and ends the session with 1", async () => {
    const gone = spawn("true");
    await new Promise((resolve) => gone.on("exit", resolve));
    const proc = new FakePoolProcess();
    proc.pid = gone.pid as number;
    const onKilled = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, onKilled });
    const session = pool.spawn("1", "/a", [], "{}");
    const exited = new Promise<number>((resolve) => session.on("exit", resolve));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    session.kill();
    await vi.advanceTimersByTimeAsync(KILL_MS);
    vi.useRealTimers();

    expect(await exited).toBe(1);
    expect(onKilled).not.toHaveBeenCalled();
  });
});
