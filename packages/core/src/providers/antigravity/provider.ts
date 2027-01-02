// Antigravity (`agy acp`) SessionProvider implementation (plan MP5).
// Drives `agy acp --process-per-session` over stdio JSON-RPC 2.0, exposes MoonVane's in-process tool groups via
// `LocalMcpBridge`, injects system prompts via `_meta.antigravity.systemPrompt.append`, and bridges
// `session/request_permission` through `CardBroker.decide` with send and read-only guards.

import { randomUUID } from "node:crypto";
import type { UIMessage } from "@tanstack/ai";
import type { AgentEvents } from "../../agent/agent.js";
import { suggestCommentToolGroup } from "../../agent/suggest-comment.js";
import type { ToolGroup } from "../../feature.js";
import { type LocalMcpBridge, startLocalMcpBridge } from "../../mcp/local-bridge.js";
import { ANTIGRAVITY_CAPABILITIES, type ImageInput, type ModelOption, type PermissionMode } from "../../protocol.js";
import type { SessionControl } from "../../session/hub-core.js";
import { AcpClient } from "../acp/client.js";
import type { AcpContentBlock, AcpPermissionRequest, AcpSessionResult, AcpSessionUpdate } from "../acp/protocol.js";
import { AcpTurnTranslator } from "../acp/translate.js";
import type { ProviderLaunchConfig, ProviderSessionAgent, SessionProvider } from "../provider.js";
import { agyPath } from "./env.js";
import { antigravityHistoryMessages, recordAntigravitySession } from "./history.js";
import { handleAcpPermission } from "./permissions.js";

const AUTH_ERROR =
  /not logged in|not signed in|unauthenticated|login required|auth(entication)?\s+(failed|required)|sign in/i;
const ACP_AUTH_REQUIRED_CODE = -32000;
const MAX_QUESTION_ROUNDS = 10;
const CITE_LINES = "When you point at code, write its path from the working folder and its line, as in src/app.ts:12.";

function formatQuestionAnswers(updatedInput: Record<string, unknown>): { resultText: string; promptText: string } {
  const raw = updatedInput.answers;
  const answers =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string")
      : [];
  const rawNotes = updatedInput.annotations;
  const notes =
    rawNotes !== null && typeof rawNotes === "object" && !Array.isArray(rawNotes)
      ? (rawNotes as Record<string, { notes?: string }>)
      : {};
  const pairs = answers.map(([q, a]) => `${JSON.stringify(q)}=${JSON.stringify(a)}`).join(", ");
  const resultText = `Your questions have been answered: ${pairs}. You can now continue.`;
  const lines = answers.map(([q, a]) => {
    const note =
      typeof notes[q]?.notes === "string" && notes[q].notes.trim() ? ` (Note: ${notes[q].notes.trim()})` : "";
    return `- ${q}: ${a}${note}`;
  });
  const promptText = `Here are my answers to your questions:\n${lines.join("\n")}`;
  return { resultText, promptText };
}

function isAuthError(err: unknown, error: Error): boolean {
  const code = (err as { rpcCode?: unknown } | null)?.rpcCode;
  return code === ACP_AUTH_REQUIRED_CODE || AUTH_ERROR.test(error.message);
}

// ACP names the edit-auto-approve mode `accept-edits` while MoonVane uses `acceptEdits`.
function toAcpMode(mode: PermissionMode): string {
  return mode === "acceptEdits" ? "accept-edits" : mode;
}

function fromAcpMode(modeId: string): string {
  return modeId === "accept-edits" ? "acceptEdits" : modeId;
}

export type AntigravityProviderDeps = {
  /** Overrides the `agy` executable path (used in tests or `MOONVANE_AGY`). */
  command?: string;
  /** Overrides the CLI arguments; defaults to `["acp", "--process-per-session"]`. */
  args?: readonly string[];
  env?: Record<string, string | undefined>;
  /** Coordinator-started or scheduled session: remote sends must always go through CardBroker. */
  asksToSend?: boolean;
  /** Scheduled session with no user present when opening another app. */
  scheduled?: boolean;
};

type QueuedTurn = {
  text: string;
  runId: string;
  images: ImageInput[];
};

function modelsFromSession(res: AcpSessionResult): {
  configId: string;
  current: string | null;
  options: ModelOption[];
} {
  const cfg = res.configOptions?.find((c) => c.category === "model" || c.id === "model");
  if (cfg?.options && cfg.options.length > 0) {
    return {
      configId: cfg.id,
      current: cfg.currentValue ?? null,
      options: cfg.options.map((o) => ({
        value: o.value,
        displayName: o.name || o.value,
        description: o.description ?? "",
        resolvedModel: o.value,
        efforts: [],
      })),
    };
  }
  const available = res.models?.availableModels ?? [];
  return {
    configId: "model",
    current: res.models?.currentModelId ?? null,
    options: available.map((m) => ({
      value: m.modelId,
      displayName: m.name || m.modelId,
      description: m.description ?? "",
      resolvedModel: m.modelId,
      efforts: [],
    })),
  };
}

function buildPromptBlocks(text: string, images: readonly ImageInput[]): AcpContentBlock[] {
  const blocks: AcpContentBlock[] = images.map((img) => ({
    type: "image",
    data: img.data,
    mimeType: img.mimeType,
  }));
  if (text) blocks.push({ type: "text", text });
  return blocks;
}

class AntigravityAgent implements ProviderSessionAgent {
  sessionId: string | null = null;
  isClosed = false;
  mode: string | null = null;
  readonly control: SessionControl;

  private client: AcpClient | null = null;
  private bridge: LocalMcpBridge | null = null;
  private translator: AcpTurnTranslator;
  private localGroups: readonly ToolGroup[];
  private modelConfigId = "model";
  private currentModel: string | null = null;
  private availableModels: ModelOption[] = [];
  private requestedMode: PermissionMode | null = null;
  private queue: QueuedTurn[] = [];
  private running = false;
  private closeAbort = new AbortController();
  private turnAbort: AbortController | null = null;
  private recordedMessages: UIMessage[] = [];
  private turnAssistantText = "";
  private readyPromise: Promise<void>;
  private settleReady: { resolve: () => void; reject: (err: Error) => void };
  private settledReady = false;

  private readonly deps: AntigravityProviderDeps;
  private readonly config: ProviderLaunchConfig;
  private readonly events: AgentEvents;

  constructor(deps: AntigravityProviderDeps, config: ProviderLaunchConfig, events: AgentEvents) {
    this.deps = deps;
    this.config = config;
    this.events = events;
    let settleReady: { resolve: () => void; reject: (err: Error) => void } = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    this.readyPromise = new Promise<void>((resolve, reject) => {
      settleReady = { resolve, reject };
    });
    // Prevent unhandled rejections if startup fails before any caller awaits readiness.
    this.readyPromise.catch(() => undefined);
    this.settleReady = settleReady;
    this.localGroups = config.readOnly ? [suggestCommentToolGroup(config.cwd)] : (config.feature?.toolGroups ?? []);
    this.translator = new AcpTurnTranslator({
      threadId: config.threadId,
      onChunk: (chunk) => {
        if (chunk.type === "TEXT_MESSAGE_CONTENT") this.turnAssistantText += chunk.delta;
        events.onChunk(chunk);
      },
      onMode: (next) => {
        const reported = this.reportedMode(this.requestedMode, fromAcpMode(next));
        const before = this.mode;
        this.mode = reported;
        events.onMode?.(reported, before);
      },
      onCommands: (cmds) => events.onCommands?.(cmds),
      onUsage: (u) => events.onUsage?.(u),
    });
    this.control = {
      setModel: async (model) => {
        await this.readyPromise;
        return this.applyModel(model);
      },
      setMode: async (mode) => {
        await this.readyPromise;
        return this.applyMode(mode);
      },
      setEffort: async () => {
        throw new Error("Effort levels are not supported by Antigravity.");
      },
      models: async () => {
        await this.readyPromise;
        return this.availableModels;
      },
    };
  }

  private resolveStartup(): void {
    if (this.settledReady) return;
    this.settledReady = true;
    this.settleReady.resolve();
  }

  private rejectStartup(err: Error): void {
    if (this.settledReady) return;
    this.settledReady = true;
    this.settleReady.reject(err);
  }

  async start(): Promise<void> {
    try {
      if (this.localGroups.length > 0) {
        this.bridge = await startLocalMcpBridge(this.localGroups);
      }
      this.client = new AcpClient({
        command: this.deps.command ?? agyPath(),
        args: this.deps.args ?? ["acp", "--process-per-session"],
        cwd: this.config.cwd,
        env: this.deps.env ?? process.env,
        onNotification: (method, params) => this.handleNotification(method, params),
        onRequest: (method, params) => this.handleRequest(method, params),
        onExit: (err) => this.handleProcessExit(err),
      });

      await this.client.initialize({
        protocolVersion: 1,
        clientInfo: { name: "moonvane", version: "0.1.0" },
        clientCapabilities: {},
      });

      const session = await this.openSession(this.client);
      await this.applyInitialSessionState(session);
      this.resolveStartup();
      this.events.onReady(session.sessionId);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.rejectStartup(error);
      this.close();
      if (isAuthError(err, error)) this.events.onAuthFailed(error);
      throw error;
    }
  }

  private async applyInitialSessionState(session: AcpSessionResult): Promise<void> {
    this.sessionId = session.sessionId;
    const forkedFrom = this.config.forkOf ?? (this.config.resume?.fork ? this.config.resume.id : null);
    this.recordedMessages =
      antigravityHistoryMessages(session.sessionId) ??
      (forkedFrom ? (antigravityHistoryMessages(forkedFrom) ?? []) : []);
    const models = modelsFromSession(session);
    this.modelConfigId = models.configId;
    this.currentModel = models.current;
    this.availableModels = models.options;
    this.requestedMode = this.config.permissionMode ?? null;
    const wireMode = fromAcpMode(session.modes?.currentModeId ?? "default");
    this.mode = this.reportedMode(this.requestedMode, wireMode);

    const targetWire = this.acpMode(this.requestedMode);
    if (targetWire && targetWire !== wireMode) {
      await this.applyMode(this.requestedMode ?? targetWire).catch(() => undefined);
    }
    if (this.config.model && this.config.model !== this.currentModel) {
      await this.applyModel(this.config.model).catch(() => undefined);
    }
    if (this.currentModel) this.events.onUsage?.({ fields: { model: this.currentModel } });
    this.events.onMode?.(this.mode ?? "default", null);
  }

  send(text: string, runId: string = randomUUID(), images: ImageInput[] = []): void {
    if (this.isClosed) throw new Error("Antigravity session has stopped.");
    this.queue.push({ text, runId, images });
    if (!this.running) void this.drain();
  }

  async interrupt(): Promise<void> {
    this.turnAbort?.abort("The turn was interrupted.");
    if (!this.client || !this.sessionId) return;
    this.client.cancel(this.sessionId);
  }

  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.rejectStartup(new Error("Antigravity session has stopped."));
    this.turnAbort?.abort("Antigravity session has stopped.");
    this.closeAbort.abort();
    this.queue.length = 0;
    this.client?.close();
    this.client = null;
    const bridge = this.bridge;
    this.bridge = null;
    if (bridge) void bridge.close().catch(() => undefined);
  }

  private async openSession(client: AcpClient): Promise<AcpSessionResult> {
    const mcpServers = this.bridge?.mcpServers() ?? [];
    const append = this.config.readOnly ? CITE_LINES : this.config.feature?.prompt;
    const _meta = append ? { antigravity: { systemPrompt: { append } } } : undefined;
    const base = { cwd: this.config.cwd, mcpServers, ...(_meta ? { _meta } : {}) };

    const target = this.config.resume ?? (this.config.forkOf ? { id: this.config.forkOf, fork: true } : null);
    if (!target) return client.newSession(base);
    if (target.fork) return client.forkSession({ ...base, sessionId: target.id });
    try {
      return await client.resumeSession({ ...base, sessionId: target.id });
    } catch {
      return client.loadSession({ ...base, sessionId: target.id });
    }
  }

  private acpMode(requested: PermissionMode | null): PermissionMode | null {
    // Coordinator-started, scheduled, and read-only sessions keep ACP in ask (`default`) mode so every send or write
    // passes through `session/request_permission` and MoonVane's CardBroker / read-only guard.
    if (this.config.readOnly || this.deps.asksToSend) {
      return requested === "plan" ? "plan" : "default";
    }
    return requested;
  }

  private reportedMode(requested: PermissionMode | null, wireMode: string): string {
    if (this.config.readOnly) return requested === "plan" ? "plan" : "default";
    if (this.deps.asksToSend && wireMode === "default" && (requested === "acceptEdits" || requested === "auto")) {
      return "acceptEdits";
    }
    return wireMode;
  }

  private get acceptsWorkspaceEdits(): boolean {
    return (
      !this.config.readOnly &&
      this.deps.asksToSend === true &&
      (this.requestedMode === "acceptEdits" || this.requestedMode === "auto")
    );
  }

  private async applyMode(mode: PermissionMode): Promise<string> {
    if (!this.client || !this.sessionId) throw new Error("Antigravity session is not running.");
    const prevRequested = this.requestedMode;
    this.requestedMode = mode;
    const wireNext = this.acpMode(mode) ?? "default";
    try {
      await this.client.setMode(this.sessionId, toAcpMode(wireNext));
    } catch (err) {
      this.requestedMode = prevRequested;
      throw err;
    }
    const next = this.reportedMode(mode, wireNext);
    const before = this.mode;
    this.mode = next;
    this.events.onMode?.(next, before);
    return next;
  }

  private async applyModel(model: string | null): Promise<void> {
    if (!this.client || !this.sessionId) throw new Error("Antigravity session is not running.");
    if (!model) return;
    await this.client.setConfigOption(this.sessionId, this.modelConfigId, model);
    this.currentModel = model;
    this.events.onUsage?.({ fields: { model } });
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.readyPromise;
      while (!this.isClosed) {
        const next = this.queue.shift();
        if (!next) break;
        await this.runTurn(next);
      }
    } catch {
      // Startup failure is already reported by `start()`.
    } finally {
      this.running = false;
    }
  }

  private persistTurn(userText: string): void {
    if (!this.sessionId) return;
    this.recordedMessages.push({
      id: randomUUID(),
      role: "user",
      parts: [{ type: "text", content: userText }],
    });
    if (this.turnAssistantText) {
      this.recordedMessages.push({
        id: randomUUID(),
        role: "assistant",
        parts: [{ type: "text", content: this.turnAssistantText }],
      });
    }
    try {
      recordAntigravitySession({
        sessionId: this.sessionId,
        cwd: this.config.cwd,
        firstPrompt: userText,
        messages: this.recordedMessages,
      });
    } catch {
      // History persistence is best-effort and must never fail an active turn.
    }
  }

  private async answerPendingQuestions(
    initial: { stopReason?: string },
    signal: AbortSignal,
  ): Promise<{ stopReason?: string }> {
    let res = initial;
    // `agy acp` emits `ask_question` with `status: "pending"` and ends the turn waiting for the user's reply.
    // Bridge it through MoonVane's QuestionCard and feed the structured answers straight back into the session.
    for (let round = 0; round < MAX_QUESTION_ROUNDS && res.stopReason === "end_turn"; round += 1) {
      const pending = this.translator.takePendingQuestion();
      if (!pending) break;
      const decision = await this.config.cards.decide({
        toolCallId: pending.toolCallId,
        tool: "AskUserQuestion",
        kind: "question",
        input: pending.input,
        signal,
      });
      if (!decision.allow) {
        this.translator.resolveTool(pending.toolCallId, decision.message);
        break;
      }
      const { resultText, promptText } = formatQuestionAnswers(decision.updatedInput);
      this.translator.resolveTool(pending.toolCallId, resultText);
      if (this.isClosed || signal.aborted || !this.client || !this.sessionId) break;
      res = await this.client.prompt({
        sessionId: this.sessionId,
        prompt: buildPromptBlocks(promptText, []),
      });
    }
    return res;
  }

  private async runTurn(turn: QueuedTurn): Promise<void> {
    if (!this.client || !this.sessionId) return;
    this.events.onBusy(true);
    this.turnAssistantText = "";
    const turnAbort = new AbortController();
    const onClose = () => turnAbort.abort("Antigravity session has stopped.");
    this.closeAbort.signal.addEventListener("abort", onClose, { once: true });
    this.turnAbort = turnAbort;
    this.translator.start(turn.runId, this.currentModel ?? "");
    try {
      const injected = await this.beforeTurnContext();
      const text = injected ? `${injected}\n\n${turn.text}` : turn.text;
      const first = await this.client.prompt({
        sessionId: this.sessionId,
        prompt: buildPromptBlocks(text, turn.images),
      });
      const res = await this.answerPendingQuestions(first, turnAbort.signal);
      if (this.currentModel) this.events.onAnsweredBy?.(this.currentModel);
      this.translator.finish(res.stopReason);
      this.persistTurn(turn.text);
      this.events.onAnswered?.();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isAuthError(err, error)) this.events.onAuthFailed(error);
      this.events.onFailed?.(error.message, 1);
      this.translator.fail(error.message);
    } finally {
      this.closeAbort.signal.removeEventListener("abort", onClose);
      if (this.turnAbort === turnAbort) this.turnAbort = null;
      this.events.onBusy(false);
    }
  }

  private async beforeTurnContext(): Promise<string> {
    const hooks = this.config.feature?.beforeTurn;
    if (!hooks || hooks.length === 0) return "";
    const parts: string[] = [];
    for (const hook of hooks) {
      const text = await hook();
      if (text) parts.push(text);
    }
    return parts.join("\n\n");
  }

  private handleNotification(method: string, params: Record<string, unknown>): void {
    if (method !== "session/update") return;
    const update = params.update as AcpSessionUpdate | undefined;
    if (update && typeof update.sessionUpdate === "string") {
      this.translator.onUpdate(update);
    }
  }

  private async handleRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method !== "session/request_permission") {
      throw Object.assign(new Error(`Unsupported ACP client request: ${method}`), { rpcCode: -32601 });
    }
    return handleAcpPermission(
      params as unknown as AcpPermissionRequest,
      {
        cards: this.config.cards,
        localGroups: this.localGroups,
        asksToSend: this.deps.asksToSend === true,
        scheduled: this.deps.scheduled === true,
        readOnly: this.config.readOnly,
        acceptEdits: this.acceptsWorkspaceEdits,
        cwd: this.config.cwd,
      },
      this.turnAbort?.signal ?? this.closeAbort.signal,
    );
  }

  private handleProcessExit(err?: Error): void {
    if (this.translator.active) {
      this.translator.fail(err?.message ?? "Antigravity process exited.", "agent_stopped");
      this.events.onBusy(false);
    }
    this.isClosed = true;
    this.closeAbort.abort();
    const bridge = this.bridge;
    this.bridge = null;
    if (bridge) void bridge.close().catch(() => undefined);
    this.events.onExit(err);
  }
}

/** Creates a `SessionProvider` backed by `agy acp --process-per-session`. */
export function createAntigravityProvider(deps: AntigravityProviderDeps = {}): SessionProvider {
  return {
    id: "antigravity",
    capabilities: ANTIGRAVITY_CAPABILITIES,
    createAgent: (config, events) => new AntigravityAgent(deps, config, events),
  };
}
