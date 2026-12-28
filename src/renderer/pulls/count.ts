import type { Inbox } from "@moonvane/azure-devops/protocol";
import { numberOf } from "@moonvane/pulls/protocol";
import { byNext, type NextGroup } from "./next.js";

const inGroup = (inbox: Extract<Inbox, { state: "synced" }>, group: NextGroup) =>
  byNext(inbox.pulls, Date.now()).filter((e) => e.group === group).length;

/** What the sidebar counts: the pull requests to review, and your own that need you or are ready to merge. */
export function pullsCount(inbox: Inbox): number {
  if (inbox.state !== "synced") return 0;
  return inGroup(inbox, "review") + inGroup(inbox, "stuck") + inGroup(inbox, "ready");
}

/** The status bar's words on the inbox (plan PL1): "5 to review, 3 of yours need you". */
export function pullsStatus(inbox: Inbox): string | null {
  if (inbox.state !== "synced") return null;
  const stuck = inGroup(inbox, "stuck");
  const yours = stuck === 0 ? "" : `, ${stuck} of yours ${stuck === 1 ? "needs" : "need"} you`;
  return `${inGroup(inbox, "review")} to review${yours}`;
}

/** The teammate's pull request open in the review, as the window's breadcrumb and status bar name it. */
export type Reviewing = {
  /** As `keyOf` names it: two repositories can have the same number. */
  key: string;
  id: number;
  /** Set when it is on GitHub. */
  host?: "github" | undefined;
  title: string;
  /** What Finish review sends, as its button counts it: your comments, replies and the threads you settled. */
  drafts: number;
  /** The comments and replies alone. */
  comments: number;
  /** How many files are viewed, of how many; null until they are read, and while only two pushes are compared. */
  files: { viewed: number; all: number } | null;
  /** Where the last motion landed, such as "change 3 of 9" (plan RX13), or "lines 21–23 picked"; null before any. */
  landed: string | null;
  /** Where you are in zen mode, such as "change 2 of 6 · ~15 min left", which the title bar says; null out of it. */
  zen: string | null;
};

/**
 * The window's words on Pull requests: the status bar's and the breadcrumb's. With a review open (board V-PR),
 * "Reviewing !1482 · 3 comments drafted" and "!1482 Title"; else the inbox's, and the view's own name. `zen` is where
 * the open review is in zen mode, false out of it, null with none open.
 */
export function pullsWords(
  open: Reviewing | null,
  inbox: Inbox,
): { status: string | null; crumb: string | null; host?: string; zen: string | false | null } {
  if (open === null) return { status: pullsStatus(inbox), crumb: null, zen: null };
  const drafted = open.comments === 1 ? "1 comment drafted" : `${open.comments} comments drafted`;
  const landed = open.landed === null ? "" : ` · ${open.landed}`;
  return {
    status: `Reviewing ${numberOf(open)} · ${drafted}${landed}`,
    crumb: `${numberOf(open)} ${open.title}`,
    ...(open.host && { host: "GitHub" }),
    zen: open.zen ?? false,
  };
}
