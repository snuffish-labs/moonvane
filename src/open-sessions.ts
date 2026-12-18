// The sessions open when Klådler last ran (plan M2, sessions that survive): main keeps them in a file in its profile
// and resumes each one on launch. No Electron import, so tests read and write real files.

import { SESSION_ID } from "@kladler/core/history";
import { readJsonFile, writeJsonAtomic } from "@kladler/core/json-file";
import type { PermissionMode } from "@kladler/core/protocol";
import type { HandoffLink } from "./handoffs.js";
import { modelOf, modeOf } from "./shell.js";
import { type SavedWorkspace, savedWorkspacesOf } from "./workspaces.js";

export type OpenSession = {
  cwd: string;
  /** The Claude Code session to go on with; null when it never got one, so it starts afresh in `cwd`. */
  resume: string | null;
  mode: PermissionMode | null;
  /** The model it was started on; null is the user's own. */
  model: string | null;
  /** The name the user gave it; null names it after what it is about, else its folder. */
  title: string | null;
  /** The handoff it started from (plan M4, HO1d); null for any other start. */
  handoff: HandoffLink | null;
  /** The user marked its work finished (Mark done). */
  done: boolean;
};

/** The file: the sessions, and the sidebar's workspaces naming them by their place in that list (decision 0026). */
export type OpenSessions = { sessions: OpenSession[]; workspaces: SavedWorkspace[] };

/** What a launch reads: the file, and why its workspaces were left out, when they were. */
export type ReadOpenSessions = OpenSessions & { layoutError: Error | null };

/**
 * What was saved; none when the file isn't there yet. Throws on a file that isn't one. Workspaces that aren't ones
 * are left out with their error, so the sessions still come back, each in a row of its own.
 */
export async function readOpenSessions(file: string): Promise<ReadOpenSessions> {
  const data = await readJsonFile(file);
  if (data === undefined) return { sessions: [], workspaces: [], layoutError: null };
  // Files written before workspaces (plan M8) are the list alone; each session comes back in a row of its own.
  const { sessions, workspaces = [] } = Array.isArray(data)
    ? { sessions: data }
    : typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : {};
  if (!Array.isArray(sessions)) throw new Error(`${file} is not a list of sessions`);
  const list = sessions.map((item: unknown) => openSessionOf(item, file));
  try {
    return { sessions: list, workspaces: savedWorkspacesOf(workspaces, list.length, file), layoutError: null };
  } catch (err) {
    return { sessions: list, workspaces: [], layoutError: err instanceof Error ? err : new Error(String(err)) };
  }
}

/** Replaces what was saved in one step, so a crash mid-write leaves the old file, not half a file. */
export async function writeOpenSessions(file: string, open: OpenSessions): Promise<void> {
  await writeJsonAtomic(file, open);
}

function openSessionOf(item: unknown, file: string): OpenSession {
  const {
    cwd,
    resume,
    mode,
    model = null,
    title = null,
    handoff = null,
    done = false,
  } = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
  if (typeof cwd !== "string" || cwd === "") throw new Error(`${file}: a session has no folder`);
  if (resume !== null && !(typeof resume === "string" && SESSION_ID.test(resume))) {
    throw new Error(`${file}: "${String(resume)}" is not a session id`);
  }
  // Files written before Rename have no title.
  if (title !== null && typeof title !== "string") throw new Error(`${file}: a session's title is not text`);
  // Files written before Mark done have no done.
  if (typeof done !== "boolean") throw new Error(`${file}: a session's done is not true or false`);
  // Files written before the New session sheet's model picker have no model.
  return { cwd, resume, mode: modeOf(mode), model: modelOf(model), title, handoff: linkOf(handoff, file), done };
}

/** A session's handoff link; files written before handoffs (HO1d) have none. */
function linkOf(value: unknown, file: string): HandoffLink | null {
  if (value === null) return null;
  const {
    file: path,
    phase,
    tokens,
    from,
    at,
  } = typeof value === "object" ? (value as Record<string, unknown>) : ({} as Record<string, unknown>);
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  if (typeof path !== "string" || !count(phase) || !count(tokens) || !count(at) || typeof from !== "string") {
    throw new Error(`${file}: a session's handoff is not one`);
  }
  return { file: path, phase, tokens, from, at };
}
