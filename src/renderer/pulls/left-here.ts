// What a session on this computer has on your own pull request's branch that its reviewers can't see (decision 2915).

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { SessionPull } from "../../main/pulls/session-pull.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { samePull } from "./same-pull.js";
import type { LeftHere } from "./YourPull.js";

/**
 * Null where no session is on it. `pullOf` asks which pull request a session's branch has open. Each folder counts: the
 * branch can be in yours and in the clone where Claude works on the pull request.
 */
export async function leftHere(
  pull: InboxPull,
  sessions: readonly SessionInfo[],
  pullOf: (session: string) => Promise<SessionPull | null>,
): Promise<LeftHere | null> {
  const folders = new Map<string, LeftHere>();
  for (const { id, cwd, own, workLeft, workBranch, branch } of sessions) {
    if (workLeft === undefined || folders.has(cwd)) continue;
    // Its own session's branch can have another name here.
    const isOn =
      own && samePull(own, pull)
        ? true
        : (workBranch ?? branch?.name) === pull.source && isInRepository(pull, await pullOf(id));
    if (!isOn) continue;
    if (workLeft === null) throw new Error(`${cwd} couldn't be read`);
    folders.set(cwd, workLeft);
  }
  const all = [...folders.values()];
  if (all.length === 0) return null;
  const sum = (of: keyof LeftHere) => all.reduce((n, left) => n + left[of], 0);
  return { files: sum("files"), commits: sum("commits") };
}

/** A branch of the same name can be another repository's; one branch can have several pull requests, and `its` is one. */
const isInRepository = (pull: InboxPull, its: SessionPull | null) =>
  its !== null && "open" in its && samePull({ ...its.open.key, id: pull.id }, pull);
