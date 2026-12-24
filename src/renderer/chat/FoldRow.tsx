import type { StartedAgain } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { memo } from "react";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { type FoldedTurn, foldedTurn } from "./folded.js";
import { saidBy } from "./said.js";
import type { Turn } from "./turn.js";

interface FoldRowProps {
  turn: Turn & { user: UIMessage };
  /** The title of the surface your words are a reply on. */
  surface: string | undefined;
  /** Its session stopped after it, and you started it again. */
  again: StartedAgain | undefined;
  /** The row says that the turn ended with a question in the chat. */
  asks: boolean;
  /** What you did about what the turn was woken for, as a later wake says it. */
  then: string | undefined;
  /** When the session you started in it did, where that waited in the queue. */
  began: string | undefined;
  /** The turn stands in full under the row, which then only folds it. */
  open: boolean;
  /** Needs you's Look goes to this turn, and opens it first. */
  look: boolean;
  /** Today, so a row says `yesterday` once the day is over. */
  today: string;
  onToggle: (id: string) => void;
}

/** Turns are grouped anew on each piece of text that streams in, but an old one's messages stay the same. */
const sameRow = (prev: FoldRowProps, next: FoldRowProps): boolean =>
  prev.open === next.open &&
  prev.look === next.look &&
  prev.today === next.today &&
  prev.surface === next.surface &&
  prev.again === next.again &&
  prev.asks === next.asks &&
  prev.then === next.then &&
  prev.began === next.began &&
  prev.onToggle === next.onToggle &&
  prev.turn.user === next.turn.user &&
  prev.turn.rest.length === next.turn.rest.length &&
  prev.turn.rest.every((m, i) => m === next.turn.rest[i]);

/** The parts stand in columns, so read out together they need a full stop between them. */
const Stop = ({ after }: { after: string }) => <span className="kd-sr-only">{/[.?!…]$/.test(after) ? " " : ". "}</span>;

function Said({ row }: { row: FoldedTurn }) {
  return (
    <>
      <span className="kd-fold-mine" data-command={row.command || undefined}>
        <span className="kd-fold-words">{row.words}</span>
        <Stop after={row.words} />
      </span>
      <span className="kd-fold-claude">
        {row.ring && <StatusRing state={row.ring} size={14} />}
        <span className="kd-fold-what">
          <strong>{row.title}</strong>
          <Stop after={row.title} />
          {row.facts && (
            <span>
              {row.facts}
              <Stop after={row.facts} />
            </span>
          )}
        </span>
      </span>
      <span className="kd-fold-when">
        {row.when?.time}
        {row.when?.day && <span> {row.when.day}</span>}
      </span>
    </>
  );
}

/** An older turn as one row, all of it a button that opens the turn under it, and folds it again. */
export const FoldRow = memo(function FoldRow({
  turn,
  surface,
  again,
  asks,
  then,
  began,
  open,
  look,
  onToggle,
}: FoldRowProps) {
  const row = open ? null : foldedTurn(turn, surface, Date.now(), { again, asks, then, began });
  return (
    // The log reads out what is new, which a row isn't.
    <button
      type="button"
      className="kd-fold"
      data-said={saidBy(turn.user)?.who}
      data-look={look ? "" : undefined}
      aria-live="off"
      aria-expanded={open}
      onClick={() => onToggle(turn.user.id)}
    >
      {row ? (
        <Said row={row} />
      ) : (
        <>
          <span className="kd-fold-mine">
            <span className="kd-fold-again">Fold this turn</span>
          </span>
          <span className="kd-fold-claude" />
          <span className="kd-fold-when" />
        </>
      )}
    </button>
  );
}, sameRow);
