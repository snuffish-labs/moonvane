import type { StartedAgain } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { memo, type ReactNode } from "react";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useNote } from "../review/menus.js";
import { type FoldedTurn, foldedTurn } from "./folded.js";
import { saidBy, writerName } from "./said.js";
import type { Turn } from "./turn.js";
import { textOf } from "./UserMessage.js";

interface FoldRowProps {
  turn: Turn & { user: UIMessage };
  /** What the log knows it by. */
  turnKey: string;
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
  /** Today, so a row says `yesterday` once the day is over. */
  today: string;
  onToggle: (key: string) => void;
  /** Undefined while the chat can't be rewound. */
  onRewind: ((message: UIMessage) => void) | undefined;
  /** Asks whether to remove the turn; undefined where it can't be. */
  onRemove: ((message: UIMessage) => void) | undefined;
}

/** Turns are grouped anew on each piece of text that streams in, but an old one's messages stay the same. */
const sameRow = (prev: FoldRowProps, next: FoldRowProps): boolean =>
  prev.open === next.open &&
  prev.today === next.today &&
  prev.surface === next.surface &&
  prev.again === next.again &&
  prev.asks === next.asks &&
  prev.then === next.then &&
  prev.began === next.began &&
  prev.onToggle === next.onToggle &&
  prev.onRewind === next.onRewind &&
  prev.onRemove === next.onRemove &&
  prev.turn.user === next.turn.user &&
  prev.turn.rest.length === next.turn.rest.length &&
  prev.turn.rest.every((m, i) => m === next.turn.rest[i]);

/** The parts stand in columns, so read out together they need a full stop between them. */
export const Stop = ({ after }: { after: string }) => (
  <span className="kd-sr-only">{/[.?!…]$/.test(after) ? " " : ". "}</span>
);

function Said({ row, note }: { row: FoldedTurn; note: ReactNode }) {
  return (
    <>
      <span className="kd-fold-mine" data-command={row.command || undefined}>
        <span className="kd-fold-words">{row.words}</span>
        <Stop after={row.words} />
        {note}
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

/** An older turn as one row, all of it a button that opens the turn under it, and folds it again, with a right-click menu. */
export const FoldRow = memo(function FoldRow({
  turn,
  turnKey,
  surface,
  again,
  asks,
  then,
  began,
  open,
  onToggle,
  onRewind,
  onRemove,
}: FoldRowProps) {
  const row = open ? null : foldedTurn(turn, surface, Date.now(), { again, asks, then, began });
  const { user } = turn;
  const by = saidBy(user);
  const text = textOf(user);
  const { note, copy } = useNote();
  const whose = by ? "the message" : "your message";
  return (
    // The log reads out what is new, which a row isn't.
    <ContextMenu
      render={<button type="button" />}
      top={{ kind: "none", label: by ? `${writerName(by)}'s turn` : "Your turn" }}
      groups={[
        [
          { label: open ? "Fold this turn" : "Open turn", onSelect: () => onToggle(turnKey) },
          ...(onRewind ? [{ label: "Rewind to here", onSelect: () => onRewind(user) }] : []),
          ...(text ? [{ label: `Copy ${whose}`, onSelect: () => void copy(text, whose) }] : []),
        ],
        ...(onRemove ? [[{ label: "Remove this turn", onSelect: () => onRemove(user) }]] : []),
      ]}
      className="kd-fold"
      data-said={by?.who}
      aria-live="off"
      aria-expanded={open}
      onClick={() => onToggle(turnKey)}
    >
      {row ? (
        <Said row={row} note={note} />
      ) : (
        <>
          <span className="kd-fold-mine">
            <span className="kd-fold-again">Fold this turn</span>
            {note}
          </span>
          <span className="kd-fold-claude" />
          <span className="kd-fold-when" />
        </>
      )}
    </ContextMenu>
  );
}, sameRow);
