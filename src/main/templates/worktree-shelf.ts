// The shelf of a worktree MoonVane made (plan LB12): the templates a session there has, and which of them its
// repository's folder has the same. No Electron import, so tests use real git.

import { kitFiles, readTemplate } from "@moonvane/core/surface-kit";
import type { ProjectShelf, WorktreeShelf } from "../../shared/templates.js";
import { gitDirOf, worktreeOf, worktreeRepository } from "../coordinator/worktrees.js";
import { checkoutOf, onDisk } from "../sessions/repository.js";
import { branchIn } from "../sessions/work-left.js";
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

/** Which worktree of MoonVane's `cwd` is in, of those in `root`; null for any other folder, one of your own worktrees too. */
export async function treeAt(root: string, cwd: string): Promise<Tree | null> {
  const of = worktreeOf(root, cwd);
  if (of === null) return null;
  const branch = (await branchIn(cwd))?.name ?? null;
  const git = gitDirOf(checkoutOf(onDisk(cwd)));
  return { checkout: of.checkout, repository: of.folder, trustedAs: worktreeRepository(root, cwd), branch, git };
}

/**
 * The shelf `its` of a worktree beside `theirs`, the one of its repository. Each was read by its own folder's trust. What
 * both have is told by content, and by the files' names alone where the repository's isn't read.
 */
export function besideRepository(its: ProjectShelf, theirs: ProjectShelf, tree: Tree): WorktreeShelf {
  const fine = theirs.templates.filter((t) => t.problem === null).map((t) => t.file);
  const names = theirs.trusted ? fine : kitFiles(theirs.folder).names;
  const same = (file: string) =>
    !theirs.trusted || readTemplate(kitOf(its.folder), file) === readTemplate(kitOf(theirs.folder), file);
  const shared = its.templates
    .filter(({ file, problem }) => problem === null && names.includes(file) && same(file))
    .map((t) => t.file);
  return { ...its, repository: theirs.folder, checkout: tree.checkout, branch: tree.branch, shared };
}
