// The types Klådler sees for `visual-companion/session-view`. Klådler's stricter tsconfig doesn't check vc's web
// source, so these are its whole view of it; session-view.tsx and chat-slot.ts must keep matching it.
import type { Card, CardAnswer, EffortLevel, ModelOption, SubagentInfo, UsageInfo } from "@kladler/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";

/** The part of the session's reduced state that Klådler's window reads; vc's `State` holds more. */
export declare interface SessionState {
  connected: boolean;
  /** Several reconnects in a row failed: the session's process has likely stopped. */
  unreachable: boolean;
  busy: boolean;
  stopped: boolean;
  cards: readonly Card[];
  /** Screens waiting for the user. */
  inbox: readonly unknown[];
  context: { cwd: string } | null;
  /** Tokens, estimated spend and the plan's rate-limit readings, from the session's `usage` messages. */
  usage: UsageInfo;
  /** The model, effort and mode in effect, and the models it can switch to; null until the session reports them. */
  settings: SessionSettings | null;
}

/** vc's SessionSettings: what the session menu shows and changes. */
export declare interface SessionSettings {
  model: string | null;
  effort: EffortLevel | null;
  mode: string | null;
  models: ModelOption[];
}

/** A change to the session's model, effort or mode; it applies from Claude's next reply. */
export type SettingMsg =
  | { type: "set-model"; model: string | null }
  | { type: "set-effort"; effort: EffortLevel | null }
  | { type: "set-mode"; mode: string };

/** A window's connection to its session and the state reduced from it. */
export declare interface Session {
  open(): void;
  close(): void;
  /** `send` posts a user message, as if typed in the session's chat, or changes the session's settings. */
  send(m: { type: "send"; text: string } | SettingMsg): void;
  subscribe(fn: () => void): () => void;
  /** A new object on every change. */
  getSnapshot(): { state: SessionState };
}
/** Session `id`'s connection, as Klådler's main process numbers them; its first session without one. */
export declare function createSession(id?: string): Session;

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

/** One of the session's keys, as the user bound it: "Back to CLI", group "App", keys "⇧⌘E". */
export declare interface SessionShortcut {
  group: string;
  name: string;
  keys: string;
}

/** The session view's keys (its app hotkeys with the user's rebindings, then the pane's under "Pane"). */
export declare function sessionShortcuts(): SessionShortcut[];
