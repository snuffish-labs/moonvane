import type { Card, CardAnswer } from "@kladler/core/protocol";
import { useEffect } from "react";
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
  /** The cards still waiting: main's queue less the answers in the outbox. */
  queue: readonly Waiting[];
  /** Answered cards still in the outbox, oldest first. */
  sending: readonly Waiting[];
  /** The announcement for the last answer, from the outbox. */
  said: string;
  /** The open card's id; the oldest is open when it is null or gone. */
  open: string | null;
  onOpen: (cardId: string) => void;
  /** Puts an answer in the outbox. */
  answer: (item: Waiting, answer: CardAnswer) => void;
  /** Takes an answer back out of main's outbox. */
  undo: (cardId: string) => void;
  sessionName: (sessionId: string) => string;
  /** A sheet is open over the view: its keys are the sheet's. */
  covered?: boolean;
}

/** A key typed into a field is text, not a shortcut. */
const typing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

/**
 * Needs you (plan step 4b): every session's open cards, oldest first, one open at a time and the rest folded to a
 * row. Skip opens the next one. An answer waits in the window's outbox, folded with Undo (U), before it is sent; each
 * step is announced.
 */
export function NeedsYou(props: NeedsYouProps) {
  const { queue, sending, said, open, onOpen, answer, undo, sessionName, covered = false } = props;
  const current = shownCard(queue, open);
  const newest = sending.at(-1)?.card.id;
  // U undoes the newest answer still in the outbox.
  useEffect(() => {
    if (newest === undefined || covered) return;
    const onKey = (e: KeyboardEvent) => {
      // A held U would undo one answer after another.
      if (e.key !== "u" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      e.preventDefault();
      undo(newest);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newest, undo, covered]);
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
      {sending.map((item) => (
        <div key={item.card.id} className="kd-needs-row kd-needs-sent">
          <StatusRing state="done" size={14} />
          <span className="kd-needs-row-text">{summaryOf(item.card)}</span>
          <span className="kd-needs-row-session">Sending · {sessionName(item.sessionId)}</span>
          <Button variant="quiet" {...(item.card.id === newest ? { kbd: "U" } : {})} onClick={() => undo(item.card.id)}>
            Undo
          </Button>
        </div>
      ))}
      {queue.length === 0 && sending.length === 0 && (
        <p className="kd-needs-empty">Nothing needs you. Questions and approvals land here.</p>
      )}
      {queue.map((item) =>
        item === current ? (
          <div key={item.card.id} className="kd-needs-open">
            <span className="kd-needs-session">{sessionName(item.sessionId)}</span>
            <CardView card={item.card} answer={(_, a) => answer(item, a)} />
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
