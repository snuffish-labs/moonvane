// Translates ACP `session/update` notifications into AG-UI `StreamChunk`s and normalizes ACP built-in tools
// onto MoonVane's canonical tool names and input shapes (plan MP4).

import { randomUUID } from "node:crypto";
import { EventType, type StreamChunk } from "@tanstack/ai";
import type { UsageUpdate } from "../../agent/agent.js";
import { STOPPED_CODE } from "../../agent/agui.js";
import type { SlashCommandInfo } from "../../protocol.js";
import type { AcpSessionUpdate, AcpToolCallContent } from "./protocol.js";

export type NormalizedTool = {
  name: string;
  input: Record<string, unknown>;
};

const BUILTIN_TOOL_MAP: Readonly<Record<string, string>> = {
  run_command: "Bash",
  execute: "Bash",
  shell: "Bash",
  bash: "Bash",
  terminal: "Bash",
  edit_file: "Edit",
  replace_file_content: "Edit",
  multi_replace_file_content: "Edit",
  patch_file: "Edit",
  create_file: "Write",
  write_to_file: "Write",
  write_file: "Write",
  view_file: "Read",
  read_file: "Read",
  search_directory: "Grep",
  grep_search: "Grep",
  grep: "Grep",
  find_file: "Glob",
  find_by_name: "Glob",
  glob: "Glob",
  start_subagent: "Agent",
  invoke_subagent: "Agent",
  ask_question: "AskUserQuestion",
  ask_user: "AskUserQuestion",
};

function isObj(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function firstString(obj: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.length > 0) return val;
  }
  return undefined;
}

function pickField(input: Record<string, unknown>, keys: readonly string[], fallback?: string): string | undefined {
  return firstString(input, keys) ?? fallback;
}

const TOOL_INPUT_NORMALIZERS: Readonly<
  Record<string, (input: Record<string, unknown>, rawName: string, locPath?: string) => Record<string, unknown>>
> = {
  Bash: (input, rawName) => {
    const command = pickField(input, ["command", "CommandLine", "cmd"], rawName.includes(" ") ? rawName : undefined);
    const description = firstString(input, ["description", "Description"]);
    return { ...input, ...(command ? { command } : {}), ...(description ? { description } : {}) };
  },
  Edit: (input, _rawName, locPath) => {
    const filePath = pickField(input, ["file_path", "TargetFile", "path", "filePath"], locPath);
    const oldString = firstString(input, ["old_string", "TargetContent", "oldString", "oldText"]);
    const newString = firstString(input, ["new_string", "ReplacementContent", "newString", "newText"]);
    return {
      ...input,
      ...(filePath ? { file_path: filePath } : {}),
      ...(oldString !== undefined ? { old_string: oldString } : {}),
      ...(newString !== undefined ? { new_string: newString } : {}),
    };
  },
  Write: (input, _rawName, locPath) => {
    const filePath = pickField(input, ["file_path", "TargetFile", "path", "filePath"], locPath);
    const content = firstString(input, ["content", "CodeContent", "text"]);
    return {
      ...input,
      ...(filePath ? { file_path: filePath } : {}),
      ...(content !== undefined ? { content } : {}),
    };
  },
  Read: (input, _rawName, locPath) => {
    const filePath = pickField(input, ["file_path", "AbsolutePath", "path", "filePath"], locPath);
    return { ...input, ...(filePath ? { file_path: filePath } : {}) };
  },
  Grep: (input) => {
    const pattern = firstString(input, ["pattern", "Query", "Pattern", "query"]);
    const path = firstString(input, ["path", "SearchPath", "SearchDirectory", "dir"]);
    return { ...input, ...(pattern ? { pattern } : {}), ...(path ? { path } : {}) };
  },
  Glob: (input) => {
    const pattern = firstString(input, ["pattern", "Query", "Pattern", "query"]);
    const path = firstString(input, ["path", "SearchPath", "SearchDirectory", "dir"]);
    return { ...input, ...(pattern ? { pattern } : {}), ...(path ? { path } : {}) };
  },
};

/** Normalizes ACP/Antigravity built-in tool names and argument keys to MoonVane's canonical tool schema. */
export function normalizeAcpTool(
  title: string | undefined,
  kind: string | undefined,
  rawInput: unknown,
  locations?: readonly { path: string; line?: number }[],
): NormalizedTool {
  const input = isObj(rawInput) ? { ...rawInput } : {};
  const rawName = (title ?? "").trim();
  const baseKey = rawName.split(/\s+/)[0]?.toLowerCase() ?? "";
  const canonical = BUILTIN_TOOL_MAP[baseKey] ?? canonicalFromKind(kind, rawName);
  const normalize = TOOL_INPUT_NORMALIZERS[canonical];
  if (normalize) return { name: canonical, input: normalize(input, rawName, locations?.[0]?.path) };
  return { name: canonical || rawName || "Tool", input };
}

function canonicalFromKind(kind: string | undefined, rawName: string): string {
  if (rawName.startsWith("mcp__")) return rawName;
  // Some ACP agents emit MCP tools as `<server>/<tool>` or `<server>:<tool>`.
  const slash = rawName.match(/^([a-zA-Z0-9_-]+)[/:]([a-zA-Z0-9_-]+)$/);
  if (slash?.[1] && slash[2]) return `mcp__${slash[1]}__${slash[2]}`;
  if (kind === "execute") return "Bash";
  if (kind === "read") return "Read";
  if (kind === "edit") return "Edit";
  if (kind === "search") return "Grep";
  return rawName;
}

function textFromObject(rawOutput: Record<string, unknown>): string | null {
  if (typeof rawOutput.text === "string") return rawOutput.text;
  if (!Array.isArray(rawOutput.content)) return null;
  const joined = rawOutput.content
    .map((c) => (isObj(c) && typeof c.text === "string" ? c.text : ""))
    .filter(Boolean)
    .join("\n");
  return joined || null;
}

function textFromToolContent(item: AcpToolCallContent): string {
  if (item.type === "text" && typeof item.text === "string") return item.text;
  if (item.type === "content" && typeof item.content?.text === "string") return item.content.text;
  if (item.type === "diff" && item.path) return `Edited ${item.path}`;
  return "";
}

function extractResultText(rawOutput: unknown, content: readonly AcpToolCallContent[] | undefined): string {
  if (typeof rawOutput === "string") return rawOutput;
  if (rawOutput !== undefined && rawOutput !== null) {
    const fromObj = isObj(rawOutput) ? textFromObject(rawOutput) : null;
    if (fromObj !== null) return fromObj;
    return JSON.stringify(rawOutput);
  }
  return content ? content.map(textFromToolContent).filter(Boolean).join("\n") : "";
}

export type AcpTranslatorCallbacks = {
  threadId: string;
  onChunk: (chunk: StreamChunk) => void;
  onMode?: (modeId: string) => void;
  onCommands?: (commands: SlashCommandInfo[]) => void;
  onUsage?: (update: UsageUpdate) => void;
  now?: () => number;
  genId?: () => string;
};

/** Stateful translator converting one ACP prompt turn's `session/update` stream into AG-UI `StreamChunk`s. */
export class AcpTurnTranslator {
  private runId: string | null = null;
  private model = "";
  private textId: string | null = null;
  private reasoningId: string | null = null;
  private startedTools = new Map<string, NormalizedTool>();
  private unresolvedTools = new Set<string>();
  private readonly cb: AcpTranslatorCallbacks;
  private readonly now: () => number;
  private readonly genId: () => string;

  constructor(cb: AcpTranslatorCallbacks) {
    this.cb = cb;
    this.now = cb.now ?? (() => Date.now());
    this.genId = cb.genId ?? (() => randomUUID());
  }

  get active(): boolean {
    return this.runId !== null;
  }

  start(runId: string, model: string): void {
    this.runId = runId;
    this.model = model;
    this.textId = null;
    this.reasoningId = null;
    this.startedTools.clear();
    this.unresolvedTools.clear();
    this.emit({
      type: EventType.RUN_STARTED,
      runId,
      threadId: this.cb.threadId,
      timestamp: this.now(),
    });
  }

  onUpdate(update: AcpSessionUpdate): void {
    switch (update.sessionUpdate) {
      case "agent_thought_chunk": {
        const delta = extractChunkText(update.content);
        if (delta) this.appendReasoning(delta);
        return;
      }
      case "agent_message_chunk": {
        const delta = extractChunkText(update.content);
        if (delta) this.appendText(delta);
        return;
      }
      case "tool_call":
        this.handleToolStart(update);
        return;
      case "tool_call_update":
        this.handleToolUpdate(update);
        return;
      case "current_mode_update":
        if (typeof update.currentModeId === "string") this.cb.onMode?.(update.currentModeId);
        return;
      case "available_commands_update":
        if (Array.isArray(update.availableCommands)) {
          this.cb.onCommands?.(
            update.availableCommands
              .filter((c) => typeof c.name === "string" && c.name.length > 0)
              .map((c) => ({
                name: c.name,
                description: typeof c.description === "string" ? c.description : "",
                argumentHint: typeof c.input?.hint === "string" ? c.input.hint : "",
              })),
          );
        }
        return;
      case "usage_update":
        this.handleUsage(update);
        return;
      default:
        return;
    }
  }

  finish(stopReason: string | undefined): void {
    if (!this.runId) return;
    const runId = this.runId;
    this.closeOpenBlocks();
    this.synthesizeUnresolved();
    this.runId = null;
    if (stopReason === "cancelled") {
      this.emit({
        type: EventType.RUN_ERROR,
        runId,
        threadId: this.cb.threadId,
        model: this.model,
        timestamp: this.now(),
        message: "",
        code: STOPPED_CODE,
      });
      return;
    }
    this.emit({
      type: EventType.RUN_FINISHED,
      runId,
      threadId: this.cb.threadId,
      model: this.model,
      timestamp: this.now(),
      finishReason: stopReason === "max_tokens" ? "length" : "stop",
    });
  }

  fail(message: string, code = "error_result"): void {
    if (!this.runId) return;
    const runId = this.runId;
    this.closeOpenBlocks();
    this.synthesizeUnresolved();
    this.runId = null;
    this.emit({
      type: EventType.RUN_ERROR,
      runId,
      threadId: this.cb.threadId,
      model: this.model,
      timestamp: this.now(),
      message,
      code,
    });
  }

  private appendReasoning(delta: string): void {
    if (!this.runId) return;
    this.closeText();
    if (!this.reasoningId) {
      this.reasoningId = this.genId();
      this.emit({ type: EventType.REASONING_START, messageId: this.reasoningId, timestamp: this.now() });
      this.emit({
        type: EventType.REASONING_MESSAGE_START,
        messageId: this.reasoningId,
        role: "reasoning",
        timestamp: this.now(),
      });
    }
    this.emit({
      type: EventType.REASONING_MESSAGE_CONTENT,
      messageId: this.reasoningId,
      delta,
      timestamp: this.now(),
    });
  }

  private appendText(delta: string): void {
    if (!this.runId) return;
    this.closeReasoning();
    if (!this.textId) {
      this.textId = this.genId();
      this.emit({
        type: EventType.TEXT_MESSAGE_START,
        messageId: this.textId,
        role: "assistant",
        timestamp: this.now(),
      });
    }
    this.emit({
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: this.textId,
      delta,
      timestamp: this.now(),
    });
  }

  private handleToolStart(update: Extract<AcpSessionUpdate, { sessionUpdate: "tool_call" }>): void {
    if (!this.runId || !update.toolCallId) return;
    this.closeOpenBlocks();
    const norm = normalizeAcpTool(update.title, update.kind, update.rawInput, update.locations);
    if (!this.startedTools.has(update.toolCallId)) {
      this.emitToolCall(update.toolCallId, norm);
    }
    if (update.status === "completed" || update.status === "failed") {
      this.emitToolResult(update.toolCallId, extractResultText(undefined, update.content));
    }
  }

  private handleToolUpdate(update: Extract<AcpSessionUpdate, { sessionUpdate: "tool_call_update" }>): void {
    if (!this.runId || !update.toolCallId) return;
    if (!this.startedTools.has(update.toolCallId)) {
      this.closeOpenBlocks();
      const norm = normalizeAcpTool(update.title, update.kind, update.rawInput);
      this.emitToolCall(update.toolCallId, norm);
    }
    if (update.status === "completed" || update.status === "failed") {
      this.emitToolResult(update.toolCallId, extractResultText(update.rawOutput, update.content));
    }
  }

  private emitToolCall(toolCallId: string, norm: NormalizedTool): void {
    this.startedTools.set(toolCallId, norm);
    this.unresolvedTools.add(toolCallId);
    const args = JSON.stringify(norm.input);
    this.emit({
      type: EventType.TOOL_CALL_START,
      toolCallId,
      toolCallName: norm.name,
      timestamp: this.now(),
    });
    this.emit({
      type: EventType.TOOL_CALL_ARGS,
      toolCallId,
      delta: args,
      timestamp: this.now(),
    });
    this.emit({
      type: EventType.TOOL_CALL_END,
      toolCallId,
      input: norm.input,
      timestamp: this.now(),
    });
  }

  private emitToolResult(toolCallId: string, content: string): void {
    if (!this.unresolvedTools.delete(toolCallId)) return;
    this.emit({
      type: EventType.TOOL_CALL_RESULT,
      toolCallId,
      messageId: this.genId(),
      timestamp: this.now(),
      content,
    });
  }

  private handleUsage(update: Extract<AcpSessionUpdate, { sessionUpdate: "usage_update" }>): void {
    const used = typeof update.used === "number" ? update.used : undefined;
    const max = typeof update.size === "number" ? update.size : undefined;
    const costUsd = typeof update.cost?.amount === "number" ? update.cost.amount : undefined;
    const fields: NonNullable<UsageUpdate["fields"]> = {};
    if (used !== undefined && max !== undefined && max > 0) {
      fields.context = {
        tokens: used,
        max,
        percent: Math.round((used / max) * 100),
        autoCompact: null,
        parts: { error: "Context breakdown is not reported by this provider." },
      };
    }
    if (costUsd !== undefined) fields.costUsd = costUsd;
    if (Object.keys(fields).length > 0) this.cb.onUsage?.({ fields });
  }

  private closeText(): void {
    if (!this.textId) return;
    this.emit({ type: EventType.TEXT_MESSAGE_END, messageId: this.textId, timestamp: this.now() });
    this.textId = null;
  }

  private closeReasoning(): void {
    if (!this.reasoningId) return;
    this.emit({
      type: EventType.REASONING_MESSAGE_END,
      messageId: this.reasoningId,
      timestamp: this.now(),
    });
    this.emit({ type: EventType.REASONING_END, messageId: this.reasoningId, timestamp: this.now() });
    this.reasoningId = null;
  }

  private closeOpenBlocks(): void {
    this.closeReasoning();
    this.closeText();
  }

  private synthesizeUnresolved(): void {
    for (const toolCallId of this.unresolvedTools) {
      this.emit({
        type: EventType.TOOL_CALL_RESULT,
        toolCallId,
        messageId: this.genId(),
        timestamp: this.now(),
        content: JSON.stringify({ status: "interrupted" }),
      });
    }
    this.unresolvedTools.clear();
  }

  private emit(chunk: StreamChunk): void {
    this.cb.onChunk(chunk);
  }
}

function extractChunkText(content: { type?: string; text?: string } | undefined): string {
  return content?.type === "text" && typeof content.text === "string" ? content.text : "";
}
