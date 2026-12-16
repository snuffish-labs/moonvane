import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";
import type { Card, CardAnswer, QuestionCard } from "@kladler/core/protocol";

/** A pasted image waiting to go with the next message. */
export type SlotAttachment = { id: string; mimeType: string; data: string };

/**
 * What vc's view hands Klådler's chat column (plan 0d4c2c2). vc still lays out the window until 0d4d, so it keeps
 * what other parts of the view share (the draft and images the screen's Send also takes, subagents) and Klådler
 * renders the conversation, its cards and the message box. `session-view.api.d.ts` repeats this for Klådler.
 */
export interface ChatSlotProps {
  /** The drawer's top: folder, menu and status. Undefined on the phone. */
  header: ReactNode;
  messages: readonly UIMessage[];
  busy: boolean;
  /** Busy, and no card or screen is waiting on the user: the Working line shows. */
  working: boolean;
  /** The session takes input; false while it's connecting or stopped. */
  live: boolean;
  draft: string;
  setDraft: (text: string) => void;
  /** Sends the draft: a message with the images, a `!` command, or the waiting screen's answer. */
  send: (text: string) => void;
  stop: () => void;
  /** Rewinds to just before one of the user's messages; undefined while a turn runs or the view is read-only. */
  rewind: ((message: UIMessage) => void) | undefined;
  commands: { name: string; description: string; argumentHint: string }[];
  /** The user's sent messages, oldest first, for Arrow Up. */
  history: string[];
  attachments: SlotAttachment[];
  attach: (files: File[]) => void;
  removeAttachment: (id: string) => void;
  /** Changes when the box should take focus (⌘L, after a quote). */
  focusSignal: number;
  /** An empty chat's starter chips: a label, and what it puts in the box. */
  starters: [string, string][];
  /** The session's open cards, oldest first. */
  cards: readonly Card[];
  answer: (id: string, answer: CardAnswer) => void;
  /** vc's question prompt, beside the chat over the stage, until Klådler's question card replaces it (0d4c3b). */
  question: (card: QuestionCard) => ReactNode;
  subagents: ReactNode;
}

export type ChatSlot = (props: ChatSlotProps) => ReactNode;
