// The shelf of a worktree MoonVane made (plan LB12): the templates a session there has, and which of them its
// repository's folder has the same. No Electron import, so tests use real git.

import { existsSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { git } from "@moonvane/core/diff";
import { KIT_DIR, kitFiles, readTemplate } from "@moonvane/core/surface-kit";
import type { ProjectShelf, WorktreeShelf } from "../../shared/templates.js";
import { gitDirOf, worktreeOf, worktreeRepository } from "../coordinator/worktrees.js";
import { checkoutOf, onDisk } from "../sessions/repository.js";
import { rebasedIn } from "../sessions/work-left.js";
import { kitOf } from "./templates.js";

/** A worktree of MoonVane's that a session works in, by what git's files say of it now. */
export type Tree = {
  checkout: string;
  /** The same place as the session's folder in that checkout. */
  repository: string;
  /** What the folder's trust goes by; null for a folder inside the worktree, which goes by its own. */
  trustedAs: string | null;
  branch: string | null;
  /** Where git keeps the worktree's `HEAD`. */
  git: string | null;
};

/**
 * Which worktree of MoonVane's `cwd` is in, of those in `root`; null for any other folder, one of your own worktrees too,
 * and for one that is gone or that the repository's checkout has no folder for.
 */
export function treeAt(root: string, cwd: string): Tree | null {
  const of = existsSync(cwd) ? worktreeOf(root, cwd) : null;
  if (of === null) return null;
  const top = checkoutOf(onDisk(cwd));
  const repository = join(of.checkout, relative(top, onDisk(cwd)));
  if (!existsSync(repository)) return null;
  const gitDir = gitDirOf(top);
  // A rebase takes the branch off HEAD until it is done.
  const on = gitDir && /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(gitDir, "HEAD"), "utf8"))?.[1];
  return {
    checkout: of.checkout,
    repository,
    trustedAs: worktreeRepository(root, cwd),
    branch: on ?? rebasedIn(top),
    git: gitDir,
  };
}

/** The files of the kit in the worktree `folder` that are as they were where its branch left what `repository` has now. */
async function untouchedIn(folder: string, repository: string): Promise<string[]> {
  const lines = async (at: string, ...args: string[]) => (await git(at, args)).split("\0").filter(Boolean);
  const left = await git(repository, ["rev-parse", "HEAD"])
    .then((head) => git(folder, ["merge-base", "HEAD", head.trim()]))
    .then(
      (sha) => sha.trim(),
      // They share no commit, as when either is on a branch begun anew: what differs is all the branch's own.
      () => null,
    );
  if (left === null) return [];
  const [had, changed] = await Promise.all([
    lines(folder, "ls-tree", "--name-only", "-z", left, `${KIT_DIR}/`),
    lines(folder, "diff", "--name-only", "--no-renames", "--relative", "-z", left, "--", KIT_DIR),
  ]);
  return had.filter((path) => !changed.includes(path)).map((path) => basename(path));
}

/**
 * The shelf `its` of a worktree beside `theirs`, the one of its repository. Each was read by its own folder's trust. What
 * both have is told by content, and by the files' names alone where the repository's isn't read. One the
 * branch left alone is behind when the repository changed or deleted it since: a merge brings none of it.
 */
export async function besideRepository(its: ProjectShelf, theirs: ProjectShelf, tree: Tree): Promise<WorktreeShelf> {
  const all = kitFiles(theirs.folder).names;
  const names = theirs.trusted ? theirs.templates.filter((t) => t.problem === null).map((t) => t.file) : all;
  const same = (file: string) =>
    !theirs.trusted || readTemplate(kitOf(its.folder), file) === readTemplate(kitOf(theirs.folder), file);
  const shared = its.templates
    .filter(({ file, problem }) => problem === null && names.includes(file) && same(file))
    .map((t) => t.file);
  // One the repository has with a mistake isn't there to use, so the worktree's stands.
  const apart = its.templates
    .map((t) => t.file)
    .filter((file) => !shared.includes(file) && (names.includes(file) || !all.includes(file)));
  const untouched = apart.length > 0 ? await untouchedIn(its.folder, theirs.folder) : [];
  const behind = apart.filter((file) => untouched.includes(file));
  return { ...its, repository: theirs.folder, checkout: tree.checkout, branch: tree.branch, shared, behind };
}
