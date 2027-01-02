// Zero-dependency newline-delimited JSON-RPC 2.0 stdio client for ACP agents (plan MP4).

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import type {
  AcpInitializeParams,
  AcpInitializeResult,
  AcpJsonRpcId,
  AcpPromptParams,
  AcpPromptResult,
  AcpSessionNewParams,
  AcpSessionResult,
  AcpSessionResumeParams,
} from "./protocol.js";

const STDERR_TAIL = 4_000;

export type AcpClientOptions = {
  command: string;
  args: readonly string[];
  cwd: string;
  env?: Record<string, string | undefined>;
  /** Handles incoming agent notifications (e.g. `session/update`). */
  onNotification?: (method: string, params: Record<string, unknown>) => void;
  /** Handles incoming agent-to-client JSON-RPC requests (e.g. `session/request_permission`). */
  onRequest?: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  /** Fires once when the child process exits or fails to spawn. */
  onExit?: (err?: Error) => void;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Bidirectional newline-delimited JSON-RPC 2.0 client over an ACP subprocess's stdio. */
export class AcpClient {
  private child: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<AcpJsonRpcId, Pending>();
  private buffer = "";
  private stderrTail = "";
  private closed = false;
  private exited = false;

  private readonly opts: AcpClientOptions;

  constructor(opts: AcpClientOptions) {
    this.opts = opts;
    this.child = spawn(opts.command, [...opts.args], {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stderr.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => this.onStdout(chunk));
    this.child.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL);
    });
    this.child.on("error", (err) => this.finishExit(err));
    this.child.on("close", (code, signal) => {
      if (this.closed) {
        this.finishExit();
        return;
      }
      const tail = this.stderrTail.trim();
      const why = signal ? `signal ${signal}` : `exit code ${code ?? "unknown"}`;
      const detail = tail ? `: ${tail}` : "";
      this.finishExit(new Error(`ACP process exited (${why})${detail}`));
    });
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get isClosed(): boolean {
    return this.closed || this.exited;
  }

  initialize(params: AcpInitializeParams): Promise<AcpInitializeResult> {
    return this.request("initialize", params) as Promise<AcpInitializeResult>;
  }

  authenticate(methodId: string): Promise<unknown> {
    return this.request("authenticate", { methodId });
  }

  newSession(params: AcpSessionNewParams): Promise<AcpSessionResult> {
    return this.request("session/new", params) as Promise<AcpSessionResult>;
  }

  loadSession(params: AcpSessionResumeParams): Promise<AcpSessionResult> {
    return this.request("session/load", params) as Promise<AcpSessionResult>;
  }

  resumeSession(params: AcpSessionResumeParams): Promise<AcpSessionResult> {
    return this.request("session/resume", params) as Promise<AcpSessionResult>;
  }

  forkSession(params: AcpSessionResumeParams): Promise<AcpSessionResult> {
    return this.request("session/fork", params) as Promise<AcpSessionResult>;
  }

  prompt(params: AcpPromptParams, signal?: AbortSignal): Promise<AcpPromptResult> {
    return this.request("session/prompt", params, signal) as Promise<AcpPromptResult>;
  }

  cancel(sessionId: string): void {
    this.notify("session/cancel", { sessionId });
  }

  setMode(sessionId: string, modeId: string): Promise<unknown> {
    return this.request("session/set_mode", { sessionId, modeId });
  }

  setConfigOption(sessionId: string, configId: string, value: string): Promise<unknown> {
    return this.request("session/set_config_option", { sessionId, configId, value });
  }

  request(method: string, params?: unknown, signal?: AbortSignal): Promise<unknown> {
    if (this.isClosed) return Promise.reject(new Error(`ACP process is closed (cannot call ${method}).`));
    if (signal?.aborted) return Promise.reject(new Error(`ACP request "${method}" was aborted.`));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const onAbort = () => {
        if (!this.pending.delete(id)) return;
        reject(new Error(`ACP request "${method}" was aborted.`));
      };
      const done =
        <T>(fn: (v: T) => void) =>
        (v: T) => {
          signal?.removeEventListener("abort", onAbort);
          fn(v);
        };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, { resolve: done(resolve), reject: done(reject) });
      this.writeMessage({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }, id);
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.isClosed) return;
    this.writeMessage({ jsonrpc: "2.0", method, ...(params !== undefined ? { params } : {}) });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.rejectPending(new Error("ACP client closed."));
    try {
      this.child.stdin.end();
    } catch {
      // Best-effort stdin close before terminating child.
    }
    if (!this.exited) {
      this.child.kill("SIGTERM");
    }
  }

  private writeMessage(payload: Record<string, unknown>, requestId?: AcpJsonRpcId): void {
    try {
      this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    } catch (err) {
      if (requestId !== undefined) {
        const entry = this.pending.get(requestId);
        this.pending.delete(requestId);
        entry?.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const nl = this.buffer.indexOf("\n");
      if (nl === -1) break;
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (!line) continue;
      this.handleLine(line);
    }
  }

  private handleLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(parsed)) return;
    const hasId = typeof parsed.id === "string" || typeof parsed.id === "number";
    const method = typeof parsed.method === "string" ? parsed.method : null;

    if (method !== null && hasId) {
      void this.handleIncomingRequest(parsed.id as AcpJsonRpcId, method, isRecord(parsed.params) ? parsed.params : {});
      return;
    }
    if (method !== null) {
      this.opts.onNotification?.(method, isRecord(parsed.params) ? parsed.params : {});
      return;
    }
    if (hasId) {
      this.handleResponse(parsed.id as AcpJsonRpcId, parsed);
    }
  }

  private handleResponse(id: AcpJsonRpcId, msg: Record<string, unknown>): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if (isRecord(msg.error)) {
      const message = typeof msg.error.message === "string" ? msg.error.message : "ACP JSON-RPC error";
      const code = typeof msg.error.code === "number" ? msg.error.code : -32603;
      entry.reject(Object.assign(new Error(message), { rpcCode: code, data: msg.error.data }));
      return;
    }
    entry.resolve(msg.result);
  }

  private async handleIncomingRequest(
    id: AcpJsonRpcId,
    method: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (!this.opts.onRequest) {
      this.writeMessage({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unsupported client method: ${method}` },
      });
      return;
    }
    try {
      const result = await this.opts.onRequest(method, params);
      if (!this.isClosed) this.writeMessage({ jsonrpc: "2.0", id, result });
    } catch (err) {
      const code = (err as { rpcCode?: number }).rpcCode ?? -32603;
      const message = err instanceof Error ? err.message : String(err);
      if (!this.isClosed) this.writeMessage({ jsonrpc: "2.0", id, error: { code, message } });
    }
  }

  private rejectPending(err: Error): void {
    for (const entry of this.pending.values()) entry.reject(err);
    this.pending.clear();
  }

  private finishExit(err?: Error): void {
    if (this.exited) return;
    this.exited = true;
    this.rejectPending(err ?? new Error("ACP process exited."));
    this.opts.onExit?.(err);
  }
}
