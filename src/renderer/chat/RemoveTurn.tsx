// Taking one turn out of the conversation (boards CT-remove-asks and CT-removed): the question under it, and the line where it was.

import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "../../ui/components/Button.js";
import { useAskKeys } from "./ask-keys.js";
import { Stop } from "./FoldRow.js";
import "../session/archive-ask.css";

const FILES_STAY = "Any file it changed stays as it is.";

/** What Claude keeps, given how many turns stand after the removed one. */
function forgets(after: number): string {
  if (after === 0) return "Claude forgets it.";
  return after === 1
    ? "Claude forgets it, and the turn after it stays."
    : "Claude forgets it, and the turns after it stay.";
}

export function RemoveAsk(props: {
  /** How many turns stand after it. */
  after: number;
  /** Something the session started still runs, which a removal stops. */
  runs: boolean;
  /** You said so, and it is being removed. */
  going: boolean;
  /** The window's keys act on this chat. */
  keys: boolean;
  onRemove: () => void;
  onKeep: () => void;
}) {
  const { after, runs, going, keys, onRemove, onKeep } = props;
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<Element | null>(null);
  // Out of the message box, where the menu puts the focus back and ↵ would send what you wrote. On no button, as a
  // held ↵ would press it.
  useEffect(() => {
    before.current = document.activeElement;
    box.current?.scrollIntoView({ block: "nearest" });
    box.current?.focus({ preventScroll: true });
  }, []);
  // Before the box leaves the page, which says whether you are still in it.
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el?.contains(document.activeElement) && before.current instanceof HTMLElement)
        before.current.focus({ preventScroll: true });
    };
  }, []);
  useAskKeys(keys && !going, { Enter: onRemove, Escape: onKeep });
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div className="kd-archive-ask kd-remove-ask" role="group" aria-label="Remove this turn" tabIndex={-1} ref={box}>
      <p role="status">
        <strong>Remove this turn?</strong> {forgets(after)} {FILES_STAY}
        {runs && " What the session runs in the background stops."}
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="primary" kbd="↵" disabled={going} onClick={onRemove}>
          Remove
        </Button>
        <Button variant="quiet" kbd="Esc" disabled={going} onClick={onKeep}>
          Keep it
        </Button>
      </div>
    </div>
  );
}

/** Where a turn was removed, until something is said after it. */
export function RemovedRow({ onPutBack }: { onPutBack: (() => void) | undefined }) {
  return (
    <div className="kd-fold" data-removed="">
      <span className="kd-fold-mine">
        <span className="kd-fold-words">Turn removed</span>
        <Stop after="Turn removed" />
      </span>
      <span className="kd-fold-claude">
        <span className="kd-fold-what">
          <span>Claude no longer knows it. {FILES_STAY}</span>
        </span>
      </span>
      <span className="kd-fold-when">
        {onPutBack && (
          <Button variant="secondary" onClick={onPutBack}>
            Put back
          </Button>
        )}
      </span>
    </div>
  );
}
