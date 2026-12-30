// The GitHub sync process as main runs it (plan GH2, decision 0007): forked while MoonVane uses the CLI's sign-in, asked
// every few minutes, and started again if it dies. No Electron import: main passes `utilityProcess.fork` in, and tests a
// fake process.

import { isObject } from "@moonvane/core/json-file";
import type { GroupedPull } from "@moonvane/pulls";
import { RateLimited } from "./api/ask.js";
import type { GitHubAccount, IssueRow } from "./protocol.js";
import type { BuildsRead } from "./waits/builds.js";
import type { DiscussionsRead } from "./waits/discussions.js";

/**
 * `tracked`: the repositories you ticked, their names by id. `opened`: the pull requests MoonVane opened a moment ago, by
 * their ids in GraphQL.
 */
export type SyncRequest = { token: string; tracked: Record<string, string>; opened: string[] };
/** `tracked`: the ids of those it read, since you may have ticked more meanwhile, and lost some. */
type Read = {
  account: GitHubAccount;
  tracked: string[];
  pulls: GroupedPull[];
  /** Null when they couldn't be read: `missingIssues` says why. */
  issues: IssueRow[] | null;
  missing: string[];
  missingIssues: string[];
  /** What waits for you, or why that couldn't be read. */
  discussions: DiscussionsRead | { error: string };
  builds: BuildsRead | { error: string };
};
export type SyncReply =
  | { type: "ready" }
  | ({ type: "read" } & Read)
  /** `until`: when GitHub may be asked again, in milliseconds, if it said to wait. */
  | { type: "failed"; error: string; until: number | null };

/** The part of Electron's `UtilityProcess` this uses. */
export type SyncChild = {
  postMessage(msg: SyncRequest): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

/** How often GitHub is read, and how long a dead process waits before it starts again. */
export const SYNC_EVERY = 5 * 60_000;
const RESTART_AFTER = 10_000;

/** A reply from the sync process, checked where it enters main. Only shapes are checked: the process is ours. */
function replyOf(data: unknown): SyncReply {
  if (isObject(data)) {
    if (data.type === "ready") return { type: "ready" };
    if (
      data.type === "read" &&
      isObject(data.account) &&
      Array.isArray(data.tracked) &&
      Array.isArray(data.pulls) &&
      (data.issues === null || Array.isArray(data.issues)) &&
      Array.isArray(data.missing) &&
      Array.isArray(data.missingIssues) &&
      isObject(data.discussions) &&
      isObject(data.builds)
    )
      return data as SyncReply;
    if (data.type === "failed" && typeof data.error === "string") return data as SyncReply;
  }
  throw new Error(`The GitHub sync sent ${JSON.stringify(data)}`);
}

export class GitHubSync {
  private child: SyncChild | null = null;
  private asking = false;
  /** Asked for while an answer was on its way, which may lack what you just ticked. */
  private again = false;
  private heldUntil = 0;
  /** The next read, or the next start of a process that died. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly fork: () => SyncChild,
    private readonly ask: () => Promise<SyncRequest>,
    private readonly events: { read(read: Read): void; failed(error: string): void },
  ) {}

  /** Starts to read, perhaps as someone else, whom the wait GitHub asked for doesn't concern. */
  start(): void {
    this.heldUntil = 0;
    this.open();
  }

  private open(): void {
    this.stop();
    let child: SyncChild;
    try {
      child = this.fork();
    } catch (err) {
      this.events.failed(err instanceof Error ? err.message : String(err));
      return;
    }
    this.child = child;
    child.on("message", (data) => {
      // A process that was stopped may still answer; what it read belongs to no one now.
      if (this.child !== child) return;
      try {
        this.tell(replyOf(data));
      } catch (err) {
        // Ours, so this is a bug: said, and the process starts again from its exit.
        this.events.failed(err instanceof Error ? err.message : String(err));
        child.kill();
      }
    });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.stop();
      this.timer = setTimeout(() => this.open(), RESTART_AFTER);
      this.events.failed(`The GitHub sync stopped (exit code ${code}); it starts again in a few seconds.`);
    });
  }

  /** What `question` brings, unless GitHub said to wait; when it says so now, the reads wait too. */
  async unlessHeld<T>(question: () => Promise<T>): Promise<T> {
    if (this.heldUntil > Date.now()) throw new RateLimited(this.heldUntil);
    try {
      return await question();
    } catch (err) {
      if (err instanceof RateLimited) this.hold(err.until);
      throw err;
    }
  }

  /** GitHub said to wait until then, in milliseconds. */
  hold(until: number): void {
    this.heldUntil = until;
  }

  /** Reads now, once more after the answer on its way, or as soon as GitHub takes questions again. */
  async sync(): Promise<void> {
    const { child } = this;
    // It died, or could not start.
    if (!child) {
      this.open();
      return;
    }
    if (this.asking) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    const held = this.heldUntil - Date.now();
    if (held > 0) {
      this.later(held);
      return;
    }
    this.asking = true;
    try {
      const request = await this.ask();
      if (this.child === child) child.postMessage(request);
    } catch (err) {
      if (this.child !== child) return;
      this.tell({ type: "failed", error: err instanceof Error ? err.message : String(err), until: null });
    }
  }

  /** Stops the process for good, as when MoonVane is told to stop using GitHub, or at quit. */
  stop(): void {
    const { child } = this;
    this.child = null;
    this.asking = false;
    this.again = false;
    clearTimeout(this.timer);
    child?.kill();
  }

  private tell(reply: SyncReply): void {
    if (reply.type === "ready") {
      void this.sync();
      return;
    }
    this.asking = false;
    if (reply.type === "read") this.events.read(reply);
    else {
      this.heldUntil = reply.until ?? 0;
      this.events.failed(reply.error);
    }
    if (this.again) {
      this.again = false;
      void this.sync();
    } else this.later(Math.max(SYNC_EVERY, this.heldUntil - Date.now()));
  }

  private later(ms: number): void {
    this.timer = setTimeout(() => void this.sync(), ms);
  }
}
