// What main and the Azure DevOps sync process say to each other (plan M3, R2). Plain data only: main imports these
// types, never this package's code, since the packaged main ships without node_modules.

/** Main asks for one sync: who you are, how to sign in, and where to look. */
export type SyncRequest = {
  type: "sync";
  /** The Authorization header; main makes a fresh one each time, since the Azure CLI's lasts about an hour. */
  auth: string;
  /** Your Azure DevOps identity id: the profile's id. */
  me: string;
  organizations: string[];
};

/** A reviewer's vote, as Azure DevOps counts it. */
export type Vote = 10 | 5 | 0 | -5 | -10;

export type Reviewer = { id: string; name: string; vote: Vote; required: boolean };

/** One open pull request where you review or are the author. */
export type Pull = {
  organization: string;
  project: string;
  repository: string;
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
  /** The PR's page in Azure DevOps. */
  url: string;
};

/** The sync process's answers: `ready` once it listens, then one `synced` per request. */
export type SyncReply =
  | { type: "ready" }
  | {
      type: "synced";
      pulls: Pull[];
      /** Organizations that failed, with why; the others' pulls still come. */
      failures: { organization: string; error: string }[];
    };
