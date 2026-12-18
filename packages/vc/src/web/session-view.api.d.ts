// The types Klådler sees for `visual-companion/session-view`. Klådler's stricter tsconfig doesn't check vc's web
// source, so these are its whole view of it; session-view.tsx and chat-slot.ts must keep matching it.
import type { Card, CardAnswer, SubagentInfo } from "@kladler/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";
import type { Session } from "./session.api.js";

export type { Session, SessionSettings, SessionState, SettingMsg } from "./session.api.js";
export { createSession } from "./session.api.js";
export type { SessionShortcut } from "./shortcuts.api.js";
export { sessionShortcuts } from "./shortcuts.api.js";

/** A pasted image waiting to go with the next message. */
export declare interface SlotAttachment {
  id: string;
  mimeType: string;
  data: string;
}

/** What vc's view hands Klådler's chat column; see chat-slot.ts. */
export declare interface ChatSlotProps {
  messages: readonly UIMessage[];
  busy: boolean;
  working: boolean;
  live: boolean;
  draft: string;
  setDraft: (text: string) => void;
  send: (text: string) => void;
  stop: () => void;
  rewind: ((message: UIMessage) => void) | undefined;
  commands: { name: string; description: string; argumentHint: string }[];
  history: string[];
  /** Messages sent while Claude works, oldest first: they go once the turn ends, and show until then. */
  queued: readonly { id: string; text: string }[];
  attachments: SlotAttachment[];
  attach: (files: File[]) => void;
  removeAttachment: (id: string) => void;
  replaceAttachment: (id: string, file: File) => void;
  focusSignal: number;
  starters: [string, string][];
  cards: readonly Card[];
  answer: (id: string, answer: CardAnswer) => void;
  subagents: SubagentSlot;
}

/** The session's subagents for Klådler's bar and panel; see chat-slot.ts. */
export declare interface SubagentSlot {
  list: readonly SubagentInfo[];
  stop: ((id: string) => void) | undefined;
  note: (id: string, text: string, pins: number[]) => void;
  noteSent: { id: string; n: number } | null;
  overlay: (children: ReactNode) => ReactNode;
}

/** What vc's view hands Klådler's starting state; see chat-slot.ts. */
export declare interface StartingSlotProps {
  failed: boolean;
  connected: boolean;
  projectSettings: boolean | null;
  ready: boolean;
  context: string;
  error: string | null;
  sessionKey: string;
}

/** A mounted session view. */
export declare interface SessionViewHandle {
  /** A hidden view stays mounted, its screens and Live loaded, but takes no keys and raises no alerts. */
  show(visible: boolean): void;
  /**
   * Opens Back to CLI's confirmation, as the view's ⇧⌘E does (the session menu's Back to CLI); throws why when the
   * session has stopped or was handed over, where ⇧⌘E is off.
   */
  backToCli(): void;
  unmount(): void;
}

/** Mounts shown. */
export declare function mountSessionView(
  el: HTMLElement,
  session: Session,
  chat: (props: ChatSlotProps) => ReactNode,
  starting: (props: StartingSlotProps) => ReactNode,
): SessionViewHandle;
