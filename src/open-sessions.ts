// The sessions open when Klådler last ran (plan M2, sessions that survive): main keeps them in a file in its profile
// and resumes each one on launch. No Electron import, so tests read and write real files.

import { SESSION_ID } from "@kladler/core";
import type { PermissionMode } from "@kladler/core/protocol";
import type { HandoffLink } from "./handoffs.js";
import { readJsonFile, writeJsonAtomic } from "./json-file.js";
import { modelOf, modeOf } from "./shell.js";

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

/** The saved list; none when the file isn't there yet. Throws on a file that isn't a list of sessions. */
export async function readOpenSessions(file: string): Promise<OpenSession[]> {
  const data = await readJsonFile(file);
  if (data === undefined) return [];
  if (!Array.isArray(data)) throw new Error(`${file} is not a list of sessions`);
  return data.map((item: unknown) => openSessionOf(item, file));
}

/** Replaces the saved list in one step, so a crash mid-write leaves the old list, not half a file. */
export async function writeOpenSessions(file: string, list: OpenSession[]): Promise<void> {
  await writeJsonAtomic(file, list);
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
