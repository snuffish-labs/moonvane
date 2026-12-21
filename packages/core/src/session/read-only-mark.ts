// Which Claude Code sessions are read-only, as empty files named by session id. Claude Code's transcript doesn't say, so
// without a mark a session resumed or forked from History would come back with every tool.

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SESSION_ID } from "../history.js";

const marksDir = () => join(homedir(), ".moonvane", "read-only");

/** Throws when the mark can't be written. */
export function markReadOnly(sessionId: string): void {
  if (!SESSION_ID.test(sessionId)) throw new Error(`"${sessionId}" is not a session id`);
  mkdirSync(marksDir(), { recursive: true });
  writeFileSync(join(marksDir(), sessionId), "");
}

/** Throws when the marks can't be read, so a session never gets write tools because its mark was out of reach. */
export function isMarkedReadOnly(sessionId: string): boolean {
  return SESSION_ID.test(sessionId) && statSync(join(marksDir(), sessionId), { throwIfNoEntry: false }) !== undefined;
}
