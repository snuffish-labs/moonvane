// One read-only Antigravity (ACP) query: strict read-only tool allowlist (or zero tools when `noTools: true`),
// no MCP servers, no persisted MoonVane history, JSON schema extraction/validation, and AbortController timeout (plan MP6).

import { isObject } from "../../json-file.js";
import { type OpenedFile, type ReadOnlyRequest, type ReadOnlyResult, wrongForm } from "../../read-only/read-only.js";
import { AcpClient } from "../acp/client.js";
import type {
  AcpPermissionOption,
  AcpPermissionRequest,
  AcpPermissionResponse,
  AcpSessionUpdate,
} from "../acp/protocol.js";
import { normalizeAcpTool } from "../acp/translate.js";
import { agyPath } from "./env.js";

const READ_ONLY_TOOLS: ReadonlySet<string> = new Set(["Read", "Grep", "Glob"]);
const EMPTY_TOOLS: ReadonlySet<string> = new Set();

export type AntigravityReadOnlyConfig = {
  /** Overrides the `agy` executable path (used in tests or `MOONVANE_AGY`). */
  command?: string;
  /** Overrides the CLI arguments; defaults to `["acp", "--process-per-session"]`. */
  args?: readonly string[];
  env?: Record<string, string | undefined>;
};

function pickPermissionOption(options: readonly AcpPermissionOption[], allow: boolean): AcpPermissionResponse {
  if (allow) {
    const picked = options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind.startsWith("allow"));
    return picked
      ? { outcome: { outcome: "selected", optionId: picked.optionId } }
      : { outcome: { outcome: "cancelled" } };
  }
  const reject = options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind.startsWith("reject"));
  return reject
    ? { outcome: { outcome: "selected", optionId: reject.optionId } }
    : { outcome: { outcome: "cancelled" } };
}

function promptWithSchema(prompt: string, schema: Record<string, unknown> | undefined): string {
  if (!schema) return prompt;
  return [
    prompt,
    "",
    "Respond with ONLY valid JSON matching this JSON Schema (no surrounding prose or markdown fences):",
    JSON.stringify(schema),
  ].join("\n");
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  return trimmed;
}

const SCHEMA_TYPE_CHECKERS: Readonly<Record<string, (value: unknown) => boolean>> = {
  object: (v) => isObject(v),
  array: (v) => Array.isArray(v),
  string: (v) => typeof v === "string",
  number: (v) => typeof v === "number" && Number.isFinite(v),
  integer: (v) => typeof v === "number" && Number.isInteger(v),
  boolean: (v) => typeof v === "boolean",
};

function hasRequiredKeys(obj: Record<string, unknown>, required: unknown): boolean {
  if (!Array.isArray(required)) return true;
  return required.every((key) => typeof key !== "string" || key in obj);
}

function matchesSchemaShape(value: unknown, schema: Record<string, unknown>): boolean {
  const expected = typeof schema.type === "string" ? schema.type : undefined;
  const check = expected ? SCHEMA_TYPE_CHECKERS[expected] : undefined;
  if (check && !check(value)) return false;
  if (expected === "object" && isObject(value)) return hasRequiredKeys(value, schema.required);
  return true;
}

function parseStructuredOutput(raw: string, schema: Record<string, unknown>, what: string): unknown {
  const text = extractJsonText(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(wrongForm(what));
  }
  if (!matchesSchemaShape(parsed, schema)) throw new Error(wrongForm(what));
  return parsed;
}

type ReadOnlyTracker = {
  text: string;
  readPaths: Map<string, string>;
  opened: OpenedFile[];
  recorded: Set<string>;
};

function recordOpened(tracker: ReadOnlyTracker, callId: string, path: string | undefined): void {
  if (!path || tracker.recorded.has(callId)) return;
  tracker.recorded.add(callId);
  tracker.opened.push({ path, from: 1, to: 1, total: 1 });
}

function handleReadOnlyUpdate(tracker: ReadOnlyTracker, update: AcpSessionUpdate): void {
  if (update.sessionUpdate === "agent_message_chunk") {
    if (update.content?.type === "text") tracker.text += update.content.text;
    return;
  }
  if (update.sessionUpdate === "tool_call") {
    const norm = normalizeAcpTool(update.title, update.kind, update.rawInput, update.locations);
    if (norm.name !== "Read" || typeof norm.input.file_path !== "string") return;
    tracker.readPaths.set(update.toolCallId, norm.input.file_path);
    if (update.status === "completed") recordOpened(tracker, update.toolCallId, norm.input.file_path);
    return;
  }
  if (update.sessionUpdate === "tool_call_update" && update.status === "completed") {
    recordOpened(tracker, update.toolCallId, tracker.readPaths.get(update.toolCallId));
  }
}

async function openReadOnlySession(
  client: AcpClient,
  request: ReadOnlyRequest,
): Promise<{ sessionId: string; mode: string | null }> {
  const base = { cwd: request.cwd, mcpServers: [] };
  if (request.resume) {
    if (request.forkSession) {
      const forked = await client.forkSession({ ...base, sessionId: request.resume });
      return { sessionId: forked.sessionId, mode: forked.modes?.currentModeId ?? null };
    }
    try {
      const resumed = await client.resumeSession({ ...base, sessionId: request.resume });
      return { sessionId: resumed.sessionId, mode: resumed.modes?.currentModeId ?? null };
    } catch {
      const loaded = await client.loadSession({ ...base, sessionId: request.resume });
      return { sessionId: loaded.sessionId, mode: loaded.modes?.currentModeId ?? null };
    }
  }
  const created = await client.newSession(base);
  return { sessionId: created.sessionId, mode: created.modes?.currentModeId ?? null };
}

/**
 * Runs one read-only Antigravity query over ACP. Allows only Read/Grep/Glob (or no tools when `request.noTools` is set),
 * attaches zero MCP servers, enforces `request.schema` when present, and aborts cleanly on `request.timeoutMs` or signal.
 */
export async function runAntigravityReadOnly(
  request: ReadOnlyRequest,
  cfg: AntigravityReadOnlyConfig = {},
  abortController = new AbortController(),
): Promise<ReadOnlyResult> {
  const allowed = request.noTools ? EMPTY_TOOLS : READ_ONLY_TOOLS;
  const timeoutError = () =>
    new Error(`${request.what} took longer than ${request.timeoutMs / 60_000} minutes and was stopped`);
  const timer = setTimeout(() => abortController.abort(), request.timeoutMs);

  const tracker: ReadOnlyTracker = { text: "", readPaths: new Map(), opened: [], recorded: new Set() };
  let sessionId: string | null = null;

  const client = new AcpClient({
    command: cfg.command ?? agyPath(),
    args: cfg.args ?? ["acp", "--process-per-session"],
    cwd: request.cwd,
    env: cfg.env ?? process.env,
    onNotification: (method, params) => {
      if (method !== "session/update") return;
      const update = params.update as AcpSessionUpdate | undefined;
      if (update) handleReadOnlyUpdate(tracker, update);
    },
    onRequest: async (method, params) => {
      if (method !== "session/request_permission") {
        throw Object.assign(new Error(`Unsupported ACP client request: ${method}`), { rpcCode: -32601 });
      }
      const req = params as unknown as AcpPermissionRequest;
      const norm = normalizeAcpTool(
        req.toolCall.title,
        req.toolCall.kind,
        req.toolCall.rawInput,
        req.toolCall.locations,
      );
      const permit = allowed.has(norm.name);
      if (permit && norm.name === "Read" && typeof norm.input.file_path === "string") {
        tracker.readPaths.set(req.toolCall.toolCallId, norm.input.file_path);
      }
      return pickPermissionOption(req.options, permit);
    },
  });

  const onAbort = () => {
    if (sessionId) client.cancel(sessionId);
    client.close();
  };
  if (abortController.signal.aborted) onAbort();
  else abortController.signal.addEventListener("abort", onAbort, { once: true });

  try {
    await client.initialize({
      protocolVersion: 1,
      clientInfo: { name: "moonvane-readonly", version: "0.1.0" },
      clientCapabilities: {},
    });
    const session = await openReadOnlySession(client, request);
    sessionId = session.sessionId;
    // Keep ACP in default ask mode so every tool call passes through our strict allowlist handler above.
    if (session.mode !== "default") {
      await client.setMode(sessionId, "default").catch(() => undefined);
    }
    await client.prompt({
      sessionId,
      prompt: [{ type: "text", text: promptWithSchema(request.prompt, request.schema) }],
    });
    if (abortController.signal.aborted) throw timeoutError();

    const structuredOutput = request.schema
      ? parseStructuredOutput(tracker.text, request.schema, request.what)
      : undefined;
    return {
      result: tracker.text,
      ...(structuredOutput !== undefined ? { structuredOutput } : {}),
      ...(tracker.opened.length > 0 ? { opened: tracker.opened } : {}),
    };
  } catch (err) {
    if (abortController.signal.aborted) throw timeoutError();
    throw err;
  } finally {
    clearTimeout(timer);
    abortController.signal.removeEventListener("abort", onAbort);
    client.close();
  }
}
