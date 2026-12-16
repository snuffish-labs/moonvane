// What main and the Azure DevOps sync process say to each other (plan M3, R2). Plain data only: main imports these
// types, never this package's code, since the packaged main ships without node_modules.

/** Main asks for one sync: who you are, how to sign in, and where to look. */
export type SyncRequest = {
  type: "sync";
  /** The Authorization header; main makes a fresh one each time, since the Azure CLI's lasts about an hour. */
  auth: string;
  organizations: string[];
};

/** A reviewer's vote, as Azure DevOps counts it. */
export type Vote = 10 | 5 | 0 | -5 | -10;

export type Reviewer = { id: string; name: string; vote: Vote; required: boolean };

/** One branch policy that applies to a pull request, by the name Azure DevOps gives it, and where it stands. */
export type Policy = { name: string; state: "passed" | "failed" | "running"; blocking: boolean };

/**
 * A pull request's build and branch policies: the build policies' outcome together (none when the branch has no build
 * policy), how many blocking policies pass of those that apply, and each of them. An error when Azure DevOps wouldn't
 * say.
 */
export type Checks =
  | {
      build: "passed" | "failed" | "running" | "none";
      policies: { passed: number; required: number };
      list: Policy[];
    }
  | { error: string };

/** A pull request's size: its latest iteration's changed files and lines, or why Azure DevOps wouldn't say. */
export type PullStats = { files: number; added: number; removed: number } | { error: string };

/** One open pull request where you review or are the author. */
export type Pull = {
  organization: string;
  project: string;
  projectId: string;
  repository: string;
  repositoryId: string;
  id: number;
  title: string;
  author: { id: string; name: string };
  /** ISO time. */
  created: string;
  draft: boolean;
  /** Branch names without `refs/heads/`. */
  source: string;
  target: string;
  /** The source branch's latest commit: when it moves, the pull request changed. Null until Azure DevOps has one. */
  head: string | null;
  reviewers: Reviewer[];
  checks: Checks;
  stats: PullStats;
  /** The PR's page in Azure DevOps. */
  url: string;
  /**
   * Your identity id in this pull request's organization, as it signs you in there: an organization backed by
   * another directory (a guest account) knows you by another id than your profile's.
   */
  me: string;
  /**
   * The reviewer that asks you: yourself if you are named, else a team or group of yours. Its vote says whether this
   * still waits on you. Null for your own pull request.
   */
  askedAs: string | null;
};

/**
 * An organization the sync couldn't fully read, with why. `partial` means its pull requests still came, with
 * something missing (such as PRs that ask only a team of yours); otherwise none of its pull requests came.
 */
export type SyncFailure = { organization: string; error: string; partial: boolean };

/** The sync process's answers: `ready` once it listens, then one `synced` per request. */
export type SyncReply =
  | { type: "ready" }
  | {
      type: "synced";
      pulls: Pull[];
      /** Organizations that failed, with why; the others' pulls still come. */
      failures: SyncFailure[];
      /** What each organization's sync found on the way, for main's log: who you are there, what was read. */
      trace: string[];
    };
