// What the window may import of GitHub (plan GH2): the account, the repositories you can track, and how reading goes.

import type { Discussion, ExplainedBuild, InboxPull } from "@moonvane/pulls/protocol";

export type { GitHubMergeAsk, GitHubMergeState } from "./pulls/merge.js";
export type { Verdict } from "./pulls/post.js";

/** Who the GitHub CLI is signed in as. `id` stays the same when they rename themselves. */
export type GitHubAccount = { id: number; login: string; name: string };

/** A repository you can reach. `id` stays the same when it is renamed or moved; `pushed` is an ISO time. */
export type Repository = { id: string; name: string; pushed: string };

/** `hidden`: some organizations ask for their own sign-in first, so theirs aren't in the list. */
export type Repositories = { repositories: Repository[]; hidden: boolean };

/**
 * An issue, in the parts of a work item's key, so that both stand in one list (decision 2110). `organization` is its
 * repository by its full name, `owner/name`: a number is an issue's own only there. No organization in Azure DevOps has
 * a slash in its name, which tells the two apart.
 */
export type IssueKey = { organization: string; id: number };

export const isIssue = ({ organization }: Pick<IssueKey, "organization">) => organization.includes("/");

/** One open issue of yours (plan GH8), in the parts of a work item's row. */
export type IssueRow = IssueKey & {
  repositoryId: string;
  /** The repository's own name. */
  project: string;
  /** Its type by the organization's own name; Issue where it has none. */
  type: string;
  title: string;
  /** Its status on GitHub; Open where it has none. */
  state: string;
  /** What that asks of you, as an Azure DevOps state's category does. */
  category: "proposed" | "inProgress" | "resolved";
  /** Its milestone as a sprint's path, `atlas\\v2.4`; the repository's name alone when it is in none. */
  sprint: string;
  /** ISO time of its last change, which a comment is too. */
  changed: string;
  /** The issue's page on GitHub. */
  url: string;
};

export type IssuePerson = { id: string; name: string; you?: true };
export type IssueText = { format: "markdown"; text: string };

/** An issue beside another: its parent, or one under it, which can be in another repository. */
export type NearIssue = IssueKey & {
  type: string;
  title: string;
  state: string;
  category: IssueRow["category"] | "finished";
  /** You when you are among those who have it, else the first of them. */
  assigned: IssuePerson | null;
};

/** A status an issue can go to, or has now. `asks`: what GitHub wants to know with it, as a rule of a team's process does. */
export type IssueStatus = {
  name: string;
  category: NearIssue["category"];
  /** It closes the issue as not planned. */
  removes?: true;
  asks?: { field: string; name: string; values: string[] }[];
};

/** An issue with all its page shows, in the parts of a work item's. What GitHub's issues don't have is null. */
export type IssueDetails = NearIssue & {
  project: string;
  /** When it last changed, in milliseconds. */
  rev: number;
  sprint: string;
  createdBy: IssuePerson;
  description: IssueText | null;
  criteria: null;
  steps: null;
  severity: null;
  foundIn: null;
  remaining: null;
  related: { parent: (NearIssue & { criteria: null }) | null; children: NearIssue[] };
  comments: { id: number; author: IssuePerson; text: IssueText; created: string; edited: boolean }[];
  branches: string[];
  pulls: {
    id: number;
    repositoryId: string;
    repository: string;
    /** The repository's owner. */
    project: string;
    title: string;
    /** `active` while it is open, as in Azure DevOps. */
    status: "active" | "merged" | "closed";
    head: string;
    approvals: number;
    reviewers: number;
    url: string;
  }[];
  morePulls: number;
  attachments: [];
  failed: null;
  /** The status it has and those you can give it, in the repository's order (plan GH11). */
  goes: IssueStatus[];
  /** Everyone who has it, you first. */
  people: IssuePerson[];
  /** Which of these you may change: who has it, and its milestone, as a change names them. */
  gives: ("assigned" | "sprint")[];
  /** You may comment on it, and not change it; `text`: only its title and text are closed to you. */
  readOnly?: "changes" | "text";
  url: string;
};

/** An issue as last read, and when, ISO. */
export type KnownIssue = { at: string; item: IssueDetails };

/** An issue of yours that changed since a time, open or closed (plan GH9). */
export type ChangedIssue = NearIssue & {
  project: string;
  sprint: string;
  changed: string;
  url: string;
  /** When it was closed, and who did, for one that is. */
  stateChanged?: string;
  stateBy?: "you" | "other";
};

/** What a stand-up goes by on GitHub. `gaps`: a sentence for each thing that is missing, with why. */
export type GitHubStandUp = { changed: ChangedIssue[]; open: IssueRow[]; pulls: InboxPull[]; gaps: string[] };

/** What to look for: issues with all of `words` in their title, or any, the open ones and with `done` the rest too. */
export type IssueSearch = { words: string; order: "created" | "changed"; done: boolean };

/** An issue of a tracked repository, yours or not, in the parts of a work item a search found. */
export type FoundIssue = NearIssue & {
  project: string;
  sprint: string;
  /** ISO times. */
  created: string;
  changed: string;
  parent: { id: number; title: string } | null;
  url: string;
};

/** A page of what a search found. */
export type FoundIssues = {
  total: number;
  /** How many are more than a year old; null for a search by words. */
  old: number | null;
  items: FoundIssue[];
  /** Where the next page starts, or null after the last. */
  next: string | null;
  missing: string[];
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
        /** The same for the issues. */
        missingIssues: string[];
        /** The issues and pull requests that mention you, and the discussions on your issues (plan GH10). */
        discussions: Discussion[];
        missingDiscussions: string[];
        /** The failed runs and checks on your branches, the last to fail first. */
        builds: ExplainedBuild[];
        missingBuilds: string[];
      } | null;
      /** Before the first, your issues as the last launch left them. */
      kept?: { at: string; issues: IssueRow[] };
      /** Why the read after that failed, or null. */
      error: string | null;
    };

/** A change to an issue (plan GH11), in the parts of a work item's. A text is Markdown. */
export type IssueChange = {
  what: string;
  from: string;
  to: string;
  comment: { text: string } | null;
  filled: { field: string; value: string }[];
};

/** Tries of a comment that got no answer: each text of it that was sent, and as whom, and the newest comment before. */
export type CommentTries = { tries: { html: string; you: string }[]; after: number };

/** A try of a change that may have arrived, with or without its comment. `after`: the newest comment before it. */
export type ChangeTry = { change: IssueChange; after: number };

/** An issue Claude suggests under another, with its text in Markdown. */
export type SuggestedIssue = { title: string; text: string };

/** One to make under an issue, as the sheet shows it. `who` gets it, by their login; nobody when null. */
export type NewSubIssue = SuggestedIssue & { who: string | null };

/** `made` are the numbers of the first of those asked for; the ones after them don't exist, but for an `unsure` one. */
export type SubIssuesMade = { made: number[] } & (
  | { state: "sent" }
  | Extract<IssueSent, { state: "refused" }>
  | { state: "unsure"; error: string }
);

/** What came of something sent to GitHub. `rev`: the issue's revision with it, and `number`: a new one's, when GitHub said. */
export type IssueSent =
  | { state: "sent"; rev?: number; number?: number }
  /** `mayNot`: you may not do that to this issue. */
  | { state: "refused"; error: string; mayNot: "item" | null };

/** What a comment links by `#` and a number, in the parts of a work item it can link. */
export type LinkableOnGitHub = { sign: "#"; id: number; title: string; type: string; project: string };
