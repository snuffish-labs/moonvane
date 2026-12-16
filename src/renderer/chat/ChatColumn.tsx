import { useState } from "react";
import type { ChatSlotProps } from "visual-companion/session-view";
import type { HandoffLink } from "../../handoffs.js";
import type { PhaseDone } from "../../phase-checks.js";
import { AskPhase } from "../handoff/AskPhase.js";
import { HandoffBanner } from "../handoff/HandoffBanner.js";
import { PhaseDoneFor } from "../handoff/PhaseDoneCard.js";
import { CardView } from "./Cards.js";
import { ChatLog } from "./ChatLog.js";
import { Composer } from "./Composer.js";
import { Subagents } from "./Subagents.js";

/**
 * Klådler's chat column inside vc's session view (plan 0d4c2c2): the conversation with its
 * cards, the subagents and the message box. vc still owns the session's state and hands it in.
 */
export function ChatColumn(
  props: ChatSlotProps & {
    onReview: () => void;
    handoff: HandoffLink | undefined;
    onOpenHandoff: () => void;
    /** Asks a fork of the session that wrote the handoff one question (HO3c). */
    askPhase: (question: string) => Promise<string>;
    /** Main's checks of the session's phases, for its Phase done card (HO2c); returns an unsubscribe. */
    watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
    /** The Phase done card's Write the handoff: the handoff sheet, as Hand off (⇧⌘H) opens it. */
    onWriteHandoff: () => void;
    /** Started on its own at a phase's end (HO4b): the banner offers Stop and Edit. */
    onItsOwn: boolean;
    /** Stop, or with `edit` Edit, on that banner. */
    onStop: (edit: boolean) => void;
  },
) {
  const { busy, stop, handoff } = props;
  // Remounting the block for each Ask phase N starts it on an empty question.
  const [asking, setAsking] = useState<number | null>(null);
  return (
    <div className="kd-column">
      {handoff && (
        <HandoffBanner
          link={handoff}
          now={Date.now()}
          onOpen={props.onOpenHandoff}
          onAsk={() => setAsking((n) => (n ?? 0) + 1)}
          {...(props.onItsOwn ? { onStop: () => props.onStop(false), onEdit: () => props.onStop(true) } : {})}
        />
      )}
      <ChatLog
        messages={props.messages}
        busy={busy}
        working={props.working}
        queued={props.queued}
        onStop={stop}
        onRewind={props.rewind}
        starters={props.starters}
        onStarter={props.setDraft}
        cards={
          <>
            {props.cards.map((card) => (
              <CardView
                key={card.id}
                card={card}
                answer={props.answer}
                onReview={props.onReview}
                onHandOff={() => {
                  props.answer(card.id, { compact: false });
                  props.onWriteHandoff();
                }}
              />
            ))}
            <PhaseDoneFor
              watch={props.watchPhases}
              onWrite={props.onWriteHandoff}
              onCompact={() => props.send("/compact")}
            />
          </>
        }
      />
      {handoff && asking !== null && (
        <AskPhase
          key={asking}
          phase={handoff.phase}
          ask={props.askPhase}
          add={props.send}
          onClose={() => setAsking(null)}
        />
      )}
      <Subagents slot={props.subagents} cards={props.cards} />
      <Composer
        value={props.draft}
        onChange={props.setDraft}
        onSend={props.send}
        onEscape={() => {
          if (busy) stop();
          return busy;
        }}
        disabled={!props.live}
        commands={props.commands}
        history={props.history}
        attachments={props.attachments}
        onAttach={props.attach}
        onRemoveAttachment={props.removeAttachment}
        onReplaceAttachment={props.replaceAttachment}
        focusSignal={props.focusSignal}
      />
    </div>
  );
}
