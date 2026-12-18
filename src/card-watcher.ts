// Klådler: the main process's view of a session's open cards, over the port of the utilityProcess it runs in.

import {
  type AnswerMsg,
  answerMsgOf,
  type Card,
  type CardOutcome,
  hostMsgOf,
  type MainMsg,
  type ScreenOutcome,
  type WaitingScreen,
} from "@kladler/core/protocol";

export { answerMsgOf };

/** A vc screen waiting for the user's pick, as Needs you holds it beside the cards. */
export type ScreenAsk = WaitingScreen & { kind: "screen" };
/** Whatever waits on the user in a session: a card it answers in Klådler, or a screen it answers in vc's stage. */
export type Ask = Card | ScreenAsk;

/** The part of a session's utilityProcess the watcher uses: Electron's `UtilityProcess` and a test fake both fit. */
export type CardPort = {
  postMessage(msg: MainMsg): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: () => void): unknown;
};

/**
 * How an ask left: a card's answer or why it was cancelled, a screen's status and picks, "ended" when its session's
 * process ended with it still open, or undefined when the session didn't say (a list that no longer has it).
 */
export type Closing = CardOutcome | ScreenOutcome | "ended" | undefined;

export type CardEvents = {
  /** A card or screen opened that this watcher had not seen (the first list's count too). */
  opened(ask: Ask): void;
  /** A card was answered here or in the window, or denied by the session; or a screen closed. */
  closed(id: string, how: Closing): void;
  /** How many cards are open now, after each change. */
  count?(n: number): void;
};

/**
 * Follows the open cards of one session (plan 0d2). The session counts main as a tab, so a hidden or closed window
 * does not end its cards; when the process exits, every card closes.
 */
export class CardWatcher {
  private open = new Map<string, Card>();
  private screens = new Map<string, ScreenAsk>();

  constructor(
    private port: CardPort,
    private events: CardEvents,
    private onBadMessage: (data: unknown) => void,
  ) {
    port.on("message", (data) => this.onMessage(data));
    port.on("exit", () => {
      for (const id of [...this.open.keys()]) this.remove(id, "ended");
      for (const id of [...this.screens.keys()]) this.removeScreen(id, "ended");
    });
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
    this.port.postMessage(msg);
    return true;
  }

  private onMessage(data: unknown): void {
    const msg = hostMsgOf(data);
    if (!msg) this.onBadMessage(data);
    else if (msg.type === "cards") this.reset(msg.cards);
    else if (msg.type === "card") this.add(msg.card);
    else if (msg.type === "card-closed") this.remove(msg.id, msg.outcome);
    else if (msg.type === "screens") this.resetScreens(msg.screens);
    else if (msg.type === "screen") this.addScreen(msg.screen);
    else if (msg.type === "screen-closed") this.removeScreen(msg.id, msg.outcome);
  }

  /** As for cards: the list is the whole set. */
  private resetScreens(screens: WaitingScreen[]): void {
    const ids = new Set(screens.map((s) => s.id));
    for (const id of [...this.screens.keys()]) if (!ids.has(id)) this.removeScreen(id);
    for (const s of screens) this.addScreen(s);
  }

  /** A screen updated in place comes again under its id: the first stays. */
  private addScreen(screen: WaitingScreen): void {
    if (this.screens.has(screen.id)) return;
    const ask: ScreenAsk = { ...screen, kind: "screen" };
    this.screens.set(screen.id, ask);
    this.events.opened(ask);
  }

  private removeScreen(id: string, how?: ScreenOutcome | "ended"): void {
    if (this.screens.delete(id)) this.events.closed(id, how);
  }

  /** A list is the whole set: cards it lacks closed meanwhile. */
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

  private remove(id: string, how?: CardOutcome | "ended"): void {
    if (!this.open.delete(id)) return;
    this.events.closed(id, how);
    this.events.count?.(this.open.size);
  }
}
