import type { InboxPull, PullThread } from "@moonvane/azure-devops/protocol";

/** The threads still waiting on someone; the rest (resolved, won't fix, closed, by design) are settled. */
export const isOpen = (t: PullThread) => t.status === "active" || t.status === "pending";

/** What a reviewer asked of you on your own: a thread you started yourself is a note to them. */
export const asksYou = ({ author }: Pick<InboxPull, "author">, t: PullThread) => t.comments[0]?.authorId !== author.id;
