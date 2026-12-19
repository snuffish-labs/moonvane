import type { Card, CardAnswer, SubagentInfo } from "@kladler/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";

/** A pasted image waiting to go with the next message. */
export type SlotAttachment = { id: string; mimeType: string; data: string };

/**
 * What vc's view hands Klådler's chat column (plan 0d4c2c2). vc still lays out the window until 0d4d, so it keeps
 * what other parts of the view share (the draft and images the screen's Send also takes) and Klådler renders the
 * conversation, its cards, the subagents and the message box. `session-view.api.d.ts` repeats this for Klådler.
 */
export interface ChatSlotProps {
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
  /** Messages sent while Claude works, oldest first: they go once the turn ends, and show until then. */
  queued: readonly { id: string; text: string }[];
  attachments: SlotAttachment[];
  attach: (files: File[]) => void;
  removeAttachment: (id: string) => void;
  /** Puts a new image in a pasted image's place, as Klådler's drawing on it does. */
  replaceAttachment: (id: string, file: File) => void;
  /** Changes when the box should take focus (⌘L, after a quote). */
  focusSignal: number;
  /** An empty chat's starter chips: a label, and what it puts in the box. */
  starters: [string, string][];
  /** The session's open cards, oldest first. */
  cards: readonly Card[];
  answer: (id: string, answer: CardAnswer) => void;
  subagents: SubagentSlot;
}

/** The session's subagents, for Klådler's bar and panel (plan M2 SM4). */
export interface SubagentSlot {
  /** In start order. */
  list: readonly SubagentInfo[];
  /** Stops one running subagent; Claude's turn goes on. Undefined while the session can't take it. */
  stop: ((id: string) => void) | undefined;
  /** A note to Claude about one subagent, quoting the steps numbered in `pins`. */
  note: (id: string, text: string, pins: number[]) => void;
  /** Bumped when a note reached Claude: that subagent's pins clear. */
  noteSent: { id: string; n: number } | null;
  /** Wraps the panel the column opens over the view, so the view's keys pause while it is open. */
  overlay: (children: ReactNode) => ReactNode;
}

export type ChatSlot = (props: ChatSlotProps) => ReactNode;

/** What vc's view hands Klådler's starting state, drawn over the view until Claude Code is ready. */
export interface StartingSlotProps {
  /** Starting, or Claude Code didn't start (`error` says why when the server knows). */
  failed: boolean;
  /** The checks so far: the session answered, it decided about the folder's project settings (true loads them),
   * and Claude Code started on the subscription. `ready` stays a moment before the view lifts. */
  connected: boolean;
  projectSettings: boolean | null;
  ready: boolean;
  /** "<cwd> · new session", "<cwd> · fork of <id>" or "<cwd> · session <id>". */
  context: string;
  error: string | null;
  /** The session's thread id: a new one is a new start. */
  sessionKey: string;
}

export type StartingSlot = (props: StartingSlotProps) => ReactNode;
