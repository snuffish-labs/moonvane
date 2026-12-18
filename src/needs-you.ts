// Klådler: the Needs you queue (plan step 4). Every card and waiting screen across all sessions, in the order
// Settings asks for. Driven by parsed `HostMsg`s from `Sessions`; no Electron import, so Vitest runs it in plain Node.

import type { AnswerMsg, Card, CardOutcome, HostMsg, ScreenOutcome, WaitingScreen } from "@kladler/core/protocol";

/** A vc screen waiting for the user's pick, as Needs you holds it beside the cards. */
export type ScreenAsk = WaitingScreen & { kind: "screen" };
/** Whatever waits on the user in a session: a card it answers in Klådler, or a screen it answers in vc's stage. */
export type Ask = Card | ScreenAsk;

/**
 * How an ask left: a card's answer or why it was cancelled, a screen's status and picks, "ended" when its session's
 * process ended with it still open, or undefined when the session didn't say (a list that no longer has it).
 */
export type Closing = CardOutcome | ScreenOutcome | "ended" | undefined;

/**
 * One card or screen waiting on the user, the session it blocks, and since when (ms since the epoch): when a card
 * joined the queue, or when a screen opened in vc.
 */
export type Waiting = { sessionId: string; card: Ask; since: number };

type Held = { item: Waiting; msg: AnswerMsg; timer: ReturnType<typeof setTimeout> };

/**
 * Least sure first (docs/design/README.md): only a screen says how sure Claude is. A question, an approval or a
 * screen with no confidence counts as "medium", so neither jumps ahead of an unsure screen nor waits behind a sure one.
 */
const SURENESS = { low: 0, medium: 1, high: 2 } as const;
const sureness = (w: Waiting) => SURENESS[(w.card.kind === "screen" && w.card.confidence) || "medium"];

/** How the queue is counted and sorted (Settings › Needs you & alerts), read at each change. */
export type QueueRules = {
  /** How long an answer from the window waits in the outbox, in ms: the Undo window. */
  outboxMs: number;
  /** Whether a screen waiting for a pick counts: in the queue, the badge and the alerts. */
  screens: boolean;
  /** Least sure first, then oldest (the README's order), or oldest first. */
  order: "least-sure" | "oldest";
};

const inOrder = (items: readonly Waiting[], order: QueueRules["order"]) =>
  [...items].sort((a, b) => (order === "least-sure" ? sureness(a) - sureness(b) : 0) || a.since - b.since);

export type NeedsYouEvents = {
  /** A card joined the queue. `first` when the queue was empty before it: the one time the Dock bounces. */
  opened(item: Waiting, first: boolean): void;
  /** A card left the queue: answered here or in the window, denied by its session, or its process ended. */
  closed(item: Waiting): void;
  /**
   * A card that counted was done with, and how: its answer, why it was cancelled, "ended" when its session ended
   * first, or undefined when its session didn't say. Not for a card that only stopped counting (Settings' Screens to review): that one still waits.
   */
  left(item: Waiting, how: Closing): void;
  /** After each change: the cards still waiting (least sure first, then oldest), and the answered ones in the outbox. */
  changed(waiting: readonly Waiting[], sending: readonly Waiting[]): void;
};

/**
 * Tracks every session's open cards and waiting screens in one queue from parsed `HostMsg`s. When a session exits or
 * restarts under the same id, `onSessionEnded` closes its open items as `"ended"`. An answer from the window waits in
 * an outbox first (`outboxMs`); its card stays open in its session until then, and leaving the queue (answered in the
 * chat, its session ended) takes the held answer with it.
 */
export class NeedsYou {
  private items: Waiting[] = [];
  /** The queue as the window last heard it, so `recount` can tell what a setting change added or took away. */
  private counted: readonly Waiting[] = [];
  /** Answers in the outbox, by card id, oldest first. */
  private held = new Map<string, Held>();

  /**
   * `sendAnswer`: forwards an answer to `sessionId`'s active host; returns false if the session can't take it.
   * `rules`: Settings' Undo window, Screens to review and Order. The outbox (docs/design/README.md, "Needs you") lets
   * Undo take an answer back; main holds it, not the window, so quitting or closing can't lose it. Read at each
   * change, so a new setting applies to the next answer, or at once after `recount`.
   */
  constructor(
    private events: NeedsYouEvents,
    private sendAnswer: (sessionId: string, msg: AnswerMsg) => boolean,
    private rules: () => QueueRules,
  ) {}

  /** Applies a parsed host message for `sessionId`: card and screen updates join or leave the queue; others are ignored. */
  onHostMessage(sessionId: string, msg: HostMsg): void {
    if (msg.type === "cards") this.resetCards(sessionId, msg.cards);
    else if (msg.type === "card") this.addCard(sessionId, msg.card);
    else if (msg.type === "card-closed") this.remove(sessionId, msg.id, false, msg.outcome);
    else if (msg.type === "screens") this.resetScreens(sessionId, msg.screens);
    else if (msg.type === "screen") this.addScreen(sessionId, msg.screen);
    else if (msg.type === "screen-closed") this.remove(sessionId, msg.id, true, msg.outcome);
  }

  /** Closes every open card and screen of `sessionId` as `"ended"` when its process exits or is replaced. */
  onSessionEnded(sessionId: string): void {
    for (const item of this.items.filter((w) => w.sessionId === sessionId)) {
      this.removeItem(item, "ended");
    }
  }

  /** The cards still waiting, in the settings' order: the queue less the answers in the outbox and what doesn't count. */
  get waiting(): readonly Waiting[] {
    const { screens, order } = this.rules();
    const counted = this.items.filter((w) => !this.held.has(w.card.id) && (screens || w.card.kind !== "screen"));
    return inOrder(counted, order);
  }

  /**
   * After a setting changed what counts or its order: cards that stopped counting close as if they left, and cards
   * that started counting alert as if they just arrived.
   */
  recount(): void {
    const before = this.counted;
    const now = this.waiting;
    for (const item of before) if (!now.includes(item)) this.events.closed(item);
    let first = before.length === 0;
    for (const item of now)
      if (!before.includes(item)) {
        this.events.opened(item, first);
        first = false;
      }
    this.changed();
  }

  /** The answered cards in the outbox, oldest answer first. */
  get sending(): readonly Waiting[] {
    return [...this.held.values()].map((h) => h.item);
  }

  card(sessionId: string, cardId: string): Card | undefined {
    const item = this.items.find((w) => w.sessionId === sessionId && w.card.id === cardId && w.card.kind !== "screen");
    return item && item.card.kind !== "screen" ? item.card : undefined;
  }

  /** ⌘J: the waiting card after `cardId`, round to the first; the first when `cardId` is not given or gone. */
  next(cardId?: string): Waiting | undefined {
    const waiting = this.waiting;
    const i = cardId === undefined ? -1 : waiting.findIndex((w) => w.card.id === cardId);
    return waiting[(i + 1) % waiting.length];
  }

  /** Sends an answer to the card's session now; false when the card is gone (answered elsewhere first). */
  answer(sessionId: string, msg: AnswerMsg): boolean {
    if (!this.card(sessionId, msg.id)) return false;
    return this.sendAnswer(sessionId, msg);
  }

  /**
   * Puts an answer in the outbox and says how long it waits there, in ms; null when its card no longer waits. With no
   * wait it still passes through the outbox, so the card folds at once and a second answer to it is refused.
   */
  hold(sessionId: string, msg: AnswerMsg): number | null {
    const item = this.items.find((w) => w.sessionId === sessionId && w.card.id === msg.id && w.card.kind !== "screen");
    if (!item || this.held.has(msg.id)) return null;
    const wait = this.rules().outboxMs;
    this.held.set(msg.id, { item, msg, timer: setTimeout(() => this.send(msg.id), wait) });
    this.changed();
    return wait;
  }

  /** Takes an answer back out of the outbox; false when it has left already. */
  undo(cardId: string): boolean {
    const h = this.held.get(cardId);
    if (!h) return false;
    clearTimeout(h.timer);
    this.held.delete(cardId);
    this.changed();
    return true;
  }

  /**
   * Sends the held answers now, every session's for quitting or one session's (`sessionId`) for archiving it, and
   * resolves once their cards have closed or `waitMs` has passed: a session stopped before it reads its answer would
   * deny the card instead.
   */
  flush(waitMs: number, sessionId?: string): Promise<void> {
    const ids = [...this.held]
      .filter(([, h]) => sessionId === undefined || h.item.sessionId === sessionId)
      .map(([id]) => id);
    for (const id of ids) this.send(id);
    const open = () => ids.some((id) => this.items.some((w) => w.card.id === id));
    if (!open()) return Promise.resolve();
    return new Promise((resolve) => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (open() && Date.now() - started < waitMs) return;
        clearInterval(poll);
        resolve();
      }, 50);
    });
  }

  private send(cardId: string): void {
    const h = this.held.get(cardId);
    if (!h) return;
    clearTimeout(h.timer);
    this.held.delete(cardId);
    // The card is open (leaving the queue drops its held answer), so its session takes the answer and closes it.
    this.answer(h.item.sessionId, h.msg);
    this.changed();
  }

  /** A list is the whole set: cards it lacks closed meanwhile. */
  private resetCards(sessionId: string, cards: readonly Card[]): void {
    const ids = new Set(cards.map((c) => c.id));
    for (const item of this.items.filter((w) => w.sessionId === sessionId && w.card.kind !== "screen")) {
      if (!ids.has(item.card.id)) this.removeItem(item, undefined);
    }
    for (const card of cards) this.addCard(sessionId, card);
  }

  private addCard(sessionId: string, card: Card): void {
    if (this.items.some((w) => w.sessionId === sessionId && w.card.kind !== "screen" && w.card.id === card.id)) {
      return;
    }
    this.add({ sessionId, card, since: Date.now() });
  }

  /** As for cards: the list is the whole set. */
  private resetScreens(sessionId: string, screens: readonly WaitingScreen[]): void {
    const ids = new Set(screens.map((s) => s.id));
    for (const item of this.items.filter((w) => w.sessionId === sessionId && w.card.kind === "screen")) {
      if (!ids.has(item.card.id)) this.removeItem(item, undefined);
    }
    for (const screen of screens) this.addScreen(sessionId, screen);
  }

  /** A screen updated in place comes again under its id: the first stays. */
  private addScreen(sessionId: string, screen: WaitingScreen): void {
    if (this.items.some((w) => w.sessionId === sessionId && w.card.kind === "screen" && w.card.id === screen.id)) {
      return;
    }
    const ask: ScreenAsk = { ...screen, kind: "screen" };
    this.add({ sessionId, card: ask, since: screen.openedAt });
  }

  private add(item: Waiting): void {
    const first = this.waiting.length === 0;
    this.items = [...this.items, item];
    // A screen that doesn't count is still followed, so it can count again, but it never alerts.
    if (this.waiting.includes(item)) this.events.opened(item, first);
    this.changed();
  }

  private remove(sessionId: string, id: string, screen: boolean, how: Closing): void {
    const item = this.items.find(
      (w) => w.sessionId === sessionId && (w.card.kind === "screen") === screen && w.card.id === id,
    );
    if (item) this.removeItem(item, how);
  }

  private removeItem(item: Waiting, how: Closing): void {
    const counted = this.rules().screens || item.card.kind !== "screen";
    this.items = this.items.filter((w) => w !== item);
    const h = this.held.get(item.card.id);
    if (h && h.item === item) {
      clearTimeout(h.timer);
      this.held.delete(item.card.id);
    }
    this.events.closed(item);
    if (counted) this.events.left(item, how);
    this.changed();
  }

  private changed(): void {
    this.counted = this.waiting;
    this.events.changed(this.counted, this.sending);
  }
}
