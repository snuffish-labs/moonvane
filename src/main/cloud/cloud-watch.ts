// What GitHub has of each cloud session's branch (decision 1546), read with git and the sign-in the folder's clone
// has, on a timer while a cloud session has a row. No Electron import, so tests read a real remote in a temp folder.

import { git } from "@moonvane/core/diff";
import { readPull } from "./cloud-pull.js";
import type { CloudSession, Pushed, Seen } from "./cloud-sessions.js";

/** How long after one look at GitHub the next starts. */
export const CLOUD_WATCH_MS = 60_000;

// A git that can't sign in fails, and the row says so: nobody sees a prompt in main.
const QUIET = { GIT_TERMINAL_PROMPT: "0" };

/** What origin has of a session's branch now; null before its first push. Rejects when git can't read origin. */
export async function readPushed(
  session: Pick<CloudSession, "folder" | "branch" | "from" | "pushed">,
): Promise<Pushed | null> {
  const { folder, branch, from, pushed } = session;
  const ref = `refs/heads/${branch}`;
  const listed = (await git(folder, ["ls-remote", "origin", ref], QUIET)).split("\n").map((line) => line.split("\t"));
  const sha = listed.find(([, name]) => name === ref)?.[0];
  // A branch that is gone after its push, as when its pull request merged: what it had stays the row's last news.
  if (!sha || sha === pushed?.sha) return pushed;
  // The start branch too: the cloud started from GitHub's, which this clone may not have yet.
  const refs = [branch, ...(from ? [from] : [])].map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`);
  await git(folder, ["fetch", "--quiet", "--no-tags", "origin", ...refs], QUIET);
  const [tip, ahead] = await Promise.all([
    git(folder, ["log", "-1", "--format=%ct%n%s", sha]),
    from ? aheadOf(folder, `origin/${from}`, sha) : null,
  ]);
  const [seconds = "", subject = ""] = tip.trim().split("\n");
  return { sha, subject, at: Number(seconds) * 1000, ahead };
}

/** The commits of `sha` that `from` lacks, and the lines they add and remove since the two parted. */
async function aheadOf(folder: string, from: string, sha: string): Promise<NonNullable<Pushed["ahead"]>> {
  const [count, stat] = await Promise.all([
    git(folder, ["rev-list", "--count", `${from}..${sha}`]),
    git(folder, ["diff", "--shortstat", `${from}...${sha}`]),
  ]);
  const lines = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(stat)?.[1] ?? 0);
  return { commits: Number(count.trim()), added: lines("insertion"), removed: lines("deletion") };
}

/** Everything GitHub has of a session: its branch, and once that is pushed, its pull request. */
export async function readGitHub(session: CloudSession, pull = readPull): Promise<Seen> {
  const pushed = await readPushed(session);
  return { pushed, pull: pushed ? await pull(session) : { pull: null } };
}

type CloudWatchDeps = {
  sessions: () => readonly CloudSession[];
  read: (session: CloudSession) => Promise<Seen>;
  /** GitHub answered for `id`. */
  saw: (id: string, seen: Seen) => Promise<void>;
  failed: (id: string, err: unknown) => void;
};

/** Reads GitHub for every cloud session when asked, and again on a timer for as long as there is one. */
export class CloudWatch {
  private reading = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private deps: CloudWatchDeps) {}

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
      // One at a time: two fetches in one clone would fight over the start branch's ref.
      for (const session of this.deps.sessions()) await this.readOne(session);
    } while (this.again);
    this.reading = false;
    if (this.deps.sessions().length > 0) this.timer = setTimeout(() => void this.look(), CLOUD_WATCH_MS);
  }

  private async readOne(session: CloudSession): Promise<void> {
    try {
      await this.deps.saw(session.id, await this.deps.read(session));
    } catch (err) {
      this.deps.failed(session.id, err);
    }
  }
}
