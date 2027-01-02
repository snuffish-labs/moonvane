// Agent Client Protocol (ACP) JSON-RPC 2.0 wire types (plan MP4).
// Kept intentionally narrow to the subset MoonVane exchanges with ACP agents such as `agy acp`.

import type { McpHttpServerConfig } from "../../mcp/local-bridge.js";

export type AcpJsonRpcId = string | number;

export type AcpInitializeParams = {
  protocolVersion: number;
  clientInfo: { name: string; version: string };
  clientCapabilities?: {
    fs?: { readTextFile?: boolean; writeTextFile?: boolean };
    terminal?: boolean;
  };
};

export type AcpAuthMethod = {
  id: string;
  name?: string;
  description?: string;
};

export type AcpInitializeResult = {
  protocolVersion?: number;
  agentInfo?: { name?: string; title?: string; version?: string };
  authMethods?: AcpAuthMethod[];
  agentCapabilities?: {
    loadSession?: boolean;
    promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
    mcpCapabilities?: { http?: boolean; sse?: boolean };
    sessionCapabilities?: {
      list?: Record<string, unknown>;
      resume?: Record<string, unknown>;
      fork?: Record<string, unknown>;
    };
  };
};

export type AcpModeInfo = {
  id: string;
  name?: string;
  description?: string;
};

export type AcpConfigOptionValue = {
  value: string;
  name: string;
  description?: string;
};

export type AcpConfigOption = {
  id: string;
  name?: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: AcpConfigOptionValue[];
};

export type AcpSessionNewParams = {
  cwd: string;
  mcpServers: McpHttpServerConfig[];
  _meta?: Record<string, unknown>;
};

export type AcpSessionResumeParams = {
  sessionId: string;
  cwd: string;
  mcpServers: McpHttpServerConfig[];
  _meta?: Record<string, unknown>;
};

export type AcpSessionResult = {
  sessionId: string;
  modes?: { currentModeId?: string; availableModes?: AcpModeInfo[] };
  models?: { currentModelId?: string; availableModels?: { modelId: string; name?: string; description?: string }[] };
  configOptions?: AcpConfigOption[];
};

export type AcpContentBlock = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

export type AcpPromptParams = {
  sessionId: string;
  prompt: AcpContentBlock[];
  _meta?: Record<string, unknown>;
};

export type AcpPromptResult = {
  stopReason?: "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled" | string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cachedReadTokens?: number;
    cachedWriteTokens?: number;
  };
};

export type AcpToolCallContent =
  | { type: "content"; content?: { type?: string; text?: string } }
  | { type: "text"; text?: string }
  | { type: "diff"; path?: string; oldText?: string | null; newText?: string };

export type AcpSessionUpdate =
  | { sessionUpdate: "agent_message_chunk"; content?: { type?: string; text?: string } }
  | { sessionUpdate: "agent_thought_chunk"; content?: { type?: string; text?: string } }
  | {
      sessionUpdate: "tool_call";
      toolCallId: string;
      name?: string;
      args?: unknown;
      title?: string;
      kind?: string;
      status?: string;
      rawInput?: unknown;
      content?: AcpToolCallContent[];
      locations?: { path: string; line?: number }[];
    }
  | {
      sessionUpdate: "tool_call_update";
      toolCallId: string;
      name?: string;
      args?: unknown;
      title?: string;
      kind?: string;
      status?: string;
      rawInput?: unknown;
      rawOutput?: unknown;
      content?: AcpToolCallContent[];
    }
  | {
      sessionUpdate: "available_commands_update";
      availableCommands?: { name: string; description?: string; input?: { hint?: string } }[];
    }
  | { sessionUpdate: "current_mode_update"; currentModeId?: string }
  | { sessionUpdate: "config_option_update"; configOptions?: AcpConfigOption[] }
  | {
      sessionUpdate: "usage_update";
      used?: number;
      size?: number;
      cost?: { amount?: number; currency?: string };
    }
  | { sessionUpdate: "plan"; [key: string]: unknown };

export type AcpPermissionOption = {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | string;
};

export type AcpPermissionRequest = {
  sessionId?: string;
  toolCall: {
    toolCallId: string;
    name?: string;
    args?: unknown;
    title?: string;
    kind?: string;
    rawInput?: unknown;
    locations?: { path: string; line?: number }[];
  };
  options: AcpPermissionOption[];
};

export type AcpPermissionResponse = {
  outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" };
};
