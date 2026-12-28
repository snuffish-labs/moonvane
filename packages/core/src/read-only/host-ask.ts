// One ask of a host in its own utilityProcess (a handoff, an Ask phase N, a first read): it answers once and ends. No
// Electron import: main passes `utilityProcess.fork` in, and tests a fake process.

import { createInterface } from "node:readline";

/** The part of Electron's `UtilityProcess` an ask uses. */
export type HostProcess = {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: unknown): void;
  once(event: "message", fn: (data: unknown) => void): unknown;
  once(event: "exit", fn: (code: number) => void): unknown;
  once(event: "spawn", fn: () => void): unknown;
  kill(): boolean;
};

/** Main's message that ends an ask: the host stops its query, which takes Claude Code with it, and exits. */
export const STOP = { type: "stop" };
/** How long a host gets to end itself before main kills it. */
export const STOP_GRACE_MS = 2_000;

/**
 * Stops a host. A message, since `kill` does nothing before the process is up and on Windows ends it without a word,
 * and Claude Code would go on alone; a process that isn't up yet gets the message once it is. One that doesn't end
 * itself in time is killed.
 */
export function stopHost(child: HostProcess): void {
  const timer = setTimeout(() => {
    if (!child.kill()) child.once("spawn", () => child.kill());
  }, STOP_GRACE_MS);
  child.once("exit", () => clearTimeout(timer));
  child.postMessage(STOP);
}

export type Host = {
  /** What the user and the log call it, such as "Claude's handoff". */
  name: string;
  /** Forks its process in `cwd`. */
  fork(cwd: string): HostProcess;
  /** Where the host's start and its stdout and stderr lines go. */
  log: { info(text: string): void; warn(text: string): void };
  /** How long main waits before it stops the process; absent, a request's own timeoutMs gets a grace window. */
  timeoutMs?: number;
};

/** Grace past a request's own time limit before main kills a wedged child process. */
export const WATCHDOG_GRACE_MS = 10_000;

function watchdogFor(
  hostTimeoutMs: number | undefined,
  requestTimeoutMs: number | undefined,
): { waitMs: number; labelMs: number } | null {
  if (requestTimeoutMs !== undefined) {
    const graceMs = requestTimeoutMs + WATCHDOG_GRACE_MS;
    if (hostTimeoutMs !== undefined && hostTimeoutMs < graceMs) {
      return { waitMs: hostTimeoutMs, labelMs: hostTimeoutMs };
    }
    return { waitMs: graceMs, labelMs: requestTimeoutMs };
  }
  if (hostTimeoutMs !== undefined) return { waitMs: hostTimeoutMs, labelMs: hostTimeoutMs };
  return null;
}

/**
 * Forks `host` in `request.cwd`, sends it `request` and resolves with its one answer, which `parse` checks. Rejects
 * when the answer doesn't parse, or the process ends or runs out of time first. Aborting `signal` stops the process and
 * rejects too; aborted already, none is forked.
 */
export function askHost<R extends { cwd: string; timeoutMs?: number | undefined }, T>(
  host: Host,
  request: R,
  parse: (value: unknown) => T,
  signal?: AbortSignal,
): Promise<T> {
  const { name, log } = host;
  if (signal?.aborted) return Promise.reject(new Error(`${name} was cancelled`));
  const watchdog = watchdogFor(host.timeoutMs, request.timeoutMs);
  const child = host.fork(request.cwd);
  log.info(`${name} started in ${request.cwd} (pid ${child.pid})`);
  const stdout = child.stdout ? createInterface({ input: child.stdout }) : null;
  const stderr = child.stderr ? createInterface({ input: child.stderr }) : null;
  stdout?.on("line", (l) => log.info(`${name}: ${l}`));
  stderr?.on("line", (l) => log.warn(`${name}: ${l}`));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      stdout?.close();
      stderr?.close();
      fn();
    };
    const cancel = () =>
      finish(() => {
        stopHost(child);
        reject(new Error(`${name} was cancelled`));
      });
    signal?.addEventListener("abort", cancel, { once: true });
    const timer =
      watchdog === null
        ? undefined
        : setTimeout(() => {
            finish(() => {
              stopHost(child);
              reject(new Error(`${name} took longer than ${watchdog.labelMs / 60_000} minutes and was stopped`));
            });
          }, watchdog.waitMs);
    child.once("message", (value) => {
      finish(() => {
        try {
          resolve(parse(value));
        } catch (err) {
          reject(err);
        }
      });
    });
    child.once("exit", (code) => {
      finish(() => reject(new Error(`${name} ended (code ${code}) before it answered`)));
    });
    try {
      child.postMessage(request);
    } catch (err) {
      finish(() => {
        stopHost(child);
        reject(err);
      });
    }
  });
}
