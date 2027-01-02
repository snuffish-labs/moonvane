// Shared native MoonVane session view & shortcut types (replacing visual-companion/session-view).

import type {
  Card,
  CardAnswer,
  EffortLevel,
  McpServerInfo,
  ModelOption,
  Noted,
  ProviderId,
  SubagentInfo,
  UsageInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";
import type { RewindFiles } from "../chat/RewindFiles.js";

/** A pasted image waiting to go with the next message. */
export type SlotAttachment = { id: string; mimeType: string; data: string };

/** A session's MCP servers. */
export interface McpState {
  /** Null until Claude Code says which there are. */
  servers: readonly McpServerInfo[] | null;
  /** What one answered to what you last asked of it: why it refused, or a page to sign in on. */
  said: { name: string; error: string } | { name: string; page: string } | null;
}

/** What the window asks of a session's MCP servers. */
export type McpAsk =
  | { type: "mcp-refresh" }
  | { type: "mcp-retry"; name: string }
  | { type: "mcp-start"; name: string }
  | { type: "mcp-turn"; name: string; on: boolean }
  | { type: "mcp-sign-in"; name: string };

/** The session's subagents, for the chat's receipts and the panel. */
export interface SubagentSlot {
  list: readonly SubagentInfo[];
  stop: ((id: string) => void) | undefined;
  note: (id: string, text: string, pins: number[]) => void;
  noteSent: { id: string; n: number } | null;
  /** What the pane beside the chat shows: every agent, or the one with this id; null while it is closed. */
  shown: { id: string | null } | null;
  show: (shown: { id: string | null } | null) => void;
  /** Draws the pane in its place. */
  pane: (children: ReactNode) => ReactNode;
}

/** Questions on the side, whose answers stay out of the conversation (plan LD13). */
export interface AsideSlot {
  /** Asks `question`, or with none opens the place to write one. False while Claude still answers the one before. */
  ask: (question: string) => boolean;
  /** Claude still answers one. */
  waits: boolean;
  /** The last one with its answer, over the message box; null while it is closed or stands beside the chat. */
  card: ReactNode;
  /** Closes that card; false when there is none. */
  close: () => boolean;
}

/** Props passed to MoonVane's ChatColumn. */
export interface ChatSlotProps {
  /** The session's provider backend; absent defaults to Claude. */
  provider?: ProviderId | undefined;
  messages: readonly UIMessage[];
  busy: boolean;
  working: boolean;
  live: boolean;
  /** The session has said what it holds, so a chat without messages is an empty one. */
  loaded: boolean;
  /** The session is the shown one: not behind Review or another session, nor in a quiet pane. */
  visible: boolean;
  /** The session has ended. */
  stopped: boolean;
  /** The start stands over the chat, which takes no clicks or keys. */
  covered: boolean;
  /** What says that Claude Code starts, over the message box; what you send meanwhile waits. Null once it is ready. */
  starting: ReactNode;
  draft: string;
  setDraft: (text: string) => void;
  /** `answered`: what waits has its answer from Needs you, held there while it can be undone. */
  send: (text: string, answered?: boolean) => void;
  /** Sends without taking what stands in the message box. */
  sendBeside: (text: string, answered?: boolean) => void;
  stop: () => void;
  rewind: ((message: UIMessage, files?: readonly string[]) => void) | undefined;
  /** The files that changed since a message of yours, for a rewind to it. */
  rewindFiles?: RewindFiles | undefined;
  /** Removes the turn a message of yours began. */
  remove?: ((message: UIMessage) => void) | undefined;
  putBack?: (() => void) | undefined;
  commands: { name: string; description: string; argumentHint: string }[];
  history: string[];
  queued: readonly { id: string; text: string; held?: true | undefined }[];
  /** Null until Claude Code is ready: there is nobody to send one to. */
  sendQueuedNow: ((id: string) => void) | null;
  deleteQueued: (id: string) => void;
  /** Why an image, a request or a proposal's Start didn't go through, shown until the user does something else. */
  errors: readonly string[];
  attachments: SlotAttachment[];
  attach: (files: File[]) => void;
  removeAttachment: (id: string) => void;
  replaceAttachment: (id: string, file: File) => void;
  focusSignal: number;
  cards: readonly Card[];
  /** The surfaces Claude itself waits for in the turn that runs. */
  waitingSurfaces?: readonly string[];
  answer: (id: string, answer: CardAnswer) => void;
  subagents: SubagentSlot;
  /** What Claude set out to do and the choices it made, by the message each part came after. */
  checklist?: readonly Noted[];
  /** Left out where nothing can be asked on the side. */
  aside?: AsideSlot | undefined;
  /** `slot="inline"` surfaces and their answered pills, drawn in the conversation. */
  inlineSurfaces?: ReactNode;
}

export type ChatSlot = (props: ChatSlotProps) => ReactNode;

/** Draws what stands on the stage of a session that has no surfaces: a coordinator's overview. `tools` go in its head. */
export type StageSlot = (tools: ReactNode) => ReactNode;

/** How far the start is, drawn until Claude Code is ready. */
export interface StartingSlotProps {
  /** It stands over the whole view (`startCovers`), and not as a line over the message box. */
  covers: boolean;
  failed: boolean;
  connected: boolean;
  projectSettings: boolean | null;
  ready: boolean;
  context: string;
  error: string | null;
  sessionKey: string;
}

export type StartingSlot = (props: StartingSlotProps) => ReactNode;

/** Model, effort, and permission-mode switcher values reported by the session host. */
export type SessionSettings = {
  model: string | null;
  effort: EffortLevel | null;
  mode: string | null;
  /** The model that last answered since `model` was picked, by its full id: it can be another one. */
  answeredBy?: string;
  /** The mode Claude Code says it runs in, while that isn't `mode`. */
  runsIn?: string;
  models: ModelOption[];
  /** The session only reads, for good: its mode can't change. */
  readOnly: boolean;
  /** The session is a coordinator: no tool of its asks, so it has no mode. */
  coordinator?: true;
};

export type SettingMsg =
  | { type: "set-model"; model: string | null }
  | { type: "set-effort"; effort: EffortLevel | null }
  /** `own`: it is the user's own default, which a restart then reads again. */
  | { type: "set-mode"; mode: string; own?: true };

/** Minimal session state read by the sidebar's `rowStatus` / `statusOf`. */
export type SessionState = {
  connected: boolean;
  unreachable: boolean;
  cards: readonly Card[];
  /** Number of blocking DSL surfaces waiting for the user's reply. */
  waitingSurfaces: number;
  busy: boolean;
  stopped: boolean;
  usage: UsageInfo;
  settings: SessionSettings | null;
};
