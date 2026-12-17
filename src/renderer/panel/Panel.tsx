import type { CardAnswer } from "@kladler/core/protocol";
import { useRef } from "react";
import type { Waiting } from "../../needs-you.js";
import { Button } from "../../ui/components/Button.js";
import { CardView } from "../chat/Cards.js";

/**
 * The menu-bar answer panel (plan M2, N3b2): the oldest waiting card, answered in place while the window is out of
 * sight, with how many more wait and a way into the window.
 */
export function Panel(props: {
  waiting: readonly Waiting[];
  /** Sends the answer; resolves false when it didn't land, so the card can be answered again. */
  answer: (item: Waiting, answer: CardAnswer) => Promise<boolean>;
  /** Brings the window forward, on this card when one is given. */
  onOpen: (cardId: string | null) => void;
  /** Why the last answer didn't land, if it didn't. */
  problem: string;
}) {
  const { waiting, answer, onOpen, problem } = props;
  // A card answered here waits for main's queue to drop it; a second click would only come back refused.
  const sent = useRef(new Set<string>());
  const once = (item: Waiting, a: CardAnswer) => {
    if (sent.current.has(item.card.id)) return;
    sent.current.add(item.card.id);
    void answer(item, a).then((took) => {
      if (!took) sent.current.delete(item.card.id);
    });
  };
  const [first] = waiting;
  const more = waiting.length - 1;
  return (
    <main className="kd-panel">
      {first?.card.kind === "screen" ? (
        <p className="kd-panel-note">A screen waits for your pick: {first.card.file}</p>
      ) : first ? (
        <CardView
          key={first.card.id}
          card={first.card}
          answer={(_, a) => once(first, a)}
          // The handoff sheet is the window's: Hand off brings the window up on this card, still open, to answer there.
          onHandOff={() => onOpen(first.card.id)}
        />
      ) : (
        <p className="kd-panel-note">Nothing needs you.</p>
      )}
      {problem && (
        <p className="kd-panel-note" role="alert">
          {problem}
        </p>
      )}
      <footer className="kd-panel-foot">
        <span className="kd-panel-note">{more > 0 ? `${more} more waiting` : ""}</span>
        <Button variant="secondary" onClick={() => onOpen(first?.card.id ?? null)}>
          Open Klådler
        </Button>
      </footer>
    </main>
  );
}
