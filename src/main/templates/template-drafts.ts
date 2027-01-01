// Template drafts (plan LB11): templates that are still being made, one JSON file each in the profile's
// `template-drafts`. A draft has what you first asked for, the surface drawn so far, the data to try it with and where
// its talk with Claude is, and no name and no shelf. The folder is no shelf: nothing that lists templates, for the
// window or for Claude, reads it. No Electron import.

import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { TEMPLATE_DRAFT_MOST } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { DraftDrawn, TemplateDraft } from "../../shared/templates.js";

/**
 * What main names a draft by, and its file by: nothing else is a path into the folder. A Claude Code session's id has
 * the same form.
 */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * The most a draft holds, in characters: a draft is written as the talk goes, by whatever the window and its session
 * send.
 */
const MOST_ASKED = 16_000;
const { size: MOST_SOURCE, others: MOST_OTHERS, name: MOST_NAME } = TEMPLATE_DRAFT_MOST;

const LINK = "It is a link, and MoonVane reads only a file that is itself in the folder";

/** Where a draft's talk with Claude is: its folder, and the Claude Code session it goes on in, null before it has one. */
export type Talk = { cwd: string; session: string | null };

/**
 * A draft's file: what you asked for, the source of the surface drawn so far, empty before the first one, the name of
 * the data it shows and the other sets to try it with, and its talk, null for a draft nobody talked about yet.
 */
type Kept = { asked: string; talk: Talk | null } & DraftDrawn;

/**
 * Where the draft `id` is in `dir`. Throws for anything that isn't a draft's id, and for a draft that is gone. A link
 * someone put there by that name has a path too, so that it can be deleted; it is never read.
 */
export function draftPath(dir: string, id: string): string {
  const path = join(dir, `${id}.json`);
  if (!ID.test(id) || lstatSync(path, { throwIfNoEntry: false }) === undefined)
    throw new Error("There is no such draft");
  return path;
}

const NO_DRAFT = "Its file holds no draft";

function othersOf(sets: unknown): DraftDrawn["others"] {
  if (!Array.isArray(sets) || sets.length > MOST_OTHERS) throw new Error(NO_DRAFT);
  return sets.map((set: unknown) => {
    if (!isObject(set) || typeof set.name !== "string" || !isObject(set.data)) throw new Error(NO_DRAFT);
    return { name: set.name, data: set.data };
  });
}

function talkOf(talk: unknown): Talk | null {
  if (talk === null) return null;
  if (!isObject(talk) || typeof talk.cwd !== "string") throw new Error(NO_DRAFT);
  const { cwd, session } = talk;
  if (session !== null && (typeof session !== "string" || !ID.test(session))) throw new Error(NO_DRAFT);
  return { cwd, session };
}

function keptIn(path: string): Kept {
  if (!lstatSync(path).isFile()) throw new Error(LINK);
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(data) || typeof data.asked !== "string" || typeof data.dsl !== "string") throw new Error(NO_DRAFT);
  // A draft from before it had a talk has none of the three.
  const { asked, dsl, shown = null, others = [], talk = null } = data;
  if (shown !== null && typeof shown !== "string") throw new Error(NO_DRAFT);
  return { asked, dsl, shown, others: othersOf(others), talk: talkOf(talk) };
}

/** In one rename, so a crash leaves the draft as it was. */
function keep(path: string, kept: Kept): void {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(kept, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
}

/** Starts a draft from what you asked for, and returns its id. */
export function startDraft(dir: string, asked: string): string {
  if (asked.trim() === "") throw new Error("A draft starts from what you want the template to show");
  if (asked.length > MOST_ASKED) throw new Error(`That is more than a draft keeps: ${MOST_ASKED} characters`);
  mkdirSync(dir, { recursive: true });
  const id = randomUUID();
  const fresh: Kept = { asked, dsl: "", shown: null, others: [], talk: null };
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(fresh, null, 2)}\n`, { flag: "wx" });
  return id;
}

/** All that the draft `id` keeps: what the window shows of it, and what its talk starts from or goes on with. */
export const readDraft = (dir: string, id: string): Kept => keptIn(draftPath(dir, id));

/**
 * Keeps a part of the draft `id` in place of what it had of that: `dsl`, what is drawn, whether or not it is a surface
 * that can be shown yet; `shown` and `others`, the data to try it with; `talk`, where its talk with Claude is.
 */
export function writeDraft(dir: string, id: string, part: Partial<Omit<Kept, "asked">>): void {
  const { dsl = "", shown = null, others = [], talk = null } = part;
  // As it is read: a talk that isn't one would leave a file that holds no draft.
  if (typeof talk?.session === "string" && !ID.test(talk.session))
    throw new Error("A draft's talk is in a Claude Code session, named by its id");
  if (dsl.length > MOST_SOURCE) throw new Error(`That is more than a draft keeps: ${MOST_SOURCE} characters`);
  if (JSON.stringify(others).length > MOST_SOURCE)
    throw new Error(`That is more data than a draft keeps: ${MOST_SOURCE} characters`);
  if (others.length > MOST_OTHERS)
    throw new Error(`A draft is tried with ${MOST_OTHERS} sets of data at most beside the one it shows`);
  const names = [...(shown === null ? [] : [shown]), ...others.map((set) => set.name)];
  if (names.some((name) => name.trim() === "" || name.length > MOST_NAME))
    throw new Error(`Each set of data has a name, of ${MOST_NAME} characters at most`);
  const path = draftPath(dir, id);
  const before = keptIn(path);
  const after = { ...before, ...part };
  // What a session says again, as it does when MoonVane comes back to it, doesn't make the draft the one changed last.
  if (JSON.stringify(after) !== JSON.stringify(before)) keep(path, after);
}

/** The source the draft `id` has, empty with nothing drawn; null for one that is gone or whose file can't be read. */
export function draftSource(dir: string, id: string): string | null {
  try {
    return readDraft(dir, id).dsl;
  } catch {
    // Its session starts all the same: the list says what is wrong with the draft.
    return null;
  }
}

/**
 * The id of the surface the draft `id` holds, which its session goes on drawing. Null with nothing drawn that reads
 * as a surface, and for a draft that is gone or whose file can't be read: the first surface drawn then begins it.
 */
function draftSurface(dir: string, id: string): string | null {
  const { surface } = parseAndValidateSurface(draftSource(dir, id) ?? "");
  return surface ? extractSurfaceSummary(surface).id : null;
}

/**
 * The session host's flag for a session that makes the draft `makes`: the surface it goes on drawing. In one word,
 * since Claude named the surface. None for any other session, and before anything is drawn.
 */
export function draftArgs(dir: string, makes: string | undefined): string[] {
  const surface = makes === undefined ? null : draftSurface(dir, makes);
  return surface === null ? [] : [`--draft-surface=${surface}`];
}

/** The draft whose talk goes on in the Claude Code session `session`, by its id; null when that is no draft's talk. */
export function draftOfTalk(dir: string, session: string): string | null {
  const its = idsIn(dir).find((id) => {
    try {
      return keptIn(join(dir, `${id}.json`)).talk?.session === session;
    } catch {
      // A file that can't be read is no session's draft: the list says what is wrong with it.
      return false;
    }
  });
  return its ?? null;
}

/** Removes the draft `id` for good: for one that was saved as a template. */
export const dropDraft = (dir: string, id: string): void => rmSync(draftPath(dir, id));

/** What the window lists of the surface drawn so far. Read as text and never run. */
function drawnIn(dsl: string): Pick<TemplateDraft, "title" | "drawn" | "problem"> {
  if (dsl.trim() === "") return { title: null, drawn: false, problem: null };
  const { surface, diagnostics } = parseAndValidateSurface(dsl);
  const error = diagnostics.find((d) => d.severity === "error");
  return {
    title: surface ? extractSurfaceSummary(surface).title : null,
    drawn: true,
    problem: error
      ? { message: error.message, line: error.line, col: error.col }
      : surface
        ? null
        : { message: "It has no surface", line: null, col: null },
  };
}

/** What the window lists of the draft `id`; null for one that went away since the folder was read. */
function draftIn(dir: string, id: string): TemplateDraft | null {
  const path = join(dir, `${id}.json`);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  try {
    const { asked, dsl, talk } = keptIn(path);
    return { id, asked, folder: talk?.cwd ?? null, changed: stat.mtimeMs, ...drawnIn(dsl) };
  } catch (err) {
    // It lists all the same, so that you can delete it.
    const message = err instanceof Error ? err.message : String(err);
    return {
      id,
      asked: "",
      folder: null,
      title: null,
      drawn: false,
      changed: stat.mtimeMs,
      problem: { message, line: null, col: null },
    };
  }
}

/** The ids of the drafts in `dir`, by their files' names. */
function idsIn(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    // No draft was started yet.
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
  return names.flatMap((name) => {
    const id = name.replace(/\.json$/, "");
    return name !== id && ID.test(id) ? [id] : [];
  });
}

/** Your drafts in `dir`, the one changed last first. A draft whose file can't be read lists with why. */
export function listDrafts(dir: string): TemplateDraft[] {
  return idsIn(dir)
    .flatMap((id) => draftIn(dir, id) ?? [])
    .sort((a, b) => b.changed - a.changed);
}
