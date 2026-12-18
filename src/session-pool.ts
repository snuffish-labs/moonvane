// Runs multiple vc sessions inside one shared Electron utilityProcess (decision 0030). Each session keeps its
// own MessageChannelMain data port and stdout/stderr streams so `Sessions`, `CardWatcher` and tabs see no change.

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { MainMsg } from "@kladler/core/protocol";
import type { SessionProcess } from "./sessions.js";

export type PoolPort = {
  postMessage(msg: unknown, transfer?: unknown[]): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  start(): void;
  close(): void;
};

export type PoolProcess = {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: unknown, transfer?: unknown[]): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

export type SessionPoolOptions = {
  fork: () => PoolProcess;
  makeChannel: () => { port1: PoolPort; port2: unknown };
  onPoolLog?: (stream: "stdout" | "stderr", chunk: Buffer | string) => void;
};

class SessionHandle extends EventEmitter implements SessionProcess {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  ended = false;

  constructor(
    readonly id: string,
    readonly pool: PoolProcess,
    private port: PoolPort,
    private onKill: (handle: SessionHandle) => boolean,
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
    if (this.ended) return;
    if (transfer) this.port.postMessage(msg, transfer);
    else this.port.postMessage(msg);
  }

  kill(): boolean {
    return this.onKill(this);
  }

  finish(code: number): void {
    if (this.ended) return;
    this.ended = true;
    this.port.close();
    this.stdout.end();
    this.stderr.end();
    this.emit("exit", code);
  }
}

export class SessionPool {
  private pool: PoolProcess | null = null;
  private active = new Map<string, SessionHandle>();
  private nextId = 1;

  constructor(private opts: SessionPoolOptions) {}

  spawn(cwd: string, args: string[], trusted: string): SessionProcess {
    const proc = this.ensurePool();
    const id = String(this.nextId++);
    const { port1, port2 } = this.opts.makeChannel();
    const handle = new SessionHandle(id, proc, port1, (h) => this.stopSession(h));
    this.active.set(id, handle);
    proc.postMessage({ type: "spawn", id, cwd, args, trusted }, [port2]);
    return handle;
  }

  dispose(): void {
    const proc = this.pool;
    this.pool = null;
    proc?.kill();
  }

  private stopSession(handle: SessionHandle): boolean {
    if (handle.ended) return false;
    if (this.pool !== handle.pool) {
      queueMicrotask(() => handle.finish(0));
      return true;
    }
    handle.pool.postMessage({ type: "stop", id: handle.id });
    return true;
  }

  private ensurePool(): PoolProcess {
    if (this.pool) return this.pool;
    const proc = this.opts.fork();
    this.pool = proc;
    proc.stdout?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stdout", d));
    proc.stderr?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stderr", d));
    proc.on("message", (data) => this.onPoolMessage(proc, data));
    proc.on("exit", (code) => this.onPoolExit(proc, code));
    return proc;
  }

  private onPoolMessage(proc: PoolProcess, data: unknown): void {
    if (typeof data !== "object" || data === null) return;
    const msg = data as Record<string, unknown>;
    if (typeof msg.id !== "string") return;
    const handle = this.active.get(msg.id);
    if (!handle || handle.pool !== proc) return;
    if (msg.type === "log" && typeof msg.text === "string") {
      const target = msg.stream === "stderr" ? handle.stderr : handle.stdout;
      target.write(msg.text);
      return;
    }
    if (msg.type === "exit") {
      this.active.delete(msg.id);
      handle.finish(typeof msg.code === "number" ? msg.code : 1);
    }
  }

  private onPoolExit(proc: PoolProcess, code: number): void {
    if (this.pool === proc) this.pool = null;
    for (const [id, handle] of this.active) {
      if (handle.pool !== proc) continue;
      this.active.delete(id);
      handle.finish(code);
    }
  }
}
