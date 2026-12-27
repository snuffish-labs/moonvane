import type { PullThread } from "@moonvane/azure-devops/protocol";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
export const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

/** A comment on the whole pull request on GitHub, which never waits, nor gets settled. */
export const isTalk = (t: PullThread) => t.status === "comment";

/** Those that were waited on and are over. */
export const isSettled = (t: PullThread) => !isOpen(t) && !isTalk(t);

/** Its state in a list, where the kinds of settled say nothing more. */
export const stateOf = (t: PullThread) => (isOpen(t) ? "active" : isTalk(t) ? "comment" : "resolved");
