// What GitHub has of each cloud session's branch (decision 1546), read with git and the sign-in the folder's clone
// has, on a timer while a cloud session has a row. No Electron import, so tests read a real remote in a temp folder.

import { git } from "@moonvane/core/diff";
import type { CloudSession, Pushed } from "./cloud-sessions.js";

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
  const [count, tip] = await Promise.all([
    from ? git(folder, ["rev-list", "--count", `origin/${from}..${sha}`]) : null,
    git(folder, ["log", "-1", "--format=%ct%n%s", sha]),
  ]);
  const [seconds = "", subject = ""] = tip.trim().split("\n");
  return { sha, commits: count === null ? null : Number(count.trim()), subject, at: Number(seconds) * 1000 };
}

type CloudWatchDeps = {
  sessions: () => readonly CloudSession[];
  read: (session: CloudSession) => Promise<Pushed | null>;
  /** GitHub answered for `id`: its branch has `pushed`. */
  saw: (id: string, pushed: Pushed | null) => Promise<void>;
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
