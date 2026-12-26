// Committing what a session left in its worktree, as you press Commit on its row (plan CT3).
// No Electron import, so tests commit in real repositories.

import { git } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { checkoutOf } from "../sessions/repository.js";

/** What you saw on the row: `files` that aren't committed, on `branch`. */
type Left = { cwd: string; branch: string; files: number };

/** How long one commit may take: signing it can ask for a passphrase in a window of its own. */
const COMMIT_MS = 2 * 60_000;

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Commits all that isn't committed in a worktree, new files too, as `message`. Pushes nothing. `checkRests` throws when
 * something works there by then.
 */
export async function commitAll({ cwd, branch, files }: Left, message: string, checkRests: () => void): Promise<void> {
  const top = checkoutOf(cwd);
  const [{ changed }, now, unmerged, untracked] = await Promise.all([
    gitStatus(top),
    git(top, ["branch", "--show-current"]),
    git(top, ["ls-files", "--unmerged"]),
    git(top, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  if (unmerged) throw new Error("Its folder has a merge conflict that isn't resolved.");
  if (now.trim() !== branch || changed !== files)
    throw new Error("Its folder changed since the page had it. Look at it again, then press once more.");
  // Git lists only a repository of its own as a folder, and would commit a link to it without its files.
  const nested = untracked.split("\0").find((path) => path.endsWith("/"));
  if (nested) throw new Error(`${nested} is a git repository of its own, so its files wouldn't be in the commit.`);
  checkRests();
  const signal = AbortSignal.timeout(COMMIT_MS);
  // No hooks, as with a push: a session can write one, and nobody would see what it does.
  const run = (...args: string[]) =>
    git(top, ["-c", "core.hooksPath=/dev/null", ...args], {}, undefined, "utf8", signal);
  try {
    await run("add", "--all");
    // A name can begin with "#", which some settings read as a comment.
    await run("commit", "--quiet", "--cleanup=whitespace", "--message", message);
  } catch (err) {
    if (!signal.aborted) throw new Error(errorOf(err).replace(`git -c failed in ${top}: `, ""));
    throw new Error(`Git took longer than ${COMMIT_MS / 60_000} minutes to commit, so MoonVane stopped it.`);
  }
}
