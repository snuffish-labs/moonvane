import type { ExplainedBuild, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import { hostOf, numberOf, onGitHub } from "./host.js";
import { asksYou } from "./open-threads.js";

type Told = Pick<InboxPull, "repositoryId" | "id" | "title" | "source" | "target">;
type Yours = Told & Pick<InboxPull, "author">;

const quote = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

/** Where a thread is, in words: its file and line, its file, or the whole pull request. */
const whereOf = (t: Pick<PullThread, "path" | "line">) =>
  t.path === null ? "the whole pull request" : t.line ? `${t.path}, line ${t.line}` : t.path;

/** Where nothing is to be written: "in Azure DevOps", "on GitHub". */
export const inHost = (pull: Pick<InboxPull, "repositoryId">) =>
  onGitHub(pull) ? `on ${hostOf(pull)}` : `in ${hostOf(pull)}`;

/** Every comment of a thread, quoted, with who wrote it and where it stands. */
export function saidIn({ comments: [first, ...rest], ...thread }: PullThread): string[] {
  return [
    first ? `${first.author} on ${whereOf(thread)}:\n${quote(first.text)}` : `A thread on ${whereOf(thread)}.`,
    ...rest.map((c) => `${c.author} replied:\n${quote(c.text)}`),
  ];
}

/**
 * The first message of a fix session (plan M6, YP3): the pull request, the thread with every comment in it, and what
 * Claude may do; for Fix it (YP6), just the one-line change. It commits and stops there; pushing and replying stay with
 * you (decision 0023).
 */
export function fixMessage(pull: Yours, thread: PullThread, oneLine = false): string {
  const there = inHost(pull);
  return [
    `Fix ${asksYou(pull, thread) ? "a reviewer's comment" : "what my own comment says"} on my pull request ${numberOf(pull)} "${pull.title}" (${pull.source} → ${pull.target}).`,
    ...saidIn(thread),
    oneLine
      ? "It is a one-line change: make just that change, nothing around it, and commit it with a message that says " +
        `what it fixes. Don't push and don't reply ${there}.`
      : "Make the change on this branch and commit it with a message that says what it fixes. Don't push and don't " +
        `reply ${there}: I look at the commit, push it from MoonVane and write the reply myself.`,
  ].join("\n\n");
}

/** What the session is asked about a failed build of the pull request, over the build's log and its cause. */
export const buildFixWords = (pull: Told, { pipeline, cause }: Pick<ExplainedBuild, "pipeline" | "cause">): string =>
  `The build ${pipeline} failed on my pull request ${numberOf(pull)} "${pull.title}" (${pull.source} → ${pull.target}). ` +
  `Fix the cause${cause?.state === "read" ? " Claude found" : ""} on this branch, run what failed again, and commit the ` +
  `fix with a message that says what it fixes. Don't push and don't write ${inHost(pull)}: I look at the commit and push ` +
  "it from MoonVane myself.";
