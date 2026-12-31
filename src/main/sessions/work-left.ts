// What each session's folder holds that isn't committed or pushed, for the counts on its row (plan SW1), and the branch
// a session in a worktree of MoonVane's is on. No Electron import, so tests read real folders.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { FETCHED, git, hasLanded, landingBranchOf, type Refs, refsOf } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { checkoutOf, configOf, onDisk, repositoryOf } from "./repository.js";
import { inGit } from "./session-folder.js";
import { type Branch, type FolderLeft, hasWork, type SessionInfo, type Switcher } from "./sessions.js";

/** How long after one read of the folders the next one starts, while the window is in front. */
export const WORK_LEFT_MS = 10_000;

/**
 * The commits of what is checked out that no remote has, as of the last fetch or push; null with nowhere to push to, and
 * 0 once origin's main line holds what they changed: a branch squashed into it and then deleted there is on no remote.
 */
async function commitsLeft(cwd: string, refs: Refs, unsure?: () => void): Promise<number | null> {
  const fetched = [...refs.all.keys()].some((name) => name.startsWith(`${FETCHED}/`));
  if (!fetched && !(await git(cwd, ["remote"]))) return null;
  // Before the first commit there is no HEAD to count from.
  if (!refs.head) return 0;
  const left = Number(await git(cwd, ["rev-list", "--count", "HEAD", "--not", "--remotes", `--glob=${FETCHED}/*`]));
  if (left === 0) return 0;
  const landed = await hasLanded(cwd, refs).catch(() => {
    // A git before 2.38 can't tell what has landed. Then they count, as any other commit does.
    unsure?.();
    return false;
  });
  return landed ? 0 : left;
}

/** The files not committed and the commits not pushed in `cwd`; none outside git. Rejects when git can't be read. */
export async function workLeftIn(
  cwd: string,
  commitsIn: (cwd: string) => Promise<number | null> = async (dir) => commitsLeft(dir, await refsOf(dir)),
): Promise<FolderLeft> {
  if (!inGit(cwd)) return { commits: 0, files: 0 };
  const [{ changed }, commits] = await Promise.all([gitStatus(cwd), commitsIn(cwd)]);
  return { commits: commits ?? 0, files: changed, ...(commits === null && { noRemote: true }) };
}

/** `commitsLeft`, but git counts again only once a branch, HEAD or the remotes of the folder have changed since. */
function commitsUntilMoved(): (cwd: string) => Promise<number | null> {
  const last = new Map<string, { by: string; commits: number | null }>();
  return async (cwd) => {
    // Read first: a branch that moves while git counts then makes the next read count again.
    const refs = await refsOf(cwd);
    const config = configOf(repositoryOf(cwd));
    const changed = existsSync(config) ? statSync(config).mtimeMs : null;
    const by = JSON.stringify([refs.text, changed]);
    const was = last.get(cwd);
    if (was?.by === by) return was.commits;
    let sure = true;
    const commits = await commitsLeft(cwd, refs, () => {
      sure = false;
    });
    if (sure) last.set(cwd, { by, commits });
    return commits;
  };
}

/** `workLeftIn` and `branchIn` for folders read again and again. */
export function folderReads(): Pick<WorkLeftOptions, "read" | "readBranch"> {
  const commits = commitsUntilMoved();
  return { read: (cwd) => workLeftIn(cwd, commits), readBranch: branchIn };
}

/** The branch a rebase is under way on in `cwd`; null for none. Read from git's own files, since each folder is asked often. */
export function rebasedIn(cwd: string): string | null {
  const dotGit = join(checkoutOf(cwd), ".git");
  if (!existsSync(dotGit)) return null;
  const at = statSync(dotGit).isDirectory() ? null : /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  const dir = at ? resolve(checkoutOf(cwd), at.trim()) : dotGit;
  const names = ["rebase-merge", "rebase-apply"].map((kind) => join(dir, kind, "head-name"));
  const file = names.find((name) => existsSync(name));
  return (file && /^refs\/heads\/(.+)$/m.exec(readFileSync(file, "utf8"))?.[1]) ?? null;
}

/** The folders in which more than one session works: in one checkout, though not in one folder of it. */
function sharedIn(sessions: readonly SessionInfo[]): Set<string> {
  const top = new Map([...new Set(sessions.map((s) => s.cwd))].map((cwd) => [cwd, onDisk(checkoutOf(cwd))]));
  const count = (cwd: string) => sessions.filter((s) => top.get(s.cwd) === top.get(cwd)).length;
  return new Set([...top.keys()].filter((cwd) => count(cwd) > 1));
}

/** The branch checked out in `cwd`; null outside git and on a detached HEAD. Rejects when git can't be read. */
export const branchIn = async (cwd: string): Promise<Branch | null> =>
  inGit(cwd) ? branchOf(cwd, await refsOf(cwd)) : null;

/** The same by `refs`, as read in `cwd`. */
export function branchOf(cwd: string, refs: Refs): Branch | null {
  // A rebase takes the branch off HEAD until it is done.
  const rebased = refs.branch ? null : rebasedIn(cwd);
  const on = refs.branch || rebased;
  if (!on) return null;
  const pushed = [...refs.all.keys()].some((name) => /^refs\/remotes\/[^/]+\/(.+)$/.exec(name)?.[1] === on);
  const main = landingBranchOf(refs)?.branch === on;
  return { name: on, pushed, ...(rebased && { rebasing: true }), ...(main && { main }) };
}

type WorkLeftOptions = {
  /** The folders are about to be read. */
  before: () => void;
  sessions: () => readonly SessionInfo[];
  read: (cwd: string) => Promise<FolderLeft>;
  /** Every session in `cwd` has `left`; null when it couldn't be read. */
  /** `at` is when the read began. */
  note: (cwd: string, left: FolderLeft | null, at: number) => void;
  readBranch: (cwd: string) => Promise<Branch | null>;
  /** The sessions in `cwd` are on `branch`; `shared` where they work side by side. */
  noteBranch: (cwd: string, branch: Branch | null, shared?: { by: Switcher | null }) => void;
  /** The same, for the sessions in a `cwd` where none has work of its own. */
  noteWorkBranch: (cwd: string, branch: Branch | null) => void;
  /** The session that brought `cwd` to `branch` between `since` and now (ms since the epoch); null when none is known to. */
  switchedBy: (cwd: string, since: number, branch: string | null) => Promise<Switcher | null>;
  /** A folder that could be read before, or never was, can't be read now. */
  failed: (cwd: string, err: unknown) => void;
  /** Every folder has been read since the last time a read was asked for. */
  settled: () => void;
  inFront: () => boolean;
};

/** Reads the sessions' folders when asked, each once however many sessions share it, and on a timer while in front. */
export class WorkLeft {
  private reading = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private broken = new Set<string>();
  /** The branch of each shared folder, and when it was last read. */
  private branches = new Map<string, { name: string | null; at: number }>();

  constructor(private opts: WorkLeftOptions) {}

  /** Reads now, or once more after the read under way. */
  async look(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    this.reading = true;
    do {
      this.again = false;
      this.opts.before();
      const all = this.opts.sessions();
      const sessions = all.filter(hasWork);
      const folders = new Set(sessions.map((s) => s.cwd));
      const shared = sharedIn(sessions);
      for (const cwd of this.branches.keys()) if (!shared.has(cwd)) this.branches.delete(cwd);
      const idle = all.filter((s) => s.state !== "queued" && s.folderGone === undefined && !folders.has(s.cwd));
      await Promise.all([
        ...[...folders].map((cwd) => this.readOne(cwd, shared.has(cwd))),
        ...[...new Set(idle.map((s) => s.cwd))].map((cwd) => this.readIdle(cwd)),
      ]);
    } while (this.again);
    this.reading = false;
    this.opts.settled();
    if (this.opts.inFront()) this.timer = setTimeout(() => void this.look(), WORK_LEFT_MS);
  }

  private async readShared(cwd: string): Promise<void> {
    const at = Date.now();
    const branch = await this.opts.readBranch(cwd);
    const was = this.branches.get(cwd);
    const name = branch?.name ?? null;
    const moved = was !== undefined && was.name !== name;
    this.opts.noteBranch(cwd, branch, { by: moved ? await this.opts.switchedBy(cwd, was.at, name) : null });
    this.branches.set(cwd, { name, at });
  }

  private async readOwnBranch(cwd: string, shared: boolean): Promise<void> {
    if (shared) await this.readShared(cwd);
    else this.opts.noteBranch(cwd, await this.opts.readBranch(cwd));
  }

  private async readOne(cwd: string, shared: boolean): Promise<void> {
    // A push while git reads is later than what git finds.
    const at = Date.now();
    try {
      // Together, so git is asked once for what both go by.
      const [left] = await Promise.all([this.opts.read(cwd), this.readOwnBranch(cwd, shared)]);
      this.broken.delete(cwd);
      this.opts.note(cwd, left, at);
    } catch (err) {
      this.failed(cwd, err);
      this.opts.note(cwd, null, at);
    }
  }

  /** Reads only the branch, where no session has work of its own. */
  private async readIdle(cwd: string): Promise<void> {
    try {
      this.opts.noteWorkBranch(cwd, await this.opts.readBranch(cwd));
      this.broken.delete(cwd);
    } catch (err) {
      this.failed(cwd, err);
    }
  }

  private failed(cwd: string, err: unknown): void {
    if (!this.broken.has(cwd)) this.opts.failed(cwd, err);
    this.broken.add(cwd);
  }
}
