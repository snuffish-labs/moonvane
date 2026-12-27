// Tracks whether the shown local session is on a pushed Azure DevOps branch with no open pull request yet.

import type { Inbox } from "@moonvane/azure-devops/protocol";
import { useEffect, useState } from "react";
import type { SessionPullTarget } from "../../main/pulls/session-pull.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { bridge } from "../bridge.js";

function eligible(session: SessionInfo | undefined): boolean {
  return (
    session !== undefined &&
    !session.pull &&
    !session.own &&
    !session.coordinator &&
    !session.readOnly &&
    session.state !== "queued" &&
    !session.pullOpen
  );
}

export function useSessionPull(session: SessionInfo | undefined, inbox: Inbox) {
  const [found, setFound] = useState<{ id: string; target: SessionPullTarget } | null>(null);
  const [open, setOpen] = useState(false);

  const canCheck = eligible(session) && inbox.state === "synced" && !inbox.offline && !inbox.signInRefused;
  const sessionId = canCheck ? (session?.id ?? null) : null;
  const inboxKey = inbox.state === "synced" ? `${inbox.at}:${inbox.pulls.length}` : "";
  const gitKey = `${session?.branch?.name ?? ""}:${session?.branch?.pushed ?? ""}:${session?.workLeft?.commits ?? ""}:${session?.turns ?? ""}`;

  const refreshKey = sessionId === null ? null : `${sessionId}\0${inboxKey}\0${gitKey}`;

  useEffect(() => {
    if (refreshKey === null) {
      setFound(null);
      setOpen(false);
      return;
    }
    const id = refreshKey.split("\0")[0] ?? "";
    let current = true;
    bridge()
      .pulls.sessionTarget(id)
      .then(
        (target) => {
          if (!current) return;
          setFound(target && { id, target });
          if (target === null) setOpen(false);
        },
        () => {
          if (current) setFound(null);
        },
      );
    return () => {
      current = false;
    };
  }, [refreshKey]);

  // Until the shown session's own answer is here, the last one is another session's branch.
  const target = found?.id === sessionId ? found.target : null;
  return {
    target,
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
