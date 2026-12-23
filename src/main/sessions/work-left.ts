// What each session's folder holds that isn't committed or pushed, for the counts on its row (plan SW1). No Electron
// import, so tests read real folders.

import type { Unpushed } from "@moonvane/azure-devops/protocol";
import { git } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { inGit } from "./session-folder.js";
import type { SessionInfo } from "./sessions.js";

/** How long after one read of the folders the next one starts, while the window is in front. */
export const WORK_LEFT_MS = 10_000;

/** Where MoonVane's own clones, which have no remote, keep the pull requests' branches and targets as fetched. */
const FETCHED = "refs/kladler";

/** The commits of what is checked out that no remote has, as of the last fetch or push; 0 with nowhere to push to. */
async function commitsLeft(cwd: string): Promise<number> {
  const [remotes, fetched, head] = await Promise.all([
    git(cwd, ["remote"]),
    git(cwd, ["for-each-ref", "--count=1", FETCHED]),
    // Before the first commit there is no HEAD to count from.
    git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]).catch(() => ""),
  ]);
  if (!head || (!remotes && !fetched)) return 0;
  return Number(await git(cwd, ["rev-list", "--count", "HEAD", "--not", "--remotes", `--glob=${FETCHED}/*`]));
}

/** The files not committed and the commits not pushed in `cwd`; none outside git. Rejects when git can't be read. */
export async function workLeftIn(cwd: string): Promise<Unpushed> {
  if (!inGit(cwd)) return { commits: 0, files: 0 };
  const [{ changed }, commits] = await Promise.all([gitStatus(cwd), commitsLeft(cwd)]);
  return { commits, files: changed };
}

type WorkLeftOptions = {
  sessions: () => readonly SessionInfo[];
  read: (cwd: string) => Promise<Unpushed>;
  /** Every session in `cwd` has `left`; null when it couldn't be read. */
  note: (cwd: string, left: Unpushed | null) => void;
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
      // A read-only session has no work of its own to lose.
      const folders = new Set(this.opts.sessions().flatMap((s) => (s.readOnly ? [] : [s.cwd])));
      await Promise.all([...folders].map((cwd) => this.readOne(cwd)));
    } while (this.again);
    this.reading = false;
    this.opts.settled();
    if (this.opts.inFront()) this.timer = setTimeout(() => void this.look(), WORK_LEFT_MS);
  }

  private async readOne(cwd: string): Promise<void> {
    try {
      const left = await this.opts.read(cwd);
      this.broken.delete(cwd);
      this.opts.note(cwd, left);
    } catch (err) {
      if (!this.broken.has(cwd)) this.opts.failed(cwd, err);
      this.broken.add(cwd);
      this.opts.note(cwd, null);
    }
  }
}
