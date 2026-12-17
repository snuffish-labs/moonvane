// Klådler: the main process's view of a session's open cards, over the port of the utilityProcess it runs in.

import type {
  AnswerMsg,
  Card,
  CardAnswer,
  CardOutcome,
  HostMsg,
  MainMsg,
  ScreenOutcome,
  WaitingScreen,
} from "@kladler/core/protocol";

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

/** A turn's spend, in dollars: a positive, finite number, or not a message at all. */
function spentOf(usd: unknown): HostMsg | null {
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0 ? { type: "spent", usd } : null;
}

const CONFIDENCES: readonly unknown[] = ["high", "medium", "low", null];

/** A waiting screen from the session host, checked where it enters; null when it isn't one. */
function screenOf(v: unknown): WaitingScreen | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Record<string, unknown>;
  const { id, file, asker, confidence, openedAt } = s;
  if (typeof id !== "string" || typeof file !== "string" || typeof asker !== "string") return null;
  if (typeof openedAt !== "number" || !CONFIDENCES.includes(confidence)) return null;
  return { id, file, asker, confidence: confidence as WaitingScreen["confidence"], openedAt };
}

/** A list of waiting screens, or null when any of it isn't one. */
function screensOf(v: unknown): WaitingScreen[] | null {
  if (!Array.isArray(v)) return null;
  const screens = v.map(screenOf);
  return screens.every((s) => s !== null) ? (screens as WaitingScreen[]) : null;
}

/** A message about the screens that wait, checked where it enters; null when it isn't a whole one. */
function screenMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "screens") {
    const screens = screensOf(m.screens);
    return screens && { type: "screens", screens };
  }
  if (m.type === "screen") {
    const screen = screenOf(m.screen);
    return screen && { type: "screen", screen };
  }
  if (typeof m.id !== "string") return null;
  const outcome = screenOutcomeOf(m.outcome);
  return outcome ? { type: "screen-closed", id: m.id, outcome } : { type: "screen-closed", id: m.id };
}

const SCREEN_STATUSES: readonly unknown[] = ["sent", "superseded", "cancelled"];

/** A screen's outcome, or null when it isn't a whole one: the screen still closes, as one whose session ended. */
function screenOutcomeOf(v: unknown): ScreenOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const { status, choices } = v as Record<string, unknown>;
  if (!SCREEN_STATUSES.includes(status) || !Array.isArray(choices) || !choices.every((c) => typeof c === "string"))
    return null;
  return { status: status as ScreenOutcome["status"], choices };
}

/** A card's outcome, or null when it isn't one. The answer is the session's own, already checked against its card. */
function cardOutcomeOf(v: unknown): CardOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.cancelled === "string") return { cancelled: o.cancelled };
  if (typeof o.answer === "object" && o.answer !== null) return { answer: o.answer as CardAnswer };
  return null;
}

/** A card message: all open cards, one opened, or one closed; null when its fields are wrong. */
function cardMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "cards") return Array.isArray(m.cards) ? { type: "cards", cards: m.cards as Card[] } : null;
  if (m.type === "card")
    return typeof m.card === "object" && m.card !== null ? { type: "card", card: m.card as Card } : null;
  if (typeof m.id !== "string") return null;
  const outcome = cardOutcomeOf(m.outcome);
  return outcome ? { type: "card-closed", id: m.id, outcome } : { type: "card-closed", id: m.id };
}

/** A message from the session host, checked where it enters; null for anything else. */
export function hostMsgOf(data: unknown): HostMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type === "cards" || m.type === "card" || m.type === "card-closed") return cardMsgOf(m);
  if (m.type === "screens" || m.type === "screen" || m.type === "screen-closed") return screenMsgOf(m);
  if (m.type === "ready") return { type: "ready" };
  if (m.type === "session" && typeof m.id === "string") return { type: "session", id: m.id };
  if (m.type === "turn" || m.type === "idle" || m.type === "phase-done") return { type: m.type };
  if (m.type === "spent") return spentOf(m.usd);
  if (m.type === "trust" && typeof m.cwd === "string" && typeof m.fingerprint === "string") {
    return { type: "trust", cwd: m.cwd, fingerprint: m.fingerprint };
  }
  return null;
}

/**
 * An answer from the window, checked where it enters main: its shape only. The session checks the answer against its
 * card, as it does for any tab's.
 */
export function answerMsgOf(data: unknown): AnswerMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "answer" || typeof m.id !== "string" || typeof m.answer !== "object" || m.answer === null) return null;
  return { type: "answer", id: m.id, answer: m.answer as AnswerMsg["answer"] };
}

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
