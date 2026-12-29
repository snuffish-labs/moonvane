// The files `@` finds in the message box (plan LD7). No Electron import, so tests read real folders.

import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { git } from "@moonvane/core/diff";
import { inGit } from "./session-folder.js";

/** A folder and the paths of its files from there. A repository inside it that git doesn't look into ends in "/". */
export type FolderFiles = {
  folder: string;
  paths: string[];
  /** Why it couldn't be read; absent when it could. */
  problem?: string;
};

/** A home folder can hold millions. */
const MOST_OUTSIDE_GIT = 20_000;

async function gitFiles(folder: string): Promise<string[]> {
  const list = async (...which: string[]) =>
    (await git(folder, ["ls-files", "-z", ...which])).split("\0").filter(Boolean);
  const [all, deleted] = await Promise.all([list("--cached", "--others", "--exclude-standard"), list("--deleted")]);
  // A file in conflict is listed once for each side.
  const there = new Set(all);
  for (const path of deleted) there.delete(path);
  return [...there];
}

/** What a folder inside the listed one holds; nothing where you may not look, or when it went meanwhile. */
async function inside(folder: string): Promise<Dirent[]> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (err) {
    if (["EACCES", "EPERM", "ENOENT"].includes((err as NodeJS.ErrnoException).code ?? "")) return [];
    throw err;
  }
}

/** Folder by folder, the nearest first, so a cut leaves out what is deepest. */
async function walk(root: string): Promise<string[]> {
  const files: string[] = [];
  const folders = [""];
  for (const at of folders) {
    const found = at === "" ? await readdir(root, { withFileTypes: true }) : await inside(join(root, at));
    for (const { name, isFolder } of found.map((f) => ({ name: f.name, isFolder: f.isDirectory() }))) {
      if (name.startsWith(".") || name === "node_modules") continue;
      if (isFolder) folders.push(`${at}${name}/`);
      else files.push(`${at}${name}`);
      if (files.length === MOST_OUTSIDE_GIT) return files;
    }
  }
  return files;
}

/** In a repository those git has or would take, elsewhere those that aren't hidden. */
async function pathsIn(folder: string): Promise<string[]> {
  const known = inGit(folder) ? await gitFiles(folder) : [];
  // Git lists nothing of a folder that the repository around it ignores.
  return known.length > 0 ? known : walk(folder);
}

/** The files in `folder`. One that can't be read says why, so the others a session works in still have theirs. */
export const folderFiles = (folder: string): Promise<FolderFiles> =>
  pathsIn(folder).then(
    (paths) => ({ folder, paths }),
    (err: unknown) => ({ folder, paths: [], problem: err instanceof Error ? err.message : String(err) }),
  );
