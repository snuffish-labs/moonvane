import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { CameFrom } from "../window/came-from.js";
import type { Part } from "./asked.js";

/**
 * How a pull request opens: read as a reviewer does, or worked through as its author, on one thread or the first.
 * `part`: what of one you have reviewed; absent to leave it as it was.
 */
export type OpenAt = { asReviewer: boolean; thread: number | null; part?: Part };

/** Where you are in Pull requests: the row picked last, and the pull request open in place of the list, by key. */
export type PullsAt = {
  row: string | null;
  open: ({ key: string } & OpenAt) | null;
  /** The work item whose link you followed here; null when you came any other way. */
  from: CameFrom | null;
};
export const PULLS_START: PullsAt = { row: null, open: null, from: null };

/**
 * Whether ↵ opens your own pull request's author view: unless its threads were read and none is left to work through
 * (issue 586), when ↵ starts the review a teammate's pull request gets.
 */
export const opensAuthorView = (pull: InboxPull) => pull.group === "yours" && pull.toWorkThrough !== 0;

/** Whether its author has pushed since your review, so ↵ shows only that. */
export const hasNews = (pull: InboxPull) => pull.group === "updated";

/** How ↵ opens a pull request. */
export const asEnter = (pull: InboxPull): OpenAt => ({
  asReviewer: !opensAuthorView(pull),
  thread: null,
  ...(hasNews(pull) && { part: "new" }),
});
