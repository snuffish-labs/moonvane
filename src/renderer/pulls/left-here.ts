// What a session on this computer has on your own pull request's branch that its reviewers can't see (decision 2915).

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { SessionPull } from "../../main/pulls/session-pull.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { samePull } from "./same-pull.js";
import type { LeftHere } from "./YourPull.js";

/** Null where no session is on it, or its folder wasn't read. `pullOf` asks which pull request a session's branch has open. */
export async function leftHere(
  pull: InboxPull,
  sessions: readonly SessionInfo[],
  pullOf: (session: string) => Promise<SessionPull | null>,
): Promise<LeftHere | null> {
  for (const { id, own, workLeft, workBranch, branch } of sessions) {
    if (!workLeft || (workBranch ?? branch?.name) !== pull.source) continue;
    if (own && samePull(own, pull)) return workLeft;
    // A branch of the same name can be another repository's.
    const its = await pullOf(id);
    if (its && "open" in its && samePull(its.open.key, pull)) return workLeft;
  }
  return null;
}
