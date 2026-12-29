import { AsyncLocalStorage } from "node:async_hooks";

export const IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000;

export type SessionContext = {
  stderr: (text: string) => void;
  onError?: ((err: Error) => boolean) | undefined;
  /** The one the pool made for the same session: what comes from the window runs in that. */
  outer?: SessionContext | undefined;
};

const sessionContext = new AsyncLocalStorage<SessionContext>();

/** Runs `fn` inside a session's async context so stderr writes and uncaught errors stay scoped to that session. */
export function runInSessionContext<T>(ctx: SessionContext, fn: () => T): T {
  return sessionContext.run(ctx, fn);
}

/** Returns the active session context, if running inside one. */
export function currentSessionContext(): SessionContext | undefined {
  return sessionContext.getStore();
}

/** Writes `text` to the current session's stderr when inside a session context, or `process.stderr` otherwise. */
export function writeStderr(text: string): void {
  const ctx = sessionContext.getStore();
  if (ctx) {
    ctx.stderr(text);
    return;
  }
  process.stderr.write(text);
}

/** Routes a fatal error to the current session's boundary when inside a session context; returns true if isolated. */
export function isolateSessionError(err: Error): boolean {
  const onError = sessionContext.getStore()?.onError;
  if (!onError) return false;
  try {
    return onError(err);
  } catch {
    return false;
  }
}

export type Clock = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

/**
 * Idle rule: stop after `timeoutMs` with no tab connected and no agent activity.
 * A connected tab or a running turn keeps the server alive.
 */
export class IdleWatch {
  private clients = 0;
  private busy = false;
  private last: number;
  private timer: unknown = null;

  constructor(
    private onIdle: () => void,
    private timeoutMs = IDLE_TIMEOUT_MS,
    private clock: Clock = realClock,
  ) {
    this.last = clock.now();
    this.arm();
  }

  touch(): void {
    this.last = this.clock.now();
    this.arm();
  }

  setClients(n: number): void {
    this.clients = n;
    this.touch();
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    this.touch();
  }

  stop(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private arm(): void {
    this.stop();
    if (this.clients > 0 || this.busy) return;
    const left = Math.max(0, this.last + this.timeoutMs - this.clock.now());
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      if (this.clients === 0 && !this.busy && this.clock.now() - this.last >= this.timeoutMs) this.onIdle();
      else this.arm();
    }, left);
  }
}

export type StopProcess = Pick<NodeJS.Process, "once" | "on"> & {
  exitCode?: number | string | null | undefined;
};

/** SIGINT, SIGTERM and an unattributed crash run `stop` once; session-attributed errors stay isolated to their session. */
export function installStopHandlers(proc: StopProcess, stop: (reason: string) => void): void {
  let done = false;
  const run = (reason: string) => {
    if (done) return;
    done = true;
    stop(reason);
  };
  proc.once("SIGINT", () => run("SIGINT"));
  proc.once("SIGTERM", () => run("SIGTERM"));
  // The void'd promises are fire-and-forget UI actions: log and keep running, do not stop the session.
  proc.on("unhandledRejection", (reason: unknown) => {
    writeStderr(`moonvane: unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}\n`);
  });
  // `on` rather than `once`: isolating a session-scoped crash must leave this handler active for later errors.
  proc.on("uncaughtException", (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e));
    if (isolateSessionError(err)) return;
    proc.exitCode = 1;
    run(`crash: ${err.message}`);
  });
}
