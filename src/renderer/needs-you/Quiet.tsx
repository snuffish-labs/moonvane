import type { QuietCount } from "../../main/sessions/sessions.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { clockTime } from "../clock.js";
import "./quiet.css";

/** What a coordinator decided without you since you last looked at its conversation (board CO-needs-quiet, plan CO6). */
export type QuietDecisions = QuietCount & { sessionId: string };

/** The last group: it counts nowhere, and a row leaves once you have looked at the coordinator's conversation. */
export function Quiet(props: {
  rows: readonly QuietDecisions[];
  sessionName: (sessionId: string) => string;
  now: number;
  /** Shows a coordinator's conversation at what it decided. */
  onLook: (sessionId: string) => void;
}) {
  const { rows, sessionName, now, onLook } = props;
  if (rows.length === 0) return null;
  return (
    <section className="kd-needs-pulls" aria-label="Quiet, not counted">
      <h2 className="kd-needs-pulls-title">Quiet · not counted</h2>
      {rows.map(({ sessionId, count, at }) => {
        const name = sessionName(sessionId);
        const look = () => onLook(sessionId);
        return (
          <ContextMenu
            key={sessionId}
            className="kd-needs-menu"
            top={{ kind: "none", label: `Decided without you · ${name}` }}
            groups={[[{ label: "Look", onSelect: look }]]}
          >
            <div className="kd-needs-row kd-needs-quiet">
              <StatusRing state="done" size={12} />
              <span className="kd-needs-kind">Decided without you · {count}</span>
              <span className="kd-needs-row-session">
                {name} · the last one at {clockTime(at, now)}
              </span>
              <Button variant="quiet" aria-label={`Look at what ${name} decided`} onClick={look}>
                Look
              </Button>
            </div>
          </ContextMenu>
        );
      })}
    </section>
  );
}
