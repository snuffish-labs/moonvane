// Where an Always counts (decision 2302): in the session's folder within its repository, all worktrees counted as one.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pullTrustKey } from "../../shared/pull-trust.js";
import { checkoutOf, onDisk, repositoryIn } from "../sessions/repository.js";

/** The folder of the worktree that git keeps in `gitDir`; null when it says none. */
function worktreeAt(gitDir: string): string | null {
  try {
    return dirname(onDisk(resolve(gitDir, readFileSync(join(gitDir, "gitdir"), "utf8").trim())));
  } catch {
    // A session can have written what leads here. What can't be read is no worktree, so its folder starts with nothing.
    return null;
  }
}

/**
 * Whether the repository that `checkout` says it is a worktree of has it as one. A session can write a `.git` that names
 * any repository, and would then have what you allowed there.
 */
function isKnownWorktree(checkout: string): boolean {
  const dotGit = join(checkout, ".git");
  if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) return false;
  const named = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  return named !== undefined && worktreeAt(resolve(checkout, named.trim())) === checkout;
}

/** Where an Always counts: `place` is what it is kept under, and `inFolder` says that this is no whole repository. */
export type AllowedIn = { place: string; inFolder: boolean };

/**
 * Where an Always pressed in a session in `cwd` counts. "Edits in the session's folder" are others at the repository's
 * root than in a folder of it, so each is a place. Your own pull requests are in clones of MoonVane's, so their
 * repository's name stands for them.
 */
export function allowedIn(cwd: string, own: Parameters<typeof pullTrustKey>[0] | null | undefined): AllowedIn {
  if (own) return { place: pullTrustKey(own), inFolder: false };
  const folder = onDisk(cwd);
  const checkout = checkoutOf(folder);
  const repository = isKnownWorktree(checkout) ? repositoryIn(checkout) : checkout;
  const inFolder = folder !== checkout || !existsSync(join(checkout, ".git"));
  return { place: join(repository, relative(checkout, folder)), inFolder };
}
