// Klådler: the main process's own connection to vc, which keeps the open cards and answers them.

import type { AnswerMsg, Card, CardServerMsg } from "./vc-protocol.js";

/** The part of a WebSocket the watcher uses: `ws`'s client and a test fake both fit. */
export type CardSocket = {
  send(data: string): void;
  close(): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "close", fn: () => void): unknown;
};

export type CardEvents = {
  /** A card opened that this watcher had not seen (a hello's cards count too). */
  opened(card: Card): void;
  /** A card was answered here or in the window, or denied by the server. */
  closed(id: string): void;
  /** How many cards are open now, after each change. */
  count?(n: number): void;
};

/**
 * Follows `hello`, `card` and `card-closed` on one socket. vc counts the socket as a tab, so while it is
 * open a hidden or minimised window does not end the open cards (`tab-lost` waits for the last tab).
 */
export class CardWatcher {
  private open = new Map<string, Card>();

  constructor(
    private socket: CardSocket,
    private events: CardEvents,
  ) {
    socket.on("message", (data) => this.onMessage(data));
    socket.on("close", () => this.reset([]));
  }

  get cards(): Card[] {
    return [...this.open.values()];
  }

  card(id: string): Card | undefined {
    return this.open.get(id);
  }

  /** Sends an answer for an open card; false when the card is gone (answered elsewhere first). */
  answer(msg: AnswerMsg): boolean {
    if (!this.open.has(msg.id)) return false;
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  close(): void {
    this.socket.close();
  }

  private onMessage(data: unknown): void {
    let msg: CardServerMsg;
    try {
      msg = JSON.parse(String(data)) as CardServerMsg;
    } catch {
      return;
    }
    if (msg.type === "hello" && "cards" in msg) this.reset(msg.cards);
    else if (msg.type === "card" && "card" in msg) this.add(msg.card);
    else if (msg.type === "card-closed" && "id" in msg) this.remove(msg.id);
  }

  /** A hello is the whole list: cards it lacks closed while we were away. */
  private reset(cards: Card[]): void {
    const ids = new Set(cards.map((c) => c.id));
    for (const id of [...this.open.keys()]) if (!ids.has(id)) this.remove(id);
    for (const c of cards) this.add(c);
  }

  private add(card: Card): void {
    if (this.open.has(card.id)) return;
    this.open.set(card.id, card);
    this.events.opened(card);
    this.events.count?.(this.open.size);
  }

  private remove(id: string): void {
    if (!this.open.delete(id)) return;
    this.events.closed(id);
    this.events.count?.(this.open.size);
  }
}
