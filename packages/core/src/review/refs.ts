// Where every branch of a repository is and what is checked out, from one git process: what else asks about branches
// (the one the work lands on, whether one is pushed, the commit of HEAD) works it out from this.

import { answer, git } from "./git.js";
import { sharedRead } from "./shared-read.js";

/** Where MoonVane's own clones, which have no remote, keep the pull requests' branches and targets as fetched. */
export const FETCHED = "refs/kladler";

/** A ref's commit, and the ref it stands for where it is only another name, as `origin/HEAD` is. */
type Ref = { commit: string; to: string };

export type Refs = {
  /** All of it as one text: while that is the same, no branch has moved and the same one is checked out. */
  text: string;
  /** The branch checked out, also one that has no commit yet; null on a detached HEAD. */
  branch: string | null;
  /** The commit checked out; none on a branch that has no commit yet. */
  head: string | undefined;
  /** By their full names: your branches, the remotes' as last fetched, and those under `FETCHED`. */
  all: ReadonlyMap<string, Ref>;
};

/** Origin's main line, the one that counts first. */
export const ORIGINS_MAIN = ["refs/remotes/origin/HEAD", "refs/remotes/origin/main", "refs/remotes/origin/master"];

/** The branch work lands on: origin's as last fetched, else a local one. */
export const MAIN_LINE = [...ORIGINS_MAIN, "refs/heads/main", "refs/heads/master"];

/** Reads them in the folder `cwd`, whose own checkout says what is checked out. */
export const refsOf = sharedRead(async (cwd: string): Promise<Refs> => {
  const format = "--format=%(HEAD) %(objectname) %(refname) %(symref)";
  const listed = await git(cwd, ["for-each-ref", format, "refs/heads", "refs/remotes", FETCHED]);
  const all = new Map<string, Ref>();
  let on: string | undefined;
  for (const line of listed.split("\n").filter(Boolean)) {
    const [commit = "", name = "", to = ""] = line.slice(2).split(" ");
    all.set(name, { commit, to });
    if (line.startsWith("*")) on = name;
  }
  if (on !== undefined) return { text: listed, branch: branchNameOf(on), head: all.get(on)?.commit, all };
  // Git marks the branch that is checked out; without one, HEAD is a commit itself, or a branch with none yet.
  const at = await answer(cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  const head = at.ok ? at.out.trim() : undefined;
  const branch = head ? null : (await git(cwd, ["branch", "--show-current"])).trim() || null;
  return { text: `${listed}${head ?? branch}`, branch, head, all };
});

/** The first of `names` that is there. */
export function firstOf({ all }: Refs, names: readonly string[]): (Ref & { name: string }) | undefined {
  for (const name of names) {
    const ref = all.get(name);
    if (ref) return { name, ...ref };
  }
  return undefined;
}

/** A branch's name without where its ref is kept: yours, and origin's. */
export const branchNameOf = (ref: string): string => ref.replace(/^refs\/(heads|remotes\/origin)\//, "");
