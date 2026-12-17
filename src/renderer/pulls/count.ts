import type { Inbox } from "../../ipc.js";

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
