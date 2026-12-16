// Log files: one per process, rotated by size, so that a bug report can say what happened. An error the user sees
// carries a short id that is also in the log, so the two can be matched.

import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { access, appendFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

export interface Log {
  readonly path: string;
  info(text: string): void;
  warn(text: string): void;
  /** Writes the error under a new short id and returns the id. */
  error(context: string, err: unknown): string;
}

/** Rotated files kept beside the current one: `<name>.1.log` is the newest. */
const KEEP = 2;

/** Opens `<dir>/<name>.log` for appending. Before a line would take it past `maxBytes`, the file is rotated. */
export function openLog(dir: string, name: string, maxBytes: number): Log {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.log`);
  const rotated = (n: number) => join(dir, `${name}.${n}.log`);
  let size = existsSync(path) ? statSync(path).size : 0;

  // Synchronous on purpose: the lines before a crash are the ones that matter, and the main process logs little.
  function write(level: string, text: string): void {
    const line = `${new Date().toISOString()} ${level} ${text}\n`;
    const bytes = Buffer.byteLength(line);
    if (size > 0 && size + bytes > maxBytes) {
      rmSync(rotated(KEEP), { force: true });
      for (let n = KEEP - 1; n >= 1; n--) if (existsSync(rotated(n))) renameSync(rotated(n), rotated(n + 1));
      renameSync(path, rotated(1));
      size = 0;
    }
    appendFileSync(path, line);
    size += bytes;
  }

  return {
    path,
    info: (text) => write("info", text),
    warn: (text) => write("warn", text),
    error(context, err) {
      const id = randomBytes(3).toString("hex");
      write("error", `[${id}] ${context}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
      return id;
    },
  };
}

/** A log of plain lines that the main thread never waits on, for a process that talks a lot, such as a session. */
export interface LineLog {
  readonly path: string;
  info(text: string): void;
  warn(text: string): void;
  /** Resolves once every line logged so far is in the file, or has failed. */
  flushed(): Promise<void>;
}

/**
 * Opens `<dir>/<name>.log` for appending off the main thread: lines wait in memory and go out in order, in batches,
 * and the file rotates as `openLog`'s does. A batch that can't be written goes to `failed`, and the lines after it are
 * still tried.
 */
export function openLineLog(dir: string, name: string, maxBytes: number, failed: (err: unknown) => void): LineLog {
  const path = join(dir, `${name}.log`);
  const rotated = (n: number) => join(dir, `${name}.${n}.log`);
  /** The file's size after the last batch; null before the first, or after one failed. */
  let size: number | null = null;
  let pending: string[] = [];
  let draining: Promise<void> | null = null;

  async function sizeNow(): Promise<number> {
    await mkdir(dir, { recursive: true });
    return stat(path).then(
      (s) => s.size,
      (err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return 0;
        throw err;
      },
    );
  }

  async function rotate(): Promise<void> {
    await rm(rotated(KEEP), { force: true });
    for (let n = KEEP - 1; n >= 1; n--) {
      const from = rotated(n);
      const there = await access(from).then(
        () => true,
        () => false,
      );
      if (there) await rename(from, rotated(n + 1));
    }
    await rename(path, rotated(1));
  }

  /** Appends `lines`, rotating before one that would take the file past `maxBytes`; resolves with the size then. */
  async function append(lines: string[]): Promise<number> {
    let written = size ?? (await sizeNow());
    let chunk = "";
    for (const line of lines) {
      const bytes = Buffer.byteLength(line);
      if (written > 0 && written + bytes > maxBytes) {
        if (chunk) await appendFile(path, chunk);
        chunk = "";
        await rotate();
        written = 0;
      }
      chunk += line;
      written += bytes;
    }
    if (chunk) await appendFile(path, chunk);
    return written;
  }

  async function drain(): Promise<void> {
    try {
      while (pending.length > 0) {
        const lines = pending;
        pending = [];
        size = await append(lines).catch((err: unknown) => {
          failed(err);
          return null;
        });
      }
    } finally {
      // Also when `failed` throws: the next line starts a new drain.
      draining = null;
    }
  }

  function write(level: string, text: string): void {
    pending.push(`${new Date().toISOString()} ${level} ${text}\n`);
    draining ??= drain();
  }

  return {
    path,
    info: (text) => write("info", text),
    warn: (text) => write("warn", text),
    async flushed() {
      while (draining !== null) await draining;
    },
  };
}

/** The text of an error dialog: the message, then the id to look for in the log. */
export function withErrorId(message: string, id: string): string {
  return `${message}\n\nError id ${id}. It is in the log: Help › Reveal logs.`;
}

/**
 * A catch for a promise nothing waits on: the error goes to the log under `context`, and its message with the id to
 * `show`, so it reaches the user where it belongs rather than as an unhandled rejection.
 */
export function shownWith(log: Log, context: string, show: (text: string) => void): (err: unknown) => void {
  return (err) => show(withErrorId(err instanceof Error ? err.message : String(err), log.error(context, err)));
}
