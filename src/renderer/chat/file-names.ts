// The files and folders `@` finds in the message box (plan LD7), and how a message names one. Pure.

import type { FolderFiles } from "../../main/sessions/folder-files.js";
import { fuzzyScore } from "../fuzzy.js";

/** A file or folder to name in a message. */
export interface NamedFile {
  /** From the session's folder, whole for one outside it; a folder's ends in "/". */
  path: string;
  /** Its own name, and the folder it is in: "" at the top of the session's. */
  name: string;
  at: string;
  /** Claude changed it in this session. */
  changed: boolean;
  isFolder: boolean;
}

/** The most rows the list draws: you type on rather than step past them. */
const MOST = 50;

const lastOf = (path: string) => path.split("/").at(-1) ?? path;
const depthOf = (path: string) => path.split("/").length;

/** `paths` with every folder they are in, each once. */
function withFolders(paths: readonly string[]): string[] {
  const all = new Set(paths);
  for (const path of paths) {
    // One that is in already has the folders over it too.
    for (let end = path.lastIndexOf("/", path.length - 2); end > 0; end = path.lastIndexOf("/", end - 1)) {
      const folder = path.slice(0, end + 1);
      if (all.has(folder)) break;
      all.add(folder);
    }
  }
  return [...all];
}

function namedIn(folder: string, path: string, isOwn: boolean, changed: ReadonlySet<string>): NamedFile {
  const isFolder = path.endsWith("/");
  const bare = isFolder ? path.slice(0, -1) : path;
  const slash = bare.lastIndexOf("/");
  const at = slash < 0 ? "" : bare.slice(0, slash);
  return {
    path: isOwn ? path : `${folder}/${path}`,
    name: path.slice(slash + 1),
    at: isOwn ? at : [lastOf(folder), at].filter(Boolean).join("/"),
    changed: changed.has(`${folder}/${path}`),
    isFolder,
  };
}

/**
 * The files and folders in `read`, the nearest first, by their paths from the folder `from` and whole outside it.
 * `changed` has whole paths.
 */
export function namedFiles(
  read: readonly FolderFiles[],
  changed: ReadonlySet<string>,
  from: string | null,
): NamedFile[] {
  return read.flatMap(({ folder, paths }) =>
    withFolders(paths)
      .map((path) => ({ path, depth: depthOf(path.replace(/\/$/, "")) }))
      .sort((a, b) => a.depth - b.depth || (a.path < b.path ? -1 : 1))
      .map(({ path }) => namedIn(folder, path, folder === from, changed)),
  );
}

/** A match in the name counts double, and its folders are read only without one: a repository can have 100,000 files. */
function scoreOf(query: string, { name, path }: NamedFile): number | null {
  const inName = fuzzyScore(query, [name]);
  return inName === null ? fuzzyScore(query, [path]) : 2 * inName;
}

/** The ones `query` could mean: the one it names in full, then those Claude changed, and the best first among them. */
export function matchFiles(files: readonly NamedFile[], query: string): NamedFile[] {
  const isWhole = ({ path, name }: NamedFile) => path === query || name === query;
  return files
    .flatMap((file) => {
      const score = scoreOf(query, file);
      return score === null ? [] : [{ file, score }];
    })
    .sort(
      (a, b) =>
        Number(isWhole(b.file)) - Number(isWhole(a.file)) ||
        Number(b.file.changed) - Number(a.file.changed) ||
        b.score - a.score ||
        // Nothing typed keeps the folders among the files.
        (query === "" ? 0 : Number(a.file.isFolder) - Number(b.file.isFolder)),
    )
    .slice(0, MOST)
    .map((m) => m.file);
}

/** How a message names it. Claude Code reads a bare name up to a space, and drops what isn't a letter at its end. */
export const mentionOf = (path: string): string => (/\s|[^\w/]\/?$/.test(path) ? `@"${path}"` : `@${path}`);
