// Klådler: what the preload gives the page (`window.kladler`). Types only: the sandboxed preload is CommonJS and can
// import nothing at run time, so the channel names are written in preload.cts and main.ts alike.

import type { AnswerMsg } from "@kladler/core/protocol";
import type { Waiting } from "./needs-you.js";

/** The Needs you queue across sessions (plan step 4), for the window's queue view and ⌘J. */
export type NeedsYouBridge = {
  /** Calls `fn` with the queue now, then after each change, until the returned function is called. */
  onQueue(fn: (queue: Waiting[]) => void): () => void;
  /** Answers a card in its session; false when the card is gone (answered elsewhere first). */
  answer(sessionId: string, msg: AnswerMsg): Promise<boolean>;
  /** ⌘J: the card after `cardId` (the oldest without one), or null when nothing waits. */
  next(cardId?: string): Promise<{ sessionId: string; cardId: string } | null>;
};

export type KladlerBridge = {
  /** Asks main for a port to the session; it arrives as a window message (`kladler:session-port`). */
  connect(): void;
  needsYou: NeedsYouBridge;
};
