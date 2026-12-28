import type { InboxPull, PullThread } from "@moonvane/azure-devops/protocol";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
export const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

/** What a reviewer asked of you on your own: a thread you started yourself is a note to them. */
export const asksYou = ({ author }: Pick<InboxPull, "author">, t: PullThread) => t.comments[0]?.authorId !== author.id;

/** A comment on the whole pull request that nobody can resolve, so it never waits, nor gets settled. */
export const isTalk = (t: PullThread) => t.status === "comment";

/** Those that were waited on and are over. */
export const isSettled = (t: PullThread) => !isOpen(t) && !isTalk(t);

/** Its state in a list, where the kinds of settled say nothing more. */
export const stateOf = (t: PullThread) => (isOpen(t) ? "active" : isTalk(t) ? "comment" : "resolved");
