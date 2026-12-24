// The worktrees MoonVane makes for the sessions a coordinator starts (decision 0072): a new branch each, checked out in
// the profile. No Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { onDisk, repositoryIn } from "../sessions/repository.js";

/** What a session needs its worktree for: its name, for errors, the folder to branch from, and the branch. */
type Wanted = { name: string; folder: string; branch: string };

/** A worktree about to be made: the repository it is of, and where it goes. */
type Planned = Wanted & { repository: string; dir: string };

/** Caps a git command that hangs, so one stalled checkout can't hold up every later start. */
const GIT_TIMEOUT_MS = 120_000;
const QUITTING = "MoonVane is quitting, so nothing started.";
/** Room for the names of every branch of a big repository. */
const MAX_OUTPUT = 16 * 1024 * 1024;

/** What git runs with here, whatever its settings say. */
const SETTINGS = [
  // Neither hooks nor a file monitor: they would run where nobody sees what they do, or that they hang.
  ...["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"],
  // A new worktree has no submodules yet, and a checkout that goes into them fails.
  ...["-c", "submodule.recurse=false"],
];

/** Runs git in `cwd`, until it ends or, stopped by `signal` or the timeout, has exited. */
function git(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((done, fail) => {
    if (signal?.aborted) throw new Error(QUITTING);
    const child = execFile(
      "git",
      ["-C", cwd, ...SETTINGS, ...args],
      // Never asks on a terminal for a password, as a checkout that fetches large files could.
      {
        encoding: "utf8",
        maxBuffer: MAX_OUTPUT,
        timeout: GIT_TIMEOUT_MS,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (err, out, stderr) => {
        signal?.removeEventListener("abort", stop);
        if (signal?.aborted) return fail(new Error(QUITTING));
        if (!err) return done(out);
        const why = err.killed ? `it didn't finish within ${GIT_TIMEOUT_MS / 1000} s` : stderr.trim() || err.message;
        fail(new Error(`git ${args[0]} failed in ${cwd}: ${why}`));
      },
    );
    // By hand, since execFile's own signal reports back while git still runs, and what is undone then would race it.
    const stop = () => {
      child.kill();
      // A filter git had started can hold these open long after git is gone.
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    signal?.addEventListener("abort", stop);
  });
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** `<repository folder name>-<8 hex of its path's hash>`: two repositories of one name keep their worktrees apart. */
export const folderOf = (repository: string) =>
  `${basename(repository)}-${createHash("sha256").update(repository).digest("hex").slice(0, 8)}`;

/** The worktrees MoonVane makes in one folder of the profile, `root`. */
export class Worktrees {
  /** The last start's work: each waits for the one before, so git never runs twice at once in a repository. */
  #last: Promise<unknown> = Promise.resolve();
  #quitting = new AbortController();

  constructor(private readonly root: string) {}

  /**
   * Makes a worktree for each of `wanted`, on a new branch at its folder's HEAD, and gives each back with the worktree
   * as its `folder`. Checks all of them first. Rejects with the name of the session that failed and why, and then none
   * is left: what was made before it goes again, so the same start can be tried once more. The same when `stillWanted`,
   * asked once all are made, throws.
   */
  make(wanted: readonly Wanted[], stillWanted: () => void): Promise<Wanted[]> {
    const made = this.#last.then(() => this.#make(wanted, stillWanted));
    this.#last = made.catch(() => undefined);
    return made;
  }

  /** For quitting: stops a start that is under way, and resolves once what it had made is gone. */
  stop(): Promise<unknown> {
    this.#quitting.abort();
    return this.#last;
  }

  async #make(wanted: readonly Wanted[], stillWanted: () => void): Promise<Wanted[]> {
    const planned: Planned[] = [];
    for (const w of wanted) planned.push(await about(w, plan(this.root, w, planned)));
    const undo: (() => Promise<unknown>)[] = [];
    try {
      for (const p of planned) await about(p, makeOne(p, undo, this.#quitting.signal));
      stillWanted();
    } catch (err) {
      const left: string[] = [];
      for (const step of undo.reverse()) await step().catch((e: unknown) => left.push(errorOf(e)));
      const also = left.length > 0 ? ` MoonVane couldn't take back all it had made: ${left.join(" ")}` : "";
      throw new Error(`${errorOf(err)}${also}`);
    }
    return planned.map(({ name, dir, branch }) => ({ name, folder: dir, branch }));
  }
}

/** What `done` gives, its error starting with the session's name. */
const about = <T>({ name }: Wanted, done: Promise<T>): Promise<T> =>
  done.catch((err: unknown) => {
    throw new Error(`${name}: ${errorOf(err)}`);
  });

/** Whether git can't keep both branches: `lanes` and `lanes/4211` can't both be files, nor can two that differ in case on a Mac. */
function clash(a: string, b: string): boolean {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** Checks that `wanted` can have its worktree beside those `before` it, and says where it goes. Changes nothing. */
async function plan(root: string, wanted: Wanted, before: readonly Planned[]): Promise<Planned> {
  const { folder, branch } = wanted;
  const found = await git(folder, ["rev-parse", "--show-toplevel", "--git-common-dir"]).catch((err: unknown) => {
    throw new Error(`${folder} isn't a git checkout: ${errorOf(err)}`);
  });
  const common = onDisk(resolve(folder, found.trim().split("\n").at(-1) ?? ""));
  const repository = repositoryIn(folder);
  // Its worktrees would name that git folder as their repository, so nothing could tell that they are this one's.
  if (repository !== (basename(common) === ".git" ? dirname(common) : common))
    throw new Error(`${folder} keeps its git folder elsewhere, as a submodule does, so it can't have worktrees here.`);
  // It prints the branch a name stands for: `@{-1}` is the one before, and no name of its own.
  const valid = await git(folder, ["check-ref-format", "--branch", branch]).then(
    (name) => name.trim() === branch,
    () => false,
  );
  if (!valid) throw new Error(`"${branch}" can't be a branch's name.`);
  await git(folder, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).catch(() => {
    throw new Error(`${folder} has no commit to branch from yet.`);
  });
  const branches = (await git(folder, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])).split("\n");
  const taken = branches.find((b) => b && clash(b, branch));
  if (taken === branch) throw new Error(`There is already a branch ${branch}.`);
  if (taken) throw new Error(`Git can't keep a branch ${branch} beside ${taken}, which is there already.`);
  const twin = before.find((p) => p.repository === repository && clash(p.branch, branch));
  if (twin) throw new Error(`Its branch ${branch} clashes with ${twin.branch}, the branch of ${twin.name}.`);
  const dir = join(root, folderOf(repository), branch.replaceAll("/", "-"));
  // `a/b` and `a-b` are two branches and one folder.
  if (existsSync(dir) || before.some((p) => p.dir.toLowerCase() === dir.toLowerCase()))
    throw new Error(`The folder for its branch, ${dir}, is taken.`);
  return { ...wanted, repository, dir };
}

/** Makes one, noting in `undo` how to take back each thing it made. */
async function makeOne(planned: Planned, undo: (() => Promise<unknown>)[], signal: AbortSignal): Promise<void> {
  const { folder, branch, dir } = planned;
  // The branch in a command of its own: when that fails the branch isn't MoonVane's, and taking it back would delete
  // yours. Without a branch to follow, whatever git's settings say, or a push could go to the one it started from.
  await git(folder, ["branch", "--no-track", branch, "HEAD"]);
  undo.push(() => git(folder, ["branch", "-D", branch]));
  await git(folder, ["worktree", "add", "--quiet", "--no-checkout", dir, branch]);
  undo.push(() => git(folder, ["worktree", "remove", "--force", dir]));
  // The files last, by a git that writes them itself: one that `worktree add` starts would go on after a timeout. Only
  // this takes long, so only this is stopped halfway: git may have finished a short command as it was stopped. Not
  // `reset --hard`, which also locks the branch: stopped just as it does, git leaves the lock and the branch can't go.
  await git(dir, ["read-tree", "--reset", "-u", "HEAD"], signal);
}

/**
 * The repository `cwd` is a worktree of, when MoonVane made that worktree in `root`; null for any other folder, one
 * inside such a worktree too. Read from git's files and not from what a session says of itself: the folder is where
 * MoonVane puts that repository's worktrees, once links are followed, and the repository lists it as one of its own.
 */
export function worktreeRepository(root: string, cwd: string): string | null {
  const tree = onDisk(cwd);
  if (dirname(dirname(tree)) !== onDisk(root) || !existsSync(join(tree, ".git"))) return null;
  const repository = repositoryIn(tree);
  if (repository === tree || basename(dirname(tree)) !== folderOf(repository)) return null;
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(join(tree, ".git"), "utf8"))?.[1];
  const listed = gitDir && join(resolve(tree, gitDir), "gitdir");
  if (!listed || !existsSync(listed)) return null;
  return resolve(dirname(listed), readFileSync(listed, "utf8").trim()) === join(tree, ".git") ? repository : null;
}
