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

/** Whether your own pull request has comments to work through, as far as MoonVane has read. */
export const hasToWorkThrough = (pull: InboxPull) => pull.group === "yours" && pull.toWorkThrough !== 0;

/** Whether its author has pushed since your review, so ↵ shows only that. */
export const hasNews = (pull: InboxPull) => pull.group === "updated";

/** How ↵ opens a pull request: your own on its author's page, a teammate's in a review. */
export const asEnter = (pull: InboxPull): OpenAt => ({
  asReviewer: pull.group !== "yours",
  thread: null,
  ...(hasNews(pull) && { part: "new" }),
});
