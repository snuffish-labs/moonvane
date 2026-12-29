import type { Ask, Sending } from "../../src/shared/cards.js";

/** `card` as answered in Needs you, which sends the answer in eight seconds. */
export const sending = (card: Ask, answer: Partial<Sending> = {}): Sending => ({
  ...{ sessionId: "s1", card, since: 0, outcome: "answered", said: null, until: Date.now() + 8000 },
  ...answer,
});

/** What Needs you holds, by the ids of the cards you answered there. */
export const held = (...ids: string[]): ReadonlyMap<string, Sending> =>
  new Map(ids.map((id) => [id, sending({ id, kind: "compact" })]));
