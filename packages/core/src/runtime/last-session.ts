import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SESSION_ID } from "../conversation/history.js";
import { VC_DIR } from "./session-store.js";
import { shellQuote } from "./shell-quote.js";

/** The last Claude Code session MoonVane ran in a repo, for `--continue` and the resume line. */
export type LastSession = {
  sessionId: string;
  cwd: string;
  /** The trust answer it ran with: project settings and hooks loaded or not. */
  trusted: boolean;
  /** Back to CLI was used: a terminal may now be appending to the same session. */
  handedOver: boolean;
  at: number;
};

export function lastSessionPath(artifactRoot: string): string {
  return join(artifactRoot, VC_DIR, "last-session.json");
}

/** Written beside it and renamed over it, mode 0600: a crash mid-write never leaves half a file. */
export function writeLastSession(artifactRoot: string, value: LastSession): void {
  const dir = join(artifactRoot, VC_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = lastSessionPath(artifactRoot);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

/** The stored session, or null when there is none or the file is not one MoonVane wrote. */
export function readLastSession(artifactRoot: string): LastSession | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(lastSessionPath(artifactRoot), "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const v = raw as Partial<LastSession>;
    if (typeof v.sessionId !== "string" || !SESSION_ID.test(v.sessionId) || typeof v.cwd !== "string") return null;
    return {
      sessionId: v.sessionId,
      cwd: v.cwd,
      trusted: v.trusted === true,
      handedOver: v.handedOver === true,
      at: typeof v.at === "number" ? v.at : 0,
    };
  } catch {
    return null;
  }
}

/** Marks the stored session as handed over to the terminal, if it is that session. */
export function markHandedOver(artifactRoot: string, sessionId: string): void {
  const last = readLastSession(artifactRoot);
  if (last && last.sessionId === sessionId)
    writeLastSession(artifactRoot, { ...last, handedOver: true, at: Date.now() });
}

/** `trusted` null: not known, so MoonVane asks again. */
export type ContinueTarget = {
  sessionId: string;
  cwd: string;
  trusted: boolean | null;
  fork: boolean;
  note: string | null;
};

/**
 * What `--continue` resumes. Sessions are kept per folder, so another folder is refused.
 * After Back to CLI the terminal may be writing to that session too, so it forks unless `--force`.
 */
export function continueTarget(last: LastSession | null, cwd: string, force: boolean): ContinueTarget {
  if (!last)
    throw new Error(
      "There is no earlier MoonVane session for this repository. Start one in MoonVane without --continue.",
    );
  if (last.cwd !== cwd) {
    throw new Error(
      `The last MoonVane session ran in ${last.cwd}, not here. Open that folder in MoonVane with --continue.`,
    );
  }
  if (last.handedOver && !force) {
    return {
      sessionId: last.sessionId,
      cwd,
      trusted: last.trusted,
      fork: true,
      note: `Session ${last.sessionId.slice(0, 8)} was handed to the terminal, so MoonVane continues it as a copy. Use --force to resume it in place once the terminal is closed.`,
    };
  }
  return { sessionId: last.sessionId, cwd, trusted: last.trusted, fork: false, note: null };
}

/**
 * What `--resume <id>` resumes: that session in place, as MoonVane restarts a session whose process ended (plan 7b).
 * Another session of the folder may have been stored since, so the stored trust answer and hand-over count only when
 * they are this session's.
 */
export function resumeTarget(sessionId: string, last: LastSession | null, cwd: string): ContinueTarget {
  if (last?.sessionId === sessionId && last.cwd === cwd) return continueTarget(last, cwd, false);
  return { sessionId, cwd, trusted: null, fork: false, note: null };
}

/** The line a session host prints when it stops, so the session can be picked up again. */
export function resumeLine(sessionId: string, cwd: string): string {
  return `\nTo continue this session, at MoonVane's repository root: npm start -- --dir ${shellQuote(cwd)} -- --continue\n  (or in a terminal: claude --resume ${sessionId})\n`;
}
