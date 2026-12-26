// What origin, on GitHub or Azure DevOps, has of each cloud session's branch (decision 1546), read with git and the sign-in the folder's clone
// has, on a timer while a cloud session has a row. No Electron import, so tests read a real remote in a temp folder.

import { diffTrees, type FileDiff, git, withGenerated } from "@moonvane/core/diff";
import { cloudHost } from "../../shared/cloud-host.js";
import { repositoryIn } from "../sessions/repository.js";
import { type PullRead, pageInCommits, readPull, saidInCommit } from "./cloud-pull.js";
import type { CloudSession, Pushed, Seen } from "./cloud-sessions.js";

/** How long after one look at GitHub the next starts. */
export const CLOUD_WATCH_MS = 60_000;

// A git that can't sign in fails, and the row says so: nobody sees a prompt in main.
const QUIET = { GIT_TERMINAL_PROMPT: "0" };

/** How long git may wait for GitHub. */
export const GITHUB_WAIT_MS = 30_000;

/** Origin didn't even say what it has. A slow fetch isn't that: it is about one row's commits. */
export class NoAnswer extends Error {}

/** git that asks origin: given up after a while, since a connection that stalls would hold every row's read for good. */
async function gitOnline(folder: string, args: string[]): Promise<string> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), GITHUB_WAIT_MS);
  try {
    return await git(folder, args, QUIET, undefined, "utf8", stop.signal);
  } catch (err) {
    if (!stop.signal.aborted) throw err;
    const why = `git ${args[0]} got no answer from origin in ${GITHUB_WAIT_MS / 1000} seconds`;
    throw args[0] === "ls-remote" ? new NoAnswer(why) : new Error(why);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What a new cloud session needs to know of origin: its default branch, where the session starts, and the branches under
 * `claude/` that are taken. Those are origin's own, which this clone may not have fetched, and the clone's, where one that
 * is gone on origin still has its work. Where origin can't be asked, `start` is null and only the clone's are there: the
 * row that follows then says itself that it can't be read.
 */
export async function originBranches(folder: string): Promise<{ start: string | null; claude: string[] }> {
  const [there, here] = await Promise.all([
    gitOnline(folder, ["ls-remote", "--symref", "origin", "HEAD", "refs/heads/claude/*"]).catch(() => ""),
    git(folder, ["for-each-ref", "--format=%(refname)", "refs/heads/claude", "refs/remotes/origin/claude"]),
  ]);
  return {
    start: /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(there)?.[1] ?? null,
    claude: [...new Set(`${there}\n${here}`.match(/(?<=refs\/(?:heads|remotes\/origin)\/)claude\/.+$/gm))],
  };
}

/**
 * What origin has of a session's branch now; null before it has a commit of its own there. Rejects when git can't read
 * origin.
 */
export async function readPushed(
  session: Pick<CloudSession, "folder" | "branch" | "from" | "openedAt" | "pushed">,
): Promise<Pushed | null> {
  const { folder, branch, from, openedAt, pushed } = session;
  const refOf = (b: string) => `refs/heads/${b}`;
  const asked = [branch, ...(from ? [from] : [])].map(refOf);
  const listed = (await gitOnline(folder, ["ls-remote", "origin", ...asked])).split("\n").map((l) => l.split("\t"));
  const sha = listed.find(([, name]) => name === refOf(branch))?.[0];
  // A branch that is gone after its push, as when its pull request merged: what it had stays the row's last news.
  if (!sha || sha === pushed?.sha) return pushed;
  // The start branch too: the cloud started from GitHub's, which this clone may not have yet. Once it is renamed or
  // gone there, a fetch that names it fails, and the clone's copy is what the session left.
  const there = asked.filter((ref) => listed.some(([, name]) => name === ref));
  const refs = there.map((ref) => `+${ref}:${ref.replace("refs/heads/", "refs/remotes/origin/")}`);
  await gitOnline(folder, ["fetch", "--quiet", "--no-tags", "origin", ...refs]);
  const start = from && (await startOf(folder, from, sha));
  const [tip, ahead, messages] = await Promise.all([
    git(folder, ["log", "-1", "--format=%ct%n%s%n%B", sha]),
    start ? aheadOf(folder, start, sha) : null,
    // Oldest first, since yours come after its own. What is older than the session is another's that it builds on.
    git(folder, [
      ...["log", "--reverse", "--format=%B", `--since=@${Math.floor(openedAt / 1000)} +0000`],
      ...(start ? [`${start}..${sha}`] : ["-1", sha]),
    ]),
  ]);
  // Pushed before its first commit, it has the start branch's newest one, which says nothing of the session.
  if (ahead?.commits === 0) return pushed;
  const [seconds = "", subject = "", ...message] = tip.trim().split("\n");
  const said = saidInCommit(message.join("\n"));
  const page = pageInCommits(messages) ?? pushed?.page;
  return { sha, subject, at: Number(seconds) * 1000, ahead, ...(said && { said }), ...(page && { page }) };
}

/**
 * What to compare `sha` with to see the session's own work: the start branch, or where that has the work since a merge
 * commit, the commit it was at before. That is `sha` itself for a branch with no commit of its own.
 */
async function startOf(folder: string, from: string, sha: string): Promise<string> {
  const start = `origin/${from}`;
  if ((await git(folder, ["rev-list", "--count", `${start}..${sha}`])).trim() !== "0") return start;
  // The start branch's own line of commits, newest first, down to the last one that `sha` doesn't have.
  const parents = (await git(folder, ["log", "--first-parent", "--format=%P", start, `^${sha}`])).trim();
  return parents.split("\n").at(-1)?.split(" ")[0] || sha;
}

/** The commits of `sha` that `from` lacks, and the lines they add and remove since the two parted. */
async function aheadOf(folder: string, from: string, sha: string): Promise<NonNullable<Pushed["ahead"]>> {
  const [count, stat] = await Promise.all([
    git(folder, ["rev-list", "--count", `${from}..${sha}`]),
    git(folder, ["diff", "--shortstat", "--no-renames", `${from}...${sha}`]),
  ]);
  const lines = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(stat)?.[1] ?? 0);
  return { commits: Number(count.trim()), added: lines("insertion"), removed: lines("deletion") };
}

/** What a session's branch holds that the branch it started from lacks: its files with their lines, and its commits. */
export type CloudWork = {
  files: { path: string; added: number; removed: number }[];
  /** Oldest first, each with its short id and first line. */
  commits: { sha: string; subject: string }[];
};

/**
 * Reads that from the folder's clone as the last look at GitHub left it, so it asks the network nothing. Null before
 * the first push, and where the clone didn't know the branch it started from.
 */
export async function readWork(session: Pick<CloudSession, "folder" | "from" | "pushed">): Promise<CloudWork | null> {
  const { folder, from, pushed } = session;
  if (!pushed || !from) return null;
  const start = await startOf(folder, from, pushed.sha);
  const [stat, log] = await Promise.all([
    // A rename is a file gone and a file new, so every row is one path.
    git(folder, ["diff", "--numstat", "--no-renames", `${start}...${pushed.sha}`]),
    git(folder, ["log", "--reverse", "--format=%h%x09%s", `${start}..${pushed.sha}`]),
  ]);
  const rows = (out: string) =>
    out
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"));
  return {
    // A binary file has "-" for both counts.
    files: rows(stat).map(([added, removed, ...path]) => ({
      path: path.join("\t"),
      added: Number(added) || 0,
      removed: Number(removed) || 0,
    })),
    commits: rows(log).map(([sha = "", ...subject]) => ({ sha, subject: subject.join("\t") })),
  };
}

/**
 * The commits a session's branch had when it was first brought home, read as `readWork` does. Null when that can't be
 * told: it wasn't, the row doesn't have the commit, or the clone doesn't any more.
 */
export async function readBefore(
  session: Pick<CloudSession, "folder" | "from" | "pushed" | "home">,
): Promise<CloudWork["commits"] | null> {
  const { pushed, home } = session;
  if (!pushed || !home?.sha) return null;
  const { sha } = home;
  const has = await git(session.folder, ["cat-file", "-e", `${sha}^{commit}`]).then(
    () => true,
    () => false,
  );
  return has ? ((await readWork({ ...session, pushed: { ...pushed, sha } }))?.commits ?? null) : null;
}

/**
 * What Review shows of a session: its branch against where it left the branch it started from, read from the folder's
 * clone as `readWork` is. Rejects before the first push, and where the start branch isn't known.
 */
export async function readDiff(session: Pick<CloudSession, "folder" | "from" | "pushed">): Promise<FileDiff[]> {
  const { folder, from, pushed } = session;
  if (!pushed) throw new Error("Nothing is pushed yet, so there is nothing to review");
  if (!from)
    throw new Error("This clone didn't know the branch the session started from, so there is nothing to compare with");
  const base = (await git(folder, ["merge-base", await startOf(folder, from, pushed.sha), pushed.sha])).trim();
  return withGenerated(folder, await diffTrees(folder, base, pushed.sha));
}

type ReadPull = (session: CloudSession) => Promise<PullRead>;

/** Everything origin has of a session: its branch, and once that is pushed, its pull request there. */
export async function readOrigin(
  session: CloudSession,
  onAzure: ReadPull,
  onGitHub: ReadPull = readPull,
): Promise<Seen> {
  const pushed = await readPushed(session);
  if (!pushed) return { pushed, pull: { pull: null } };
  return { pushed, pull: await (cloudHost(session.repository) === "GitHub" ? onGitHub : onAzure)(session) };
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
    try {
      do {
        this.again = false;
        const rows = this.deps.sessions().map((session) => ({ session, clone: repositoryIn(session.folder) }));
        const read = await Promise.allSettled(
          [...new Set(rows.map((r) => r.clone))].map((clone) =>
            this.readRows(rows.filter((r) => r.clone === clone).map((r) => r.session)),
          ),
        );
        const broken = read.find((r) => r.status === "rejected");
        if (broken) throw broken.reason;
      } while (this.again);
    } finally {
      // Also when a row couldn't even be told that its read failed: the next look must still read.
      this.reading = false;
      if (this.deps.sessions().length > 0) this.timer = setTimeout(() => void this.look(), CLOUD_WATCH_MS);
    }
  }

  /**
   * Reads the rows of one clone, one at a time: two fetches in it would fight over the start branch's ref.
   * When its server gives no answer the rest aren't asked for, as each would wait as long again.
   */
  private async readRows(rows: CloudSession[]): Promise<void> {
    let silent: NoAnswer | null = null;
    for (const session of rows) {
      try {
        if (silent) throw silent;
        await this.deps.saw(session.id, await this.deps.read(session));
      } catch (err) {
        if (err instanceof NoAnswer) silent = err;
        this.deps.failed(session.id, err);
      }
    }
  }
}
