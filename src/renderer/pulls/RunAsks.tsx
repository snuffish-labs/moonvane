// What a review skill asks you as it runs (plan RV9b, board RV-asks): over the box of its chat in the Reviews panel, as in
// a session's own chat.

import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Waits } from "../chat/ChatColumn.js";
import { WaitingBand } from "../chat/WaitingBand.js";
import { closesWithWords, isCommand } from "../chat/waiting.js";
import type { Asks } from "./ReviewChat.js";
import { type Run, SkillRuns } from "./skill-runs.js";

/** An answer takes its button away, and the focus with it, so the panel has it from there. */
function keepFocus() {
  const at = document.activeElement;
  if (at?.closest(".kd-band")) at.closest<HTMLElement>(".kd-reviews")?.focus({ preventScroll: true });
}

/**
 * The card that waits, and whether the words you write now, `written`, close it unanswered. ⌘↵ allows it while the focus is
 * in the panel: outside it that approves your changes, or posts your review.
 */
export function useRunAsks(props: { run: Run; written: string; hasFocus: boolean; openSession: () => void }): Asks {
  const { run, written, hasFocus, openSession } = props;
  const { claude, id } = run;
  const { cards, commands } = useSyncExternalStore(claude.subscribe, claude.getSnapshot).state;
  const waitsOf = useContext(SkillRuns)?.waits;
  const watch = useMemo(() => waitsOf?.(id), [waitsOf, id]);
  const [waits, setWaits] = useState<Waits>({ since: new Map(), held: new Map() });
  useEffect(() => watch?.((since, held) => setWaits({ since, held })), [watch]);
  const [card] = cards;
  const held = (card && waits.held.get(card.id)) ?? null;
  const command = isCommand(written, commands);
  return {
    closes: !held && !command && closesWithWords(card),
    band: (
      <WaitingBand
        {...{ cards, held, command }}
        who={run.skill}
        since={card && waits.since.get(card.id)}
        answer={(card, answer) => {
          keepFocus();
          claude.send({ type: "answer", id: card, answer });
        }}
        keys={hasFocus}
        onHandOff={openSession}
        childId=""
      >
        {null}
      </WaitingBand>
    ),
  };
}
