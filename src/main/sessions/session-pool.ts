// Runs multiple sessions inside one session host (decisions 0030, 0031, 2706). Each session keeps its
// own data port and stdout/stderr streams; stopping a hung session only SIGKILLs the pool when no
// sibling session runs inside it.

import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { Standing } from "@moonvane/core/host-line";
import { type HostMsg, type MainMsg, type PoolMainMsg, poolHostMsgOf, type SignIn } from "@moonvane/core/protocol";
import type { NamedProcess } from "./early-start.js";
import type { Held, SessionProcess } from "./sessions.js";

/** How long a session has to exit after `stop` before the pool escalates (SIGKILL when sole, else detach). */
export const KILL_MS = 5_000;

export type PoolPort = {
  postMessage(msg: unknown, transfer?: unknown[]): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  start(): void;
  close(): void;
};

export type PoolProcess = {
  readonly pid?: number | undefined;
  /** Where the next MoonVane finds it. */
  readonly socket: string;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: PoolMainMsg, transfer?: unknown[]): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
  /** Main goes on with a session that runs in it already, over `port`. */
  takes(id: string, port: unknown): void;
  /** Keeps what the window writes to session `id` from now on. */
  holds(id: string): Held;
  hears(): void;
  /** Lets go of it for the next MoonVane, which finds it there. */
  leave(): Promise<LeftHost>;
};

/** A host as the next MoonVane finds it, after a quit for a new build or a crash. */
export type LeftHost = { socket: string; pid: number };

/** Kills a wedged pool process and the processes it started; `cancelled` becomes true if the session exits first. */
export type KillTree = (pid: number, cancelled: () => boolean) => Promise<{ killed: boolean; also: number[] | Error }>;

export type SessionPoolOptions = {
  fork: () => PoolProcess;
  makeChannel: () => { port1: PoolPort; port2: unknown };
  /** What every session after the first waits for: many that start at once would hold up a window being drawn. */
  othersWait?: Promise<void>;
  onPoolLog?: (stream: "stdout" | "stderr", chunk: Buffer | string) => void;
  /** The sole active session in the pool ignored stop for `KILL_MS`, so the pool and its descendants got SIGKILL. */
  onKilled?: (sessionId: string, pid: number, also: number[] | Error) => void;
  /** A session ignored stop for `KILL_MS` while siblings still run in the pool, so it was detached without SIGKILL. */
  onHung?: (sessionId: string) => void;
  /** Replaces `ps` + `SIGKILL` in tests so escalation runs without real processes. */
  killTree?: KillTree;
};

/** What a session's process starts with. */
export type SpawnedWith = [
  cwd: string,
  args: string[],
  trusted: string,
  signIn?: SignIn | undefined,
  planTrusted?: string,
];

class SessionHandle extends EventEmitter implements NamedProcess {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  ended = false;
  stopping = false;
  /** Whether the pool has yet to hear of it. */
  waits = false;
  stopTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly runId: string,
    public sessionId: string,
    readonly pool: PoolProcess,
    private port: PoolPort,
    private onKill: (handle: SessionHandle) => boolean,
    readonly before?: { said: readonly HostMsg[]; hold: () => Held },
  ) {
    super();
    this.port.on("message", (e) => {
      if (!this.ended) this.emit("message", e.data);
    });
    this.port.start();
  }

  get pid(): number | undefined {
    return this.pool.pid;
  }

  postMessage(msg: MainMsg, transfer?: unknown[]): void {
    if (this.ended) {
      for (const item of transfer ?? []) {
        if (typeof item === "object" && item !== null && typeof (item as { close?: unknown }).close === "function") {
          (item as { close: () => void }).close();
        }
      }
      return;
    }
    if (transfer) this.port.postMessage(msg, transfer);
    else this.port.postMessage(msg);
  }

  kill(): boolean {
    return this.onKill(this);
  }

  clearStopTimer(): void {
    if (!this.stopTimer) return;
    clearTimeout(this.stopTimer);
    this.stopTimer = null;
  }

  finish(code: number): void {
    if (this.ended) return;
    this.ended = true;
    this.clearStopTimer();
    this.port.close();
    this.stdout.end();
    this.stderr.end();
    this.emit("exit", code);
  }
}

/** A session that a host goes on running, from an earlier MoonVane: its run there, and by its link who it is. */
export type LeftSession = { link: string; run: string };
export type LeftWith = LeftHost & { sessions: LeftSession[] };

export class SessionPool {
  /** The host that new sessions start in. */
  private pool: PoolProcess | null = null;
  /** That one and those that earlier MoonVanes left, without the ones given up as stuck. */
  private readonly hosts = new Set<PoolProcess>();
  private active = new Map<string, SessionHandle>();
  /** The sessions that run in hosts from before and nobody went on with yet, by link. */
  private readonly left = new Map<string, { proc: PoolProcess; standing: Standing }>();
  private nextRunId = 1;

  constructor(private opts: SessionPoolOptions) {}

  spawn(sessionId: string, ...[cwd, args, trusted, signIn, planTrusted]: SpawnedWith): NamedProcess {
    const proc = this.ensurePool();
    // Monotonic per spawn so a restarted session's late log or exit never collides with the new run.
    const runId = String(this.nextRunId++);
    const { port1, port2 } = this.opts.makeChannel();
    const handle = new SessionHandle(runId, sessionId, proc, port1, (h) => this.stopSession(h));
    this.active.set(runId, handle);
    const start = () =>
      proc.postMessage(
        {
          type: "spawn",
          id: runId,
          cwd,
          args,
          trusted,
          ...(planTrusted !== undefined ? { planTrusted } : {}),
          ...(signIn !== undefined ? { signIn } : {}),
        },
        [port2],
      );
    if (!this.opts.othersWait || runId === "1") {
      start();
      return handle;
    }
    handle.waits = true;
    void this.opts.othersWait.then(() => {
      if (handle.ended || handle.stopping) return;
      handle.waits = false;
      start();
    });
    return handle;
  }

  /** Takes over a host that an earlier MoonVane left. Which of `sessions` are whose is in `runs`. */
  adopt(proc: PoolProcess, sessions: readonly Standing[], runs: readonly LeftSession[]): void {
    this.follow(proc);
    for (const standing of sessions) {
      const link = runs.find(({ run }) => run === standing.id)?.link ?? standing.id;
      this.left.set(link, { proc, standing });
      this.nextRunId = Math.max(this.nextRunId, Number(standing.id) + 1);
    }
  }

  /** Goes on with the session known by `link`, which still runs in a host from before; null when none does. */
  goOn(link: string, sessionId: string): SessionProcess | null {
    const found = this.left.get(link);
    if (!found) return null;
    this.left.delete(link);
    const { proc, standing } = found;
    const { port1, port2 } = this.opts.makeChannel();
    const handle = new SessionHandle(standing.id, sessionId, proc, port1, (h) => this.stopSession(h), {
      said: standing.said,
      hold: () => proc.holds(standing.id),
    });
    this.active.set(standing.id, handle);
    proc.takes(standing.id, port2);
    return handle;
  }

  /** Hears from the hosts from before, once each session that goes on has its place. Stops the others there. */
  hearAdopted(): void {
    for (const { proc, standing } of this.left.values()) proc.postMessage({ type: "stop", id: standing.id });
    this.left.clear();
    for (const proc of [...this.hosts]) {
      if (proc === this.pool) continue;
      proc.hears();
      this.endEmptied(proc);
    }
  }

  /** Leaves every host to the next MoonVane, and answers which sessions run in each. One that doesn't answer is stuck. */
  async leave(
    linkOf: (id: string) => string,
    onStuck: (pid: number | undefined, err: unknown) => void,
  ): Promise<LeftWith[]> {
    const left = [...this.hosts].map(async (proc) => {
      try {
        const host = await proc.leave();
        return [{ ...host, sessions: this.runsIn(proc, linkOf) }];
      } catch (err) {
        onStuck(proc.pid, err);
        return [];
      }
    });
    return (await Promise.all(left)).flat();
  }

  /** Where the next MoonVane would find every host, should this one crash. */
  standing(linkOf: (id: string) => string | null): LeftWith[] {
    return [...this.hosts].flatMap((proc) => {
      const { socket, pid } = proc;
      return pid === undefined ? [] : [{ socket, pid, sessions: this.runsIn(proc, linkOf) }];
    });
  }

  /** The sessions in `proc`, but for those that `linkOf` doesn't know: Claude Code that started before you sent. */
  private runsIn(proc: PoolProcess, linkOf: (id: string) => string | null): LeftSession[] {
    return [...this.active.values()].flatMap((h) => {
      const link = h.pool === proc && !h.stopping ? linkOf(h.sessionId) : null;
      return link === null ? [] : [{ link, run: h.runId }];
    });
  }

  /** The processes of its hosts. */
  get pids(): number[] {
    return [...this.hosts].flatMap(({ pid }) => pid ?? []);
  }

  /** Lets go of the hosts, which then end. One that still has a session after its stop may be stuck: it is killed. */
  async dispose(): Promise<void> {
    const hosts = [...this.hosts];
    this.hosts.clear();
    this.pool = null;
    await Promise.all(hosts.map((proc) => this.letGo(proc)));
  }

  /** MoonVane exits now, whatever it waited for: a host that isn't told would wait for the next one. */
  endAll(): void {
    for (const proc of this.hosts) proc.kill();
  }

  private async letGo(proc: PoolProcess): Promise<void> {
    let left = false;
    for (const handle of this.active.values()) {
      if (handle.pool !== proc) continue;
      handle.clearStopTimer();
      left ||= !handle.waits;
    }
    proc.kill();
    if (left && proc.pid !== undefined) await (this.opts.killTree ?? killProcessTree)(proc.pid, () => false);
  }

  private stopSession(handle: SessionHandle): boolean {
    if (handle.ended) return false;
    if (handle.stopping) return true;
    handle.stopping = true;
    if (!this.hosts.has(handle.pool) || handle.waits) {
      this.active.delete(handle.runId);
      queueMicrotask(() => handle.finish(0));
      return true;
    }
    handle.stopTimer = setTimeout(() => {
      void this.escalate(handle);
    }, KILL_MS);
    handle.pool.postMessage({ type: "stop", id: handle.runId });
    return true;
  }

  private hasSiblings(handle: SessionHandle): boolean {
    for (const other of this.active.values()) {
      if (other !== handle && other.pool === handle.pool && !other.ended) return true;
    }
    return false;
  }

  private async escalate(handle: SessionHandle): Promise<void> {
    handle.stopTimer = null;
    if (handle.ended) return;
    const proc = handle.pool;
    if (this.hasSiblings(handle)) {
      this.active.delete(handle.runId);
      this.opts.onHung?.(handle.sessionId);
      handle.finish(1);
      return;
    }
    const pid = proc.pid;
    if (pid === undefined) {
      this.active.delete(handle.runId);
      this.opts.onHung?.(handle.sessionId);
      handle.finish(1);
      return;
    }
    // Retire the wedged pool before async ps so a new session forks a fresh host instead of joining one about to die.
    this.forget(proc);
    const killTree = this.opts.killTree ?? killProcessTree;
    let result: { killed: boolean; also: number[] | Error };
    try {
      result = await killTree(pid, () => handle.ended);
    } catch (err) {
      if (!handle.ended) {
        this.opts.onKilled?.(handle.sessionId, pid, err instanceof Error ? err : new Error(String(err)));
        this.active.delete(handle.runId);
        handle.finish(1);
      }
      return;
    }
    if (result.killed) {
      this.opts.onKilled?.(handle.sessionId, pid, result.also);
      return;
    }
    if (handle.ended) {
      // The session exited cleanly while ps was running; end the retired idle pool so it doesn't linger.
      proc.kill();
      return;
    }
    this.active.delete(handle.runId);
    handle.finish(1);
  }

  private ensurePool(): PoolProcess {
    if (this.pool) return this.pool;
    const proc = this.opts.fork();
    this.pool = proc;
    this.follow(proc);
    return proc;
  }

  private follow(proc: PoolProcess): void {
    this.hosts.add(proc);
    proc.stdout?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stdout", d));
    proc.stderr?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stderr", d));
    proc.on("message", (data) => this.onPoolMessage(proc, data));
    proc.on("exit", (code) => this.onPoolExit(proc, code));
  }

  private forget(proc: PoolProcess): void {
    this.hosts.delete(proc);
    if (this.pool === proc) this.pool = null;
  }

  private onPoolMessage(proc: PoolProcess, data: unknown): void {
    const msg = poolHostMsgOf(data);
    if (!msg) return;
    const handle = this.active.get(msg.id);
    if (!handle || handle.pool !== proc) return;
    if (msg.type === "log") {
      const target = msg.stream === "stderr" ? handle.stderr : handle.stdout;
      target.write(msg.text);
      return;
    }
    this.active.delete(msg.id);
    handle.finish(msg.code);
    this.endEmptied(proc);
  }

  /** A host from before has done what it stayed for once its last session is over. */
  private endEmptied(proc: PoolProcess): void {
    if (proc === this.pool || !this.hosts.has(proc)) return;
    if ([...this.active.values()].some((handle) => handle.pool === proc)) return;
    this.forget(proc);
    proc.kill();
  }

  private onPoolExit(proc: PoolProcess, code: number): void {
    this.forget(proc);
    for (const [id, handle] of this.active) {
      if (handle.pool !== proc) continue;
      this.active.delete(id);
      handle.finish(code);
    }
  }
}

/** SIGKILL to a process and all under it. */
export async function killProcessTree(
  pid: number,
  cancelled: () => boolean,
): Promise<{ killed: boolean; also: number[] | Error }> {
  // Listed before the host dies, while they are still its children: SIGKILL skips its shutdown, which is what
  // ends Claude Code and the commands it runs, and once orphaned they no longer point back at the host.
  const tree = await descendants(pid).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
  if (cancelled()) return { killed: false, also: [] };
  // Straight after listing, before the host, so a listed pid has little time to exit and go to another process.
  const also = Array.isArray(tree) ? sigkillAll(tree) : tree;
  return { killed: sigkill(pid), also };
}

/** SIGKILL, true if it went; false if the process had already exited. */
function sigkill(pid: number): boolean {
  try {
    process.kill(pid, "SIGKILL");
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw err;
  }
}

/** SIGKILL to each, going on past one that can't be signalled: the pids, or which failed and why. */
function sigkillAll(pids: number[]): number[] | Error {
  const failed: string[] = [];
  for (const p of pids) {
    try {
      sigkill(p);
    } catch (err) {
      failed.push(`${p} (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return failed.length > 0 ? new Error(`couldn't signal ${failed.join(", ")}`) : pids;
}

/** Every process under `pid`, parents before their children, from `ps`. */
export async function descendants(pid: number): Promise<number[]> {
  if (process.platform === "win32") throw new Error("Windows has no ps to list them");
  const table = await new Promise<string>((resolve, reject) =>
    execFile("ps", ["-A", "-o", "pid=,ppid="], (err, out) => (err ? reject(err) : resolve(out))),
  );
  const children = new Map<number, number[]>();
  for (const line of table.split("\n")) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (!child || parent === undefined) continue;
    children.set(parent, [...(children.get(parent) ?? []), child]);
  }
  const found: number[] = [];
  const queue = [pid];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const c of children.get(next) ?? []) {
      found.push(c);
      queue.push(c);
    }
  }
  return found;
}
