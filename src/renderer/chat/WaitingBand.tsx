// What waits on you, over the message box and in view wherever the log is scrolled (CT7): one card at a time, oldest
// first.

import type { Card, CardAnswer } from "@moonvane/core/protocol";
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardView } from "./Cards.js";
import { slideBack, slideOut } from "./motion.js";
import { waitedFor } from "./waiting.js";

/** A card this new hasn't been read: a click on it was meant for the one it took the place of. */
const UNREAD_MS = 500;

/** The minutes a card has waited, ticking on its own: nothing else renders the chat while Claude waits. */
export function useWaited(since: number | undefined): string {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(tick);
  }, []);
  return waitedFor(since, now);
}

interface WaitingBandProps {
  /** The session's open cards, oldest first. */
  cards: readonly Card[];
  /** When the oldest one started to wait; undefined where main hasn't said. */
  since: number | undefined;
  answer: (id: string, answer: CardAnswer) => void;
  onReview: () => void;
  /** A held compact's Hand off, for the card with this id. */
  onHandOff: (id: string) => void;
  /** Phase done, for when no card waits: a card stops Claude, so it goes first. */
  children: ReactNode;
}

function Waits({ cards, since, card, ...on }: WaitingBandProps & { card: Card }) {
  const time = useWaited(since);
  return (
    <div className="kd-band">
      <CardView
        card={card}
        band={{ time, more: cards.length - 1 }}
        answer={on.answer}
        onReview={on.onReview}
        onHandOff={() => on.onHandOff(card.id)}
      />
    </div>
  );
}

/** What just came into the band, deaf to a click meant for what stood there before. */
function Fresh({ children }: { children: ReactNode }) {
  const [shownAt] = useState(Date.now);
  // The answers stand in the same place on every card, so a double-click on Allow would allow the next one too.
  // A click from the keyboard has no detail, and can't land here: the focus went with the answered card.
  const dropStray = (e: MouseEvent) => {
    if (e.detail === 0 || Date.now() - shownAt >= UNREAD_MS) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return <div onClickCapture={dropStray}>{children}</div>;
}

/** There while the band has something in it: the whole band slides out of the message box, and back when that goes. */
function Sliding({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const band = ref.current?.parentElement;
    const column = band?.parentElement;
    if (!band || !column) return;
    slideOut(band);
    return () =>
      slideBack(band, column, () => column.getBoundingClientRect().bottom - band.getBoundingClientRect().bottom);
  }, []);
  return <div ref={ref}>{children}</div>;
}

export function WaitingBand(props: WaitingBandProps) {
  const [card] = props.cards;
  return (
    // Always there, so a screen reader hears a card that comes.
    <div className="kd-band-slot" aria-live="polite">
      {(card || props.children) && (
        <Sliding>
          {/* Keyed, so each card, and Phase done after the last one, starts as new. */}
          <Fresh key={card?.id ?? ""}>{card ? <Waits {...props} card={card} /> : props.children}</Fresh>
        </Sliding>
      )}
    </div>
  );
}
