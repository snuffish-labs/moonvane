import type { PullThread } from "@moonvane/azure-devops/protocol";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
export const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";
