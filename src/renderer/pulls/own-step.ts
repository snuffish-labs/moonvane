// What Claude does about what is in the way of your own pull request (plan PL7), and what it is told.
// It works in the pull request's own session, on its branch; pushing and answering stay with you (decision 0023).

import type { InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import { shellWord } from "../cli-command.js";
import { inHost, saidIn } from "./fix-message.js";
import { numberOf } from "./host.js";
import type { NextPull } from "./next.js";
import { isOpen } from "./open-threads.js";

export type OwnStep = "solve" | "cause" | "answers";

/** Each step's button, and what is said under it once its row is open. */
export const STEPS: Record<OwnStep, { label: string; note: string }> = {
  solve: { label: "Solve with Claude", note: "Claude works on your branch. Nothing is pushed until you say so." },
  cause: { label: "Find the cause", note: "Claude looks for it on your branch. Nothing is pushed until you say so." },
  answers: { label: "Draft answers", note: "Claude drafts. Nothing is sent until you send it." },
};

/** What Claude can do about what is in the way of one of yours; null when nothing is, or only a person can. */
export function stepOf({ pull, group, reason }: NextPull): OwnStep | null {
  if (pull.group !== "yours" || group === "ready") return null;
  switch (reason?.why) {
    case "conflict":
      return "solve";
    case "build":
      return "cause";
    case "comments":
      return "answers";
    default:
      return null;
  }
}

type Told = Pick<InboxPull, "repositoryId" | "id" | "title" | "source" | "target" | "url" | "checks" | "author">;

const staysOf = (pull: Told) => `Don't push and don't write ${inHost(pull)}: I do both myself from MoonVane.`;

/**
 * `ref`: where the clone has the target branch, just fetched. The worktree has no remote to fetch it from. The merge's
 * message is given, since everyone in the repository reads it and git's own would name that ref.
 */
const solveMessage = (pull: Told, ref: string) => {
  const message = shellWord(`Merge branch '${pull.target}' into ${pull.source}`);
  return [
    `My pull request ${numberOf(pull)} "${pull.title}" (${pull.source} → ${pull.target}) conflicts with ${pull.target}. Solve it on this branch.`,
    `${pull.target} was just fetched to \`${ref}\`. Merge it into this branch with \`git merge -m ${message} ${ref}\`; there is no remote to fetch from, and don't rebase. ` +
      "Keep what both sides meant. Where they want different things and the code doesn't say which is right, ask me.",
    `Run the tests that cover what clashed, then commit the merge with \`git commit --no-edit --cleanup=strip\`, which keeps that message, and say what you did with each conflict. ${staysOf(pull)}`,
  ].join("\n\n");
};

function causeMessage(pull: Told): string {
  const failed =
    "error" in pull.checks ? [] : pull.checks.list.filter((c) => c.about === "build" && c.state === "failed");
  const names = failed.map((c) => `"${c.name}"`).join(" and ");
  return [
    `The build ${names ? `${names} ` : ""}failed on my pull request ${numberOf(pull)} "${pull.title}" (${pull.source} → ${pull.target}). Find the cause.`,
    `You don't have its log; I can read it at ${pull.url}. Find what the build runs in this repository, run the same here, and look at what this branch changed.`,
    `Say what fails and why, and how you would fix it, before you change anything. If it doesn't fail here, say so and ask me for the part of the log you need. ${staysOf(pull)}`,
  ].join("\n\n");
}

/** The threads a reviewer started that still wait for you, as the list counts them. */
const toAnswer = (pull: Told, threads: PullThread[]) =>
  threads.filter((t) => isOpen(t) && t.comments[0]?.authorId !== pull.author.id);

function answersMessage(pull: Told, threads: PullThread[]): string {
  const open = toAnswer(pull, threads);
  // Someone settled them since the list was read.
  if (open.length === 0) throw new Error("no comment on it waits for an answer any more");
  return [
    `Draft my answers to the comments on my pull request ${numberOf(pull)} "${pull.title}" (${pull.source} → ${pull.target}).`,
    ...open.flatMap((t, i) => [`${i + 1}.`, ...saidIn(t)]),
    "For each, read the code it is about and write a short answer I can send as it is, in the language of the comment. " +
      "Where the comment asks for a change, say so and what you would change, but don't change it yet.",
    staysOf(pull),
  ].join("\n\n");
}

/** What Claude is told, with what it can't get by itself: its session holds no sign-in to the host. */
export async function stepMessage(
  pull: InboxPull,
  step: OwnStep,
  read: { target: (pull: InboxPull) => Promise<string>; threads: (pull: InboxPull) => Promise<PullThread[]> },
): Promise<string> {
  switch (step) {
    case "solve":
      return solveMessage(pull, await read.target(pull));
    case "cause":
      return causeMessage(pull);
    case "answers":
      return answersMessage(pull, await read.threads(pull));
  }
}
