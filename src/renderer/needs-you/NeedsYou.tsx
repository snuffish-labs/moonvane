import type { Card, CardAnswer } from "@kladler/core/protocol";
import { useState } from "react";
import type { Waiting } from "../../needs-you.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CardView } from "../chat/Cards.js";

/** A card's one line when it is folded: what it asks. */
export function summaryOf(card: Card): string {
  if (card.kind === "approval") return `Approve ${card.tool}?`;
  if (card.kind === "trust") return "Load this folder's settings?";
  return card.questions[0]?.question ?? "Question";
}

/** The card Needs you shows open: the picked one while it waits, else the oldest. */
export function shownCard(queue: readonly Waiting[], open: string | null): Waiting | undefined {
  return queue.find((w) => w.card.id === open) ?? queue[0];
}

interface NeedsYouProps {
  queue: readonly Waiting[];
  /** The open card's id; the oldest is open when it is null or gone. */
  open: string | null;
  onOpen: (cardId: string) => void;
  /** Resolves false when the card was gone, answered elsewhere first. */
  answer: (item: Waiting, answer: CardAnswer) => Promise<boolean>;
  sessionName: (sessionId: string) => string;
}

/**
 * Needs you (plan step 4b): every session's open cards, oldest first, one open at a time and the rest folded to a
 * row. Skip opens the next one; each answer is announced.
 */
export function NeedsYou({ queue, open, onOpen, answer, sessionName }: NeedsYouProps) {
  const [said, setSaid] = useState("");
  const current = shownCard(queue, open);
  const send = async (item: Waiting, a: CardAnswer) => {
    const where = sessionName(item.sessionId);
    try {
      const ok = await answer(item, a);
      setSaid(ok ? `Answered in ${where}.` : `Not sent: the card in ${where} was already answered or closed.`);
    } catch (err) {
      setSaid(`Not sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const skip = (item: Waiting) => {
    const after = queue[(queue.indexOf(item) + 1) % queue.length];
    if (after && after !== item) onOpen(after.card.id);
  };
  return (
    <section className="kd-needs" aria-labelledby="kd-needs-title">
      <h1 id="kd-needs-title" className="kd-needs-title">
        Needs you
      </h1>
      <p className="kd-needs-said" aria-live="polite">
        {said}
      </p>
      {queue.length === 0 && <p className="kd-needs-empty">Nothing needs you. Questions and approvals land here.</p>}
      {queue.map((item) =>
        item === current ? (
          <div key={item.card.id} className="kd-needs-open">
            <span className="kd-needs-session">{sessionName(item.sessionId)}</span>
            <CardView card={item.card} answer={(_, a) => void send(item, a)} />
            {queue.length > 1 && (
              <div className="kd-needs-actions">
                <Button variant="secondary" onClick={() => skip(item)}>
                  Skip
                </Button>
              </div>
            )}
          </div>
        ) : (
          <button key={item.card.id} type="button" className="kd-needs-row" onClick={() => onOpen(item.card.id)}>
            <StatusRing state="waiting" size={14} />
            <span className="kd-needs-row-text">{summaryOf(item.card)}</span>
            <span className="kd-needs-row-session">{sessionName(item.sessionId)}</span>
          </button>
        ),
      )}
    </section>
  );
}
