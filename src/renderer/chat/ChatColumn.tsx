import type { Card } from "@kladler/core/protocol";
import type { ChatSlotProps } from "visual-companion/session-view";
import { Approval, FolderTrust } from "./Cards.js";
import { ChatLog } from "./ChatLog.js";
import { Composer } from "./Composer.js";

function CardView({ card, answer, question }: Pick<ChatSlotProps, "answer" | "question"> & { card: Card }) {
  if (card.kind === "approval") return <Approval card={card} onAnswer={(a) => answer(card.id, a)} />;
  if (card.kind === "trust") return <FolderTrust card={card} onAnswer={(trusted) => answer(card.id, { trusted })} />;
  return question(card);
}

/**
 * Klådler's chat column inside vc's session view (plan 0d4c2c2): the drawer's header, the conversation with its
 * approval and trust cards, the subagents and the message box. vc still owns the session's state and hands it in.
 */
export function ChatColumn(props: ChatSlotProps) {
  const { busy, stop } = props;
  return (
    <div className="kd-column">
      {props.header}
      <ChatLog
        messages={props.messages}
        busy={busy}
        working={props.working}
        onStop={stop}
        onRewind={props.rewind}
        starters={props.starters}
        onStarter={props.setDraft}
        cards={props.cards.map((card) => (
          <CardView key={card.id} card={card} answer={props.answer} question={props.question} />
        ))}
      />
      {props.subagents}
      <Composer
        value={props.draft}
        onChange={props.setDraft}
        onSend={props.send}
        onEscape={() => {
          if (busy) stop();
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
