import { type DecidedEntry, wordsOf } from "../../shared/cards.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { clockTime } from "../clock.js";
import { HelpMark } from "../help/HelpMark.js";
import { RowLines } from "./RowLines.js";

/**
 * The last group (board CO-needs-quiet, plan CO6): what coordinators decided without you. It counts nowhere, and a row
 * leaves once you have looked at the coordinator's conversation.
 */
export function Quiet(props: {
  rows: readonly DecidedEntry[];
  sessionName: (sessionId: string) => string;
  now: number;
  /** Shows a coordinator's conversation at what it decided. */
  onLook: (entry: DecidedEntry) => void;
}) {
  const { rows, sessionName, now, onLook } = props;
  if (rows.length === 0) return null;
  return (
    <section className="kd-needs-group" aria-label="Quiet, not counted">
      <h2 className="kd-needs-group-title">
        Quiet · not counted
        <HelpMark part="needs-you.quiet" />
      </h2>
      {rows.map((entry) => {
        const { sessionId, at } = entry.decided;
        const words = wordsOf(entry);
        const name = sessionName(sessionId);
        const look = () => onLook(entry);
        return (
          <ContextMenu
            key={entry.card.id}
            className="kd-needs-menu"
            top={{ kind: "none", label: `${words.kind} · ${name}` }}
            groups={[[{ label: "Look", onSelect: look }]]}
          >
            <button
              type="button"
              className="kd-needs-row kd-needs-quiet"
              aria-label={`Look at what ${name} decided: ${words.row}`}
              onClick={look}
            >
              <RowLines title={words.row} words={`${name} · the last one at ${clockTime(at, now)}`} />
            </button>
          </ContextMenu>
        );
      })}
    </section>
  );
}
