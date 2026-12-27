// GitHub in MoonVane (plan GH2, decision 2054): whether it may use the CLI's sign-in, the sync process, and what was read
// from the repositories you track. No Electron import: main passes the fork in.

import type { GroupedPull } from "@moonvane/pulls";
import type { InboxPull } from "@moonvane/pulls/protocol";
import { whoAmI } from "./account.js";
import type { GitHubAccount, GitHubState, Repositories } from "./protocol.js";
import { readRepositories } from "./repositories.js";
import { GitHubSync, type SyncChild } from "./sync-child.js";

/** As the list has it. Claude reads none of GitHub's yet. */
const inInbox = (pull: GroupedPull): InboxPull => ({
  ...pull,
  firstRead: null,
  toWorkThrough: pull.group === "yours" && !("error" in pull.comments) ? pull.comments.open : null,
});

export class GitHub {
  private readonly sync: GitHubSync;
  private on = false;
  private read: {
    account: GitHubAccount;
    at: string;
    tracked: string[];
    pulls: GroupedPull[];
    missing: string[];
  } | null = null;
  private error: string | null = null;

  constructor(
    private readonly deps: {
      /** Whether MoonVane uses the CLI's sign-in, and the repositories you track, by id, as they are now. */
      settings: () => { gitHub: boolean; tracked: Record<string, string> };
      /** The CLI's token, asked for each time and never kept. */
      token: () => Promise<string>;
      forkSync: () => SyncChild;
      fetch: typeof fetch;
      onChange: (state: GitHubState) => void;
    },
  ) {
    this.sync = new GitHubSync(
      deps.forkSync,
      async () => ({ token: await deps.token(), tracked: deps.settings().tracked }),
      {
        read: (read) => {
          this.read = { ...read, at: new Date().toISOString() };
          this.error = null;
          this.tell();
        },
        failed: (error) => {
          this.error = error;
          this.tell();
        },
      },
    );
  }

  /** Does what Settings says now: at launch, and after each change there. */
  follow(): void {
    const { gitHub } = this.deps.settings();
    if (gitHub && this.on) void this.sync.sync();
    else if (gitHub) {
      this.on = true;
      this.sync.start();
    } else {
      this.on = false;
      this.sync.stop();
      this.read = null;
      this.error = null;
    }
    this.tell();
  }

  /** Reads again now, unless GitHub said to wait. */
  readNow(): void {
    if (this.on) void this.sync.sync();
  }

  /** Stops the sync process for good, as at quit. */
  stop(): void {
    this.sync.stop();
  }

  /** Who the CLI is signed in as, asked of GitHub; rejects with what to do when MoonVane can't use it. */
  async account(): Promise<GitHubAccount> {
    return this.sync.unlessHeld(async () => whoAmI(await this.deps.token(), this.deps.fetch));
  }

  /** The repositories you can choose to track, the last pushed to first. */
  async repositories(): Promise<Repositories> {
    return this.sync.unlessHeld(async () => readRepositories(await this.deps.token(), this.deps.fetch));
  }

  state(): GitHubState {
    if (!this.on) return { state: "off" };
    if (!this.read) return { state: "on", read: null, error: this.error };
    const { account, at, missing } = this.read;
    // What you stopped tracking is gone at once, not at the next read.
    const { tracked } = this.deps.settings();
    const pulls = Object.fromEntries(this.read.tracked.filter((id) => id in tracked).map((id) => [id, 0]));
    const open = this.read.pulls.filter((p) => p.repositoryId in tracked).map(inInbox);
    for (const { repositoryId: id } of open) pulls[id] = (pulls[id] ?? 0) + 1;
    return { state: "on", read: { account, at, pulls, open, missing }, error: this.error };
  }

  private tell(): void {
    this.deps.onChange(this.state());
  }
}
