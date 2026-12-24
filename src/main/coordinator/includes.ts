// The files git ignores that a repository asks to have in its new worktrees, in a `.worktreeinclude` at its root, as Claude
// Code does for the worktrees it makes (decision 1601). No Electron import, so tests use real git.

import { existsSync, lstatSync } from "node:fs";
import { constants, copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { git } from "@moonvane/core/diff";
import { ignoredIn, MADE_AGAIN } from "./keeps.js";

const INCLUDES = ".worktreeinclude";

/**
 * The files in the checkout `dir` that match a pattern of its `.worktreeinclude`, written as in a `.gitignore`, and that
 * git ignores: one it doesn't is yours to commit. Not a link, which could lead out of the repository, nor what is in a
 * folder tools make again, such as a package's own `.env`, unless a pattern names that folder.
 */
export async function includedIn(dir: string): Promise<string[]> {
  const file = join(dir, INCLUDES);
  if (!existsSync(file)) return [];
  const list = ["ls-files", "-z", "--others", "--ignored", `--exclude-from=${file}`];
  const named = await git(dir, list);
  // With this it lists a folder that a pattern names by the folder itself.
  const folders = new Set((await git(dir, [...list, "--directory"])).split("\0"));
  const isMadeAgain = (path: string): boolean => {
    const folder = foldersOver(path).find((over) => MADE_AGAIN.test(over));
    return folder !== undefined && !folders.has(folder);
  };
  const ignored = new Set(await ignoredIn(dir));
  const isIgnored = (path: string): boolean =>
    ignored.has(path) || (path.includes("/") && foldersOver(path).some((folder) => ignored.has(folder)));
  return named
    .split("\0")
    .filter((path) => path && isIgnored(path) && !isMadeAgain(path) && lstatSync(join(dir, path)).isFile());
}

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/** The folders `path` is in, as git lists them: `a/b/c` is in `a/` and `a/b/`. */
const foldersOver = (path: string): string[] =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, i, folders) => `${folders.slice(0, i + 1).join("/")}/`);

/**
 * Copies `files` of the checkout `from` to the same places in its worktree `to`, over nothing that is there, nor through
 * a folder that is a link there, which could lead out of it. Stops with an error once `signal` says so.
 */
export async function copyInto(
  { from, files }: { from: string; files: readonly string[] },
  to: string,
  signal: AbortSignal,
): Promise<void> {
  for (const path of files) {
    if (!existsSync(join(from, path)) || existsSync(join(to, path))) continue;
    if (foldersOver(path).some((folder) => isLink(join(to, folder.slice(0, -1))))) continue;
    await mkdir(dirname(join(to, path)), { recursive: true });
    await copyFile(join(from, path), join(to, path), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    signal.throwIfAborted();
  }
}
