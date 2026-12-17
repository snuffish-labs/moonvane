import type { PullThread } from "../../devops-threads.js";
import type { InboxPull } from "../../ipc.js";

const quote = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

/** Where a thread is, in words: its file and line, its file, or the whole pull request. */
const whereOf = (t: PullThread) =>
  t.path === null ? "the whole pull request" : t.line ? `${t.path}, line ${t.line}` : t.path;

/**
 * The first message of a fix session (plan M6, YP3): the pull request, the thread with every comment in it, and what
 * Claude may do; for Fix it (YP6), just the one-line change. It commits and stops there; pushing and replying stay with
 * you (decision 0023).
 */
export function fixMessage(
  pull: Pick<InboxPull, "id" | "title" | "source" | "target">,
  thread: PullThread,
  oneLine = false,
): string {
  const [first, ...rest] = thread.comments;
  const said = [
    first ? `${first.author} on ${whereOf(thread)}:\n${quote(first.text)}` : `A thread on ${whereOf(thread)}.`,
    ...rest.map((c) => `${c.author} replied:\n${quote(c.text)}`),
  ];
  return [
    `Fix a reviewer's comment on my pull request !${pull.id} "${pull.title}" (${pull.source} → ${pull.target}).`,
    ...said,
    oneLine
      ? "It is a one-line change: make just that change, nothing around it, and commit it with a message that says " +
        "what it fixes. Don't push and don't reply in Azure DevOps."
      : "Make the change on this branch and commit it with a message that says what it fixes. Don't push and don't " +
        "reply in Azure DevOps: I look at the commit, push it from Klådler and write the reply myself.",
  ].join("\n\n");
}
