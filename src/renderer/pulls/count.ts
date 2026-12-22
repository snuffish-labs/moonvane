import type { Inbox } from "@moonvane/azure-devops/protocol";

/** What the sidebar counts: the pull requests that want something from you. */
export function pullsCount(inbox: Inbox): number {
  if (inbox.state !== "synced") return 0;
  return inbox.pulls.filter((p) => p.group === "waiting" || p.group === "updated").length;
}

/** The status bar's words on the inbox (board V-PRs): "4 assigned to you · 1 updated since your review". */
export function pullsStatus(inbox: Inbox): string | null {
  if (inbox.state !== "synced") return null;
  const assigned = inbox.pulls.filter((p) => p.group !== "yours").length;
  const updated = inbox.pulls.filter((p) => p.group === "updated").length;
  return [`${assigned} assigned to you`, updated > 0 ? `${updated} updated since your review` : null]
    .filter(Boolean)
    .join(" · ");
}

/** The teammate's pull request open in the review, as the window's breadcrumb and status bar name it. */
export type Reviewing = {
  id: number;
  title: string;
  drafts: number;
  /** How many files are viewed, of how many; null until they are read, and while only two pushes are compared. */
  files: { viewed: number; all: number } | null;
  /** Where the last motion landed, such as "change 3 of 9" (plan RX13), or "lines 21–23 picked"; null before any. */
  landed: string | null;
  /** Zen mode (plan RX19): the window's sidebar hides too. */
  zen: boolean;
};

/** Space z's event: the open review goes into zen mode or out of it. */
export const TOGGLE_ZEN = "kd-toggle-zen";

/**
 * The window's words on Pull requests: the status bar's and the breadcrumb's. With a review open (board V-PR),
 * "Reviewing !1482 · 3 comments drafted" and "!1482 Title"; else the inbox's, and the view's own name. `zen` is the
 * open review's zen mode, null with none open.
 */
export function pullsWords(
  open: Reviewing | null,
  inbox: Inbox,
): { status: string | null; crumb: string | null; zen: boolean | null } {
  if (open === null) return { status: pullsStatus(inbox), crumb: null, zen: null };
  const drafted = open.drafts === 1 ? "1 comment drafted" : `${open.drafts} comments drafted`;
  const landed = open.landed === null ? "" : ` · ${open.landed}`;
  return {
    status: `Reviewing !${open.id} · ${drafted}${landed}`,
    crumb: `!${open.id} ${open.title}`,
    zen: open.zen,
  };
}
