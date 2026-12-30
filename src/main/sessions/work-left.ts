// What each session's folder holds that isn't committed or pushed, for the counts on its row (plan SW1), and the branch
// a session in a worktree of MoonVane's is on. No Electron import, so tests read real folders.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, hasLanded, headOf, landingBranch } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { checkoutOf, configOf, onDisk, repositoryOf } from "./repository.js";
import { inGit } from "./session-folder.js";
import { type Branch, type FolderLeft, hasWork, type SessionInfo, type Switcher } from "./sessions.js";

/** How long after one read of the folders the next one starts, while the window is in front. */
export const WORK_LEFT_MS = 10_000;

/** Where MoonVane's own clones, which have no remote, keep the pull requests' branches and targets as fetched. */
const FETCHED = "refs/kladler";

/**
 * The commits of what is checked out that no remote has, as of the last fetch or push; null with nowhere to push to, and
 * 0 once origin's main line holds what they changed: a branch squashed into it and then deleted there is on no remote.
 */
async function commitsLeft(cwd: string, unsure?: () => void): Promise<number | null> {
  const [remotes, fetched, head] = await Promise.all([
    git(cwd, ["remote"]),
    git(cwd, ["for-each-ref", "--count=1", FETCHED]),
    // Before the first commit there is no HEAD to count from.
    headOf(cwd),
  ]);
  if (!remotes && !fetched) return null;
  if (!head) return 0;
  const left = Number(await git(cwd, ["rev-list", "--count", "HEAD", "--not", "--remotes", `--glob=${FETCHED}/*`]));
  if (left === 0) return 0;
  const landed = await hasLanded(cwd).catch(() => {
    // A git before 2.38 can't tell what has landed. Then they count, as any other commit does.
    unsure?.();
    return false;
  });
  return landed ? 0 : left;
}

/** The files not committed and the commits not pushed in `cwd`; none outside git. Rejects when git can't be read. */
export async function workLeftIn(
  cwd: string,
  commitsIn: (cwd: string) => Promise<number | null> = commitsLeft,
): Promise<FolderLeft> {
  if (!inGit(cwd)) return { commits: 0, files: 0 };
  const [{ changed }, commits] = await Promise.all([gitStatus(cwd), commitsIn(cwd)]);
  return { commits: commits ?? 0, files: changed, ...(commits === null && { noRemote: true }) };
}

/** What HEAD names, where each branch is and when git's settings changed: what the branch and its commits left go by. */
async function refsIn(cwd: string): Promise<string> {
  const format = "--format=%(HEAD) %(objectname) %(refname) %(symref)";
  const refs = await git(cwd, ["for-each-ref", format, "refs/heads", "refs/remotes", FETCHED]);
  // git marks the branch that is checked out; without one, HEAD is a commit itself, or a branch with none yet.
  const head =
    refs.startsWith("*") || refs.includes("\n*")
      ? ""
      : ((await headOf(cwd)) ?? (await git(cwd, ["branch", "--show-current"])));
  const config = configOf(repositoryOf(cwd));
  const changed = existsSync(config) ? statSync(config).mtimeMs : null;
  return JSON.stringify([refs, head, rebasedIn(cwd), changed]);
}

/**
 * `ask`, but git is asked again only once a branch, HEAD or the remotes of the folder have changed since its answer. One
 * that `ask` calls unsure is not kept.
 */
function untilMoved<T>(ask: (cwd: string, unsure?: () => void) => Promise<T>): (cwd: string) => Promise<T> {
  const last = new Map<string, { refs: string; answer: T }>();
  return async (cwd) => {
    if (!inGit(cwd)) return ask(cwd);
    // Read first: a branch that moves while git answers then makes the next read ask again.
    const refs = await refsIn(cwd);
    const was = last.get(cwd);
    if (was?.refs === refs) return was.answer;
    let sure = true;
    const answer = await ask(cwd, () => {
      sure = false;
    });
    if (sure) last.set(cwd, { refs, answer });
    return answer;
  };
}

/** `workLeftIn` and `branchIn` for folders read again and again. */
export function folderReads(): Pick<WorkLeftOptions, "read" | "readBranch"> {
  const commits = untilMoved(commitsLeft);
  return { read: (cwd) => workLeftIn(cwd, commits), readBranch: untilMoved(branchIn) };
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
export async function branchIn(cwd: string): Promise<Branch | null> {
  if (!inGit(cwd)) return null;
  const name = (await git(cwd, ["branch", "--show-current"])).trim();
  // A rebase takes the branch off HEAD until it is done.
  const rebased = name ? null : rebasedIn(cwd);
  const on = name || rebased;
  if (!on) return null;
  const remote = await git(cwd, ["for-each-ref", "--count=1", `refs/remotes/*/${on}`]);
  const main = (await landingBranch(cwd))?.branch === on;
  return { name: on, pushed: remote.trim() !== "", ...(rebased && { rebasing: true }), ...(main && { main }) };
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

  private async readOne(cwd: string, shared: boolean): Promise<void> {
    // A push while git reads is later than what git finds.
    const at = Date.now();
    try {
      if (shared) await this.readShared(cwd);
      else this.opts.noteBranch(cwd, await this.opts.readBranch(cwd));
      const left = await this.opts.read(cwd);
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
