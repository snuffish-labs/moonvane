// Provider-neutral tool and session-feature contract (plan MP2).
// Features declare plain `ToolGroup` descriptors and `beforeTurn` context hooks; each provider adapts them to its own
// transport (in-process SDK MCP servers for Claude Code, loopback Streamable HTTP `LocalMcpBridge` for ACP).

import type { z } from "zod";

/** One content block returned by a MoonVane tool handler. */
export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/** Result returned by a MoonVane tool handler. */
export type ToolResult = {
  content: ToolContent[];
  isError?: true;
};

/** Provider-neutral call metadata passed alongside validated tool arguments. */
export type ToolCallMeta = {
  toolUseId?: string | undefined;
};

export type ToolShape = Record<string, z.ZodType>;

/** One provider-neutral tool definition backed by a Zod object shape. */
export type ToolDef = {
  name: string;
  description: string;
  inputSchema: ToolShape;
  handler: (args: Record<string, unknown>, meta: ToolCallMeta) => Promise<ToolResult>;
};

/** One named MCP tool server (group of related tools) served in-process for a session. */
export type ToolGroup = {
  name: string;
  version?: string;
  /** Hint for providers with lazy tool discovery (e.g. Claude Code `alwaysLoad`). */
  alwaysLoad?: true;
  tools: readonly ToolDef[];
};

/** Context injected before a user turn (mapped to UserPromptSubmit hooks on Claude, or turn context on ACP). */
export type BeforeTurnHook = () => Promise<string | null>;

/** Provider-neutral feature bundle attached to a session. */
export type SessionFeature = {
  toolGroups: readonly ToolGroup[];
  prompt: string;
  beforeTurn?: readonly BeforeTurnHook[];
  /** Optional provider-specific plugin folder (e.g. Claude Code plugin skills). */
  pluginDir?: string;
};

/** Defines a typed `ToolDef` while erasing its argument shape for storage in a `ToolGroup`. */
export function defineTool<S extends ToolShape>(
  name: string,
  description: string,
  inputSchema: S,
  handler: (args: z.infer<z.ZodObject<S>>, meta: ToolCallMeta) => Promise<ToolResult>,
): ToolDef {
  return {
    name,
    description,
    inputSchema,
    handler: (args, meta) => handler(args as z.infer<z.ZodObject<S>>, meta),
  };
}
