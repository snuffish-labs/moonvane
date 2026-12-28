import { cardsOf, type Waiting } from "../../shared/cards.js";
import { bridge } from "../bridge.js";
import type { WatchWaits } from "../chat/ChatColumn.js";

/** Since when each card of session `id` waits, and which are held in Needs you. */
export const waitsOf =
  (id: string): WatchWaits =>
  (fn) =>
    bridge().needsYou.onQueue((waiting, sending) => {
      const own = (cards: readonly Waiting[]) => cards.filter((w) => w.sessionId === id);
      fn(new Map(own(cardsOf(waiting)).map((w) => [w.card.id, w.since])), new Set(own(sending).map((w) => w.card.id)));
    });
