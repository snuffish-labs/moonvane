import type { PullThread } from "@moonvane/azure-devops/protocol";
import { isOpen, isSettled } from "./open-threads.js";

/** Where a thread is, in words: its file and line, its file, or the whole pull request. */
const whereOf = (t: PullThread) =>
  t.path === null ? "the pull request" : t.line ? `${t.path.slice(t.path.lastIndexOf("/") + 1)}:${t.line}` : t.path;

/**
 * The first draft of Ask for re-review (plan M6, YP7): where the reviewers' threads stand. A thread is listed when it is
 * resolved, or when your reply is its last word; your own notes to the reviewers are left out. You edit it before Post.
 * `me` is your id.
 */
export function reReviewDraft(me: string, threads: PullThread[]): string {
  const asked = threads.filter((t) => t.comments[0] !== undefined && t.comments[0].authorId !== me);
  const resolved = asked.filter(isSettled).map(whereOf);
  const answered = asked.filter((t) => isOpen(t) && t.comments.at(-1)?.authorId === me).map(whereOf);
  const lines = [
    ...resolved.map((w) => `- Resolved: ${w}`),
    ...answered.map((w) => `- Answered, still open for you: ${w}`),
  ];
  return lines.length === 0
    ? "Ready for another look."
    : ["Ready for another look. Where your threads stand:", ...lines].join("\n");
}
