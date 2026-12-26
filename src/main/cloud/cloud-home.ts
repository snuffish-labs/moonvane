// What the session on this computer is told when a cloud session's branch is brought home (decision 1546): the task,
// what was pushed and Claude's last word, all from what MoonVane read from GitHub. No Electron import.

import { cloudSaid } from "../../shared/cards.js";
import type { CloudSession, Home } from "./cloud-sessions.js";
import type { CloudWork } from "./cloud-watch.js";

type Work = CloudWork | { failed: string } | null;
type Commits = CloudWork["commits"];

const pullName = ({ number, draft }: { number: number; draft: boolean }) =>
  `${draft ? "draft pull request" : "pull request"} ${number}`;

/**
 * What the branch pushed, as the brief says it: its commits, nothing where there are none to list, or why not. Those
 * that weren't there when it was first brought home may as well be from this computer.
 */
function pushedWords(work: Work, home: Home | null, before: Commits | null): string[] {
  if (work === null) return [];
  if ("failed" in work) return [`MoonVane couldn't list what it pushed: ${work.failed}`];
  const list = (intro: string, commits: Commits) =>
    commits.length > 0 ? [`${intro}:\n\n${commits.map((c) => `- ${c.sha} ${c.subject}`).join("\n")}`] : [];
  if (!home) return list("It pushed", work.commits);
  if (!before) return list("The branch has these commits, from it or from here", work.commits);
  const wasThere = (c: Commits[number]) => before.some((b) => b.sha === c.sha);
  return [
    ...list("It pushed, before I first brought it home", work.commits.filter(wasThere)),
    ...list(
      "The branch got these since, from it or from here",
      work.commits.filter((c) => !wasThere(c)),
    ),
  ];
}

/**
 * The first message of the session that goes on with `session`'s branch in a worktree: `work` is what the branch holds,
 * or why that couldn't be read, and `before` its commits when it was first brought home, null when that isn't known. It
 * asks for no change yet.
 */
export function homeBrief(session: CloudSession, work: Work, before: Commits | null): string {
  const { branch, from, pull, home } = session;
  const said = cloudSaid(session);
  return [
    `This worktree is on the branch ${branch}, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.`,
    ...(home ? ["I brought it home before, so this worktree may have changes that aren't committed."] : []),
    `Its task was:\n\n${session.task.trim()}`,
    ...pushedWords(work, home, before),
    ...(pull ? [`Its ${pullName(pull)}: ${pull.url}`] : []),
    ...(said ? [`${said.what === "asks" ? "It asked me" : "It said it was done"}:\n\n${said.text}`] : []),
    `Read what the branch changed${from ? ` since ${from}` : ""}, and tell me in a few lines where the work stands. Change nothing yet. Answer in the language the task is written in.`,
  ].join("\n\n");
}
