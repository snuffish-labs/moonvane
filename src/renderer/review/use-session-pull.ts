// The shown local session's branch, on GitHub or in Azure DevOps: your open pull request from it, or that it is pushed without one.

import type { Inbox } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { useEffect, useState } from "react";
import type { SessionPull } from "../../main/pulls/session-pull.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { bridge } from "../bridge.js";

function eligible(session: SessionInfo | undefined): boolean {
  return (
    session !== undefined &&
    !session.pull &&
    !session.own &&
    !session.coordinator &&
    // Those of a coordinator's sessions are opened on its Landing.
    session.startedBy === undefined &&
    !session.wayOut &&
    !session.readOnly &&
    session.state !== "queued"
  );
}

/** What was last read of each host, null while it can say nothing: a new read of either has the branch looked up again. */
function readOf(inbox: Inbox, gitHub: GitHubState): string | null {
  const azure = inbox.state === "synced" && !inbox.offline && !inbox.signInRefused;
  if (!azure && gitHub.state === "off") return null;
  const read = gitHub.state === "on" ? gitHub.read : null;
  return `${azure ? `${inbox.at}:${inbox.pulls.length}` : ""}:${read?.at}:${read?.open.length}`;
}

export function useSessionPull(session: SessionInfo | undefined, inbox: Inbox, gitHub: GitHubState) {
  const [found, setFound] = useState<{ id: string; pull: SessionPull } | null>(null);
  const [open, setOpen] = useState(false);

  const read = readOf(inbox, gitHub);
  const sessionId = read !== null && eligible(session) ? (session?.id ?? null) : null;
  const gitKey = `${session?.branch?.name ?? ""}:${session?.branch?.pushed ?? ""}:${session?.workLeft?.commits ?? ""}:${session?.turns ?? ""}`;

  const refreshKey = sessionId === null ? null : `${sessionId}\0${read}\0${gitKey}`;

  useEffect(() => {
    if (refreshKey === null) {
      setFound(null);
      setOpen(false);
      return;
    }
    const id = refreshKey.split("\0")[0] ?? "";
    let current = true;
    bridge()
      .pulls.sessionPull(id)
      .then(
        (pull) => {
          if (!current) return;
          setFound(pull && { id, pull });
          if (!pull || !("target" in pull)) setOpen(false);
        },
        // The last answer stays, so a sheet you are writing in does too; the next sync asks again.
        () => undefined,
      );
    return () => {
      current = false;
    };
  }, [refreshKey]);

  // Until the shown session's own answer is here, the last one is another session's branch.
  const pull = found?.id === sessionId ? found.pull : null;
  const target = pull && "target" in pull ? pull.target : null;
  return {
    target,
    /** Which pull request of yours is open from it. */
    opened: pull && "open" in pull ? pull.open : null,
    open: open && target !== null,
    sessionId,
    openSheet: () => setOpen(true),
    closeSheet: () => setOpen(false),
    clear: () => {
      setOpen(false);
      setFound(null);
    },
  };
}
