// MoonVane's own clones of teammates' repositories (plan M3, F1; decision 0012): one per repository in the profile,
// fetched with the host's sign-in, and a worktree per pull request at its source commit for Claude's first
// read; and, for your own pull request, a worktree on its branch for a fix session (plan M6, decision 0023). No
// Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import type { PullKey } from "../inbox/inbox.js";
import { hostOfKey } from "../number.js";
import type { Pull } from "../protocol.js";

/** What finds a pull request's branch: where its repository lives and which commit to check out. */
export type PullCheckout = Pick<
  Pull,
  "organization" | "project" | "repository" | "repositoryId" | "id" | "source" | "head"
> & {
  /** The ref that has its head, where the host keeps one: its source branch can be in a fork. */
  headRef?: string;
};

/** What names a pull request's folders in the clones. */
type Named = Pick<PullCheckout, "organization" | "repositoryId" | "id">;

const MAX_OUTPUT = 16 * 1024 * 1024;
/** Caps a hung git fetch/push/merge so one stalled remote can't wedge sync or first reads forever. */
const GIT_TIMEOUT_MS = 120_000;
// The first fetch brings a repository's whole history, and git keeps nothing of one that was stopped.
const FETCH_TIMEOUT_MS = 30 * 60_000;

/** Serializes git operations touching the same clone directory so concurrent fetches, worktrees and pushes never race. */
const repoQueues = new Map<string, Promise<void>>();

function inRepo<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  const prev = repoQueues.get(repo) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  repoQueues.set(repo, tail);
  void tail.then(() => {
    if (repoQueues.get(repo) === tail) repoQueues.delete(repo);
  });
  return run;
}

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}, timeout = GIT_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      // Disable hooks on every invocation: fix sessions can write `.git/hooks`, which must never run with the host's sign-in.
      ["-C", cwd, "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args],
      // Never asks on a terminal for a password: a refused sign-in fails here and says so.
      {
        encoding: "utf8",
        maxBuffer: MAX_OUTPUT,
        timeout,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
      },
      (err, out, stderr) => {
        if (err)
          reject(
            new Error(
              `git ${args.find((a, i) => a !== "-c" && args[i - 1] !== "-c")} failed in ${cwd}: ${stderr.trim() || err.message}`,
            ),
          );
        else resolve(out);
      },
    );
  });
}

/**
 * The sign-in for one git command, in its environment: never on the command line, where other users' `ps` would
 * see it, and never in the clone's config. Scoped to the HTTP(S) remote's origin so credentials cannot leak to
 * cross-origin redirects or unrelated hosts, and omitted for local/file remotes.
 */
export function signedIn(auth: string, remote: string): NodeJS.ProcessEnv {
  let u: URL;
  try {
    u = new URL(remote);
  } catch {
    return {};
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return {};
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.${u.origin}/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: ${auth}`,
  };
}

/**
 * Runs git with the sign-in from an empty repository that reads and writes the clone's objects. A fix session can write
 * the clone's config, where an address or a helper can name a program, and git would run it with the sign-in. This
 * guards against what a session wrote, not against a program it left running: that is the same user, as git is.
 */
async function apart<T>(
  repo: string,
  auth: string,
  remote: string,
  run: (signed: (args: string[]) => Promise<string>) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "moonvane-git-"));
  try {
    // As the clone is, whatever this machine makes new repositories like. Loose refs, since they are written below.
    const format = (await git(repo, ["rev-parse", "--show-object-format"])).trim();
    const like = { GIT_DEFAULT_HASH: format, GIT_DEFAULT_REF_FORMAT: "files" };
    await git(dir, ["init", "--quiet", "--bare", "--template="], like);
    // What the clone has already: without it, git walks the whole history at each fetch.
    const had = await git(repo, ["for-each-ref", "--format=%(objectname)", "refs/kladler"]);
    await mkdir(join(dir, "refs", "had"));
    for (const [i, commit] of had.split("\n").filter(Boolean).entries())
      await writeFile(join(dir, "refs", "had", String(i)), `${commit}\n`);
    // Where a session's `fetch --depth` cut the history, which git takes for a broken repository unless it is told.
    const shallow = join(repo, ".git", "shallow");
    if (existsSync(shallow)) await copyFile(shallow, join(dir, "shallow"));
    // Named, since `safe.bareRepository` can stop git from finding a bare repository by its folder.
    const here = { ...signedIn(auth, remote), GIT_DIR: dir, GIT_OBJECT_DIRECTORY: join(repo, ".git", "objects") };
    // A session's `fetch --filter` leaves files out of the clone, and git asks for those only where it is told to.
    if ((await readdir(join(repo, ".git", "objects", "pack"))).some((name) => name.endsWith(".promisor"))) {
      await git(dir, ["config", "remote.origin.url", remote], here);
      await git(dir, ["config", "remote.origin.promisor", "true"], here);
    }
    // A connection that says nothing for two minutes is given up.
    const stalls = ["-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=120"];
    return await run((args) => git(dir, [...stalls, ...args], here, FETCH_TIMEOUT_MS));
  } finally {
    // Holds no sign-in, and the system empties its temporary folder: failing here would hide that a push went through.
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

/**
 * Whether `name` is a branch name git takes, by the rules `git check-ref-format --branch` applies: the source branch
 * goes into a fetch refspec, so a `:`, `..` or leading `-` could fetch something else or read as an option.
 */
export function isBranchName(name: string): boolean {
  if (name === "" || name === "@" || name === "HEAD" || name.startsWith("-")) return false;
  if (name.startsWith("/") || name.endsWith("/") || name.endsWith(".")) return false;
  // Control characters and space, then ~ ^ : ? * [ and \, and the sequences .., // and @{.
  if ([...name].some((c) => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f)) return false;
  if (/[~^:?*[\\]|\.\.|\/\/|@\{/.test(name)) return false;
  return name.split("/").every((part) => !part.startsWith(".") && !part.endsWith(".lock"));
}

/** A repository's clone; it is there once a pull request of it was checked out. */
export const repoDir = (root: string, p: Named) => join(root, p.organization, p.repositoryId);
/** The pull request's worktree for Claude's reads; it is there once a read has checked it out. */
export const worktreeDir = (root: string, p: PullCheckout) =>
  join(root, p.organization, `${p.repositoryId}-pr-${p.id}`);

/** A path as the disk has it, so a link or another spelling can't hide where it leads; as given when it is gone. */
const onDisk = (path: string) => (existsSync(path) ? realpathSync.native(path) : resolve(path));

/** The pull request whose worktree a folder is; null for any other folder. */
export function pullOfWorktree(root: string, path: string): PullKey | null {
  const of = (from: string, to: string) => {
    const [organization, tree = "", ...below] = relative(from, to).split(sep);
    const named = /^(.+)-pr-(\d+)$/.exec(tree);
    if (!organization || organization === ".." || !named?.[1] || below.length > 0) return null;
    return { organization, repositoryId: named[1], id: Number(named[2]) };
  };
  return of(resolve(root), resolve(path)) ?? of(onDisk(root), onDisk(path));
}

/** Whether a folder is, or is in, a pull request's worktree: a teammate's code, unlike a fix worktree's. */
export function inPullWorktree(root: string, path: string): boolean {
  const within = (from: string, to: string) => {
    const [org, tree = ""] = relative(from, to).split(sep);
    return org !== ".." && /-pr-\d+$/.test(tree);
  };
  return within(resolve(root), resolve(path)) || within(onDisk(root), onDisk(path));
}

/** Your own pull request's worktree, where its session commits; it is there once it was checked out. */
export const fixDir = (root: string, p: Named) => join(root, p.organization, `${p.repositoryId}-fix-${p.id}`);

/** Where the clone keeps the tip of a pull request's branch, as last fetched. */
export const pullRef = (p: Named) => `refs/kladler/pulls/${p.id}`;

/** Where the clone keeps the tip of the branch a pull request goes into, as last fetched. */
const targetRef = (p: Named) => `refs/kladler/targets/${p.id}`;

/**
 * The pull request's source branch checked out in a worktree of its own, at the commit the inbox saw (or the branch's
 * tip when the host sent none); returns the worktree's folder. `remote` is the repository to fetch from.
 */
export function checkoutPull(root: string, p: PullCheckout, auth: string, remote: string): Promise<string> {
  return inRepo(repoDir(root, p), async () => {
    const { repo, commit } = await fetchPull(root, p, auth, remote);
    const tree = worktreeDir(root, p);
    if (existsSync(tree)) await git(tree, ["checkout", "--quiet", "--detach", "--force", commit]);
    else await git(repo, ["worktree", "add", "--quiet", "--detach", "--force", tree, commit]);
    return tree;
  });
}

/**
 * Your own pull request's source branch in a worktree for fixing it (plan M6, YP3; decision 0023): a local branch of
 * the same name at the PR's head, which its session commits on. Checked out again, it moves on to what was pushed since,
 * unless it holds commits or changes of its own: those stay, for Bring them in to merge. The clone has no remote, so nothing in the worktree can push.
 */
export function checkoutFix(root: string, p: PullCheckout, auth: string, remote: string): Promise<string> {
  return inRepo(repoDir(root, p), async () => {
    const tree = fixDir(root, p);
    const { repo, commit } = await fetchPull(root, p, auth, remote);
    if (existsSync(tree)) {
      const ref = pullRef(p);
      const ahead = (await git(tree, ["rev-list", "--count", `${ref}..HEAD`])).trim() !== "0";
      const changed = (await git(tree, ["status", "--porcelain"])).trim() !== "";
      if (!ahead && !changed) await git(tree, ["merge", "--quiet", "--ff-only", ref]);
      return tree;
    }
    // A fix worktree deleted by hand still holds its branch until git forgets it.
    await git(repo, ["worktree", "prune"]);
    // Another pull request from the same branch has it in its own worktree, and git holds a branch in one only.
    const held = (await git(repo, ["worktree", "list", "--porcelain"])).split("\n");
    const name = held.includes(`branch refs/heads/${p.source}`) ? `${p.source}-${p.id}` : p.source;
    const branch = (await git(repo, ["branch", "--list", name])).trim() !== "";
    // A branch left by an earlier fix worktree keeps its commits; a new one starts at the PR's head.
    if (branch) await git(repo, ["worktree", "add", "--quiet", tree, name]);
    else await git(repo, ["worktree", "add", "--quiet", "-b", name, tree, commit]);
    return tree;
  });
}

/**
 * What the fix branch holds that the host doesn't (subject lines, oldest first), how many commits it lacks, and the
 * commit it was at when this was read: Push sends no later one.
 */
export type FixState = { head: string; ahead: string[]; behind: number };

async function readFixState(root: string, p: PullCheckout, auth: string, remote: string): Promise<FixState | null> {
  const tree = fixDir(root, p);
  if (!existsSync(tree)) return null;
  await fetchPull(root, p, auth, remote);
  const ref = pullRef(p);
  // The session can commit while this runs, and all of it is told of one commit.
  const head = await headOf(tree);
  // A target branch merged in to solve a conflict is one commit here, not all that came with it.
  const log = await git(tree, ["log", "--reverse", "--first-parent", "--format=%s", `${ref}..${head}`]);
  const behind = Number((await git(tree, ["rev-list", "--count", `${head}..${ref}`])).trim());
  return { head, ahead: log.split("\n").filter(Boolean), behind };
}

/**
 * The fix branch against the PR's branch on the host, fetched afresh (YP4); null when no fix has started. Commits
 * the fix sessions made are `ahead`; commits pushed from elsewhere since are `behind`.
 */
export function fixState(root: string, p: PullCheckout, auth: string, remote: string): Promise<FixState | null> {
  return inRepo(repoDir(root, p), () => readFixState(root, p, auth, remote));
}

/**
 * Pushes the fix branch to the PR's branch on the host (YP4, decision 0023): only on the user's Push, with the
 * sign-in for that one command, and never forced. It sends the commits up to `head`, the last one the user saw; what
 * the session committed since waits for the next Push. Refused when the host has commits the fix branch lacks.
 */
export function pushFix(root: string, p: PullCheckout, auth: string, head: string, remote: string): Promise<void> {
  return inRepo(repoDir(root, p), async () => {
    const state = await readFixState(root, p, auth, remote);
    if (!state) throw new Error("No fix has started on this pull request, so there is nothing to push");
    if (state.behind > 0)
      throw new Error(
        `${p.source} moved on ${hostOfKey(p) ? "GitHub" : "Azure DevOps"} since: ${state.behind === 1 ? "1 new commit" : `${state.behind} new commits`}. Bring them in before pushing`,
      );
    const tree = fixDir(root, p);
    // An amend or a rebase since took the commit off the branch: pushed anyway, the new ones could never follow it.
    const kept = await git(tree, ["merge-base", "--is-ancestor", head, state.head]).then(
      () => true,
      () => false,
    );
    if (!kept) throw new Error("The commits changed since you saw them, so nothing was pushed. Look at the list again");
    await apart(repoDir(root, p), auth, remote, (signed) =>
      signed(["push", "--quiet", remote, `${head}:refs/heads/${p.source}`]),
    );
    // The host has them now, and nothing may fetch the branch again before the pull request ends.
    await git(tree, ["update-ref", pullRef(p), head]);
  });
}

/** What the worktree of your own pull request holds that was never pushed: commits, and files changed since. */
export type Unpushed = { commits: number; files: number };

/** What was never pushed, told from the clone alone: once a pull request ended, its branch may be gone. */
export function unpushed(root: string, p: Named): Promise<Unpushed> {
  return inRepo(repoDir(root, p), async () => {
    const tree = fixDir(root, p);
    if (!existsSync(tree)) return { commits: 0, files: 0 };
    const commits = Number(await git(tree, ["rev-list", "--count", "--first-parent", `${pullRef(p)}..HEAD`]));
    const changed = await git(tree, ["status", "--porcelain", "--untracked-files=all"]);
    return { commits, files: changed.split("\n").filter(Boolean).length };
  });
}

/**
 * Brings commits pushed to the PR's branch from elsewhere into the fix branch (YP4): a merge, so the fix sessions'
 * commits stay as they are. One that conflicts is undone and says so.
 */
export function bringInFix(root: string, p: PullCheckout, auth: string, remote: string): Promise<void> {
  return inRepo(repoDir(root, p), async () => {
    const tree = fixDir(root, p);
    if (!existsSync(tree)) throw new Error("No fix has started on this pull request");
    await fetchPull(root, p, auth, remote);
    // Pushed for everyone to read: git's own message would name the clone's ref, and a local branch such as x-8.
    const message = `Merge branch '${p.source}' into ${p.source}`;
    try {
      await git(tree, ["merge", "--quiet", "-m", message, pullRef(p)]);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      // A merge stopped by a conflict is undone; one that never started (uncommitted changes) left nothing to undo.
      const stopped = await git(tree, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]).then(
        () => true,
        () => false,
      );
      if (!stopped) throw new Error(`Nothing was brought in: ${why}`);
      await git(tree, ["merge", "--abort"]);
      throw new Error(`The new commits conflict with the fixes, so nothing was brought in: ${why}`);
    }
  });
}

/**
 * Readies your own pull request's branch for its session to merge the target into: the target fetched, since the fix
 * worktree has no remote to fetch it from (decision 0023), and commits pushed from elsewhere brought in, which a push
 * would be refused without. Returns the ref that has the target. Rejects when the branch here holds the target already:
 * then only a push is left. `targetIn` has the target where the branch is in a fork, which `remote` is.
 */
export async function readyToSolve(
  root: string,
  p: PullCheckout & Pick<Pull, "target">,
  auth: string,
  remote: string,
  targetIn = remote,
): Promise<string> {
  const ref = targetRef(p);
  await inRepo(repoDir(root, p), () => fetchRef(root, p, `refs/heads/${p.target}`, ref, auth, targetIn));
  const state = await fixState(root, p, auth, remote);
  // Its first checkout is still to come, and starts from what is on the host.
  if (!state) return ref;
  if (state.behind > 0) await bringInFix(root, p, auth, remote);
  const left = await inRepo(repoDir(root, p), () => git(fixDir(root, p), ["rev-list", "--count", `HEAD..${ref}`]));
  if (left.trim() === "0")
    throw new Error(`${p.target} is already merged into your branch here. Push it from the pull request`);
  return ref;
}

/** The repository's clone, made on first use. */
async function cloneOf(root: string, p: Named): Promise<string> {
  const repo = repoDir(root, p);
  if (!existsSync(join(repo, ".git"))) {
    await mkdir(repo, { recursive: true });
    await git(repo, ["init", "--quiet"]);
  }
  return repo;
}

// The repository `apart` fetches in knows none of the sessions' branches, so tidying up from there would drop their
// commits.
const QUIETLY = ["--quiet", "--no-tags", "--no-auto-maintenance"];

/** The host's ref `from` fetched to `ref` in the clone; returns the clone. */
async function fetchRef(root: string, p: Named, from: string, ref: string, auth: string, remote: string) {
  const repo = await cloneOf(root, p);
  // Fetched by URL each time, so the clone keeps no remote and no sign-in.
  const tip = await apart(repo, auth, remote, async (signed) => {
    await signed(["fetch", ...QUIETLY, remote, `+${from}:${ref}`]);
    return (await signed(["rev-parse", ref])).trim();
  });
  await git(repo, ["update-ref", ref, tip]);
  // Git tidies up after its own fetches, and lets it fail as this does: a session can hold a lock, and the next one tries.
  await git(repo, ["gc", "--auto", "--quiet"]).catch(() => undefined);
  return repo;
}

/**
 * The tip of the branch a pull request goes into, fetched into the clone; null when the host has no such branch, as when
 * the pull request it was stacked on was merged and its branch deleted.
 */
export function fetchTarget(
  root: string,
  p: Named & Pick<Pull, "target">,
  auth: string,
  remote: string,
): Promise<string | null> {
  return inRepo(repoDir(root, p), async () => {
    const ref = targetRef(p);
    try {
      const repo = await fetchRef(root, p, `refs/heads/${p.target}`, ref, auth, remote);
      return (await git(repo, ["rev-parse", ref])).trim();
    } catch (err) {
      if (err instanceof Error && NOT_THERE.test(err.message)) return null;
      throw err;
    }
  });
}

/** The pull request's source branch fetched into the clone: the clone, and the commit to use. */
async function fetchPull(root: string, p: PullCheckout, auth: string, remote: string) {
  const ref = pullRef(p);
  const repo = await fetchRef(root, p, p.headRef ?? `refs/heads/${p.source}`, ref, auth, remote);
  // The tip unless the inbox's commit is still there: a force-push since the last sync leaves it behind.
  const seen =
    p.head &&
    (await git(repo, ["cat-file", "-e", `${p.head}^{commit}`]).then(
      () => true,
      () => false,
    ));
  const commit = seen && p.head ? p.head : (await git(repo, ["rev-parse", ref])).trim();
  return { repo, commit };
}

/**
 * Keeps the commits a pull request was at in the clone, each under a ref of its own so that a force push can't lose it,
 * and `target`, the tip of the branch it goes into. Those the clone lacks are fetched by their ids. Returns every one
 * kept, also from earlier times: the host may have thrown some of `heads` away.
 */
export function keepHeads(
  root: string,
  p: Named,
  heads: readonly string[],
  target: string,
  auth: string,
  remote: string,
): Promise<{ repo: string; kept: string[] }> {
  return inRepo(repoDir(root, p), async () => {
    const repo = await cloneOf(root, p);
    const at = `refs/kladler/pushes/${p.id}`;
    const kept = (await git(repo, ["for-each-ref", "--format=%(objectname)", at])).split("\n").filter(Boolean);
    for (const commit of new Set(heads)) {
      if (kept.includes(commit) || !(await hasCommit(repo, commit, auth, remote))) continue;
      await git(repo, ["update-ref", `${at}/${commit}`, commit]);
      kept.push(commit);
    }
    if (!(await hasCommit(repo, target, auth, remote))) throw new Error(`${remote} has no commit ${target}`);
    await git(repo, ["update-ref", targetRef(p), target]);
    return { repo, kept };
  });
}

/** Git's words for what the host doesn't have; anything else, such as no network, is a failure to tell. */
const NOT_THERE = /not our ref|no such remote ref|couldn't find remote ref/i;

/** Whether the clone has a commit, fetched when it doesn't; false when the host has it no longer. */
async function hasCommit(repo: string, commit: string, auth: string, remote: string): Promise<boolean> {
  const here = await git(repo, ["cat-file", "-e", `${commit}^{commit}`]).then(
    () => true,
    () => false,
  );
  return here || fetchCommit(repo, commit, auth, remote);
}

/** Fetches one commit by its id; false when the host has it no longer. */
async function fetchCommit(repo: string, commit: string, auth: string, remote: string): Promise<boolean> {
  try {
    await apart(repo, auth, remote, (signed) => signed(["fetch", ...QUIETLY, remote, commit]));
    return true;
  } catch (err) {
    if (err instanceof Error && NOT_THERE.test(err.message)) return false;
    throw err;
  }
}

/** The commit a worktree is at. */
export const headOf = async (tree: string) => (await git(tree, ["rev-parse", "HEAD"])).trim();

/** The names of the folders in `dir`, without the .DS_Store files Finder leaves beside them. */
const folders = async (dir: string) =>
  (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);

/**
 * Links each clone and its worktrees again after the profile folder moved (decision 0038): git keeps both by absolute
 * path, so until then git refuses every worktree. Does nothing to links that are right. Every clone is tried; the ones
 * that fail are thrown together.
 */
export async function repairCheckouts(root: string): Promise<void> {
  if (!existsSync(root)) return;
  const repairs: Promise<string>[] = [];
  for (const org of await folders(root)) {
    const names = await folders(join(root, org));
    for (const name of names) {
      const repo = join(root, org, name);
      const trees = names
        .filter((n) => n.startsWith(`${name}-`) && /^(pr|fix)-\d+$/.test(n.slice(name.length + 1)))
        .map((n) => join(root, org, n))
        .filter((tree) => existsSync(join(tree, ".git")));
      if (trees.length > 0) repairs.push(inRepo(repo, () => git(repo, ["worktree", "repair", ...trees])));
    }
  }
  const failed = (await Promise.allSettled(repairs)).flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
  if (failed.length > 0) throw new Error(failed.map((err: Error) => err.message).join("\n"));
}

/**
 * Removes the worktrees of pull requests no longer in the inbox, but for the `inUse` folders, where a review session
 * or a check of criteria runs, asked for right before each is removed; the clones stay for the next ones.
 */
export async function pruneCheckouts(
  root: string,
  open: PullCheckout[],
  inUse: () => readonly string[] = () => [],
): Promise<void> {
  const keep = new Set(open.map((p) => worktreeDir(root, p)));
  if (!existsSync(root)) return;
  for (const org of await folders(root)) {
    for (const name of await folders(join(root, org))) {
      const match = /^(.+)-pr-\d+$/.exec(name);
      const tree = join(root, org, name);
      if (match?.[1] && !keep.has(tree)) {
        const repo = join(root, org, match[1]);
        await inRepo(repo, async () => {
          if (!inUse().includes(tree)) await git(repo, ["worktree", "remove", "--force", tree]);
        });
      }
    }
  }
}
