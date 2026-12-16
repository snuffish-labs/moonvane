// Klådler: the Needs you queue (plan step 4). Every card that waits on the user, across all sessions, in the order
// it came. No Electron import here, so Vitest runs it in plain Node.

import type { AnswerMsg, Card } from "@kladler/core/protocol";
import { type CardPort, CardWatcher } from "./card-watcher.js";

/** One card waiting on the user, and the session it blocks. */
export type Waiting = { sessionId: string; card: Card };

export type NeedsYouEvents = {
  /** A card joined the queue. `first` when the queue was empty before it: the one time the Dock bounces. */
  opened(item: Waiting, first: boolean): void;
  /** A card left the queue: answered here or in the window, denied by its session, or its process ended. */
  closed(item: Waiting): void;
  /** The whole queue, oldest first, after each change. */
  changed(queue: readonly Waiting[]): void;
};

/**
 * Follows each session's cards through its own CardWatcher and keeps one queue of them. A session is watched again
 * when it restarts under the same id, and the old process's cards and messages no longer count.
 */
export class NeedsYou {
  private items: Waiting[] = [];
  private watchers = new Map<string, CardWatcher>();

  constructor(
    private events: NeedsYouEvents,
    private onBadMessage: (sessionId: string, data: unknown) => void,
  ) {}

  /** Starts following a session's process. Call it before the process's first message: it posts its cards then. */
  watch(sessionId: string, port: CardPort): void {
    this.drop(sessionId);
    const watcher: CardWatcher = new CardWatcher(
      port,
      {
        opened: (card) => this.current(sessionId, watcher) && this.add({ sessionId, card }),
        closed: (id) => this.current(sessionId, watcher) && this.remove(sessionId, id),
      },
      (data) => this.current(sessionId, watcher) && this.onBadMessage(sessionId, data),
    );
    this.watchers.set(sessionId, watcher);
  }

  get queue(): readonly Waiting[] {
    return this.items;
  }

  card(sessionId: string, cardId: string): Card | undefined {
    return this.watchers.get(sessionId)?.card(cardId);
  }

  /** ⌘J: the card after `cardId` in the queue, round to the oldest; the oldest when `cardId` is not given or gone. */
  next(cardId?: string): Waiting | undefined {
    const i = cardId === undefined ? -1 : this.items.findIndex((w) => w.card.id === cardId);
    return this.items[(i + 1) % this.items.length];
  }

  /** Sends an answer to the card's session; false when the card is gone (answered elsewhere first). */
  answer(sessionId: string, msg: AnswerMsg): boolean {
    return this.watchers.get(sessionId)?.answer(msg) ?? false;
  }

  private current(sessionId: string, watcher: CardWatcher): boolean {
    return this.watchers.get(sessionId) === watcher;
  }

  /** A replaced process's cards leave at once: its session no longer waits on them. */
  private drop(sessionId: string): void {
    if (!this.watchers.delete(sessionId)) return;
    for (const w of this.items.filter((w) => w.sessionId === sessionId)) this.remove(sessionId, w.card.id);
  }

  private add(item: Waiting): void {
    const first = this.items.length === 0;
    this.items = [...this.items, item];
    this.events.opened(item, first);
    this.events.changed(this.items);
  }

  private remove(sessionId: string, cardId: string): void {
    const item = this.items.find((w) => w.sessionId === sessionId && w.card.id === cardId);
    if (!item) return;
    this.items = this.items.filter((w) => w !== item);
    this.events.closed(item);
    this.events.changed(this.items);
  }
}
