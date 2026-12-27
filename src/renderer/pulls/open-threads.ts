import type { PullThread } from "@moonvane/azure-devops/protocol";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
export const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

/** Those that were waited on and are over: a remark on the whole pull request on GitHub never waits, nor gets settled. */
export const isSettled = (t: PullThread) => !isOpen(t) && t.status !== "comment";

/** Its state in a list, where the kinds of settled say nothing more. */
export const stateOf = (t: PullThread) => (isOpen(t) ? "active" : t.status === "comment" ? "comment" : "resolved");
