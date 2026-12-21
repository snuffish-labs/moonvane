// The feature contract (plan phase 0c, decision 0002): what a feature such as vc gives a session. MoonVane merges
// it into the session's `query()` options. Written for vc, its only feature; it grows when a second one needs more.
import type { McpSdkServerConfigWithInstance, Options } from "@anthropic-ai/claude-agent-sdk";

export type Feature = {
  /** In-process MCP servers by name; one instance per query, as an instance stays bound to its first transport. */
  mcpServers: Record<string, McpSdkServerConfigWithInstance>;
  /** SDK hooks (PreToolUse, PostToolUse, Stop, ...); absent when it has none. */
  hooks?: Options["hooks"];
  /** Appended to Claude Code's system prompt. */
  prompt: string;
  /** A Claude Code plugin folder: its skills show as `/<plugin>:<name>`. */
  pluginDir?: string;
};

/** The session options a feature sets; none without a feature. */
export function featureOptions(feature: Feature | null): Partial<Options> {
  if (!feature) return {};
  return {
    // An in-process server's tools are allowed by CardBroker.canUseTool when mcpServer.source is "sdk"; a bare
    // allowedTools entry would shadow canUseTool (SDK warning CLAUDE_SDK_CAN_USE_TOOL_SHADOWED).
    mcpServers: feature.mcpServers,
    systemPrompt: { type: "preset", preset: "claude_code", append: feature.prompt },
    ...(feature.hooks ? { hooks: feature.hooks } : {}),
    // The feature owns its MCP servers: the plugin's own MCP config is never read.
    ...(feature.pluginDir ? { plugins: [{ type: "local", path: feature.pluginDir, skipMcpDiscovery: true }] } : {}),
  };
}
