// The types Klådler sees for `visual-companion/session`. Klådler's stricter tsconfig doesn't check vc's web
// source, so session.ts must keep matching it.
import type { Card, EffortLevel, ModelOption, UsageInfo } from "@kladler/core/protocol";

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
