import type { ChatSlotProps } from "visual-companion/session-view";
import { CardView } from "./Cards.js";
import { ChatLog } from "./ChatLog.js";
import { Composer } from "./Composer.js";
import { Subagents } from "./Subagents.js";

/**
 * Klådler's chat column inside vc's session view (plan 0d4c2c2): the conversation with its
 * cards, the subagents and the message box. vc still owns the session's state and hands it in.
 */
export function ChatColumn(props: ChatSlotProps & { onReview: () => void }) {
  const { busy, stop } = props;
  return (
    // A pane Space h and l stop at (plan M2 K3): focus rests on the column itself, short of typing in the message box.
    <div className="kd-column" data-pane tabIndex={-1}>
      <ChatLog
        messages={props.messages}
        busy={busy}
        working={props.working}
        queued={props.queued}
        onStop={stop}
        onRewind={props.rewind}
        starters={props.starters}
        onStarter={props.setDraft}
        cards={props.cards.map((card) => (
          <CardView key={card.id} card={card} answer={props.answer} onReview={props.onReview} />
        ))}
      />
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
        focusSignal={props.focusSignal}
      />
    </div>
  );
}
