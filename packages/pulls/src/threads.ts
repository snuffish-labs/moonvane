// The comment threads on a pull request, wherever it lives. Browser-safe: the window imports the types.

/**
 * A thread's state, in Azure DevOps's words; GitHub's are open (`active`) or resolved (`fixed`),
 * and `comment` is what someone said on the whole pull request that nobody can resolve: any there, and one without a
 * state on Azure DevOps.
 */
export type ThreadStatus = "active" | "pending" | "fixed" | "wontFix" | "closed" | "byDesign" | "comment" | "unknown";

/**
 * `author` is a name to show; two people can share one, so who wrote it is `authorId`, the id a pull request's author
 * and reviewers have too. None when the host names nobody. `avatar` names the author's picture, as a pull request's
 * author's does.
 */
export type ThreadComment = {
  id: number;
  author: string;
  authorId?: string;
  avatar?: string;
  /** A program wrote it. */
  bot?: true;
  text: string;
  published: string;
};

/** One thread: on a file's line (the new side unless it is on removed lines), on a file, or on the whole PR. */
export type PullThread = {
  id: number;
  status: ThreadStatus;
  /** The file's path from the repository's root, without the leading slash; null for the whole pull request. */
  path: string | null;
  /** The line the thread ends on, or null for a thread on the whole file. */
  line: number | null;
  removed: boolean;
  /** The first line of a thread on several lines of the new side (RX17: a suggested change replaces them all). */
  from?: number;
  comments: ThreadComment[];
  /** The push the thread was written on (plan M3 PC1), or null when the host doesn't say. */
  iteration: number | null;
};
