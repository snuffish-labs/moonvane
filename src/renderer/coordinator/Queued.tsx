// The chat of a session its coordinator started that waits for a free place (plan CO10): the brief it gets, and what it
// waits for. It has no process and no folder yet, so there is nothing to write to.

import { SAID_FLAG, type SaidBy } from "@moonvane/core/protocol";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import { TurnState } from "../chat/TurnState.js";
import { UserMessage } from "../chat/UserMessage.js";
import type { SessionViews } from "../session/session-views.js";
import { errorText } from "../window/actions.js";
import { startsWhen } from "./overview-words.js";
import "./queued.css";

const BRIEF: SaidBy = { who: "coordinator", label: "brief" };

/**
 * What stands in a session's place until it runs: `children`, or while it is queued its brief. `retry` puts one that
 * couldn't start back in the queue, and rejects with why it can't.
 */
export function Queued(props: {
  views: Pick<SessionViews, "subscribe" | "getSnapshot" | "limits">;
  id: string;
  retry: () => Promise<void>;
  children: ReactNode;
}) {
  const { views, id, retry, children } = props;
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const info = sessions.find((s) => s.info.id === id)?.info;
  if (info?.state !== "queued") return children;
  const brief = {
    ...{ id: "brief", role: "user" as const, metadata: { [SAID_FLAG]: BRIEF } },
    parts: [{ type: "text" as const, content: info.brief ?? "" }],
  };
  return (
    <section className="kd-chat kd-queue-chat" aria-label="Queued session">
      <div className="kd-turn kd-turn-tail">
        <div className="kd-turn-mine" data-said="coordinator">
          <div className="kd-turn-stick">
            <div className="kd-turn-words">
              <UserMessage message={brief} />
            </div>
            {info.error === undefined ? (
              <TurnState ring="idle" title="Queued" detail={null} />
            ) : (
              <TurnState ring="error" title="Couldn't start" detail={null} />
            )}
          </div>
        </div>
        <div className="kd-turn-claude">
          {info.error === undefined ? (
            <p className="kd-queue-why">
              Nothing has run yet. MoonVane starts this session {startsWhen(info, sessions, views.limits)}.
            </p>
          ) : (
            <CouldNotStart error={info.error} retry={retry} />
          )}
        </div>
      </div>
    </section>
  );
}

function CouldNotStart({ error, retry }: { error: string; retry: () => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="kd-ended-error" role="alert">
      <h4 className="kd-ended-title">MoonVane couldn't start this session at its turn.</h4>
      <p className="kd-ended-text">{problem ?? error}</p>
      <p>Nothing has run yet. The queue goes on without it.</p>
      <Button variant="secondary" onClick={() => void retry().catch((err: unknown) => setProblem(errorText(err)))}>
        Try again
      </Button>
    </div>
  );
}
