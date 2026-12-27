// What the window may import of GitHub (plan GH2): the account, the repositories you can track, and how reading goes.

import type { InboxPull } from "@moonvane/pulls/protocol";

/** Who the GitHub CLI is signed in as. `id` stays the same when they rename themselves. */
export type GitHubAccount = { id: number; login: string; name: string };

/** A repository you can reach. `id` stays the same when it is renamed or moved; `pushed` is an ISO time. */
export type Repository = { id: string; name: string; pushed: string };

/** `hidden`: some organizations ask for their own sign-in first, so theirs aren't in the list. */
export type Repositories = { repositories: Repository[]; hidden: boolean };

/** An issue: its number is its own only within its repository. */
export type IssueKey = { host: "github"; organization: string; repository: string; id: number };

/** One open issue of yours (plan GH8). */
export type IssueRow = IssueKey & {
  repositoryId: string;
  /** Its type by the organization's own name; Issue where it has none. */
  type: string;
  title: string;
  /** Its status on GitHub; Open where it has none. */
  state: string;
  /** What that asks of you, as an Azure DevOps state's category does. */
  category: "proposed" | "inProgress" | "resolved";
  milestone: string | null;
  /** ISO time of its last change, which a comment is too. */
  changed: string;
  /** The issue's page on GitHub. */
  url: string;
};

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
        /** Your open issues in those repositories, the ones changed last first. */
        issues: IssueRow[];
        /** What GitHub left out, and why. */
        missing: string[];
      } | null;
      /** Why the read after that failed, or null. */
      error: string | null;
    };
