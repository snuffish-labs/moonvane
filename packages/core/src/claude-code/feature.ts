// Adapts provider-neutral `ToolGroup` and `SessionFeature` descriptors onto Claude Agent SDK's in-process MCP servers
// and `Options` (plan MP2).

import {
  createSdkMcpServer,
  type HookCallback,
  type HookCallbackMatcher,
  type McpSdkServerConfigWithInstance,
  type Options,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import type { SessionFeature, ToolGroup } from "../feature.js";

/** A `SessionFeature` extended with optional Claude-Code-only lifecycle hooks (PreToolUse, PreCompact, ...). */
export type ClaudeFeature = SessionFeature & {
  hooks?: Options["hooks"];
};

/** Extracts the tool call id from Claude Agent SDK's MCP handler `extra` argument. */
function extractToolUseId(extra: unknown): string | undefined {
  if (!extra || typeof extra !== "object") return undefined;
  const rec = extra as { toolUseId?: unknown; _meta?: Record<string, unknown> };
  if (typeof rec.toolUseId === "string" && rec.toolUseId) return rec.toolUseId;
  const metaId = rec._meta?.["claudecode/toolUseId"];
  return typeof metaId === "string" && metaId ? metaId : undefined;
}

/** Wraps one provider-neutral `ToolGroup` in a Claude Agent SDK in-process MCP server. */
export function toClaudeMcpServer(group: ToolGroup): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({
    name: group.name,
    version: group.version ?? "1.0.0",
    tools: group.tools.map((def) =>
      tool(def.name, def.description, def.inputSchema, (args, extra) =>
        def.handler(args, { toolUseId: extractToolUseId(extra) }),
      ),
    ),
    ...(group.alwaysLoad ? { alwaysLoad: true } : {}),
  });
}

/** Wraps every `ToolGroup` into a map keyed by server name for Claude Agent SDK `Options.mcpServers`. */
export function toClaudeMcpServers(groups: readonly ToolGroup[]): Record<string, McpSdkServerConfigWithInstance> {
  const servers: Record<string, McpSdkServerConfigWithInstance> = {};
  for (const group of groups) servers[group.name] = toClaudeMcpServer(group);
  return servers;
}

/** Adapts `beforeTurn` context hooks onto Claude Code's `UserPromptSubmit` hook event. */
function mergeHooks(feature: ClaudeFeature): Options["hooks"] | undefined {
  const beforeTurn: HookCallbackMatcher[] = (feature.beforeTurn ?? []).map((fn) => {
    const callback: HookCallback = async () => {
      const text = await fn();
      return text === null
        ? {}
        : { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text } };
    };
    return { hooks: [callback] };
  });
  if (beforeTurn.length === 0) return feature.hooks;
  const existing = feature.hooks ?? {};
  return {
    ...existing,
    UserPromptSubmit: [...(existing.UserPromptSubmit ?? []), ...beforeTurn],
  };
}

/** The Claude Agent SDK session options a `ClaudeFeature` sets; empty when null. */
export function claudeFeatureOptions(feature: ClaudeFeature | null): Partial<Options> {
  if (!feature) return {};
  const mcpServers = toClaudeMcpServers(feature.toolGroups);
  const hooks = mergeHooks(feature);
  return {
    // An in-process server's tools are allowed by CardBroker.decide when fromMoonVaneMcp is true; a bare
    // allowedTools entry would shadow canUseTool (SDK warning CLAUDE_SDK_CAN_USE_TOOL_SHADOWED).
    mcpServers,
    systemPrompt: { type: "preset", preset: "claude_code", append: feature.prompt },
    ...(hooks ? { hooks } : {}),
    // The feature owns its MCP servers: the plugin's own MCP config is never read.
    ...(feature.pluginDir ? { plugins: [{ type: "local", path: feature.pluginDir, skipMcpDiscovery: true }] } : {}),
  };
}
