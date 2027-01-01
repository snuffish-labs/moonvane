// What goes home with a session of this server (plan SV9): its branch, what isn't committed in its folder, and its
// conversation. Read only, so the session can also stay as it is.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Carried, carry } from "@moonvane/core/carried";
import { git, landingBranchOf, refsOf, snapshot } from "@moonvane/core/diff";
import { workLeftIn } from "../main/sessions/work-left.js";

/** The work in a session's folder, for a worktree of another clone of its repository. */
export type Work = {
  branch: string;
  head: string;
  /** A commit on `head` with what isn't committed; null when all is. */
  open: string | null;
  /** In base64, the commits that origin's main line lacks; null for none. */
  bundle: string | null;
  /** How many commits and files only this server had. */
  commits: number;
  files: number;
};

/** One that only this worktree sees, so nobody's list of branches has it. */
const REF = "refs/worktree/moonvane-home";

/** What isn't committed is no commit of anybody's. */
const NOBODY = Object.fromEntries(
  ["AUTHOR", "COMMITTER"].flatMap((who) => [
    [`GIT_${who}_NAME`, "MoonVane"],
    [`GIT_${who}_EMAIL`, "moonvane@localhost"],
  ]),
);

async function bundleOf(folder: string, tip: string, main: string | null): Promise<string | null> {
  const beyond = main === null ? [] : [`^${main}`];
  if (Number(await git(folder, ["rev-list", "--count", tip, ...beyond])) === 0) return null;
  const dir = await mkdtemp(join(tmpdir(), "moonvane-home-"));
  const file = join(dir, "work.bundle");
  await git(folder, ["update-ref", REF, tip]);
  try {
    await git(folder, ["bundle", "create", "--quiet", file, REF, ...beyond]);
    return await readFile(file, "base64");
  } finally {
    await git(folder, ["update-ref", "-d", REF]);
    await rm(dir, { recursive: true, force: true });
  }
}

async function workIn(folder: string): Promise<Work> {
  const [refs, left] = await Promise.all([refsOf(folder), workLeftIn(folder)]);
  const { branch, head } = refs;
  if (!branch || !head)
    throw new Error("Its folder is on no branch now, as during a rebase. Have Claude finish that first.");
  const merges = await git(folder, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).then(
    () => true,
    () => false,
  );
  if (merges) throw new Error("A merge is under way in its folder. Have Claude finish that first.");
  const [tree, committed] = await Promise.all([snapshot(folder), git(folder, ["rev-parse", "HEAD^{tree}"])]);
  const open =
    tree === committed.trim()
      ? null
      : (await git(folder, ["commit-tree", tree, "-p", head, "-m", "Not committed"], NOBODY)).trim();
  // Only the main line: your clone may no longer have a branch that was deleted on origin since.
  const landing = landingBranchOf(refs);
  const main = (landing && refs.all.get(`refs/remotes/origin/${landing.branch}`)?.commit) ?? null;
  const bundle = await bundleOf(folder, open ?? head, main);
  return { branch, head, open, bundle, commits: left.commits, files: left.files };
}

/** What goes home with a session in `folder`. `conversation` is null while Claude hasn't been told anything there. */
export async function packed(folder: string, conversation: string | null): Promise<Work & { carried: Carried | null }> {
  return { ...(await workIn(folder)), carried: conversation === null ? null : carry(conversation, folder) };
}
