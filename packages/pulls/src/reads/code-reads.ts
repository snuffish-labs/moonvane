// Claude's reads of a pull request's code, wherever it lives (decisions 0012 and 0057): in MoonVane's worktree of its
// branch, read-only, and none where Settings says no. The source says how its branch is checked out and what it changes.

import type { FileDiff } from "@moonvane/core/diff";
import { askHost, type HostProcess } from "@moonvane/core/host-ask";
import { type ReadOnlyRequest, readOnlyReplyOf } from "@moonvane/core/read-only";
import { headOf } from "../clones/pull-clones.js";
import type { PullKey } from "../inbox/inbox.js";
import { type Numbered, numberOf } from "../number.js";
import type { InboxPull, Pull } from "../protocol.js";
import type { PushRange } from "../review/pushes.js";
import type { PullThread } from "../review/threads.js";
import { type FirstRead, type FirstReadAsk, firstReadOf, firstReadRequest } from "./first-read.js";
import {
  type AskThread,
  type BranchNews,
  type PushRead,
  pushContext,
  pushReadOf,
  pushReadRequest,
  suggestionsOf,
  type ThreadSuggestion,
  threadsReadRequest,
  unreadPushContext,
} from "./pull-ask.js";

/** What this needs of main's log. `error` logs and returns the message as the user sees it, with its error id. */
type ReadsLog = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };

/** How a source gives a pull request's code: its branch put in its worktree, and the files a read is about. */
export type PullCode = { checkout: () => Promise<string>; files: () => Promise<FileDiff[]> };

/** A pull request to open in a session: the folder its worktree has, and what puts its branch there. */
export type PullSession = { pull: InboxPull; cwd: string; checkout: () => Promise<string> };

/** A pull request's branch in MoonVane's worktree: the folder, the commit it is at and the files it changes. */
export type CheckedOut = { cwd: string; head: string; files: FirstReadAsk["files"] };

/** Claude's read of a push, and the open threads it was asked about. */
export type ReadPush = { read: PushRead; threads: AskThread[] };

/** The worktree moved on to newer commits while Claude read it, so the answer may mix the two. */
class BranchMoved extends Error {}

export const NO_READING = "Settings › Accounts has Claude read no code in this repository";

/** The threads someone still waits on, as Claude is told them. */
export const askThreads = (threads: readonly PullThread[]): AskThread[] =>
  threads
    .filter((t) => t.status === "active" || t.status === "pending" || t.status === "comment")
    .map((t) => ({ id: t.id, path: t.path, line: t.line, said: t.comments.map((c) => `${c.author}: ${c.text}`) }));

/** The pull requests Claude may read: those outside the repositories opted out in Settings › Accounts. */
export const readable = <P extends Pick<Pull, "organization" | "repositoryId">>(
  pulls: readonly P[],
  neverRead: Record<string, string>,
): P[] => pulls.filter((p) => !(`${p.organization}/${p.repositoryId}` in neverRead));

export class CodeReads {
  constructor(
    private readonly deps: {
      /** Forks Claude's read-only host (decision 0007) in a pull request's worktree. */
      forkHost: (cwd: string) => HostProcess;
      /** Whether Settings › Accounts lets Claude read code in the repository, as it is now. */
      mayRead: (pull: Pick<Pull, "organization" | "repositoryId">) => boolean;
      log: ReadsLog;
    },
  ) {}

  /** Runs one read-only Claude query in its own process (decision 0007): it answers once and ends. */
  ask<T>(request: ReadOnlyRequest, parse: (output: unknown) => T): Promise<T> {
    const { log, forkHost } = this.deps;
    const host = { name: request.what, fork: forkHost, log };
    return askHost(host, request, (value) => parse(readOnlyReplyOf(value).structuredOutput));
  }

  /** Every read of a pull request's code goes through here, so none starts, or is answered, where Settings says no by then. */
  async read<T>(
    pull: PullKey & Numbered,
    { checkout, files: read }: PullCode,
    ask: (at: CheckedOut) => Promise<T>,
  ): Promise<T> {
    this.allowed(pull);
    const cwd = await checkout();
    const head = await headOf(cwd);
    const files = await read();
    // The clone may have taken minutes, and Settings can say no meanwhile.
    this.allowed(pull);
    const changed = files.map(({ path, status, added, removed }) => ({ path, status, added, removed }));
    const answer = await ask({ cwd, head, files: changed });
    this.allowed(pull);
    // Reads of one pull request share its worktree, and the next one moves it to what was pushed since.
    if ((await headOf(cwd)) !== head)
      throw new BranchMoved(`${numberOf(pull)} got new commits while Claude read it. Ask Claude again.`);
    return answer;
  }

  private allowed(pull: PullKey): void {
    if (!this.deps.mayRead(pull)) throw new Error(NO_READING);
  }

  firstRead(pull: Pull, code: PullCode): Promise<FirstRead> {
    const { title, author, source, target } = pull;
    return this.read(pull, code, ({ cwd, files }) => {
      const ask: FirstReadAsk = { title, author: author.name, source, target, files };
      return this.ask(firstReadRequest(cwd, ask), (output) => firstReadOf(output, ask));
    });
  }

  /** What the pushes in `range` changed, and whether they answer each open thread. */
  async push(pull: Pull, { from, to }: PushRange, threads: AskThread[], code: PullCode): Promise<ReadPush> {
    const read = await this.read(pull, code, ({ cwd, files }) => {
      const ask = { title: pull.title, author: pull.author.name, from, to, files, threads };
      return this.ask(pushReadRequest(cwd, ask), (output) => pushReadOf(output, ask));
    });
    return { read, threads };
  }

  /** The author's next step for each of `threads`. */
  nextSteps(pull: Pull, threads: AskThread[], code: PullCode): Promise<ThreadSuggestion[]> {
    const { title, source, target } = pull;
    return this.read(pull, code, ({ cwd, files }) => {
      const ask = { title, source, target, files, threads };
      return this.ask(threadsReadRequest(cwd, ask), (output) => suggestionsOf(output, ask));
    });
  }

  /**
   * What a review session is told of the pushes up to `head`: Claude's read of them, or why there is none. Null when
   * another push came meanwhile, maybe before a sync said so: the next read is of both.
   */
  async news(
    pull: Numbered,
    head: string,
    { range, by, at }: { range: PushRange; by: string | null; at: string | null },
    readPush: () => Promise<ReadPush>,
  ): Promise<BranchNews | null> {
    const iteration = range.to;
    try {
      const { read, threads } = await readPush();
      const answered = read.threads.filter((t) => t.answered === "yes").length;
      const push = { iteration, answered, threads: read.threads.length, by, at };
      return { head, text: pushContext(pull, iteration, read, threads), push };
    } catch (err) {
      if (err instanceof BranchMoved) return null;
      const why = this.deps.log.error(`Claude's read of push ${iteration} to pull request ${pull.id}`, err);
      const text = unreadPushContext(pull, iteration, why);
      return { head, text, push: { iteration, answered: null, threads: 0, by, at } };
    }
  }
}
