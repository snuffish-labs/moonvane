// What an empty session shows of its folder (CT10): the branch and files git has, and the earlier sessions Claude Code
// kept there. No Electron import, so tests read real folders.

import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { STEERED_FLAG, type StoredSession, TURN_FLAG, type TurnEnd, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { Place } from "../../shared/place.js";
import type { CloudStart } from "../cloud/cloud-start.js";
import type { StartsWith } from "./sessions.js";

/** The folder's newest earlier session: the first paragraph of Claude's last answer, and how its last turn ended. */
export type LastSession = {
  sessionId: string;
  title: string;
  /** When it last ran, in ms since the epoch. */
  at: number;
  result: string | null;
  end: TurnEnd | null;
};

/** The first few of some files by path, and how many more there are. */
export type Named = { names: string[]; more: number };

/** What New session says of a new worktree of a folder: what it wouldn't have, or why there can't be one. */
export type WorktreeOffer = {
  /** Settings › Projects' Always start in a new worktree, for the folder's repository. */
  always: boolean;
  /** The open sessions that work in the same checkout, by id. */
  beside: string[];
} & (
  | {
      /** What git ignores there and the worktree gets a copy of, as the repository's `.worktreeinclude` asks. */
      brings: Named;
      /** What git ignores there and the worktree wouldn't have. */
      misses: Named;
      /** The repository's default branch name, when one exists, for starting a worktree from it instead of HEAD. */
      defaultBranch?: string;
    }
  | { cant: string }
);

/** A repository's coordinator, as New session shows it. */
export type CoordinatorHere = StartsWith & {
  /** Where it works in this repository. */
  folder: string;
  /** How many of the sessions it started run now. */
  running: number;
};

export type SessionFolder = {
  /** Null outside git, and on a detached HEAD. */
  branch: string | null;
  /** How many files aren't committed, and the first few of their paths; none outside git. */
  uncommitted: number;
  files: string[];
  /** Why git couldn't be read; absent when it could, and outside git. */
  gitError?: string;
  /** How many sessions Claude Code has kept in this folder, without the archived ones and those open now. */
  earlier: number;
  last: LastSession | null;
  /** On New session, the repository's coordinator (decision 0071); absent without one. */
  coordinator?: CoordinatorHere;
  /** On New session, whether Run in cloud can start from the folder (decision 1546); absent in a session. */
  cloud?: CloudStart;
  /** On New session, its repository, as your own server knows that (plan SV6); null outside git. Absent in a session. */
  repository?: Place | null;
  /** On New session, what it says of a worktree of its own for the session (decision 1601). */
  worktree?: WorktreeOffer;
  /** Why the sessions, or the last one's conversation, couldn't be read; absent when they could. */
  sessionsError?: string;
};

/** Where the earlier sessions come from: those kept for a folder, and one's messages. */
type ReadSessions = {
  sessions: (dir: string) => Promise<StoredSession[]>;
  conversation: (sessionId: string) => Promise<UIMessage[]>;
};

/** The uncommitted files an empty session names; the rest are counted. */
export const NAMED_FILES = 3;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const inGit = (dir: string): boolean =>
  existsSync(join(dir, ".git")) || (dirname(dir) !== dir && inGit(dirname(dir)));

/** The first paragraph of Claude's last words in a stored conversation's last turn, and how that turn ended. */
export function lastResult(messages: readonly UIMessage[]): Pick<LastSession, "result" | "end"> {
  const start = messages.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  const turn = messages.slice(Math.max(start, 0));
  const words = turn
    .filter((m) => m.role === "assistant")
    .flatMap((m) => m.parts.flatMap((p) => (p.type === "text" && p.content.trim() ? [p.content.trim()] : [])))
    .at(-1);
  const info = turn[0]?.metadata?.[TURN_FLAG] as TurnInfo | undefined;
  return { result: words?.split(/\n\s*\n/)[0] ?? null, end: info?.end ?? null };
}

/** Where a coordinator works, for one of its folders: the branch there, and what kind of place `origin` is. */
export type WorksIn = {
  folder: string;
  /** Null outside git, and on a detached HEAD. */
  branch: string | null;
  /** "Azure DevOps", "GitHub", else the host's own name; null with no `origin`, or with one on this computer. */
  remote: string | null;
  /** Why git couldn't be read. */
  error?: string;
};

/** The host of a git address, as `https://host/…`, `ssh://git@host:22/…` or `git@host:…`; null for a path. */
function hostOf(address: string): string | null {
  if (address.includes("://")) return URL.parse(address)?.hostname || null;
  return /^(?:[^@/]+@)?([^:/@]{2,}):/.exec(address)?.[1] ?? null;
}

/** What kind of place `origin`'s address is. Azure DevOps has two: `dev.azure.com` and the older `*.visualstudio.com`. */
export function remoteKind(address: string): string | null {
  const host = hostOf(address)?.toLowerCase() ?? null;
  if (host === null) return null;
  if (/(?:^|\.)(?:dev\.azure|visualstudio)\.com$/.test(host)) return "Azure DevOps";
  return /(?:^|\.)github\.com$/.test(host) ? "GitHub" : host;
}

/** Reads where a coordinator works in `folder`. */
export async function worksIn(folder: string): Promise<WorksIn> {
  const none = { folder, branch: null, remote: null };
  if (!inGit(folder)) return none;
  try {
    const [branch, remotes] = await Promise.all([git(folder, ["branch", "--show-current"]), git(folder, ["remote"])]);
    const origin = remotes.split("\n").includes("origin") ? await git(folder, ["remote", "get-url", "origin"]) : "";
    return { folder, branch: branch.trim() || null, remote: remoteKind(origin.trim()) };
  } catch (err) {
    return { ...none, error: err instanceof Error ? err.message : String(err) };
  }
}

async function readGit(dir: string): Promise<Pick<SessionFolder, "branch" | "uncommitted" | "files">> {
  const status = inGit(dir) ? await gitStatus(dir) : null;
  return {
    branch: status?.branch ?? null,
    uncommitted: status?.changed ?? 0,
    files: status?.files.slice(0, NAMED_FILES).map((f) => f.path) ?? [],
  };
}

async function readSessions(
  cwd: string,
  dir: string,
  leftOut: readonly string[],
  read: ReadSessions,
): Promise<Pick<SessionFolder, "earlier" | "last" | "sessionsError">> {
  const earlier = (await read.sessions(dir))
    .filter((s) => (s.cwd === dir || s.cwd === cwd) && !leftOut.includes(s.sessionId))
    .sort((a, b) => b.lastModified - a.lastModified);
  const newest = earlier[0];
  if (!newest) return { earlier: 0, last: null };
  const last = { sessionId: newest.sessionId, title: newest.title, at: newest.lastModified };
  return read.conversation(newest.sessionId).then(
    (messages) => ({ earlier: earlier.length, last: { ...last, ...lastResult(messages) } }),
    // It can still be named and continued without its result.
    (err) => ({ earlier: earlier.length, last: { ...last, result: null, end: null }, sessionsError: errorText(err) }),
  );
}

/**
 * Reads `cwd`, without the sessions in `leftOut`. Git and the sessions are read apart, so one that fails says why
 * beside what the other found; rejects only when the folder is gone.
 */
export async function sessionFolder(
  cwd: string,
  leftOut: readonly string[],
  read: ReadSessions,
): Promise<SessionFolder> {
  // Claude Code keeps a session under its folder's real path, and a link's own parents say nothing of git.
  const dir = realpathSync(cwd);
  const [git, sessions] = await Promise.all([
    readGit(dir).catch((err) => ({ branch: null, uncommitted: 0, files: [], gitError: errorText(err) })),
    readSessions(cwd, dir, leftOut, read).catch((err) => ({ earlier: 0, last: null, sessionsError: errorText(err) })),
  ]);
  return { ...git, ...sessions };
}
