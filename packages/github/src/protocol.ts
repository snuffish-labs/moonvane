// What the window may import of GitHub (plan GH2): the account, the repositories you can track, and how reading goes.

import type { InboxPull } from "@moonvane/pulls/protocol";

export type { GitHubMergeAsk, GitHubMergeState } from "./merge.js";
export type { Verdict } from "./post.js";

/** Who the GitHub CLI is signed in as. `id` stays the same when they rename themselves. */
export type GitHubAccount = { id: number; login: string; name: string };

/** A repository you can reach. `id` stays the same when it is renamed or moved; `pushed` is an ISO time. */
export type Repository = { id: string; name: string; pushed: string };

/** `hidden`: some organizations ask for their own sign-in first, so theirs aren't in the list. */
export type Repositories = { repositories: Repository[]; hidden: boolean };

/** What MoonVane knows of GitHub now. */
export type GitHubState =
  /** You haven't said that MoonVane may use the CLI's sign-in. */
  | { state: "off" }
  | {
      state: "on";
      /** The last read that worked, or null before the first. */
      read: {
        account: GitHubAccount;
        /** ISO. */
        at: string;
        /** How many open pull requests are yours in each tracked repository, by its id. One you ticked since isn't there. */
        pulls: Record<string, number>;
        /** Those pull requests. */
        open: InboxPull[];
        /** What GitHub left out, and why. */
        missing: string[];
      } | null;
      /** Why the read after that failed, or null. */
      error: string | null;
    };
