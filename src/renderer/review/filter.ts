// The file list's filter (plan FT6): which files it keeps, and where in the names it found its letters.

import type { FileDiff } from "@moonvane/core";
import { fuzzyMatch } from "../fuzzy.js";
import type { Folder } from "./tree.js";

const nameAt = (path: string) => path.lastIndexOf("/") + 1;

/** The places of `query` in `text` where it stands whole, from the first at or after `from`; null when it doesn't. */
function runIn(query: string, text: string, from = 0): number[] | null {
  const at = text.toLowerCase().indexOf(query.toLowerCase(), from);
  return at < 0 ? null : Array.from(query, (_, i) => at + i);
}

/**
 * Where `query` is in the file's name: whole, else letter by letter at the starts of its words, as every search box
 * matches (`uhp` finds UpdateHarvestParameters). Null when it isn't there.
 */
export function foundInName(query: string, path: string): ReadonlySet<number> | null {
  const name = path.slice(nameAt(path));
  const run = runIn(query, name);
  return run ? new Set(run) : (fuzzyMatch(query, [name])?.marks[0] ?? null);
}

/** Where `query` is in what the folder's row says; a run that starts in the folder over it is marked from there on. */
export function foundInFolder(query: string, { path, name }: Folder): ReadonlySet<number> {
  // The row says the end of the path, without its slash.
  const start = path.length - 1 - name.length;
  const run = query === "" ? null : runIn(query, path, Math.max(0, start - query.length + 1));
  return new Set(run?.map((at) => at - start).filter((at) => at >= 0 && at < name.length));
}

/**
 * The files `query` keeps: it is in their name, or whole in their folder's path. Letters strewn over a path would keep
 * nearly every file of a deep one.
 */
export const kept = (files: FileDiff[], query: string): FileDiff[] =>
  files.filter((f) => foundInName(query, f.path) !== null || runIn(query, f.path.slice(0, nameAt(f.path))) !== null);
