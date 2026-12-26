import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeStderr } from "./lifecycle.js";
import { alive, processStart } from "./process.js";
import { VC_DIR } from "./session-store.js";

/** Live lock handles owned by this process, so a shared `--pool` PID never deadlocks on a leaked or released lock. */
const liveTokens = new Set<string>();

/** The lock file's text: owner pid + start time on line 1, and an in-process handle token on line 2. */
const lockText = (pid: number, token: string) => `${`${pid} ${processStart(pid) ?? ""}`.trim()}\n${token}`;

function parseLock(text: string): { pid: number; start: string; token: string | null } | null {
  const [firstLine = "", secondLine = ""] = text.trim().split(/\r?\n/);
  const [pidPart, ...start] = firstLine.trim().split(" ");
  const pid = Number(pidPart);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  return { pid, start: start.join(" "), token: secondLine.trim() || null };
}

/** Whether the process a lock file names still runs: same pid, start time, and (within this process) active handle. */
function ownerAlive(text: string): number | null {
  const parsed = parseLock(text);
  if (!parsed || !alive(parsed.pid)) return null;
  // A lock written before start times were kept names only a pid: trust it.
  if (parsed.start && processStart(parsed.pid) !== parsed.start) return null;
  // Within the same pool process, a tokened lock is live only while its handle has not been released.
  if (parsed.pid === process.pid && parsed.token !== null && !liveTokens.has(parsed.token)) return null;
  return parsed.pid;
}

/** Creates `file` with `text` in one step, never over an existing one: written beside it, then hard-linked in. */
function claim(file: string, text: string): boolean {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  try {
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return false;
  } finally {
    rmSync(tmp, { force: true });
  }
}

function makeRelease(file: string, text: string, pid: number, token: string): () => void {
  if (pid === process.pid) liveTokens.add(token);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      if (readFileSync(file, "utf8") === text) rmSync(file, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
        const msg = e instanceof Error ? e.message : String(e);
        writeStderr(`moonvane: could not remove lock ${file}: ${msg}\n`);
      }
    } finally {
      liveTokens.delete(token);
    }
  };
}

function moveAsideStale(file: string, seen: string, busy: (owner: number) => Error): void {
  const aside = `${file}.${randomBytes(6).toString("hex")}.stale`;
  try {
    renameSync(file, aside);
  } catch {
    return;
  }
  const moved = readFileSync(aside, "utf8");
  if (moved !== seen) {
    const other = ownerAlive(moved);
    if (other !== null && claim(file, moved)) {
      rmSync(aside, { force: true });
      throw busy(other);
    }
  }
  rmSync(aside, { force: true });
}

/**
 * One app server per forked session: a second `--fork <id>` is refused while the first runs.
 * The lock file is never seen half-written (claim), and a stale one is moved aside by rename before
 * this run claims the name, so two runs taking over the same stale lock cannot both win. Returns the
 * release function.
 */
export function lockFork(root: string, id: string, pid = process.pid): () => void {
  const dir = join(root, VC_DIR, "locks");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${id}.pid`);
  const token = randomBytes(12).toString("hex");
  const text = lockText(pid, token);
  const busy = (owner: number) =>
    new Error(`Session ${id} is already open in MoonVane (pid ${owner}). Use that window, or stop it first.`);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (claim(file, text)) return makeRelease(file, text, pid, token);
    let seen: string;
    try {
      seen = readFileSync(file, "utf8");
    } catch {
      continue; // released meanwhile
    }
    const owner = ownerAlive(seen);
    if (owner !== null) throw busy(owner);
    // Stale: move it aside. Another run may have taken it over since it was read; then its lock is put back.
    moveAsideStale(file, seen, busy);
  }
  throw new Error(`Could not lock session ${id}`);
}
