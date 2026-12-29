import { cardsOf, type Sending, type Waiting } from "../../shared/cards.js";
import { bridge } from "../bridge.js";
import type { WatchWaits } from "../chat/ChatColumn.js";

/** How long a session has to read an answer that has left Needs you, before its card counts as waiting again. */
const READ_MS = 1000;

/** Since when each card of session `id` waits, and what you answered to those that Needs you holds. */
export const waitsOf =
  (id: string): WatchWaits =>
  (fn) => {
    const own = <W extends Waiting>(cards: readonly W[]) => cards.filter((w) => w.sessionId === id);
    let since: ReadonlyMap<string, number> = new Map();
    let sending: readonly Sending[] = [];
    // An answer that has left is read by its session a moment later. Its card waits again until then: no time to open
    // it for. It opens after all when the session didn't take the answer.
    const left = new Map<string, { answer: Sending; opens: ReturnType<typeof setTimeout> }>();
    const say = () => {
      const going = [...left.values()].map((l) => l.answer);
      fn(since, new Map([...going, ...sending].map((h) => [h.card.id, h])));
    };
    const letGo = (card: string) => {
      clearTimeout(left.get(card)?.opens);
      left.delete(card);
    };
    const stop = bridge().needsYou.onQueue((waiting, now) => {
      since = new Map(own(cardsOf(waiting)).map((w) => [w.card.id, w.since]));
      for (const card of left.keys()) if (!since.has(card)) letGo(card);
      for (const answer of sending) {
        const { card, until } = answer;
        // A proposal goes on to start its sessions, and says so itself.
        if (!since.has(card.id) || until > Date.now() || card.kind === "proposal") continue;
        const opens = setTimeout(() => {
          left.delete(card.id);
          say();
        }, READ_MS);
        left.set(card.id, { answer, opens });
      }
      sending = own(now);
      say();
    });
    return () => {
      for (const card of left.keys()) letGo(card);
      stop();
    };
  };
