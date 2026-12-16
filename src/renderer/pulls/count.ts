import type { Inbox } from "../../ipc.js";

/** What the sidebar counts: the pull requests that want something from you. */
export function pullsCount(inbox: Inbox): number {
  if (inbox.state !== "synced") return 0;
  return inbox.pulls.filter((p) => p.group === "waiting" || p.group === "updated").length;
}
