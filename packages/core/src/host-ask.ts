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
  kill(): boolean;
};

export type Host = {
  /** What the user and the log call it, such as "Claude's handoff". */
  name: string;
  /** Forks its process in `cwd`. */
  fork(cwd: string): HostProcess;
  /** Where the host's start and its stdout and stderr lines go. */
  log: { info(text: string): void; warn(text: string): void };
  /** How long main waits before it stops the process; absent, the host stops itself. */
  timeoutMs?: number;
};

/**
 * Forks `host` in `request.cwd`, sends it `request` and resolves with its one answer, which `parse` checks. Rejects
 * when the answer doesn't parse, or the process ends or runs out of time first.
 */
export function askHost<R extends { cwd: string }, T>(
  host: Host,
  request: R,
  parse: (value: unknown) => T,
): Promise<T> {
  const { name, log, timeoutMs } = host;
  const child = host.fork(request.cwd);
  log.info(`${name} started in ${request.cwd} (pid ${child.pid})`);
  if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => log.info(`${name}: ${l}`));
  if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => log.warn(`${name}: ${l}`));
  return new Promise((resolve, reject) => {
    const timer =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            reject(new Error(`${name} took longer than ${timeoutMs / 60_000} minutes and was stopped`));
            child.kill();
          }, timeoutMs);
    child.once("message", (value) => {
      clearTimeout(timer);
      try {
        resolve(parse(value));
      } catch (err) {
        reject(err);
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`${name} ended (code ${code}) before it answered`));
    });
    child.postMessage(request);
  });
}
