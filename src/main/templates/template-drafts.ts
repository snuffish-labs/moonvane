// Template drafts (plan LB11): templates that are still being made, one JSON file each in the profile's
// `template-drafts`. A draft has what you first asked for and the surface drawn so far, and no name and no shelf. The
// folder is no shelf: nothing that lists templates, for the window or for Claude, reads it. No Electron import.

import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { TemplateDraft } from "../../shared/templates.js";

/** What main names a draft by, and its file by: nothing else is a path into the folder. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The most a draft holds, in characters: a draft is written as the talk goes, by whatever the window sends. */
const MOST_ASKED = 16_000;
const MOST_SOURCE = 1_000_000;

const LINK = "It is a link, and MoonVane reads only a file that is itself in the folder";

/** A draft's file: what you asked for, and the source of the surface drawn so far, empty before the first one. */
type Kept = { asked: string; dsl: string };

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

function keptIn(path: string): Kept {
  if (!lstatSync(path).isFile()) throw new Error(LINK);
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(data) || typeof data.asked !== "string" || typeof data.dsl !== "string")
    throw new Error("Its file holds no draft");
  return { asked: data.asked, dsl: data.dsl };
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
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify({ asked, dsl: "" } satisfies Kept, null, 2)}\n`, {
    flag: "wx",
  });
  return id;
}

/** The source of the surface drawn so far in the draft `id`: empty before the first one. */
export const readDraft = (dir: string, id: string): string => keptIn(draftPath(dir, id)).dsl;

/** Keeps `dsl` as what is drawn in the draft `id`, whether or not it is a surface that can be shown yet. */
export function writeDraft(dir: string, id: string, dsl: string): void {
  if (dsl.length > MOST_SOURCE) throw new Error(`That is more than a draft keeps: ${MOST_SOURCE} characters`);
  const path = draftPath(dir, id);
  keep(path, { ...keptIn(path), dsl });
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
    const { asked, dsl } = keptIn(path);
    return { id, asked, changed: stat.mtimeMs, ...drawnIn(dsl) };
  } catch (err) {
    // It lists all the same, so that you can delete it.
    const message = err instanceof Error ? err.message : String(err);
    return {
      id,
      asked: "",
      title: null,
      drawn: false,
      changed: stat.mtimeMs,
      problem: { message, line: null, col: null },
    };
  }
}

/** Your drafts in `dir`, the one changed last first. A draft whose file can't be read lists with why. */
export function listDrafts(dir: string): TemplateDraft[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    // No draft was started yet.
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
  return names
    .flatMap((name) => {
      const id = name.replace(/\.json$/, "");
      return name !== id && ID.test(id) ? (draftIn(dir, id) ?? []) : [];
    })
    .sort((a, b) => b.changed - a.changed);
}
