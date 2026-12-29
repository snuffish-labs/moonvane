// What Claude writes for you about an issue's discussion (#2133), as it does for a work item: a draft of your reply, and
// a long discussion in short. Only you see either, and nothing here sends. No Electron import.

import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import {
  commentsIn,
  draftOf,
  draftRequest,
  type PullKey,
  type ReplyDraft,
  type Summary,
  summaryOf,
  summaryRequest,
} from "@moonvane/pulls";
import type { InboxPull } from "@moonvane/pulls/protocol";
import type { IssueDetails, IssueKey } from "../protocol.js";

type Ask = <T>(request: ReadOnlyRequest, parse: (output: unknown) => T) => Promise<T>;

const NO_DISCUSSIONS = "Settings › Accounts has Claude read no discussions";
const at = ({ organization, id }: IssueKey) => `${organization}#${id}`;

/** What Claude wrote for one account's issues: dropped whole when that account is no longer used. */
export class IssueWords {
  private readonly asking = new Map<string, Promise<unknown>>();
  /** The last summary of each issue, and the comments it is of. */
  private readonly summaries = new Map<string, { of: string; summary: Summary }>();

  constructor(
    private readonly deps: {
      /** The issue as it was read last. */
      known: (key: IssueKey) => IssueDetails | null;
      /** Whether Settings › Accounts lets Claude read discussions, as it is now. */
      mayRead: () => boolean;
      ask: Ask;
      /** Runs `ask` in an empty folder. */
      alone: <T>(ask: (cwd: string) => Promise<T>) => Promise<T>;
      /** A pull request in your list whose code Claude may read, or null. */
      pull: (key: PullKey) => InboxPull | null;
      /** Runs `ask` in a pull request's worktree. */
      inCode: <T>(pull: InboxPull, ask: (cwd: string) => Promise<T>) => Promise<T>;
    },
  ) {}

  /** From the issue and, when a pull request in your list closes it, its code. The same asked while it runs is that one. */
  draft(key: IssueKey, anyway: boolean): Promise<ReplyDraft> {
    const { ask, alone, inCode } = this.deps;
    return this.about(key, anyway ? "anyway" : "reply", (issue) => {
      const drafted = async (cwd: string, source: string | null) =>
        ask(draftRequest(cwd, issue, source, { anyway, markdown: true }), (output) =>
          draftOf(output, cwd, issue, anyway),
        );
      const pull = this.pullOf(issue);
      const byItself = () => alone((cwd) => drafted(cwd, null));
      if (!pull) return byItself();
      return inCode(pull, (cwd) => drafted(cwd, pull.source)).catch((err: unknown) => {
        // It left your list meanwhile, as when it is merged, which removes its code. The issue is still there to answer.
        if (!this.deps.pull(pull)) return byItself();
        throw err;
      });
    });
  }

  /** The discussion up to and with the comment `upTo` in short; null when Claude may read none. */
  async sumUp(key: IssueKey, upTo: number): Promise<Summary | null> {
    // It comes by itself with a long discussion, so there is nobody to tell that Settings says no.
    if (!this.deps.mayRead()) return null;
    return this.about(key, upTo, async (issue) => {
      // Later comments can overturn an earlier decision, so they are part of what the summary depends on.
      const of = JSON.stringify(commentsIn(issue));
      const kept = this.summaries.get(at(key));
      if (kept?.of === of && kept.summary.upTo === upTo) return kept.summary;
      const summary = await this.deps.alone((cwd) =>
        this.deps.ask(summaryRequest(cwd, issue, upTo), (output) => summaryOf(output, upTo)),
      );
      this.summaries.set(at(key), { of, summary });
      return summary;
    });
  }

  /** The open one linked last, whose code is the current try. Its number counts in its own repository alone. */
  private pullOf({ pulls }: IssueDetails): InboxPull | null {
    const open = pulls.filter((p) => p.status === "active").toReversed();
    for (const { project, repositoryId, id } of open) {
      const pull = this.deps.pull({ organization: project, repositoryId, id });
      if (pull) return pull;
    }
    return null;
  }

  private async about<T>(key: IssueKey, what: unknown, ask: (issue: IssueDetails) => Promise<T>): Promise<T> {
    const refuse = () => {
      if (!this.deps.mayRead()) throw new Error(NO_DISCUSSIONS);
    };
    refuse();
    const issue = this.deps.known(key);
    if (!issue) throw new Error(`#${key.id} has to be read again first`);
    const one = JSON.stringify([at(key), what, commentsIn(issue)]);
    const running = this.asking.get(one) as Promise<T> | undefined;
    const answer = running ?? ask(issue).finally(() => this.asking.delete(one));
    if (!running) this.asking.set(one, answer);
    const said = await answer;
    refuse();
    return said;
  }
}
