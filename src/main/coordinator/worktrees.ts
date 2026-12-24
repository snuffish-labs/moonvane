// The worktrees MoonVane makes for the sessions a coordinator starts (decision 0072): a new branch each, checked out in
// the profile, until its session is archived (decision 0085). No Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { checkoutOf, onDisk, repositoryIn } from "../sessions/repository.js";
import { isIn, keptBy, runningIn } from "./keeps.js";

/** What a session needs its worktree for: its name, for errors, the folder to branch from, and the branch. */
type Wanted = { name: string; folder: string; branch: string };

/** A worktree about to be made: the repository it is of, and where it goes. */
type Planned = Wanted & { repository: string; dir: string };

/** What became of an archived session's worktree: removed, and the branch that is left, or why it stays. */
export type WorktreeEnd = { branch: string } | { stays: string };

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
  // With these left out, `worktree remove` would delete files that were never committed without a word.
  ...["-c", "status.showUntrackedFiles=all"],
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

/** The name of a branch's worktree. */
const treeOf = (branch: string) => branch.replaceAll("/", "-");

/** Whether the worktree `cwd` is, or is in, was made for `branch`, and not for one checked out there since. */
export const isMadeFor = (cwd: string, branch: string): boolean => basename(checkoutOf(cwd)) === treeOf(branch);

/**
 * Where a removed worktree's repository and branch are kept, to bring it back from. Beside it, under a name no worktree
 * has: a branch can't start with a dot.
 */
const noteOf = (dir: string) => join(dirname(dir), `.${basename(dir)}.json`);

/**
 * Moves what a removal or a checkout that stopped halfway left in `dir` out of the way, deleting none of your files, and
 * takes `dir` off its repository's list. Says where it went; null when nothing was there.
 */
async function setAside(dir: string, repository: string): Promise<string | null> {
  const aside = existsSync(dir) ? join(dirname(dir), `.${basename(dir)}.left-${Date.now()}`) : null;
  if (aside !== null) {
    // A move needs no right to the files in it, such as those a container wrote as root.
    renameSync(dir, aside);
    // Without its link to the repository, or a git command in there would work on the worktree that takes its place.
    rmSync(join(aside, ".git"), { force: true });
  }
  // When git doesn't list it any more it says so here, and there is nothing to do.
  await git(repository, ["worktree", "remove", "--force", dir]).catch(() => undefined);
  return aside;
}

/** The repository and branch of the worktree that was removed from `dir`; null when none was. */
async function removedFrom(dir: string): Promise<{ repository: string; branch: string } | null> {
  const file = noteOf(dir);
  const note = await readJsonFile(file);
  if (note === undefined) return null;
  const { repository, branch } = isObject(note) ? note : {};
  if (typeof repository !== "string" || typeof branch !== "string" || basename(dirname(dir)) !== folderOf(repository))
    throw new Error(`${file} doesn't say which branch was in ${dir}.`);
  return { repository, branch };
}

/** The worktrees MoonVane makes in one folder of the profile, `root`. */
export class Worktrees {
  /** The work before: each waits for it, so git never runs twice at once in a repository. */
  #last: Promise<unknown> = Promise.resolve();
  #quitting = new AbortController();

  constructor(private readonly root: string) {}

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#last.then(work);
    this.#last = done.catch(() => undefined);
    return done;
  }

  /**
   * Makes a worktree for each of `wanted`, on a new branch at its folder's HEAD, and gives each back with the worktree
   * as its `folder`. Checks all of them first. Rejects with the name of the session that failed and why, and then none
   * is left: what was made before it goes again, so the same start can be tried once more. The same when `stillWanted`,
   * asked once all are made, throws. `later` are made another time, and only checked along with them.
   */
  make(wanted: readonly Wanted[], stillWanted: () => void, later: readonly Wanted[] = []): Promise<Wanted[]> {
    return this.#inTurn(() => this.#make(wanted, stillWanted, later));
  }

  /**
   * Removes the worktree `cwd` once its session is archived, and says what is left: its branch, which is never deleted,
   * or the folder and why. It stays with anything in it that isn't committed or pushed, or that only this folder has,
   * and while a program or one of the sessions in `open()`, the folders of those that are left, is in it. `cwd` can be a
   * folder in it too. Null for any folder MoonVane didn't make, which it leaves alone.
   */
  async remove(cwd: string, open: () => readonly string[]): Promise<WorktreeEnd | null> {
    try {
      const dir = this.#treeAt(cwd);
      // Asked before its turn too, so no other session's archive waits for a start.
      if (dir === null || worktreeRepository(this.root, dir) === null) return null;
      return await this.#inTurn(() => this.#remove(dir, open));
    } catch (err) {
      return { stays: errorOf(err) };
    }
  }

  /**
   * Puts the worktree that `cwd` is or was in back, on its branch as that is now. Nothing for one that is there, or that
   * MoonVane never removed. Resolves with whether it did, and rejects with why when it can't come back.
   */
  async bringBack(cwd: string): Promise<boolean> {
    const dir = this.#treeAt(cwd);
    return dir !== null && (await this.#inTurn(() => this.#bringBack(dir)));
  }

  /** The repository of the worktree that was removed from `cwd`, for History to list its sessions under; else null. */
  async removedOf(cwd: string): Promise<string | null> {
    const dir = this.#treeAt(cwd);
    if (dir === null || existsSync(dir)) return null;
    return (await removedFrom(dir))?.repository ?? null;
  }

  /** The place for a worktree that `cwd` is, or is in, there or not; null anywhere else. */
  #treeAt(cwd: string): string | null {
    const root = onDisk(this.root);
    for (const from of [this.root, root]) {
      const [folder = "", tree] = relative(from, onDisk(cwd)).split(sep);
      if (tree && folder !== "..") return join(root, folder, tree);
    }
    return null;
  }

  /** For quitting: stops a start that is under way, and resolves once what it had made is gone. */
  stop(): Promise<unknown> {
    this.#quitting.abort();
    return this.#last;
  }

  async #make(wanted: readonly Wanted[], stillWanted: () => void, later: readonly Wanted[]): Promise<Wanted[]> {
    const planned: Planned[] = [];
    for (const w of [...wanted, ...later]) planned.push(await about(w, plan(this.root, w, planned)));
    planned.length = wanted.length;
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

  async #remove(dir: string, open: () => readonly string[]): Promise<WorktreeEnd | null> {
    const repository = worktreeRepository(this.root, dir);
    if (repository === null) return null;
    const shared = () => open().some((folder) => isIn(dir, onDisk(folder)));
    const SHARED = { stays: "another session is in it" };
    if (shared()) return SHARED;
    const running = await runningIn(dir);
    if (running.length > 0) return { stays: `${running.join(", ")} still runs in it` };
    const kept = await keptBy(dir, repository);
    if ("stays" in kept) return kept;
    // Once more, as one can have started while git was asked.
    if (shared()) return SHARED;
    // Before the folder goes, or a crash in between would leave nothing to bring it back from.
    await writeJsonAtomic(noteOf(dir), { repository, branch: kept.branch });
    try {
      // Without --force, so git looks once more by itself, and refuses one that you locked or that has submodules.
      await git(repository, ["worktree", "remove", dir]);
    } catch (err) {
      if (await this.#isWhole(dir)) rmSync(noteOf(dir));
      else {
        const aside = await setAside(dir, repository);
        if (aside) throw new Error(`only part of it could be deleted, and the rest is in ${aside}: ${errorOf(err)}`);
      }
      throw err;
    }
    return kept;
  }

  /** Whether the worktree `dir` is all there: not after a removal or a checkout that stopped halfway. */
  async #isWhole(dir: string): Promise<boolean> {
    if (!existsSync(dir) || worktreeRepository(this.root, dir) === null) return false;
    const [files, deleted] = [await git(dir, ["ls-files"]), await git(dir, ["ls-files", "--deleted"])];
    return files !== "" && deleted === "";
  }

  async #bringBack(dir: string): Promise<boolean> {
    const removed = await removedFrom(dir);
    if (!removed) return false;
    if (await this.#isWhole(dir)) {
      rmSync(noteOf(dir));
      return false;
    }
    const { repository, branch } = removed;
    if (!existsSync(repository))
      throw new Error(`Its worktree was removed when it was archived, and its repository ${repository} is gone since.`);
    await git(repository, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).catch(() => {
      throw new Error(`Its worktree was removed when it was archived, and its branch ${branch} is gone since.`);
    });
    const aside = await setAside(dir, repository);
    const undo: (() => Promise<unknown>)[] = [];
    try {
      await checkOut({ folder: repository, branch, dir }, undo, this.#quitting.signal);
    } catch (err) {
      for (const step of undo) await step();
      const left = aside ? ` What was left in its folder is in ${aside}.` : "";
      throw new Error(`Its worktree was removed when it was archived, and can't come back: ${errorOf(err)}${left}`);
    }
    return true;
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

/** Whether one repository can't have worktrees on both branches: `a/b` and `a-b` are two branches and one folder. */
export const inTheWay = (a: string, b: string): boolean =>
  clash(a, b) || a.replaceAll("/", "-").toLowerCase() === b.replaceAll("/", "-").toLowerCase();

/** The repository `folder` is in. Throws when that can't have worktrees, whatever their branch. */
export async function treesOf(folder: string): Promise<string> {
  const found = await git(folder, ["rev-parse", "--show-toplevel", "--git-common-dir"]).catch((err: unknown) => {
    throw new Error(`${folder} isn't a git checkout: ${errorOf(err)}`);
  });
  const common = onDisk(resolve(folder, found.trim().split("\n").at(-1) ?? ""));
  const repository = repositoryIn(folder);
  // Its worktrees would name that git folder as their repository, so nothing could tell that they are this one's.
  if (repository !== (basename(common) === ".git" ? dirname(common) : common))
    throw new Error(`${folder} keeps its git folder elsewhere, as a submodule does, so it can't have worktrees here.`);
  return repository;
}

/** Checks that `wanted` can have its worktree beside those `before` it, and says where it goes. Changes nothing. */
async function plan(root: string, wanted: Wanted, before: readonly Planned[]): Promise<Planned> {
  const { folder, branch } = wanted;
  const repository = await treesOf(folder);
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
  const dir = join(root, folderOf(repository), treeOf(branch));
  // An archived session's conversation goes on in the folder it had, so that is never another session's.
  if (existsSync(noteOf(dir))) throw new Error(`The folder for its branch, ${dir}, was an archived session's.`);
  // `a/b` and `a-b` are two branches and one folder.
  if (existsSync(dir) || before.some((p) => p.dir.toLowerCase() === dir.toLowerCase()))
    throw new Error(`The folder for its branch, ${dir}, is taken.`);
  return { ...wanted, repository, dir };
}

/** Makes one, noting in `undo` how to take back each thing it made. */
async function makeOne(planned: Planned, undo: (() => Promise<unknown>)[], signal: AbortSignal): Promise<void> {
  const { folder, branch } = planned;
  // The branch in a command of its own: when that fails the branch isn't MoonVane's, and taking it back would delete
  // yours. Without a branch to follow, whatever git's settings say, or a push could go to the one it started from.
  await git(folder, ["branch", "--no-track", branch, "HEAD"]);
  undo.push(() => git(folder, ["branch", "-D", branch]));
  await checkOut(planned, undo, signal);
}

/** Makes the worktree `dir` on `branch`, which is there, of the repository `folder` is in. */
async function checkOut(
  { folder, branch, dir }: Pick<Planned, "folder" | "branch" | "dir">,
  undo: (() => Promise<unknown>)[],
  signal: AbortSignal,
): Promise<void> {
  await git(folder, ["worktree", "add", "--quiet", "--no-checkout", dir, branch]);
  undo.push(() => git(folder, ["worktree", "remove", "--force", dir]));
  // The files last, by a git that writes them itself: one that `worktree add` starts would go on after a timeout. Only
  // this takes long, so only this is stopped halfway: git may have finished a short command as it was stopped. Not
  // `reset --hard`, which also locks the branch: stopped just as it does, git leaves the lock and the branch can't go.
  await git(dir, ["read-tree", "--reset", "-u", "HEAD"], signal);
  // Only now, so one that was stopped halfway is still known not to be whole.
  rmSync(noteOf(dir), { force: true });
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
