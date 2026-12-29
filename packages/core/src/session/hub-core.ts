import type { McpServers } from "../agent/mcp.js";
import type { Transcript } from "../conversation/transcript.js";
import type { Aside, EffortLevel, ImageInput, ModelOption, PermissionMode } from "../protocol.js";
import type { Clock } from "../runtime/lifecycle.js";
import type { AuthState } from "./agent-status.js";

export type ErrorMsg = { type: "error"; message: string };

export type SessionClient<TMsg = ErrorMsg> = { send: (msg: TMsg) => void };

/** The running query's switcher controls (Agent.control). Each rejects when the SDK refuses. */
export type SessionControl = {
  setModel: (model: string | null) => Promise<void>;
  /** Resolves with the mode now in effect. */
  setMode: (mode: PermissionMode) => Promise<string>;
  setEffort: (effort: EffortLevel | null) => Promise<void>;
  models: () => Promise<ModelOption[]>;
};

export type SessionAgent = {
  /** Model, mode and effort switching; absent on agents that cannot switch. */
  control?: SessionControl;
  /** `composed`: MoonVane wrote the text, so nothing in it is a command or a file to attach. */
  send: (text: string, runId?: string, images?: ImageInput[], uuid?: string, composed?: boolean) => void;
  /** Sends a message into the running turn, which Claude reads at its next step; absent on agents that cannot. */
  steer?: (text: string, images: ImageInput[], uuid: string) => Promise<void>;
  /** Adds a message to the conversation without starting a turn. */
  append?: (text: string, uuid?: string) => void;
  interrupt: () => Promise<void>;
  /** Stops one subagent by its task id (D5); absent on agents that cannot. */
  stopTask?: (taskId: string) => Promise<void>;
  /** The user's MCP servers; absent on agents without them. */
  mcp?: Pick<McpServers, "refresh" | "retry" | "start" | "turn" | "signIn">;
  /** Answers a question beside the conversation, which keeps neither; absent on agents that cannot. */
  aside?: (question: string, history: Aside[], signal: AbortSignal) => Promise<{ text: string; unfinished: boolean }>;
  /** Reads again how full the context is and what fills it; absent on agents that don't know. */
  refreshContext?: () => Promise<void>;
  close: () => void;
  sessionId: string | null;
  /** True once the agent has stopped; sends to it throw. */
  isClosed?: boolean;
};

/** What the Hub's controllers (screens, settings, session switching) may read and do on it. */
export type HubCore<TMsg = unknown, TOpts = unknown, TAgent extends SessionAgent = SessionAgent> = {
  readonly opts: TOpts;
  readonly clock: Clock;
  agent: () => TAgent | null;
  busy: () => boolean;
  stopped: () => boolean;
  broadcast: (msg: TMsg) => void;
  /** A hello to every tab: after the screens or the session changed wholesale. */
  rehello: () => void;
  notice: (text: string) => void;
  submit: (text: string, runId?: string, images?: ImageInput[]) => void;
  /** Usage's model, for the effort levels of Default. */
  usageModel: () => string | null;
  /** The current chat log; a session switch replaces it. */
  transcript: () => Transcript;
  /** Every tab replaces its messages with the current transcript. */
  broadcastSnapshot: () => void;
  setBusy: (busy: boolean) => void;
  setAuth: (auth: AuthState, error?: string) => void;
  /** Changes on a session switch. */
  threadId: () => string;
};

export const AGENT_STOPPED = "Claude Code has stopped. Start a new session or open one from History.";

/** Sends `e`'s message to the tab that asked. */
export const replyError = (client: SessionClient<ErrorMsg>, e: unknown): void => {
  const message = e instanceof Error ? e.message : String(e);
  client.send({ type: "error", message });
};
