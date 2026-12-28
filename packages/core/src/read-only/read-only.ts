// One read-only Claude Code query (handoffs, pull request reads and questions): read tools only, no persisted
// session, no settings, subscription enforced, and a child AbortController timeout. No runtime Agent SDK import here
// so lean subpath imports stay fast and isolated.

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { assertSubscription } from "../claude-code/env.js";
import { isObject } from "../json-file.js";

export { isMarkedReadOnly } from "../session/read-only-mark.js";

export type ReadQuery = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** Main's message to the read-only host process for one query. */
export type ReadOnlyRequest = {
  cwd: string;
  prompt: string;
  schema?: Record<string, unknown>;
  resume?: string;
  forkSession?: boolean;
  maxTurns?: number;
  /** Everything Claude needs is in the prompt, so it gets no tool: `cwd` alone doesn't stop Read outside it. */
  noTools?: true;
  timeoutMs: number;
  what: string;
  /** Subscription OAuth token from main's keychain store; absent falls back to `loadToken()`. */
  token?: string;
};

/** The read-only host process's one answer. */
export type ReadOnlyReply =
  { type: "done"; result: string; structuredOutput?: unknown } | { type: "failed"; error: string };

/** Where Claude Code is, its environment and the SDK's query. */
export type ReadOnlyConfig = {
  claudePath: string;
  env: Record<string, string | undefined>;
  query: ReadQuery;
};

/** Only tools that read: nothing in the folder runs and nothing changes. */
const READ_TOOLS = ["Read", "Grep", "Glob"];

/** What keeps Claude read-only, in a one-shot query and in a read-only session alike. */
export const READ_ONLY_OPTIONS = {
  // Neither the folder's settings nor the user's: no hook, MCP server or allow rule runs here.
  settingSources: [],
  // MCP servers also come from outside the settings, such as the account's connectors.
  strictMcpConfig: true,
  tools: READ_TOOLS,
  allowedTools: READ_TOOLS,
  // Anything not allowed above is refused, never asked.
  permissionMode: "dontAsk",
} satisfies Options;
/**
 * `env` without the folder's memory: its sessions write that, and Claude Code gives it to every query there, whatever
 * settings it loads.
 */
export const withoutMemory = (env: ReadOnlyConfig["env"]) => ({ ...env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" });
const DEFAULT_MAX_TURNS = 20;

function optionsFor(request: ReadOnlyRequest, cfg: ReadOnlyConfig, abortController: AbortController): Options {
  return {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: withoutMemory(cfg.env),
    cwd: request.cwd,
    ...(request.resume === undefined ? {} : { resume: request.resume }),
    ...(request.forkSession === undefined ? {} : { forkSession: request.forkSession }),
    // Not a session of its own: nothing in History, nothing to resume.
    persistSession: false,
    ...READ_ONLY_OPTIONS,
    ...(request.noTools ? { tools: [], allowedTools: [] } : {}),
    maxTurns: request.maxTurns ?? DEFAULT_MAX_TURNS,
    systemPrompt: { type: "preset", preset: "claude_code" },
    ...(request.schema === undefined ? {} : { outputFormat: { type: "json_schema", schema: request.schema } }),
    abortController,
  };
}

function resultOf(
  msg: Extract<SDKMessage, { type: "result" }>,
  what: string,
): { result: string; structuredOutput?: unknown } {
  if (msg.subtype !== "success") throw new Error(`${what} stopped: ${msg.subtype}`);
  const result = typeof msg.result === "string" ? msg.result : "";
  return msg.structured_output === undefined ? { result } : { result, structuredOutput: msg.structured_output };
}

/**
 * Runs one read-only Claude Code query in `request.cwd`. Always disables session persistence, settings and write tools,
 * checks that the session runs on the user's subscription, and stops the query when `request.timeoutMs` elapses or `abortController`
 * aborts.
 */
export async function runReadOnly(
  request: ReadOnlyRequest,
  cfg: ReadOnlyConfig,
  abortController = new AbortController(),
): Promise<{ result: string; structuredOutput?: unknown }> {
  const timer = setTimeout(() => abortController.abort(), request.timeoutMs);
  const timeoutError = () =>
    new Error(`${request.what} took longer than ${request.timeoutMs / 60_000} minutes and was stopped`);
  try {
    for await (const msg of cfg.query({ prompt: request.prompt, options: optionsFor(request, cfg, abortController) })) {
      if (msg.type === "system" && msg.subtype === "init") assertSubscription(msg);
      if (msg.type === "result") return resultOf(msg, request.what);
    }
  } catch (err) {
    if (abortController.signal.aborted) throw timeoutError();
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (abortController.signal.aborted) throw timeoutError();
  throw new Error(`${request.what} ended without a result`);
}

/** A read-only host's one answer, checked where it enters main: the result, or its error thrown. */
export function readOnlyReplyOf(value: unknown): { result: string; structuredOutput?: unknown } {
  if (!isObject(value)) throw new Error("Claude's read-only host answered with something unreadable");
  if (value.type === "failed" && typeof value.error === "string") throw new Error(value.error);
  if (value.type !== "done" || typeof value.result !== "string")
    throw new Error("Claude's read-only host answered with an unexpected reply");
  return value.structuredOutput === undefined
    ? { result: value.result }
    : { result: value.result, structuredOutput: value.structuredOutput };
}
