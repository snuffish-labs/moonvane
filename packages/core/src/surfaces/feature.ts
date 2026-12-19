// SurfaceFeature: Klådler's in-process MCP server (`kladler_ui`) and Feature definition for DSL surfaces.

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { JsonObject } from "@kladler/dsl";
import { z } from "zod";
import type { Feature } from "../feature.js";
import type { PendingAsker } from "../session/pending-work.js";
import type { SurfaceBroker, SurfaceOpenResult, SurfacePatchResult } from "./broker.js";
import { SURFACE_PROMPT } from "./prompt.js";

export const SURFACE_SERVER_NAME = "kladler_ui";

/** Tool names auto-allowed by `CardBroker` when served from the in-process SDK MCP server. */
export const SURFACE_MCP_TOOLS: ReadonlySet<string> = new Set([
  `mcp__${SURFACE_SERVER_NAME}__surface_open`,
  `mcp__${SURFACE_SERVER_NAME}__surface_patch`,
  `mcp__${SURFACE_SERVER_NAME}__surface_close`,
]);

type ToolTextResult = { content: [{ type: "text"; text: string }]; isError?: true };

function textResult(text: string, isError = false): ToolTextResult {
  return isError ? { content: [{ type: "text", text }], isError: true } : { content: [{ type: "text", text }] };
}

function formatOpenResult(res: SurfaceOpenResult): ToolTextResult {
  if (!res.ok) {
    const lines = res.diagnostics.map((d) => `${d.line}:${d.col} [${d.code}] ${d.message}`);
    return textResult(`Invalid surface DSL — fix and retry:\n${lines.join("\n")}`, true);
  }
  if (res.status === "sent") return textResult(res.replyDsl);
  if (res.status === "shown") return textResult(`Surface "${res.id}" opened (rev ${res.rev}, non-blocking).`);
  return textResult(`Surface "${res.id}" ${res.status}: ${res.reason}.`);
}

function formatPatchResult(res: SurfacePatchResult): ToolTextResult {
  if (!res.ok) {
    const lines = res.diagnostics.map((d) => `${d.line}:${d.col} [${d.code}] ${d.message}`);
    return textResult(`Invalid patch DSL:\n${lines.join("\n")}`, true);
  }
  const missing = res.missing.length > 0 ? ` Missing targets: ${res.missing.join(", ")}.` : "";
  return textResult(`Patched "${res.id}" (rev ${res.rev}, ${res.applied} ops applied).${missing}`);
}

export type SurfaceFeatureOptions = {
  /** Resolves which asker (main or subagent) invoked a tool call. */
  askerFor?: (toolUseId: string | undefined) => PendingAsker;
  /** Optional extra prompt lines appended after `SURFACE_PROMPT`. */
  extraPrompt?: string;
};

function extractToolUseId(extra: unknown): string | undefined {
  if (!extra || typeof extra !== "object") return undefined;
  const rec = extra as { toolUseId?: unknown; _meta?: Record<string, unknown> };
  if (typeof rec.toolUseId === "string" && rec.toolUseId) return rec.toolUseId;
  const metaId = rec._meta?.["claudecode/toolUseId"];
  return typeof metaId === "string" && metaId ? metaId : undefined;
}

/** Creates the `@kladler/core` `Feature` that equips a Claude Code session with DSL surfaces over AG-UI. */
export function createSurfaceFeature(broker: SurfaceBroker, opts: SurfaceFeatureOptions = {}): Feature {
  const openTool = tool(
    "surface_open",
    "Open or update a native Klådler DSL surface. Set wait=true to pause until the user replies, or omit wait to let confidence gating decide.",
    {
      dsl: z.string().describe('Complete `surface "<id>" ... { ... }` DSL block'),
      data: z.record(z.string(), z.unknown()).optional().describe("Initial $data JSON object"),
      wait: z.boolean().optional().describe("True to block for user reply; false to show non-blocking"),
      replaces: z.string().optional().describe("Earlier surface id this version replaces for diffing"),
    },
    async (args, extra) => {
      const toolUseId = extractToolUseId(extra);
      const asker = opts.askerFor?.(toolUseId);
      const res = await broker.open({
        dsl: args.dsl,
        ...(args.data ? { data: args.data as JsonObject } : {}),
        ...(args.wait !== undefined ? { wait: args.wait } : {}),
        ...(args.replaces ? { replaces: args.replaces } : {}),
        ...(asker ? { asker } : {}),
      });
      return formatOpenResult(res);
    },
  );

  const patchTool = tool(
    "surface_patch",
    'Apply surgical `$data` or AST updates (`patch "<id>" { ... }`) to an open surface in place.',
    {
      dsl: z.string().describe('A `patch "<id>" { data /k = v; set @node.prop val; ... }` block'),
    },
    async (args) => formatPatchResult(broker.patch(args.dsl)),
  );

  const closeTool = tool(
    "surface_close",
    "Close an open surface by id.",
    {
      id: z.string().describe("Surface id to close"),
    },
    async (args) => {
      const closed = broker.close(args.id, "cancelled", "Closed by agent");
      return closed ? textResult(`Closed surface "${args.id}".`) : textResult(`No open surface "${args.id}".`, true);
    },
  );

  const server = createSdkMcpServer({
    name: SURFACE_SERVER_NAME,
    version: "0.1.0",
    tools: [openTool, patchTool, closeTool],
  });

  const prompt = opts.extraPrompt ? `${SURFACE_PROMPT}\n\n${opts.extraPrompt}` : SURFACE_PROMPT;
  return {
    mcpServers: { [SURFACE_SERVER_NAME]: server },
    prompt,
  };
}
