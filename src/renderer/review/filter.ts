// The file list's filter (plan FT6): which files it keeps, and where in the names it found its letters.

import type { FileDiff } from "@moonvane/core";
import { fuzzyMatch } from "../fuzzy.js";
import type { Folder } from "./tree.js";

const lower = (text: string) => text.toLowerCase();

/**
 * The places in `name`, which starts at `start` in `path`, of the first whole `query` that reaches it: one that starts in
 * the folders over it counts from the name on.
 */
function runTo(query: string, path: string, start: number, name: string): number[] {
  const at = query === "" ? -1 : lower(path).indexOf(lower(query), Math.max(0, start - query.length + 1));
  return at < 0 ? [] : Array.from(query, (_, i) => at + i - start).filter((i) => i >= 0 && i < name.length);
}

/**
 * Where `query` is in the file's name: whole, else letter by letter at the starts of its words, as every search box
 * matches (`uhp` finds UpdateHarvestParameters). Null when it isn't there.
 */
export function foundInName(query: string, path: string): ReadonlySet<number> | null {
  const start = path.lastIndexOf("/") + 1;
  const name = path.slice(start);
  const run = runTo(query, path, start, name);
  return run.length > 0 ? new Set(run) : (fuzzyMatch(query, [name])?.marks[0] ?? null);
}

/** Where `query` stands whole in what the folder's row says: the end of its path, without the slash. */
export const foundInFolder = (query: string, { path, name }: Folder): ReadonlySet<number> =>
  new Set(runTo(query, path, path.length - 1 - name.length, name));

/**
 * The files `query` keeps: it is in their name, or whole in their path. Letters strewn over a path would keep nearly
 * every file of a deep one.
 */
export const kept = (files: FileDiff[], query: string): FileDiff[] =>
  files.filter((f) => foundInName(query, f.path) !== null || lower(f.path).includes(lower(query)));
