import type { CardAnswer } from "@kladler/core/protocol";
import type { Waiting } from "../../needs-you.js";
import { Button } from "../../ui/components/Button.js";
import { CardView } from "../chat/Cards.js";

/**
 * The menu-bar answer panel (plan M2, N3b2): the oldest waiting card, answered in place while the window is out of
 * sight, with how many more wait and a way into the window.
 */
export function Panel(props: {
  waiting: readonly Waiting[];
  answer: (item: Waiting, answer: CardAnswer) => void;
  /** Brings the window forward, on this card when one is given. */
  onOpen: (cardId: string | null) => void;
  /** Why the last answer didn't land, if it didn't. */
  problem: string;
}) {
  const { waiting, answer, onOpen, problem } = props;
  const [first] = waiting;
  const more = waiting.length - 1;
  return (
    <main className="kd-panel">
      {first ? (
        <CardView key={first.card.id} card={first.card} answer={(_, a) => answer(first, a)} />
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
