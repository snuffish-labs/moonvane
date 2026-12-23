// Which repository a past session's folder belongs to, for History's This project and the Decision Log. It reads git's
// own files instead of running git: History asks for hundreds of folders at once.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** What `<folder>/.git` says the repository's root is, or null when `folder` is no checkout. */
function rootAt(folder: string): string | null {
  const dotGit = join(folder, ".git");
  if (!existsSync(dotGit)) return null;
  if (statSync(dotGit).isDirectory()) return folder;
  // A worktree's `.git` is a file naming `<repository>/.git/worktrees/<name>`. A submodule's names no worktree, and is
  // a repository of its own.
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  const common = gitDir && /^(.+)[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(folder, gitDir.trim()))?.[1];
  if (!common) return folder;
  return basename(common) === ".git" ? dirname(common) : common;
}

/** The top of the checkout `cwd` is in: its repository's own folder or one of its worktrees; `cwd` itself outside git. */
export function checkoutOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return folder;
    if (dirname(folder) === folder) return cwd;
  }
}

/**
 * The root of the repository `cwd` is in, a git worktree counted as the repository it was made from. A folder that is
 * gone goes by the nearest one above it, so a removed worktree inside its repository still belongs there. Outside any
 * repository it is `cwd` itself.
 */
export function repositoryOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const root = rootAt(folder);
    if (root) return root;
    if (dirname(folder) === folder) return cwd;
  }
}

/** A folder's path as git writes it, so one opened through a link is the same repository; as given when it is gone. */
export const onDisk = (path: string): string => (existsSync(path) ? realpathSync(path) : path);

/** `repositoryOf` with links followed, so two folders of one repository always give the same path. */
export const repositoryIn = (folder: string): string => onDisk(repositoryOf(onDisk(folder)));
