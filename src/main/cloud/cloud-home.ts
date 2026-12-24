// What the session on this computer is told when a cloud session's branch is brought home (decision 1546): the task,
// what was pushed and Claude's last word, all from what MoonVane read from GitHub. No Electron import.

import { cloudSaid } from "../../shared/cards.js";
import type { CloudSession } from "./cloud-sessions.js";
import type { CloudWork } from "./cloud-watch.js";

const pullName = ({ number, draft }: { number: number; draft: boolean }) =>
  `${draft ? "draft pull request" : "pull request"} ${number}`;

/** What the branch pushed, as the brief says it: its commits, nothing where there are none to list, or why not. */
function pushedWords(work: CloudWork | { failed: string } | null): string[] {
  if (work === null) return [];
  if ("failed" in work) return [`MoonVane couldn't list what it pushed: ${work.failed}`];
  return work.commits.length > 0
    ? [`It pushed:\n\n${work.commits.map((c) => `- ${c.sha} ${c.subject}`).join("\n")}`]
    : [];
}

/**
 * The first message of the session that goes on with `session`'s branch in a worktree: `work` is what the branch holds,
 * or why that couldn't be read. It asks for no change yet.
 */
export function homeBrief(session: CloudSession, work: CloudWork | { failed: string } | null): string {
  const { branch, from, pull } = session;
  const said = cloudSaid(session);
  return [
    `This worktree is on the branch ${branch}, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.`,
    `Its task was:\n\n${session.task.trim()}`,
    ...pushedWords(work),
    ...(pull ? [`Its ${pullName(pull)}: ${pull.url}`] : []),
    ...(said ? [`${said.what === "asks" ? "It asked me" : "It said it was done"}:\n\n${said.text}`] : []),
    `Read what the branch changed${from ? ` since ${from}` : ""}, and tell me in a few lines where the work stands. Change nothing yet.`,
  ].join("\n\n");
}
